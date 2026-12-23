import { execFileSync } from "node:child_process";
import { profile } from "../apps/api/profile.ts";
for (const mode of ["demo", "google"]) {
  const { database } = profile(mode, process.env.DATABASE_URL);
  execFileSync("prisma", ["migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: database },
  });
}
