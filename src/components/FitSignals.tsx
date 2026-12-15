import { FIT_FIELDS, type EmployerFieldView, type EmployerFitView } from "@/lib/political-fit";

/**
 * Political-fit signals as an organization sees them. "Not shared" is styled
 * exactly like any neutral value — no warning colour, icon or ordering
 * penalty — because withholding is never a signal.
 */
export function FitSignals({ view }: { view: EmployerFitView }) {
  return (
    <div className="space-y-3">
      <dl className="list-card">
        {FIT_FIELDS.map((f) => {
          // A hiring snapshot is frozen as the organization saw it: one taken before a field existed lacks it, and
          // it is left out rather than shown as "Not shared", which would claim the worker withheld it then.
          const field = view.fields[f.key] as EmployerFieldView | undefined;
          if (!field) return null;
          return (
            <div key={f.key} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:justify-between sm:gap-4">
              <dt className="text-muted">{f.label}</dt>
              <dd className="text-fg sm:text-right">
                {field.shared ? field.lines.map((l) => <span key={l} className="block">{l}</span>) : "Not shared"}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="text-hint">{view.basis}</p>
    </div>
  );
}
