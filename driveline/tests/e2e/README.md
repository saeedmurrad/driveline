# DriveLine test cases (Playwright Test)

Automated versions of the cases in the "DriveLine website test cases" sheet
(<https://claude.ai/artifact/PQ8ySdDacFEKHvcgSefnNU>). This is a pilot: 10 of the 144 cases.

## Running

```bash
npx playwright test                               # look-only cases against the live site
DL_TARGET=local npx playwright test               # cases that send forms: local build + emulators
npx playwright test --grep @CAR-06                # one case
npx playwright test --project chrome-desktop      # one browser
DL_VIDEO=failures npx playwright test             # keep video and trace for failed tests only
DL_TARGET=local DL_ALL=1 npx playwright test --grep @CAR-07   # look-only case on a local build (check a fix before it goes live)
```

A local run needs the site served (`node scripts/serve-dist.mjs`, port 4310; `DIST=<folder> PORT=<port>` serve another
build, with `BASE_URL=http://127.0.0.1:<port>` for the tests) and the emulators:

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21 PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH"
firebase emulators:start --only auth,firestore --project driveline-car-sales
```

Claude screenshot checks and the Stagehand test need a key in `.env.test.local` (git-ignored):

```
ANTHROPIC_API_KEY=<your key>
DL_AI_MODEL=claude-opus-5-5        # optional: claude-sonnet-5-5 or claude-haiku-5-5 cost less
```

Without the key those checks are recorded as "skipped – no key" and everything else runs.

## What each run records

Everything goes to `tmp/e2e-evidence/<run>-<target>/` (git-ignored):

| File | What it is |
|---|---|
| `summary.md` | One line per case and browser: result, time, Claude checks and cost |
| `cases/<ID>/record.md` | The sheet's steps and expected result, how the test was made, every step and check per browser, Claude's verdicts with reasons, links to the files |
| `cases/<ID>/<browser>/` | `video.webm`, `trace.zip` (open with `npx playwright show-trace …`), screenshots, the screenshots sent to Claude |
| `report/index.html` | Playwright's HTML report (`npx playwright show-report <folder>/report`) |
| `results.json`, `sheet-update.json` | Raw results, and Status / Actual result / Date per case for the sheet |

## Rules built in

- **Nothing is stored on the live site.** On live, requests that would save an enquiry, a visit count or an
  alert sign-up are blocked and listed in the evidence (`fixtures.ts`). Tests tagged `@writes` refuse to run
  anywhere but a local build with the emulators, and on a local run every request to the real Firebase
  project or the live worker is blocked and fails the test, so a test enquiry can never reach live data.
- **Two test streams at most** (`workers: 2`), Chrome and WebKit, desktop and phone sizes.
- **Tags** come from the sheet: case ID, priority, where to run, devices (`cases.ts`).
- **Generated tests need review.** These specs were written by Claude Code from the sheet; `GENERATED.reviewedBy`
  in `cases.ts` stays empty until a person has reviewed them, and every record says so.

## Files

- `cases.ts` – the sheet rows the tests came from, and their tags
- `fixtures.ts` – live-site guard, console log, `site.go()`, the `ai()` screenshot check
- `ai-check.ts` – the Claude API call (fixed answer shape: pass / fail / unsure, reason, what it saw)
- `stagehand.ts` – runs Stagehand on a Playwright page so video and trace still record
- `evidence-reporter.ts` – writes the records above
- `cases/<ID>.spec.ts` – one file per case
