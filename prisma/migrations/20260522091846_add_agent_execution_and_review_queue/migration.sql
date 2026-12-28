-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "summary" TEXT;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "confidence" TEXT,
ADD COLUMN     "sources" JSONB,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'approved';

-- CreateTable
CREATE TABLE "review_queue" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "generatedAnswer" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "sources" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "adminNotes" TEXT,
    "finalAnswer" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_queue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_executions" (
    "id" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "cancelled" BOOLEAN NOT NULL DEFAULT false,
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "iterations" INTEGER NOT NULL DEFAULT 0,
    "totalCostUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "terminationReason" TEXT,
    "trace" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "agent_executions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_queue_status_idx" ON "review_queue"("status");

-- CreateIndex
CREATE INDEX "review_queue_createdAt_idx" ON "review_queue"("createdAt");

-- CreateIndex
CREATE INDEX "review_queue_status_createdAt_idx" ON "review_queue"("status", "createdAt");

-- CreateIndex
CREATE INDEX "review_queue_messageId_idx" ON "review_queue"("messageId");

-- CreateIndex
CREATE INDEX "review_queue_documentId_idx" ON "review_queue"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "agent_executions_executionId_key" ON "agent_executions"("executionId");

-- CreateIndex
CREATE INDEX "agent_executions_executionId_idx" ON "agent_executions"("executionId");

-- CreateIndex
CREATE INDEX "agent_executions_userId_idx" ON "agent_executions"("userId");

-- CreateIndex
CREATE INDEX "agent_executions_status_idx" ON "agent_executions"("status");

-- CreateIndex
CREATE INDEX "agent_executions_cancelled_idx" ON "agent_executions"("cancelled");

-- CreateIndex
CREATE INDEX "messages_status_idx" ON "messages"("status");
