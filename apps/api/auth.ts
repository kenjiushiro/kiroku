import { asAccount, originalAccount } from "./account.ts";
import { randomBytes, createHash } from "node:crypto";
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from "jose";
import { text, type Express, type Request, type Response } from "express";
import { signInPage } from "./signin.ts";
import {
  origin,
  googleConfig,
  ownerSubject,
  resolveAccount,
  requestApproval,
} from "./google.ts";
import { local, production } from "./profile.ts";
export { origin };
const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
const token = () => randomBytes(32).toString("base64url");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
const cookie = (req: Request, key: string) =>
  req.headers.cookie
    ?.split(/;\s*/)
    .find((s) => s.startsWith(key + "="))
    ?.slice(key.length + 1) ?? "";
export function isOwner(
  payload: JWTPayload,
  nonce: string,
  email: string,
  sub: string,
) {
  return (
    !!email &&
    !!sub &&
    payload.nonce === nonce &&
    payload.email_verified === true &&
    typeof payload.email === "string" &&
    payload.email.toLowerCase() === email &&
    payload.sub === sub
  );
}
type Google = {
  id: string;

  email: string;
  subject: () => Promise<string | undefined>;
  pending: (email: string, subject: string) => Promise<void>;
  resolve?: (email: string, subject: string) => Promise<number>;
  keys: JWTVerifyGetKey;
};
export function auth(app: Express) {
  if (local.privateMode) {
    installAuth(app, {
      ...googleConfig(),
      subject: ownerSubject,
      resolve: resolveAccount,
      pending: requestApproval,
      keys,
    });
  } else installAuth(app, null);
}
export function installAuth(app: Express, google: Google | null) {
  if (production && !google) throw Error("Producción requiere Google.");
  const sessionCookie = production ? "__Host-kiroku" : "kiroku";
  const stateCookie = production ? "__Host-login" : "login";
  const statePath = production ? "/" : "/auth";
  const mode = google ? "google" : "demo";
  const sessions = new Map<string, { account: number; expires: number }>();
  const attempts = new Map<string, { nonce: string; expires: number }>();
  const sessionKey = (req: Request) => digest(cookie(req, sessionCookie));
  const invalidate = (req: Request) => sessions.delete(sessionKey(req));
  function issue(req: Request, res: Response, account = originalAccount) {
    invalidate(req);
    const id = token(),
      maxAge = 3600000;
    sessions.set(digest(id), { account, expires: Date.now() + maxAge });
    res.cookie(sessionCookie, id, {
      httpOnly: true,
      secure: production,
      sameSite: "lax",
      maxAge,
      path: "/",
    });
  }
  setInterval(() => {
    for (const [k, v] of sessions)
      if (v.expires <= Date.now()) sessions.delete(k);
    for (const [k, v] of attempts)
      if (v.expires <= Date.now()) attempts.delete(k);
  }, 60000).unref();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    if (production) res.set("Strict-Transport-Security", "max-age=31536000");
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:",
    });
    if (
      req.headers.host !== new URL(origin).host ||
      (production && req.get("x-forwarded-proto") !== "https") ||
      (req.get("x-forwarded-host") &&
        req.get("x-forwarded-host") !== new URL(origin).host) ||
      (!production &&
        ["forwarded", "x-forwarded-for", "x-forwarded-host", "cf-ray"].some(
          (h) => h in req.headers,
        )) ||
      (req.headers.origin && req.headers.origin !== origin) ||
      (req.path.startsWith("/api/") &&
        req.get("sec-fetch-site") === "cross-site") ||
      (!["GET", "HEAD"].includes(req.method) &&
        !(
          req.path === "/mcp" &&
          req.method === "POST" &&
          !req.headers.origin
        ) &&
        (req.headers.origin !== origin || req.get("X-Kiroku") !== "1"))
    )
      return res.sendStatus(403);
    const session = sessions.get(sessionKey(req));
    const expires = session?.expires ?? 0;
    res.locals.owner = expires > Date.now();
    res.locals.expires = expires;
    if (session && res.locals.owner) return asAccount(session.account, next);
    next();
  });
  app.get("/auth/session", (_, res) =>
    res.json({
      mode,
      owner: res.locals.owner,
      expires: res.locals.expires,
      navigation:
        res.locals.owner && process.env.KIROKU_NAVIGATION === "pilot"
          ? "pilot"
          : undefined,
    }),
  );
  if (!google) {
    app.post("/auth/demo", (req, res) => {
      issue(req, res);
      res.json({ ok: true });
    });
  } else {
    const loginCookie = {
      httpOnly: true,
      secure: production,
      sameSite: "lax" as const,
      path: statePath,
    };
    app.get("/auth/google", (req, res) => {
      if (res.locals.owner) return res.redirect("/");
      attempts.delete(cookie(req, stateCookie));
      if (attempts.size >= 2048) attempts.delete(attempts.keys().next().value!);
      const state = token(),
        nonce = token();
      attempts.set(state, { nonce, expires: Date.now() + 300000 });
      res.cookie(stateCookie, state, { ...loginCookie, maxAge: 300000 });
      return signInPage(res, google.id, nonce);
    });
    app.post(
      "/auth/google/callback",
      (req, res, next) => {
        if (!req.is("text/plain")) return res.sendStatus(415);
        text({ type: "text/plain", limit: "16kb", inflate: false })(
          req,
          res,
          (err) => (err ? res.sendStatus(400) : next()),
        );
      },
      async (req, res) => {
        const state = cookie(req, stateCookie),
          p = attempts.get(state);
        attempts.delete(state);
        res.clearCookie(stateCookie, loginCookie);
        try {
          if (
            !p ||
            p.expires <= Date.now() ||
            typeof req.body !== "string" ||
            !req.body
          )
            throw Error();
          const { payload } = await jwtVerify(req.body, google.keys, {
            issuer: ["https://accounts.google.com", "accounts.google.com"],
            audience: google.id,
            algorithms: ["RS256"],
            requiredClaims: ["exp", "iat", "sub"],
            maxTokenAge: "5m",
            clockTolerance: 5,
          });
          if (
            (payload.azp !== undefined && payload.azp !== google.id) ||
            (Array.isArray(payload.aud) &&
              payload.aud.length > 1 &&
              !payload.azp)
          )
            throw Error();
          const email =
            typeof payload.email === "string"
              ? payload.email.toLowerCase()
              : "";
          if (google.resolve && email !== google.email) {
            if (!payload.sub || !isOwner(payload, p.nonce, email, payload.sub))
              throw Error();
            const account = await google.resolve(email, payload.sub);
            issue(req, res, account);
            return res.json({ owner: true });
          }
          const sub = await google.subject();
          if (
            !payload.sub ||
            !isOwner(payload, p.nonce, google.email, sub ?? payload.sub)
          )
            throw Error();
          if (!sub) {
            await google.pending(google.email, payload.sub);
            return res.status(202).json({ pending: true });
          }
          issue(req, res);
          res.json({ owner: true });
        } catch {
          res.status(403).json({ error: "Acceso denegado." });
        }
      },
    );
  }
  app.post("/auth/logout", (req, res) => {
    invalidate(req);
    attempts.delete(cookie(req, stateCookie));
    res.clearCookie(sessionCookie, { secure: production, path: "/" });
    res.clearCookie(stateCookie, { secure: production, path: statePath });
    res.json({ ok: true });
  });
  app.use("/api", (_, res, next) =>
    res.locals.owner ? next() : res.sendStatus(401),
  );
}
