-- W6: a worker is told when staff hand them a walkbook.
--
-- NotificationKind gains WALKBOOK_ASSIGNED. The notice is about the worker's
-- engagement on the job (engagementId), so the Notification_subject check in
-- m10-admin.sql already allows it. Nothing else changes.
--
-- Not inside a transaction: a new enum value can't be used in the transaction
-- that adds it. Safe to run more than once.
ALTER TYPE "public"."NotificationKind" ADD VALUE IF NOT EXISTS 'WALKBOOK_ASSIGNED';
