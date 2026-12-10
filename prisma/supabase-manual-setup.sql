-- Turfcut M0–M7 (with M4.1), C1 and the rate-limit store — manual Supabase setup (one paste), FRESH databases only.
-- Generated from prisma/schema.prisma + prisma/seed.ts on 2026-10-02.
-- Paste the entire file into the Supabase SQL editor and run it.
-- The DDL is not re-runnable. Existing database? Run the m1-, m1-profile-, m2-, m3-,
-- m4-0-rls-lockdown, m4-, m4-1-hardening, m5-migration, m5-1-history-lock, m6-migration, m7-migration and c1-roles.sql files in order, then manual-seed.sql (idempotent).
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "public"."Role" AS ENUM ('WORKER', 'OWNER', 'RECRUITER', 'COMPLIANCE', 'SUPERVISOR', 'FINANCE', 'PUBLISHER', 'CUSTOM');

-- CreateEnum
CREATE TYPE "public"."VerificationLevel" AS ENUM ('PLATFORM', 'ORGANIZATION', 'IMPORTED', 'SELF_REPORTED');

-- CreateEnum
CREATE TYPE "public"."VisibilityMode" AS ENUM ('PRIVATE', 'MATCHING_ONLY', 'APPLIED_TO', 'APPROVED_RECRUITERS');

-- CreateEnum
CREATE TYPE "public"."JobType" AS ENUM ('PETITION', 'CANVASS', 'PHONE');

-- CreateEnum
CREATE TYPE "public"."JobStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'PAUSED', 'CLOSED');

-- CreateEnum
CREATE TYPE "public"."CompensationMethod" AS ENUM ('HOURLY', 'SHIFT_RATE', 'PER_UNIT', 'VOLUNTEER');

-- CreateEnum
CREATE TYPE "public"."EngagementStatus" AS ENUM ('APPLIED', 'INVITED', 'CLAIMED', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'OFFERED', 'DECLINED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "public"."ShiftStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "public"."WorkEventType" AS ENUM ('CHECK_IN', 'CHECK_OUT', 'PAUSE_START', 'PAUSE_END', 'DOOR_KNOCK', 'CONTACT', 'SIGNATURE_SUBMITTED', 'CALL', 'INTERVIEW', 'PACKET_PICKUP', 'PACKET_RETURN', 'BATCH_COUNT', 'INCIDENT', 'CORRECTION', 'SHIFT_CANCELLED', 'NOTE', 'APP_COUNTS', 'PACKET_HELD', 'SIGNATURE_UNDONE', 'LOCATION_SHARING');

-- CreateEnum
CREATE TYPE "public"."ValidationStatus" AS ENUM ('APPROVED', 'REJECTED', 'FLAGGED');

-- CreateEnum
CREATE TYPE "public"."PayoutKind" AS ENUM ('SHIFT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "public"."PayoutEventType" AS ENUM ('APPROVED', 'HELD', 'RELEASED', 'VOIDED', 'TRANSFER_STARTED', 'PAID', 'TRANSFER_FAILED', 'REVERSED');

-- CreateEnum
CREATE TYPE "public"."DisputeOutcome" AS ENUM ('KEPT', 'ADJUSTED', 'REREVIEWED');

-- CreateEnum
CREATE TYPE "public"."ConversationKind" AS ENUM ('DIRECT', 'GROUP');

-- CreateEnum
CREATE TYPE "public"."ParticipantRole" AS ENUM ('WORKER', 'MANAGER');

-- CreateEnum
CREATE TYPE "public"."RevisionKind" AS ENUM ('EDIT', 'DELETE');

-- CreateTable
CREATE TABLE "public"."Profile" (
    "id" UUID NOT NULL,
    "role" "public"."Role" NOT NULL,
    "orgId" UUID,
    "displayName" TEXT,
    "closedAt" TIMESTAMP(3),
    "staffSince" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Worker" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "phone" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "stripeAccountId" TEXT,
    "payoutsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "payoutsCheckedAt" TIMESTAMP(3),

    CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ExperienceRecord" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "organizationName" TEXT,
    "campaign" TEXT NOT NULL,
    "campaignType" TEXT,
    "experienceGroup" TEXT,
    "role" TEXT NOT NULL,
    "channel" TEXT,
    "state" VARCHAR(2),
    "countyOrDistrict" TEXT,
    "turfType" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "completedShifts" INTEGER,
    "activeHours" DOUBLE PRECISION,
    "unitType" TEXT NOT NULL,
    "unitCount" INTEGER NOT NULL,
    "approvedCount" INTEGER,
    "referenceContact" TEXT,
    "verificationLevel" "public"."VerificationLevel" NOT NULL DEFAULT 'SELF_REPORTED',
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExperienceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PoliticalPreference" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "visibilityMode" "public"."VisibilityMode" NOT NULL,
    "identityLabels" JSONB,
    "partyRelationship" JSONB,
    "issuePositions" JSONB,
    "campaignBoundaries" JSONB,
    "consentVersion" INTEGER NOT NULL DEFAULT 1,
    "expiresAt" TIMESTAMP(3),
    "consentTextVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PoliticalPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Organization" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "approvedAt" TIMESTAMP(3),
    "contractorTermsSignedAt" TIMESTAMP(3),
    "classificationReviewedAt" TIMESTAMP(3),
    "legalContact" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."JurisdictionProfile" (
    "id" UUID NOT NULL,
    "state" TEXT NOT NULL,
    "locality" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "approvedAt" TIMESTAMP(3),
    "effectiveFrom" TIMESTAMP(3),
    "approvalExpiresAt" TIMESTAMP(3),
    "rules" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "approvedById" UUID,
    "supersededAt" TIMESTAMP(3),

    CONSTRAINT "JurisdictionProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Job" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "jurisdictionId" UUID NOT NULL,
    "type" "public"."JobType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "public"."JobStatus" NOT NULL DEFAULT 'DRAFT',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "geography" JSONB,
    "compensationMethod" "public"."CompensationMethod" NOT NULL DEFAULT 'HOURLY',
    "payRateCents" INTEGER,
    "headcount" INTEGER,
    "hiringMethod" JSONB,
    "requirements" JSONB,
    "campaignDisclosure" JSONB,
    "supportContacts" JSONB,
    "measureIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cancellationNoticeHours" INTEGER NOT NULL DEFAULT 24,
    "launch" JSONB,
    "tools" JSONB,
    "publishedAt" TIMESTAMP(3),
    "providesTraining" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Engagement" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "status" "public"."EngagementStatus" NOT NULL DEFAULT 'APPLIED',
    "applicationSnapshot" JSONB,
    "hiredById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Engagement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Shift" (
    "id" UUID NOT NULL,
    "engagementId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "public"."ShiftStatus" NOT NULL DEFAULT 'SCHEDULED',
    "checkInAt" TIMESTAMP(3),
    "checkOutAt" TIMESTAMP(3),
    "stagingLocation" TEXT,
    "stagingLat" DOUBLE PRECISION,
    "stagingLng" DOUBLE PRECISION,
    "supervisorId" UUID,
    "turfArea" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."WorkEvent" (
    "id" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "type" "public"."WorkEventType" NOT NULL,
    "payload" JSONB NOT NULL,
    "actorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientId" UUID,
    "receivedAt" TIMESTAMP(3),

    CONSTRAINT "WorkEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Validation" (
    "id" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "workEventId" UUID,
    "status" "public"."ValidationStatus" NOT NULL,
    "reason" TEXT,
    "reviewerId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Validation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProfileMetric" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "metrics" JSONB NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProfileMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Payout" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "engagementId" UUID,
    "shiftId" UUID,
    "validationId" UUID,
    "kind" "public"."PayoutKind" NOT NULL DEFAULT 'SHIFT',
    "amountCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "basis" JSONB,
    "adjustsId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PayoutEvent" (
    "id" UUID NOT NULL,
    "payoutId" UUID NOT NULL,
    "type" "public"."PayoutEventType" NOT NULL,
    "actorId" UUID,
    "reason" TEXT,
    "transferId" UUID,
    "providerRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayoutEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PayoutTransfer" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "destination" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- M9 (prisma/m9-money.sql): the worker's receipt number, counted per organization.
    "receiptNo" INTEGER NOT NULL,
    CONSTRAINT "PayoutTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PayDispute" (
    "id" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "payoutId" UUID,
    "openedById" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayDispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PayDisputeResolution" (
    "id" UUID NOT NULL,
    "disputeId" UUID NOT NULL,
    "outcome" "public"."DisputeOutcome" NOT NULL,
    "response" TEXT NOT NULL,
    "resolvedById" UUID NOT NULL,
    "adjustmentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayDisputeResolution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProviderEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AuditEvent" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Conversation" (
    "id" UUID NOT NULL,
    "kind" "public"."ConversationKind" NOT NULL,
    "orgId" UUID NOT NULL,
    "engagementId" UUID,
    "name" TEXT,
    "createdById" UUID NOT NULL,
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ConversationJob" (
    "conversationId" UUID NOT NULL,
    "jobId" UUID NOT NULL,

    CONSTRAINT "ConversationJob_pkey" PRIMARY KEY ("conversationId","jobId")
);

-- CreateTable
CREATE TABLE "public"."ConversationParticipant" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "role" "public"."ParticipantRole" NOT NULL,
    "addedById" UUID NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedById" UUID,
    "lastReadAt" TIMESTAMP(3),

    CONSTRAINT "ConversationParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Message" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "attachmentPath" TEXT,
    "attachmentName" TEXT,
    "attachmentType" TEXT,
    "attachmentSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."MessageRevision" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "kind" "public"."RevisionKind" NOT NULL,
    "body" TEXT,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."MessageReport" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "bodySnapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,

    CONSTRAINT "MessageReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ProfileBlock" (
    "id" UUID NOT NULL,
    "blockerId" UUID NOT NULL,
    "blockedId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liftedAt" TIMESTAMP(3),

    CONSTRAINT "ProfileBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Profile_orgId_idx" ON "public"."Profile"("orgId");

-- CreateIndex
CREATE UNIQUE INDEX "Worker_profileId_key" ON "public"."Worker"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "Worker_stripeAccountId_key" ON "public"."Worker"("stripeAccountId");

-- CreateIndex
CREATE INDEX "ExperienceRecord_workerId_idx" ON "public"."ExperienceRecord"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "PoliticalPreference_workerId_consentVersion_key" ON "public"."PoliticalPreference"("workerId", "consentVersion");

-- CreateIndex
CREATE UNIQUE INDEX "JurisdictionProfile_state_locality_version_key" ON "public"."JurisdictionProfile"("state", "locality", "version");

-- CreateIndex
CREATE INDEX "Job_orgId_status_idx" ON "public"."Job"("orgId", "status");

-- CreateIndex
CREATE INDEX "Job_jurisdictionId_idx" ON "public"."Job"("jurisdictionId");

-- CreateIndex
CREATE UNIQUE INDEX "Engagement_jobId_workerId_key" ON "public"."Engagement"("jobId", "workerId");

-- CreateIndex
CREATE INDEX "Engagement_workerId_idx" ON "public"."Engagement"("workerId");

-- CreateIndex
CREATE INDEX "Engagement_hiredById_idx" ON "public"."Engagement"("hiredById");

-- CreateIndex
CREATE INDEX "Shift_engagementId_startsAt_idx" ON "public"."Shift"("engagementId", "startsAt");

-- CreateIndex
CREATE INDEX "WorkEvent_shiftId_createdAt_idx" ON "public"."WorkEvent"("shiftId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkEvent_clientId_key" ON "public"."WorkEvent"("clientId");

-- CreateIndex
CREATE INDEX "Validation_shiftId_idx" ON "public"."Validation"("shiftId");

-- CreateIndex
CREATE INDEX "ProfileMetric_workerId_idx" ON "public"."ProfileMetric"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "ProfileMetric_workerId_version_key" ON "public"."ProfileMetric"("workerId", "version");

-- CreateIndex
CREATE INDEX "Payout_workerId_createdAt_idx" ON "public"."Payout"("workerId", "createdAt");

-- CreateIndex
CREATE INDEX "Payout_orgId_createdAt_idx" ON "public"."Payout"("orgId", "createdAt");

-- CreateIndex
CREATE INDEX "Payout_shiftId_idx" ON "public"."Payout"("shiftId");

-- CreateIndex
CREATE INDEX "Payout_engagementId_idx" ON "public"."Payout"("engagementId");

-- CreateIndex
CREATE INDEX "Payout_adjustsId_idx" ON "public"."Payout"("adjustsId");

-- CreateIndex
CREATE INDEX "PayoutEvent_payoutId_createdAt_idx" ON "public"."PayoutEvent"("payoutId", "createdAt");

-- CreateIndex
CREATE INDEX "PayoutEvent_transferId_idx" ON "public"."PayoutEvent"("transferId");

-- CreateIndex
CREATE INDEX "PayoutTransfer_orgId_createdAt_idx" ON "public"."PayoutTransfer"("orgId", "createdAt");
CREATE UNIQUE INDEX "PayoutTransfer_orgId_receiptNo_key" ON "public"."PayoutTransfer"("orgId", "receiptNo");

-- CreateIndex
CREATE INDEX "PayoutTransfer_workerId_createdAt_idx" ON "public"."PayoutTransfer"("workerId", "createdAt");

-- CreateIndex
CREATE INDEX "PayDispute_orgId_createdAt_idx" ON "public"."PayDispute"("orgId", "createdAt");

-- CreateIndex
CREATE INDEX "PayDispute_shiftId_idx" ON "public"."PayDispute"("shiftId");

-- CreateIndex
CREATE INDEX "PayDispute_workerId_idx" ON "public"."PayDispute"("workerId");

-- CreateIndex
CREATE INDEX "PayDispute_payoutId_idx" ON "public"."PayDispute"("payoutId");

-- CreateIndex
CREATE UNIQUE INDEX "PayDisputeResolution_disputeId_key" ON "public"."PayDisputeResolution"("disputeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayDisputeResolution_adjustmentId_key" ON "public"."PayDisputeResolution"("adjustmentId");

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_idx" ON "public"."AuditEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditEvent_createdAt_idx" ON "public"."AuditEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_engagementId_key" ON "public"."Conversation"("engagementId");

-- CreateIndex
CREATE INDEX "Conversation_orgId_kind_idx" ON "public"."Conversation"("orgId", "kind");

-- CreateIndex
CREATE INDEX "ConversationJob_jobId_idx" ON "public"."ConversationJob"("jobId");

-- CreateIndex
CREATE INDEX "ConversationParticipant_profileId_idx" ON "public"."ConversationParticipant"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationParticipant_conversationId_profileId_key" ON "public"."ConversationParticipant"("conversationId", "profileId");

-- CreateIndex
CREATE INDEX "Message_conversationId_createdAt_idx" ON "public"."Message"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "Message_senderId_idx" ON "public"."Message"("senderId");

-- CreateIndex
CREATE INDEX "MessageRevision_messageId_createdAt_idx" ON "public"."MessageRevision"("messageId", "createdAt");

-- CreateIndex
CREATE INDEX "MessageRevision_conversationId_createdAt_idx" ON "public"."MessageRevision"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "MessageReport_orgId_createdAt_idx" ON "public"."MessageReport"("orgId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MessageReport_messageId_reporterId_key" ON "public"."MessageReport"("messageId", "reporterId");

-- CreateIndex
CREATE INDEX "ProfileBlock_blockedId_idx" ON "public"."ProfileBlock"("blockedId");

-- AddForeignKey
ALTER TABLE "public"."Profile" ADD CONSTRAINT "Profile_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Worker" ADD CONSTRAINT "Worker_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ExperienceRecord" ADD CONSTRAINT "ExperienceRecord_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PoliticalPreference" ADD CONSTRAINT "PoliticalPreference_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Job" ADD CONSTRAINT "Job_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Job" ADD CONSTRAINT "Job_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "public"."JurisdictionProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Engagement" ADD CONSTRAINT "Engagement_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Engagement" ADD CONSTRAINT "Engagement_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Engagement" ADD CONSTRAINT "Engagement_hiredById_fkey" FOREIGN KEY ("hiredById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Shift" ADD CONSTRAINT "Shift_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WorkEvent" ADD CONSTRAINT "WorkEvent_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "public"."Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Validation" ADD CONSTRAINT "Validation_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "public"."Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ProfileMetric" ADD CONSTRAINT "ProfileMetric_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payout" ADD CONSTRAINT "Payout_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payout" ADD CONSTRAINT "Payout_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payout" ADD CONSTRAINT "Payout_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payout" ADD CONSTRAINT "Payout_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "public"."Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payout" ADD CONSTRAINT "Payout_validationId_fkey" FOREIGN KEY ("validationId") REFERENCES "public"."Validation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payout" ADD CONSTRAINT "Payout_adjustsId_fkey" FOREIGN KEY ("adjustsId") REFERENCES "public"."Payout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayoutEvent" ADD CONSTRAINT "PayoutEvent_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "public"."Payout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayoutEvent" ADD CONSTRAINT "PayoutEvent_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "public"."PayoutTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayoutTransfer" ADD CONSTRAINT "PayoutTransfer_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayoutTransfer" ADD CONSTRAINT "PayoutTransfer_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayDispute" ADD CONSTRAINT "PayDispute_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "public"."Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayDispute" ADD CONSTRAINT "PayDispute_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayDispute" ADD CONSTRAINT "PayDispute_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayDispute" ADD CONSTRAINT "PayDispute_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "public"."Payout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayDisputeResolution" ADD CONSTRAINT "PayDisputeResolution_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "public"."PayDispute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."PayDisputeResolution" ADD CONSTRAINT "PayDisputeResolution_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "public"."Payout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Conversation" ADD CONSTRAINT "Conversation_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Conversation" ADD CONSTRAINT "Conversation_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ConversationJob" ADD CONSTRAINT "ConversationJob_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "public"."Conversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ConversationJob" ADD CONSTRAINT "ConversationJob_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ConversationParticipant" ADD CONSTRAINT "ConversationParticipant_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "public"."Conversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ConversationParticipant" ADD CONSTRAINT "ConversationParticipant_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "public"."Conversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Message" ADD CONSTRAINT "Message_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."MessageRevision" ADD CONSTRAINT "MessageRevision_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "public"."Message"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."MessageReport" ADD CONSTRAINT "MessageReport_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "public"."Message"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ProfileBlock" ADD CONSTRAINT "ProfileBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ProfileBlock" ADD CONSTRAINT "ProfileBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---- Security (M4): Data API lockdown + messaging integrity and read policies ----
ALTER TABLE "public"."Profile"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Worker"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ExperienceRecord"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PoliticalPreference" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Organization"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."JurisdictionProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Job"                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Engagement"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Shift"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."WorkEvent"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Validation"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ProfileMetric"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Payout"              ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."AuditEvent"          ENABLE ROW LEVEL SECURITY;

-- Defense in depth: take back the table privileges Supabase grants the API
-- roles by default, now and for tables created later — so a future table
-- that forgets RLS still isn't exposed. (Tables the app intends to expose
-- to clients, like Message for Realtime, are granted explicitly.)
REVOKE ALL ON ALL TABLES IN SCHEMA "public" FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
-- Postgres also grants EXECUTE on every new function to PUBLIC, globally; a
-- per-schema default can't take that back. So Turfcut keeps its functions
-- in "turfcut_private" (not exposed) and revokes PUBLIC on each one.
-- Re-running this after m4-migration.sql must not cut off chat Realtime:
-- restore the one deliberate client grant (still filtered by RLS policies).
DO $$
BEGIN
  IF to_regclass('"public"."Message"') IS NOT NULL THEN
    GRANT SELECT ("id", "conversationId", "createdAt") ON "public"."Message" TO authenticated;
    GRANT SELECT ("id", "messageId", "conversationId", "createdAt") ON "public"."MessageRevision" TO authenticated;
  END IF;
  -- S1: campaign profiles and live posts are public (prisma/s1-social.sql), column by column.
  IF to_regclass('"public"."CampaignProfile"') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA "turfcut_private" TO anon;
    GRANT SELECT ("id", "handle", "displayName", "bio", "avatarKey", "headerKey", "publishedAt", "createdAt", "updatedAt") ON "public"."CampaignProfile" TO anon, authenticated;
    GRANT SELECT ("id", "profileId", "body", "jobId", "pinnedAt", "createdAt", "editedAt") ON "public"."CampaignPost" TO anon, authenticated;
  END IF;
  -- S4: facts behind live talking points and PUBLIC resources are public too (prisma/s4-briefing.sql).
  IF to_regclass('"public"."TalkingPointFact"') IS NOT NULL THEN
    GRANT SELECT ("id", "postId", "body", "sourceUrl", "position", "createdAt", "updatedAt") ON "public"."TalkingPointFact" TO anon, authenticated;
    GRANT SELECT ("id", "profileId", "kind", "audience", "title", "body", "position", "createdAt", "updatedAt") ON "public"."CampaignResource" TO anon, authenticated;
  END IF;
END $$;

-- One active block per pair; lifted blocks stay as history.
CREATE UNIQUE INDEX "ProfileBlock_active_pair" ON "public"."ProfileBlock"("blockerId", "blockedId") WHERE "liftedAt" IS NULL;
-- Owners' open-reports list.
CREATE INDEX "MessageReport_open" ON "public"."MessageReport"("orgId", "createdAt") WHERE "resolvedAt" IS NULL;

-- Shape checks.
ALTER TABLE "public"."Conversation" ADD CONSTRAINT "Conversation_kind_shape" CHECK (
  ("kind" = 'DIRECT' AND "engagementId" IS NOT NULL) OR ("kind" = 'GROUP' AND "engagementId" IS NULL AND "name" IS NOT NULL));
ALTER TABLE "public"."Message" ADD CONSTRAINT "Message_body_length" CHECK (char_length("body") <= 4000);
ALTER TABLE "public"."MessageRevision" ADD CONSTRAINT "MessageRevision_shape" CHECK (
  ("kind" = 'EDIT' AND "body" IS NOT NULL AND char_length("body") <= 4000) OR ("kind" = 'DELETE' AND "body" IS NULL));

-- Turfcut's database functions live in a schema the Data API doesn't expose
-- (never callable as RPC).
CREATE SCHEMA IF NOT EXISTS "turfcut_private";
REVOKE ALL ON SCHEMA "turfcut_private" FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA "turfcut_private" TO authenticated;

-- Append-only, enforced: messages and their revisions are never changed or removed.
CREATE OR REPLACE FUNCTION "turfcut_private"."append_only"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP USING ERRCODE = 'insufficient_privilege';
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."append_only"() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER "Message_append_only" BEFORE UPDATE OR DELETE ON "public"."Message"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "MessageRevision_append_only" BEFORE UPDATE OR DELETE ON "public"."MessageRevision"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();

-- Copied columns always match their message: Realtime filters revisions by
-- conversationId, and reports are routed by orgId.
CREATE OR REPLACE FUNCTION "turfcut_private"."copy_message_scope"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  SELECT m."conversationId" INTO STRICT NEW."conversationId" FROM "public"."Message" m WHERE m."id" = NEW."messageId";
  IF TG_TABLE_NAME = 'MessageReport' THEN
    SELECT c."orgId" INTO STRICT NEW."orgId" FROM "public"."Conversation" c WHERE c."id" = NEW."conversationId";
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."copy_message_scope"() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER "MessageRevision_scope" BEFORE INSERT ON "public"."MessageRevision"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."copy_message_scope"();
CREATE TRIGGER "MessageReport_scope" BEFORE INSERT ON "public"."MessageReport"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."copy_message_scope"();

-- Access ends with the job or the role, whatever path makes the change: a
-- frozen member must not keep reading new messages (here, over Realtime, or
-- the Data API). Removal keeps their history up to now, read-only.
-- Staff who leave the org, or stop being owner/recruiter/supervisor, are
-- removed from every conversation they manage there.
CREATE OR REPLACE FUNCTION "turfcut_private"."end_staff_chat_access"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE "public"."ConversationParticipant" p
     SET "removedAt" = (clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3)
    FROM "public"."Conversation" c
   WHERE c."id" = p."conversationId" AND p."profileId" = NEW."id" AND p."role" = 'MANAGER' AND p."removedAt" IS NULL
     AND (NEW."orgId" IS DISTINCT FROM c."orgId" OR NEW."role"::text NOT IN ('OWNER', 'RECRUITER', 'SUPERVISOR'));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."end_staff_chat_access"() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER "Profile_end_chat_access" AFTER UPDATE OF "orgId", "role" ON "public"."Profile"
  FOR EACH ROW WHEN (OLD."orgId" IS DISTINCT FROM NEW."orgId" OR OLD."role" IS DISTINCT FROM NEW."role")
  EXECUTE FUNCTION "turfcut_private"."end_staff_chat_access"();

-- A worker whose hire ends leaves each team chat where they're no longer
-- hired on any of its jobs. (Their direct thread freezes for both sides by
-- the engagement's status, so nothing new is posted there.)
CREATE OR REPLACE FUNCTION "turfcut_private"."end_worker_chat_access"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Serialize per worker: two of their hires ending at once must not each
  -- see the other as still active. The UPDATE below runs after the wait,
  -- with a fresh snapshot.
  PERFORM pg_advisory_xact_lock(hashtext('chat-worker:' || NEW."workerId"::text));
  UPDATE "public"."ConversationParticipant" p
     SET "removedAt" = (clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3)
    FROM "public"."Worker" w, "public"."ConversationJob" cj
   WHERE w."id" = NEW."workerId" AND p."profileId" = w."profileId" AND p."role" = 'WORKER' AND p."removedAt" IS NULL
     AND cj."conversationId" = p."conversationId" AND cj."jobId" = NEW."jobId"
     AND NOT EXISTS (
       SELECT 1 FROM "public"."ConversationJob" cj2 JOIN "public"."Engagement" e ON e."jobId" = cj2."jobId"
        WHERE cj2."conversationId" = p."conversationId" AND e."workerId" = NEW."workerId" AND e."status" IN ('ACTIVE', 'CLAIMED'));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."end_worker_chat_access"() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER "Engagement_end_chat_access" AFTER UPDATE OF "status" ON "public"."Engagement"
  FOR EACH ROW WHEN (OLD."status" IN ('ACTIVE', 'CLAIMED') AND NEW."status" NOT IN ('ACTIVE', 'CLAIMED'))
  EXECUTE FUNCTION "turfcut_private"."end_worker_chat_access"();

-- RLS: deny-by-default on every new table.
ALTER TABLE "public"."Conversation"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ConversationJob"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ConversationParticipant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Message"                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."MessageRevision"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."MessageReport"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ProfileBlock"            ENABLE ROW LEVEL SECURITY;

-- Policy helpers (below): SECURITY DEFINER so they can read the participant
-- and block tables; search_path empty, every name qualified.

-- Can the signed-in user see something that happened at p_at in this
-- conversation, by p_author? Participant (and, if removed, p_at before the
-- removal), and p_author wasn't blocked by them at p_at.
CREATE OR REPLACE FUNCTION "turfcut_private"."can_see"(p_conversation uuid, p_author uuid, p_at timestamp)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
           SELECT 1 FROM "public"."ConversationParticipant" p
             JOIN "public"."Conversation" c ON c."id" = p."conversationId"
            WHERE p."conversationId" = p_conversation AND p."profileId" = auth.uid()
              AND (p."removedAt" IS NULL OR p_at <= p."removedAt")
              -- A contact who takes over a direct thread reads it from when they joined.
              AND (c."kind" = 'GROUP' OR p."role" = 'WORKER' OR p_at >= p."addedAt"))
     AND NOT EXISTS (
           SELECT 1 FROM "public"."ProfileBlock" b
            WHERE b."blockerId" = auth.uid() AND b."blockedId" = p_author
              AND b."createdAt" <= p_at AND (b."liftedAt" IS NULL OR p_at < b."liftedAt"));
$$;

-- A revision is visible if its message is, and the revision itself happened
-- inside the viewer's window and wasn't made by someone they had blocked.
CREATE OR REPLACE FUNCTION "turfcut_private"."can_see_revision"(p_message uuid, p_actor uuid, p_at timestamp)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT "turfcut_private"."can_see"(m."conversationId", m."senderId", m."createdAt")
                          AND "turfcut_private"."can_see"(m."conversationId", p_actor, p_at)
                     FROM "public"."Message" m WHERE m."id" = p_message), false);
$$;

REVOKE ALL ON FUNCTION "turfcut_private"."can_see"(uuid, uuid, timestamp) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION "turfcut_private"."can_see_revision"(uuid, uuid, timestamp) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION "turfcut_private"."can_see"(uuid, uuid, timestamp) TO authenticated;
GRANT EXECUTE ON FUNCTION "turfcut_private"."can_see_revision"(uuid, uuid, timestamp) TO authenticated;

-- Only these two tables are readable by signed-in clients (for Realtime),
-- only their ids and times (never message text), and only through these
-- policies. Nothing is granted to anon. (M4.1)
GRANT SELECT ("id", "conversationId", "createdAt") ON "public"."Message" TO authenticated;
GRANT SELECT ("id", "messageId", "conversationId", "createdAt") ON "public"."MessageRevision" TO authenticated;

CREATE POLICY "participants read messages" ON "public"."Message"
  FOR SELECT TO authenticated
  USING ("turfcut_private"."can_see"("conversationId", "senderId", "createdAt"));

-- Tombstones aren't filtered by blocks (a NULL actor never matches a block).
CREATE POLICY "participants read revisions" ON "public"."MessageRevision"
  FOR SELECT TO authenticated
  USING ("turfcut_private"."can_see_revision"("messageId", CASE WHEN "kind" = 'DELETE' THEN NULL ELSE "actorId" END, "createdAt"));

-- No truncating chat history; consent and metric versions are never edited
-- or wiped (M4.1).
CREATE TRIGGER "Message_no_truncate" BEFORE TRUNCATE ON "public"."Message"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "MessageRevision_no_truncate" BEFORE TRUNCATE ON "public"."MessageRevision"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PoliticalPreference_no_update" BEFORE UPDATE ON "public"."PoliticalPreference"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PoliticalPreference_no_truncate" BEFORE TRUNCATE ON "public"."PoliticalPreference"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "ProfileMetric_no_update" BEFORE UPDATE ON "public"."ProfileMetric"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "ProfileMetric_no_truncate" BEFORE TRUNCATE ON "public"."ProfileMetric"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- ---- Security (M5): payout integrity, append-only, RLS ----

-- Shape checks.
ALTER TABLE "public"."Payout" ADD CONSTRAINT "Payout_kind_shape" CHECK (
  ("kind" = 'SHIFT' AND "amountCents" >= 0 AND "adjustsId" IS NULL)
  OR ("kind" = 'ADJUSTMENT' AND "amountCents" <> 0 AND ("adjustsId" IS NOT NULL OR "shiftId" IS NOT NULL)));
ALTER TABLE "public"."PayoutTransfer" ADD CONSTRAINT "PayoutTransfer_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "public"."PayDispute" ADD CONSTRAINT "PayDispute_reason_length" CHECK (char_length("reason") BETWEEN 1 AND 1000);
ALTER TABLE "public"."PayDisputeResolution" ADD CONSTRAINT "PayDisputeResolution_response_length" CHECK (char_length("response") BETWEEN 1 AND 1000);
ALTER TABLE "public"."PayDisputeResolution" ADD CONSTRAINT "PayDisputeResolution_adjustment_shape" CHECK (("outcome" = 'ADJUSTED') = ("adjustmentId" IS NOT NULL));
-- One shift pay line per supervisor approval (a double-click can't pay twice).
CREATE UNIQUE INDEX "Payout_shift_validation_key" ON "public"."Payout"("validationId") WHERE "kind" = 'SHIFT';

-- Append-only, enforced by the database (the function is M4's).
CREATE TRIGGER "Payout_append_only" BEFORE UPDATE OR DELETE ON "public"."Payout"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayoutEvent_append_only" BEFORE UPDATE OR DELETE ON "public"."PayoutEvent"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayoutTransfer_append_only" BEFORE UPDATE OR DELETE ON "public"."PayoutTransfer"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayDispute_append_only" BEFORE UPDATE OR DELETE ON "public"."PayDispute"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayDisputeResolution_append_only" BEFORE UPDATE OR DELETE ON "public"."PayDisputeResolution"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "ProviderEvent_append_only" BEFORE UPDATE OR DELETE ON "public"."ProviderEvent"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();

CREATE TRIGGER "Payout_no_truncate" BEFORE TRUNCATE ON "public"."Payout"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayoutEvent_no_truncate" BEFORE TRUNCATE ON "public"."PayoutEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayoutTransfer_no_truncate" BEFORE TRUNCATE ON "public"."PayoutTransfer"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayDispute_no_truncate" BEFORE TRUNCATE ON "public"."PayDispute"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "PayDisputeResolution_no_truncate" BEFORE TRUNCATE ON "public"."PayDisputeResolution"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "ProviderEvent_no_truncate" BEFORE TRUNCATE ON "public"."ProviderEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- RLS: deny-by-default; no policies, no grants. Pay records are read and
-- written only by the server.
ALTER TABLE "public"."PayoutEvent"          ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PayoutTransfer"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PayDispute"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PayDisputeResolution" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ProviderEvent"        ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."PayoutEvent", "public"."PayoutTransfer", "public"."PayDispute",
  "public"."PayDisputeResolution", "public"."ProviderEvent" FROM anon, authenticated;

-- ---- Security (M5.1): append-only work history ----
CREATE OR REPLACE TRIGGER "WorkEvent_append_only" BEFORE UPDATE OR DELETE ON "public"."WorkEvent"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "Validation_append_only" BEFORE UPDATE OR DELETE ON "public"."Validation"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "AuditEvent_append_only" BEFORE UPDATE OR DELETE ON "public"."AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "WorkEvent_no_truncate" BEFORE TRUNCATE ON "public"."WorkEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "Validation_no_truncate" BEFORE TRUNCATE ON "public"."Validation"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "AuditEvent_no_truncate" BEFORE TRUNCATE ON "public"."AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- ---- C1: member invites (server-only, like the M5 tables) ----
CREATE TABLE "public"."OrgInvite" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "public"."Role" NOT NULL,
    "invitedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedById" UUID,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "OrgInvite_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OrgInvite_email_lowercase" CHECK ("email" = lower("email")),
    CONSTRAINT "OrgInvite_role_not_worker" CHECK ("role" <> 'WORKER')
);
CREATE INDEX "OrgInvite_email_idx" ON "public"."OrgInvite"("email");
CREATE INDEX "OrgInvite_orgId_createdAt_idx" ON "public"."OrgInvite"("orgId", "createdAt");
CREATE UNIQUE INDEX "OrgInvite_pending_key" ON "public"."OrgInvite"("orgId", "email")
  WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;
ALTER TABLE "public"."OrgInvite" ADD CONSTRAINT "OrgInvite_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."OrgInvite" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."OrgInvite" FROM anon, authenticated;

-- ---- S1: campaign profiles and posts (prisma/s1-social.sql) ----
CREATE TABLE IF NOT EXISTS "public"."CampaignProfile" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "handle" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "bio" TEXT NOT NULL DEFAULT '',
    "avatarKey" TEXT,
    "headerKey" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CampaignProfile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CampaignProfile_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignProfile_handle_shape" CHECK ("handle" ~ '^[a-z0-9_]{3,30}$'),
    CONSTRAINT "CampaignProfile_displayName_length" CHECK (char_length("displayName") BETWEEN 1 AND 80),
    CONSTRAINT "CampaignProfile_bio_length" CHECK (char_length("bio") <= 4000)
);
CREATE UNIQUE INDEX IF NOT EXISTS "CampaignProfile_handle_key" ON "public"."CampaignProfile"("handle");
CREATE INDEX IF NOT EXISTS "CampaignProfile_orgId_idx" ON "public"."CampaignProfile"("orgId");

CREATE TABLE IF NOT EXISTS "public"."CampaignPost" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "jobId" UUID,
    "pinnedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),
    CONSTRAINT "CampaignPost_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CampaignPost_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."CampaignProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignPost_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignPost_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignPost_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignPost_body_length" CHECK (char_length("body") BETWEEN 1 AND 500 AND btrim("body") <> ''),
    CONSTRAINT "CampaignPost_deleted_pair" CHECK (("deletedAt" IS NULL) = ("deletedById" IS NULL)),
    -- A deleted post isn't pinned (the talking points are live posts).
    CONSTRAINT "CampaignPost_deleted_unpinned" CHECK ("deletedAt" IS NULL OR "pinnedAt" IS NULL)
);
CREATE INDEX IF NOT EXISTS "CampaignPost_profileId_createdAt_idx" ON "public"."CampaignPost"("profileId", "createdAt");
CREATE INDEX IF NOT EXISTS "CampaignPost_jobId_idx" ON "public"."CampaignPost"("jobId");
CREATE INDEX IF NOT EXISTS "CampaignPost_authorId_idx" ON "public"."CampaignPost"("authorId");
CREATE INDEX IF NOT EXISTS "CampaignPost_deletedById_idx" ON "public"."CampaignPost"("deletedById");

CREATE TABLE IF NOT EXISTS "public"."CampaignPostRevision" (
    "id" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "jobId" UUID, -- a snapshot of the embed at that version (no FK: history, not a link)
    "editorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CampaignPostRevision_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CampaignPostRevision_postId_fkey" FOREIGN KEY ("postId") REFERENCES "public"."CampaignPost"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignPostRevision_editorId_fkey" FOREIGN KEY ("editorId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignPostRevision_body_length" CHECK (char_length("body") BETWEEN 1 AND 500)
);
CREATE INDEX IF NOT EXISTS "CampaignPostRevision_postId_createdAt_idx" ON "public"."CampaignPostRevision"("postId", "createdAt");
CREATE INDEX IF NOT EXISTS "CampaignPostRevision_editorId_idx" ON "public"."CampaignPostRevision"("editorId");
CREATE OR REPLACE TRIGGER "CampaignPostRevision_append_only" BEFORE UPDATE OR DELETE ON "public"."CampaignPostRevision"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "CampaignPostRevision_no_truncate" BEFORE TRUNCATE ON "public"."CampaignPostRevision"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

ALTER TABLE "public"."Job" ADD COLUMN IF NOT EXISTS "campaignProfileId" UUID;
CREATE INDEX IF NOT EXISTS "Job_campaignProfileId_idx" ON "public"."Job"("campaignProfileId");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Job_campaignProfileId_fkey') THEN
    ALTER TABLE "public"."Job" ADD CONSTRAINT "Job_campaignProfileId_fkey" FOREIGN KEY ("campaignProfileId") REFERENCES "public"."CampaignProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- Same organization, always: a job works only for its own organization's
-- campaign, and a post embeds only its own organization's job.
CREATE OR REPLACE FUNCTION "turfcut_private"."job_campaign_same_org"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."campaignProfileId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "public"."CampaignProfile" c WHERE c."id" = NEW."campaignProfileId" AND c."orgId" = NEW."orgId") THEN
    RAISE EXCEPTION 'A job works only for its own organization''s campaign';
  END IF;
  -- A job moving to another organization would leave posts embedding it on the old one's campaigns.
  IF TG_OP = 'UPDATE' AND NEW."orgId" IS DISTINCT FROM OLD."orgId" AND EXISTS (
       SELECT 1 FROM "public"."CampaignPost" p WHERE p."jobId" = NEW."id") THEN
    RAISE EXCEPTION 'A job embedded in campaign posts can''t move to another organization';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."job_campaign_same_org"() FROM PUBLIC, anon, authenticated;
-- A campaign belongs to one organization for good (its jobs and posts are that organization's).
CREATE OR REPLACE FUNCTION "turfcut_private"."campaign_org_fixed"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."orgId" IS DISTINCT FROM OLD."orgId" THEN
    RAISE EXCEPTION 'A campaign can''t move to another organization';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."campaign_org_fixed"() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER "CampaignProfile_org_fixed" BEFORE UPDATE OF "orgId" ON "public"."CampaignProfile"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."campaign_org_fixed"();
CREATE OR REPLACE TRIGGER "Job_campaign_same_org" BEFORE INSERT OR UPDATE OF "campaignProfileId", "orgId" ON "public"."Job"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."job_campaign_same_org"();

CREATE OR REPLACE FUNCTION "turfcut_private"."post_job_same_org"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."jobId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "public"."Job" j JOIN "public"."CampaignProfile" c ON c."orgId" = j."orgId"
        WHERE j."id" = NEW."jobId" AND c."id" = NEW."profileId") THEN
    RAISE EXCEPTION 'A post embeds only its own organization''s job';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."post_job_same_org"() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER "CampaignPost_job_same_org" BEFORE INSERT OR UPDATE OF "jobId", "profileId" ON "public"."CampaignPost"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."post_job_same_org"();

-- Public read: a profile is public while published and its organization is
-- approved by Turfcut. SECURITY DEFINER so the policy can read Organization,
-- which stays closed to the API roles.
CREATE OR REPLACE FUNCTION "turfcut_private"."campaign_public"(p_profile uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM "public"."CampaignProfile" c JOIN "public"."Organization" o ON o."id" = c."orgId"
     WHERE c."id" = p_profile AND c."publishedAt" IS NOT NULL AND o."approved");
$$;
REVOKE ALL ON FUNCTION "turfcut_private"."campaign_public"(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA "turfcut_private" TO anon;
GRANT EXECUTE ON FUNCTION "turfcut_private"."campaign_public"(uuid) TO anon, authenticated;

ALTER TABLE "public"."CampaignProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CampaignPost" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CampaignPostRevision" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."CampaignProfile", "public"."CampaignPost", "public"."CampaignPostRevision" FROM anon, authenticated;
GRANT SELECT ("id", "handle", "displayName", "bio", "avatarKey", "headerKey", "publishedAt", "createdAt", "updatedAt") ON "public"."CampaignProfile" TO anon, authenticated;
GRANT SELECT ("id", "profileId", "body", "jobId", "pinnedAt", "createdAt", "editedAt") ON "public"."CampaignPost" TO anon, authenticated;

DROP POLICY IF EXISTS "public reads published campaigns" ON "public"."CampaignProfile";
CREATE POLICY "public reads published campaigns" ON "public"."CampaignProfile"
  FOR SELECT TO anon, authenticated USING ("turfcut_private"."campaign_public"("id"));
DROP POLICY IF EXISTS "public reads live posts" ON "public"."CampaignPost";
CREATE POLICY "public reads live posts" ON "public"."CampaignPost"
  FOR SELECT TO anon, authenticated USING ("deletedAt" IS NULL AND "turfcut_private"."campaign_public"("profileId"));

-- No write policies: nothing is granted to the API roles for writing, so
-- every write goes through the app's server (deny by default). (An earlier
-- draft of this file had FOR ALL policies; they're dropped if present.)
DROP POLICY IF EXISTS "campaign staff write profiles" ON "public"."CampaignProfile";
DROP POLICY IF EXISTS "campaign staff write posts" ON "public"."CampaignPost";
DROP FUNCTION IF EXISTS "turfcut_private"."campaign_writer"(uuid, text[]);


-- ---- S2: follows and likes (prisma/s2-social.sql) ----
CREATE TABLE IF NOT EXISTS "public"."CampaignFollow" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "notify" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "CampaignFollow_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CampaignFollow_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignFollow_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "public"."CampaignProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignFollow_revoked_after_created" CHECK ("revokedAt" IS NULL OR "revokedAt" >= "createdAt")
);
CREATE INDEX IF NOT EXISTS "CampaignFollow_workerId_revokedAt_idx" ON "public"."CampaignFollow"("workerId", "revokedAt");
CREATE INDEX IF NOT EXISTS "CampaignFollow_campaignId_revokedAt_idx" ON "public"."CampaignFollow"("campaignId", "revokedAt");
-- One open follow per worker and campaign.
CREATE UNIQUE INDEX IF NOT EXISTS "CampaignFollow_open_key" ON "public"."CampaignFollow"("workerId", "campaignId") WHERE "revokedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "public"."PostLike" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    CONSTRAINT "PostLike_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PostLike_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostLike_postId_fkey" FOREIGN KEY ("postId") REFERENCES "public"."CampaignPost"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PostLike_removed_after_created" CHECK ("removedAt" IS NULL OR "removedAt" >= "createdAt")
);
CREATE INDEX IF NOT EXISTS "PostLike_workerId_removedAt_idx" ON "public"."PostLike"("workerId", "removedAt");
CREATE INDEX IF NOT EXISTS "PostLike_postId_removedAt_idx" ON "public"."PostLike"("postId", "removedAt");
-- One open like per worker and post.
CREATE UNIQUE INDEX IF NOT EXISTS "PostLike_open_key" ON "public"."PostLike"("workerId", "postId") WHERE "removedAt" IS NULL;

-- Append-only, with one exception: a row is closed once (its closing column
-- goes from null to a time) and nothing else about it ever changes. Deletes
-- and truncates are refused.
CREATE OR REPLACE FUNCTION "turfcut_private"."close_once"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  col text := TG_ARGV[0];
  old_closed timestamp;
  new_closed timestamp;
  old_rest jsonb;
  new_rest jsonb;
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP USING ERRCODE = 'insufficient_privilege';
  END IF;
  old_closed := (to_jsonb(OLD) ->> col)::timestamp;
  new_closed := (to_jsonb(NEW) ->> col)::timestamp;
  old_rest := to_jsonb(OLD) - col;
  new_rest := to_jsonb(NEW) - col;
  IF old_rest <> new_rest OR old_closed IS NOT NULL OR new_closed IS NULL THEN
    RAISE EXCEPTION '% is append-only: only "%" may be set, once', TG_TABLE_NAME, col USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."close_once"() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER "CampaignFollow_close_once" BEFORE UPDATE OR DELETE ON "public"."CampaignFollow"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."close_once"('revokedAt');
CREATE OR REPLACE TRIGGER "CampaignFollow_no_truncate" BEFORE TRUNCATE ON "public"."CampaignFollow"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "PostLike_close_once" BEFORE UPDATE OR DELETE ON "public"."PostLike"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."close_once"('removedAt');
CREATE OR REPLACE TRIGGER "PostLike_no_truncate" BEFORE TRUNCATE ON "public"."PostLike"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- Server-only: no grants, no policies (deny by default). A lockdown re-run
-- (prisma/m4-0-rls-lockdown.sql) leaves this as it is.
ALTER TABLE "public"."CampaignFollow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PostLike" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."CampaignFollow", "public"."PostLike" FROM anon, authenticated;


-- ---- S4: the briefing kit (prisma/s4-briefing.sql) ----
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = 'CampaignResourceKind' AND n.nspname = 'public') THEN
    CREATE TYPE "public"."CampaignResourceKind" AS ENUM ('SCRIPT', 'FAQ', 'GUIDE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = 'CampaignResourceAudience' AND n.nspname = 'public') THEN
    CREATE TYPE "public"."CampaignResourceAudience" AS ENUM ('PUBLIC', 'WORKERS');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "public"."TalkingPointFact" (
    "id" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "position" INTEGER NOT NULL,
    "authorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "TalkingPointFact_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TalkingPointFact_postId_fkey" FOREIGN KEY ("postId") REFERENCES "public"."CampaignPost"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TalkingPointFact_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TalkingPointFact_body_length" CHECK (char_length("body") BETWEEN 1 AND 300 AND btrim("body") <> ''),
    CONSTRAINT "TalkingPointFact_sourceUrl_shape" CHECK ("sourceUrl" IS NULL OR ("sourceUrl" ~* '^https?://' AND char_length("sourceUrl") <= 500)),
    CONSTRAINT "TalkingPointFact_position_range" CHECK ("position" BETWEEN 1 AND 5)
);
CREATE INDEX IF NOT EXISTS "TalkingPointFact_postId_position_idx" ON "public"."TalkingPointFact"("postId", "position");
CREATE INDEX IF NOT EXISTS "TalkingPointFact_authorId_idx" ON "public"."TalkingPointFact"("authorId");

CREATE TABLE IF NOT EXISTS "public"."CampaignResource" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "kind" "public"."CampaignResourceKind" NOT NULL,
    "audience" "public"."CampaignResourceAudience" NOT NULL DEFAULT 'WORKERS',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "authorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    CONSTRAINT "CampaignResource_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CampaignResource_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."CampaignProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignResource_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CampaignResource_title_length" CHECK (char_length("title") BETWEEN 1 AND 120 AND btrim("title") <> ''),
    CONSTRAINT "CampaignResource_body_length" CHECK (char_length("body") BETWEEN 1 AND 8000 AND btrim("body") <> ''),
    CONSTRAINT "CampaignResource_position_range" CHECK ("position" BETWEEN 1 AND 100)
);
CREATE INDEX IF NOT EXISTS "CampaignResource_profileId_kind_position_idx" ON "public"."CampaignResource"("profileId", "kind", "position");
CREATE INDEX IF NOT EXISTS "CampaignResource_authorId_idx" ON "public"."CampaignResource"("authorId");

-- A fact is public while its post is a live talking point on a public campaign.
CREATE OR REPLACE FUNCTION "turfcut_private"."fact_public"(p_post uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM "public"."CampaignPost" p
     WHERE p."id" = p_post AND p."deletedAt" IS NULL AND p."pinnedAt" IS NOT NULL
       AND "turfcut_private"."campaign_public"(p."profileId"));
$$;
REVOKE ALL ON FUNCTION "turfcut_private"."fact_public"(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "turfcut_private"."fact_public"(uuid) TO anon, authenticated;

ALTER TABLE "public"."TalkingPointFact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CampaignResource" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."TalkingPointFact", "public"."CampaignResource" FROM anon, authenticated;
GRANT SELECT ("id", "postId", "body", "sourceUrl", "position", "createdAt", "updatedAt") ON "public"."TalkingPointFact" TO anon, authenticated;
GRANT SELECT ("id", "profileId", "kind", "audience", "title", "body", "position", "createdAt", "updatedAt") ON "public"."CampaignResource" TO anon, authenticated;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'TalkingPointFact' AND policyname = 'public reads facts of live talking points') THEN
    CREATE POLICY "public reads facts of live talking points" ON "public"."TalkingPointFact"
      FOR SELECT TO anon, authenticated USING ("deletedAt" IS NULL AND "turfcut_private"."fact_public"("postId"));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'CampaignResource' AND policyname = 'public reads public resources') THEN
    CREATE POLICY "public reads public resources" ON "public"."CampaignResource"
      FOR SELECT TO anon, authenticated USING ("deletedAt" IS NULL AND "audience" = 'PUBLIC' AND "turfcut_private"."campaign_public"("profileId"));
  END IF;
END $$;


-- ---- Rate-limit store (server-only; prisma/rate-limit.sql) ----
CREATE TABLE "public"."RateLimitCounter" (
    "bucket" TEXT NOT NULL,
    "windowStart" BIGINT NOT NULL,
    "count" INTEGER NOT NULL,
    "expiresAt" BIGINT NOT NULL,

    CONSTRAINT "RateLimitCounter_pkey" PRIMARY KEY ("bucket", "windowStart"),
    CONSTRAINT "RateLimitCounter_count_positive" CHECK ("count" > 0)
);

CREATE INDEX "RateLimitCounter_expiresAt_idx" ON "public"."RateLimitCounter"("expiresAt");

ALTER TABLE "public"."RateLimitCounter" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."RateLimitCounter" FROM anon, authenticated;

-- ---- C2: what each organization sees (prisma/c2-consent.sql) ----
CREATE TYPE "public"."ShareAudience" AS ENUM ('RELATIONSHIP', 'ANY_APPROVED_ORG', 'NOBODY');
CREATE TYPE "public"."CredentialKind" AS ENUM ('CIRCULATOR_REGISTRATION', 'NOTARY_OR_AFFIDAVIT', 'TRAINING', 'OTHER');

CREATE TABLE "public"."WorkerSharing" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "outputAudience" "public"."ShareAudience" NOT NULL,
    "qualityAudience" "public"."ShareAudience" NOT NULL,
    "reliabilityAudience" "public"."ShareAudience" NOT NULL,
    "historyAudience" "public"."ShareAudience" NOT NULL,
    "volunteerAudience" "public"."ShareAudience" NOT NULL DEFAULT 'NOBODY',
    "availabilityAudience" "public"."ShareAudience" NOT NULL,
    "credentialsAudience" "public"."ShareAudience" NOT NULL,
    "readReceipts" BOOLEAN NOT NULL DEFAULT false,
    "findable" BOOLEAN NOT NULL DEFAULT false,
    "workTypes" "public"."JobType"[] DEFAULT ARRAY[]::"public"."JobType"[],
    "homeArea" TEXT,
    "travelMiles" INTEGER,
    "consentTextVersion" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkerSharing_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkerSharing_version_positive" CHECK ("version" > 0),
    CONSTRAINT "WorkerSharing_home_area_length" CHECK ("homeArea" IS NULL OR char_length("homeArea") BETWEEN 1 AND 80),
    CONSTRAINT "WorkerSharing_travel_miles_range" CHECK ("travelMiles" IS NULL OR "travelMiles" BETWEEN 1 AND 500),
    -- Findable needs somewhere to be found from: a typed area and a radius.
    CONSTRAINT "WorkerSharing_findable_shape" CHECK (NOT "findable" OR ("homeArea" IS NOT NULL AND "travelMiles" IS NOT NULL AND cardinality("workTypes") > 0)),
    CONSTRAINT "WorkerSharing_work_types_shape" CHECK ("workTypes" IS NOT NULL AND array_position("workTypes", NULL) IS NULL),
    CONSTRAINT "WorkerSharing_home_area_trimmed" CHECK ("homeArea" IS NULL OR "homeArea" ~ '^\S(.*\S)?$'),
    CONSTRAINT "WorkerSharing_text_version" CHECK ("consentTextVersion" ~ '^\S+$')
);

CREATE TABLE "public"."WorkerAvailability" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "weekly" JSONB NOT NULL,
    "exceptions" JSONB NOT NULL,
    "note" TEXT,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkerAvailability_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkerAvailability_version_positive" CHECK ("version" > 0),
    CONSTRAINT "WorkerAvailability_shape" CHECK (jsonb_typeof("weekly") = 'object' AND jsonb_typeof("exceptions") = 'array'),
    CONSTRAINT "WorkerAvailability_note_length" CHECK ("note" IS NULL OR char_length("note") <= 500)
);

CREATE TABLE "public"."WorkerCredential" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "kind" "public"."CredentialKind" NOT NULL,
    "label" TEXT,
    "state" TEXT,
    "identifier" TEXT,
    "issuedOn" DATE,
    "expiresOn" DATE,
    "verification" "public"."VerificationLevel" NOT NULL DEFAULT 'SELF_REPORTED',
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMP(3),
    "proofPath" TEXT,
    "supersedesId" UUID,
    "removed" BOOLEAN NOT NULL DEFAULT false,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkerCredential_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkerCredential_state_code" CHECK ("state" IS NULL OR "state" ~ '^[A-Z]{2}$'),
    CONSTRAINT "WorkerCredential_label_length" CHECK ("label" IS NULL OR char_length("label") BETWEEN 1 AND 80),
    CONSTRAINT "WorkerCredential_identifier_length" CHECK ("identifier" IS NULL OR char_length("identifier") BETWEEN 1 AND 64),
    CONSTRAINT "WorkerCredential_dates" CHECK ("issuedOn" IS NULL OR "expiresOn" IS NULL OR "issuedOn" <= "expiresOn"),
    -- Taking a credential down supersedes the row it removes.
    CONSTRAINT "WorkerCredential_removal_supersedes" CHECK (NOT "removed" OR "supersedesId" IS NOT NULL),
    CONSTRAINT "WorkerCredential_not_self" CHECK ("supersedesId" IS NULL OR "supersedesId" <> "id"),
    -- Self-reported means nobody verified it. Anything else says when it was
    -- verified (not in the future) and names the verifier, who is the one
    -- writing the row; the trigger below also refuses the worker as their
    -- own verifier.
    CONSTRAINT "WorkerCredential_verification_shape" CHECK (
      ("verification" = 'SELF_REPORTED' AND "verifiedById" IS NULL AND "verifiedAt" IS NULL)
      OR ("verification" <> 'SELF_REPORTED' AND "verifiedAt" IS NOT NULL AND "verifiedAt" <= "createdAt" + interval '1 minute'
          AND "verifiedById" IS NOT NULL AND "verifiedById" = "actorId")),
    -- A removal records only what it removes: no new content, no verification.
    CONSTRAINT "WorkerCredential_removal_bare" CHECK (NOT "removed" OR (
      "label" IS NULL AND "state" IS NULL AND "identifier" IS NULL AND "issuedOn" IS NULL AND "expiresOn" IS NULL
      AND "proofPath" IS NULL AND "verification" = 'SELF_REPORTED')),
    -- Proof files live under the worker's own folder in credential-proofs.
    CONSTRAINT "WorkerCredential_proof_path" CHECK ("proofPath" IS NULL OR (
      left("proofPath", 37) = "workerId"::text || '/' AND strpos("proofPath", '..') = 0 AND strpos(substr("proofPath", 38), '/') = 0
      AND char_length("proofPath") BETWEEN 38 AND 200))
);

CREATE UNIQUE INDEX "WorkerSharing_workerId_version_key" ON "public"."WorkerSharing"("workerId", "version");
CREATE UNIQUE INDEX "WorkerAvailability_workerId_version_key" ON "public"."WorkerAvailability"("workerId", "version");
CREATE UNIQUE INDEX "WorkerCredential_supersedesId_key" ON "public"."WorkerCredential"("supersedesId");
CREATE INDEX "WorkerCredential_workerId_createdAt_idx" ON "public"."WorkerCredential"("workerId", "createdAt");

ALTER TABLE "public"."WorkerSharing" ADD CONSTRAINT "WorkerSharing_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."WorkerAvailability" ADD CONSTRAINT "WorkerAvailability_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."WorkerCredential" ADD CONSTRAINT "WorkerCredential_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."WorkerCredential" ADD CONSTRAINT "WorkerCredential_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "public"."WorkerCredential"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Every row: the database's clock sets createdAt (so time checks can't be
-- fed a chosen time), and nobody verifies their own credential.
-- A row can only supersede an existing credential of the same worker and
-- kind, and nothing supersedes a removal (a removed credential is added again
-- as a new one). An edit can't carry a verification forward: a superseding
-- row that isn't self-reported must have been verified after the row it
-- replaces was written.
CREATE OR REPLACE FUNCTION "turfcut_private"."credential_supersedes_own"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE prev record;
BEGIN
  NEW."createdAt" := clock_timestamp();
  IF NEW."verifiedById" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "public"."Worker" WHERE "id" = NEW."workerId" AND "profileId" = NEW."verifiedById") THEN
    RAISE EXCEPTION 'WorkerCredential: a worker can''t verify their own credential' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."supersedesId" IS NULL THEN RETURN NEW; END IF;
  SELECT "workerId", "kind", "removed", "createdAt" INTO prev FROM "public"."WorkerCredential" WHERE "id" = NEW."supersedesId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WorkerCredential: the credential being superseded doesn''t exist' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF prev."workerId" <> NEW."workerId" THEN
    RAISE EXCEPTION 'WorkerCredential: a row can only supersede the same worker''s credential' USING ERRCODE = 'check_violation';
  END IF;
  IF prev."removed" THEN
    RAISE EXCEPTION 'WorkerCredential: a removed credential can''t be superseded' USING ERRCODE = 'check_violation';
  END IF;
  IF prev."kind" <> NEW."kind" THEN
    RAISE EXCEPTION 'WorkerCredential: an edit or removal keeps the credential''s kind' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."verification" <> 'SELF_REPORTED' AND NEW."verifiedAt" <= prev."createdAt" THEN
    RAISE EXCEPTION 'WorkerCredential: an edit can''t carry an earlier verification forward' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."credential_supersedes_own"() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER "WorkerCredential_supersedes_own" BEFORE INSERT ON "public"."WorkerCredential"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."credential_supersedes_own"();

-- Append-only: rows are never changed, removed or wiped (rule 3).
CREATE TRIGGER "WorkerSharing_append_only" BEFORE UPDATE OR DELETE ON "public"."WorkerSharing"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "WorkerSharing_no_truncate" BEFORE TRUNCATE ON "public"."WorkerSharing"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "WorkerAvailability_append_only" BEFORE UPDATE OR DELETE ON "public"."WorkerAvailability"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "WorkerAvailability_no_truncate" BEFORE TRUNCATE ON "public"."WorkerAvailability"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "WorkerCredential_append_only" BEFORE UPDATE OR DELETE ON "public"."WorkerCredential"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "WorkerCredential_no_truncate" BEFORE TRUNCATE ON "public"."WorkerCredential"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- Server-only: row-level security on with no policies, nothing granted.
ALTER TABLE "public"."WorkerSharing" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."WorkerAvailability" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."WorkerCredential" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."WorkerSharing", "public"."WorkerAvailability", "public"."WorkerCredential" FROM anon, authenticated;


-- ---- C3: the hiring pipeline (prisma/c3-hiring.sql) ----
CREATE TYPE "public"."EngagementEventType" AS ENUM (
  'APPLIED', 'CLAIMED', 'INVITED', 'INVITE_VIEWED', 'INVITE_ACCEPTED', 'INVITE_DECLINED', 'INVITE_WITHDRAWN',
  'IN_REVIEW', 'OFFERED', 'OFFER_ACCEPTED', 'OFFER_DECLINED', 'NOT_SELECTED', 'WITHDRAWN');

CREATE TABLE "public"."EngagementEvent" (
    "id" UUID NOT NULL,
    "engagementId" UUID NOT NULL,
    "type" "public"."EngagementEventType" NOT NULL,
    "actorId" UUID,
    "reasonCode" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EngagementEvent_pkey" PRIMARY KEY ("id"),
    -- A structured reason only when an organization doesn't select someone
    -- (no free-text notes about a worker, C3 decision Q5).
    CONSTRAINT "EngagementEvent_reason_shape" CHECK (
      ("type" = 'NOT_SELECTED' AND "reasonCode" IN ('positions_filled', 'schedule', 'credentials', 'area', 'other'))
      OR ("type" <> 'NOT_SELECTED' AND "reasonCode" IS NULL)),
    CONSTRAINT "EngagementEvent_note_length" CHECK ("note" IS NULL OR char_length("note") BETWEEN 1 AND 500)
);
CREATE INDEX "EngagementEvent_engagementId_createdAt_idx" ON "public"."EngagementEvent"("engagementId", "createdAt");
ALTER TABLE "public"."EngagementEvent" ADD CONSTRAINT "EngagementEvent_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only: rows are never changed, removed or wiped (rule 3).
CREATE TRIGGER "EngagementEvent_append_only" BEFORE UPDATE OR DELETE ON "public"."EngagementEvent"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE TRIGGER "EngagementEvent_no_truncate" BEFORE TRUNCATE ON "public"."EngagementEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- Server-only: row-level security on with no policies, nothing granted.
ALTER TABLE "public"."EngagementEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."EngagementEvent" FROM anon, authenticated;

-- Invitations (C3.3): the inviter's note and when the invitation lapses.
ALTER TABLE "public"."Engagement" ADD COLUMN "inviteNote" TEXT;
ALTER TABLE "public"."Engagement" ADD COLUMN "inviteExpiresAt" TIMESTAMP(3);
DO $$ BEGIN
  ALTER TABLE "public"."Engagement" ADD CONSTRAINT "Engagement_inviteNote_length" CHECK ("inviteNote" IS NULL OR char_length("inviteNote") BETWEEN 1 AND 500);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- A worker's mute of an organization (C3.3): no invitations from it while
-- the row exists. Unmuting removes the row (audited by the app).
CREATE TABLE "public"."OrgMute" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrgMute_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OrgMute_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "OrgMute_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrgMute_workerId_orgId_key" ON "public"."OrgMute"("workerId", "orgId");
CREATE INDEX "OrgMute_orgId_idx" ON "public"."OrgMute"("orgId");
ALTER TABLE "public"."OrgMute" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."OrgMute" FROM anon, authenticated;

-- In-app notifications (C3.5): one row per person per hiring step that
-- concerns them. Only the kind and the engagement are stored; the words are
-- drawn when shown. readAt is the recipient's alone (no read receipts).
DO $$ BEGIN
  CREATE TYPE "public"."NotificationKind" AS ENUM (
    'APPLICATION_RECEIVED', 'CLAIM_RECEIVED', 'INVITATION_RECEIVED', 'INVITATION_ACCEPTED', 'INVITATION_DECLINED',
    'INVITATION_WITHDRAWN', 'OFFER_RECEIVED', 'OFFER_ACCEPTED', 'OFFER_DECLINED', 'NOT_SELECTED', 'APPLICATION_WITHDRAWN', 'JOB_CLOSED', 'JOB_CHANGED', 'CAMPAIGN_POST',
    'DISPUTE_OPENED', 'DISPUTE_MESSAGE', 'DISPUTE_RESOLVED', 'DISPUTE_OVERDUE', 'PAYOUT_SENT', 'PAYOUT_REVERSED',
    'ORG_APPROVED', 'ORG_APPROVAL_REVOKED', 'ORG_JOBS_FROZEN', 'WALKBOOK_ASSIGNED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE TABLE "public"."Notification" (
    "id" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "kind" "public"."NotificationKind" NOT NULL,
    "engagementId" UUID,
    -- S2.4 (prisma/s2-notices.sql): a notice is about an engagement or a campaign post;
    -- M9 (prisma/m9-money.sql): or a pay dispute, or a payout transfer.
    "postId" UUID,
    "disputeId" UUID,
    "transferId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Notification_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Notification_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Notification_postId_fkey" FOREIGN KEY ("postId") REFERENCES "public"."CampaignPost"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Notification_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "public"."PayDispute"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Notification_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "public"."PayoutTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Notification_subject" CHECK (
      (("engagementId" IS NOT NULL)::int + ("postId" IS NOT NULL)::int + ("disputeId" IS NOT NULL)::int + ("transferId" IS NOT NULL)::int)
        = (CASE WHEN "kind"::text LIKE 'ORG\_%' THEN 0 ELSE 1 END)
      AND (("kind"::text = 'CAMPAIGN_POST') = ("postId" IS NOT NULL))
      AND (("kind"::text LIKE 'DISPUTE\_%') = ("disputeId" IS NOT NULL))
      AND (("kind"::text LIKE 'PAYOUT\_%') = ("transferId" IS NOT NULL)))
);
CREATE INDEX "Notification_recipientId_readAt_createdAt_idx" ON "public"."Notification"("recipientId", "readAt", "createdAt");
CREATE INDEX "Notification_engagementId_idx" ON "public"."Notification"("engagementId");
CREATE INDEX "Notification_postId_idx" ON "public"."Notification"("postId");
CREATE INDEX "Notification_disputeId_idx" ON "public"."Notification"("disputeId");
CREATE INDEX "Notification_transferId_idx" ON "public"."Notification"("transferId");
ALTER TABLE "public"."Notification" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."Notification" FROM anon, authenticated;

-- The dispute thread (M9, prisma/m9-money.sql): append-only, server-only.
CREATE TABLE IF NOT EXISTS "public"."PayDisputeMessage" (
    "id" UUID NOT NULL,
    "disputeId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayDisputeMessage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PayDisputeMessage_body_length" CHECK (char_length("body") BETWEEN 1 AND 2000)
);
CREATE INDEX IF NOT EXISTS "PayDisputeMessage_disputeId_createdAt_idx" ON "public"."PayDisputeMessage"("disputeId", "createdAt");
CREATE INDEX IF NOT EXISTS "PayDisputeMessage_authorId_idx" ON "public"."PayDisputeMessage"("authorId");
DO $$ BEGIN
  ALTER TABLE "public"."PayDisputeMessage" ADD CONSTRAINT "PayDisputeMessage_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "public"."PayDispute"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PayDisputeMessage" ADD CONSTRAINT "PayDisputeMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
-- Append-only, like the other dispute rows; server-only (RLS on, no policies, no grants).
CREATE OR REPLACE TRIGGER "PayDisputeMessage_append_only" BEFORE UPDATE OR DELETE ON "public"."PayDisputeMessage"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
ALTER TABLE "public"."PayDisputeMessage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."PayDisputeMessage" FROM anon, authenticated;

-- Monthly statements (M9.3, prisma/m9-money.sql): one per organization per
-- closed month, totals frozen at close; append-only, server-only.
CREATE TABLE IF NOT EXISTS "public"."Statement" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "grossCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "lineCount" INTEGER NOT NULL,
    "paidCents" INTEGER NOT NULL,
    "paidCount" INTEGER NOT NULL,
    "reversedCents" INTEGER NOT NULL,
    "correctionsCents" INTEGER NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" UUID,

    CONSTRAINT "Statement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Statement_period_shape" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND "number" = 'S-' || "period")
);
CREATE UNIQUE INDEX IF NOT EXISTS "Statement_orgId_period_key" ON "public"."Statement"("orgId", "period");
CREATE INDEX IF NOT EXISTS "Statement_orgId_closedAt_idx" ON "public"."Statement"("orgId", "closedAt");
DO $$ BEGIN
  ALTER TABLE "public"."Statement" ADD CONSTRAINT "Statement_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
-- A closed statement never changes; server-only (RLS on, no policies, no grants).
CREATE OR REPLACE TRIGGER "Statement_append_only" BEFORE UPDATE OR DELETE ON "public"."Statement"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
ALTER TABLE "public"."Statement" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."Statement" FROM anon, authenticated;

-- Turfcut staff (M10.1, prisma/m10-admin.sql): the staff flag is
-- Profile.staffSince above (set by hand; see README, "Turfcut staff"). The
-- staff ledger: one row per act a staff member takes, with who, what, on
-- which record and why. Append-only, server-only.
CREATE TABLE IF NOT EXISTS "public"."AdminAction" (
    "id" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "orgId" UUID,
    "reason" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AdminAction_reason_given" CHECK (length(btrim("reason")) > 0)
);
CREATE INDEX IF NOT EXISTS "AdminAction_targetType_targetId_idx" ON "public"."AdminAction"("targetType", "targetId");
CREATE INDEX IF NOT EXISTS "AdminAction_orgId_createdAt_idx" ON "public"."AdminAction"("orgId", "createdAt");
CREATE INDEX IF NOT EXISTS "AdminAction_staffId_createdAt_idx" ON "public"."AdminAction"("staffId", "createdAt");
CREATE INDEX IF NOT EXISTS "AdminAction_createdAt_idx" ON "public"."AdminAction"("createdAt");
DO $$ BEGIN
  ALTER TABLE "public"."AdminAction" ADD CONSTRAINT "AdminAction_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."AdminAction" ADD CONSTRAINT "AdminAction_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
-- A staff act, once recorded, never changes; server-only (RLS on, no policies, no grants).
CREATE OR REPLACE TRIGGER "AdminAction_append_only" BEFORE UPDATE OR DELETE ON "public"."AdminAction"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
ALTER TABLE "public"."AdminAction" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."AdminAction" FROM anon, authenticated;

-- Shift slots (M8.2, prisma/m8-slots.sql): open shifts staff post on a job;
-- each seat a worker takes is a Shift with slotId.
DO $$ BEGIN
  CREATE TYPE "public"."ShiftSlotStatus" AS ENUM ('OPEN', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "public"."ShiftSlot" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "headcount" INTEGER NOT NULL,
    "stagingLocation" TEXT,
    "stagingLat" DOUBLE PRECISION,
    "stagingLng" DOUBLE PRECISION,
    "supervisorId" UUID,
    "turfArea" JSONB,
    "notes" TEXT,
    "status" "public"."ShiftSlotStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShiftSlot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ShiftSlot_times" CHECK ("endsAt" > "startsAt" AND "endsAt" <= "startsAt" + interval '14 hours'),
    CONSTRAINT "ShiftSlot_headcount" CHECK ("headcount" BETWEEN 1 AND 200),
    CONSTRAINT "ShiftSlot_notes_length" CHECK ("notes" IS NULL OR char_length("notes") <= 500),
    CONSTRAINT "ShiftSlot_staging_pair" CHECK (("stagingLat" IS NULL) = ("stagingLng" IS NULL)),
    CONSTRAINT "ShiftSlot_closed" CHECK (("status" = 'CLOSED') = ("closedAt" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "ShiftSlot_jobId_startsAt_idx" ON "public"."ShiftSlot"("jobId", "startsAt");
CREATE INDEX IF NOT EXISTS "ShiftSlot_supervisorId_idx" ON "public"."ShiftSlot"("supervisorId");
CREATE INDEX IF NOT EXISTS "ShiftSlot_createdById_idx" ON "public"."ShiftSlot"("createdById");
DO $$ BEGIN
  ALTER TABLE "public"."ShiftSlot" ADD CONSTRAINT "ShiftSlot_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."ShiftSlot" ADD CONSTRAINT "ShiftSlot_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."ShiftSlot" ADD CONSTRAINT "ShiftSlot_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "public"."Shift" ADD COLUMN IF NOT EXISTS "slotId" UUID;
CREATE INDEX IF NOT EXISTS "Shift_slotId_idx" ON "public"."Shift"("slotId");
-- A backstop under the app's locks: one live seat per engagement per slot.
-- (Not in schema.prisma, which can't express a partial index.)
CREATE UNIQUE INDEX IF NOT EXISTS "Shift_slot_seat_key" ON "public"."Shift"("slotId", "engagementId") WHERE "slotId" IS NOT NULL AND "status" <> 'CANCELLED';
DO $$ BEGIN
  ALTER TABLE "public"."Shift" ADD CONSTRAINT "Shift_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "public"."ShiftSlot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Server-only: no grants, no policies (deny by default).
ALTER TABLE "public"."ShiftSlot" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."ShiftSlot" FROM anon, authenticated;

-- Credential verification records how it was checked (C3.6). Set exactly
-- when a credential is verified. (c3-hiring.sql adds this check NOT VALID,
-- for databases with earlier rows; a fresh database checks every row.)
DO $$ BEGIN
  CREATE TYPE "public"."VerificationMethod" AS ENUM ('REGISTRY_LOOKUP', 'ORIGINAL_DOCUMENT', 'PROOF_PHOTO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
ALTER TABLE "public"."WorkerCredential" ADD COLUMN "verificationMethod" "public"."VerificationMethod";
DO $$ BEGIN
  ALTER TABLE "public"."WorkerCredential" ADD CONSTRAINT "WorkerCredential_verification_method" CHECK (
    ("verification" = 'SELF_REPORTED' AND "verificationMethod" IS NULL) OR ("verification" <> 'SELF_REPORTED' AND "verificationMethod" IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- (The history step of c3-hiring.sql runs after the seed, at the end.)

-- Turfcut seed (M0 + M1 events) — SQL version of prisma/seed.ts
-- Run AFTER the DDL above. Idempotent: safe to re-run (ON CONFLICT DO NOTHING).

-- --- Jurisdiction: CO / Denver v1, approved & current ---
-- workerRegistrationRequired / badgeRequired / affidavitRequired are circulator
-- rules: the app applies them to petition jobs only (jobCredentials in src/lib/jobs.ts).
INSERT INTO "public"."JurisdictionProfile"
  ("id","state","locality","version","isCurrent","approved","approvedAt","rules","createdAt")
VALUES
  ('00000000-0000-0000-0000-000000000021','CO','Denver',1,true,true,NOW(),
   '{"compensationAllowed":["HOURLY","SHIFT_RATE"],"perUnitAllowed":false,"workerRegistrationRequired":true,"badgeRequired":true,"affidavitRequired":true,"notes":"Seed rules - replace with counsel-approved text before pilot."}',
   NOW())
ON CONFLICT ("state","locality","version") DO NOTHING;

-- --- Organization: one approved circulation company ---
INSERT INTO "public"."Organization" ("id","name","approved","createdAt","updatedAt")
VALUES ('00000000-0000-0000-0000-000000000001','Front Range Circulators',true,NOW(),NOW())
ON CONFLICT ("id") DO NOTHING;

-- --- Job: one published petition drive ---
INSERT INTO "public"."Job"
  ("id","orgId","jurisdictionId","type","title","description","status","startsAt","endsAt",
   "geography","compensationMethod","payRateCents","headcount","hiringMethod","requirements",
   "createdAt","updatedAt")
VALUES
  ('00000000-0000-0000-0000-000000000011',
   '00000000-0000-0000-0000-000000000001',
   '00000000-0000-0000-0000-000000000021',
   'PETITION','Denver Ballot Initiative - Signature Drive',
   'Seed job for M0. Collect signatures, return packets daily.',
   'PUBLISHED',NOW(),NOW() + interval '30 days',
   '{"city":"Denver","state":"CO"}','HOURLY',2500,10,
   '{"mode":"application"}','{"badge":true,"training":"petition-basics"}',
   NOW(),NOW())
ON CONFLICT ("id") DO NOTHING;

-- --- Profiles + workers: three seeded circulators ---
INSERT INTO "public"."Profile" ("id","role","createdAt","updatedAt") VALUES
  ('00000000-0000-0000-0000-000000000101','WORKER',NOW(),NOW()),
  ('00000000-0000-0000-0000-000000000102','WORKER',NOW(),NOW()),
  ('00000000-0000-0000-0000-000000000103','WORKER',NOW(),NOW())
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "public"."Worker" ("id","profileId","displayName","createdAt","updatedAt") VALUES
  ('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000101','Alex Rivera',NOW(),NOW()),
  ('00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000102','Jordan Blake',NOW(),NOW()),
  ('00000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-000000000103','Sam Torres',NOW(),NOW())
ON CONFLICT ("id") DO NOTHING;

-- --- Political preferences: worker 1 = matching_only, others private ---
INSERT INTO "public"."PoliticalPreference"
  ("id","workerId","visibilityMode","identityLabels","consentVersion","createdAt") VALUES
  ('00000000-0000-0000-0000-000000000111','00000000-0000-0000-0000-000000000101',
   'MATCHING_ONLY','["unaffiliated"]',1,NOW()),
  ('00000000-0000-0000-0000-000000000112','00000000-0000-0000-0000-000000000102',
   'PRIVATE',NULL,1,NOW()),
  ('00000000-0000-0000-0000-000000000113','00000000-0000-0000-0000-000000000103',
   'PRIVATE',NULL,1,NOW())
ON CONFLICT ("id") DO NOTHING;

-- --- Audit: workers seeded ---
INSERT INTO "public"."AuditEvent"
  ("id","action","entityType","entityId","metadata","createdAt") VALUES
  ('00000000-0000-0000-0000-000000000121','worker.seeded','Worker','00000000-0000-0000-0000-000000000101','{"displayName":"Alex Rivera"}',NOW()),
  ('00000000-0000-0000-0000-000000000122','worker.seeded','Worker','00000000-0000-0000-0000-000000000102','{"displayName":"Jordan Blake"}',NOW()),
  ('00000000-0000-0000-0000-000000000123','worker.seeded','Worker','00000000-0000-0000-0000-000000000103','{"displayName":"Sam Torres"}',NOW())
ON CONFLICT ("id") DO NOTHING;

-- --- Engagement + shift for worker 1 ---
INSERT INTO "public"."Engagement"
  ("id","jobId","workerId","status","applicationSnapshot","createdAt","updatedAt") VALUES
  ('00000000-0000-0000-0000-000000000031',
   '00000000-0000-0000-0000-000000000011',
   '00000000-0000-0000-0000-000000000101',
   'ACTIVE','{"seeded":true}',NOW(),NOW())
ON CONFLICT ("jobId","workerId") DO NOTHING;

INSERT INTO "public"."Shift"
  ("id","engagementId","startsAt","endsAt","status","checkInAt","checkOutAt","createdAt","updatedAt") VALUES
  ('00000000-0000-0000-0000-000000000201',
   '00000000-0000-0000-0000-000000000031',
   NOW() - interval '4 hours', NOW(), 'COMPLETED',
   NOW() - interval '4 hours', NOW(), NOW(), NOW())
ON CONFLICT ("id") DO NOTHING;

-- --- Work events (append-only) ---
-- Mirrors prisma/seed-fixture.ts. Timestamps are offsets from the shift's
-- check-in: 30 min paused, 3.5 active hours; batch count 22 reviewed, 20 accepted.
-- Ids 131-135 are the M0 events; 136-140 were added in M1. Re-running against
-- an M0 database adds only the new events (ON CONFLICT DO NOTHING).
INSERT INTO "public"."WorkEvent" ("id","shiftId","type","payload","createdAt") VALUES
  ('00000000-0000-0000-0000-000000000136','00000000-0000-0000-0000-000000000201',
   'CHECK_IN','{}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '0 minutes'),
  ('00000000-0000-0000-0000-000000000131','00000000-0000-0000-0000-000000000201',
   'PACKET_PICKUP','{"packetId":"PKT-0001","sheets":25}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '5 minutes'),
  ('00000000-0000-0000-0000-000000000132','00000000-0000-0000-0000-000000000201',
   'DOOR_KNOCK','{"count":40}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '80 minutes'),
  ('00000000-0000-0000-0000-000000000137','00000000-0000-0000-0000-000000000201',
   'PAUSE_START','{"reason":"break"}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '90 minutes'),
  ('00000000-0000-0000-0000-000000000138','00000000-0000-0000-0000-000000000201',
   'PAUSE_END','{}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '120 minutes'),
  ('00000000-0000-0000-0000-000000000133','00000000-0000-0000-0000-000000000201',
   'CONTACT','{"count":18}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '180 minutes'),
  ('00000000-0000-0000-0000-000000000134','00000000-0000-0000-0000-000000000201',
   'SIGNATURE_SUBMITTED','{"count":22}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '200 minutes'),
  ('00000000-0000-0000-0000-000000000135','00000000-0000-0000-0000-000000000201',
   'PACKET_RETURN','{"packetId":"PKT-0001","sheetsReturned":25,"signatures":22}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '230 minutes'),
  ('00000000-0000-0000-0000-000000000139','00000000-0000-0000-0000-000000000201',
   'CHECK_OUT','{}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '240 minutes'),
  ('00000000-0000-0000-0000-000000000140','00000000-0000-0000-0000-000000000201',
   'BATCH_COUNT','{"reviewed":22,"accepted":20,"rejected":2}',(SELECT "checkInAt" FROM "public"."Shift" WHERE "id"='00000000-0000-0000-0000-000000000201') + interval '250 minutes')
ON CONFLICT ("id") DO NOTHING;

-- --- Supervisor validation of the shift ---
INSERT INTO "public"."Validation" ("id","shiftId","status","reason","createdAt") VALUES
  ('00000000-0000-0000-0000-000000000141','00000000-0000-0000-0000-000000000201',
   'APPROVED','Seed validation - packet reconciled.',NOW())
ON CONFLICT ("id") DO NOTHING;

-- --- Metric snapshots ---
-- None here on purpose: ProfileMetric rows are computed by the app's
-- scorecard from the events above (`npm run seed` writes one), never
-- hand-written in SQL. Nothing reads them in M1; the scorecard endpoint
-- always derives live from work_events.

-- --- Payout: the pay line for the approved shift (3.5 verified h x $25/h,
-- 15% fee charged to the org), approved for payment. Same values the app's
-- pay rules compute (prisma/seed.ts). ---
INSERT INTO "public"."Payout"
  ("id","workerId","orgId","engagementId","shiftId","validationId","kind","amountCents","feeCents","basis","createdAt") VALUES
  ('00000000-0000-0000-0000-000000000161','00000000-0000-0000-0000-000000000101',
   '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031',
   '00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000141','SHIFT',8750,1313,
   '{"method":"HOURLY","rateCents":2500,"quantity":3.5,"unit":"hour","activeMs":12600000,"formula":"3h 30m verified × $25.00/hr","jurisdictionVersion":1,"effectiveHourlyCents":2500}',
   NOW())
ON CONFLICT ("id") DO NOTHING;
-- (Only for the line this seed wrote: a pre-M5 line keeps its own history.)
INSERT INTO "public"."PayoutEvent" ("id","payoutId","type","reason","createdAt")
SELECT '00000000-0000-0000-0000-000000000162','00000000-0000-0000-0000-000000000161','APPROVED','Seed: approved for payment',NOW()
 WHERE EXISTS (SELECT 1 FROM "public"."Payout" WHERE "id" = '00000000-0000-0000-0000-000000000161' AND NOT ("basis" ? 'legacy'))
ON CONFLICT ("id") DO NOTHING;

-- --- Audit: seed completed ---
INSERT INTO "public"."AuditEvent"
  ("id","action","entityType","entityId","metadata","createdAt") VALUES
  ('00000000-0000-0000-0000-000000000124','seed.completed','Seed','m0',
   '{"org":"Front Range Circulators","job":"Denver Ballot Initiative - Signature Drive","workers":["Alex Rivera","Jordan Blake","Sam Torres"]}',
   NOW())
ON CONFLICT ("id") DO NOTHING;

-- Credential proof photos (C3.6b). A photo of a Colorado circulator
-- training certificate the worker adds to that credential. Append-only:
-- removing one appends a CredentialProofDeletion (and the app deletes the
-- stored file). The file itself is encrypted in a private bucket; only its
-- fingerprint and size are kept here.
DO $$ BEGIN
  CREATE TYPE "public"."ProofSide" AS ENUM ('FRONT', 'BACK');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE "public"."ProofDeletionReason" AS ENUM ('WORKER_REMOVED', 'CREDENTIAL_REMOVED', 'NO_LONGER_ELIGIBLE', 'LAPSED', 'ACCOUNT_CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE TABLE IF NOT EXISTS "public"."CredentialProof" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "credentialId" UUID NOT NULL,
    "side" "public"."ProofSide" NOT NULL,
    "sha256" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "shared" BOOLEAN NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CredentialProof_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CredentialProof_sha256" CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "CredentialProof_size" CHECK ("sizeBytes" BETWEEN 1 AND 4194304),
    CONSTRAINT "CredentialProof_pixels" CHECK ("width" BETWEEN 1 AND 4000 AND "height" BETWEEN 1 AND 4000),
    CONSTRAINT "CredentialProof_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CredentialProof_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "public"."WorkerCredential"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "CredentialProof_workerId_createdAt_idx" ON "public"."CredentialProof"("workerId", "createdAt");
CREATE INDEX IF NOT EXISTS "CredentialProof_credentialId_idx" ON "public"."CredentialProof"("credentialId");
CREATE TABLE IF NOT EXISTS "public"."CredentialProofDeletion" (
    "id" UUID NOT NULL,
    "proofId" UUID NOT NULL,
    "reason" "public"."ProofDeletionReason" NOT NULL,
    "actorId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CredentialProofDeletion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CredentialProofDeletion_proofId_fkey" FOREIGN KEY ("proofId") REFERENCES "public"."CredentialProof"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "CredentialProofDeletion_proofId_key" ON "public"."CredentialProofDeletion"("proofId");

-- A photo is the worker's own: added by them, to their own credential, and
-- only to a Colorado training credential with a training date (the one
-- document phase 1 takes). The database clock sets both tables' times.
CREATE OR REPLACE FUNCTION "turfcut_private"."credential_proof_own"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE cred record;
BEGIN
  NEW."createdAt" := clock_timestamp();
  IF NOT EXISTS (SELECT 1 FROM "public"."Worker" WHERE "id" = NEW."workerId" AND "profileId" = NEW."actorId") THEN
    RAISE EXCEPTION 'CredentialProof: only the worker adds a photo of their credential' USING ERRCODE = 'check_violation';
  END IF;
  SELECT "workerId", "kind", "state", "issuedOn", "removed" INTO cred FROM "public"."WorkerCredential" WHERE "id" = NEW."credentialId";
  IF NOT FOUND OR cred."workerId" <> NEW."workerId" THEN
    RAISE EXCEPTION 'CredentialProof: the credential must be the worker''s own' USING ERRCODE = 'check_violation';
  END IF;
  IF cred."removed" OR cred."kind" <> 'TRAINING' OR cred."state" IS DISTINCT FROM 'CO' OR cred."issuedOn" IS NULL THEN
    RAISE EXCEPTION 'CredentialProof: only a Colorado training credential with a training date takes a photo' USING ERRCODE = 'check_violation';
  END IF;
  -- createdAt is a UTC wall-clock timestamp (no zone), so the cast doesn't depend on the session's time zone.
  IF cred."issuedOn" > NEW."createdAt"::date THEN
    RAISE EXCEPTION 'CredentialProof: the training date is in the future' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."credential_proof_own"() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER "CredentialProof_own" BEFORE INSERT ON "public"."CredentialProof"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."credential_proof_own"();
CREATE OR REPLACE FUNCTION "turfcut_private"."credential_proof_deletion_stamp"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW."createdAt" := clock_timestamp();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."credential_proof_deletion_stamp"() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER "CredentialProofDeletion_stamp" BEFORE INSERT ON "public"."CredentialProofDeletion"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."credential_proof_deletion_stamp"();

-- Append-only and server-only, like the other history tables.
CREATE OR REPLACE TRIGGER "CredentialProof_append_only" BEFORE UPDATE OR DELETE ON "public"."CredentialProof"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "CredentialProof_no_truncate" BEFORE TRUNCATE ON "public"."CredentialProof"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "CredentialProofDeletion_append_only" BEFORE UPDATE OR DELETE ON "public"."CredentialProofDeletion"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "CredentialProofDeletion_no_truncate" BEFORE TRUNCATE ON "public"."CredentialProofDeletion"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
ALTER TABLE "public"."CredentialProof" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."CredentialProofDeletion" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."CredentialProof", "public"."CredentialProofDeletion" FROM anon, authenticated;

-- The private bucket the sealed files live in, when Supabase Storage is
-- present (a plain Postgres, as in the acceptance runner, has no storage
-- schema). Private: nothing is ever served from it directly.
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public) VALUES ('credential-proofs', 'credential-proofs', false)
    ON CONFLICT (id) DO UPDATE SET public = false;
  END IF;
END $$;

-- Edits to published jobs (C4.3): what changed, who, when, and which of it
-- is material (hired workers may leave within 24 hours, no penalty).
CREATE TABLE IF NOT EXISTS "public"."JobChange" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "changes" JSONB NOT NULL,
    "material" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobChange_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "JobChange_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "JobChange_jobId_createdAt_idx" ON "public"."JobChange"("jobId", "createdAt");
CREATE OR REPLACE TRIGGER "JobChange_append_only" BEFORE UPDATE OR DELETE ON "public"."JobChange"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "JobChange_no_truncate" BEFORE TRUNCATE ON "public"."JobChange"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
ALTER TABLE "public"."JobChange" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."JobChange" FROM anon, authenticated;


-- ---- C3: history so far (prisma/c3-hiring.sql), after the seed as on a migrated database ----
-- History so far: the opening event of each engagement that kept a copy of
-- how it began (an engagement without one, like the seed's above, gets
-- none). Who did it: the worker for an application or claim, the inviter
-- for an invitation.
INSERT INTO "public"."EngagementEvent" ("id", "engagementId", "type", "actorId", "createdAt")
SELECT gen_random_uuid(), e."id",
       (CASE e."applicationSnapshot"->>'kind' WHEN 'application' THEN 'APPLIED' WHEN 'claim' THEN 'CLAIMED' ELSE 'INVITED' END)::"public"."EngagementEventType",
       CASE WHEN e."applicationSnapshot"->>'kind' = 'invitation' THEN e."hiredById" ELSE w."profileId" END,
       e."createdAt"
  FROM "public"."Engagement" e JOIN "public"."Worker" w ON w."id" = e."workerId"
 WHERE e."applicationSnapshot"->>'kind' IN ('application', 'claim', 'invitation')
   AND NOT EXISTS (SELECT 1 FROM "public"."EngagementEvent" x WHERE x."engagementId" = e."id");

-- Campaign verification (M10.5, prisma/m10-verification.sql): when Turfcut
-- staff confirmed a campaign profile is the organization's official account,
-- and who. Both null or both set. Server-only: no grant to the API roles.
ALTER TABLE "public"."CampaignProfile" ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3);
ALTER TABLE "public"."CampaignProfile" ADD COLUMN IF NOT EXISTS "verifiedById" UUID;
DO $$ BEGIN
  ALTER TABLE "public"."CampaignProfile" ADD CONSTRAINT "CampaignProfile_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."CampaignProfile" ADD CONSTRAINT "CampaignProfile_verified_together" CHECK (("verifiedAt" IS NULL) = ("verifiedById" IS NULL));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS "CampaignProfile_verifiedAt_idx" ON "public"."CampaignProfile"("verifiedAt");

-- Organization roles (M10.6, prisma/m10-roles.sql): custom roles an organization defines for itself.
-- (Role.CUSTOM is in the Role enum above.)
DO $$ BEGIN
  CREATE TYPE "public"."RoleAccessLevel" AS ENUM ('FULL', 'READ');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "public"."OrgRole" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "basedOn" "public"."Role",
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "OrgRole_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OrgRole_name_length" CHECK (char_length(btrim("name")) BETWEEN 1 AND 60),
    CONSTRAINT "OrgRole_description_length" CHECK (char_length("description") <= 300),
    CONSTRAINT "OrgRole_basedOn_builtin" CHECK ("basedOn" IS NULL OR "basedOn"::text NOT IN ('WORKER', 'CUSTOM'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "OrgRole_orgId_name_key" ON "public"."OrgRole"("orgId", "name");
-- Names are compared without case: "Field lead" and "field lead" are one name.
CREATE UNIQUE INDEX IF NOT EXISTS "OrgRole_orgId_lower_name_key" ON "public"."OrgRole"("orgId", lower("name"));
CREATE INDEX IF NOT EXISTS "OrgRole_orgId_archivedAt_idx" ON "public"."OrgRole"("orgId", "archivedAt");
DO $$ BEGIN
  ALTER TABLE "public"."OrgRole" ADD CONSTRAINT "OrgRole_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."OrgRole" ADD CONSTRAINT "OrgRole_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "public"."OrgRoleGrant" (
    "roleId" UUID NOT NULL,
    "area" TEXT NOT NULL,
    "level" "public"."RoleAccessLevel" NOT NULL,

    CONSTRAINT "OrgRoleGrant_pkey" PRIMARY KEY ("roleId", "area")
);
DO $$ BEGIN
  ALTER TABLE "public"."OrgRoleGrant" ADD CONSTRAINT "OrgRoleGrant_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "public"."OrgRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "public"."OrgRole" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."OrgRoleGrant" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."OrgRole", "public"."OrgRoleGrant" FROM anon, authenticated;

ALTER TABLE "public"."Profile" ADD COLUMN IF NOT EXISTS "orgRoleId" UUID;
ALTER TABLE "public"."OrgInvite" ADD COLUMN IF NOT EXISTS "orgRoleId" UUID;
DO $$ BEGIN
  ALTER TABLE "public"."Profile" ADD CONSTRAINT "Profile_orgRoleId_fkey" FOREIGN KEY ("orgRoleId") REFERENCES "public"."OrgRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."OrgInvite" ADD CONSTRAINT "OrgInvite_orgRoleId_fkey" FOREIGN KEY ("orgRoleId") REFERENCES "public"."OrgRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
-- A custom role has an OrgRole and nothing else does.
DO $$ BEGIN
  ALTER TABLE "public"."Profile" ADD CONSTRAINT "Profile_custom_role" CHECK (("role"::text = 'CUSTOM') = ("orgRoleId" IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."OrgInvite" ADD CONSTRAINT "OrgInvite_custom_role" CHECK (("role"::text = 'CUSTOM') = ("orgRoleId" IS NOT NULL));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS "Profile_orgRoleId_idx" ON "public"."Profile"("orgRoleId");

-- Chat access follows the role (M10.6). Team chats are run by owners,
-- recruiters, supervisors and custom roles with full Messages: a manager
-- leaves every conversation they manage when they stop being one, whatever
-- path makes the change (role, organization or custom role).
CREATE OR REPLACE FUNCTION "turfcut_private"."end_staff_chat_access"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE "public"."ConversationParticipant" p
     SET "removedAt" = (clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3)
    FROM "public"."Conversation" c
   WHERE c."id" = p."conversationId" AND p."profileId" = NEW."id" AND p."role" = 'MANAGER' AND p."removedAt" IS NULL
     AND (NEW."orgId" IS DISTINCT FROM c."orgId"
          OR NOT (NEW."role"::text IN ('OWNER', 'RECRUITER', 'SUPERVISOR')
                  OR (NEW."role"::text = 'CUSTOM' AND EXISTS (
                        SELECT 1 FROM "public"."OrgRole" r JOIN "public"."OrgRoleGrant" g ON g."roleId" = r."id"
                         WHERE r."id" = NEW."orgRoleId" AND r."orgId" = NEW."orgId" AND r."archivedAt" IS NULL AND g."area" = 'messages' AND g."level"::text = 'FULL'))));
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."end_staff_chat_access"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "Profile_end_chat_access" ON "public"."Profile";
CREATE TRIGGER "Profile_end_chat_access" AFTER UPDATE OF "orgId", "role", "orgRoleId" ON "public"."Profile"
  FOR EACH ROW WHEN (OLD."orgId" IS DISTINCT FROM NEW."orgId" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."orgRoleId" IS DISTINCT FROM NEW."orgRoleId")
  EXECUTE FUNCTION "turfcut_private"."end_staff_chat_access"();

-- A grant row losing full Messages ends chat access for the managers on that
-- role, whatever makes the change (the app edits grants in place; a hand edit
-- in the SQL editor must not leave a manager reading).
CREATE OR REPLACE FUNCTION "turfcut_private"."end_role_chat_access"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE "public"."ConversationParticipant" p
     SET "removedAt" = (clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3)
   WHERE p."role" = 'MANAGER' AND p."removedAt" IS NULL
     AND p."profileId" IN (SELECT pr."id" FROM "public"."Profile" pr WHERE pr."orgRoleId" = OLD."roleId");
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."end_role_chat_access"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "OrgRoleGrant_end_chat_access_delete" ON "public"."OrgRoleGrant";
CREATE TRIGGER "OrgRoleGrant_end_chat_access_delete" AFTER DELETE ON "public"."OrgRoleGrant"
  FOR EACH ROW WHEN (OLD."area" = 'messages')
  EXECUTE FUNCTION "turfcut_private"."end_role_chat_access"();
DROP TRIGGER IF EXISTS "OrgRoleGrant_end_chat_access_update" ON "public"."OrgRoleGrant";
CREATE TRIGGER "OrgRoleGrant_end_chat_access_update" AFTER UPDATE OF "area", "level" ON "public"."OrgRoleGrant"
  FOR EACH ROW WHEN (OLD."area" = 'messages' AND (NEW."area" <> 'messages' OR NEW."level"::text <> 'FULL'))
  EXECUTE FUNCTION "turfcut_private"."end_role_chat_access"();

-- Saved and hidden jobs (P1.6, prisma/p1-discovery.sql): a worker's own feed marks, private and server-only.

CREATE TABLE IF NOT EXISTS "public"."SavedJob" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    CONSTRAINT "SavedJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SavedJob_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SavedJob_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SavedJob_removed_after_created" CHECK ("removedAt" IS NULL OR "removedAt" >= "createdAt")
);
-- Read by worker only; jobs are never deleted, so no index on "jobId" (the RESTRICT check would scan).
CREATE INDEX IF NOT EXISTS "SavedJob_workerId_removedAt_idx" ON "public"."SavedJob"("workerId", "removedAt");
-- One open save per worker and job.
CREATE UNIQUE INDEX IF NOT EXISTS "SavedJob_open_key" ON "public"."SavedJob"("workerId", "jobId") WHERE "removedAt" IS NULL;

CREATE TABLE IF NOT EXISTS "public"."DismissedJob" (
    "id" UUID NOT NULL,
    "workerId" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    CONSTRAINT "DismissedJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DismissedJob_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "public"."Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DismissedJob_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DismissedJob_removed_after_created" CHECK ("removedAt" IS NULL OR "removedAt" >= "createdAt")
);
CREATE INDEX IF NOT EXISTS "DismissedJob_workerId_removedAt_idx" ON "public"."DismissedJob"("workerId", "removedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "DismissedJob_open_key" ON "public"."DismissedJob"("workerId", "jobId") WHERE "removedAt" IS NULL;

-- Append-only, like the social tables: a row is closed once (removedAt goes
-- from null to a time) and nothing else about it ever changes; deletes and
-- truncates are refused. (The functions come from s2-social.sql.)
CREATE OR REPLACE TRIGGER "SavedJob_close_once" BEFORE UPDATE OR DELETE ON "public"."SavedJob"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."close_once"('removedAt');
CREATE OR REPLACE TRIGGER "SavedJob_no_truncate" BEFORE TRUNCATE ON "public"."SavedJob"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "DismissedJob_close_once" BEFORE UPDATE OR DELETE ON "public"."DismissedJob"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."close_once"('removedAt');
CREATE OR REPLACE TRIGGER "DismissedJob_no_truncate" BEFORE TRUNCATE ON "public"."DismissedJob"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- Private to the worker, server-only: the API roles' default privileges are
-- taken back and RLS is on with no policies.
ALTER TABLE "public"."SavedJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."DismissedJob" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."SavedJob", "public"."DismissedJob" FROM anon, authenticated;

-- ---- Profile photos (prisma/profile-photo.sql) ----
-- Profile photos (Caden, Nov 10 2026): anyone signed in may add a photo of
-- themself. One nullable column on "Profile" and one PRIVATE storage bucket.
-- The photo is shown only to the person it belongs to; it is served through
-- a signed-in route (/api/profile-photo), never by a public or signed link.
-- Nothing ranks, matches or infers anything from it.
-- Idempotent: safe to run again. Also folded into supabase-manual-setup.sql.

ALTER TABLE "public"."Profile" ADD COLUMN IF NOT EXISTS "avatarKey" TEXT;

-- No grant on the new column: "Profile" stays closed to anon and authenticated
-- (m4-0-rls-lockdown.sql); only the server reads it.

DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('profile-photos', 'profile-photos', false, 2097152, ARRAY['image/png', 'image/jpeg'])
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2097152, allowed_mime_types = ARRAY['image/png', 'image/jpeg'];
  END IF;
END $$;

-- ---- Channels (prisma/p2-channels.sql) ----
-- Channels (Caden, Nov 10 2026): Slack-like named channels in an
-- organization's workspace, built on the M4 conversation tables.
--
--   * A new conversation kind, CHANNEL, with a topic, a staff-only flag, an
--     archive time and one "general" channel per organization.
--   * A new participant role, MEMBER: organization staff in a channel. They
--     are there because they belong to the organization, whatever their role
--     (the Messages area still decides who runs team chats and channels).
--   * Workers are in a channel only when a manager adds them, and only for
--     channels tied to jobs they are hired on. Staff-only channels never
--     have workers (checked by a trigger, not only by the app).
--
-- Idempotent: safe to run again. Also folded into supabase-manual-setup.sql.
-- The two ADD VALUE statements must be committed before anything uses the
-- new values. Nothing below names them as enum values, so the whole file
-- can also be sent as one statement or run in a single transaction: checks
-- and functions compare through ::text, and the one index predicate (which
-- must be immutable) names the two older kinds instead.

ALTER TYPE "public"."ConversationKind" ADD VALUE IF NOT EXISTS 'CHANNEL';
ALTER TYPE "public"."ParticipantRole" ADD VALUE IF NOT EXISTS 'MEMBER';

BEGIN;

ALTER TABLE "public"."Conversation" ADD COLUMN IF NOT EXISTS "topic" TEXT;
ALTER TABLE "public"."Conversation" ADD COLUMN IF NOT EXISTS "staffOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."Conversation" ADD COLUMN IF NOT EXISTS "isGeneral" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."Conversation" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
ALTER TABLE "public"."Conversation" ADD COLUMN IF NOT EXISTS "archivedById" UUID;

-- Shape: a channel has a name and no engagement; only channels carry the
-- channel columns; the general channel is staff-only and is never archived.
-- (The kind check below already names STAFF_DM, the kind p2-dm-mentions.sql
-- adds: both files state it the same way, so running this one again never
-- narrows it. It compares through ::text, so it is valid before that kind exists.)
ALTER TABLE "public"."Conversation" DROP CONSTRAINT IF EXISTS "Conversation_kind_shape";
ALTER TABLE "public"."Conversation" ADD CONSTRAINT "Conversation_kind_shape" CHECK (
     ("kind"::text = 'DIRECT' AND "engagementId" IS NOT NULL)
  OR ("kind"::text = 'GROUP' AND "engagementId" IS NULL AND "name" IS NOT NULL)
  OR ("kind"::text = 'CHANNEL' AND "engagementId" IS NULL AND "name" IS NOT NULL)
  OR ("kind"::text = 'STAFF_DM' AND "engagementId" IS NULL AND "name" IS NULL));
ALTER TABLE "public"."Conversation" DROP CONSTRAINT IF EXISTS "Conversation_channel_shape";
ALTER TABLE "public"."Conversation" ADD CONSTRAINT "Conversation_channel_shape" CHECK (
     ("kind"::text = 'CHANNEL'
        AND char_length("name") BETWEEN 1 AND 80
        AND ("topic" IS NULL OR char_length("topic") <= 250)
        AND (NOT "isGeneral" OR ("staffOnly" AND "archivedAt" IS NULL))
        AND (("archivedAt" IS NULL) = ("archivedById" IS NULL)))
  OR ("kind"::text <> 'CHANNEL' AND "topic" IS NULL AND NOT "staffOnly" AND NOT "isGeneral" AND "archivedAt" IS NULL AND "archivedById" IS NULL));

-- One general channel per organization, and no two live channels with the same name (whatever the letter case).
CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_general_per_org" ON "public"."Conversation"("orgId") WHERE "isGeneral";
CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_channel_name" ON "public"."Conversation"("orgId", lower("name")) WHERE "kind" NOT IN ('DIRECT', 'GROUP') AND "archivedAt" IS NULL;

-- Who may be a participant of what, whatever path writes the row:
--   MEMBER only in a channel or a staff conversation, and only a member of
--   that organization; WORKER never in a staff-only channel; a staff
--   conversation (p2-dm-mentions.sql) holds only its two people.
-- This file and p2-dm-mentions.sql define the same function, word for word
-- (a test compares them), so running either again never undoes the other.
-- It reads the pair key through jsonb, so it is valid before that column exists.
CREATE OR REPLACE FUNCTION "turfcut_private"."check_channel_participant"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  c RECORD;
BEGIN
  SELECT cv."kind"::text AS kind, cv."orgId", cv."staffOnly", to_jsonb(cv) ->> 'dmKey' AS "dmKey" INTO STRICT c FROM "public"."Conversation" cv WHERE cv."id" = NEW."conversationId";
  IF NEW."role"::text = 'MEMBER' THEN
    IF c.kind NOT IN ('CHANNEL', 'STAFF_DM') THEN
      RAISE EXCEPTION 'MEMBER participants belong to channels and staff conversations only' USING ERRCODE = 'check_violation';
    END IF;
    IF c.kind = 'STAFF_DM' AND position(NEW."profileId"::text IN c."dmKey") = 0 THEN
      RAISE EXCEPTION 'a staff conversation holds only its two people' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."removedAt" IS NULL AND NOT EXISTS (
         SELECT 1 FROM "public"."Profile" p WHERE p."id" = NEW."profileId" AND p."orgId" = c."orgId" AND p."role"::text <> 'WORKER' AND p."closedAt" IS NULL FOR SHARE) THEN
      RAISE EXCEPTION 'a channel member must belong to the channel''s organization' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF c.kind = 'STAFF_DM' THEN
    RAISE EXCEPTION 'a staff conversation has staff only' USING ERRCODE = 'check_violation';
  ELSIF c.kind = 'CHANNEL' THEN
    IF NEW."role"::text = 'MANAGER' THEN
      RAISE EXCEPTION 'staff join channels as MEMBER' USING ERRCODE = 'check_violation';
    END IF;
    IF c."staffOnly" AND NEW."removedAt" IS NULL THEN
      RAISE EXCEPTION 'a staff-only channel has no workers' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."check_channel_participant"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "ConversationParticipant_channel_check" ON "public"."ConversationParticipant";
CREATE TRIGGER "ConversationParticipant_channel_check" BEFORE INSERT OR UPDATE OF "role", "removedAt", "conversationId", "profileId" ON "public"."ConversationParticipant"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."check_channel_participant"();

-- Leaving the organization, becoming a worker, or closing the account ends
-- channel membership. (A role change among staff roles does not: every staff
-- role may be in a channel.) This is its own function and trigger, beside
-- M10's end_staff_chat_access, so re-running an earlier migration cannot
-- undo it, and it fires on closedAt, which the M10 trigger does not watch.
CREATE OR REPLACE FUNCTION "turfcut_private"."end_member_chat_access"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE "public"."ConversationParticipant" p
     SET "removedAt" = (clock_timestamp() AT TIME ZONE 'UTC')::timestamp(3)
    FROM "public"."Conversation" c
   WHERE c."id" = p."conversationId" AND p."profileId" = NEW."id" AND p."role"::text = 'MEMBER' AND p."removedAt" IS NULL
     AND (NEW."orgId" IS DISTINCT FROM c."orgId" OR NEW."role"::text = 'WORKER' OR NEW."closedAt" IS NOT NULL);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."end_member_chat_access"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "Profile_end_member_chat_access" ON "public"."Profile";
CREATE TRIGGER "Profile_end_member_chat_access" AFTER UPDATE OF "orgId", "role", "closedAt" ON "public"."Profile"
  FOR EACH ROW WHEN (OLD."orgId" IS DISTINCT FROM NEW."orgId" OR OLD."role" IS DISTINCT FROM NEW."role" OR OLD."closedAt" IS DISTINCT FROM NEW."closedAt")
  EXECUTE FUNCTION "turfcut_private"."end_member_chat_access"();

-- A channel with a worker in it cannot be turned staff-only (no screen does
-- this today; the rule holds whatever path writes the row).
CREATE OR REPLACE FUNCTION "turfcut_private"."check_channel_staff_only"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW."staffOnly" AND EXISTS (
       SELECT 1 FROM "public"."ConversationParticipant" p WHERE p."conversationId" = NEW."id" AND p."role"::text = 'WORKER' AND p."removedAt" IS NULL) THEN
    RAISE EXCEPTION 'a staff-only channel has no workers' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."check_channel_staff_only"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "Conversation_staff_only_check" ON "public"."Conversation";
CREATE TRIGGER "Conversation_staff_only_check" BEFORE UPDATE OF "staffOnly" ON "public"."Conversation"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."check_channel_staff_only"();

-- Realtime: a channel reads like a team chat (full history for its members);
-- only a direct thread limits a contact to what came after they joined.
CREATE OR REPLACE FUNCTION "turfcut_private"."can_see"(p_conversation uuid, p_author uuid, p_at timestamp)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
           SELECT 1 FROM "public"."ConversationParticipant" p
             JOIN "public"."Conversation" c ON c."id" = p."conversationId"
            WHERE p."conversationId" = p_conversation AND p."profileId" = auth.uid()
              AND (p."removedAt" IS NULL OR p_at <= p."removedAt")
              AND (c."kind"::text <> 'DIRECT' OR p."role"::text = 'WORKER' OR p_at >= p."addedAt")
              -- A staff row (channels, staff conversations) reads only while the person is on that organization's
              -- staff: afterwards not even the history, the same rule the app applies (lib/chat.ts).
              AND (p."role"::text <> 'MEMBER' OR EXISTS (
                     SELECT 1 FROM "public"."Profile" pr
                      WHERE pr."id" = p."profileId" AND pr."orgId" = c."orgId" AND pr."role"::text <> 'WORKER' AND pr."closedAt" IS NULL)))
     AND NOT EXISTS (
           SELECT 1 FROM "public"."ProfileBlock" b
            WHERE b."blockerId" = auth.uid() AND b."blockedId" = p_author
              AND b."createdAt" <= p_at AND (b."liftedAt" IS NULL OR p_at < b."liftedAt"));
$$;
REVOKE ALL ON FUNCTION "turfcut_private"."can_see"(uuid, uuid, timestamp) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION "turfcut_private"."can_see"(uuid, uuid, timestamp) TO authenticated;

COMMIT;

-- ---- Threads and reactions (prisma/p2-threads.sql) ----
-- Threads and reactions (Caden, Nov 10 2026: Slack-like channels, slice 2).
--
--   * Message.parentId: a reply in a thread. One level only, and always in
--     its parent's conversation (a trigger checks both, whatever path writes
--     the row). Set when the message is sent; messages stay immutable.
--   * MessageReaction: one of a fixed set of marks on a message. Taking one
--     back sets removedAt. Server-only: nothing is granted to the API roles.
--
-- Idempotent: safe to run again, in one transaction or as one statement.
-- Also folded into supabase-manual-setup.sql.

BEGIN;

ALTER TABLE "public"."Message" ADD COLUMN IF NOT EXISTS "parentId" UUID;
DO $$ BEGIN
  ALTER TABLE "public"."Message" ADD CONSTRAINT "Message_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "public"."Message"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS "Message_parentId_createdAt_idx" ON "public"."Message"("parentId", "createdAt");

CREATE OR REPLACE FUNCTION "turfcut_private"."check_reply_parent"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  parent RECORD;
BEGIN
  SELECT m."conversationId", m."parentId" INTO STRICT parent FROM "public"."Message" m WHERE m."id" = NEW."parentId";
  IF parent."conversationId" <> NEW."conversationId" THEN
    RAISE EXCEPTION 'a reply belongs to its parent''s conversation' USING ERRCODE = 'check_violation';
  END IF;
  IF parent."parentId" IS NOT NULL THEN
    RAISE EXCEPTION 'a reply has no replies of its own' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."check_reply_parent"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "Message_reply_parent" ON "public"."Message";
CREATE TRIGGER "Message_reply_parent" BEFORE INSERT ON "public"."Message"
  FOR EACH ROW WHEN (NEW."parentId" IS NOT NULL) EXECUTE FUNCTION "turfcut_private"."check_reply_parent"();

CREATE TABLE IF NOT EXISTS "public"."MessageReaction" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "MessageReaction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MessageReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "public"."Message"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MessageReaction_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    -- The same set as REACTIONS in src/lib/chat.ts.
    CONSTRAINT "MessageReaction_emoji" CHECK ("emoji" IN ('👍', '❤️', '😂', '🎉', '👀', '✅'))
);
CREATE INDEX IF NOT EXISTS "MessageReaction_messageId_idx" ON "public"."MessageReaction"("messageId");
CREATE INDEX IF NOT EXISTS "MessageReaction_profileId_idx" ON "public"."MessageReaction"("profileId");
-- One live reaction per person per mark per message; taken-back rows stay as history.
CREATE UNIQUE INDEX IF NOT EXISTS "MessageReaction_live" ON "public"."MessageReaction"("messageId", "profileId", "emoji") WHERE "removedAt" IS NULL;

-- conversationId always matches the message (the M4 scope function).
DROP TRIGGER IF EXISTS "MessageReaction_scope" ON "public"."MessageReaction";
CREATE TRIGGER "MessageReaction_scope" BEFORE INSERT ON "public"."MessageReaction"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."copy_message_scope"();

-- Server-only.
ALTER TABLE "public"."MessageReaction" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."MessageReaction" FROM anon, authenticated;

COMMIT;

-- ---- Staff direct messages and mentions (prisma/p2-dm-mentions.sql) ----
-- Staff direct messages and mentions (Caden, Nov 10 2026: Slack-like
-- messaging, slice 3).
--
--   * A new conversation kind, STAFF_DM: a private conversation between two
--     staff members of one organization. One per pair there (orgId + dmKey is unique).
--     Its two people are MEMBER participants; nobody is added or removed by
--     hand. Leaving the organization ends it for that person (the MEMBER
--     trigger from p2-channels.sql), and the other keeps read-only history.
--   * MessageMention: who a message named with "@". Written with the
--     message and never changed. Server-only.
--
-- Idempotent: safe to run again, in one transaction or as one statement
-- (nothing below names the new enum value except through ::text).
-- Also folded into supabase-manual-setup.sql.

ALTER TYPE "public"."ConversationKind" ADD VALUE IF NOT EXISTS 'STAFF_DM';

BEGIN;

ALTER TABLE "public"."Conversation" ADD COLUMN IF NOT EXISTS "dmKey" TEXT;
-- One conversation per pair within an organization. (Two people who both move to another organization start a new one there; the old one stays closed to them.)
DROP INDEX IF EXISTS "public"."Conversation_dmKey_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_orgId_dmKey_key" ON "public"."Conversation"("orgId", "dmKey");

ALTER TABLE "public"."Conversation" DROP CONSTRAINT IF EXISTS "Conversation_kind_shape";
ALTER TABLE "public"."Conversation" ADD CONSTRAINT "Conversation_kind_shape" CHECK (
     ("kind"::text = 'DIRECT' AND "engagementId" IS NOT NULL)
  OR ("kind"::text = 'GROUP' AND "engagementId" IS NULL AND "name" IS NOT NULL)
  OR ("kind"::text = 'CHANNEL' AND "engagementId" IS NULL AND "name" IS NOT NULL)
  OR ("kind"::text = 'STAFF_DM' AND "engagementId" IS NULL AND "name" IS NULL));
-- The pair key is on staff conversations and nothing else: two different uuids, the lower first.
ALTER TABLE "public"."Conversation" DROP CONSTRAINT IF EXISTS "Conversation_dm_shape";
ALTER TABLE "public"."Conversation" ADD CONSTRAINT "Conversation_dm_shape" CHECK (
     ("kind"::text <> 'STAFF_DM' AND "dmKey" IS NULL)
  OR ("kind"::text = 'STAFF_DM' AND "dmKey" ~ '^[0-9a-f-]{36}:[0-9a-f-]{36}$' AND split_part("dmKey", ':', 1) < split_part("dmKey", ':', 2)));

-- Who may be a participant of what: the same function as in p2-channels.sql,
-- word for word (a test compares them). A staff conversation holds exactly
-- its two people, as MEMBER.
CREATE OR REPLACE FUNCTION "turfcut_private"."check_channel_participant"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  c RECORD;
BEGIN
  SELECT cv."kind"::text AS kind, cv."orgId", cv."staffOnly", to_jsonb(cv) ->> 'dmKey' AS "dmKey" INTO STRICT c FROM "public"."Conversation" cv WHERE cv."id" = NEW."conversationId";
  IF NEW."role"::text = 'MEMBER' THEN
    IF c.kind NOT IN ('CHANNEL', 'STAFF_DM') THEN
      RAISE EXCEPTION 'MEMBER participants belong to channels and staff conversations only' USING ERRCODE = 'check_violation';
    END IF;
    IF c.kind = 'STAFF_DM' AND position(NEW."profileId"::text IN c."dmKey") = 0 THEN
      RAISE EXCEPTION 'a staff conversation holds only its two people' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."removedAt" IS NULL AND NOT EXISTS (
         SELECT 1 FROM "public"."Profile" p WHERE p."id" = NEW."profileId" AND p."orgId" = c."orgId" AND p."role"::text <> 'WORKER' AND p."closedAt" IS NULL FOR SHARE) THEN
      RAISE EXCEPTION 'a channel member must belong to the channel''s organization' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF c.kind = 'STAFF_DM' THEN
    RAISE EXCEPTION 'a staff conversation has staff only' USING ERRCODE = 'check_violation';
  ELSIF c.kind = 'CHANNEL' THEN
    IF NEW."role"::text = 'MANAGER' THEN
      RAISE EXCEPTION 'staff join channels as MEMBER' USING ERRCODE = 'check_violation';
    END IF;
    IF c."staffOnly" AND NEW."removedAt" IS NULL THEN
      RAISE EXCEPTION 'a staff-only channel has no workers' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."check_channel_participant"() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS "public"."MessageMention" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageMention_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MessageMention_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "public"."Message"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "MessageMention_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "MessageMention_messageId_profileId_key" ON "public"."MessageMention"("messageId", "profileId");
CREATE INDEX IF NOT EXISTS "MessageMention_profileId_conversationId_idx" ON "public"."MessageMention"("profileId", "conversationId");

-- conversationId always matches the message; a mention is never changed or removed.
DROP TRIGGER IF EXISTS "MessageMention_scope" ON "public"."MessageMention";
CREATE TRIGGER "MessageMention_scope" BEFORE INSERT ON "public"."MessageMention"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."copy_message_scope"();
DROP TRIGGER IF EXISTS "MessageMention_append_only" ON "public"."MessageMention";
CREATE TRIGGER "MessageMention_append_only" BEFORE UPDATE OR DELETE ON "public"."MessageMention"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();

-- Server-only.
ALTER TABLE "public"."MessageMention" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."MessageMention" FROM anon, authenticated;

COMMIT;

-- ---- Sector, activity and place of work on jobs (prisma/p3-sectors.sql) ----
-- Sector, activity and place of work on jobs (Caden, Nov 10 2026: the
-- private-sector work starts here; data-model change approved).
--
--   * Job.sector: POLITICAL, NONPROFIT or PRIVATE. Stated by the
--     organization, never inferred.
--   * Job.activity: what the work is (the founder's eight activities).
--   * Job.workMode: FIELD, or REMOTE / ONSITE for phone work.
--
-- Job.type (PETITION / CANVASS, and PHONE from pb1-phone-banking.sql) stays: it is how the work is counted.
-- Existing jobs are labelled from it and nothing else about them changes.
--
-- Only the two live activities can be stored. The check at the end is the
-- hard stop: a planned activity, another sector or another work mode is
-- refused by the database until the slice that builds it loosens the check.
-- So a sales job can never be stored as canvassing, and nothing planned can
-- be passed off as live.
--
-- ONE DEFINITION. The check "Job_activity_live" and the function
-- job_activity_from_type are defined here and nowhere else. A slice that
-- makes another activity live edits THIS file (and its copy in
-- supabase-manual-setup.sql) in the same commit; it never redefines them in
-- a file of its own. This file is re-runnable, so a second definition
-- elsewhere would be silently undone the next time this one ran. A test
-- (job-taxonomy.test.ts) refuses a second definition anywhere in prisma/.
--
-- The sector and place of existing jobs are assigned here, not stated by
-- anyone: every job so far is political field work, because that is all the
-- platform has offered. From the first other sector on, the organization
-- states it when posting.
--
-- Idempotent: safe to run again, in one transaction or as one statement.
-- Also folded into supabase-manual-setup.sql.

BEGIN;

-- Everything below holds a lock on "Job" until COMMIT. Wait a few seconds for it at most, rather than queue every read of jobs behind a long transaction.
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
  CREATE TYPE "public"."Sector" AS ENUM ('POLITICAL', 'NONPROFIT', 'PRIVATE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE "public"."WorkActivity" AS ENUM ('PETITION_CIRCULATION', 'DOOR_CANVASSING', 'PHONE_BANKING', 'PHONE_POLLING', 'DOOR_POLLING', 'DOOR_FUNDRAISING', 'DOOR_SALES', 'PHONE_SALES');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE "public"."WorkMode" AS ENUM ('FIELD', 'REMOTE', 'ONSITE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "public"."Job" ADD COLUMN IF NOT EXISTS "sector" "public"."Sector" NOT NULL DEFAULT 'POLITICAL';
ALTER TABLE "public"."Job" ADD COLUMN IF NOT EXISTS "activity" "public"."WorkActivity";
ALTER TABLE "public"."Job" ADD COLUMN IF NOT EXISTS "workMode" "public"."WorkMode" NOT NULL DEFAULT 'FIELD';

-- A row that arrives without an activity gets the one its type means. (The
-- app names it; this covers every other way a job is written.)
CREATE OR REPLACE FUNCTION "turfcut_private"."job_activity_from_type"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- No activity named, or the counting type changed and the activity was left as it was: the activity follows the type.
  IF NEW."activity" IS NULL OR (TG_OP = 'UPDATE' AND NEW."type" IS DISTINCT FROM OLD."type" AND NEW."activity" IS NOT DISTINCT FROM OLD."activity") THEN
    NEW."activity" := CASE NEW."type"::text WHEN 'PETITION' THEN 'PETITION_CIRCULATION' WHEN 'PHONE' THEN 'PHONE_BANKING' ELSE 'DOOR_CANVASSING' END::"public"."WorkActivity";
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."job_activity_from_type"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "Job_activity_from_type" ON "public"."Job";
CREATE TRIGGER "Job_activity_from_type" BEFORE INSERT OR UPDATE OF "type", "activity" ON "public"."Job"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."job_activity_from_type"();

-- Existing jobs: labelled from their type. Nothing else about them changes.
UPDATE "public"."Job" SET "activity" = CASE "type"::text WHEN 'PETITION' THEN 'PETITION_CIRCULATION' WHEN 'PHONE' THEN 'PHONE_BANKING' ELSE 'DOOR_CANVASSING' END::"public"."WorkActivity" WHERE "activity" IS NULL;
ALTER TABLE "public"."Job" ALTER COLUMN "activity" SET NOT NULL;

-- The hard stop. What can be stored today, and how type and activity go together:
--   petition circulation = PETITION, political, in the field;
--   door-to-door canvassing = CANVASS, political, in the field.
ALTER TABLE "public"."Job" DROP CONSTRAINT IF EXISTS "Job_activity_live";
ALTER TABLE "public"."Job" ADD CONSTRAINT "Job_activity_live" CHECK (
  "sector"::text = 'POLITICAL' AND "workMode"::text = 'FIELD' AND (
       ("activity"::text = 'PETITION_CIRCULATION' AND "type"::text = 'PETITION')
    OR ("activity"::text = 'DOOR_CANVASSING' AND "type"::text = 'CANVASS')));

CREATE INDEX IF NOT EXISTS "Job_sector_activity_idx" ON "public"."Job"("sector", "activity");

COMMIT;

-- ---- File-to-walkbook pilot (W1, prisma/w1-walkbooks.sql) ----
BEGIN;
-- Don't queue the app behind a long transaction: after 5 seconds of waiting
-- this stops and rolls back (nothing changes); run it again.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "public"."AddressImport" (
    "id" UUID NOT NULL,
    "orgId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "recordSource" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "license" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "keptCount" INTEGER NOT NULL,
    "droppedColumns" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "sourceSystem" TEXT,
    "deleteAfter" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 days'),
    "purgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AddressImport_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AddressImport_fileName_length" CHECK (char_length("fileName") BETWEEN 1 AND 200),
    CONSTRAINT "AddressImport_recordSource_length" CHECK (char_length("recordSource") BETWEEN 1 AND 200),
    CONSTRAINT "AddressImport_purpose_length" CHECK (char_length("purpose") BETWEEN 1 AND 500),
    CONSTRAINT "AddressImport_license_length" CHECK (char_length("license") BETWEEN 1 AND 500),
    CONSTRAINT "AddressImport_counts" CHECK ("rowCount" BETWEEN 1 AND 10000 AND "keptCount" BETWEEN 1 AND "rowCount")
);
CREATE INDEX IF NOT EXISTS "AddressImport_orgId_createdAt_idx" ON "public"."AddressImport"("orgId", "createdAt");
CREATE INDEX IF NOT EXISTS "AddressImport_uploadedById_idx" ON "public"."AddressImport"("uploadedById");

CREATE TABLE IF NOT EXISTS "public"."ImportedAddress" (
    "id" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "line1" TEXT NOT NULL,
    "unit" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "zip" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "sourceRecordId" TEXT,
    "sourceData" JSONB,

    CONSTRAINT "ImportedAddress_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ImportedAddress_line1_length" CHECK (char_length("line1") BETWEEN 1 AND 200),
    CONSTRAINT "ImportedAddress_unit_length" CHECK ("unit" IS NULL OR char_length("unit") BETWEEN 1 AND 50),
    CONSTRAINT "ImportedAddress_city_length" CHECK (char_length("city") BETWEEN 1 AND 100),
    CONSTRAINT "ImportedAddress_state" CHECK ("state" ~ '^[A-Z]{2}$'),
    CONSTRAINT "ImportedAddress_zip" CHECK ("zip" ~ '^[0-9]{5}$'),
    CONSTRAINT "ImportedAddress_point" CHECK (("lat" IS NULL) = ("lng" IS NULL) AND ("lat" IS NULL OR ("lat" BETWEEN -90 AND 90 AND "lng" BETWEEN -180 AND 180)))
);
CREATE UNIQUE INDEX IF NOT EXISTS "ImportedAddress_importId_rowNumber_key" ON "public"."ImportedAddress"("importId", "rowNumber");

CREATE TABLE IF NOT EXISTS "public"."Walkbook" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "importId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Walkbook_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Walkbook_number" CHECK ("number" BETWEEN 1 AND 100000),
    CONSTRAINT "Walkbook_name_length" CHECK (char_length("name") BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS "Walkbook_jobId_number_key" ON "public"."Walkbook"("jobId", "number");
CREATE INDEX IF NOT EXISTS "Walkbook_importId_idx" ON "public"."Walkbook"("importId");
CREATE INDEX IF NOT EXISTS "Walkbook_createdById_idx" ON "public"."Walkbook"("createdById");

CREATE TABLE IF NOT EXISTS "public"."WalkbookStop" (
    "id" UUID NOT NULL,
    "walkbookId" UUID NOT NULL,
    "addressId" UUID,
    "stopNumber" INTEGER NOT NULL,

    CONSTRAINT "WalkbookStop_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WalkbookStop_stopNumber" CHECK ("stopNumber" BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX IF NOT EXISTS "WalkbookStop_walkbookId_stopNumber_key" ON "public"."WalkbookStop"("walkbookId", "stopNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "WalkbookStop_walkbookId_addressId_key" ON "public"."WalkbookStop"("walkbookId", "addressId");
CREATE INDEX IF NOT EXISTS "WalkbookStop_addressId_idx" ON "public"."WalkbookStop"("addressId");

CREATE TABLE IF NOT EXISTS "public"."WalkbookAssignment" (
    "id" UUID NOT NULL,
    "walkbookId" UUID NOT NULL,
    "engagementId" UUID,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalkbookAssignment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "WalkbookAssignment_walkbookId_createdAt_idx" ON "public"."WalkbookAssignment"("walkbookId", "createdAt");
CREATE INDEX IF NOT EXISTS "WalkbookAssignment_engagementId_idx" ON "public"."WalkbookAssignment"("engagementId");
CREATE INDEX IF NOT EXISTS "WalkbookAssignment_actorId_idx" ON "public"."WalkbookAssignment"("actorId");

DO $$ BEGIN
  ALTER TABLE "public"."AddressImport" ADD CONSTRAINT "AddressImport_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."AddressImport" ADD CONSTRAINT "AddressImport_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."ImportedAddress" ADD CONSTRAINT "ImportedAddress_importId_fkey" FOREIGN KEY ("importId") REFERENCES "public"."AddressImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."Walkbook" ADD CONSTRAINT "Walkbook_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."Walkbook" ADD CONSTRAINT "Walkbook_importId_fkey" FOREIGN KEY ("importId") REFERENCES "public"."AddressImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."Walkbook" ADD CONSTRAINT "Walkbook_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."WalkbookStop" ADD CONSTRAINT "WalkbookStop_walkbookId_fkey" FOREIGN KEY ("walkbookId") REFERENCES "public"."Walkbook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."WalkbookStop" ADD CONSTRAINT "WalkbookStop_addressId_fkey" FOREIGN KEY ("addressId") REFERENCES "public"."ImportedAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."WalkbookAssignment" ADD CONSTRAINT "WalkbookAssignment_walkbookId_fkey" FOREIGN KEY ("walkbookId") REFERENCES "public"."Walkbook"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."WalkbookAssignment" ADD CONSTRAINT "WalkbookAssignment_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."WalkbookAssignment" ADD CONSTRAINT "WalkbookAssignment_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- ---- Keep every column, and the 30-day purge (Caden, Nov 17 2026) ----
-- Also upgrades a database that already ran the first version of this file.
ALTER TABLE "public"."AddressImport"
  ADD COLUMN IF NOT EXISTS "sourceSystem" TEXT,
  ADD COLUMN IF NOT EXISTS "deleteAfter" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 days'),
  ADD COLUMN IF NOT EXISTS "purgedAt" TIMESTAMP(3);
ALTER TABLE "public"."ImportedAddress"
  ADD COLUMN IF NOT EXISTS "sourceRecordId" TEXT,
  ADD COLUMN IF NOT EXISTS "sourceData" JSONB;

DO $$ BEGIN
  ALTER TABLE "public"."AddressImport" ADD CONSTRAINT "AddressImport_deleteAfter" CHECK ("deleteAfter" > "createdAt");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "public"."AddressImport" ADD CONSTRAINT "AddressImport_sourceSystem" CHECK ("sourceSystem" IS NULL OR "sourceSystem" IN ('ECANVASSER', 'VAN', 'PDI', 'OTHER'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "public"."ImportedAddress" ADD CONSTRAINT "ImportedAddress_sourceRecordId_length" CHECK ("sourceRecordId" IS NULL OR char_length("sourceRecordId") BETWEEN 1 AND 100);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- An object of header -> value, at most 16 KB a row (a file is capped at 10,000 rows).
DO $$ BEGIN
  ALTER TABLE "public"."ImportedAddress" ADD CONSTRAINT "ImportedAddress_sourceData" CHECK ("sourceData" IS NULL OR (jsonb_typeof("sourceData") = 'object' AND octet_length("sourceData"::text) <= 16384));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- A record ID names one row of one import.
CREATE UNIQUE INDEX IF NOT EXISTS "ImportedAddress_importId_sourceRecordId_key" ON "public"."ImportedAddress"("importId", "sourceRecordId") WHERE "sourceRecordId" IS NOT NULL;
-- The purge finds imports that are due.
CREATE INDEX IF NOT EXISTS "AddressImport_deleteAfter_idx" ON "public"."AddressImport"("deleteAfter") WHERE "purgedAt" IS NULL;

-- The purge fix: a stop outlives its address.
ALTER TABLE "public"."WalkbookStop" ALTER COLUMN "addressId" DROP NOT NULL;
ALTER TABLE "public"."WalkbookStop" DROP CONSTRAINT IF EXISTS "WalkbookStop_addressId_fkey";
ALTER TABLE "public"."WalkbookStop" ADD CONSTRAINT "WalkbookStop_addressId_fkey" FOREIGN KEY ("addressId") REFERENCES "public"."ImportedAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Append-only (rule 3): who held a walkbook, and when, is history.
-- Needs turfcut_private.append_only() from m4-migration.sql.
CREATE OR REPLACE TRIGGER "WalkbookAssignment_append_only" BEFORE UPDATE OR DELETE ON "public"."WalkbookAssignment"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "WalkbookAssignment_no_truncate" BEFORE TRUNCATE ON "public"."WalkbookAssignment"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

-- Server-only: no grants, no policies (deny by default).
ALTER TABLE "public"."AddressImport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ImportedAddress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Walkbook" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."WalkbookStop" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."WalkbookAssignment" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."AddressImport", "public"."ImportedAddress", "public"."Walkbook", "public"."WalkbookStop", "public"."WalkbookAssignment" FROM anon, authenticated;

COMMIT;

-- ---- Stop outcomes (W2, prisma/w2-stop-outcomes.sql) ----
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
  CREATE TYPE "public"."StopOutcomeKind" AS ENUM ('DONE', 'COME_BACK', 'NOT_HOME', 'DO_NOT_KNOCK', 'REFUSED', 'MOVED_VACANT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "public"."StopOutcome" (
    "id" UUID NOT NULL,
    "stopId" UUID NOT NULL,
    "engagementId" UUID NOT NULL,
    "shiftId" UUID,
    "outcome" "public"."StopOutcomeKind" NOT NULL,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StopOutcome_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StopOutcome_stopId_createdAt_idx" ON "public"."StopOutcome"("stopId", "createdAt");
CREATE INDEX IF NOT EXISTS "StopOutcome_engagementId_idx" ON "public"."StopOutcome"("engagementId");
CREATE INDEX IF NOT EXISTS "StopOutcome_shiftId_idx" ON "public"."StopOutcome"("shiftId");
CREATE INDEX IF NOT EXISTS "StopOutcome_recordedById_idx" ON "public"."StopOutcome"("recordedById");

CREATE TABLE IF NOT EXISTS "public"."StopOutcomeAnswer" (
    "id" UUID NOT NULL,
    "outcomeId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "intValue" INTEGER,
    "boolValue" BOOLEAN,

    CONSTRAINT "StopOutcomeAnswer_pkey" PRIMARY KEY ("id"),
    -- The only fields there are. Adding one is a reviewed change to this file, not a string the app can invent.
    CONSTRAINT "StopOutcomeAnswer_key" CHECK ("key" IN ('talked_to', 'left_literature', 'signatures')),
    CONSTRAINT "StopOutcomeAnswer_shape" CHECK (
      ("key" = 'signatures' AND "intValue" IS NOT NULL AND "intValue" BETWEEN 0 AND 50 AND "boolValue" IS NULL)
      OR ("key" IN ('talked_to', 'left_literature') AND "boolValue" IS NOT NULL AND "intValue" IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "StopOutcomeAnswer_outcomeId_key_key" ON "public"."StopOutcomeAnswer"("outcomeId", "key");

DO $$ BEGIN
  ALTER TABLE "public"."StopOutcome" ADD CONSTRAINT "StopOutcome_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "public"."WalkbookStop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."StopOutcome" ADD CONSTRAINT "StopOutcome_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."StopOutcome" ADD CONSTRAINT "StopOutcome_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "public"."Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."StopOutcome" ADD CONSTRAINT "StopOutcome_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."StopOutcomeAnswer" ADD CONSTRAINT "StopOutcomeAnswer_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "public"."StopOutcome"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Append-only (rule 3). Needs turfcut_private.append_only() from m4-migration.sql.
CREATE OR REPLACE TRIGGER "StopOutcome_append_only" BEFORE UPDATE OR DELETE ON "public"."StopOutcome"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "StopOutcome_no_truncate" BEFORE TRUNCATE ON "public"."StopOutcome"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "StopOutcomeAnswer_append_only" BEFORE UPDATE OR DELETE ON "public"."StopOutcomeAnswer"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "StopOutcomeAnswer_no_truncate" BEFORE TRUNCATE ON "public"."StopOutcomeAnswer"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

ALTER TABLE "public"."StopOutcome" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."StopOutcomeAnswer" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."StopOutcome", "public"."StopOutcomeAnswer" FROM anon, authenticated;

COMMIT;

-- ---- Polling at the door (W5, prisma/w5-polls.sql) ----
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "public"."PollQuestion" (
    "id" UUID NOT NULL,
    "jobId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "supersedesId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PollQuestion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PollQuestion_position" CHECK ("position" BETWEEN 1 AND 10),
    CONSTRAINT "PollQuestion_prompt_length" CHECK (char_length("prompt") BETWEEN 1 AND 200),
    CONSTRAINT "PollQuestion_not_self" CHECK ("supersedesId" IS DISTINCT FROM "id")
);
CREATE INDEX IF NOT EXISTS "PollQuestion_jobId_position_idx" ON "public"."PollQuestion"("jobId", "position");
CREATE INDEX IF NOT EXISTS "PollQuestion_createdById_idx" ON "public"."PollQuestion"("createdById");
-- A question is superseded at most once, so the chain of versions never forks.
CREATE UNIQUE INDEX IF NOT EXISTS "PollQuestion_supersedesId_key" ON "public"."PollQuestion"("supersedesId");

CREATE TABLE IF NOT EXISTS "public"."PollChoice" (
    "id" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "PollChoice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PollChoice_position" CHECK ("position" BETWEEN 1 AND 8),
    CONSTRAINT "PollChoice_label_length" CHECK (char_length("label") BETWEEN 1 AND 60)
);
CREATE UNIQUE INDEX IF NOT EXISTS "PollChoice_questionId_position_key" ON "public"."PollChoice"("questionId", "position");
-- So an answer can name a choice together with its question, and the database refuses a choice that belongs to another question.
CREATE UNIQUE INDEX IF NOT EXISTS "PollChoice_id_questionId_key" ON "public"."PollChoice"("id", "questionId");

CREATE TABLE IF NOT EXISTS "public"."PollAnswer" (
    "id" UUID NOT NULL,
    "stopId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "choiceId" UUID,
    "declined" BOOLEAN NOT NULL DEFAULT false,
    "engagementId" UUID,
    "recordedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PollAnswer_pkey" PRIMARY KEY ("id"),
    -- Exactly one of a choice and "declined".
    CONSTRAINT "PollAnswer_choice_or_declined" CHECK (("choiceId" IS NOT NULL) <> "declined")
);
CREATE INDEX IF NOT EXISTS "PollAnswer_stopId_questionId_createdAt_idx" ON "public"."PollAnswer"("stopId", "questionId", "createdAt");
CREATE INDEX IF NOT EXISTS "PollAnswer_questionId_idx" ON "public"."PollAnswer"("questionId");
CREATE INDEX IF NOT EXISTS "PollAnswer_engagementId_idx" ON "public"."PollAnswer"("engagementId");
CREATE INDEX IF NOT EXISTS "PollAnswer_recordedById_idx" ON "public"."PollAnswer"("recordedById");

DO $$ BEGIN
  ALTER TABLE "public"."PollQuestion" ADD CONSTRAINT "PollQuestion_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "public"."Job"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PollQuestion" ADD CONSTRAINT "PollQuestion_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "public"."PollQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PollQuestion" ADD CONSTRAINT "PollQuestion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PollChoice" ADD CONSTRAINT "PollChoice_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "public"."PollQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PollAnswer" ADD CONSTRAINT "PollAnswer_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "public"."WalkbookStop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PollAnswer" ADD CONSTRAINT "PollAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "public"."PollQuestion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
-- A choice goes with its own question (a null choice, "declined", is not checked).
DO $$ BEGIN
  ALTER TABLE "public"."PollAnswer" ADD CONSTRAINT "PollAnswer_choiceId_questionId_fkey" FOREIGN KEY ("choiceId", "questionId") REFERENCES "public"."PollChoice"("id", "questionId") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PollAnswer" ADD CONSTRAINT "PollAnswer_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "public"."Engagement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "public"."PollAnswer" ADD CONSTRAINT "PollAnswer_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "public"."Profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Append-only (rule 3). Needs turfcut_private.append_only() from m4-migration.sql.
CREATE OR REPLACE TRIGGER "PollQuestion_append_only" BEFORE UPDATE OR DELETE ON "public"."PollQuestion"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "PollQuestion_no_truncate" BEFORE TRUNCATE ON "public"."PollQuestion"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "PollChoice_append_only" BEFORE UPDATE OR DELETE ON "public"."PollChoice"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "PollChoice_no_truncate" BEFORE TRUNCATE ON "public"."PollChoice"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "PollAnswer_append_only" BEFORE UPDATE OR DELETE ON "public"."PollAnswer"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."append_only"();
CREATE OR REPLACE TRIGGER "PollAnswer_no_truncate" BEFORE TRUNCATE ON "public"."PollAnswer"
  FOR EACH STATEMENT EXECUTE FUNCTION "turfcut_private"."append_only"();

ALTER TABLE "public"."PollQuestion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PollChoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."PollAnswer" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "public"."PollQuestion", "public"."PollChoice", "public"."PollAnswer" FROM anon, authenticated;

COMMIT;

-- "We provide training" on jobs (PR #187). Also in prisma/c3-provides-training.sql.
-- Existing jobs stay false. Safe to run again (no-op when the column is already on CREATE TABLE above).
ALTER TABLE "public"."Job" ADD COLUMN IF NOT EXISTS "providesTraining" BOOLEAN NOT NULL DEFAULT false;

-- ---- Volunteers (prisma/v1-volunteers.sql, docs/product/VOLUNTEERS.md) ----
-- The enum value and WorkerSharing.volunteerAudience are in the definitions above. These are the guards: a volunteer
-- job has no pay rate, is door canvassing once published and never private-sector, gets no pay line, and cannot turn
-- from paid to volunteer or back once people are on it. Also in prisma/v1-volunteers.sql; keep the two the same.
ALTER TABLE "public"."Job" DROP CONSTRAINT IF EXISTS "Job_volunteer_no_rate";
ALTER TABLE "public"."Job" ADD CONSTRAINT "Job_volunteer_no_rate" CHECK (
  "compensationMethod"::text <> 'VOLUNTEER' OR "payRateCents" IS NULL);

-- A draft may be part-way (the builder saves as it goes); from published on, the pair must hold.
ALTER TABLE "public"."Job" DROP CONSTRAINT IF EXISTS "Job_volunteer_canvass";
ALTER TABLE "public"."Job" ADD CONSTRAINT "Job_volunteer_canvass" CHECK (
  "compensationMethod"::text <> 'VOLUNTEER' OR "status"::text = 'DRAFT'
  OR ("type"::text = 'CANVASS' AND "sector"::text <> 'PRIVATE'));

-- No pay line for work on a volunteer job. A line names its engagement, its
-- shift, the approval it pays, or several: it is refused if any of them
-- belongs to a volunteer job.
CREATE OR REPLACE FUNCTION "turfcut_private"."payout_not_for_volunteer"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "public"."Engagement" e JOIN "public"."Job" j ON j."id" = e."jobId"
     WHERE j."compensationMethod"::text = 'VOLUNTEER'
       AND (e."id" = NEW."engagementId"
            OR e."id" = (SELECT s."engagementId" FROM "public"."Shift" s WHERE s."id" = NEW."shiftId")
            OR e."id" = (SELECT s."engagementId" FROM "public"."Validation" v JOIN "public"."Shift" s ON s."id" = v."shiftId" WHERE v."id" = NEW."validationId"))
  ) THEN
    RAISE EXCEPTION 'A volunteer job has no pay: no pay line can be written for it' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."payout_not_for_volunteer"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "Payout_not_for_volunteer" ON "public"."Payout";
CREATE TRIGGER "Payout_not_for_volunteer" BEFORE INSERT ON "public"."Payout"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."payout_not_for_volunteer"();

-- People sign up for paid work or for volunteering, never "whichever it turns out to be".
CREATE OR REPLACE FUNCTION "turfcut_private"."job_volunteer_fixed"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF (OLD."compensationMethod"::text = 'VOLUNTEER') IS DISTINCT FROM (NEW."compensationMethod"::text = 'VOLUNTEER')
     AND EXISTS (SELECT 1 FROM "public"."Engagement" e WHERE e."jobId" = NEW."id") THEN
    RAISE EXCEPTION 'A job with people on it can''t change between paid and volunteer' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION "turfcut_private"."job_volunteer_fixed"() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS "Job_volunteer_fixed" ON "public"."Job";
CREATE TRIGGER "Job_volunteer_fixed" BEFORE UPDATE OF "compensationMethod" ON "public"."Job"
  FOR EACH ROW EXECUTE FUNCTION "turfcut_private"."job_volunteer_fixed"();
