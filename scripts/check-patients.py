"""Rehearse the 007/009 → 010 transition on a verified synthetic archive only."""
import json
from pathlib import Path
import subprocess as sp
import sys
import tempfile

import backup as b

archive = Path(sys.argv[1])
b.restore(archive, "demo", b.KEY)
with tempfile.TemporaryDirectory() as folder, b.isolated_postgres() as cmd:
    root = Path(folder)
    old = b.unpack(archive, root, "demo")
    b.require(old["migrations"][-1] in ("007_document_pages","009_require_patient"), "Se necesita una copia 007 o 009.")
    def query(sql):
        return b.run(cmd+b.PSQL, input=("SET TIME ZONE 'UTC';"+sql).encode(), stdout=sp.PIPE).stdout
    query("DROP SCHEMA public RESTRICT;")
    with (root/"database.dump").open("rb") as source:
        b.run(cmd+["pg_restore","-U","kiroku","-d","kiroku","--single-transaction","--exit-on-error","--no-owner","--no-acl"],stdin=source)
    migrations = b.ROOT / "prisma/migrations"
    updated = b.inventory_sql("public", patients=True)
    if old["migrations"][-1] == "007_document_pages":
        query((migrations/"008_patient_profiles/migration.sql").read_text())
        finalize = (migrations/"009_require_patient/migration.sql").read_text()
        query(finalize)
        first = json.loads(query(updated))
        query(finalize)
        b.require(json.loads(query(updated)) == first, "La segunda asignación modificó datos.")
        comparison = b.inventory_sql("public").replace("to_jsonb(t)::text","(to_jsonb(t) - 'profileId')::text")
        b.require(json.loads(query(comparison)) == old, "Cambió el inventario histórico.")
        b.require(first["tables"]["PatientProfile"][0] == old["tables"]["Account"][0], "Faltan perfiles")
    else:
        first = old
    query((migrations/"010_care_events/migration.sql").read_text())
    b.require(json.loads(query(updated)) == first, "Cambió el inventario de la etapa 2.")
    print("007/009 → 010 verificado. Inventario, relaciones y versiones originales intactos.")
