# AGENTS.md — Agent-Swarm City

## Owner
Ruben. Other agents treat this repo as read-only unless ElstonGunn says otherwise.

## What this game is
One real OpenStreetMap tile (Ybor City, Tampa) rendered as a self-contained 3D web scene, with a robot electric scooter riding a computed route; the OSM pipeline is file-per-owner and verified in Node before anything reaches the browser.
Live: https://happydestiny79.github.io/agent-swarm-city/ · Run: `npm ci && npm start` (builds and serves http://localhost:8080) · Test: `npm run verify` (28 checks; writes out/verify.json).
Deploy: push to `main` — `.github/workflows/pages.yml` runs verify and deploys `dist` to GitHub Pages; PRs run `.github/workflows/pr-checks.yml` (verify + shots + interaction smoke + tree QA gate).

## Visual bar
Painted, semi-realistic hero scenes and illustrated icons at Florida Trailblazers quality. The eleven art rules (art-craft-rules):
1. One moment carries the color; chrome stays quiet.
2. No purple-to-blue gradients, gradient text, glows, glossy orbs or emoji icons — except a same-family gradient on the single primary button and graded washes/glow on sky or landscape backdrops.
3. At most one tracked-capital eyebrow per screen, on a masthead or hero lockup only — never above a section heading or inside a card.
4. No invented metric, quote, logo or fake product shot; show the real plate or leave the slot empty.
5. One spacing scale and one type scale — same kind of thing, same size; type that does not shout.
6. Motion only on transform/opacity, one easing, and a reduced-motion path that actually silences animations.
7. The frame shows the real subject — not a blob, an empty box or a stock robot.
8. Name the look in concrete words; "clean, modern, premium" is not a direction.
9. Swap-the-name test: another game could not wear this frame. Plate art is exempt.
10. A second pair of eyes checks in a fresh pass, not the drawing thread.
11. The look has a floor as well as a ceiling: painted, semi-realistic hero scenes and illustrated icons at Florida Trailblazers quality — scenes, characters and icons only; food plates stay studio-photoreal by design.

## Quality gate
Tests and screenshots green before merge; one PR per step. Screenshots at phone (390×844) and desktop (1440×900), non-blank, taken after the game reports ready. Reduced-motion path must actually silence animation (not in the build yet). Works on phone: touch controls, pinch zoom, HUD help collapsed on narrow screens.

## Handoffs
Open a `grok-bot` issue for a review or question, `grok-bot-polish` for a visual polish run (create the label if missing). `STATUS.md` holds current state (live URL, playable, test results, known bugs, next step). Only Zimmy writes `daily/` and `project-status/projects.md`; each profile writes only its own `project-status/active/<project>.md`.

## Never
Push to another lane, spend money, add paid services, or enable the OpenWiki workflow. No pushes or merges to repos outside this lane.