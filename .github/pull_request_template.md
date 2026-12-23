## What and why

<!-- What does this change, and what problem does it solve? Link any related issue. -->

## Checklist

- [ ] `npm run typecheck`, `npm test`, `npm run build` and `npm run smoke` pass locally
- [ ] Tests added or updated for changed logic (add/extend the relevant suite under `tests/` — roles, maps/mapsNav, nav, crowd, projects, youtube, ambientAudio, agentSounds, harness, httpGuard, adaptersCache, launch, cliArgs)
- [ ] Docs updated where behavior changed (`README.md`, `CONTRIBUTING.md`, the relevant `docs/*.md`)
- [ ] Read-only invariant respected — nothing writes to OpenCode, Claude Code or Codex
- [ ] No new external requests from the browser beyond the documented opt-in Garden radio exceptions (YouTube IFrame API + oEmbed after play; provider embeds/direct audio after **Load**) — nothing loads before a user gesture
- [ ] New third-party fonts, icons, assets or dependencies are credited in `THIRD_PARTY_NOTICES.md`

## Screenshots

<!-- For UI or visual changes: before/after at desktop width and phone width. Delete this section if not applicable. -->

## Notes for reviewers

<!-- Optional: trade-offs, follow-ups, anything you couldn't verify. -->
