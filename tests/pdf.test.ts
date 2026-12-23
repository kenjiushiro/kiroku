import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { inspect, hash } from "../apps/api/storage.ts";

const pdf = (buffer: Buffer) => inspect({ name: "informe.PDF", buffer });
const fixture = (name: string) =>
  readFile(new URL("./fixtures/" + name + ".pdf", import.meta.url));

test("PDF con permisos internos y apertura libre conserva los bytes originales", async () => {
  const buffer = await fixture("restricted");
  assert.ok(buffer.includes("/Encrypt"));
  const expected = hash(buffer);
  const result = await pdf(buffer);
  assert.equal(result.mime, "application/pdf");
  assert.equal(result.sha256, expected);
  assert.equal(hash(buffer), expected);
});

test("PDF con clave de apertura, archivo truncado y extensión incorrecta tienen errores distintos", async () => {
  await assert.rejects(pdf(await fixture("locked")), /requiere una contraseña/);
  await assert.rejects(pdf(Buffer.from("%PDF-1.7\n%%EOF")), /abrir el PDF/);
  await assert.rejects(pdf(Buffer.from("otro formato")), /cabecera PDF/);
});

test("PDF sin cifrado respeta el límite de 100 páginas", async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 100; i++) doc.addPage();
  await pdf(Buffer.from(await doc.save()));
  doc.addPage();
  await assert.rejects(pdf(Buffer.from(await doc.save())), /100 páginas/);
});
