<p align="center"><img src=".github/brand/banner.png" alt="Daybreak: a calm study planner that turns deadlines into one next step" width="100%"></p>

# Daybreak Study Planner

[Open the live Planner](https://daybreak-study-planner.vercel.app/planner) · [Study Support](https://daybreak-study-planner.vercel.app/) · [Download the launcher](https://github.com/Poohkao2026-beep/Daybreak-study-planner/releases/tag/preview-0.2.0-1)

Daybreak helps students decide what to study next, protect time for focused work, and see how much room is left before a deadline. The English and Thai web preview is available now. The official web launch is targeted for **March 2027**.

Read the [current features, access requirements, technical stack and monthly roadmap](packages/planner-launcher/README.md).

## What this repository holds

This public repository does not contain the source of the hosted preview. Running it locally starts the earlier Foundation edition, not the planner at the link above.

| | In this repository | Where |
| --- | --- | --- |
| Launcher | Yes. A small command-line tool that opens the hosted planner. It has no runtime dependencies. | [`packages/planner-launcher`](packages/planner-launcher/README.md) and [Releases](https://github.com/Poohkao2026-beep/Daybreak-study-planner/releases) |
| Foundation edition (v0.1.0) | Yes. The first local-first planner, built with plain JavaScript and IndexedDB, with an optional consent-gated Study Support chat and its tests. | Root of this repository; see the [Foundation guide](FOUNDATION.md) |
| Hosted preview (2027 edition) | No. Its source, including account sync, the Gemini-backed Study Support and the billing service, is kept in a private repository. | Use it at the links above |

Issues about the hosted preview are still welcome here, using the bug template.
