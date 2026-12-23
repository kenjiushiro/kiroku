import { writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
if (!existsSync(".env")) {
  const password = randomBytes(24).toString("hex");
  writeFileSync(
    ".env",
    `POSTGRES_PASSWORD=${password}
DATABASE_URL=postgresql://kiroku:${password}@127.0.0.1:55439/kiroku
AUTH_MODE=demo
`,
    { mode: 0o600, flag: "wx" },
  );
}
