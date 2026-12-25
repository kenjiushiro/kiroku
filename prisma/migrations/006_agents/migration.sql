CREATE TABLE "AgentGrant" (
    "id" TEXT PRIMARY KEY,
    "accountId" INTEGER NOT NULL REFERENCES "Account"("id") ON UPDATE CASCADE,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL UNIQUE,
    "scopes" TEXT[] NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "requests" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "AgentGrant_accountId_idx" ON "AgentGrant" ("accountId");
