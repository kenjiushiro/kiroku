"""Rehearse 005 on a verified pre-migration snapshot without accessing the live database."""
import json
from pathlib import Path
import sys
import tempfile
import subprocess as sp
import backup as b

schema = "kiroku_private"
with tempfile.TemporaryDirectory(dir=b.LOCAL) as tmp, b.isolated_postgres() as cmd:
    folder = Path(tmp)
    expected = b.unpack(Path(sys.argv[1]), folder, "private")
    with (folder/"database.dump").open("rb") as source:
        b.run(cmd+["pg_restore","-U","kiroku","-d","kiroku","--single-transaction","--exit-on-error","--no-owner","--no-acl"],stdin=source)
    def query(sql):
        return b.run(cmd+b.PSQL, input=(f'SET search_path TO {schema}; SET TIME ZONE \'UTC\';'+sql).encode(), stdout=sp.PIPE).stdout
    inventory = b.inventory_sql(schema, False)
    b.require(json.loads(query(inventory))==expected, "Copia incompatible")
    query(Path(sys.argv[2]).read_text())
    # Compare every old column including identifiers, dates, references and hashes.
    after = json.loads(query(inventory.replace('to_jsonb(t)::text',"(to_jsonb(t) - 'accountId')::text")))
    b.require(after==expected, "Cambió el catálogo original")
    for table in ("Study","Attachment","Institution","Physician","AnatomicalRegion","Series","DicomInstance","ShareGrant"):
        b.require(query(f'SELECT count(*) FROM "{table}" WHERE "accountId" IS DISTINCT FROM 1;').strip()==b"0","Asignación incorrecta")
    b.require(query('SELECT count(*) FROM "Owner" JOIN "Account" USING (id) WHERE id=1;').strip()==b"1","Cuenta inicial incorrecta")
    print("Migración verificada. Catálogo y originales intactos:",after["tables"]["Study"][0],len(after["files"]))
