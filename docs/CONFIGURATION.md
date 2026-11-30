# Configuration

Stored in `localStorage` under `trainerBotCfg`. Every value is clamped on write and on load, so
out-of-range or malformed entries fall back to the default instead of wedging the loop.

A value stored under the legacy key `kuroBotCfg` is copied over once on first run and then ignored.

## Automation switches

| Key | Default | Meaning |
|---|---|---|
| `autoTp` | `false` | Master targeting loop |
| `mobVac` | `false` | Pull mobs onto the player |
| `autoAttack` | `false` | Attack the lock when in range |
| `autoMana` | `false` | Drink under the MP threshold |
| `autoBuff` | `false` | Cast and pin the buff suite |
| `autoChannelSwitch` | `true` | Hop channel on stuck / off-map |
| `godMode` | `false` | Suppress damage and heal locally |
| `dmgEnabled` | `false` | Rewrite outgoing damage |

## Timing

| Key | Default | Range | Meaning |
|---|---|---|---|
| `tickMs` | `25` | `15–2000` | Sweep interval |
| `tpMinMs` | `70` | `15–5000` | Minimum teleport cadence |
| `attackEveryMs` | `110` | `15–5000` | Minimum attack cadence |
| `attackHoldMs` | `40` | `1–1000` | Attack key hold |
| `manaEveryMs` | `220` | `20–5000` | Minimum drink cadence |
| `manaHoldMs` | `45` | `1–1000` | Potion key hold |
| `turnTapMs` | `55` | `15–500` | Direction tap duration |
| `stuckMs` | `3500` | `500–120000` | Stuck time before a channel hop |
| `channelSwitchCooldownMs` | `8000` | `1000–300000` | Minimum time between hops |
| `autoBuffCooldownMs` | `120000` | `1000–3600000` | Buff batch cooldown |

## Targeting

| Key | Default | Range | Meaning |
|---|---|---|---|
| `rangeX` | `95` | `10–2000` | Horizontal attack window |
| `rangeY` | `65` | `10–2000` | Vertical attack window |
| `clusterRadiusX` | `175` | `20–2500` | Cluster width |
| `clusterRadiusY` | `105` | `20–2500` | Cluster height |
| `priorityClusterMin` | `10` | `2–200` | Cluster size that counts as priority |
| `stuckRadiusPx` | `4` | `0–500` | Movement that counts as progress |
| `stopHpPct` | `0.35` | `0.01–0.95` | HP ratio that pauses everything |

## Keys and behaviour

| Key | Default | Meaning |
|---|---|---|
| `attackScan` | `0x1d` | Attack scan code |
| `manaScan` | `0x10` | Potion scan code |
| `manaThresholdPct` | `0.10` | MP ratio that triggers a drink (`0.01–0.99`) |
| `humanJitter` | `true` | Gaussian timing, drift, frame skips |
| `jitterPct` | `0.08` | Spread (`0–0.40`) |
| `fastMapSweep` | `true` | Use the configured interval instead of the relaxed one |
| `dmgMul` | `1` | Damage multiplier (`0.1–10000`) |
| `buffCommands` | suite | Up to 32 commands, 160 chars each |
| `hudVisible` / `hudMinimized` | `true` / `false` | HUD state |

## Scan codes

| Scan | Key | Scan | Key |
|---|---|---|---|
| `0x10` | Q | `0x1e` | A |
| `0x11` | W | `0x1f` | S |
| `0x12` | E | `0x20` | D |
| `0x13` | R | `0x21` | F |
| `0x1d` | Ctrl | `0x2a` | Shift |
| `0x2c` | Z | `0x2d` | X |
| `0x2e` | C | `0x2f` | V |
| `0x38` | Alt | `0x39` | Space |

Unmapped codes still work through the skill API; they just have no synthetic fallback.

## Applying changes

Edit in the HUD, then press Enter or click away. Programmatically:

```js
__trainerBot.bot.cfg.attackScan = 0x21;
