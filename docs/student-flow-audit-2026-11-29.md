# Daybreak Foundation student-flow audit — November 29, 2026

## Result and deployment boundary

The selected checkout is the public `Poohkao2026-beep/Daybreak-study-planner` Foundation edition, based on `f9a5989`. Its existing local Playwright setup was uncommitted when the task began; the changes retain that setup and strengthen coverage without removing or relaxing the supplied assertions.

**Final local result:** 64 Playwright tests pass, zero fail, two intentional skips. The skipped cases are the mobile-only touch audit on tablet and desktop. All 13 API tests, TypeScript checks, and production builds pass. The dependency-free browser suite passes all 16 cases in each viewport within Playwright.

**Production: not redeployed by this audit.** The named production domain serves a separately maintained app with sign-in, English/Thai and Firestore synchronization. This Foundation checkout does not contain those implementations. Replacing the live product with it would remove those features. A repository-choice question was sent before editing; production remains unchanged pending that answer. The release must either port the applicable work into the current product, explicitly replace it with Foundation, or deploy Foundation as a separate preview. No secrets, accounts, data, production configuration or production access policies were changed.

## Root causes and fixes

1. **Semantic accessibility:** replace the generic quick-add token container with a named `ul` and `li` children. Subject rows also use `ul`/`li`; other named generic containers use appropriate groups, and the countdown has a timer role. Explicit field IDs/labels make sound and other controls reliably discoverable. A newly tested populated row exposed a label-in-name mismatch: the circular completion button now uses a decorative check indicator while retaining its task-specific accessible name and pressed state.
2. **Touch targets:** support-page brand, Open planner and return links have at least 44px hit areas. The native consent checkbox is 44px. Planner mobile form/buttons use at least 48px where applicable; controls wrap instead of creating horizontal overflow.
3. **Course deletion:** the subject was removed, but a closed confirmation dialog retained the course name. Dialog settlement now clears stale content and removes cancellation listeners. Deletion and move-before-delete publish their visible state only after IndexedDB commits. Ordinary edits keep the original optimistic update/rollback behavior, verified by the existing storage suite. Tests check the deleted name in the DOM, IndexedDB and after reload.
4. **Empty titles:** a queued 50ms quick-add preview could clear the submitted validation error. Submission cancels that preview before validation; errors stay announced in `role=status`, with `aria-invalid` and an error description, until further input resolves them. Frozen-clock regression checks cover both empty and whitespace-only submissions.
5. **Timer:** the original five-second failure was a locator disappearing when its accessible name changed from “minutes remaining” to “minutes … seconds remaining.” The accessible name stays consistent while reporting seconds. Remaining time continues to derive from saved timestamps, not a decrementing interval. UI hydration uses revision guards, visibility restoration catches up with saved elapsed time, and completion is guarded against overlapping ticks. Tests cover 00:55/00:50, pause, resume, cancel, completion, navigation, paused reload, another tab and a single completed session.
6. **Audio/import follow-ups:** sound controls stay expanded after settings-driven renders. Real Web Audio contexts resume only on the Play gesture, all three generated sound modes play/stop, and leaving Focus stops playback. Export finishes its storage-driven render before starting the download, preventing a following file-selection event from being lost during replacement of the input. Valid backup round trips preserve Unicode notes; invalid JSON leaves the data intact.

## Mobile experience

Today leads with one recommended task and one primary Start focus action. Quick capture follows the recommendation; secondary actions and all routes remain available. Empty planners can begin with one task without first creating a subject. Focus puts timer controls before optional, collapsible audio settings. The redundant mobile header capture shortcut is omitted while the inline form and task controls remain accessible.

`100dvh`, safe-area padding, scroll clearance, wrapping controls and readable input sizes preserve access around the bottom navigation and sheets. The larger-text test found a root-relative minimum page width that grew at 200% text size; it is removed rather than concealing overflow. The 375/390/430px recommendation checks prove the start action fits above the dock. Enlarged-text navigation/reflow checks pass at all three project sizes. These are Chromium viewport/touch simulations, not certification on physical iOS/Android devices.

## Verification commands and run history

Runtime: Node 26.13.1, npm 12.2.3. Fresh installs use the existing lockfile. The Playwright server builds production source, disables AI, uses port 4173, refuses server reuse, retains traces on failure and tests isolated synthetic browser storage. The noise gate rejects page errors, console errors, HTTP failures and unexpected failed requests (normal navigation aborts are excluded).

| Command / stage | Result |
| --- | --- |
| `npx playwright test` — original baseline | 27 pass, 10 fail, 2 intentional skips; 34.9s |
| `npx playwright test` — five original failure categories fixed | 37 pass, 0 fail, 2 skips; 22.3s |
| `npx playwright test` — first expanded coverage | 48 pass, 7 fail, 2 skips; exposed sound-label/control, export/import and optimistic-store-contract issues |
| `npx playwright test --grep 'audio|backup round|browser domain'` | 6 pass, 3 fail; isolated the existing optimistic-state contract, subsequently preserved |
| `npx playwright test` — recovery/storage coverage corrected | 55 pass, 0 fail, 2 skips; 22.7s |
| `npm ci` | Pass; fsevents install script blocked by local npm policy, no impact on the tested web build |
| `npm run build` | Pass in standalone checks and repeated Playwright production builds; final code built successfully |
| `npm run typecheck` | Pass, including final expanded E2E tests |
| `npm run test:api` | 13 pass, 0 fail; repeated after implementation |
| `npx playwright test` — dark/200% text coverage | 56 pass, 2 fail, 2 skips; exposed mobile navigation interception and tablet overflow |
| `npx playwright test --grep 'larger text|one recommended'` | 6 pass, 0 fail after reflow fixes |
| `npm ci && npm run build && npm run typecheck && npm run test:api && npx playwright test` | Clean-install pipeline passes; 58 E2E pass, 0 fail, 2 skips before final lifecycle additions |
| `npx playwright test` — populated task/course lifecycle coverage | 61 pass, 3 fail, 2 skips; exposed task completion label mismatch |
| `npm run typecheck && npm run test:api && npx playwright test` — final | **64 E2E pass, 0 fail, 2 skips; 35.1s**. Typecheck and all 13 API tests pass. |
| Browser domain/storage runner, through E2E | 16 cases pass on mobile, tablet and desktop; temporary database removed after each run |
| Axe WCAG 2 A/AA and 2.1 A/AA | Zero violations in tested views, course dialog and populated task rows |
| CLS, overflow, touch, focus trap/restore, 200% text and dark appearance | Pass in the assertions covered by the suite |
| `git diff --check` | Pass |
| `npm audit --json` | One moderate dependency alert remains; see below |

CI now installs Chromium, typechecks the suite and runs the same E2E command after the existing API/build gates. The suite exercises routes, course CRUD and archive/restore, quick-add tokens/validation, task notes and Unicode, pin/completion/filtering/Undo/Recently deleted, linked-course deletion, recommendation-to-focus, timer lifecycle, audio gestures, backup/import, keyboard focus, accessibility and local storage/domain behavior.

**Not verified:** physical devices, screen readers, Firefox/WebKit, live AI providers, the separate hosted Firebase/Firestore/auth/billing features, production rollback or a production release of these changes. The current checkout has no Firestore client or sync layer to exercise. No passing local test is represented as proof of those absent features.

## Changed files

| File | Purpose |
| --- | --- |
| `.github/workflows/ci.yml` | Run browser typechecks, install Chromium and execute E2E coverage. |
| `.gitignore` | Preserve existing test artifact exclusions; ignore TypeScript incremental cache. |
| `FOUNDATION.md` | Document repeatable verification and edition boundaries. |
| `app/globals.css` | Enlarge support links/consent target; responsive header and dynamic viewport. |
| `next.config.mjs` | Resolve build tracing to this checkout with a Node-compatible URL helper. |
| `package.json` | Retain supplied E2E/typecheck scripts and testing development dependencies. |
| `package-lock.json` | Retain the supplied reproducible testing dependency lock. |
| `public/planner/index.html` | Enable safe-area-aware viewport layout. |
| `public/planner/js/app.js` | Validation race, semantic groups/lists/timer, dialog cleanup, durable deletions, timer UI lifecycle, one-step Today layout, collapsible persistent audio controls, stable backup export. |
| `public/planner/js/components/dom.js` | Associate field controls with explicit IDs/labels. |
| `public/planner/js/components/quick-add.js` | Put interactive token chips in list items. |
| `public/planner/js/components/task-row.js` | Accessible circular completion indicator without mismatched visible text. |
| `public/planner/js/store.js` | Optional durable-only publication for destructive changes; retain optimistic defaults/rollback. |
| `public/planner/styles.css` | Semantic list reset, mobile action hierarchy, 44/48px controls, safe-area/dynamic viewport, larger-text reflow. |
| `e2e/daybreak.spec.ts` | Preserve original assertions, verify deletion in IndexedDB and after reload, and extend feature/noise/visual coverage. |
| `next-env.d.ts` | Include the supplied Next-generated type references. |
| `playwright.config.ts` | Keep supplied viewport projects; disable AI/server reuse and retain failure traces. |
| `tsconfig.json` | Include supplied browser-test and generated route types. |
| `docs/student-flow-audit-2026-11-29.md` | This report: scope, evidence, limitations and release boundary. |

## Dependency alert assessment (read-only)

`next` is a direct production dependency, resolved to **15.5.28** from the npm registry. The selected checkout has a modified package manifest/lock relative to base `f9a5989`; those testing setup changes predate this audit. The three source records are [GHSA-7qx7-33qx-rqx2](https://github.com/advisories/GHSA-7qx7-33qx-rqx2), [GHSA-f3mh-rxg3-f5g2](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2) and [GHSA-pc58-hwjq-p385](https://github.com/advisories/GHSA-pc58-hwjq-p385). GitHub lists **15.5.29** as a patched 15.x version. A direct compatible patch update plus lock refresh is the proposed follow-up; no dependency upgrade, dismissal, exploit validation or claim of application-specific exploitability was made in this UI/test task. The alert remains open and these local changes do not fix a deployed dependency.

Evidence digests (SHA-256):

- `package.json`: `fe9769290f7ff430143629c2f947ab93a8a217783bdb4b03b6fbf8f6dc4954ab`
- `package-lock.json`: `fbf84275e41557b8a31dd95789fabee248c3815344ff6e1faf2f8a69c0fedd05`

## Modern Web Guidance

I used `modern-web-guidance` from the installed agent skills, with search version `2026_11_16-268fb9ea`.

- **`accessibility`**: I used semantic lists and valid named roles, explicit labels, and a decorative completion mark to preserve usable accessible names. The guide says “Don't put `aria-label`/`aria-labelledby` on elements that shouldn't be named.”
- **`forms`**: I cancel stale preview work before submit validation and connect the error to the input, so mobile feedback is stable and announced. The guide says “clear errors on `input` once resolved.”
- **`form-factor-adaptation`**: I kept targets large, added safe-area/scroll clearance and fixed the actual wider elements at 200% text size. The guide says “DO NOT set `overflow-x: hidden` or `clip` on `html` or `body`.”
- **`js`**: I clear closed confirmation content with the platform DOM API and keep the self-contained dialog promise. The guide says “DO keep standard `new Promise((resolve, reject) => { ... })` when the asynchronous operation is self-contained inside the executor callback.”

I also inspected the elapsed-event guide. Its calendar/time-zone Temporal workflow does not apply to the existing fixed-duration countdown's persisted millisecond timestamps, so no calendar library/polyfill was introduced.
