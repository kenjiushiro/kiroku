"""Package only runtime sources and deploy tooling, never local config or data."""
from pathlib import Path
import tarfile

root = Path(__file__).resolve().parents[1]
patterns = [
    ".dockerignore", ".gitignore", "Dockerfile", "compose.nas.yaml", "deploy/init.sql",
    "package.json", "package-lock.json", "tsconfig.json", "prisma/schema.prisma",
    "prisma/migrations/*/migration.sql", "apps/*.ts", "apps/*/package.json",
    "apps/api/*.ts", "apps/ui/*.tsx", "apps/ui/*.ts", "apps/ui/index.html",
    "apps/ui/style.css", "scripts/check-nas.mjs", "scripts/approve.ts", "scripts/backup.py", "scripts/check-accounts.py", "scripts/nas*.sh",
    "docs/nas.md", "docs/agents.md", "docs/backups.md",
]
target = root / ".local/kiroku-nas.tar.gz"
target.parent.mkdir(mode=0o700, exist_ok=True)
with tarfile.open(target, "w:gz") as tar:
    for pattern in patterns:
        files = sorted(root.glob(pattern))
        if not files:
            raise FileNotFoundError(pattern)
        for path in files:
            if path.is_symlink() or not path.is_file():
                raise ValueError(pattern)
            tar.add(path, "kiroku/" + path.relative_to(root).as_posix(), recursive=False)
print(target)
