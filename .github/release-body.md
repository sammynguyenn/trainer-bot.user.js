**v4.1.0 — the first properly-released build.** Versions 2 through 4 were internal iterations and never shipped; this is the first tag since 1.0.0.

> **If you installed 1.0.0, reinstall once.** Its `@updateURL` pointed at a repo path that doesn't exist, so auto-update never fired. One manual reinstall from the link below fixes it permanently.

### Fixed
- **God mode now switches off properly.** An explicit off was being re-armed by the config watcher within a second. There's a manual-off latch now, and the heal runner arms for infinite MP, no-breath and no-knockback independently of god mode.
- **Command routing no longer degrades after the first send.** The last-resort event strategy always reports success, so it kept latching itself as preferred and starved the real send paths.
- **Vital pinning** walks hosts for one that owns *both* current and max, instead of bailing on the first host with only a current value.
- **Lag hack** deep-copies attack payloads before queueing — recycled pooled buffers could corrupt a delayed send.
- **Mob vac** works with the vac off: pin, drag-all and ClickVAC force their own path.

### Improved
- Ground lookups memoised on a numeric column key; negative mob-store lookups cached; bucket nodes pooled.
- Detection surface: wrapper tag moved to a WeakSet, synthetic keys shadow `isTrusted`, UI host id randomised per load.
- HUD listeners guard against post-dispose re-entry; vision taint latch retries instead of latching off.

### Carried in from 1.0.0 and the unreleased 2–4 series
Forced wall column vac, authoritative god, connection keeper, chat filter, instant/meso drop, lag hack, pin tools, spawn control, ClickVAC, ad removal, full-map attack, no cooldown, NPC/quest automation, radar.

### Install
Requires Tampermonkey or Violentmonkey on desktop.

https://raw.githubusercontent.com/sammynguyenn/trainer-bot.user.js/main/trainer-bot.user.js

### Before you start
- Default scan codes target one melee build on `0x1d` / `0x10`. Yours will differ.
- God mode and the damage multiplier are the two a server-side reviewer could notice. Don't stack them on a main on day one.
- No account safety is guaranteed.

### Read more
[Changelog](https://github.com/sammynguyenn/trainer-bot.user.js/blob/main/CHANGELOG.md) · [Configuration](https://github.com/sammynguyenn/trainer-bot.user.js/blob/main/docs/CONFIGURATION.md) · [Troubleshooting](https://github.com/sammynguyenn/trainer-bot.user.js/blob/main/docs/TROUBLESHOOTING.md) · [Console API](https://github.com/sammynguyenn/trainer-bot.user.js/blob/main/docs/API.md)

### Educational use only
Not affiliated with, endorsed by or supported by PlayKuro. MIT covers the script source and nothing else. See [DISCLAIMER.md](https://github.com/sammynguyenn/trainer-bot.user.js/blob/main/DISCLAIMER.md).
