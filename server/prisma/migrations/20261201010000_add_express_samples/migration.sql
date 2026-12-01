BEGIN;

ALTER TYPE "FrontendMenuPermission" ADD VALUE 'EXPRESS_SAMPLES';

CREATE TABLE "ExpressSample" (
    "id" TEXT NOT NULL,
    "frontendUserId" TEXT NOT NULL,
    "carrier" TEXT NOT NULL,
    "trackingNumber" TEXT NOT NULL,
    "senderName" TEXT NOT NULL,
    "senderPhone" TEXT NOT NULL,
    "samples" TEXT[] NOT NULL,
    "note" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3),
    "receivedById" TEXT,
    "receivedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExpressSample_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExpressSample_frontendUserId_fkey"
        FOREIGN KEY ("frontendUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ExpressSample_frontendUserId_carrier_trackingNumber_key"
    ON "ExpressSample"("frontendUserId", "carrier", "trackingNumber");
CREATE INDEX "ExpressSample_frontendUserId_createdAt_id_idx"
    ON "ExpressSample"("frontendUserId", "createdAt", "id");

COMMIT;
