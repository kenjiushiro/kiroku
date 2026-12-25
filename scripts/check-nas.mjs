import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
const host = new URL(process.env.KIROKU_ORIGIN).host;
const external = process.argv.includes("--public");
const get = (path, method = "GET", headers = {}) =>
  new Promise((resolve, reject) => {
    const req = (external ? https : http).request(
      {
        hostname: external ? host : "127.0.0.1",
        port: external ? 443 : 4317,
        path,
        method,
        headers: {
          ...(external ? {} : { host, "x-forwarded-proto": "https" }),
          ...headers,
        },
        timeout: 15000,
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () =>
          resolve({ body, status: res.statusCode, headers: res.headers }),
        );
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
if (!external) {
  assert.equal((await get("/", "GET", { host: "other.invalid" })).status, 403);
  assert.equal(
    (await get("/", "GET", { "x-forwarded-proto": "http" })).status,
    403,
  );
}
assert.equal((await get("/")).status, 200);
const s = JSON.parse((await get("/auth/session")).body);
assert.equal(s.mode, "google");
assert.equal(s.owner, false);
const page = await get("/auth/google");
assert.equal(page.status, 200);
assert.match(page.body, /accounts\.google\.com\/gsi\/client/);
const cookie = page.headers["set-cookie"].find((x) =>
  x.startsWith("__Host-login="),
);
for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"])
  assert(cookie?.includes(flag));
const headers = { Origin: "https://" + host, "X-Kiroku": "1" };
assert.equal((await get("/auth/demo", "POST", headers)).status, 404);
const invitation = await get("/invitacion");
assert.equal(invitation.status, 200);
assert.match(invitation.headers["cache-control"], /no-store/);
assert.equal(
  (await get("/guest/00000000-0000-4000-8000-000000000000")).status,
  404,
);
for (const path of [
  "/api/shares",
  "/api/agents",
  "/api/studies",
  "/api/studies/dicom-zip/00000000-0000-4000-8000-000000000000/0/1",
  "/api/studies/1",
  "/api/studies/1/files/2",
  "/api/studies/1/dicom",
  "/api/studies/1/dicom/2",
]) {
  for (const method of ["GET", "HEAD", "POST"]) {
    const res = await get(path, method, { ...headers, Range: "bytes=0-64" });
    assert.equal(res.status, 401, path + " " + method + " " + res.status);
    assert.match(res.headers["cache-control"], /no-store/);
  }
}
console.log(
  "Google disponible, cookie segura, demo desactivada y 24 solicitudes privadas denegadas.",
);
assert.equal((await get("/mcp", "POST")).status, 401);
