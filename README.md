# Fresh Pack

**Open today's pack of fresh GitHub repos. Collect the Legendary.**

[![CI](https://github.com/virk404/fresh-pack/actions/workflows/ci.yml/badge.svg)](https://github.com/virk404/fresh-pack/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-d7ff3f.svg)](LICENSE)

Fresh Pack turns GitHub's newest breakout projects into a daily pack of five collectible trading cards. Rip the foil, flip five cards one by one, keep the best pull in your binder, and come back tomorrow for five fresh repos.

No login. No backend. No tracking. No build step. It is a static site that lives on GitHub Pages and updates itself every day with a GitHub Action.

**Live demo → [virk404.github.io/fresh-pack](https://virk404.github.io/fresh-pack/)**

![Fresh Pack demo — tearing open a pack and flipping to the Legendary](docs/demo.gif)

## What you get

- **A new pack every day at 00:10 UTC** — five repos created in the last few days that are already gaining stars fast, graded Common → Rare → Epic → Legendary.
- **Always one Legendary** — the fastest repo in the pack is the chase card, and it is revealed last.
- **A real reveal** — tear animation, card-by-card flips, rarity glow, holo foil on Epic and Legendary pulls, confetti on the Legendary, and synthesized Web Audio sound effects with a mute toggle.
- **A binder** — every card you pull is saved in your browser with rarity filters, counts by rarity, streak, and duplicate badges (`×2`, `×3`, …).
- **One pack per day, per browser** — with a countdown to the next drop and a streak that ticks up for consecutive days.
- **Share my pull** — render a 1200×630 share card PNG locally on a `<canvas>` (or copy a one-line brag text). Nothing leaves your browser.

## Screenshots

| Sealed pack | Mid-flip |
| --- | --- |
| ![Sealed pack on the Today page](docs/screenshots/sealed-pack.png) | ![Opening overlay with a card mid-flip](docs/screenshots/opening-mid-flip.png) |

| Legendary reveal | Your pull |
| --- | --- |
| ![Legendary reveal with confetti](docs/screenshots/legendary-reveal.png) | ![Pull result with the best card and four other cards](docs/screenshots/pull-result.png) |

| Binder | Share card |
| --- | --- |
| ![Binder with rarity filters and collected cards](docs/screenshots/binder.png) | ![Generated 1200×630 share card](docs/screenshots/share-card.png) |

## How rarity works

Every repo in the pool gets a **star velocity**: stars per day since it was created, using a 6-hour age floor so a repo that is a few hours old cannot produce absurd numbers.

| Rarity | Rule | Look |
| --- | --- | --- |
| 👑 **Legendary** | The fastest repo in the pack — always the chase card, always revealed last | Gold, holo foil, confetti on reveal |
| 💎 **Epic** | ≥ 300 stars/day | Hot pink, holo foil |
| 🔷 **Rare** | ≥ 75 stars/day | Sky blue |
| ⚪ **Common** | Everything else in the pack | Sage steel |

The other four cards are picked from deeper in the leaderboard (ranks 4, 12, 28 and 55 of the eligible pool) so a pack is not just the top five repos of the day, then shown in ascending velocity order with the Legendary last. Owner diversity is enforced where the pool allows it.

## How the daily pack is generated

[`.github/workflows/daily-pack.yml`](.github/workflows/daily-pack.yml) runs at `00:10 UTC` every day (and on `workflow_dispatch`):

1. `scripts/generate-pack.mjs` searches the GitHub API for repos created in the last **72 hours** (`fork:false archived:false`, top 100 by stars), widening to 7 days if the pool cannot fill a pack.
2. Each repo passes quality gates: not a fork/archived/disabled, a real description (≥ 10 chars), at least 5 stars and 1 fork, a detectable open-source license, and a blocklist for junk/scam repos.
3. It computes star velocity, picks five repos, assigns rarities, and writes `data/pack.json` plus an archive copy at `data/packs/YYYY-MM-DD.json`.
4. The workflow runs the tests and checks, commits the new JSON, and deploys the site to GitHub Pages.

The generator is idempotent per UTC day: running it again on the same day is a no-op unless you pass `--force`.

A separate [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) deploys every push to `main` and runs the same tests. Both workflows share the `pages` concurrency group so deployments never race.

### If the daily run fails

The app falls back gracefully:

- If `data/pack.json` is not today's pack yet, it shows the latest available pack ("Latest pack") and keeps retrying at the 00:10 UTC boundary until the new one lands.
- If the live pack cannot be loaded at all, it loads the bundled `data/sample-pack.json` (`Sample pack` banner) so the site is never broken. Sample packs are stored separately and never block or count toward your streak.
- `?pack=sample` forces the sample pack; `?dev=1` adds a small dev bar with a reset button.

## Run it locally

Requires **Node.js 20+**. There are no dependencies to install.

```bash
npm start          # http://127.0.0.1:4173 — static server with no-store headers
npm test           # unit tests for rarity, velocity, selection and browser state
npm run check      # syntax checks + pack JSON invariants + missing asset check
```

Try the sample pack or the dev reset without touching your real streak:

- <http://127.0.0.1:4173/?pack=sample>
- <http://127.0.0.1:4173/?dev=1> (reset button, quick switch between live and sample)

Regenerate the packs yourself:

```bash
npm run pack            # today's live pack → data/pack.json + data/packs/<date>.json
npm run pack:sample     # rebuild data/sample-pack.json
npm run pack -- --dry-run   # print the pack without writing
npm run pack -- --force     # regenerate even if today's pack already exists
```

Environment variables: `GITHUB_TOKEN` (optional, raises API rate limits), `PACK_NOW` (ISO timestamp to pin "now"), `GITHUB_API_URL` (for tests/proxies). Unauthenticated runs make a single search request.

## Deploy your own copy

1. Create a public repo and push this project to `main`.
2. In **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
3. In **Settings → Actions → General → Workflow permissions**, allow **Read and write permissions** so the daily workflow can commit `data/`.
4. Update `SITE_URL` / `REPO_URL` in `src/format.js` and the `og:url` / `og:image` / canonical URLs in `index.html` to your own Pages URL.
5. Trigger **Actions → Daily pack → Run workflow** once to generate today's pack and deploy.

Everything is relative-path, so the site works from any `/<repo>/` Pages subpath.

## Project structure

```text
index.html                 single-page shell (Today + Binder, templates, icon sprite)
styles.css                 complete design system, no framework
src/
  app.js                   app controller: routing, opening overlay, binder, modals, countdown
  card.js                  trading-card renderer + 3D tilt/holo interaction
  share.js                 canvas share-card renderer, clipboard + download helpers
  rarity.js                pure star-velocity, selection and rarity rules
  state.js                 localStorage state: opened packs, collection, duplicates, streak
  format.js                dates, numbers, countdowns, share text
  audio.js                 Web Audio effects (tear / flip / chime / click)
  confetti.js              canvas confetti burst
  dom.js                   tiny DOM helper
scripts/
  generate-pack.mjs        GitHub search → quality gates → pack JSON
  language-colors.mjs      language → hex color table
  serve.mjs                zero-dependency local static server
  check.mjs                repo sanity checks used locally and in CI
tests/                     node:test unit tests
data/
  pack.json                today's pack (replaced daily by the Action)
  packs/YYYY-MM-DD.json    archive of past packs
  sample-pack.json         bundled fallback pack
assets/                    favicon, self-hosted fonts (OFL) + their license files, og-image.png
docs/                      demo GIF and screenshots used in this README
.github/workflows/         daily pack + Pages deploy + CI
```

## Design notes

- **Zero dependencies, zero build** on the client: vanilla ES modules, one stylesheet, self-hosted fonts (no CDN, no network calls except the two local JSON files and GitHub avatar images).
- **Mobile-first and keyboard accessible**: every reveal step has a focusable button, Space/Enter advances, Esc closes, overlays trap focus, and `prefers-reduced-motion` shortens animations and skips confetti.
- **Safe rendering**: all repo text is inserted with `textContent`, and card links/avatars are validated against `github.com` / `githubusercontent.com`.
- **Your data stays local**: collection, streak and mute preference live in `localStorage` under `freshpack.v1`.

## Credits

- Built by [@virk404](https://github.com/virk404). MIT licensed — see [LICENSE](LICENSE).
- Fonts: [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), [Instrument Serif](https://github.com/Instrument/instrument-serif) and [DM Mono](https://github.com/googlefonts/dm-mono), all under the SIL Open Font License (license files in `assets/fonts/`).
- Repo data and avatars come from the public GitHub API. Fresh Pack is not affiliated with GitHub.
