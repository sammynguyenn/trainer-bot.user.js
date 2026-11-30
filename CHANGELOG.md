# Changelog

All notable changes are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versioning: [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-11-30

First public release. Educational publication; no rights claimed over the game.

### Added

- `DISCLAIMER.md` with educational-purpose, no-ownership and license-scope clauses.
- Single `VERSION` constant driving header, HUD title, probe field and logs.
- Full metadata: `@license`, `@copyright`, `@homepageURL`, `@supportURL`, `@updateURL`, `@downloadURL`.
- `probe.updatedAt`, `probe.license`, `probe.diag().uptimeMs`, `probe.diag().hud.refreshing`.
- `selfTest()` entries for HUD connection and probe version.
- Timed HUD notice channel (`hud.notice`, 8 s TTL) for button feedback.
- `docs/` set: install, configuration, API, architecture, troubleshooting, releasing.
- Community files: contributing guide, code of conduct, security policy, issue and PR templates.
- ESLint flat config plus a lint workflow.

### Changed

- Renamed project from COCAINE BY @SAMMY to **Trainer Bot**; author, URLs and owner moved to
  `sammynguyenn` / `sammy-dev`.
- Renamed `cocaine.user.js` to `trainer-bot.user.js`; HUD tab `◀ P0` to `◀ TB`.
- Renamed probe global to `window.__trainerBot`; `window.__kuroProbe` kept as an alias.
- Renamed storage key to `trainerBotCfg`; `kuroBotCfg` is migrated once, then ignored.
- Renamed the channel marker to `__trainerHooked`.
- Mob HP resolution extracted into `readMobHealth()`; ratio clamping centralised in `clamp01()`.
- Key release now uses the scan code and key spec captured at press time.
- `applyTimers()` stops the teleport runner and sets `AutoTP off` when the feature is disabled.
- `setAutoTp()` always clears the target so Auto Attack stops chasing a dead lock.
- `resetCounters()` clears every status message, the command strategy and any live notice.
- `rebuild()` invalidates the cached mana label and clears the notice.
- `markDirty()` rebuilds the HUD when the panel is missing or detached.
- WebSocket fallback logs once on installation.
- `reinject()` re-applies timers after re-hooking.
- `humanHold()` guards against non-positive intervals.
- In-file changelog removed in favour of this file.

### Fixed

- Test Command Path output was overwritten by the 400 ms repaint before it could be read.
- `lastFaceDir` survived a target reset, skipping the first facing tap on the next target.
- `autoMana` kept a stale MP percentage when the stat was unreadable.
- Version strings disagreed across metadata, HUD and probe.

## [0.9.6] and earlier

Retained from the pre-release line (then named COCAINE BY @SAMMY):

- 0.9.6 — HUD repaints on focus after a dirty hidden state.
- 0.9.5 — runner phase no longer resets on every timer pass; `paused:` no longer overwritten; HUD
  build latched; buff containers reused; refresh paused while hidden; `*.playkuro.com` match added.
- 0.9.4 — `diag()` `root` ReferenceError; destroyed HUD rebuilt; per-feature isolation; object
  `byOid` support; throw-safe `diag()`; `selfTest()` added.
- 0.9.3 — top-frame-only HUD; relaxed second locator pass; `lastPressTime` advances only on success;
  `reinject()` re-hooks.
