"""Exercise recovery using only the demo schema and throwaway databases."""
import os
import zipfile
from pathlib import Path
import subprocess as sp
import tempfile
from unittest.mock import patch

import backup as b


def reject(label, error, operation):
    try:
        operation()
    except error:
        print("Rechazo comprobado:", label)
        return
    raise AssertionError(label)


def drill(tmp):
    source = b.create("demo", tmp)
    dest = tmp / "recovered"
    counts = b.restore(source, "demo", b.KEY, dest)
    b.require(counts["Study"] and counts["Attachment"] and counts["DicomInstance"],
              "El ensayo requiere una demo con adjuntos y DICOM.")
    b.run(["node", "scripts/check-recovered-demo.mjs", dest / "files"])
    reject("destino existente", b.Failure, lambda: b.restore(source, "demo", b.KEY, dest))
    invalid = tmp / "invalid"
    reject("perfil incorrecto", b.Failure, lambda: b.restore(source, "private", b.KEY, invalid))
    with zipfile.ZipFile(source) as z:
        member = z.getinfo("database.dump")
        offset = member.header_offset + member.file_size // 2
    with source.open("r+b") as f:
        f.seek(offset)
        byte = f.read(1)[0]
        f.seek(offset)
        f.write(bytes([byte ^ 1]))
    reject("contenido alterado", zipfile.BadZipFile, lambda: b.restore(source, "demo", b.KEY, invalid))
    with source.open("r+b") as f:
        f.seek(-1, os.SEEK_END)
        f.truncate()
    reject("copia truncada", zipfile.BadZipFile, lambda: b.restore(source, "demo", b.KEY, invalid))
    b.require(not invalid.exists(), "Se publicó una restauración inválida.")

    with b.isolated_postgres() as cmd:
        b.run(cmd + b.PSQL + ["-c", "DROP SCHEMA public RESTRICT"])
        with (dest / "database.dump").open("rb") as src:
            b.run(cmd + ["pg_restore", "-U", "kiroku", "-d", "kiroku", "--exit-on-error"], stdin=src)
        b.run(cmd + b.PSQL + ["-c", """
            ALTER SCHEMA public RENAME TO kiroku_private;
            CREATE SCHEMA public;
            CREATE TABLE public.excluded (id integer);
            INSERT INTO kiroku_private."Owner" (subject,email)
              VALUES ('synthetic-owner','owner@example.invalid');
        """])
        files = dest / "files"
        with patch.object(b, "DB", cmd), patch.dict(b.PROFILES, {"private": ("kiroku_private", files)}):
            copy = b.create("private", tmp)
            before = set(tmp.iterdir())
            next(files.iterdir()).write_bytes(b"damaged")
            reject("original alterado", b.Failure, lambda: b.create("private", tmp))
            b.require(before == set(tmp.iterdir()), "Se publicó una copia incompleta.")
    restored = b.restore(copy, "private", b.KEY)
    b.require(restored == {**counts, "Owner": 1}, "El perfil privado sintético difiere.")
    print("Ensayo completo con ambos perfiles.")


if __name__ == "__main__":
    os.umask(0o077)
    os.chdir(b.ROOT)
    with tempfile.TemporaryDirectory(dir=b.LOCAL) as folder:
        drill(Path(folder))
