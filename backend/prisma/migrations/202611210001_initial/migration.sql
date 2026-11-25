-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('MANAGER', 'SENIOR_HEAD', 'ENGINEER');

-- CreateEnum
CREATE TYPE "LetterStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'RETURNED', 'APPROVED');

-- CreateTable
CREATE TABLE "ConnectionCategory" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "categories" TEXT,

    CONSTRAINT "ConnectionCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GeaStatus" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "geaStatus" TEXT,

    CONSTRAINT "GeaStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectionRequirement" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "studyId" TEXT,
    "detailsOfGridConnectionRequirements" TEXT,
    "componentId" TEXT,

    CONSTRAINT "ConnectionRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Memo" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "title" TEXT,
    "engineerId" TEXT,
    "dateAssigned" TIMESTAMP(3),
    "dateStartedByEngineer" TIMESTAMP(3),
    "dateSubmissionForReview" TIMESTAMP(3),
    "dateUploadedToDash" TIMESTAMP(3),
    "dashLink" TEXT,
    "dateForwardedToRra" TIMESTAMP(3),
    "memoCopyLink" TEXT,
    "status" TEXT,
    "memoCounter" TEXT,
    "detailsOfApprovedInterimConnection" TEXT,
    "estimatedTargetCompletionOfInterimConnection" TIMESTAMP(3),
    "newTargetCodEtc" TIMESTAMP(3),
    "remarks" TEXT,
    "letterId" TEXT,

    CONSTRAINT "Memo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemoType" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "memoType" TEXT,

    CONSTRAINT "MemoType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegionDistrict" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "regionDistrict" TEXT,
    "ngcpArea" TEXT,

    CONSTRAINT "RegionDistrict_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Substation" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "grid" TEXT,
    "substationName" TEXT,
    "regionId" TEXT,
    "locationId" TEXT,
    "substationStatus" TEXT,

    CONSTRAINT "Substation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Otca" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "number" INTEGER,
    "status" TEXT,
    "applicationDate" TIMESTAMP(3),
    "engineerId" TEXT,
    "powerPlantNameAsApplied" TEXT,
    "plantCapacityInMwacAsApplied" INTEGER,
    "targetCommercialOperationDateAsApplied" TIMESTAMP(3),
    "plantSLocationLattitude" DECIMAL(65,30),
    "plantSLocationLongitude" DECIMAL(65,30),
    "substationId" TEXT,
    "voltageId" TEXT,
    "methodOfConnection" TEXT,
    "connectionConfiguration" TEXT,
    "proposedConnectionScheme" TEXT,
    "activePassDeadline" TIMESTAMP(3),
    "cotaStartDate" TIMESTAMP(3),
    "cotaStopDate" TIMESTAMP(3),
    "cotaResumeDate" TIMESTAMP(3),
    "cotaSubmissionDateForReview" TIMESTAMP(3),
    "cotaDashUploadingDate" TIMESTAMP(3),
    "cotaDashLink" TEXT,
    "cotaReleasedDateToRra" TIMESTAMP(3),
    "cotaDocumentLink" TEXT,
    "cotaStatus" TEXT,
    "cotaCounterStatus" TEXT,
    "proceedToSisStage" TEXT,
    "studyId" TEXT,

    CONSTRAINT "Otca_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Study" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "sisCode" TEXT,
    "targetStartDateInOos" TIMESTAMP(3),
    "engineerId" TEXT,
    "sisCreatorType" TEXT,
    "providerId" TEXT,
    "sisReportType" TEXT,
    "powerPlantNameAsReflectedInTheSisReport" TEXT,
    "plantCapacityInMwacAsReflectedInTheSisReport" TEXT,
    "actualStartDateOfSisEngineer" TIMESTAMP(3),
    "finalSubmissionDateOfQsp" TIMESTAMP(3),
    "sisSubmissionDateForReview" TIMESTAMP(3),
    "sisDashUploadingDate" TIMESTAMP(3),
    "sisDashLink" TEXT,
    "sisReleasedDateToRra" TIMESTAMP(3),
    "sisStopDate" TIMESTAMP(3),
    "sisResumeDate" TIMESTAMP(3),
    "sisDocumentLink" TEXT,
    "status" TEXT,
    "sisReportCounter" TEXT,
    "sisOtcaCounter" TEXT,
    "categoryId" TEXT,
    "fsStatus" TEXT,

    CONSTRAINT "Study_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Voltage" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "voltageLevel" TEXT,

    CONSTRAINT "Voltage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plant" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "name" TEXT,
    "company" TEXT,
    "typeId" TEXT,
    "ratedMwacCapacityAsPerDoeFile" INTEGER,
    "doeTargetCod" TIMESTAMP(3),
    "plantStatus" TEXT,
    "completionPercent" DECIMAL(65,30),
    "latestCod" TIMESTAMP(3),
    "includedInDoeTaskForce200Projects" TEXT,
    "geaId" TEXT,
    "doeStatus" TEXT,
    "planningRiskStatus" TEXT,
    "connectionStatusId" TEXT,
    "groupImplementor" TEXT,
    "interimCovered" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Plant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Location" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "mainIsland" TEXT,
    "region" TEXT,
    "province" TEXT,
    "municipality" TEXT,
    "combined" TEXT,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlantType" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "plantType" TEXT,
    "plantClassification" TEXT,

    CONSTRAINT "PlantType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Provider" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "qspName" TEXT,

    CONSTRAINT "Provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Personnel" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "name" TEXT,
    "designation" TEXT,
    "group" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "Personnel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectionStatus" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "classification" TEXT,

    CONSTRAINT "ConnectionStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdpProject" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "gridArea" TEXT,
    "name" TEXT,
    "ercStatus" TEXT,
    "etc" TIMESTAMP(3),

    CONSTRAINT "TdpProject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TdpComponent" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER,
    "name" TEXT,
    "projectId" TEXT,
    "etc" TIMESTAMP(3),
    "preconActivities" INTEGER,
    "constructionCompletion" INTEGER,
    "remarks" TEXT,

    CONSTRAINT "TdpComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemoPlantsLink" (
    "ownerId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "MemoPlantsLink_pkey" PRIMARY KEY ("ownerId","targetId")
);

-- CreateTable
CREATE TABLE "MemoTypesLink" (
    "ownerId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "MemoTypesLink_pkey" PRIMARY KEY ("ownerId","targetId")
);

-- CreateTable
CREATE TABLE "OtcaPlantsLink" (
    "ownerId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "OtcaPlantsLink_pkey" PRIMARY KEY ("ownerId","targetId")
);

-- CreateTable
CREATE TABLE "StudyPlantsLink" (
    "ownerId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "StudyPlantsLink_pkey" PRIMARY KEY ("ownerId","targetId")
);

-- CreateTable
CREATE TABLE "PlantLocationsLink" (
    "ownerId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,

    CONSTRAINT "PlantLocationsLink_pkey" PRIMARY KEY ("ownerId","targetId")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "disabled" BOOLEAN NOT NULL DEFAULT false,
    "lockedUntil" TIMESTAMP(3),
    "personnelId" TEXT,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "digest" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "PasswordReset" (
    "digest" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "PasswordReset_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "TeamMembership" (
    "id" TEXT NOT NULL,
    "headId" TEXT NOT NULL,
    "engineerId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "TeamMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "id" TEXT NOT NULL,
    "plantId" TEXT NOT NULL,
    "engineerId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Audit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "event" TEXT NOT NULL,
    "targetId" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemoLetter" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "LetterStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemoLetter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LetterReview" (
    "id" TEXT NOT NULL,
    "letterId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "decision" "LetterStatus" NOT NULL,
    "comment" TEXT,
    "letterVersion" INTEGER NOT NULL,
    "letterTitle" TEXT NOT NULL,
    "letterBody" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LetterReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConnectionCategory_legacyId_key" ON "ConnectionCategory"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "GeaStatus_legacyId_key" ON "GeaStatus"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectionRequirement_legacyId_key" ON "ConnectionRequirement"("legacyId");

-- CreateIndex
CREATE INDEX "ConnectionRequirement_studyId_idx" ON "ConnectionRequirement"("studyId");

-- CreateIndex
CREATE INDEX "ConnectionRequirement_componentId_idx" ON "ConnectionRequirement"("componentId");

-- CreateIndex
CREATE UNIQUE INDEX "Memo_legacyId_key" ON "Memo"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "Memo_letterId_key" ON "Memo"("letterId");

-- CreateIndex
CREATE INDEX "Memo_engineerId_idx" ON "Memo"("engineerId");

-- CreateIndex
CREATE UNIQUE INDEX "MemoType_legacyId_key" ON "MemoType"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "RegionDistrict_legacyId_key" ON "RegionDistrict"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "Substation_legacyId_key" ON "Substation"("legacyId");

-- CreateIndex
CREATE INDEX "Substation_regionId_idx" ON "Substation"("regionId");

-- CreateIndex
CREATE INDEX "Substation_locationId_idx" ON "Substation"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "Otca_legacyId_key" ON "Otca"("legacyId");

-- CreateIndex
CREATE INDEX "Otca_engineerId_idx" ON "Otca"("engineerId");

-- CreateIndex
CREATE INDEX "Otca_substationId_idx" ON "Otca"("substationId");

-- CreateIndex
CREATE INDEX "Otca_voltageId_idx" ON "Otca"("voltageId");

-- CreateIndex
CREATE INDEX "Otca_studyId_idx" ON "Otca"("studyId");

-- CreateIndex
CREATE UNIQUE INDEX "Study_legacyId_key" ON "Study"("legacyId");

-- CreateIndex
CREATE INDEX "Study_engineerId_idx" ON "Study"("engineerId");

-- CreateIndex
CREATE INDEX "Study_providerId_idx" ON "Study"("providerId");

-- CreateIndex
CREATE INDEX "Study_categoryId_idx" ON "Study"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Voltage_legacyId_key" ON "Voltage"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "Plant_legacyId_key" ON "Plant"("legacyId");

-- CreateIndex
CREATE INDEX "Plant_typeId_idx" ON "Plant"("typeId");

-- CreateIndex
CREATE INDEX "Plant_geaId_idx" ON "Plant"("geaId");

-- CreateIndex
CREATE INDEX "Plant_connectionStatusId_idx" ON "Plant"("connectionStatusId");

-- CreateIndex
CREATE UNIQUE INDEX "Location_legacyId_key" ON "Location"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "PlantType_legacyId_key" ON "PlantType"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "Provider_legacyId_key" ON "Provider"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "Personnel_legacyId_key" ON "Personnel"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectionStatus_legacyId_key" ON "ConnectionStatus"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "TdpProject_legacyId_key" ON "TdpProject"("legacyId");

-- CreateIndex
CREATE UNIQUE INDEX "TdpComponent_legacyId_key" ON "TdpComponent"("legacyId");

-- CreateIndex
CREATE INDEX "TdpComponent_projectId_idx" ON "TdpComponent"("projectId");

-- CreateIndex
CREATE INDEX "MemoPlantsLink_targetId_idx" ON "MemoPlantsLink"("targetId");

-- CreateIndex
CREATE INDEX "MemoTypesLink_targetId_idx" ON "MemoTypesLink"("targetId");

-- CreateIndex
CREATE INDEX "OtcaPlantsLink_targetId_idx" ON "OtcaPlantsLink"("targetId");

-- CreateIndex
CREATE INDEX "StudyPlantsLink_targetId_idx" ON "StudyPlantsLink"("targetId");

-- CreateIndex
CREATE INDEX "PlantLocationsLink_targetId_idx" ON "PlantLocationsLink"("targetId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_personnelId_key" ON "User"("personnelId");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "PasswordReset_userId_idx" ON "PasswordReset"("userId");

-- CreateIndex
CREATE INDEX "TeamMembership_headId_endedAt_idx" ON "TeamMembership"("headId", "endedAt");

-- CreateIndex
CREATE INDEX "TeamMembership_engineerId_endedAt_idx" ON "TeamMembership"("engineerId", "endedAt");

-- CreateIndex
CREATE INDEX "Assignment_plantId_endedAt_idx" ON "Assignment"("plantId", "endedAt");

-- CreateIndex
CREATE INDEX "Assignment_engineerId_endedAt_idx" ON "Assignment"("engineerId", "endedAt");

-- CreateIndex
CREATE INDEX "Audit_createdAt_idx" ON "Audit"("createdAt");

-- CreateIndex
CREATE INDEX "MemoLetter_authorId_idx" ON "MemoLetter"("authorId");

-- CreateIndex
CREATE UNIQUE INDEX "LetterReview_letterId_letterVersion_key" ON "LetterReview"("letterId", "letterVersion");

-- AddForeignKey
ALTER TABLE "ConnectionRequirement" ADD CONSTRAINT "ConnectionRequirement_studyId_fkey" FOREIGN KEY ("studyId") REFERENCES "Study"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectionRequirement" ADD CONSTRAINT "ConnectionRequirement_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "TdpComponent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Memo" ADD CONSTRAINT "Memo_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "Personnel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Memo" ADD CONSTRAINT "Memo_letterId_fkey" FOREIGN KEY ("letterId") REFERENCES "MemoLetter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substation" ADD CONSTRAINT "Substation_regionId_fkey" FOREIGN KEY ("regionId") REFERENCES "RegionDistrict"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Substation" ADD CONSTRAINT "Substation_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Otca" ADD CONSTRAINT "Otca_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "Personnel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Otca" ADD CONSTRAINT "Otca_substationId_fkey" FOREIGN KEY ("substationId") REFERENCES "Substation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Otca" ADD CONSTRAINT "Otca_voltageId_fkey" FOREIGN KEY ("voltageId") REFERENCES "Voltage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Otca" ADD CONSTRAINT "Otca_studyId_fkey" FOREIGN KEY ("studyId") REFERENCES "Study"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Study" ADD CONSTRAINT "Study_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "Personnel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Study" ADD CONSTRAINT "Study_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Study" ADD CONSTRAINT "Study_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ConnectionCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plant" ADD CONSTRAINT "Plant_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "PlantType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plant" ADD CONSTRAINT "Plant_geaId_fkey" FOREIGN KEY ("geaId") REFERENCES "GeaStatus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Plant" ADD CONSTRAINT "Plant_connectionStatusId_fkey" FOREIGN KEY ("connectionStatusId") REFERENCES "ConnectionStatus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TdpComponent" ADD CONSTRAINT "TdpComponent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "TdpProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoPlantsLink" ADD CONSTRAINT "MemoPlantsLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Memo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoPlantsLink" ADD CONSTRAINT "MemoPlantsLink_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoTypesLink" ADD CONSTRAINT "MemoTypesLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Memo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoTypesLink" ADD CONSTRAINT "MemoTypesLink_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "MemoType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OtcaPlantsLink" ADD CONSTRAINT "OtcaPlantsLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Otca"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OtcaPlantsLink" ADD CONSTRAINT "OtcaPlantsLink_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyPlantsLink" ADD CONSTRAINT "StudyPlantsLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Study"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyPlantsLink" ADD CONSTRAINT "StudyPlantsLink_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlantLocationsLink" ADD CONSTRAINT "PlantLocationsLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Plant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlantLocationsLink" ADD CONSTRAINT "PlantLocationsLink_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_personnelId_fkey" FOREIGN KEY ("personnelId") REFERENCES "Personnel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordReset" ADD CONSTRAINT "PasswordReset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_headId_fkey" FOREIGN KEY ("headId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMembership" ADD CONSTRAINT "TeamMembership_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "Plant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_engineerId_fkey" FOREIGN KEY ("engineerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Audit" ADD CONSTRAINT "Audit_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemoLetter" ADD CONSTRAINT "MemoLetter_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LetterReview" ADD CONSTRAINT "LetterReview_letterId_fkey" FOREIGN KEY ("letterId") REFERENCES "MemoLetter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LetterReview" ADD CONSTRAINT "LetterReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
