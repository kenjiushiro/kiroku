"""Run as the Hermes user on KenjiNAS. Print only the service-side digest."""
import hashlib
import os
from pathlib import Path
import secrets
os.umask(0o077)
folder=Path('/opt/data/kiroku')
folder.mkdir(mode=0o700,exist_ok=True)
key=folder/'import.token'
if not key.exists():
    with key.open('x') as f:
        f.write(secrets.token_hex(32))
print(hashlib.sha256(key.read_bytes()).hexdigest())
