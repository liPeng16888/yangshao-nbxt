-- CreateTable
CREATE TABLE "AiAutomationPermission" (
    "userId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAutomationPermission_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AiAutomationDestination" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "allowedUserIds" JSONB NOT NULL,
    "ownerIds" JSONB NOT NULL,
    "rules" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAutomationDestination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAutomationTask" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "creatorRole" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "nextRunAt" TIMESTAMP(3),
    "lastError" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAutomationTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAutomationDraft" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "conversationId" TEXT,
    "taskId" TEXT,
    "baseVersion" INTEGER,
    "definition" JSONB NOT NULL,
    "authorityHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "confirmedTaskId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiAutomationDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAutomationRun" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskVersion" INTEGER NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "runKey" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "authorityHash" TEXT,
    "reportCipher" TEXT,
    "expiresAt" TIMESTAMP(3),
    "error" TEXT,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAutomationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAutomationDelivery" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "destinationId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sendingAt" TIMESTAMP(3),
    "messageId" TEXT,
    "error" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAutomationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AiAutomationDestination_chatId_key" ON "AiAutomationDestination"("chatId");

-- CreateIndex
CREATE INDEX "AiAutomationTask_status_nextRunAt_idx" ON "AiAutomationTask"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "AiAutomationTask_creatorId_deletedAt_idx" ON "AiAutomationTask"("creatorId", "deletedAt");

-- CreateIndex
CREATE INDEX "AiAutomationDraft_actorId_conversationId_status_idx" ON "AiAutomationDraft"("actorId", "conversationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AiAutomationRun_runKey_key" ON "AiAutomationRun"("runKey");

-- CreateIndex
CREATE INDEX "AiAutomationRun_status_leaseUntil_idx" ON "AiAutomationRun"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "AiAutomationRun_taskId_scheduledFor_idx" ON "AiAutomationRun"("taskId", "scheduledFor");

-- CreateIndex
CREATE INDEX "AiAutomationDelivery_status_nextAttemptAt_idx" ON "AiAutomationDelivery"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiAutomationDelivery_runId_destinationId_key" ON "AiAutomationDelivery"("runId", "destinationId");

-- AddForeignKey
ALTER TABLE "AiAutomationRun" ADD CONSTRAINT "AiAutomationRun_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AiAutomationTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAutomationDelivery" ADD CONSTRAINT "AiAutomationDelivery_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiAutomationRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
