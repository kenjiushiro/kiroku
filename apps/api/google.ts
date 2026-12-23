import { mkdir, writeFile } from "node:fs/promises";
import { z } from "zod";
import { db } from "./catalog.ts";
import { local, production } from "./profile.ts";
export const origin = production
  ? "https://kiroku.kenjiushiro.com"
  : "http://127.0.0.1:4317";

export const pendingPath = local.root + "/google-pending.json";
export const identity = z.object({
  email: z.string().email(),
  subject: z.string().min(1).max(255),
  expires: z.number(),
});
export function googleConfig() {
  const email = z
    .string()
    .email()
    .safeParse(process.env.OWNER_EMAIL?.trim().toLowerCase());
  if (!email.success) throw Error("Configurá OWNER_EMAIL en .env.");
  const id = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!id || !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(id))
    throw Error("Falta el ID de cliente web de Google.");
  return { id, email: email.data };
}
export async function ownerSubject() {
  if (!local.privateMode) throw Error();
  const owner = await db.owner.findUnique({ where: { id: 1 } });
  if (owner && owner.email !== process.env.OWNER_EMAIL?.trim().toLowerCase())
    throw Error();
  if (
    owner &&
    process.env.GOOGLE_SUB &&
    process.env.GOOGLE_SUB !== owner.subject
  )
    throw Error();
  return owner?.subject;
}
export async function requestApproval(email: string, subject: string) {
  if (!local.privateMode || (await ownerSubject())) throw Error();
  await mkdir(local.root, { recursive: true, mode: 0o700 });
  await writeFile(
    pendingPath,
    JSON.stringify(
      identity.parse({ email, subject, expires: Date.now() + 600000 }),
    ),
    { mode: 0o600 },
  );
}
