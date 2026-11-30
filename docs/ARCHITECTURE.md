# Architecture

## Module map

```mermaid
flowchart TD
    A[Object.prototype.channelHooks accessor] --> B[handleChannelHook]
    B --> C[installChannelHook / WS fallback]
    C --> D[processOutgoing]
    D --> E{opcode}
    E -->|0x30 0x2f| F[godMode.shouldDropOutgoing]
    E -->|0x2c 0x2d 0x2e| G[damageMultiplier.applyMultiplier]
    C --> H[probe.session]

    I[bot.tpTick] --> J[evaluate]
    J --> K[node pool]
    I --> L[teleportToTarget]
    L --> M[faceDirection]

    N[attack / mana controllers] --> O[triggerKeyAction]
    O --> P[skills.keyDown or synthetic KeyboardEvent]

    Q[channelSwitcher] --> R[invokeChannelChange]
    S[mobVac] --> T[applyCoordsToMob]
    U[hud] --> V[refresh 400ms + notice TTL]
```

## Layers

**Transport.** Hooks are installed on every announced channel, with `WebSocket.prototype.send` as a
fallback. Wrappers keep the original `name`, `length` and `toString` so duck-typing checks pass. A 2 s
watchdog re-verifies and reinstalls after an overwrite.

**Packet.** `inspectOutgoing` resolves the opcode from known header offsets and never throws. Attack
opcodes go to the multiplier, suppression opcodes are dropped, everything else passes through
untouched. Identical packets within 4 ms are processed once.

**Perception.** `evaluate` builds a ranked node pool from `mobs.byOid` in one pass. Nodes are reused;
the pool trims past 8× the live count and 2048 entries. Visited oids decay after 1.8 s so
already-farmed mobs sort last.

**Actuation.** Teleports go through `vc.setActive` and are committed with `flushMovement`. Keys prefer
`skills.keyDown` and fall back to synthetic events. Every press has a matching release timer, and
`clearAllActionTimers` flushes everything on pause.

**Presentation.** The HUD renders only in the top frame, diffs text before touching the DOM, pauses
its interval while hidden or minimised, and carries a separate timed notice line for button feedback.

## Public surface and aliases

`window.__trainerBot` is the canonical global. `window.__kuroProbe` is defined as a second hidden
property holding the same object, so pre-rename integrations keep working. Both are non-enumerable.

The configuration key is `trainerBotCfg`. The legacy `kuroBotCfg` is read once and copied over, never
written to again.

## Invariants

1. A press always has a release; `bot.stop()` and `reinject()` flush all timers.
2. `evaluate` never mutates game state.
3. `processOutgoing` returns `true` only to swallow a packet.
4. No configuration write bypasses `sanitizePatch`.
5. The HUD never throws into the game's event loop — all handlers are wrapped.
6. `clearTarget()` resets facing state; `setAutoTp(false)` always clears the target.
7. The probe object is created before either global is defined, so a partial load cannot leave a
   dangling alias.

## Performance notes

- Sweep cost is linear in live mobs with no per-tick allocation after warm-up.
- Vital lookups reuse a 9-slot scratch array.
- Interval runners only restart when the target interval drifts past 50 %, so typing in the HUD does
  not reset the tick phase.
- Hidden tabs are floored to an 80 ms sweep.
- HUD text is compared before assignment; notices ride the same diff.
