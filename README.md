# trainer-bot.user.js
Educational userscript: HUD + auto-TP, mob vac, auto-attack and auto-buff for play.playkuro.com. Single file, no build step.
# Trainer Bot

![version](https://img.shields.io/badge/version-1.0.0-brightgreen)
![license](https://img.shields.io/badge/license-MIT-blue)
![purpose](https://img.shields.io/badge/purpose-educational-informational)
![platform](https://img.shields.io/badge/platform-Tampermonkey%20%7C%20Violentmonkey-orange)
![status](https://img.shields.io/badge/status-maintained-success)

A single-file, dependency-free browser userscript that adds a control HUD and a set of client-side
automations to **play.playkuro.com**. Written to be read, audited and tuned rather than trusted as a
black box.

> **Educational project. For learning purposes only.**
> Not affiliated with, endorsed by or supported by PlayKuro. The author claims **no rights over and no
> ownership of** the game, its client, its assets or its trademarks — only over the script source.
> See [`DISCLAIMER.md`](DISCLAIMER.md).

---

## Contents

- [Legal and ownership](#legal-and-ownership)
- [What it does](#what-it-does)
- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [HUD reference](#hud-reference)
- [Configuration](#configuration)
- [Console API](#console-api)
- [How it works](#how-it-works)
- [Compatibility](#compatibility)
- [Troubleshooting](#troubleshooting)
- [Upgrading from COCAINE BY @SAMMY](#upgrading-from-cocaine-by-sammy)
- [Project layout](#project-layout)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

---

## Legal and ownership

| Item | Rights |
|---|---|
| Script source in this repo | MIT © sammy-dev |
| PlayKuro, its client, art, sound, maps, IDs, trademarks | Their respective owners |
| `KURO BROWSER UNLOCK` | Its own authors; only read, never bundled |
| Item IDs, opcodes, scan codes, selectors | Observed runtime facts, no claim made |

Nothing is redistributed from the game. There is no official affiliation. The MIT license covers this
code and grants nothing over the game. Full text: [`DISCLAIMER.md`](DISCLAIMER.md).

## What it does

The script attaches to the game's own networking and movement layer from inside the page. It does not
click screen coordinates and it does not use image recognition, so it survives resolution changes, UI
themes and camera zoom.

It provides five independent automations plus two packet-level utilities, all switchable at runtime
from an on-page HUD or from the console:

| Automation | Purpose |
|---|---|
| **Auto TP** | Locks the lowest-HP live mob, teleports onto its hitbox and keeps the lock until it dies |
| **Mob Vac** | Pulls every live mob's client-side coordinates onto the player so they are all in range |
| **Auto Attack** | Presses the attack key only while the lock is alive and inside attack range |
| **Auto Mana** | Drinks when MP falls under a configurable percentage |
| **Auto Channel** | Switches channel when the player is stuck or has fallen out of the map |
| **Damage Multiplier** | Rewrites the outgoing attack packet's damage fields before the send call |
| **God Mode** | Suppresses incoming damage packets and keeps HP topped up locally |

Everything is resettable, everything is inspectable, and every automation runs standalone.

## Features

- **Persistent target lock.** Survives map noise, respawns and re-sorting; released only on death, map
  change, or 20 s of unreachability.
- **Lowest-HP targeting.** Ranked by HP ratio, then absolute HP, then recency, then distance.
- **Cluster awareness.** Dense clusters get a shorter teleport delay and a `LOCK+PRIO` tag.
- **Humanised timing.** Gaussian jitter, occasional long and short frames, a 90 s drift curve, and a
  3 % frame-skip chance.
- **Opcode-aware packet dedupe.** The same packet object seen twice within 4 ms is processed once.
- **Hook watchdog.** Hooks re-verified every 2 s and reinstalled if overwritten, with a
  `WebSocket.prototype.send` fallback.
- **Navigation-proof chat submit.** Seven fallback strategies, including a React-safe DOM path that
  blocks form navigation.
- **Zero allocation hot paths.** Node pool reuse, scratch arrays, DOM writes only on text change.
- **Timed HUD notices.** Button results stay readable for 8 s instead of one frame.
- **Top-frame only HUD.** Renders once in the top document; frame hooks stay active.
- **Hard-clamped configuration.** A bad paste cannot wedge the loop.

## Install

1. Install a userscript manager:
   - [Tampermonkey](https://www.tampermonkey.net/)
   - [Violentmonkey](https://violentmonkey.github.io/)
2. Open the raw script and accept the install prompt:

   ```
   https://raw.githubusercontent.com/sammynguyenn/trainer-bot/main/trainer-bot.user.js
   ```

3. Open `https://play.playkuro.com/`, log in and enter the world.
4. The `◀ TB` tab appears top-left. Click it to open the HUD.
5. Press **Start All** while standing in the map you want to farm.

Manual install works too: create a new userscript in your manager and paste the file.

Details: [`docs/INSTALL.md`](docs/INSTALL.md).

## Quick start

| Step | Action |
|---|---|
| 1 | Stand in the map, in range of the mobs |
| 2 | Open the HUD with `◀ TB` (or `Ctrl+Shift+U`) |
| 3 | Set **Attack scan** to your attack skill's scan code |
| 4 | Set **Mana scan** to your potion's scan code |
| 5 | Press **Start All** |
| 6 | Press **Pause All** to stop |

Defaults assume a melee build on `0x1d` (Ctrl) with a potion on `0x10` (Q). If nothing happens, the scan
codes are wrong for your build — see [Troubleshooting](#troubleshooting).

## HUD reference

```
◀ TB                 ← collapse / restore
TRAINER BOT v1.0.0   ← version, − minimise
```

| Control | Effect |
|---|---|
| **Auto Buff** | Casts the buff suite on map change and cooldown, then pins durations locally |
| **Cast Buff Suite Now** | Fires one buff batch immediately |
| **Test Command Path** | Runs every command strategy and reports results in the notice line |
| **Start All / Pause All** | Toggles every automation at once |
| **Switch Channel Now** | Forces one channel hop, bypassing the stuck detector |
| **Auto TP** | Master switch for the targeting loop |
| **Fast Sweep** | Uses the configured interval instead of the relaxed one |
| **Human jitter** | Enables Gaussian timing, drift and frame skips |
| **Mob Vac** | Pulls mobs onto the player |
| **Auto Attack** | Attacks the lock when in range |
| **Auto Mana** | Drinks under the MP threshold |
| **Auto Ch Switch** | Hops channel on stuck / off-map |
| **Damage Multiplier ON** | Enables packet rewriting |
| **God Mode (HP)** | Enables damage suppression and local healing |
| **Reset Counters / Reset Config** | Zero the statistics / restore factory defaults |

`Ctrl+Shift+U` toggles the panel. The HUD stops repainting while hidden and repaints once on focus.

## Configuration

Settings persist in `localStorage` under `trainerBotCfg` and are validated against hard bounds on every
load, so a corrupted entry falls back to the default.

Full table: [`docs/CONFIGURATION.md`](docs/CONFIGURATION.md).

| Key | Default | Range | Meaning |
|---|---|---|---|
| `attackScan` | `0x1d` | `1–0xffff` | Attack key scan code |
| `manaScan` | `0x10` | `1–0xffff` | Potion key scan code |
| `manaThresholdPct` | `0.10` | `0.01–0.99` | MP ratio that triggers a drink |
| `attackEveryMs` | `110` | `15–5000` | Minimum attack cadence |
| `tpMinMs` | `70` | `15–5000` | Minimum teleport cadence |
| `tickMs` | `25` | `15–2000` | Sweep interval |
| `priorityClusterMin` | `10` | `2–200` | Cluster size that counts as priority |
| `jitterPct` | `0.08` | `0–0.40` | Gaussian timing spread |
| `stopHpPct` | `0.35` | `0.01–0.95` | HP ratio that pauses the automations |
| `dmgMul` | `1` | `0.1–10000` | Damage packet multiplier |

## Console API

`window.__trainerBot` is non-enumerable. `window.__kuroProbe` remains as an alias.

```js
__trainerBot.diag()            // version, hooks, timers, target, HUD state
__trainerBot.selfTest()        // boolean capability matrix
__trainerBot.reinject()        // rebuild the HUD and re-hook the channel
__trainerBot.bot.start()       // enable every automation
__trainerBot.bot.stop('idle')  // pause everything with a reason tag
__trainerBot.cmd.dispatch('!buff 2311003 30')
__trainerBot.dmg.setMultiplier(50)
__trainerBot.dmg.setDryRun(true)   // locate damage blocks without writing
__trainerBot.god.setEnabled(true)
__trainerBot.hud.toggleHudVisibility()
```

Full reference: [`docs/API.md`](docs/API.md).

## How it works

1. **Hook.** The game calls `channelHooks` on every channel it creates. The script defines that
   property on `Object.prototype` as a hidden accessor, so an existing array and a fresh one both get
   the hook prepended. Send methods are wrapped with `name`, `length` and `toString` spoofed.
2. **Inspect.** Each outgoing packet's opcode is resolved from known header offsets. Attack opcodes
   feed the damage rewriter; suppression opcodes are dropped when God Mode is on.
3. **Scan.** Each sweep walks `mobs.byOid`, filters dead entries and ranks survivors into a reusable
   pool by HP ratio, HP, recency and distance.
4. **Teleport.** The chosen hitbox centre is clamped to its foothold and to the map bounds, written
   through `vc.setActive(x, y, foothold)` and committed with `flushMovement()`.
5. **Attack.** Fires only when the lock is alive and inside `rangeX/rangeY × 1.6`, preferring
   `skills.keyDown` and falling back to synthetic `KeyboardEvent`s.

Details and the module map: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Compatibility

| Environment | Status |
|---|---|
| Chrome / Edge + Tampermonkey | Supported |
| Firefox + Tampermonkey / Violentmonkey | Supported |
| Safari + Tampermonkey | Supported, untested |
| KURO BROWSER UNLOCK | Coexists; state shown in the HUD |
| Mobile browsers | Unsupported (no userscript manager) |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Nothing happens after Start All | Wrong scan codes | Set both scan fields to your real bindings |
| `AutoAttack: skills unavailable` | No skill API and no mapped key | Pick a mapped scan code |
| `TP: map clear` forever | No live mobs in `mobs.byOid` | Change map |
| Buffs never fire | No command strategy answered | Run **Test Command Path** |
| HUD missing | Running inside an iframe | Open the game in the top-level tab |
| HUD vanished after an update | DOM was replaced | `__trainerBot.reinject()` or reload |

More: [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md).

## Upgrading from COCAINE BY @SAMMY

The rename is backwards compatible:

- `window.__kuroProbe` still exists and points at the same object as `window.__trainerBot`.
- A config stored under `kuroBotCfg` is copied to `trainerBotCfg` once on first run, then used.
- The `◀ P0` tab is now `◀ TB`, and the panel title reads `TRAINER BOT`.

To start clean instead of migrating, press **Reset Config** or delete both keys:

```js
localStorage.removeItem('trainerBotCfg');
localStorage.removeItem('kuroBotCfg');
```

## Project layout

```
trainer-bot.user.js          the userscript (single file, no build step)
DISCLAIMER.md                educational purpose, no ownership, license scope
docs/                        install, config, API, architecture, troubleshooting, releasing
.github/                     issue templates, PR template, CI, CODEOWNERS
CHANGELOG.md                 Keep a Changelog format
CONTRIBUTING.md              workflow, commit style, review expectations
CODE_OF_CONDUCT.md           Contributor Covenant 2.1
SECURITY.md                  disclosure policy
LICENSE                      MIT (script source only)
```

## Development

No bundler, no build step — the shipped file is the source file.

```bash
npm install     # dev-only: eslint + globals
npm run lint
npm run lint:fix
```

CI runs `npm run lint` on every push and pull request. Syntax is ES2020+, the file must stay
dependency-free, and every new numeric setting needs `NUMERIC_BOUNDS` **and**
`docs/CONFIGURATION.md`.

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md). Conventional Commits, one topic per pull request, no
minified or bundled output, no network calls.

## License

[MIT](LICENSE) © sammy-dev — **script source only**. No rights are claimed over the game; see
[`DISCLAIMER.md`](DISCLAIMER.md).
