-- AlterTable
ALTER TABLE "Study" ADD COLUMN     "dicomUid" TEXT;

-- CreateTable
CREATE TABLE "Series" (
    "id" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "Series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DicomInstance" (
    "id" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "instance" INTEGER NOT NULL,
    "position" DOUBLE PRECISION[],
    "normal" DOUBLE PRECISION[],
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,

    CONSTRAINT "DicomInstance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Series_uid_key" ON "Series"("uid");

-- CreateIndex
CREATE INDEX "Series_studyId_number_idx" ON "Series"("studyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "DicomInstance_uid_key" ON "DicomInstance"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "DicomInstance_sha256_key" ON "DicomInstance"("sha256");

-- CreateIndex
CREATE INDEX "DicomInstance_seriesId_idx" ON "DicomInstance"("seriesId");

-- CreateIndex
CREATE UNIQUE INDEX "Study_dicomUid_key" ON "Study"("dicomUid");

-- AddForeignKey
ALTER TABLE "Series" ADD CONSTRAINT "Series_studyId_fkey" FOREIGN KEY ("studyId") REFERENCES "Study"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DicomInstance" ADD CONSTRAINT "DicomInstance_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

