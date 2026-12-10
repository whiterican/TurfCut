# Full-screen turf workspace: browser evidence

The captures show the real TurfMap component using a synthetic, locally supplied map
style. They are not production screenshots. At 320 and 390 CSS pixels the fixture
uses the walkbook cut configuration without staging tools; at 1440 it exercises
the staging-enabled editor. The device emulation applied top/bottom safe areas
of 59 and 34 CSS pixels on phone. The screen remains a native modal with one
MapLibre instance. The test-only probe observes camera pitch, bearing, fit, pan
and zoom without replacing the map or editor. See `manifest.json` for source/base commits and tested actions.

The fixtures use no credentials, live addresses, or production data. The
authenticated Hiring route, actual iOS Safari, and external basemap availability
were not tested.

## Replay on Linux

From the repository root, after installing its locked dependencies:

```sh
e=docs/design/hero-board/evidence/fullscreen-turf-editor
lab=$(mktemp -d)
mkdir -p src/app/zz-preview/turf-editor
cp "$e/fixture.tsx.txt" src/app/zz-preview/turf-editor/page.tsx
cp "$e/probe.tsx.txt" src/app/zz-preview/turf-editor/Probe.tsx
cp "$e/browser.cjs.txt" "$lab/browser.cjs"
npm install --cache "$lab/npm-cache" --prefix "$lab" --no-audit --no-fund playwright-core@1.65.2 @sparticuz/chromium@158.0.1
npm run dev -- --webpack --hostname 127.0.0.1 --port 3126 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
until curl -fsS http://127.0.0.1:3126/zz-preview/turf-editor -o /dev/null; do sleep 1; done
node "$lab/browser.cjs" "$lab/captures"
```

Keep the browser and fixture server in the same local execution environment.
Remove the temporary ignored fixture route after use.
