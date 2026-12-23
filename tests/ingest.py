"""Run against a fresh, isolated Docker test service only."""
import http.client
import os, hashlib, secrets, time
from pathlib import Path
import tempfile
import zipfile
import subprocess
import sys
from unittest.mock import patch
sys.path.insert(0, "hermes")
import kiroku

def run(compose, data, token):
    cmd = [*compose, "exec", "-T", "db", "psql", "-U", "kiroku", "-d", "kiroku", "-Atc"]
    def counts():
        return subprocess.check_output(cmd+['SET search_path TO kiroku_private; SELECT (select count(*) from "Study"),(select count(*) from "Attachment"),(select count(*) from "Series"),(select count(*) from "DicomInstance");']).decode().strip().splitlines()[-1]
    assert counts()=="0|0|0|0"
    port=int(subprocess.check_output(compose+["port","kiroku-ingest","4319"]).decode().strip().split(":")[-1])
    conn = http.client.HTTPConnection
    for _ in range(30):
        try:
            check=conn("127.0.0.1",port,timeout=2)
            check.request("POST","/import",headers={"Host":"kiroku-ingest:4319"})
            assert check.getresponse().status==403
            break
        except (OSError,http.client.HTTPException):
            time.sleep(.5)
    else: raise RuntimeError("Importador no disponible")
    local_port=port
    def client(host,port,timeout):
        c=conn("127.0.0.1",local_port,timeout=timeout)
        c.host=host
        c.port=port
        import socket
        c._create_connection=lambda *args,**kwargs:socket.create_connection(("127.0.0.1",local_port),10)
        return c
    with tempfile.TemporaryDirectory() as tmp,patch.object(http.client,"HTTPConnection",client):
        root=Path(tmp).resolve()
        kiroku.ROOTS=(root,)
        kiroku.KEY=root/"test.token"
        kiroku.KEY.write_text(token)
        pdf=root/"informe.pdf"
        pdf.write_bytes(Path("tests/fixtures/restricted.pdf").read_bytes())
        locked=root/"locked.pdf"
        locked.write_bytes(Path("tests/fixtures/locked.pdf").read_bytes())
        png=root/"captura.png"
        subprocess.run(["node","-e",'require("sharp")({create:{width:100,height:100,channels:3,background:"red"}}).png().toFile(process.argv[1])',str(png)],check=True)
        slices=sorted(Path(".local/dicom-samples").rglob("*.dcm"))
        assert len(slices)==139
        archive=root/"resonancia.zip"
        invalid=root/"invalido.dci"
        invalid.write_bytes(slices[0].read_bytes()[:160])
        link=root/"enlace"
        link.symlink_to(pdf)
        def send(*paths):
            return kiroku.import_study([str(p) for p in paths],"Resonancia",fecha="2020-01-02",categoria="Imágenes")
        assert "contraseña" in send(pdf, locked).get("error","")
        assert counts()=="0|0|0|0"
        assert "error" in send(link)
        assert "error" in send(Path("/etc/hosts"))
        assert "error" in send(pdf,slices[0].resolve())
        def pack(bad=False):
            with zipfile.ZipFile(archive,"w") as z:
                for i,f in enumerate(slices):
                    z.write(f,f"sub/{i}.dci")
                if bad:z.write(invalid,"bad.dci")
        pack(True)
        bad=send(pdf,archive)
        assert "inválido" in bad.get("error",""),bad
        assert counts()=="0|0|0|0"
        assert not list((data/"files").glob("*"))
        pack()
        result=send(pdf,png,archive)
        assert result.get("attachments")==2 and result["series"]==7,result
        assert counts()=="1|2|7|139"
        assert "error" in send(pdf,png,archive)
        assert counts()=="1|2|7|139"
        assert len(list((data/"files").glob("*")))==141
        print("OK: 1 estudio, PDF + PNG + 139 DCI en 7 series. Sin duplicación ni restos al fallar.")

with tempfile.TemporaryDirectory(dir=Path(".local").resolve()) as tmp:
    token=secrets.token_hex(32)
    os.environ.update(KIROKU_IMPORT_HASH=hashlib.sha256(token.encode()).hexdigest(),
        CHECK_DATA=tmp, KIROKU_UID=str(os.getuid()), KIROKU_GID=str(os.getgid()),
        POSTGRES_PASSWORD=secrets.token_hex(24), KIROKU_PASSWORD=secrets.token_hex(24),
        OWNER_EMAIL="demo@example.invalid",GOOGLE_CLIENT_ID="123-test.apps.googleusercontent.com")
    compose=["docker","compose","-p","kiroku-check-"+secrets.token_hex(5),"--env-file","/dev/null",
             "-f","compose.nas.yaml","-f","tests/ingest.yaml","--profile","hermes"]
    try:
        subprocess.run(compose+["up","--no-build","-d","kiroku-ingest"],check=True)
        run(compose,Path(tmp),token)
    finally:
        subprocess.run(compose+["down","-v"],check=True)
