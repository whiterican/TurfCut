import type { ExperienceRecord } from "@prisma/client";
import { db } from "@/lib/db";
import { loadAvailability } from "@/lib/availability-data";
import { loadCredentials } from "@/lib/credentials-data";
import { orgProfileView, type OrgOrPublic, type ProfileSource } from "@/lib/org-profile";
import { loadLatestPreference, orgHasFitRelationship } from "@/lib/political-fit-data";
import { loadScorecardPeriods, loadVolunteerRecord } from "@/lib/scorecard-data";
import { loadSharing, orgViewer } from "@/lib/sharing-data";

/**
 * What orgProfileView draws from, or null when there's no such worker.
 * Without `fit` the worker's political-fit answers are never read (the
 * inspector view, redesign §4.3).
 */
async function loadProfileSource(workerId: string, fit = true): Promise<ProfileSource<ExperienceRecord> | null> {
  const [worker, sharing, periods, avail, credentials, experience, preference, volunteer] = await Promise.all([
    db().worker.findUnique({ where: { id: workerId }, select: { displayName: true } }),
    loadSharing(workerId),
    loadScorecardPeriods(workerId),
    loadAvailability(workerId),
    loadCredentials(workerId),
    db().experienceRecord.findMany({ where: { workerId }, orderBy: { startDate: "desc" } }),
    fit ? loadLatestPreference(workerId) : null,
    loadVolunteerRecord(workerId),
  ]);
  if (!worker) return null;
  return { displayName: worker.displayName, sharing: sharing.choices, periods, availability: avail.availability, credentials, experience, preference, volunteer };
}

export type OrgProfileView = ReturnType<typeof orgProfileView<ExperienceRecord>>;

/**
 * The worker's profile as one organization's staff see it right now, or
 * null for a missing or closed account. Call it only after workerAccessFor
 * let this organization open the profile.
 */
export async function loadOrgProfile(workerId: string, orgId: string, now = new Date(), opts: { fit?: boolean } = {}): Promise<OrgProfileView | null> {
  const fit = opts.fit ?? true;
  const [src, viewer, fitRelationship] = await Promise.all([loadProfileSource(workerId, fit), orgViewer(workerId, orgId), fit ? orgHasFitRelationship(workerId, orgId) : false]);
  if (!src || viewer.kind !== "org") return null;
  return orgProfileView(src, viewer, now, fitRelationship);
}

/** The same view for a viewer the worker picks on the preview (C2.6). */
export async function previewOrgProfile(workerId: string, viewer: OrgOrPublic, now = new Date()): Promise<OrgProfileView | null> {
  const src = await loadProfileSource(workerId);
  // The preview pictures an organization "after you apply to one of its jobs": a paid application, which counts for fit.
  return src && orgProfileView(src, viewer, now, true);
}
