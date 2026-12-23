CREATE TABLE "Owner" (
    "id" INTEGER NOT NULL DEFAULT 1 CHECK ("id" = 1),
    "subject" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Owner_pkey" PRIMARY KEY ("id")
);
