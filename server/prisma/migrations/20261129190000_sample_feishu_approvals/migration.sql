ALTER TABLE "AiFeishuConfig" ADD COLUMN "sampleApprovalsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LabSampleChangeRequest" ADD COLUMN "reviewChannel" TEXT;

CREATE TABLE "LabSampleFeishuNotice" (
    "requestId" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LabSampleFeishuNotice_pkey" PRIMARY KEY ("requestId"),
    CONSTRAINT "LabSampleFeishuNotice_requestId_fkey" FOREIGN KEY ("requestId")
        REFERENCES "LabSampleChangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "LabSampleFeishuDelivery" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "bindingId" TEXT NOT NULL,
    "bindingRevision" INTEGER NOT NULL,
    "messageId" TEXT,
    "finalSynced" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "LabSampleFeishuDelivery_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LabSampleFeishuDelivery_requestId_fkey" FOREIGN KEY ("requestId")
        REFERENCES "LabSampleFeishuNotice"("requestId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "LabSampleFeishuNotice_nextAttemptAt_idx" ON "LabSampleFeishuNotice"("nextAttemptAt");
CREATE UNIQUE INDEX "LabSampleFeishuDelivery_requestId_bindingId_bindingRevision_key"
    ON "LabSampleFeishuDelivery"("requestId", "bindingId", "bindingRevision");
