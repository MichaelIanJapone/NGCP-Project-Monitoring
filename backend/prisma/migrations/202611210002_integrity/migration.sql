CREATE UNIQUE INDEX "TeamMembership_active_engineer_key"
  ON "TeamMembership" ("engineerId") WHERE "endedAt" IS NULL;
CREATE UNIQUE INDEX "Assignment_active_plant_engineer_key"
  ON "Assignment" ("plantId", "engineerId") WHERE "endedAt" IS NULL;
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_distinct_users_check" CHECK ("engineerId" <> "headId");
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_dates_check" CHECK ("endedAt" >= "startedAt");
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_dates_check" CHECK ("endedAt" >= "startedAt");
ALTER TABLE "Memo" ADD CONSTRAINT "Memo_provenance_check" CHECK (("legacyId" IS NOT NULL) <> ("letterId" IS NOT NULL));
ALTER TABLE "LetterReview" ADD CONSTRAINT "LetterReview_decision_check" CHECK ("decision" IN ('RETURNED', 'APPROVED'));

CREATE FUNCTION ngcp_check_memo_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."letterId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "MemoLetter" l JOIN "LetterReview" r
      ON r."letterId" = l.id AND r."letterVersion" = l.version
    WHERE l.id = NEW."letterId" AND l.status = 'APPROVED'
      AND r.decision = 'APPROVED' AND r."reviewerId" <> l."authorId"
  ) THEN
    RAISE EXCEPTION 'A reviewed and approved Memo letter is required' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "Memo_check_approval" BEFORE INSERT OR UPDATE OF "letterId", "legacyId" ON "Memo"
  FOR EACH ROW EXECUTE FUNCTION ngcp_check_memo_approval();

CREATE FUNCTION ngcp_preserve_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Recorded history is immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "LetterReview_immutable" BEFORE UPDATE OR DELETE ON "LetterReview"
  FOR EACH ROW EXECUTE FUNCTION ngcp_preserve_history();
CREATE TRIGGER "Audit_immutable" BEFORE UPDATE OR DELETE ON "Audit"
  FOR EACH ROW EXECUTE FUNCTION ngcp_preserve_history();

