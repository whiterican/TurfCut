import type { ReactNode } from "react";
import type { OrgProfileView } from "@/lib/org-profile-data";
import { FIT_FIELDS } from "@/lib/political-fit";
import { plural } from "@/lib/format";
import { profileScorecardSummary } from "@/lib/profile-summary";
import { ScorecardPanel } from "@/components/ScorecardPanel";
import { AvailabilityStatement } from "@/components/AvailabilityStatement";
import { CredentialList } from "@/components/CredentialList";
import { ExperienceList } from "@/components/ExperienceList";
import { FitSignals } from "@/components/FitSignals";
import { NotSharedChip } from "@/components/staff/NotSharedChip";
import { ChevronDown } from "lucide-react";
import styles from "./HiringPeople.module.css";

function Part({ name, summary, children }: { name: string; summary: ReactNode; children?: ReactNode }) {
  const row = <><span className={styles.name}>{name}</span><span className={styles.value}>{summary}</span></>;
  return children ? (
    <details className={styles.part}>
      <summary className={styles.row}>{row}<ChevronDown aria-hidden className={styles.arrow} /></summary>
      <div className={styles.detail}>{children}</div>
    </details>
  ) : <div className={styles.part}><div className={styles.row}>{row}</div></div>;
}

/** One consent-filtered view for organization pages and the worker's own preview. */
export function OrgProfileSections({ view, heading = "What they share with you now" }: { view: OrgProfileView; heading?: string }) {
  const scorecard = profileScorecardSummary(view.scorecard.lifetime);
  const availability = view.availability;
  const hasAvailability = availability !== "withheld" && !!availability && !!(availability.usual || availability.dates.length || availability.note);
  const fitFields = FIT_FIELDS.filter(f => view.fit.fields[f.key]);
  const sharedFit = fitFields.filter(f => view.fit.fields[f.key].shared).length;
  return (
    <section className="section">
      <h2 className="section-title">{heading}</h2>
      <div className={`card ${styles.rows}`}>
        <Part name="Scorecard" summary={scorecard ?? <NotSharedChip what="scorecard" />}>
          {scorecard !== null && <ScorecardPanel periods={view.scorecard} />}
        </Part>
        <Part name="Availability" summary={availability === "withheld" ? <NotSharedChip what="availability" />
          : hasAvailability ? availability?.usual || (availability?.dates.length ? `Coming up: ${availability.dates[0]}.` : availability?.note ? `Note: “${availability.note}”` : null)
            : "No availability set yet."}>
          {hasAvailability && <AvailabilityStatement view={availability} />}
        </Part>
        <Part name="Credentials" summary={view.credentials === "withheld" ? <NotSharedChip what="credentials" />
          : view.credentials.length ? plural(view.credentials.length, "credential") : "No credentials added."}>
          {view.credentials !== "withheld" && view.credentials.length > 0 && <CredentialList view={view.credentials} today={view.today} />}
        </Part>
        <Part name="Experience" summary={view.experience === "withheld" ? <NotSharedChip what="experience" />
          : view.experience.length ? plural(view.experience.length, "experience record") : "No experience yet"}>
          {view.experience !== "withheld" && view.experience.length > 0 && <ExperienceList records={view.experience} />}
        </Part>
        {/* Volunteer work: its own audience, totals only, never which campaigns or organizations (VOLUNTEERS.md slice 5). */}
        <Part name="Volunteer work" summary={view.volunteer === "withheld" ? <NotSharedChip what="volunteer work" />
          : view.volunteer ? plural(view.volunteer.verifiedShifts, "verified volunteer shift") : "No verified volunteer work yet."}>
          {view.volunteer && view.volunteer !== "withheld" && (
            <p className="text-sm text-muted">
              {plural(Math.round(view.volunteer.activeHours * 10) / 10, "active hour")}, {plural(view.volunteer.doorsAttempted, "door")},{" "}
              {plural(view.volunteer.contacts, "contact")}, for {plural(view.volunteer.organizationsCount, "organization")}. Unpaid; kept apart
              from the scorecard and never used to match or rank.
            </p>
          )}
        </Part>
        <Part name="Political fit" summary={sharedFit ? `${sharedFit} of ${fitFields.length} fields shared`
          : <><NotSharedChip what="political fit" /><span className="text-hint mt-1 block">{view.fit.basis}</span></>}>
          {sharedFit > 0 && <FitSignals view={view.fit} />}
        </Part>
      </div>
      <p className="text-hint">Only what the worker shares with your organization, as of now. &ldquo;Not shared&rdquo; says nothing about them.</p>
    </section>
  );
}
