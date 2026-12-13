-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "request_id" VARCHAR(128);

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

