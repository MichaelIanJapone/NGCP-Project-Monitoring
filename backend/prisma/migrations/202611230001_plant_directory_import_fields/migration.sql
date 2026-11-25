ALTER TABLE "Plant"
    ALTER COLUMN "ratedMwacCapacityAsPerDoeFile" TYPE DOUBLE PRECISION,
    ADD COLUMN "connectionSubstationId" TEXT;

CREATE INDEX "Plant_connectionSubstationId_idx" ON "Plant"("connectionSubstationId");

ALTER TABLE "Plant"
    ADD CONSTRAINT "Plant_connectionSubstationId_fkey"
    FOREIGN KEY ("connectionSubstationId") REFERENCES "Substation"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
