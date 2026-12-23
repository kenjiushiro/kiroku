import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { request as send } from "node:http";
import { once } from "node:events";

import { generateKeyPair, SignJWT, type JWTPayload } from "jose";
import { installAuth, origin } from "../apps/api/auth.ts";
import { profile } from "../apps/api/profile.ts";

test("Los perfiles fuerzan esquemas y carpetas distintas", () => {
  const url =
    "postgresql://kiroku@127.0.0.1:55439/kiroku?schema=kiroku_private";
  const demo = profile("demo", url),
    privateProfile = profile("google", url);
  assert.equal(new URL(demo.database).searchParams.get("schema"), "public");
  assert.equal(
    new URL(privateProfile.database).searchParams.get("schema"),
    "kiroku_private",
  );
  assert.notEqual(demo.root, privateProfile.root);
  assert.throws(() => profile(undefined, url));
});

test("Google Identity Services con firmas de prueba, nonce de un uso, autorización y revocación", async (t) => {
  const app = express();
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const id = "demo.apps.googleusercontent.com",
    email = "owner@example.invalid";
  let claims: JWTPayload = {},
    wrongKey = false,
    approved = false,
    pending = 0;
  installAuth(app, {
    id,

    email,
    subject: async () => (approved ? "101" : undefined),
    pending: async () => {
      pending++;
    },
    keys: async () => publicKey,
  });
  async function sign(nonce: string) {
    const now = Math.floor(Date.now() / 1000);
    const signed = await new SignJWT({
      iat: now,
      exp: now + 300,
      iss: "https://accounts.google.com",
      aud: id,
      sub: "101",
      email,
      email_verified: true,
      nonce,
      ...claims,
    })
      .setProtectedHeader({ alg: "RS256" })
      .sign(wrongKey ? other.privateKey : privateKey);
    return signed;
  }
  app.all("/api/studies", (_, res) => res.sendStatus(200));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  const port = address.port;
  const req = (
    path: string,
    cookie = "",
    method = "GET",
    headers: Record<string, string> = {},
    body?: string,
  ) =>
    new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
      const r = send(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: { host: "127.0.0.1:4317", cookie, ...headers },
        },
        (res) => {
          if (path !== "/auth/google") res.resume();
          resolve(res);
        },
      );
      r.on("error", reject);
      r.end(body);
    });
  const post = { Origin: origin, "X-Kiroku": "1" };
  assert.equal((await req("/auth/demo", "", "POST", post)).statusCode, 404);
  assert.equal((await req("/api/studies")).statusCode, 401);
  assert.equal(
    (await req("/auth/session", "", "GET", { "X-Forwarded-Host": "other" }))
      .statusCode,
    403,
  );
  const begin = async () => {
    const response = await req("/auth/google");
    assert.equal(response.statusCode, 200);
    let html = "";
    for await (const c of response) html += c;
    const nonce = html.match(/nonce:\s*"([A-Za-z0-9_-]+)"/)?.[1];
    assert(nonce);
    assert(html.includes("https://accounts.google.com/gsi/client"));
    const cookie = response.headers["set-cookie"]![0].split(";")[0];
    return { nonce, cookie };
  };
  const finish = (cookie: string, credential: string) =>
    req(
      "/auth/google/callback",
      cookie,
      "POST",
      { ...post, "Content-Type": "text/plain" },
      credential,
    );
  const bad = await begin();
  const signed = await sign(bad.nonce);
  assert.equal((await finish("", signed)).statusCode, 403);
  assert.equal((await finish(bad.cookie, await sign("wrong"))).statusCode, 403);
  assert.equal((await finish(bad.cookie, signed)).statusCode, 403);
  const login = async () => {
    const { nonce, cookie } = await begin();
    return finish(cookie, await sign(nonce));
  };
  const waiting = await login();
  assert.equal(waiting.statusCode, 202);
  assert(!waiting.headers["set-cookie"]?.some((v) => v.startsWith("kiroku=")));
  assert.equal(pending, 1);
  approved = true;
  for (const change of [
    { email: "other@example.invalid" },
    { sub: "202" },
    { email_verified: false },
    { iss: "other" },
    { aud: "other" },
    { azp: "other" },
    { exp: 1 },
    { nonce: "wrong" },
    { iat: 1 },
  ]) {
    claims = change;
    assert.equal((await login()).statusCode, 403);
  }
  claims = {};
  wrongKey = true;
  assert.equal((await login()).statusCode, 403);
  wrongKey = false;
  const ok = await login();
  assert.equal(ok.statusCode, 200);
  const session = ok.headers["set-cookie"]!.find((v) =>
    v.startsWith("kiroku="),
  )!;
  assert.match(session, /HttpOnly/);
  assert.match(session, /SameSite=Lax/);
  const cookie = session.split(";")[0];
  assert.equal((await req("/api/studies", cookie)).statusCode, 200);
  assert.equal((await req("/api/studies", cookie, "POST")).statusCode, 403);
  assert.equal(
    (
      await req("/api/studies", cookie, "POST", {
        ...post,
        Origin: "https://other.invalid",
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (await req("/auth/logout", cookie, "POST", post)).statusCode,
    200,
  );
  assert.equal((await req("/api/studies", cookie)).statusCode, 401);
});

test("NAS exige perfil privado de Google", () => {
  const database = "postgresql://kiroku@db:5432/kiroku";
  assert.throws(() => profile("demo", database, true));
  assert.throws(() => profile("google", database, false));
  assert.equal(profile("google", database, true).schema, "kiroku_private");
});
