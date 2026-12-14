# TurfCut type comparison: Inter and Public Sans

Public Sans is the candidate, not a design sign-off. No palette, spacing, type scale, theme, dock, data, or schema changes. The wordmark retains Inter, and Inter still covers Greek and Cyrillic. Local Public Sans variable files from Fontsource 5.3.1 provide Latin, extended Latin and Vietnamese (OFL).

| Screen | Inter control | Public Sans |
|---|---|---|
| Worker Today, 390 px | [Inter](worker-today-inter.webp) | [Public Sans](worker-today-public-sans.webp) |
| Hiring desk, 1440 px | [Inter](hiring-desk-inter.webp) | [Public Sans](hiring-desk-public-sans.webp) |

Captured on the same local Next build with only the semantic font stack changed between shots. The worker screenshot uses a synthetic adaptation of the Today next-shift card plus the actual shared frame and worker dock. The Hiring screenshot renders the real components from [draft #266](https://github.com/whiterican/TurfCut/pull/266) with synthetic rows; its code and layout are not part of this change.

Chromium DevTools confirmed the actual custom-rendered faces in both headings, Public Sans for María Peña and Nguyễn An, Inter for Елена and Γεωργία, equal widths for 0–9 in a tabular run, and the candidate family in a native select. Hiring also fit 320 px in light and dark, with the comparison table open. This was not a signed-in production test, a physical iPhone replay, an offline shift reopen, or a full-screen turf editor replay.

For a local replay, use the ignored worker route at `src/app/zz-preview/typography/page.tsx` with the included fixture and the existing #266 Hiring fixture at `src/app/zz-preview/hiring-desk/page.tsx`. Run Next locally with dummy Supabase and DB values, plus Python Playwright/Chromium with the port and executable set in the replay. The Hiring fixture also needs the component, stylesheet, HiringDay and pure hiring logic from #266; use a local trial combination and do not commit the preview routes.
