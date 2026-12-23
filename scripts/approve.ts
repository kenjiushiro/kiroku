import { readFile, unlink } from "node:fs/promises";
import {
  googleConfig,
  identity,
  pendingPath,
  ownerSubject,
} from "../apps/api/google.ts";
import { local } from "../apps/api/profile.ts";
import { db } from "../apps/api/catalog.ts";
try {
  if (!local.privateMode || (await ownerSubject())) throw Error();
  const pending = identity.parse(
    JSON.parse(await readFile(pendingPath, "utf8")),
  );
  if (
    pending.expires <= Date.now() ||
    pending.email !== googleConfig().email ||
    (process.env.GOOGLE_SUB && pending.subject !== process.env.GOOGLE_SUB)
  )
    throw Error();
  await db.owner.create({
    data: { email: pending.email, subject: pending.subject },
  });
  await unlink(pendingPath).catch(() => {});
  console.log("Cuenta autorizada. Volvé a iniciar sesión con Google.");
} catch {
  console.error(
    "No hay una solicitud vigente para el correo configurado o ya hay un dueño. No se cambió el acceso.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
