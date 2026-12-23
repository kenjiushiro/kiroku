import assert from "node:assert/strict";
import { origin } from "../apps/api/auth.ts";

const req = (path: string, options: RequestInit = {}) =>
  fetch(origin + path, { ...options, redirect: "manual" });
const s = await (await req("/auth/session")).json();
assert.equal(s.mode, "google");
assert.equal(s.owner, false);
const headers = { Origin: origin, "X-Kiroku": "1" };
assert.equal(
  (await req("/auth/demo", { method: "POST", headers })).status,
  404,
);
const page = await req("/auth/google");
assert.equal(page.status, 200);
assert.match(await page.text(), /https:\/\/accounts\.google\.com\/gsi\/client/);
assert.equal(
  (
    await req("/auth/google/callback", {
      method: "POST",
      headers,
      body: "invalid",
    })
  ).status,
  403,
);
for (const path of [
  "/api/studies",
  "/api/studies/1",
  "/api/studies/1/files/2",
  "/api/studies/1/dicom",
  "/api/studies/1/dicom/2",
]) {
  for (const method of ["GET", "HEAD", "POST"]) {
    const res = await req(path, {
      method,
      headers: { ...headers, Range: "bytes=0-64" },
    });
    assert.equal(res.status, 401);
    assert.match(res.headers.get("Cache-Control")!, /no-store/);
  }
}
console.log(
  "Google local sin sesión: GIS disponible, demo cerrada y 15 solicitudes privadas denegadas.",
);
