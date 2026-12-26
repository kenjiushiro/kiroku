"""Kiroku ZIP snapshots. Requires Python 3.11+ and Docker."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import tempfile
import time
import uuid
import zipfile
from contextlib import contextmanager
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / ".local"
KEY = Path.home() / ".config/kiroku/backup.agekey"
DB = ["docker", "compose", "exec", "-T", "db"]
PSQL = ["psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-U", "kiroku", "-d", "kiroku"]
PROFILES = {"private": ("kiroku_private", LOCAL / "private/files"),
            "demo": ("public", LOCAL / "files")}
TABLES = ("Study", "Institution", "Physician", "AnatomicalRegion", "Owner",
          "Attachment", "Series", "DicomInstance", "_prisma_migrations")
IMAGE = "postgres:17-alpine"


class Failure(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Failure(message)


def run(command, **kwargs):
    # Never relay row data, keys, SQL errors or file paths from child processes.
    return sp.run(command, check=True, stderr=sp.DEVNULL, **kwargs)


def inventory_sql(schema, accounts=True, patients=False, events=False):
    # One digest per table, including relational keys and metadata, in stable order.
    tables = []
    extra = ("PatientProfile", "ClinicalEntry") if patients else ()
    if events:
        extra += ("CareEvent", "EventStudy")
    for name in TABLES + (("Account",) if accounts else ()) + extra:
        tables.append(f"""
          SELECT '{name}' AS name, json_build_array(count(*),
            encode(sha256(convert_to(coalesce(string_agg(
              encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),
              '' ORDER BY id::text COLLATE "C"),''),'UTF8')),'hex')) AS summary
          FROM "{schema}"."{name}" t""")
    return f"""
    SELECT json_build_object(
      'tables',(SELECT json_object_agg(name, summary) FROM ({" UNION ALL ".join(tables)}) t),
      'files',(SELECT coalesce(json_agg(json_build_array(id, bytes, sha256)
                  ORDER BY id::text COLLATE "C"),'[]') FROM (
        SELECT id, bytes, sha256 FROM "{schema}"."Attachment"
        UNION ALL SELECT id, bytes, sha256 FROM "{schema}"."DicomInstance"
      ) f),
      'migrations',(SELECT coalesce(json_agg(migration_name ORDER BY migration_name),'[]')
        FROM "{schema}"._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)
    );
    """


def line(p):
    value = p.stdout.readline()
    require(value, "PostgreSQL no devolvió el inventario esperado.")
    return value.decode().strip()


@contextmanager
def snapshot(schema):
    # Keep the exporter alive until pg_dump has consumed the very same snapshot.
    with sp.Popen(DB + PSQL, stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.DEVNULL) as p:
        try:
            sql = """BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
            SET LOCAL TIME ZONE 'UTC';
            SELECT pg_export_snapshot();
            SHOW server_version_num;
            """ + f"""SELECT to_regclass('{schema}."PatientProfile"') IS NOT NULL;
            SELECT to_regclass('{schema}."CareEvent"') IS NOT NULL;"""
            p.stdin.write((sql+"\n").encode())
            p.stdin.flush()
            token, version = line(p), int(line(p))
            require(re.fullmatch(r"[0-9A-Fa-f-]+", token) and version // 10000 == 17,
                    "Se requiere PostgreSQL 17 y una instantánea válida.")
            patients = line(p) == "t"
            events = line(p) == "t"
            p.stdin.write((inventory_sql(schema, patients=patients, events=events) + "\n").encode())
            p.stdin.flush()
            yield token, version, json.loads(line(p))
        finally:
            p.stdin.close()
            p.stdout.close()


def copy_hash(src, dst):
    digest = hashlib.sha256()
    total = 0
    while chunk := src.read(1024 * 1024):
        digest.update(chunk)
        dst.write(chunk)
        total += len(chunk)
    return [total, digest.hexdigest()]


def file_name(key):
    require(str(uuid.UUID(key)) == key, "ID de archivo inválido.")
    return "files/" + key


def dump(z, schema, token):
    command = DB + ["pg_dump", "-U", "kiroku", "-d", "kiroku", "-Fc",
                    "--no-owner", "--no-acl", "--no-blobs", "--strict-names",
                    "--exclude-table-data", f'{schema}."ShareGrant"', "--exclude-table-data", f'{schema}."AgentGrant"', "--exclude-table-data", f'{schema}."DocumentPage"', "--schema", schema, "--snapshot", token]
    with sp.Popen(command, stdout=sp.PIPE, stderr=sp.DEVNULL) as p:
        try:
            with z.open("database.dump", "w", force_zip64=True) as dst:
                info = copy_hash(p.stdout, dst)
        finally:
            p.stdout.close()
        require(p.wait() == 0 and info[0], "Falló pg_dump.")
        return info


def create(profile, directory):
    schema, files = PROFILES[profile]
    if directory == LOCAL / "backups":
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    require(directory.is_dir(), "El destino debe existir. Revisá el montaje del volumen.")
    now = datetime.now(timezone.utc)
    target = directory / f"kiroku-{profile}-{now:%Y%m%dT%H%M%SZ}-{uuid.uuid4().hex[:8]}.zip"
    with tempfile.TemporaryDirectory(dir=directory, prefix=".building-") as tmp:
        partial = Path(tmp) / "snapshot.zip"
        with partial.open("xb") as out:
            with zipfile.ZipFile(out, "w") as z:
                with snapshot(schema) as (token, version, inventory):
                    db_info = dump(z, schema, token)
                # Originals are immutable. Only IDs visible at the snapshot are included.
                seen = set()
                for key, size, digest in inventory["files"]:
                    require(key not in seen, "ID repetido.")
                    seen.add(key)
                    name = file_name(key)
                    path = files / key
                    require(path.is_file() and not path.is_symlink(), "Original ausente o inválido.")
                    with path.open("rb") as src, z.open(name, "w", force_zip64=True) as dst:
                        require(copy_hash(src, dst) == [size, digest], "Original inconsistente con PostgreSQL.")
                manifest = dict(format=1, profile=profile, postgres=version,
                                created=now.isoformat(), database=db_info, inventory=inventory)
                z.writestr("manifest.json", json.dumps(manifest, separators=(",", ":")))
            out.flush()
            os.fsync(out.fileno())
        os.link(partial, target)
    print(f"Copia ZIP sin cifrar: {target}")
    return target


@contextmanager
def isolated_postgres():
    name = "kiroku-check-" + uuid.uuid4().hex
    run(["docker", "run", "--pull=never", "--rm", "-d", "--name", name,
         "--network", "none", "--tmpfs", "/var/lib/postgresql/data:rw,size=1g",
         "--memory", "1500m", "-e", "POSTGRES_USER=kiroku", "-e", "POSTGRES_DB=kiroku",
         "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE, "-c", "listen_addresses="],
        stdout=sp.DEVNULL)
    try:
        cmd = ["docker", "exec", "-i", name]
        for _ in range(60):
            # PID 1 becomes postgres after the image's temporary init server exits.
            if sp.run(cmd + ["sh", "-c", 'test "$(cat /proc/1/comm)" = postgres && pg_isready -U kiroku'],
                      stdout=sp.DEVNULL, stderr=sp.DEVNULL).returncode == 0:
                break
            time.sleep(0.5)
        else:
            raise Failure("La base aislada no inició.")
        yield cmd
    finally:
        run(["docker", "rm", "-f", name], stdout=sp.DEVNULL)


def restore_database(folder, profile, expected):
    schema, _ = PROFILES[profile]
    with isolated_postgres() as cmd:
        # pg_dump -n public recreates public. Only remove the empty default schema
        # in the disposable container, never on the source connection.
        if schema == "public":
            run(cmd + PSQL + ["-c", "DROP SCHEMA public RESTRICT"], stdout=sp.DEVNULL)
        with (folder / "database.dump").open("rb") as src:
            run(cmd + ["pg_restore", "-U", "kiroku", "-d", "kiroku", "--exit-on-error",
                       "--single-transaction", "--no-owner", "--no-acl"], stdin=src, stdout=sp.DEVNULL)
        sql = "SET TIME ZONE 'UTC';" + inventory_sql(schema, "Account" in expected["tables"],
            "PatientProfile" in expected["tables"], "CareEvent" in expected["tables"])
        actual = json.loads(run(cmd + PSQL, input=sql.encode(), stdout=sp.PIPE).stdout)
        require(actual == expected, "Los metadatos restaurados difieren de la copia.")
        count = run(cmd + PSQL + ["-c", f"""SELECT count(*) FROM pg_tables WHERE
            schemaname NOT IN ('{schema}', 'pg_catalog','information_schema')
            AND schemaname NOT LIKE 'pg_%'"""], stdout=sp.PIPE).stdout.strip()
        require(count == b"0", "Hay tablas fuera del esquema esperado.")


def unpack(archive, dest, profile):
    with zipfile.ZipFile(archive) as z:
        require(z.getinfo("manifest.json").file_size <= 128*1024*1024, "Manifiesto excesivo.")
        manifest = json.loads(z.read("manifest.json"))
        require(manifest["format"] == 1 and manifest["profile"] == profile and
                manifest["postgres"] // 10000 == 17, "Perfil o versión incompatibles.")
        inv = manifest["inventory"]
        entries = {"database.dump": manifest["database"]}
        for key, size, digest in inv["files"]:
            name = file_name(key)
            require(name not in entries, "Original repetido.")
            entries[name] = [size, digest]
        require(sorted(z.namelist()) == sorted([*entries, "manifest.json"]), "Inventario incompleto o inesperado.")
        (dest / "files").mkdir(mode=0o700)
        for name, info in entries.items():
            member = z.getinfo(name)
            require(member.compress_type == zipfile.ZIP_STORED and member.file_size == info[0],
                    "Tamaño de entrada inválido.")
            with z.open(member) as src, (dest / name).open("xb") as dst:
                require(copy_hash(src, dst) == info, "Falló la integridad del contenido.")
        return inv


def restore(source, profile, key, output=None):
    if output:
        require(not os.path.lexists(output), "El destino ya existe. No se sobrescribió.")
    LOCAL.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent if output else LOCAL, prefix=".restore-") as tmp:
        dest = Path(tmp)
        if source.suffix == ".age":
            require(key.is_file() and not key.is_symlink() and not key.stat().st_mode & 0o077,
                    "La copia antigua requiere la clave privada de age.")
            with tempfile.TemporaryFile(dir=dest) as archive:
                run(["age", "-d", "-i", key, source.resolve()], stdout=archive)
                inv = unpack(archive, dest, profile)
        else:
            inv = unpack(source, dest, profile)
        restore_database(dest, profile, inv)
        if output:
            output.mkdir(mode=0o700)
            for name in ("database.dump", "files"):
                (dest / name).rename(output / name)
    counts = {k: v[0] for k, v in inv["tables"].items()}
    print("Restauración comprobada:", json.dumps(counts), "Originales verificados:", len(inv["files"]))
    return counts


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    for action in ("create", "verify", "restore"):
        sub = commands.add_parser(action)
        sub.add_argument("--profile", choices=PROFILES, default="private")
        if action == "create":
            sub.add_argument("--dir", type=Path, default=Path(os.getenv("KIROKU_BACKUP_DIR", LOCAL / "backups")))
            sub.add_argument("--nas", action="store_true")
        else:
            sub.add_argument("archive", type=Path)
            sub.add_argument("--identity", type=Path, default=KEY)
            if action == "restore":
                sub.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    os.chdir(ROOT)
    if args.action == "create":
        if args.nas:
            require(args.profile == "private", "El NAS sólo admite el perfil privado.")
            DB[:] = ["docker", "compose", "--env-file", ".env.nas", "-f", "compose.nas.yaml", "exec", "-T", "db"]
            PROFILES["private"] = ("kiroku_private", LOCAL / "nas/private/files")
        create(args.profile, args.dir)
    else:
        restore(args.archive, args.profile, args.identity, getattr(args, "out", None))


if __name__ == "__main__":
    try:
        main()
    except Failure as e:
        sys.exit(str(e))
    except sp.CalledProcessError as e:
        stage = "pg_restore" if "pg_restore" in e.cmd else Path(e.cmd[0]).name
        sys.exit(f"Falló {stage} (estado {e.returncode}). No se validó la operación.")
    except (OSError, sp.SubprocessError, ValueError, KeyError, TypeError, zipfile.BadZipFile) as e:
        sys.exit("Operación interrumpida. Revisá Docker, archivos y espacio disponible. " + type(e).__name__)
