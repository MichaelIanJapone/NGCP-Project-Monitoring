CREATE TABLE "ActivityEvent" (
  "id" TEXT PRIMARY KEY,
  "actorId" TEXT NOT NULL REFERENCES "User"("id"),
  "otcaId" TEXT REFERENCES "Otca"("id"),
  "studyId" TEXT REFERENCES "Study"("id"),
  "memoId" TEXT REFERENCES "Memo"("id"),
  "kind" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (num_nonnulls("otcaId", "studyId", "memoId") = 1)
);
CREATE INDEX "ActivityEvent_otcaId_occurredAt_idx" ON "ActivityEvent" ("otcaId", "occurredAt");
CREATE INDEX "ActivityEvent_studyId_occurredAt_idx" ON "ActivityEvent" ("studyId", "occurredAt");
CREATE INDEX "ActivityEvent_memoId_occurredAt_idx" ON "ActivityEvent" ("memoId", "occurredAt");
CREATE TRIGGER "ActivityEvent_immutable" BEFORE UPDATE OR DELETE ON "ActivityEvent"
  FOR EACH ROW EXECUTE FUNCTION ngcp_preserve_history();

CREATE TABLE "SupportingDocument" (
  "id" TEXT PRIMARY KEY,
  "uploaderId" TEXT NOT NULL REFERENCES "User"("id"),
  "otcaId" TEXT REFERENCES "Otca"("id"),
  "studyId" TEXT REFERENCES "Study"("id"),
  "memoId" TEXT REFERENCES "Memo"("id"),
  "name" TEXT NOT NULL,
  "content" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (num_nonnulls("otcaId", "studyId", "memoId") = 1),
  CHECK (octet_length("content") BETWEEN 1 AND 5242880)
);
CREATE INDEX "SupportingDocument_otcaId_idx" ON "SupportingDocument" ("otcaId");
CREATE INDEX "SupportingDocument_studyId_idx" ON "SupportingDocument" ("studyId");
CREATE INDEX "SupportingDocument_memoId_idx" ON "SupportingDocument" ("memoId");

