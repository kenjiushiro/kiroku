"""Run the stage 0 checks on a disposable copy. Never import the user's .env."""
from contextlib import contextmanager
from pathlib import Path
import json
import os
import secrets
import selectors
import shutil
import socket
import subprocess as sp
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / ".local"


def run(*args):
    print("+", *args, flush=True)
    sp.run(args, check=True, timeout=300)


@contextmanager
def server(pilot=False):
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind(("127.0.0.1", 4317))
    with sp.Popen(["node", "--env-file=.env", "--import", "tsx", "apps/api/main.ts"],
                  env={**os.environ, "KIROKU_NAVIGATION": "pilot" if pilot else "classic"},
                  stdout=sp.PIPE, text=True) as process:
        try:
            # Wait for this child to bind, not for a response from a different app.
            with selectors.DefaultSelector() as selector:
                selector.register(process.stdout, selectors.EVENT_READ)
                if not selector.select(45) or process.stdout.readline().strip() != "Kiroku · http://127.0.0.1:4317":
                    raise RuntimeError("No inició la demo aislada")
            yield
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except sp.TimeoutExpired:
                process.kill()


def prepare(work):
    for folder in ("apps", "prisma", "scripts", "tests"):
        shutil.copytree(ROOT / folder, work / folder,
                        ignore=shutil.ignore_patterns("node_modules", "dist", ".env*", "__pycache__"))
    for name in ("package.json", "tsconfig.json"):
        shutil.copy(ROOT / name, work)
    (work / "node_modules").symlink_to(ROOT / "node_modules", target_is_directory=True)
    os.chdir(work)
    # Compose allocates a free loopback port. No fixed project name, external
    # volume, bind mount or user-supplied compose override is used.
    Path("compose.yaml").write_text("""services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: kiroku
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?}
    ports: ["127.0.0.1::5432"]
    tmpfs: ["/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "kiroku", "-h", "127.0.0.1"]
      interval: 1s
      timeout: 3s
      retries: 30
""")
    allowed = {"PATH", "HOME", "USER", "TMPDIR", "LANG", "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"}
    for key in list(os.environ):
        if key not in allowed:
            del os.environ[key]
    os.environ["BASELINE_ROOT"] = str(work.resolve())
    os.environ["COMPOSE_PROJECT_NAME"] = "kiroku-check-" + secrets.token_hex(8)
    os.environ["POSTGRES_PASSWORD"] = secrets.token_hex(24)
    if (LOCAL / "dicom-inspect").is_dir():
        os.environ["PYTHONPATH"] = str(LOCAL / "dicom-inspect")
    run("python3", "-c", "import pydicom, numpy, imagecodecs")
    run("npm", "run", "build")
    run("python3", "scripts/dicom_samples.py")


def exercise():
    run("docker", "compose", "up", "-d", "--wait", "db")
    address = sp.check_output(["docker", "compose", "port", "db", "5432"], text=True).strip()
    host, port = address.split(":")
    if host != "127.0.0.1" or not port.isdigit() or port == "55439":
        raise RuntimeError("Puerto de ensayo inválido")
    # Keep the production allowlist untouched. Only adjust the expected port
    # and its matching test fixture inside the disposable copy.
    for file in ("apps/api/profile.ts", "tests/google.test.ts"):
        path = Path(file)
        source = path.read_text()
        if source.count("55439") != 1:
            raise RuntimeError(f"Revisar el puerto en {file}")
        path.write_text(source.replace("55439", port))
    password = os.environ["POSTGRES_PASSWORD"]
    Path(".env").write_text(f"AUTH_MODE=demo\nDATABASE_URL=postgresql://kiroku:{password}@{address}/kiroku\n")
    run("npm", "run", "migrate")
    run("npm", "run", "samples")
    node = ("node", "--env-file=.env", "--import", "tsx")
    with server():
        run("node", "scripts/browser.mjs")
        run("node", "scripts/dicom-browser.mjs")
        run(*node, "scripts/dicom-saved.mjs", "--import")
        run(*node, "scripts/baseline.mjs", "create")
    with server(pilot=True):
        run("node", "scripts/patient.mjs")
        run("node", "scripts/navigation.mjs")
        run("node", "scripts/history.mjs")
    with server():
        run(*node, "scripts/baseline.mjs", "verify")
        run(*node, "scripts/dicom-saved.mjs")
    run("npm", "run", "backup", "--", "--profile", "demo")
    archive, = Path(".local/backups").glob("*.zip")
    run("npm", "run", "backup:verify", "--", str(archive), "--profile", "demo")
    run("npm", "run", "backup:drill")
    # Edit only after the snapshot, preserving its reference study dates and versions.
    with server(pilot=True):
        run("node", "scripts/history.mjs", "--edit-study")
    with server():
        run("npm", "test")
    with zipfile.ZipFile(archive) as z:
        manifest = json.loads(z.read("manifest.json"))
    tables = manifest["inventory"]["tables"]
    if tables["PatientProfile"][0] != 2 or tables["ClinicalEntry"][0] != 9:
        raise RuntimeError("El respaldo no conserva las fichas de prueba")
    if tables["CareEvent"][0] != 5 or tables["EventStudy"][0] != 1:
        raise RuntimeError("El respaldo no conserva el historial vinculado")
    inventory = json.loads(Path(".local/inventory.json").read_text())
    files = sorted([row["id"], row["bytes"], row["sha256"]]
                   for row in inventory["attachments"] + inventory["instances"])
    if files != manifest["inventory"]["files"]:
        raise RuntimeError("Los originales del respaldo difieren del inventario de referencia")
    output = Path(tempfile.mkdtemp(prefix="baseline-", dir=LOCAL))
    for file in (archive, Path(".local/inventory.json"), Path(".local/timings.json"),
                 Path(".local/mobile.png"), Path(".local/desktop.png"),
                 Path(".local/history.png"), Path(".local/history-mobile.png"),
                 Path(".local/patient-summary.png"), Path(".local/emergency.pdf"),
                 Path(".local/pilot-desktop.png"), Path(".local/pilot-mobile.png")):
        shutil.copy(file, output)
    print("Referencia verificada:", output, manifest["inventory"]["migrations"], flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    LOCAL.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="kiroku-stage0-") as tmp:
        try:
            prepare(Path(tmp))
            try:
                exercise()
            finally:
                run("docker", "compose", "down", "--volumes")
        finally:
            os.chdir(ROOT)
