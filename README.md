# Daybreak Study Planner

[Open the live Planner](https://daybreak-study-planner.vercel.app/planner) · [Study Support](https://daybreak-study-planner.vercel.app/) · [Download the launcher](https://github.com/Poohkao2026-beep/Daybreak-study-planner/releases/tag/preview-0.2.0-1)

Daybreak helps students decide what to study next, protect time for focused work, and see how much room is left before a deadline. It works without an account: planning data stays in your browser, and AI help is optional and asks for consent first.

The English and Thai web preview is live now. The official web launch is targeted for **March 2027**.

## What is in this repository

This repository holds two things. Neither is the source of the hosted preview.

| | What it is | Where to read more |
|:--|:--|:--|
| **Foundation** | The earlier, fully open edition: a local-first planner in plain JavaScript and IndexedDB, plus a Next.js Study Support chat. `npm run dev` starts it. | [Foundation guide](FOUNDATION.md) |
| **Preview launcher** | A small dependency-free CLI that opens the hosted preview. | [Preview features, stack and roadmap](packages/planner-launcher/README.md) |

## The Foundation edition

- **Your data stays local.** Subjects, tasks, focus sessions and settings live in the browser's IndexedDB, with JSON backup and restore. A recovery screen saves unreadable old data instead of discarding it.
- **The AI never sees your planner.** Study Support only receives what you type after ticking the consent box. Without a configured provider it fails closed.
- **Fast capture.** Quick add understands `#Subject`, `today`, `tomorrow` or a weekday, `30m`/`1h`/`1h30m`, and `!high`/`!low`.
- **Tested like a product.** 85 Playwright end-to-end tests run against a production build on mobile, tablet and desktop viewports, alongside API, validation and dictation unit tests, on every pull request and every push to `main`.

```sh
npm install
npm run dev        # http://localhost:3000 and /planner/
```

Requires Node.js 20.9 or newer. The [Foundation guide](FOUNDATION.md) covers AI provider setup, deployment and the full test commands.
