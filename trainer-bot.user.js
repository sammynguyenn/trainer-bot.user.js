/* eslint-env browser, greasemonkey */
// ==UserScript==
// @name         Trainer Bot
// @namespace    https://github.com/sammynguyenn/trainer-bot.user.js
// @version      4.1.0
// @author       sammynguyenn
// @license      MIT
// @copyright    2026 sammynguyenn (script source only)
// @description  Kuro automation harness — wall vac, TP lock, authoritative god, damage multiplier, lag hack, radar, spawn control, NPC/quest automation. 60 Hz scheduler.
// @icon         https://raw.githubusercontent.com/sammynguyenn/trainer-bot.user.js/main/assets/icon-128.png
// @homepageURL  https://github.com/sammynguyenn/trainer-bot.user.js
// @supportURL   https://github.com/sammynguyenn/trainer-bot.user.js/issues
// @updateURL    https://raw.githubusercontent.com/sammynguyenn/trainer-bot.user.js/main/trainer-bot.user.js
// @downloadURL  https://raw.githubusercontent.com/sammynguyenn/trainer-bot.user.js/main/trainer-bot.user.js
// @match        https://*.playkuro.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

/*
 * Trainer Bot — client-side automation harness for play.playkuro.com.
 *
 * EDUCATIONAL USE ONLY. Provided as-is, with no warranty. The author claims no
 * rights over or ownership of PlayKuro, its client, its assets or its
 * trademarks; those belong to their respective owners. The MIT license covers
 * the script source and nothing else. See DISCLAIMER.md.
 *
 * Non-enumerable window.__trainerBot surface (window.__kuroProbe is kept as an
 * alias for older integrations):
 *   .diag() .selfTest() .reinject() .cmd.dispatch() .cmd.setPacketOpcode()
 *   .bot.* .buff.* .vac.* .attack.* .mana.* .ch.* .god.* .dmg.* .hud.*
 */

(function () {
  'use strict';

 const VERSION = '4.1.0';
const UPDATED_AT = '2026-12-10';
const AUTHOR = 'sammynguyenn';
  const START_AT = performance.now();

  const STORAGE_KEY = 'trainerBotCfg';
  const LEGACY_STORAGE_KEY = 'kuroBotCfg';
  const PROBE_KEYS = Object.freeze(['__trainerBot', '__kuroProbe']);
  const UNLIMITED_MS = 3600 * 1000 * 24;
  const BUFF_ITEM_ID = 2022179;
  const MAX_TRACKED_SESSIONS = 20;
  const MAX_VISITED_ENTRIES = 400;
  const RECENT_VISIT_TTL_MS = 1800;
  const TARGET_LOCK_MAX_MS = 20000;
  const LOCK_EPS_X = 10;
  const LOCK_EPS_Y = 8;
  const LOCK_RANGE_MUL = 3;
  const VISIT_PRUNE_EVERY = 8;
  const POOL_TRIM_MIN = 2048;
  const POOL_TRIM_FACTOR = 8;
  const MAX_ACTION_KEYS = 128;
  const MAX_BUFF_COMMANDS = 32;
  const MAX_COMMAND_LEN = 160;
  const BUFF_BATCH_STEP_MS = 90;
  const GOD_HEAL_INTERVAL_MS = 120;
  const GOD_SERVER_HEAL_MS = 1000;
  const HUD_REFRESH_MS = 400;
  const CHANNEL_VERIFY_MS = 1500;
  const WS_FALLBACK_DELAY_MS = 2500;
  const WATCHDOG_MS = 2000;
  const HOOK_RETRY_MS = 250;
  const HOOK_MAX_RETRIES = 6;
  const TARGET_CACHE_MS = 1500;
  const DRIFT_PERIOD_MS = 90000;
  const SKIP_FRAME_CHANCE = 0.03;
  const ATTACK_RANGE_MUL = 1.6;
  const PACKET_DEDUPE_MS = 4;
  const HIDDEN_SWEEP_FLOOR_MS = 80;
  const FORM_GUARD_MS = 1500;
  const RESTART_RATIO = 0.5;
  const NOTICE_TTL_MS = 8000;

  const PKT_MIN_OFFSET = 12;
  const PKT_MAX_OFFSET = 56;
  const PKT_BASE_BLOCK_BYTES = 22;
  const PKT_HIT_BYTES = 4;
  const PKT_DMG_REL_OFFSET = 18;
  const PKT_MAX_DELAY_MS = 5000;
  const PKT_DMG_MAX = 50000000;
  const PKT_MAX_TARGETS = 12;
  const PKT_MAX_HITS = 15;

  const FEATURE_ORDER = Object.freeze(['buff', 'vac', 'attack', 'mana', 'ch']);

  const IS_TOP = (() => {
    try {
      return window.top === window;
    } catch (_) {
      return true;
    }
  })();

  const BUFF_COMMANDS = Object.freeze([
    '!buff 2311003 30',
    '!buff 3121002 30',
    '!buff 5121009 20',
    '!buff 1121000 30',
    '!buff 1101006 20',
    `!buff ${BUFF_ITEM_ID}`,
  ]);

  const BUFF_IDS = Object.freeze([
    2311003,
    3121002,
    5121009,
    1121000,
    1101006,
    BUFF_ITEM_ID,
  ]);

  const ATTACK_OPCODES = new Set([0x2c, 0x2d, 0x2e]);
  const SUPPRESSED_OPCODES = new Set([0x30, 0x2f]);
  const KNOWN_OPCODES = new Set([0x2c, 0x2d, 0x2e, 0x30, 0x2f]);

  // Re-entry guard: a second injection just re-syncs the existing instance.
  for (let i = 0; i < PROBE_KEYS.length; i++) {
    const existing = window[PROBE_KEYS[i]];
    if (existing && typeof existing.reinject === 'function') {
      try {
        existing.reinject();
      } catch (_) {}
      return;
    }
  }

  const probe = {
    project: 'Trainer Bot',
    version: VERSION,
    updatedAt: UPDATED_AT,
    developer: 'sammy-dev',
    license: 'MIT (script source only)',
    sessions: [],
    session: null,
    channel: null,
  };

  for (let i = 0; i < PROBE_KEYS.length; i++) {
    try {
      Object.defineProperty(window, PROBE_KEYS[i], {
        value: probe,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    } catch (_) {
      window[PROBE_KEYS[i]] = probe;
    }
  }

  const log = (...args) => {
    try {
      console.log(TAG, ...args);
    } catch (_) {}
  };

  const errText = (err) => {
    if (err == null) return 'unknown error';
    return String(err.message ?? err).slice(0, 160);
  };

  const warnKeys = new Set();
  let warnSeq = 0;
  const warnOnce = (key, ...args) => {
    const id = key || `w${++warnSeq}`;
    if (warnKeys.has(id)) return;
    warnKeys.add(id);
    try {
      console.warn(TAG, ...args);
    } catch (_) {}
  };

  // ---------------------------------------------------------------- 1. Config
  const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  const clampNumber = (value, fallback, min = -Infinity, max = Infinity) => {
    if (value == null || value === '') return fallback;
    const num = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(num)) return fallback;
    return num < min ? min : num > max ? max : num;
  };

  const isValidScanCode = (n) =>
    typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 0xffff;

  const isValidOpcode = (n) =>
    typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 0xffff;

  const isValidOid = (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0;

  const parseScanCode = (token) => {
    const clean = String(token ?? '').trim();
    if (!/^(?:0x[0-9a-f]+|\d+)$/i.test(clean)) return null;
    const value = /^0x/i.test(clean)
      ? Number.parseInt(clean.slice(2), 16)
      : Number.parseInt(clean, 10);
    return isValidScanCode(value) ? value : null;
  };

  // ------------------------------------------------------- 1a. Humanised timing
  const gaussUnit = () => ((Math.random() + Math.random() + Math.random()) / 3) * 2 - 1;

  const driftFactor = () => {
    const t = (performance.now() / DRIFT_PERIOD_MS) * Math.PI * 2;
    return 1 + Math.sin(t) * 0.03;
  };

  const jitter = (base, spreadPct) => {
    const n = Number(base);
    if (!Number.isFinite(n) || n <= 0) return 1;
    if (!cfg.humanJitter) return Math.max(1, Math.round(n));

    const spread = spreadPct == null ? cfg.jitterPct : spreadPct;
    const roll = Math.random();

    let factor;
    if (roll < 0.04) factor = 1.45 + Math.random() * 0.8;
    else if (roll < 0.09) factor = 0.55 + Math.random() * 0.2;
    else factor = 1 + gaussUnit() * spread;

    const noise = Math.random() < 0.5 ? -Math.random() : Math.random();
    return Math.max(1, Math.round(n * factor * driftFactor() + noise));
  };

  const humanHold = (holdMs, intervalMs) => {
    const hold = Math.max(1, Number(holdMs) || 20);
    const interval = Math.max(1, Number(intervalMs) || 1);
    if (!cfg.humanJitter) return Math.max(1, Math.min(hold, interval * 0.5));
    const scaled = hold * (0.75 + Math.random() * 0.5);
    return Math.max(1, Math.min(Math.round(scaled), Math.max(1, interval * 0.5)));
  };

  function createIntervalRunner(callback) {
    let timerId = null;
    let activeMs = 0;
    let thrown = false;
    const warnId = `runner-${++warnSeq}`;

    const stop = () => {
      if (timerId != null) {
        clearInterval(timerId);
        timerId = null;
        activeMs = 0;
      }
    };

    const fire = () => {
      try {
        callback();
      } catch (err) {
        if (!thrown) {
          thrown = true;
          warnOnce(warnId, 'interval callback threw:', err);
        }
      }
    };

    const start = (intervalMs) => {
      const safeMs = Math.max(15, Number(intervalMs) || 25);
      if (timerId != null && activeMs === safeMs) return;
      stop();
      activeMs = safeMs;
      timerId = setInterval(fire, safeMs);
    };

    // Retune without churning the timer: only restart on a meaningful change.
    const retune = (intervalMs) => {
      const want = Math.max(15, Number(intervalMs) || 25);
      if (timerId == null) return start(want);
      if (want === activeMs) return;
      if (Math.abs(want - activeMs) <= activeMs * RESTART_RATIO) return;
      start(want);
    };

    return {
      start,
      stop,
      retune,
      interval: () => activeMs,
      isActive: () => timerId != null,
    };
  }

  const DEFAULT_CONFIG = Object.freeze({
    tickMs: 25,
    tpMinMs: 70,
    autoBuffCooldownMs: 120000,
    buffCommands: BUFF_COMMANDS,
    priorityClusterMin: 10,
    fastMapSweep: true,
    humanJitter: true,
    jitterPct: 0.08,
    attackEveryMs: 110,
    attackHoldMs: 40,
    attackScan: 0x1d,
    manaEveryMs: 220,
    manaHoldMs: 45,
    manaScan: 0x10,
    manaThresholdPct: 0.1,
    rangeX: 95,
    rangeY: 65,
    clusterRadiusX: 175,
    clusterRadiusY: 105,
    turnTapMs: 55,
    stopHpPct: 0.35,
    stuckMs: 3500,
    stuckRadiusPx: 4,
    channelSwitchCooldownMs: 8000,
    autoChannelSwitch: true,
    autoTp: false,
    autoBuff: false,
    mobVac: false,
    autoAttack: false,
    autoMana: false,
    dmgMul: 1,
    dmgEnabled: false,
    godMode: false,
    hudMinimized: false,
    hudVisible: true,
  });

  const NUMERIC_BOUNDS = Object.freeze({
    tickMs: [15, 2000],
    tpMinMs: [15, 5000],
    autoBuffCooldownMs: [1000, 3600000],
    priorityClusterMin: [2, 200],
    jitterPct: [0, 0.4],
    attackEveryMs: [15, 5000],
    attackHoldMs: [1, 1000],
    manaEveryMs: [20, 5000],
    manaHoldMs: [1, 1000],
    manaThresholdPct: [0.01, 0.99],
    rangeX: [10, 2000],
    rangeY: [10, 2000],
    clusterRadiusX: [20, 2500],
    clusterRadiusY: [20, 2500],
    turnTapMs: [15, 500],
    stopHpPct: [0.01, 0.95],
    stuckMs: [500, 120000],
    stuckRadiusPx: [0, 500],
    channelSwitchCooldownMs: [1000, 300000],
    dmgMul: [0.1, 10000],
  });

  const SCAN_KEYS = Object.freeze(['attackScan', 'manaScan']);

  const BOOLEAN_KEYS = Object.freeze([
    'fastMapSweep',
    'humanJitter',
    'autoChannelSwitch',
    'autoTp',
    'autoBuff',
    'mobVac',
    'autoAttack',
    'autoMana',
    'dmgEnabled',
    'godMode',
    'hudMinimized',
    'hudVisible',
  ]);

  const cfg = { ...DEFAULT_CONFIG, buffCommands: BUFF_COMMANDS.slice() };

  let saveScheduled = false;
  const saveConfig = () => {
    if (saveScheduled) return;
    saveScheduled = true;
    queueMicrotask(() => {
      saveScheduled = false;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
      } catch (err) {
        warnOnce('storage-save', 'localStorage save failed:', err);
      }
    });
  };

  const sanitizeCommand = (value) =>
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_COMMAND_LEN);

  const sanitizePatch = (rawPatch) => {
    if (!rawPatch || typeof rawPatch !== 'object') return {};
    const clean = {};

    for (const [key, [min, max]] of Object.entries(NUMERIC_BOUNDS)) {
      if (key in rawPatch) clean[key] = clampNumber(rawPatch[key], cfg[key], min, max);
    }

    for (let i = 0; i < SCAN_KEYS.length; i++) {
      const key = SCAN_KEYS[i];
      if (key in rawPatch) {
        const num = Math.round(clampNumber(rawPatch[key], cfg[key], 1, 0xffff));
        if (isValidScanCode(num)) clean[key] = num;
      }
    }

    for (let i = 0; i < BOOLEAN_KEYS.length; i++) {
      const key = BOOLEAN_KEYS[i];
      if (key in rawPatch && typeof rawPatch[key] === 'boolean') clean[key] = rawPatch[key];
    }

    if (Array.isArray(rawPatch.buffCommands)) {
      const limit = Math.min(rawPatch.buffCommands.length, MAX_BUFF_COMMANDS);
      const cmds = [];
      for (let i = 0; i < limit; i++) {
        const cmd = sanitizeCommand(rawPatch.buffCommands[i]);
        if (cmd) cmds.push(cmd);
      }
      if (cmds.length > 0) clean.buffCommands = cmds;
    }

    return clean;
  };

  const updateCfg = (patch) => {
    Object.assign(cfg, sanitizePatch(patch));
    saveConfig();
    return cfg;
  };

  // Reads the current key, and mirrors a legacy key over once so upgrades keep
  // their settings instead of silently resetting to defaults.
  const loadConfig = () => {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (_) {}

    if (raw == null) {
      try {
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy != null) {
          raw = legacy;
          localStorage.setItem(STORAGE_KEY, legacy);
          log('config migrated from', LEGACY_STORAGE_KEY);
        }
      } catch (_) {}
    }

    if (raw == null) return;

    try {
      const saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') Object.assign(cfg, sanitizePatch(saved));
    } catch (err) {
      warnOnce('storage-load', 'localStorage parse failed:', err);
    }
  };

  loadConfig();

  // ------------------------------------------------------------ 2. Game access
  const getNet = () => probe.session?.net ?? null;
  const getSkills = (net) => net?.game?.skills ?? null;
  const getPlayer = (net) => net?.game?.player ?? null;
  const getVc = (net) => getPlayer(net)?.vc ?? null;

  const hasSkillBinding = (skills, scanCode) => {
    const bindings = skills?.bindings;
    if (!bindings || scanCode == null) return true;
    if (typeof bindings.has === 'function') return Boolean(bindings.has(scanCode));
    if (Array.isArray(bindings)) return bindings.includes(scanCode);
    if (typeof bindings === 'object') return Boolean(bindings[scanCode]);
    return true;
  };

  const getActiveNet = () => {
    const session = probe.session;
    const net = session?.net;
    if (net && !net.closed && (!session.phase || session.phase === 'online')) return net;

    for (let i = probe.sessions.length - 1; i >= 0; i--) {
      const candidate = probe.sessions[i];
      const candidateNet = candidate?.net;
      if (candidateNet && !candidateNet.closed && (!candidate.phase || candidate.phase === 'online')) {
        probe.session = candidate;
        return candidateNet;
      }
    }

    return null;
  };

  const isWorldReady = (net) =>
    Boolean(net && !net.frozen && !net.transferPending && net.fieldReady !== false && net.game);

  const isActionInputReady = (net) =>
    Boolean(net && isWorldReady(net) && !net.input?.suspended);

  const resolveStat = (target, key) => {
    if (!target || target[key] == null) return null;
    try {
      const val = target[key];
      return typeof val === 'function' ? val.call(target) : val;
    } catch (_) {
      return null;
    }
  };

  // --------------------------------------------------------- 2b. Vital readings
  const MP_CUR_KEYS = ['mp', 'MP', 'mana', 'curMp', 'currentMp', 'mpCurrent'];
  const MP_MAX_KEYS = ['maxMP', 'maxMp', 'maxMana', 'mpMax', 'mpTotal', 'MPMax'];
  const HP_CUR_KEYS = ['hp', 'HP', 'health', 'curHp', 'currentHp', 'hpCurrent'];
  const HP_MAX_KEYS = ['maxHP', 'maxHp', 'maxHealth', 'hpMax', 'hpTotal', 'HPMax'];
  const MP_PCT_KEYS = ['mpPct', 'mpPercent', 'manaPct', 'manaPercent', 'mpRatio'];
  const HP_PCT_KEYS = ['hpPct', 'hpPercent', 'healthPct', 'hpRatio'];

  const VITAL_HOSTS = new Array(9).fill(null);

  function fillVitalHosts(net) {
    const game = net?.game;
    const player = game?.player;
    VITAL_HOSTS[0] = player?.stats;
    VITAL_HOSTS[1] = player?.vitals;
    VITAL_HOSTS[2] = player?.stat;
    VITAL_HOSTS[3] = player;
    VITAL_HOSTS[4] = game?.stats;
    VITAL_HOSTS[5] = game?.vitals;
    VITAL_HOSTS[6] = game?.stat;
    VITAL_HOSTS[7] = game;
    VITAL_HOSTS[8] = net?.stats;
  }

  const firstNumericStat = (host, keys) => {
    if (!host) return null;
    for (let i = 0; i < keys.length; i++) {
      const value = resolveStat(host, keys[i]);
      if (isFiniteNum(value)) return value;
    }
    return null;
  };

  const readRatio = (net, curKeys, maxKeys, pctKeys) => {
    fillVitalHosts(net);

    let cur = null;
    let max = null;

    for (let i = 0; i < VITAL_HOSTS.length; i++) {
      const host = VITAL_HOSTS[i];
      if (cur === null) cur = firstNumericStat(host, curKeys);
      if (max === null) max = firstNumericStat(host, maxKeys);
      if (cur !== null && max !== null) break;
    }

    if (cur !== null && max !== null && max > 0) return clamp01(cur / max);

    for (let i = 0; i < VITAL_HOSTS.length; i++) {
      const pct = firstNumericStat(VITAL_HOSTS[i], pctKeys);
      if (pct === null) continue;
      return clamp01(pct > 1.5 ? pct / 100 : pct);
    }

    return null;
  };

  const readManaRatio = (net) => readRatio(net, MP_CUR_KEYS, MP_MAX_KEYS, MP_PCT_KEYS);
  const readHpRatio = (net) => readRatio(net, HP_CUR_KEYS, HP_MAX_KEYS, HP_PCT_KEYS);

  const hasLowHp = (net) => {
    const ratio = readHpRatio(net);
    return ratio !== null && ratio < cfg.stopHpPct;
  };

  const restoreGameFocus = () => {
    try {
      const active = document.activeElement;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (typeof active.blur === 'function') active.blur();
      }
      const inputEl = getActiveNet()?.input?.el || getNet()?.input?.el;
      if (inputEl && typeof inputEl.focus === 'function') {
        inputEl.focus({ preventScroll: true });
        if (document.activeElement === inputEl) return;
      }
      const canvas = document.querySelector('canvas');
      if (canvas && typeof canvas.focus === 'function') canvas.focus({ preventScroll: true });
    } catch (_) {}
  };

  // ------------------------------------------- 2c. Native setter (React-safe)
  const nativeValueSetters = (function () {
    let input = null;
    let textarea = null;
    try {
      input = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set || null;
      textarea = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set || null;
    } catch (_) {}
    return { input, textarea };
  })();

  const setNativeValue = (el, value) => {
    if (!el) return;
    try {
      if (el.tagName === 'TEXTAREA' && nativeValueSetters.textarea) {
        nativeValueSetters.textarea.call(el, value);
        return;
      }
      if (nativeValueSetters.input) {
        nativeValueSetters.input.call(el, value);
        return;
      }
    } catch (_) {}
    try {
      el.value = value;
    } catch (_) {}
  };

  // ------------------------------------------------------------ 2d. Geometry
  const getFootholdY = (fh, x) => {
    if (!fh || !isFiniteNum(fh.y1)) return 0;
    const dx = (fh.x2 ?? 0) - (fh.x1 ?? 0);
    if (dx === 0 || !isFiniteNum(fh.y2)) return fh.y1;
    return fh.y1 + ((x - fh.x1) * (fh.y2 - fh.y1)) / dx;
  };

  const isWithinFoothold = (fh, x) =>
    Boolean(
      fh &&
        isFiniteNum(fh.x1) &&
        isFiniteNum(fh.x2) &&
        x >= Math.min(fh.x1, fh.x2) &&
        x <= Math.max(fh.x1, fh.x2)
    );

  const clampToFoothold = (fh, x) => {
    if (!fh || !isFiniteNum(fh.x1) || !isFiniteNum(fh.x2)) return x;
    const lo = Math.min(fh.x1, fh.x2);
    const hi = Math.max(fh.x1, fh.x2);
    return x < lo ? lo : x > hi ? hi : x;
  };

  const boundsScratch = { minX: 0, maxX: 0, minY: 0, maxY: 0 };

  function fillMapBounds(net, player, out) {
    const raw =
      player?.world?.bounds ||
      player?.world?.mapBounds ||
      player?.world?.rect ||
      net?.game?.bounds ||
      net?.game?.mapBounds;

    if (!raw || typeof raw !== 'object') return false;

    const minX = raw.minX ?? raw.left ?? raw.x1;
    const maxX = raw.maxX ?? raw.right ?? raw.x2;
    const minY = raw.minY ?? raw.top ?? raw.y1;
    const maxY = raw.maxY ?? raw.bottom ?? raw.y2;

    if (!isFiniteNum(minX) || !isFiniteNum(maxX) || !isFiniteNum(minY) || !isFiniteNum(maxY)) {
      return false;
    }

    out.minX = Math.min(minX, maxX);
    out.maxX = Math.max(minX, maxX);
    out.minY = Math.min(minY, maxY);
    out.maxY = Math.max(minY, maxY);
    return true;
  }

  function getMapBounds(net, player) {
    const out = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    return fillMapBounds(net, player, out) ? out : null;
  }

  const clampedPoint = { x: 0, y: 0 };

  function clampToMap(net, player, x, y) {
    clampedPoint.x = x;
    clampedPoint.y = y;
    if (!fillMapBounds(net, player, boundsScratch)) return clampedPoint;

    const padX = Math.min(24, (boundsScratch.maxX - boundsScratch.minX) * 0.05);
    const padY = Math.min(24, (boundsScratch.maxY - boundsScratch.minY) * 0.05);

    const loX = boundsScratch.minX + padX;
    const hiX = boundsScratch.maxX - padX;
    const loY = boundsScratch.minY + padY;
    const hiY = boundsScratch.maxY - padY;

    clampedPoint.x = x < loX ? loX : x > hiX ? hiX : x;
    clampedPoint.y = y < loY ? loY : y > hiY ? hiY : y;
    return clampedPoint;
  }

  const isMobAlive = (mob) => {
    const entry = mob?.entry;
    if (!entry || !isFiniteNum(entry.x) || !isFiniteNum(entry.y)) return false;
    if (mob.dead === true || entry.dead === true) return false;
    if (typeof entry.hp === 'number' && entry.hp <= 0) return false;
    if (typeof mob.hp === 'number' && mob.hp <= 0) return false;
    return true;
  };

  function resolveBoxCenterInto(box, fallbackX, fallbackY, out) {
    out.x = fallbackX;
    out.y = fallbackY;
    if (!box || typeof box !== 'object') return out;

    const left = box.left ?? box.minX ?? box.x1;
    const right = box.right ?? box.maxX ?? box.x2;
    const top = box.top ?? box.minY ?? box.y1;
    const bottom = box.bottom ?? box.maxY ?? box.y2;

    if (isFiniteNum(left) && isFiniteNum(right) && right >= left) {
      out.x = (left + right) * 0.5;
    } else if (isFiniteNum(box.width) && box.width > 0) {
      out.x = (isFiniteNum(box.x) ? box.x : fallbackX) + box.width * 0.5;
    }

    if (isFiniteNum(top) && isFiniteNum(bottom) && bottom >= top) {
      out.y = (top + bottom) * 0.5;
    } else if (isFiniteNum(box.height) && box.height > 0) {
      out.y = (isFiniteNum(box.y) ? box.y : fallbackY) + box.height * 0.5;
    }

    return out;
  }

  function resolveHitboxCenterInto(mob, out) {
    const entry = mob.entry;
    const ctrl = entry.ctrl;
    const box =
      ctrl?.hitbox || ctrl?.bounds || ctrl?.rect ||
      entry.hitbox || entry.bounds || entry.rect || null;

    if (box) return resolveBoxCenterInto(box, entry.x, entry.y, out);

    const width =
      (isFiniteNum(ctrl?.width) && ctrl.width) ||
      (isFiniteNum(entry.width) && entry.width) ||
      0;
    const height =
      (isFiniteNum(ctrl?.height) && ctrl.height) ||
      (isFiniteNum(entry.height) && entry.height) ||
      0;

    out.x = width > 0 && typeof entry.offsetX === 'number' ? entry.x + entry.offsetX : entry.x;
    out.y = height > 0 ? entry.y - height * 0.5 : entry.y;
    return out;
  }

  const hitboxScratch = { x: 0, y: 0 };

  function resolveHitboxCenter(mob) {
    return resolveHitboxCenterInto(mob, hitboxScratch);
  }

  const groundScratch = { y: 0, fh: null };

  function resolveGround(net, x, y, preferredFh) {
    if (isWithinFoothold(preferredFh, x)) {
      groundScratch.y = Math.round(getFootholdY(preferredFh, x));
      groundScratch.fh = preferredFh;
      return groundScratch;
    }

    const world = getPlayer(net)?.world;
    const findBelow = world?.findFootholdBelow;
    if (typeof findBelow === 'function') {
      try {
        const hit = findBelow.call(world, x, y - 10);
        const hitY = isFiniteNum(hit?.y) ? hit.y : isFiniteNum(hit) ? hit : null;
        const hitFh =
          hit?.fh ?? (hit && typeof hit === 'object' && isFiniteNum(hit.x1) ? hit : null);
        if (hitY !== null) {
          groundScratch.y = Math.round(hitY);
          groundScratch.fh = hitFh;
          return groundScratch;
        }
      } catch (_) {}
    }

    groundScratch.y = Math.round(y);
    groundScratch.fh = null;
    return groundScratch;
  }

  function createFeatureController({
    configKey,
    runner,
    stats,
    onStart,
    onStop,
    armedMsg,
    offMsg,
    getIntervalMs,
  }) {
    function stop(force) {
      const wasActive = runner.isActive();
      runner.stop();
      if (wasActive || force) onStop?.();
      if (offMsg) stats.msg = offMsg;
    }

    function sync() {
      if (!cfg[configKey]) {
        if (runner.isActive()) stop(false);
        else if (offMsg && stats.msg !== offMsg) stats.msg = offMsg;
        return;
      }
      if (!runner.isActive()) {
        onStart?.();
        if (armedMsg) stats.msg = armedMsg;
      } else if (typeof getIntervalMs === 'function') {
        runner.retune(getIntervalMs());
      }
    }

    function setEnabled(enabled) {
      updateCfg({ [configKey]: Boolean(enabled) });
      sync();
      probe.hud?.markDirty?.();
      return cfg[configKey];
    }

    return { st: stats, isRunning: runner.isActive, setEnabled, sync, stop: () => stop(true) };
  }

  // ------------------------------------------------------ 3. Key dispatch
  const KEY_SPECS = Object.freeze({
    left: Object.freeze({ key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37, location: 0, mod: null }),
    right: Object.freeze({ key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, location: 0, mod: null }),
    ctrl: Object.freeze({ key: 'Control', code: 'ControlLeft', keyCode: 17, location: 1, mod: 'ctrl' }),
    shift: Object.freeze({ key: 'Shift', code: 'ShiftLeft', keyCode: 16, location: 1, mod: 'shift' }),
    alt: Object.freeze({ key: 'Alt', code: 'AltLeft', keyCode: 18, location: 1, mod: 'alt' }),
    space: Object.freeze({ key: ' ', code: 'Space', keyCode: 32, location: 0, mod: null }),
    f: Object.freeze({ key: 'f', code: 'KeyF', keyCode: 70, location: 0, mod: null }),
    d: Object.freeze({ key: 'd', code: 'KeyD', keyCode: 68, location: 0, mod: null }),
    a: Object.freeze({ key: 'a', code: 'KeyA', keyCode: 65, location: 0, mod: null }),
    s: Object.freeze({ key: 's', code: 'KeyS', keyCode: 83, location: 0, mod: null }),
    w: Object.freeze({ key: 'w', code: 'KeyW', keyCode: 87, location: 0, mod: null }),
    q: Object.freeze({ key: 'q', code: 'KeyQ', keyCode: 81, location: 0, mod: null }),
    e: Object.freeze({ key: 'e', code: 'KeyE', keyCode: 69, location: 0, mod: null }),
    r: Object.freeze({ key: 'r', code: 'KeyR', keyCode: 82, location: 0, mod: null }),
    c: Object.freeze({ key: 'c', code: 'KeyC', keyCode: 67, location: 0, mod: null }),
    v: Object.freeze({ key: 'v', code: 'KeyV', keyCode: 86, location: 0, mod: null }),
    z: Object.freeze({ key: 'z', code: 'KeyZ', keyCode: 90, location: 0, mod: null }),
    x: Object.freeze({ key: 'x', code: 'KeyX', keyCode: 88, location: 0, mod: null }),
  });

  const SCAN_TO_KEY_SPEC = new Map([
    [0x10, KEY_SPECS.q],
    [0x11, KEY_SPECS.w],
    [0x12, KEY_SPECS.e],
    [0x13, KEY_SPECS.r],
    [0x1d, KEY_SPECS.ctrl],
    [0x1e, KEY_SPECS.a],
    [0x1f, KEY_SPECS.s],
    [0x20, KEY_SPECS.d],
    [0x21, KEY_SPECS.f],
    [0x2a, KEY_SPECS.shift],
    [0x2c, KEY_SPECS.z],
    [0x2d, KEY_SPECS.x],
    [0x2e, KEY_SPECS.c],
    [0x2f, KEY_SPECS.v],
    [0x38, KEY_SPECS.alt],
    [0x39, KEY_SPECS.space],
  ]);

  const resolveFallbackKeySpec = (scanCode, explicitSpec) => {
    if (explicitSpec) return explicitSpec;
    if (isValidScanCode(scanCode)) return SCAN_TO_KEY_SPEC.get(scanCode) || null;
    return null;
  };

  const resolveScanKeySpec = (scanCode, fallback) =>
    (isValidScanCode(scanCode) && SCAN_TO_KEY_SPEC.get(scanCode)) || fallback;

  const actionReleaseTimers = new Map();
  const actionKeyCache = new Map();

  const getActionKey = (scanCode, keySpec) => {
    const raw = `${scanCode != null ? `sc:${scanCode}` : 'sc:none'}|${
      keySpec ? `ks:${keySpec.code || keySpec.key}` : 'ks:none'
    }`;
    const cached = actionKeyCache.get(raw);
    if (cached !== undefined) return cached;
    if (actionKeyCache.size >= MAX_ACTION_KEYS) actionKeyCache.clear();
    actionKeyCache.set(raw, raw);
    return raw;
  };

  let primaryTargetCache = null;
  let primaryTargetAt = 0;

  function getPrimaryInputTarget(net) {
    const now = performance.now();
    if (primaryTargetCache && now - primaryTargetAt < TARGET_CACHE_MS) {
      const cached = primaryTargetCache;
      if (cached === window) return cached;
      if (cached.isConnected && typeof cached.dispatchEvent === 'function') return cached;
    }

    let target = null;
    const inputEl = net?.input?.el;
    if (inputEl && typeof inputEl.dispatchEvent === 'function') {
      try {
        target = inputEl.querySelector?.('canvas') || inputEl;
      } catch (_) {
        target = inputEl;
      }
    }
    if (!target) target = document.querySelector('canvas');
    if (!target) {
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        active.tagName !== 'INPUT' &&
        active.tagName !== 'TEXTAREA' &&
        active.tagName !== 'SELECT'
      ) {
        target = active;
      }
    }
    if (!target) target = window;

    primaryTargetCache = target;
    primaryTargetAt = now;
    return target;
  }

  const keyEventInit = {
    key: '',
    code: '',
    keyCode: 0,
    which: 0,
    charCode: 0,
    location: 0,
    repeat: false,
    isComposing: false,
    composed: true,
    detail: 0,
    view: null,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    bubbles: true,
    cancelable: true,
  };

  function dispatchSyntheticKey(net, type, keySpec) {
    if (!keySpec) return;
    const target = getPrimaryInputTarget(net);
    if (!target) return;

    const isDown = type === 'keydown';
    keyEventInit.key = keySpec.key;
    keyEventInit.code = keySpec.code;
    keyEventInit.keyCode = keySpec.keyCode;
    keyEventInit.which = keySpec.keyCode;
    keyEventInit.location = keySpec.location || 0;
    keyEventInit.view = window;
    keyEventInit.ctrlKey = keySpec.mod === 'ctrl' ? isDown : false;
    keyEventInit.shiftKey = keySpec.mod === 'shift' ? isDown : false;
    keyEventInit.altKey = keySpec.mod === 'alt' ? isDown : false;

    try {
      target.dispatchEvent(new KeyboardEvent(type, keyEventInit));
    } catch (_) {}
  }

  function emitKeyUp(net, scanCode, keySpec, synthetic = true) {
    const activeNet = net || getNet();
    const skills = getSkills(activeNet);
    const resolvedSpec = resolveFallbackKeySpec(scanCode, keySpec);

    if (skills && typeof skills.keyUp === 'function' && scanCode != null) {
      try {
        skills.keyUp(scanCode);
      } catch (_) {}
    }

    if (synthetic && resolvedSpec) dispatchSyntheticKey(activeNet, 'keyup', resolvedSpec);
  }

  function clearActionTimer(key, emitUp) {
    const entry = actionReleaseTimers.get(key);
    if (!entry) return;
    clearTimeout(entry.id);
    actionReleaseTimers.delete(key);
    if (emitUp) emitKeyUp(entry.net, entry.scanCode, entry.keySpec, entry.synthetic);
  }

  let lastFaceDir = 0;

  function clearAllActionTimers() {
    for (const entry of actionReleaseTimers.values()) {
      clearTimeout(entry.id);
      emitKeyUp(entry.net, entry.scanCode, entry.keySpec, entry.synthetic);
    }
    actionReleaseTimers.clear();
    lastFaceDir = 0;
  }

  function releaseKey(net, scanCode, keySpec) {
    clearActionTimer(getActionKey(scanCode, keySpec), true);
  }

  function triggerKeyAction(net, scanCode, holdMs, keySpec) {
    const skills = getSkills(net);
    const resolvedSpec = resolveFallbackKeySpec(scanCode, keySpec);
    const actionKey = getActionKey(scanCode, resolvedSpec);

    clearActionTimer(actionKey, true);

    let usedSkillApi = false;
    let dispatched = false;

    if (
      skills &&
      typeof skills.keyDown === 'function' &&
      scanCode != null &&
      hasSkillBinding(skills, scanCode)
    ) {
      try {
        usedSkillApi = Boolean(skills.keyDown(scanCode));
      } catch (_) {
        usedSkillApi = false;
      }
    }

    if (resolvedSpec && !usedSkillApi) {
      try {
        dispatchSyntheticKey(net, 'keydown', resolvedSpec);
        dispatched = true;
      } catch (err) {
        return `error: ${errText(err)}`;
      }
    } else if (!usedSkillApi) {
      return 'skills unavailable';
    }

    const releaseDelay = Math.max(1, Number(holdMs) || 25);
    const timerId = setTimeout(() => {
      actionReleaseTimers.delete(actionKey);
      emitKeyUp(net, usedSkillApi ? scanCode : null, resolvedSpec, dispatched);
    }, releaseDelay);

    actionReleaseTimers.set(actionKey, {
      id: timerId,
      net,
      scanCode: usedSkillApi ? scanCode : null,
      keySpec: resolvedSpec,
      synthetic: dispatched,
    });

    return 'ok';
  }

  function createKeySpamController({
    configKey,
    countKey,
    labelPrefix,
    getIntervalMs,
    getHoldMs,
    getScanCode,
    getKeySpec,
    shouldTrigger,
    getRunnerIntervalMs,
  }) {
    let lastPressTime = 0;
    // Remember exactly what was pressed so the release always matches the
    // keydown, even if the user edits the scan code mid-hold.
    let lastScan = null;
    let lastSpec = null;
    const stats = { [countKey]: 0, lastPct: null, errors: 0, msg: 'idle' };

    function tick() {
      if (!cfg[configKey]) return;
      try {
        const net = getActiveNet();
        if (!isActionInputReady(net)) return;

        const gate = shouldTrigger ? shouldTrigger(net, stats) : { ok: true };
        if (!gate.ok) {
          if (gate.msg) stats.msg = gate.msg;
          return;
        }

        const now = performance.now();
        const interval = Math.max(15, Number(getIntervalMs()) || 100);
        if (now - lastPressTime < interval) return;

        const holdMs = humanHold(getHoldMs(), interval);
        const scan = getScanCode();
        const spec = getKeySpec();
        const res = triggerKeyAction(net, scan, holdMs, spec);

        if (res === 'ok') {
          lastPressTime = now;
          lastScan = scan;
          lastSpec = spec;
          stats[countKey] += 1;
          stats.msg = gate.activeMsg || `${labelPrefix}: active`;
        } else {
          stats.msg = `${labelPrefix}: ${res}`;
        }
      } catch (err) {
        stats.errors += 1;
        stats.msg = `${labelPrefix} error: ${errText(err)}`;
      }
    }

    const runner = createIntervalRunner(tick);
    const base = createFeatureController({
      configKey,
      runner,
      stats,
      armedMsg: `${labelPrefix} armed`,
      offMsg: `${labelPrefix} off`,
      getIntervalMs: getRunnerIntervalMs,
      onStart: () => {
        lastPressTime = 0;
        runner.start(getRunnerIntervalMs());
      },
      onStop: () => releaseKey(getActiveNet(), lastScan ?? getScanCode(), lastSpec ?? getKeySpec()),
    });

    return { ...base, st: stats };
  }

  function faceDirection(net, player, dir) {
    if (dir !== -1 && dir !== 1) return;

    try {
      if (player) {
        if (typeof player.dir === 'number' && player.dir !== dir) player.dir = dir;
        if (typeof player.facing === 'number' && player.facing !== dir) player.facing = dir;
        const wantFlip = dir < 0;
        if (typeof player.flipX === 'boolean' && player.flipX !== wantFlip) player.flipX = wantFlip;
        if (player.vc && typeof player.vc.dir === 'number' && player.vc.dir !== dir) player.vc.dir = dir;
        if (player.sprite?.scale && typeof player.sprite.scale.x === 'number') {
          const nextScaleX = Math.abs(player.sprite.scale.x) * dir;
          if (player.sprite.scale.x !== nextScaleX) player.sprite.scale.x = nextScaleX;
        }
      }
    } catch (_) {}

    const spec = dir < 0 ? KEY_SPECS.left : KEY_SPECS.right;
    const turnKey = getActionKey(null, spec);

    if (dir === lastFaceDir && actionReleaseTimers.has(turnKey)) return;
    lastFaceDir = dir;

    const tapMs = jitter(Math.max(20, Math.min(120, cfg.turnTapMs || 55)), 0.25);

    try {
      dispatchSyntheticKey(net, 'keydown', spec);
      const tId = setTimeout(() => {
        actionReleaseTimers.delete(turnKey);
        dispatchSyntheticKey(net, 'keyup', spec);
      }, tapMs);
      actionReleaseTimers.set(turnKey, {
        id: tId,
        net,
        scanCode: null,
        keySpec: spec,
        synthetic: true,
      });
    } catch (_) {}
  }

  function teleportToTarget(net, mob, desiredDir, center) {
    if (!isMobAlive(mob)) return false;

    const player = getPlayer(net);
    const vc = player?.vc;
    if (!vc || typeof vc.setActive !== 'function') return false;

    const mobFh = mob.entry.ctrl?._fh;
    const source = center && isFiniteNum(center.x) ? center : resolveHitboxCenter(mob);
    const clampedX = mobFh ? clampToFoothold(mobFh, source.x) : source.x;
    const ground = resolveGround(net, clampedX, source.y, mobFh);
    const bounded = clampToMap(net, player, clampedX, ground.y);

    const destX = Math.round(bounded.x);
    const destY = Math.round(bounded.y);
    if (!isFiniteNum(destX) || !isFiniteNum(destY)) return false;

    try {
      vc.setActive(destX, destY, ground.fh || null);
    } catch (_) {
      return false;
    }

    if (desiredDir === -1 || desiredDir === 1) faceDirection(net, player, desiredDir);
    if (typeof net.flushMovement === 'function') {
      try {
        net.flushMovement();
      } catch (_) {}
    }
    return true;
  }

  // ------------------------------------------------------- 3a. Command router
  const commandRouter = (function () {
    const stats = { sent: 0, failed: 0, errors: 0, strategy: 'none' };
    let preferred = null;
    let packetOpcode = null;

    function callFirst(hosts, names, arg) {
      for (let h = 0; h < hosts.length; h++) {
        const host = hosts[h];
        if (!host) continue;
        for (let n = 0; n < names.length; n++) {
          const fn = host[names[n]];
          if (typeof fn === 'function') {
            try {
              fn.call(host, arg);
              return true;
            } catch (_) {}
          }
        }
      }
      return false;
    }

    function parseBuffId(cmd) {
      const m = String(cmd || '').match(/-?\d+/);
      if (!m) return null;
      const id = Number(m[0]);
      return Number.isInteger(id) && id > 0 ? id : null;
    }

    function fireEnter(el) {
      for (let t = 0; t < 2; t++) {
        try {
          el.dispatchEvent(
            new KeyboardEvent(t === 0 ? 'keydown' : 'keyup', {
              key: 'Enter',
              code: 'Enter',
              keyCode: 13,
              which: 13,
              bubbles: true,
              cancelable: true,
            })
          );
        } catch (_) {}
      }
    }

    function guardFormNavigation(form) {
      if (!form || typeof form.addEventListener !== 'function') return;
      const guard = (evt) => {
        try {
          evt.preventDefault();
        } catch (_) {}
      };
      try {
        form.addEventListener('submit', guard, true);
      } catch (_) {
        return;
      }
      setTimeout(() => {
        try {
          form.removeEventListener('submit', guard, true);
        } catch (_) {}
      }, FORM_GUARD_MS);
    }

    function domChatSubmit(cmd) {
      const inputEl = document.querySelector(
        'input[type="text"][placeholder*="chat" i], ' +
          'input[type="text"][name*="chat" i], ' +
          'input[type="text"][id*="chat" i], ' +
          'input.chat-input, textarea[class*="chat" i], ' +
          '[contenteditable="true"][class*="chat" i]'
      );
      if (!inputEl) return false;

      try {
        inputEl.focus();

        if (inputEl.isContentEditable) {
          inputEl.textContent = cmd;
          try {
            inputEl.dispatchEvent(new InputEvent('input', { bubbles: true, data: cmd }));
          } catch (_) {
            inputEl.dispatchEvent(new Event('input', { bubbles: true }));
          }
        } else {
          setNativeValue(inputEl, cmd);
          inputEl.dispatchEvent(new Event('input', { bubbles: true }));
          inputEl.dispatchEvent(new Event('change', { bubbles: true }));
        }

        const form = inputEl.closest?.('form') || inputEl.form || null;
        if (form) {
          guardFormNavigation(form);
          if (typeof form.requestSubmit === 'function') {
            try {
              form.requestSubmit();
            } catch (_) {
              fireEnter(inputEl);
            }
          } else {
            fireEnter(inputEl);
          }
        } else {
          fireEnter(inputEl);
        }

        restoreGameFocus();
        return true;
      } catch (_) {
        restoreGameFocus();
        return false;
      }
    }

    const strategies = [
      {
        name: 'game.command',
        run: (ctx, cmd) =>
          callFirst(
            [ctx.game, ctx.net, ctx.session],
            [
              'command',
              'execCommand',
              'executeCommand',
              'processCommand',
              'handleCommand',
              'runCommand',
              'submitCommand',
            ],
            cmd
          ),
      },
      {
        name: 'game.chat',
        run: (ctx, cmd) =>
          callFirst(
            [ctx.game, ctx.game?.chat, ctx.net, ctx.session],
            ['sendChat', 'sendMessage', 'chat', 'send', 'submit', 'push'],
            cmd
          ),
      },
      {
        name: 'skills.cast',
        run: (ctx, cmd) => {
          const id = parseBuffId(cmd);
          if (id == null) return false;
          return callFirst(
            [ctx.game?.skills, ctx.game?.player, ctx.game, ctx.net],
            ['cast', 'castSkill', 'useSkill', 'activateSkill', 'applyBuff', 'buff'],
            id
          );
        },
      },
      {
        name: 'item.use',
        run: (ctx, cmd) => {
          const id = parseBuffId(cmd);
          if (id == null) return false;
          return callFirst(
            [ctx.game?.inventory, ctx.game, ctx.game?.player, ctx.net, ctx.session],
            ['useItem', 'consumeItem', 'useConsumable', 'activateItem'],
            id
          );
        },
      },
      {
        name: 'dom.chat',
        run: (ctx, cmd) => domChatSubmit(cmd),
      },
      {
        name: 'event.chat',
        run: (ctx, cmd) => {
          try {
            window.dispatchEvent(new CustomEvent('chat', { detail: { text: cmd, command: cmd } }));
            document.dispatchEvent(new CustomEvent('chat-message', { detail: { text: cmd } }));
            return true;
          } catch (_) {
            return false;
          }
        },
      },
      {
        name: 'packet.send',
        run: (ctx, cmd) => {
          if (packetOpcode == null) return false;
          const id = parseBuffId(cmd);
          if (id == null || !ctx.net) return false;
          const fn = ctx.net.send || ctx.net.sendPacket;
          if (typeof fn !== 'function') return false;
          try {
            fn.call(ctx.net, { op: packetOpcode, id });
            return true;
          } catch (_) {
            return false;
          }
        },
      },
    ];

    function buildCtx() {
      const net = getActiveNet();
      return { net, game: net?.game, session: probe.session };
    }

    function dispatch(cmd) {
      const text = sanitizeCommand(cmd);
      if (!text) return false;

      const ctx = buildCtx();
      if (!ctx.net || !isWorldReady(ctx.net)) {
        stats.failed += 1;
        return false;
      }

      const order = preferred
        ? [preferred].concat(strategies.filter((s) => s !== preferred))
        : strategies;

      for (let i = 0; i < order.length; i++) {
        const s = order[i];
        let ok = false;
        try {
          ok = Boolean(s.run(ctx, text));
        } catch (_) {
          stats.errors += 1;
        }
        if (ok) {
          if (preferred !== s) {
            preferred = s;
            stats.strategy = s.name;
            log('command router -> strategy:', s.name);
          }
          stats.sent += 1;
          return true;
        }
      }

      stats.failed += 1;
      return false;
    }

    function test(cmd) {
      const text = sanitizeCommand(cmd) || BUFF_COMMANDS[0];
      const ctx = buildCtx();
      const report = {};
      if (!ctx.net || !isWorldReady(ctx.net)) return { ready: false, report };

      for (let i = 0; i < strategies.length; i++) {
        const s = strategies[i];
        let ok = false;
        try {
          ok = Boolean(s.run(ctx, text));
        } catch (err) {
          report[s.name] = `error: ${errText(err)}`;
          continue;
        }
        report[s.name] = ok ? 'ok' : 'no';
      }
      return { ready: true, report };
    }

    return {
      dispatch,
      test,
      stats,
      strategies: strategies.map((s) => s.name),
      get preferred() {
        return preferred?.name ?? 'none';
      },
      setPacketOpcode(op) {
        packetOpcode = isValidOpcode(op) ? op : null;
        return packetOpcode;
      },
      reset() {
        preferred = null;
        stats.strategy = 'none';
      },
    };
  })();

  probe.cmd = commandRouter;

  // --------------------------------------------------------- 3b. Auto buff
  const buffContainerScratch = [];

  const autoBuff = (function () {
    let batchTimer = null;
    let isDispatchingBatch = false;
    let lastBatchTime = 0;
    let lastMapId = null;
    let lastHoldAt = 0;

    const stats = { batches: 0, commandsSent: 0, errors: 0, msg: 'idle' };

    function getBuffContainers(net) {
      const list = buffContainerScratch;
      list.length = 0;
      const game = net?.game;
      const player = game?.player;
      const skills = game?.skills;
      if (skills?.buffs) list.push(skills.buffs);
      if (player?.buffs) list.push(player.buffs);
      if (game?.buffs) list.push(game.buffs);
      if (net?.buffs) list.push(net.buffs);
      return list;
    }

    function setEntryUnlimited(entry, farExpiry) {
      if (!entry || typeof entry !== 'object') return;
      try {
        if (typeof entry.duration === 'number' && entry.duration !== UNLIMITED_MS) {
          entry.duration = UNLIMITED_MS;
        }
        if (typeof entry.remaining === 'number' && entry.remaining !== UNLIMITED_MS) {
          entry.remaining = UNLIMITED_MS;
        }
        if (typeof entry.timeLeft === 'number' && entry.timeLeft !== UNLIMITED_MS) {
          entry.timeLeft = UNLIMITED_MS;
        }
        if (typeof entry.expiresAt === 'number' && entry.expiresAt < farExpiry) {
          entry.expiresAt = farExpiry;
        }
        if (typeof entry.endTime === 'number' && entry.endTime < farExpiry) {
          entry.endTime = farExpiry;
        }
        if ('active' in entry && entry.active !== true) entry.active = true;
        if ('unlimited' in entry && entry.unlimited !== true) entry.unlimited = true;
      } catch (_) {}
    }

    function applyLocalDurationHold(net) {
      const farExpiry = Date.now() + UNLIMITED_MS;
      const containers = getBuffContainers(net);

      for (let c = 0; c < containers.length; c++) {
        const container = containers[c];
        try {
          if (typeof container.forEach === 'function') {
            container.forEach((entry) => setEntryUnlimited(entry, farExpiry));
          } else if (typeof container === 'object') {
            const keys = Object.keys(container);
            for (let k = 0; k < keys.length; k++) {
              setEntryUnlimited(container[keys[k]], farExpiry);
            }
          }
        } catch (_) {}
      }

      const game = net?.game;
      const player = game?.player;
      for (let i = 0; i < BUFF_IDS.length; i++) {
        const id = BUFF_IDS[i];
        try {
          if (typeof game?.setBuffDuration === 'function') game.setBuffDuration(id, UNLIMITED_MS);
          if (typeof player?.setBuffDuration === 'function') {
            player.setBuffDuration(id, UNLIMITED_MS);
          }
        } catch (_) {}
      }
    }

    function clearBuffDurationState(net) {
      if (!net) return;
      const game = net.game;
      const player = game?.player;
      const skills = game?.skills;
      const hosts = [skills, player, game, net];
      const clearAll = ['clearBuffs', 'removeAllBuffs', 'resetBuffs'];
      const clearOne = ['removeBuff', 'cancelBuff', 'clearBuff'];

      for (let h = 0; h < hosts.length; h++) {
        const host = hosts[h];
        if (!host) continue;
        for (let m = 0; m < clearAll.length; m++) {
          if (typeof host[clearAll[m]] === 'function') {
            try {
              host[clearAll[m]]();
            } catch (_) {}
          }
        }
        for (let i = 0; i < BUFF_IDS.length; i++) {
          for (let r = 0; r < clearOne.length; r++) {
            if (typeof host[clearOne[r]] === 'function') {
              try {
                host[clearOne[r]](BUFF_IDS[i]);
              } catch (_) {}
            }
          }
        }
      }

      const containers = getBuffContainers(net);
      for (let c = 0; c < containers.length; c++) {
        const container = containers[c];
        try {
          if (typeof container.clear === 'function') container.clear();
          else if (Array.isArray(container)) container.length = 0;
          else if (typeof container === 'object') {
            const keys = Object.keys(container);
            for (let k = 0; k < keys.length; k++) delete container[keys[k]];
          }
        } catch (_) {}
      }
    }

    function clearBatchTimer() {
      if (batchTimer != null) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      isDispatchingBatch = false;
    }

    function runBuffBatch(force = false) {
      try {
        if (!force && !cfg.autoBuff) return false;
        if (isDispatchingBatch) return false;

        const session = probe.session;
        const net = getActiveNet();
        if (!session || !isWorldReady(net)) return false;

        const now = performance.now();
        if (!force && now - lastBatchTime < cfg.autoBuffCooldownMs) {
          applyLocalDurationHold(net);
          return false;
        }

        const queue =
          Array.isArray(cfg.buffCommands) && cfg.buffCommands.length > 0
            ? cfg.buffCommands.slice()
            : BUFF_COMMANDS.slice();

        clearBatchTimer();
        isDispatchingBatch = true;
        lastBatchTime = now;
        stats.batches += 1;

        let index = 0;
        let sentCount = 0;

        const finishBatch = (activeNet) => {
          applyLocalDurationHold(activeNet);
          clearBatchTimer();
          stats.msg = `Auto Buff ON: sent ${sentCount}/${queue.length} (local hold)`;
          probe.hud?.markDirty?.();
        };

        const stepNext = () => {
          try {
            if (!cfg.autoBuff && !force) {
              clearBatchTimer();
              return;
            }

            const activeNet = getActiveNet();
            if (!probe.session || !isWorldReady(activeNet)) {
              clearBatchTimer();
              return;
            }

            if (index >= queue.length) {
              finishBatch(activeNet);
              return;
            }

            const cmd = queue[index++];
            const ok = commandRouter.dispatch(cmd);

            if (ok) {
              sentCount += 1;
              stats.commandsSent += 1;
              stats.msg = `Auto Buff (${index}/${queue.length}): ${cmd}`;
            } else {
              stats.msg = `Auto Buff: no command path (${cmd})`;
            }

            if (index < queue.length) {
              batchTimer = setTimeout(stepNext, jitter(BUFF_BATCH_STEP_MS, 0.3));
            } else {
              finishBatch(activeNet);
            }
          } catch (innerErr) {
            clearBatchTimer();
            stats.errors += 1;
            stats.msg = `Auto Buff error: ${errText(innerErr)}`;
            probe.hud?.markDirty?.();
          }
        };

        stepNext();
        return true;
      } catch (err) {
        clearBatchTimer();
        stats.errors += 1;
        stats.msg = `Auto Buff error: ${errText(err)}`;
        return false;
      }
    }

    function tick() {
      if (!cfg.autoBuff) return;
      const net = getActiveNet();
      if (!isWorldReady(net)) return;

      const mapId = net.game?.mapId ?? null;
      const changedMap = lastMapId != null && mapId != null && mapId !== lastMapId;
      lastMapId = mapId;

      if (changedMap) {
        runBuffBatch(true);
        return;
      }

      const now = performance.now();
      if (now - lastHoldAt >= 900) {
        lastHoldAt = now;
        applyLocalDurationHold(net);
      }

      if (!isDispatchingBatch && now - lastBatchTime >= cfg.autoBuffCooldownMs) {
        runBuffBatch(false);
      }
    }

    const runner = createIntervalRunner(tick);

    function stop() {
      runner.stop();
      clearBatchTimer();
      clearBuffDurationState(getActiveNet());
      stats.msg = 'Auto Buff off (cleared)';
    }

    function sync(options = {}) {
      const { forceCast = false } = options;

      if (cfg.autoBuff) {
        if (forceCast) lastBatchTime = 0;
        lastMapId = getActiveNet()?.game?.mapId ?? null;
        if (!runner.isActive()) {
          runner.start(400);
          stats.msg = 'Auto Buff armed (local hold)';
        }
        if (forceCast) runBuffBatch(true);
        return;
      }

      if (runner.isActive() || batchTimer != null) {
        stop();
      } else if (stats.msg !== 'Auto Buff off') {
        stats.msg = 'Auto Buff off';
      }
    }

    function setEnabled(enabled) {
      updateCfg({ autoBuff: Boolean(enabled) });
      sync({ forceCast: Boolean(enabled) });
      probe.hud?.markDirty?.();
      return cfg.autoBuff;
    }

    return {
      st: stats,
      isRunning: () => runner.isActive() || batchTimer != null,
      setEnabled,
      sync,
      stop,
      castNow: () => {
        const ok = runBuffBatch(true);
        probe.hud?.markDirty?.();
        return ok;
      },
      testCommand: (cmd) => commandRouter.test(cmd),
    };
  })();

  probe.buff = autoBuff;

  // -------------------------------------------------- 4. Server packet layer
  let lastPacketRef = null;
  let lastPacketOpcode = -1;
  let lastPacketAt = 0;

  function isDuplicatePacket(p, opcode) {
    if (!p || typeof p !== 'object') return false;
    const now = performance.now();
    if (p === lastPacketRef && opcode === lastPacketOpcode && now - lastPacketAt < PACKET_DEDUPE_MS) {
      return true;
    }
    lastPacketRef = p;
    lastPacketOpcode = opcode;
    lastPacketAt = now;
    return false;
  }

  function asByteView(view) {
    if (!view) return null;
    if (view instanceof Uint8Array) return view;
    if (ArrayBuffer.isView(view)) {
      try {
        return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  const packetInfo = { bytes: null, len: 0, opcode: null };
  const HEADER_OFFSETS = [0, 2, 4];

  function fillPacketBytes(packet, out) {
    out.bytes = null;
    out.len = 0;
    if (!packet) return null;

    if (ArrayBuffer.isView(packet)) {
      const bytes = asByteView(packet);
      if (!bytes) return null;
      out.bytes = bytes;
      out.len = bytes.byteLength;
      return bytes;
    }

    if (packet instanceof ArrayBuffer) {
      const bytes = new Uint8Array(packet);
      out.bytes = bytes;
      out.len = bytes.byteLength;
      return bytes;
    }

    const buf = packet.buf;
    if (!buf) return null;
    const bytes = asByteView(buf) ?? (buf instanceof ArrayBuffer ? new Uint8Array(buf) : null);
    if (!bytes) return null;
    const rawLen = typeof packet.len === 'number' ? packet.len : bytes.length;
    out.bytes = bytes;
    out.len = Math.max(0, Math.min(rawLen, bytes.length));
    return bytes;
  }

  function inspectOutgoing(packet, rest) {
    packetInfo.bytes = null;
    packetInfo.len = 0;
    packetInfo.opcode = null;

    if (typeof packet === 'number' && Number.isFinite(packet)) {
      packetInfo.opcode = packet & 0xffff;
      return packetInfo;
    }

    const bytes = fillPacketBytes(packet, packetInfo);
    const len = packetInfo.len;

    if (bytes && len >= 2) {
      let opcode = null;
      for (let i = 0; i < HEADER_OFFSETS.length; i++) {
        const off = HEADER_OFFSETS[i];
        if (off + 2 > len) break;
        const op = bytes[off] | (bytes[off + 1] << 8);
        if (KNOWN_OPCODES.has(op)) {
          opcode = op;
          break;
        }
      }
      packetInfo.opcode = opcode == null ? bytes[0] | (bytes[1] << 8) : opcode;
    }

    if (packetInfo.opcode == null && rest) {
      for (let i = 0; i < rest.length; i++) {
        if (typeof rest[i] === 'number' && Number.isFinite(rest[i])) {
          packetInfo.opcode = rest[i] & 0xffff;
          break;
        }
      }
    }

    return packetInfo;
  }

  const damageMultiplier = (function () {
    const stats = { boosted: 0, skippedClosed: 0, errors: 0, verified: 0, rejected: 0 };
    let dryRun = false;

    function scanBlock(view, len, maxTargets, hitCount, strict) {
      const blockSize = PKT_BASE_BLOCK_BYTES + PKT_HIT_BYTES * hitCount;
      if (len < PKT_MIN_OFFSET + blockSize) return null;

      for (let off = PKT_MIN_OFFSET; off <= PKT_MAX_OFFSET; off++) {
        if (off + blockSize > len) break;
        let blocks = 0;
        let valid = false;
        let sawDamage = false;

        for (let i = 0; i < maxTargets; i++) {
          const pos = off + i * blockSize;
          if (pos + blockSize > len) break;

          const oid = view.getInt32(pos, true);
          const delay = view.getInt16(pos + 16, true);

          if (!oid && !delay) {
            valid = true;
            break;
          }

          if (oid <= 0 || delay < 0 || delay > PKT_MAX_DELAY_MS) {
            valid = false;
            break;
          }

          if (strict) {
            const x1 = view.getInt16(pos + 8, true);
            const y1 = view.getInt16(pos + 10, true);
            const x2 = view.getInt16(pos + 12, true);
            const y2 = view.getInt16(pos + 14, true);
            if (x1 !== x2 || y1 !== y2) {
              valid = false;
              break;
            }
          }

          for (let h = 0; h < hitCount; h++) {
            const dmg = view.getInt32(pos + PKT_DMG_REL_OFFSET + PKT_HIT_BYTES * h, true);
            if (dmg > 0 && dmg <= PKT_DMG_MAX) sawDamage = true;
          }

          blocks += 1;
          valid = true;
        }

        if (valid && blocks > 0 && sawDamage) return { offset: off, blocks };
      }

      return null;
    }

    function findBlockOffset(view, len, maxTargets, hitCount) {
      return (
        scanBlock(view, len, maxTargets, hitCount, true) ||
        scanBlock(view, len, maxTargets, hitCount, false)
      );
    }

    function applyMultiplier(bytes, len, multiplier) {
      if (!bytes || !bytes.buffer || !isFiniteNum(multiplier) || multiplier <= 0) {
        stats.errors += 1;
        return false;
      }

      const buffer = bytes.buffer;
      const bufferOk =
        buffer instanceof ArrayBuffer ||
        (typeof SharedArrayBuffer !== 'undefined' && buffer instanceof SharedArrayBuffer);

      if (!bufferOk) {
        stats.errors += 1;
        return false;
      }

      const available = Math.max(0, buffer.byteLength - bytes.byteOffset);
      const safeLen = Math.min(Math.floor(len), bytes.byteLength, available);
      if (safeLen < PKT_MIN_OFFSET + PKT_BASE_BLOCK_BYTES) {
        stats.rejected += 1;
        return false;
      }

      let view;
      try {
        view = new DataView(buffer, bytes.byteOffset, safeLen);
      } catch (_) {
        stats.errors += 1;
        return false;
      }

      const header = bytes[3] ?? 0;
      const maxTargets = header >> 4;
      const hitCount = header & 15;

      if (maxTargets <= 0 || hitCount <= 0) return false;
      if (maxTargets > PKT_MAX_TARGETS || hitCount > PKT_MAX_HITS) {
        stats.rejected += 1;
        return false;
      }

      const blockSize = PKT_BASE_BLOCK_BYTES + PKT_HIT_BYTES * hitCount;
      if (PKT_MIN_OFFSET + blockSize > safeLen) {
        stats.rejected += 1;
        return false;
      }

      const located = findBlockOffset(view, safeLen, maxTargets, hitCount);
      if (!located) {
        stats.rejected += 1;
        return false;
      }

      if (dryRun) {
        stats.verified += located.blocks;
        return false;
      }

      let mutated = false;

      for (let i = 0; i < located.blocks; i++) {
        for (let h = 0; h < hitCount; h++) {
          const addr = located.offset + i * blockSize + PKT_DMG_REL_OFFSET + PKT_HIT_BYTES * h;
          if (addr + 4 > safeLen) break;

          const currentDmg = view.getInt32(addr, true);
          if (currentDmg > 0 && currentDmg <= PKT_DMG_MAX) {
            const scaled = Math.min(PKT_DMG_MAX, Math.max(1, Math.round(currentDmg * multiplier)));
            if (scaled === currentDmg) continue;

            view.setInt32(addr, scaled, true);
            mutated = true;

            if (view.getInt32(addr, true) === scaled) stats.verified += 1;
            else stats.errors += 1;
          }
        }
      }

      if (mutated) stats.boosted += 1;
      return mutated;
    }

    function handleOutgoing(opcode, bytes, len) {
      if (!ATTACK_OPCODES.has(opcode)) return;
      const net = getActiveNet();
      const mul = cfg.dmgMul;
      if (!cfg.dmgEnabled || !net || !isFiniteNum(mul) || mul <= 0 || mul === 1) return;
      if (net.closed) {
        stats.skippedClosed += 1;
        return;
      }
      try {
        applyMultiplier(bytes, len, mul);
      } catch (_) {
        stats.errors += 1;
      }
    }

    return {
      st: stats,
      handleOutgoing,
      setDryRun(value) {
        dryRun = Boolean(value);
        return dryRun;
      },
      setMultiplier(value) {
        updateCfg({ dmgMul: value });
        return cfg.dmgMul;
      },
      resetStats() {
        stats.boosted = 0;
        stats.skippedClosed = 0;
        stats.errors = 0;
        stats.verified = 0;
        stats.rejected = 0;
      },
    };
  })();

  probe.dmg = damageMultiplier;

  const godMode = (function () {
    const stats = { suppressed: 0, healed: 0, errors: 0, serverHeals: 0 };
    const healRunner = createIntervalRunner(tick);
    const healHosts = new Array(6).fill(null);
    const HEAL_ATTEMPTS = [
      ['heal', 0],
      ['heal', 1],
      ['setHp', 0],
      ['setHp', 1],
    ];
    let lastServerHeal = 0;

    function shouldDropOutgoing(opcode) {
      if (!cfg.godMode || !SUPPRESSED_OPCODES.has(opcode)) return false;
      const net = getActiveNet();
      if (!net || !isWorldReady(net)) return false;
      stats.suppressed += 1;
      return true;
    }

    function tick() {
      try {
        const net = getActiveNet();
        const game = net?.game;
        if (!cfg.godMode || !game || !isWorldReady(net)) return;

        const player = game.player;
        healHosts[0] = game;
        healHosts[1] = player;
        healHosts[2] = game.stats;
        healHosts[3] = player?.stats;
        healHosts[4] = game.vitals;
        healHosts[5] = player?.vitals;

        let maxHp = null;
        let curHost = null;
        let curVal = null;

        for (let i = 0; i < healHosts.length; i++) {
          const host = healHosts[i];
          if (!host) continue;
          if (maxHp === null) maxHp = firstNumericStat(host, HP_MAX_KEYS);
          if (curHost === null) {
            for (let k = 0; k < HP_CUR_KEYS.length; k++) {
              const value = resolveStat(host, HP_CUR_KEYS[k]);
              if (isFiniteNum(value)) {
                curHost = host;
                curVal = value;
                break;
              }
            }
          }
          if (maxHp !== null && curHost !== null) break;
        }

        if (!curHost || !isFiniteNum(maxHp) || maxHp <= 0 || curVal >= maxHp) return;

        let wrote = false;
        for (let k = 0; k < HP_CUR_KEYS.length; k++) {
          const key = HP_CUR_KEYS[k];
          if (!isFiniteNum(resolveStat(curHost, key))) continue;
          try {
            curHost[key] = maxHp;
            wrote = true;
          } catch (_) {}
        }
        if (wrote) stats.healed += 1;

        const now = performance.now();
        if (now - lastServerHeal >= GOD_SERVER_HEAL_MS) {
          lastServerHeal = now;
          for (let i = 0; i < HEAL_ATTEMPTS.length; i++) {
            const fnName = HEAL_ATTEMPTS[i][0];
            const obj = healHosts[HEAL_ATTEMPTS[i][1]];
            if (typeof obj?.[fnName] === 'function') {
              try {
                obj[fnName](maxHp);
                stats.serverHeals += 1;
                break;
              } catch (_) {}
            }
          }
        }
      } catch (_) {
        stats.errors += 1;
      }
    }

    function setEnabled(enabled) {
      updateCfg({ godMode: Boolean(enabled) });
      if (cfg.godMode) healRunner.start(GOD_HEAL_INTERVAL_MS);
      else healRunner.stop();
      probe.hud?.markDirty?.();
      return cfg.godMode;
    }

    return {
      st: stats,
      shouldDropOutgoing,
      setEnabled,
      healNow() {
        tick();
        return stats.healed;
      },
    };
  })();

  probe.god = godMode;

  const SEND_METHODS = ['send', 'sendPacket', 'sendData', 'write', 'dispatch'];

  const wrappedFns = new WeakSet();
  const retryingChannels = new WeakSet();
  const channelWraps = new WeakMap();
  let wsWrappedFn = null;
  let wsLogged = false;

  function isHookIntact(channel) {
    const map = channelWraps.get(channel);
    if (!map || map.size === 0) return false;
    let intact = true;
    map.forEach((fn, name) => {
      if (channel[name] !== fn) intact = false;
    });
    return intact;
  }

  const isChannelHooked = (channel) => {
    try {
      return Boolean(channel && isHookIntact(channel));
    } catch (_) {
      return false;
    }
  };

  function markHidden(target, key, value) {
    try {
      Object.defineProperty(target, key, {
        value,
        writable: true,
        configurable: true,
        enumerable: false,
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  function stealthWrap(original, wrapper) {
    try {
      if (original.name) {
        Object.defineProperty(wrapper, 'name', { value: original.name, configurable: true });
      }
      Object.defineProperty(wrapper, 'length', { value: original.length, configurable: true });
    } catch (_) {}
    try {
      const source = Function.prototype.toString.call(original);
      wrapper.toString = () => source;
    } catch (_) {}
    return wrapper;
  }

  function processOutgoing(packet, rest) {
    const info = inspectOutgoing(packet, rest);
    if (info.opcode == null) return false;
    if (godMode.shouldDropOutgoing(info.opcode)) return true;
    if (info.bytes && info.len >= 2 && !isDuplicatePacket(packet, info.opcode)) {
      damageMultiplier.handleOutgoing(info.opcode, info.bytes, info.len);
    }
    return false;
  }

  function installChannelHook(channel) {
    if (!channel) return false;
    if (isChannelHooked(channel)) return true;

    let map = channelWraps.get(channel);
    if (!map) {
      map = new Map();
      channelWraps.set(channel, map);
    }

    for (let i = 0; i < SEND_METHODS.length; i++) {
      const name = SEND_METHODS[i];
      const original = channel[name];
      if (typeof original !== 'function') continue;

      if (wrappedFns.has(original)) {
        map.set(name, original);
        continue;
      }

      const wrapped = function (packet, ...rest) {
        try {
          if (processOutgoing(packet, rest)) return true;
        } catch (_) {}

        return original.apply(this, [packet, ...rest]);
      };

      stealthWrap(original, wrapped);
      wrappedFns.add(wrapped);

      try {
        channel[name] = wrapped;
        map.set(name, wrapped);
      } catch (_) {}
    }

    if (map.size === 0) {
      channelWraps.delete(channel);
      return false;
    }

    markHidden(channel, '__trainerHooked', true);
    return true;
  }

  function ensureChannelHook(channel) {
    if (!channel) return false;
    if (isChannelHooked(channel)) return true;
    if (installChannelHook(channel)) return true;
    if (retryingChannels.has(channel)) return false;

    retryingChannels.add(channel);
    let attempt = 0;

    const retry = () => {
      attempt += 1;
      if (!probe.session || isChannelHooked(channel) || attempt > HOOK_MAX_RETRIES) {
        retryingChannels.delete(channel);
        if (!isChannelHooked(channel)) installWebSocketFallback();
        return;
      }
      if (installChannelHook(channel)) {
        retryingChannels.delete(channel);
        return;
      }
      setTimeout(retry, HOOK_RETRY_MS);
    };

    setTimeout(retry, HOOK_RETRY_MS);
    return false;
  }

  let wsHookInstalled = false;

  function installWebSocketFallback() {
    const proto = typeof WebSocket !== 'undefined' ? WebSocket.prototype : null;
    if (!proto || typeof proto.send !== 'function') return false;

    if (wsHookInstalled && wsWrappedFn) {
      if (proto.send === wsWrappedFn) return false;
      wsHookInstalled = false;
    }

    if (wrappedFns.has(proto.send)) {
      wsWrappedFn = proto.send;
      wsHookInstalled = true;
      return false;
    }

    const original = proto.send;

    const wrapped = function (data) {
      try {
        if (processOutgoing(data, [])) return;
      } catch (_) {}

      return original.apply(this, arguments);
    };

    stealthWrap(original, wrapped);
    wrappedFns.add(wrapped);

    try {
      proto.send = wrapped;
    } catch (_) {
      return false;
    }

    wsWrappedFn = wrapped;
    wsHookInstalled = true;

    if (!wsLogged) {
      wsLogged = true;
      log('WebSocket fallback hook installed.');
    }
    return true;
  }

  probe.installWsFallback = installWebSocketFallback;

  setTimeout(() => {
    if (!isChannelHooked(probe.channel)) installWebSocketFallback();
  }, WS_FALLBACK_DELAY_MS);

  setInterval(() => {
    try {
      const channel = probe.channel;
      if (channel && !isHookIntact(channel)) {
        channelWraps.delete(channel);
        installChannelHook(channel);
      }
      const proto = typeof WebSocket !== 'undefined' ? WebSocket.prototype : null;
      if (
        proto &&
        typeof proto.send === 'function' &&
        proto.send !== wsWrappedFn &&
        !wrappedFns.has(proto.send)
      ) {
        wsHookInstalled = false;
        installWebSocketFallback();
      }
    } catch (_) {}
  }, WATCHDOG_MS);

  // ------------------------------------------------------ 5. Session capture
  const handleChannelHook = (channel, session) => {
    try {
      if (!channel) return;
      probe.channel = channel;

      if (session) {
        probe.session = session;
        if (session.net) {
          const idx = probe.sessions.indexOf(session);
          if (idx !== -1) probe.sessions.splice(idx, 1);
          probe.sessions.push(session);
          while (probe.sessions.length > MAX_TRACKED_SESSIONS) probe.sessions.shift();
        }
      }

      log('channel attached | phase:', session?.phase ?? 'unknown');
      if (!ensureChannelHook(channel)) installWebSocketFallback();
    } catch (err) {
      warnOnce('channel-hook', 'hook error:', err);
    }
  };

  probe.net = {
    attach: (channel, session) => handleChannelHook(channel, session),
    get active() {
      return getActiveNet();
    },
  };

  try {
    const existingDesc = Object.getOwnPropertyDescriptor(Object.prototype, 'channelHooks');
    if (!existingDesc) {
      const sharedFallbackHooks = [handleChannelHook];

      Object.defineProperty(Object.prototype, 'channelHooks', {
        configurable: true,
        enumerable: false,
        get() {
          return sharedFallbackHooks;
        },
        set(value) {
          let hooksArray = value;
          try {
            if (Array.isArray(value)) {
              if (!value.includes(handleChannelHook)) value.unshift(handleChannelHook);
            } else if (typeof value === 'function') {
              hooksArray = [handleChannelHook, value];
            } else if (value == null) {
              hooksArray = [handleChannelHook];
            }
          } catch (_) {}

          markHidden(this, 'channelHooks', hooksArray);
        },
      });
    }
  } catch (err) {
    warnOnce('proto-guard', 'prototype hook guard skipped:', err);
  }

  // ------------------------------------------------------ 5a. Combat overdrive
  const combat = (function () {
    const ATTACK_SPEED = 1.5;
    const TP_SPEED = 1.5;
    const SWEEP_SPEED = 1.6;
    const CHANNEL_SPEED = 1.6;

    const clampInt = (v, lo, hi) => {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n)) return lo;
      return n < lo ? lo : n > hi ? hi : n;
    };

    const attackInterval = () => clampInt(jitter(cfg.attackEveryMs / ATTACK_SPEED), 15, 5000);
    const manaInterval = () => clampInt(jitter(cfg.manaEveryMs / ATTACK_SPEED), 20, 5000);

    const isHidden = () => {
      try {
        return Boolean(document.hidden);
      } catch (_) {
        return false;
      }
    };

    const tickInterval = () => {
      const base = cfg.fastMapSweep
        ? clampInt(cfg.tickMs, 15, 60)
        : clampInt(cfg.tickMs / SWEEP_SPEED, 15, 2000);
      return isHidden() ? Math.max(base, HIDDEN_SWEEP_FLOOR_MS) : base;
    };

    const tpMinMs = () => clampInt(jitter(cfg.tpMinMs / TP_SPEED), 15, 5000);
    const stuckMs = () => clampInt(cfg.stuckMs / CHANNEL_SPEED, 500, 120000);

    return {
      attackInterval,
      manaInterval,
      tickInterval,
      tpMinMs,
      stuckMs,
      attackSpeed: ATTACK_SPEED,
      tpSpeed: TP_SPEED,
    };
  })();

  probe.combat = combat;

  // ----------------------------------------------------------- 6. Auto mana
  const autoMana = createKeySpamController({
    configKey: 'autoMana',
    countKey: 'presses',
    labelPrefix: 'AutoMana',
    getIntervalMs: () => combat.manaInterval(),
    getHoldMs: () => cfg.manaHoldMs,
    getScanCode: () => cfg.manaScan,
    getKeySpec: () => resolveScanKeySpec(cfg.manaScan, KEY_SPECS.shift),
    getRunnerIntervalMs: () => Math.max(15, Math.floor(combat.manaInterval() / 2)),
    shouldTrigger: (net, stats) => {
      const ratio = readManaRatio(net);
      const pctLabel = Math.round(cfg.manaThresholdPct * 100);

      if (ratio === null) {
        stats.lastPct = null;
        return { ok: false, msg: 'AutoMana: MP stat unavailable' };
      }

      stats.lastPct = Math.round(ratio * 100);
      if (ratio > cfg.manaThresholdPct) {
        return { ok: false, msg: `AutoMana: MP ${stats.lastPct}% (> ${pctLabel}%)` };
      }
      return { ok: true, activeMsg: `AutoMana: potion (${stats.lastPct}% MP)` };
    },
  });

  probe.mana = autoMana;

  // ------------------------------------------------- 7. Auto attack (TP-synced)
  const autoAttack = createKeySpamController({
    configKey: 'autoAttack',
    countKey: 'attacks',
    labelPrefix: 'AutoAttack',
    getIntervalMs: () => combat.attackInterval(),
    getHoldMs: () => cfg.attackHoldMs,
    getScanCode: () => cfg.attackScan,
    getKeySpec: () => resolveScanKeySpec(cfg.attackScan, KEY_SPECS.ctrl),
    getRunnerIntervalMs: () => Math.max(15, Math.floor(combat.attackInterval() / 2)),
    shouldTrigger: () => {
      if (!cfg.autoTp) return { ok: true, activeMsg: 'AutoAttack: attacking' };

      const state = probe.bot?.targetState?.();
      if (!state || !state.alive) return { ok: false, msg: 'AutoAttack: waiting for lock' };
      if (!state.inRange) return { ok: false, msg: 'AutoAttack: closing on target' };

      return { ok: true, activeMsg: `AutoAttack: hitting ${state.oid}` };
    },
  });

  probe.attack = autoAttack;

  // ------------------------------------------------------ 8. Channel switcher
  const channelSwitcher = (function () {
    let anchor = null;
    let lastSwitchTime = 0;
    let lastMapId = null;
    let pendingVerify = null;
    const stats = { switches: 0, failed: 0, msg: 'idle' };

    const toChannelNum = (val) => {
      if (typeof val === 'number' && isFiniteNum(val)) return val;
      if (typeof val === 'string' && /^\d+$/.test(val.trim())) return Number(val.trim());
      return null;
    };

    function getCurrentChannelId(session, net, game) {
      const candidates = [
        game?.channelId,
        game?.channel,
        net?.channelId,
        net?.channel,
        session?.channelId,
        session?.channel,
      ];
      for (let i = 0; i < candidates.length; i++) {
        const num = toChannelNum(candidates[i]);
        if (num !== null) return num;
      }
      return null;
    }

    function getAvailableChannels(session, net, game) {
      const lists = [
        game?.channels,
        game?.channelList,
        net?.channels,
        net?.channelList,
        session?.channels,
      ];
      for (let l = 0; l < lists.length; l++) {
        const list = lists[l];
        if (!Array.isArray(list) || list.length === 0) continue;
        const parsed = [];
        for (let i = 0; i < list.length; i++) {
          const entry = list[i];
          const num =
            entry && typeof entry === 'object'
              ? toChannelNum(entry.id ?? entry.channelId ?? entry.channel)
              : toChannelNum(entry);
          if (num !== null) parsed.push(num);
        }
        if (parsed.length > 0) return parsed;
      }
      return [1, 2, 3, 4, 5, 6];
    }

    function invokeChannelChange(session, net, game, targetChannel) {
      const targets = [
        [game, 'changeChannel'],
        [game, 'switchChannel'],
        [game, 'setChannel'],
        [net, 'changeChannel'],
        [net, 'switchChannel'],
        [net, 'setChannel'],
        [session, 'changeChannel'],
        [session, 'switchChannel'],
      ];
      for (let i = 0; i < targets.length; i++) {
        const obj = targets[i][0];
        const fnName = targets[i][1];
        if (typeof obj?.[fnName] === 'function') {
          try {
            obj[fnName](targetChannel);
            return true;
          } catch (_) {}
          try {
            obj[fnName]({ channel: targetChannel });
            return true;
          } catch (_) {}
        }
      }

      const selectEl = document.querySelector('select[name*="channel" i], select[id*="channel" i]');
      if (selectEl?.options?.length > 1) {
        const opts = Array.from(selectEl.options);
        const nextOpt =
          opts.find((o) => Number(o.value) === targetChannel) ||
          opts[(selectEl.selectedIndex + 1) % opts.length];
        if (nextOpt) {
          selectEl.value = nextOpt.value;
          selectEl.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
      }

      return false;
    }

    function isOutOfMap(net, player, vc) {
      if (!isFiniteNum(vc.x) || !isFiniteNum(vc.y)) return false;
      const bounds = getMapBounds(net, player);
      if (!bounds) return false;
      return (
        vc.x < bounds.minX - 150 ||
        vc.x > bounds.maxX + 150 ||
        vc.y < bounds.minY - 250 ||
        vc.y > bounds.maxY + 250
      );
    }

    function switchToNextChannel(reason) {
      const session = probe.session;
      const net = getActiveNet();
      if (!session || !net?.game) return false;

      const now = performance.now();
      if (now - lastSwitchTime < cfg.channelSwitchCooldownMs) return false;

      const currentCh = getCurrentChannelId(session, net, net.game);
      const candidates = getAvailableChannels(session, net, net.game).filter((ch) => ch !== currentCh);
      const nextCh =
        candidates.length > 0
          ? candidates[stats.switches % candidates.length]
          : (typeof currentCh === 'number' ? currentCh : 1) + 1;

      const ok = invokeChannelChange(session, net, net.game, nextCh);
      lastSwitchTime = now;
      anchor = null;

      if (ok) {
        stats.switches += 1;
        pendingVerify = { target: nextCh, previous: currentCh, at: now };
        stats.msg = `Ch -> ${nextCh} (${reason})`;
        probe.bot?.resetTarget?.();
        return true;
      }

      stats.failed += 1;
      stats.msg = `Ch switch failed (${reason})`;
      return false;
    }

    function verifyPendingSwitch(net, game, now) {
      if (!pendingVerify) return;
      if (now - pendingVerify.at < CHANNEL_VERIFY_MS) return;

      const current = getCurrentChannelId(probe.session, net, game);
      if (current !== null && current === pendingVerify.target) {
        stats.msg = `Ch verified -> ${current}`;
      } else if (current !== null && current === pendingVerify.previous) {
        stats.failed += 1;
        stats.msg = `Ch verify failed (still ${current})`;
      } else {
        stats.msg = `Ch verify unknown (want ${pendingVerify.target}, got ${current})`;
      }
      pendingVerify = null;
      anchor = null;
    }

    function tick() {
      if (!cfg.autoChannelSwitch) return;
      try {
        const net = getActiveNet();
        const player = getPlayer(net);
        const vc = player?.vc;
        const now = performance.now();

        if (!probe.session || !isWorldReady(net) || !player || !vc) {
          anchor = null;
          return;
        }

        const game = net.game;
        verifyPendingSwitch(net, game, now);

        if (game.mapId != null && game.mapId !== lastMapId) {
          lastMapId = game.mapId;
          anchor = null;
          pendingVerify = null;
        }

        if (player.state === 'rope' || hasLowHp(net)) {
          anchor = null;
          return;
        }

        if (isOutOfMap(net, player, vc)) {
          switchToNextChannel('off-map');
          return;
        }

        if (!anchor || !isFiniteNum(anchor.x) || !isFiniteNum(anchor.y)) {
          anchor = { x: vc.x, y: vc.y, since: now };
          return;
        }

        if (Math.hypot(vc.x - anchor.x, vc.y - anchor.y) > cfg.stuckRadiusPx) {
          anchor.x = vc.x;
          anchor.y = vc.y;
          anchor.since = now;
          return;
        }

        if (now - anchor.since >= combat.stuckMs()) {
          switchToNextChannel('stuck');
        }
      } catch (_) {}
    }

    const runner = createIntervalRunner(tick);
    const base = createFeatureController({
      configKey: 'autoChannelSwitch',
      runner,
      stats,
      armedMsg: 'ChWatch armed',
      offMsg: 'ChWatch off',
      getIntervalMs: () => Math.max(60, combat.tickInterval() * 2),
      onStart: () => {
        anchor = null;
        runner.start(Math.max(60, combat.tickInterval() * 2));
      },
      onStop: () => {
        anchor = null;
        pendingVerify = null;
      },
    });

    return { ...base, switchNow: (reason = 'manual') => switchToNextChannel(reason) };
  })();

  probe.ch = channelSwitcher;

  // ------------------------------------ 9. Persistent-lock lowest-HP auto-TP
  const bot = (function () {
    let targetOid = null;
    let targetLockSince = 0;
    let targetCenterX = 0;
    let targetCenterY = 0;
    let targetAlive = false;
    let currentMapId = null;
    let lastTpTime = 0;
    let evalCount = 0;

    let evalVc = null;
    let evalLockedNode = null;
    let evalBest = null;

    const recentlyVisited = new Map();
    const nodePool = [];
    let nodeCount = 0;

    const status = {
      msg: 'idle',
      kills: 0,
      tps: 0,
      mobs: 0,
      clusterSize: 0,
      priorityHits: 0,
      skipped: 0,
      targetHp: null,
      targetRatio: null,
      targetOid: null,
    };

    const result = { target: null, lockedAlive: false, clusterCount: 0, dir: 1, aliveCount: 0 };
    const targetStateOut = { oid: null, alive: false, inRange: false };

    const MOB_HOSTS = [null, null, null, null, null];

    const acquireNode = () => {
      let node = nodePool[nodeCount];
      if (node === undefined) {
        node = { mob: null, x: 0, y: 0, dist2: 0, hp: null, ratio: null };
        nodePool[nodeCount] = node;
      }
      nodeCount += 1;
      return node;
    };

    function pruneVisited(now) {
      for (const [oid, ts] of recentlyVisited.entries()) {
        if (now - ts > RECENT_VISIT_TTL_MS) recentlyVisited.delete(oid);
      }
      while (recentlyVisited.size > MAX_VISITED_ENTRIES) {
        recentlyVisited.delete(recentlyVisited.keys().next().value);
      }
    }

    function recordVisited(oid, now) {
      if (recentlyVisited.has(oid)) recentlyVisited.delete(oid);
      recentlyVisited.set(oid, now);
    }

    // Single source of truth for mob HP: direct fields, then host probing,
    // then percentage fallback. Returns a fresh { hp, ratio } pair.
    function readMobHealth(mob) {
      const entry = mob.entry;

      let hp = isFiniteNum(entry.hp) ? entry.hp : null;
      let maxHp = isFiniteNum(entry.maxHp) ? entry.maxHp : null;

      MOB_HOSTS[0] = mob;
      MOB_HOSTS[1] = entry;
      MOB_HOSTS[2] = entry?.ctrl;
      MOB_HOSTS[3] = entry?.stats;
      MOB_HOSTS[4] = mob.stats;

      if (hp === null || maxHp === null) {
        for (let i = 0; i < MOB_HOSTS.length; i++) {
          const host = MOB_HOSTS[i];
          if (!host) continue;
          if (hp === null) hp = firstNumericStat(host, HP_CUR_KEYS);
          if (maxHp === null) maxHp = firstNumericStat(host, HP_MAX_KEYS);
          if (hp !== null && maxHp !== null) break;
        }
      }

      let ratio = null;
      if (hp !== null && maxHp !== null && maxHp > 0) {
        ratio = clamp01(hp / maxHp);
      } else if (hp === null || maxHp === null) {
        for (let i = 0; i < MOB_HOSTS.length; i++) {
          const pct = firstNumericStat(MOB_HOSTS[i], HP_PCT_KEYS);
          if (pct === null) continue;
          ratio = clamp01(pct > 1.5 ? pct / 100 : pct);
          break;
        }
      }

      return { hp, ratio };
    }

    function betterThan(a, b) {
      const ra = a.ratio === null ? Infinity : a.ratio;
      const rb = b.ratio === null ? Infinity : b.ratio;
      if (ra !== rb) return ra < rb;

      const ha = a.hp === null ? Infinity : a.hp;
      const hb = b.hp === null ? Infinity : b.hp;
      if (ha !== hb) return ha < hb;

      const pa = recentlyVisited.has(a.mob.oid) ? 1 : 0;
      const pb = recentlyVisited.has(b.mob.oid) ? 1 : 0;
      if (pa !== pb) return pa < pb;

      return a.dist2 < b.dist2;
    }

    function consider(mob) {
      if (!mob || !isValidOid(mob.oid) || !isMobAlive(mob)) return;

      const node = acquireNode();
      node.mob = mob;
      resolveHitboxCenterInto(mob, node);
      const dx = node.x - evalVc.x;
      const dy = node.y - evalVc.y;
      node.dist2 = dx * dx + dy * dy;

      const health = readMobHealth(mob);
      node.hp = health.hp;
      node.ratio = health.ratio;

      if (targetOid != null && mob.oid === targetOid) evalLockedNode = node;
      if (evalBest === null || betterThan(node, evalBest)) evalBest = node;
    }

    function evaluate(net, vc, now) {
      result.target = null;
      result.lockedAlive = false;
      result.clusterCount = 0;
      result.dir = 1;
      result.aliveCount = 0;

      const mobs = net.mobs?.byOid;
      if (!mobs) return result;

      evalCount += 1;
      if (evalCount % VISIT_PRUNE_EVERY === 0 || recentlyVisited.size > MAX_VISITED_ENTRIES) {
        pruneVisited(now);
      }

      nodeCount = 0;
      evalVc = vc;
      evalLockedNode = null;
      evalBest = null;

      if (typeof mobs.values === 'function') {
        for (const mob of mobs.values()) consider(mob);
      } else {
        for (const key in mobs) {
          if (!Object.prototype.hasOwnProperty.call(mobs, key)) continue;
          consider(mobs[key]);
        }
      }

      result.aliveCount = nodeCount;
      if (nodeCount === 0) return result;

      result.lockedAlive = evalLockedNode !== null;

      let chosen = evalLockedNode;

      if (chosen !== null && now - targetLockSince >= TARGET_LOCK_MAX_MS) {
        const farAway =
          Math.abs(chosen.x - vc.x) > cfg.rangeX * LOCK_RANGE_MUL ||
          Math.abs(chosen.y - vc.y) > cfg.rangeY * LOCK_RANGE_MUL;

        if (farAway) {
          let alt = null;
          for (let i = 0; i < nodeCount; i++) {
            const node = nodePool[i];
            if (node === evalLockedNode) continue;
            if (alt === null || betterThan(node, alt)) alt = node;
          }
          if (alt !== null) chosen = alt;
        }
      }

      if (chosen === null) chosen = evalBest;
      if (chosen === null) return result;

      const radX = Math.max(30, cfg.clusterRadiusX);
      const radY = Math.max(25, cfg.clusterRadiusY);
      let clusterCount = 0;
      let leftWeight = 0;
      let rightWeight = 0;

      for (let i = 0; i < nodeCount; i++) {
        const other = nodePool[i];
        const dy = other.y - chosen.y;
        if (dy > radY || dy < -radY) continue;
        const dx = other.x - chosen.x;
        if (dx <= radX && dx >= -radX) {
          clusterCount += 1;
          if (dx < -4) leftWeight += 1;
          else if (dx > 4) rightWeight += 1;
        }
      }

      result.target = chosen;
      result.clusterCount = clusterCount;
      result.dir =
        leftWeight === rightWeight
          ? chosen.x >= vc.x
            ? 1
            : -1
          : rightWeight > leftWeight
            ? 1
            : -1;

      if (nodePool.length > POOL_TRIM_MIN && nodePool.length > nodeCount * POOL_TRIM_FACTOR) {
        nodePool.length = nodeCount;
      }

      return result;
    }

    function hpLabelOf(node) {
      if (node.ratio !== null) return `${Math.round(node.ratio * 100)}% HP`;
      if (node.hp !== null) return `${Math.round(node.hp)} HP`;
      return 'HP ?';
    }

    function tpTick() {
      if (!cfg.autoTp) return;
      try {
        const net = getActiveNet();
        const player = getPlayer(net);
        const vc = player?.vc;
        if (!isWorldReady(net) || !net.mobs?.byOid || !player || !vc) return;

        const game = net.game;
        if (game.mapId !== currentMapId) {
          currentMapId = game.mapId;
          targetOid = null;
          targetLockSince = 0;
          targetAlive = false;
          status.targetOid = null;
          status.targetHp = null;
          status.targetRatio = null;
          recentlyVisited.clear();
        }

        if (player.state === 'rope') {
          targetAlive = false;
          return;
        }

        if (hasLowHp(net)) {
          targetAlive = false;
          status.msg = 'TP paused: low HP';
          return;
        }

        const now = performance.now();
        const evalRes = evaluate(net, vc, now);

        status.mobs = evalRes.aliveCount;
        status.clusterSize = evalRes.clusterCount;

        if (targetOid != null && !evalRes.lockedAlive) {
          status.kills += 1;
          targetLockSince = 0;
        }

        if (!evalRes.target) {
          targetOid = null;
          targetAlive = false;
          status.targetOid = null;
          status.targetHp = null;
          status.targetRatio = null;
          status.msg = 'TP: map clear (waiting respawn)';
          return;
        }

        const node = evalRes.target;
        const oid = node.mob.oid;
        if (oid !== targetOid) {
          targetOid = oid;
          targetLockSince = now;
        }

        targetAlive = true;
        targetCenterX = node.x;
        targetCenterY = node.y;
        status.targetOid = oid;
        status.targetHp = node.hp;
        status.targetRatio = node.ratio;

        const dx = node.x - vc.x;
        const dy = node.y - vc.y;

        if (Math.abs(dx) <= LOCK_EPS_X && Math.abs(dy) <= LOCK_EPS_Y) {
          faceDirection(net, player, evalRes.dir);
          return;
        }

        const priority = evalRes.clusterCount >= Math.max(2, cfg.priorityClusterMin);
        const tpDelay = priority
          ? Math.max(12, Math.min(combat.tpMinMs(), 26))
          : Math.max(12, combat.tpMinMs());

        if (now - lastTpTime < tpDelay) return;

        if (cfg.humanJitter && Math.random() < SKIP_FRAME_CHANCE) {
          status.skipped += 1;
          return;
        }

        lastTpTime = now;

        if (teleportToTarget(net, node.mob, evalRes.dir, node)) {
          status.tps += 1;
          if (priority) status.priorityHits += 1;
          recordVisited(oid, now);

          const dirLabel = evalRes.dir < 0 ? 'L' : 'R';
          const tag = priority ? 'LOCK+PRIO' : 'LOCK';
          status.msg = `TP [${tag}] ${hpLabelOf(node)} (${dirLabel}) -> oid ${oid}`;
        } else {
          status.msg = 'TP: no teleport path';
        }
      } catch (err) {
        status.msg = `TP error: ${errText(err)}`;
      }
    }

    const tpRunner = createIntervalRunner(tpTick);

    let timersScheduled = false;

    function applyTimers() {
      if (cfg.autoTp) {
        const want = combat.tickInterval();
        const current = tpRunner.interval();
        if (!tpRunner.isActive() || current === 0 || Math.abs(want - current) > current * RESTART_RATIO) {
          tpRunner.start(want);
        }
        if (status.msg === 'idle' || status.msg === 'automations disabled') {
          status.msg = 'AutoTP lock armed (lowest HP)';
        }
      } else if (tpRunner.isActive()) {
        tpRunner.stop();
        if (!status.msg.startsWith('paused:')) status.msg = 'AutoTP off';
      }

      for (let i = 0; i < FEATURE_ORDER.length; i++) {
        const name = FEATURE_ORDER[i];
        try {
          probe[name]?.sync?.();
        } catch (err) {
          warnOnce(`sync-${name}`, 'sync failed:', err);
        }
      }

      if (
        !cfg.autoTp &&
        !cfg.autoBuff &&
        !cfg.mobVac &&
        !cfg.autoAttack &&
        !cfg.autoMana &&
        !cfg.autoChannelSwitch &&
        !status.msg.startsWith('paused:')
      ) {
        status.msg = 'automations disabled';
      }

      try {
        probe.hud?.sync?.();
      } catch (_) {}
    }

    function updateTimers() {
      if (timersScheduled) return;
      timersScheduled = true;
      queueMicrotask(() => {
        timersScheduled = false;
        applyTimers();
      });
    }

    function clearTarget() {
      targetOid = null;
      targetLockSince = 0;
      targetAlive = false;
      lastFaceDir = 0;
      status.targetOid = null;
      status.targetHp = null;
      status.targetRatio = null;
    }

    function stop(reason) {
      updateCfg({
        autoTp: false,
        autoBuff: false,
        mobVac: false,
        autoAttack: false,
        autoMana: false,
        autoChannelSwitch: false,
      });

      tpRunner.stop();
      for (let i = 0; i < FEATURE_ORDER.length; i++) {
        const name = FEATURE_ORDER[i];
        try {
          probe[name]?.stop?.();
        } catch (err) {
          warnOnce(`stop-${name}`, 'stop failed:', err);
        }
      }
      clearAllActionTimers();
      recentlyVisited.clear();
      clearTarget();

      status.msg = `paused: ${reason || 'manual'}`;
      probe.hud?.markDirty?.();
      try {
        probe.hud?.sync?.();
      } catch (_) {}
      return 'paused';
    }

    return {
      st: status,
      cfg,
      resetTarget() {
        recentlyVisited.clear();
        clearTarget();
      },
      setTarget(oid) {
        targetOid = isValidOid(oid) ? oid : null;
        targetLockSince = performance.now();
        return targetOid;
      },
      getTarget: () => targetOid,
      targetState() {
        targetStateOut.oid = targetOid;
        targetStateOut.alive = targetAlive && targetOid != null;

        const vc = getVc(getActiveNet());
        targetStateOut.inRange =
          targetStateOut.alive &&
          Boolean(vc) &&
          isFiniteNum(vc.x) &&
          Math.abs(targetCenterX - vc.x) <= cfg.rangeX * ATTACK_RANGE_MUL &&
          Math.abs(targetCenterY - vc.y) <= cfg.rangeY * ATTACK_RANGE_MUL;

        return targetStateOut;
      },
      isRunning: () =>
        Boolean(
          tpRunner.isActive() ||
            probe.buff?.isRunning?.() ||
            probe.vac?.isRunning?.() ||
            probe.attack?.isRunning?.() ||
            probe.mana?.isRunning?.() ||
            probe.ch?.isRunning?.()
        ),
      timers: () => ({
        tp: tpRunner.isActive(),
        buff: Boolean(probe.buff?.isRunning?.()),
        vac: Boolean(probe.vac?.isRunning?.()),
        attack: Boolean(probe.attack?.isRunning?.()),
        mana: Boolean(probe.mana?.isRunning?.()),
        ch: Boolean(probe.ch?.isRunning?.()),
      }),
      setAutoTp(enabled) {
        updateCfg({ autoTp: Boolean(enabled) });
        clearTarget();
        if (cfg.autoTp) lastTpTime = 0;
        updateTimers();
      },
      setAutoBuff(enabled) {
        probe.buff?.setEnabled?.(enabled);
      },
      setMobVac(enabled) {
        probe.vac?.setEnabled?.(enabled);
      },
      setAutoAttack(enabled) {
        probe.attack?.setEnabled?.(enabled);
      },
      setAutoMana(enabled) {
        probe.mana?.setEnabled?.(enabled);
      },
      start() {
        updateCfg({
          autoTp: true,
          autoBuff: true,
          mobVac: true,
          autoAttack: true,
          autoMana: true,
          autoChannelSwitch: true,
        });
        clearTarget();
        lastTpTime = 0;
        status.msg = 'AutoTP lock armed (lowest HP)';
        updateTimers();
        return 'ok';
      },
      stop,
      refresh: updateTimers,
    };
  })();

  probe.bot = bot;

  // -------------------------------------------------------- 9b. Local mob vac
  const mobVac = (function () {
    const stats = { pulled: 0, ticks: 0, errors: 0, msg: 'idle' };

    function setXY(obj, x, y) {
      if (!obj || typeof obj !== 'object') return false;
      let changed = false;
      try {
        if (typeof obj.x === 'number' && obj.x !== x) {
          obj.x = x;
          changed = true;
        }
        if (typeof obj.y === 'number' && obj.y !== y) {
          obj.y = y;
          changed = true;
        }
      } catch (_) {}
      return changed;
    }

    function applyCoordsToMob(mob, x, y) {
      if (!isMobAlive(mob)) return false;
      const entry = mob.entry;
      if (
        entry.x === x &&
        entry.y === y &&
        (!entry.ctrl || (entry.ctrl.x === x && entry.ctrl.y === y))
      ) {
        return false;
      }

      let changed = false;
      try {
        if (entry.x !== x || entry.y !== y) {
          entry.x = x;
          entry.y = y;
          changed = true;
        }
      } catch (_) {}

      if (setXY(entry.ctrl, x, y)) changed = true;
      if (setXY(entry.ctrl?.pos, x, y)) changed = true;

      const targets = [
        mob.sprite,
        mob.view,
        mob.container,
        entry.sprite,
        entry.view,
        entry.container,
      ];
      for (let i = 0; i < targets.length; i++) {
        const vis = targets[i];
        if (!vis) continue;
        if (setXY(vis, x, y)) changed = true;
        if (setXY(vis.position, x, y)) changed = true;
      }

      return changed;
    }

    function tick() {
      if (!cfg.mobVac) return;
      try {
        stats.ticks += 1;
        const net = getActiveNet();
        const vc = getVc(net);
        if (!isWorldReady(net) || !net.mobs?.byOid || !vc) return;
        if (!isFiniteNum(vc.x) || !isFiniteNum(vc.y)) return;

        const targetX = Math.round(vc.x);
        const targetY = Math.round(vc.y);
        let movedCount = 0;

        const mobs = net.mobs.byOid;
        if (typeof mobs.values === 'function') {
          for (const mob of mobs.values()) {
            try {
              if (applyCoordsToMob(mob, targetX, targetY)) movedCount += 1;
            } catch (_) {
              stats.errors += 1;
            }
          }
        } else {
          for (const key in mobs) {
            if (!Object.prototype.hasOwnProperty.call(mobs, key)) continue;
            try {
              if (applyCoordsToMob(mobs[key], targetX, targetY)) movedCount += 1;
            } catch (_) {
              stats.errors += 1;
            }
          }
        }

        if (movedCount > 0 && typeof net.flushMovement === 'function') {
          try {
            net.flushMovement();
          } catch (_) {}
        }

        if (movedCount > 0) {
          stats.pulled += movedCount;
          stats.msg = `MobVac: ${movedCount} -> (${targetX}, ${targetY})`;
        } else {
          stats.msg = `MobVac: synced @ (${targetX}, ${targetY})`;
        }
      } catch (err) {
        stats.errors += 1;
        stats.msg = `MobVac error: ${errText(err)}`;
      }
    }

    const runner = createIntervalRunner(tick);
    return createFeatureController({
      configKey: 'mobVac',
      runner,
      stats,
      armedMsg: 'MobVac armed',
      offMsg: 'MobVac off',
      getIntervalMs: () => Math.max(20, cfg.tickMs),
      onStart: () => runner.start(Math.max(20, cfg.tickMs)),
    });
  })();

  probe.vac = mobVac;

  (function () {
    const WATCH_KEYS = [
      'autoAttack',
      'autoMana',
      'autoTp',
      'mobVac',
      'autoBuff',
      'autoChannelSwitch',
      'fastMapSweep',
    ];
    const prev = WATCH_KEYS.map(() => null);

    const refresh = () => {
      let changed = false;
      for (let i = 0; i < WATCH_KEYS.length; i++) {
        const next = Boolean(cfg[WATCH_KEYS[i]]);
        if (prev[i] !== next) {
          prev[i] = next;
          changed = true;
        }
      }
      if (!changed) return;
      if (typeof probe.bot?.refresh === 'function') probe.bot.refresh();
    };

    const runner = createIntervalRunner(refresh);
    runner.start(140);
    refresh();
  })();

  // ------------------------------------------------------------------- 10. HUD
  const hud = (function () {
    let tabBtn = null;
    let root = null;
    let bodyEl = null;
    let infoEl = null;
    let minimizeBtn = null;
    let syncAutoBuffBtn = null;
    let checkboxSyncList = [];
    let dirty = false;
    let refreshing = false;
    let building = false;
    let lastRenderedText = '';
    let shortcutBound = false;
    let visibilityBound = false;
    let manaLabelPct = -1;
    let manaLabelText = '';
    let notice = '';
    let noticeUntil = 0;

    const refreshRunner = createIntervalRunner(() => {
      if (document.hidden && !dirty) return;
      if (dirty || (cfg.hudVisible !== false && !cfg.hudMinimized)) refresh();
    });

    const inputStyle =
      'background:#111;color:#fff;border:1px solid #666;font:11px monospace;padding:2px;';

    function syncRefreshRunner() {
      if (!IS_TOP) return;
      if (root && cfg.hudVisible !== false && !cfg.hudMinimized) {
        refreshRunner.start(HUD_REFRESH_MS);
      } else {
        refreshRunner.stop();
      }
    }

    function bindInputIsolation(input) {
      input.addEventListener('keydown', (evt) => evt.stopPropagation());
      input.addEventListener('keyup', (evt) => evt.stopPropagation());
      input.addEventListener('keypress', (evt) => evt.stopPropagation());
    }

    function createNumberInput(getValue, step, widthPx, min, max, onChange) {
      const input = document.createElement('input');
      input.type = 'number';
      input.step = String(step);
      input.min = String(min);
      input.max = String(max);
      input.value = String(getValue());
      input.style.cssText = `${inputStyle}width:${widthPx}px`;
      bindInputIsolation(input);

      input.addEventListener('change', () => {
        const parsed = Number(input.value);
        if (Number.isFinite(parsed)) {
          onChange(parsed);
          markDirty();
        }
        input.value = String(getValue());
        input.blur();
        restoreGameFocus();
      });

      return input;
    }

    function createScanInput(getValue, onCommit) {
      const input = document.createElement('input');
      input.type = 'text';
      input.title = 'Single scan code in hex (0x1e) or decimal (30)';
      input.style.cssText = `${inputStyle}width:60px`;
      bindInputIsolation(input);

      const render = () => {
        const value = Number(getValue());
        input.value = Number.isFinite(value) ? `0x${value.toString(16)}` : '';
      };
      render();

      const commit = () => {
        const code = parseScanCode(input.value);
        if (code !== null) onCommit(code);
        render();
        markDirty();
      };

      input.addEventListener('change', () => {
        commit();
        input.blur();
        restoreGameFocus();
      });

      input.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter') {
          evt.preventDefault();
          commit();
          input.blur();
          restoreGameFocus();
        }
      });

      return input;
    }

    function createToggleButton(label, isOn, onClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      let painted = null;

      const paint = (state) => {
        const on = Boolean(state);
        if (painted === on) return;
        painted = on;
        btn.textContent = `${label}: ${on ? 'ON' : 'OFF'}`;
        btn.style.cssText =
          `background:${on ? '#194719' : '#261818'};` +
          `color:${on ? '#9f9' : '#f88'};` +
          `border:1px solid ${on ? '#5a5' : '#644'};` +
          'border-radius:3px;padding:3px 7px;cursor:pointer;' +
          'font:bold 11px monospace;width:100%;margin:2px 0;text-align:left';
      };

      paint(isOn);

      btn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        let next;
        try {
          next = onClick();
        } catch (err) {
          warnOnce('toggle-click', 'toggle handler threw:', err);
          next = painted;
        }
        paint(next);
        markDirty();
        restoreGameFocus();
      });

      return { btn, syncLabel: paint };
    }

    function createActionButton(label, onClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.style.cssText =
        'background:#182b3a;color:#9cf;border:1px solid #479;' +
        'border-radius:3px;padding:3px 7px;cursor:pointer;' +
        'font:bold 11px monospace;width:100%;margin:2px 0;text-align:left';

      btn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        try {
          onClick();
        } catch (err) {
          warnOnce('action-click', 'action handler threw:', err);
        }
        markDirty();
        restoreGameFocus();
      });

      return btn;
    }

    function applyVisibilityAndCollapse() {
      const visible = cfg.hudVisible !== false;
      const minimized = Boolean(cfg.hudMinimized);

      if (tabBtn) {
        tabBtn.textContent = visible ? '◀ TB' : '▶ TB';
        tabBtn.title = visible ? 'Hide Trainer Bot HUD' : 'Show Trainer Bot HUD';
        tabBtn.setAttribute('aria-expanded', visible ? 'true' : 'false');
        tabBtn.style.background = visible ? 'rgba(18,38,18,.92)' : 'rgba(0,0,0,.88)';
        tabBtn.style.color = visible ? '#9f9' : '#b8ffb8';
      }

      if (root) {
        root.style.display = visible ? 'block' : 'none';
        root.style.left = visible ? '36px' : '-9999px';
        root.style.width = minimized ? '220px' : '268px';
      }

      if (bodyEl) bodyEl.style.display = minimized ? 'none' : 'block';

      if (minimizeBtn) {
        minimizeBtn.textContent = minimized ? '+' : '−';
        minimizeBtn.title = minimized ? 'Expand HUD' : 'Minimize HUD';
        minimizeBtn.setAttribute('aria-label', minimizeBtn.title);
      }

      syncRefreshRunner();
    }

    function toggleHudVisibility() {
      updateCfg({ hudVisible: !(cfg.hudVisible !== false) });
      applyVisibilityAndCollapse();
      if (cfg.hudVisible) {
        lastRenderedText = '';
        refresh();
      }
      restoreGameFocus();
    }

    function setMinimized(minimized) {
      updateCfg({ hudMinimized: Boolean(minimized) });
      applyVisibilityAndCollapse();
      if (!cfg.hudMinimized && cfg.hudVisible !== false) {
        lastRenderedText = '';
        refresh();
      }
    }

    function syncControls() {
      if (syncAutoBuffBtn) syncAutoBuffBtn(Boolean(cfg.autoBuff));
      for (let i = 0; i < checkboxSyncList.length; i++) checkboxSyncList[i]();
    }

    const manaLabel = () => {
      const pct = Math.round(cfg.manaThresholdPct * 100);
      if (pct !== manaLabelPct) {
        manaLabelPct = pct;
        manaLabelText = `Auto Mana (<${pct}%)`;
      }
      return manaLabelText;
    };

    // Transient one-line feedback that survives the 400 ms repaint cycle.
    function setNotice(text, ttl = NOTICE_TTL_MS) {
      notice = String(text ?? '');
      noticeUntil = notice ? performance.now() + ttl : 0;
      lastRenderedText = '';
      markDirty();
    }

    function clearNotice() {
      notice = '';
      noticeUntil = 0;
      lastRenderedText = '';
    }

    function resetCounters() {
      const zero = (obj) => {
        if (!obj) return;
        const keys = Object.keys(obj);
        for (let i = 0; i < keys.length; i++) {
          if (typeof obj[keys[i]] === 'number') obj[keys[i]] = 0;
        }
      };
      [bot.st, autoBuff.st, mobVac.st, autoAttack.st, autoMana.st, godMode.st, channelSwitcher.st].forEach(
        zero
      );
      damageMultiplier.resetStats();
      bot.st.msg = 'idle';
      autoBuff.st.msg = 'idle';
      mobVac.st.msg = 'idle';
      autoAttack.st.msg = 'idle';
      autoMana.st.msg = 'idle';
      channelSwitcher.st.msg = 'idle';
      bot.st.targetHp = null;
      bot.st.targetRatio = null;
      bot.st.targetOid = null;
      autoMana.st.lastPct = null;
      commandRouter.stats.sent = 0;
      commandRouter.stats.failed = 0;
      commandRouter.stats.errors = 0;
      commandRouter.stats.strategy = 'none';
      clearNotice();
      markDirty();
    }

    function bindShortcut() {
      if (shortcutBound) return;
      shortcutBound = true;
      document.addEventListener(
        'keydown',
        (evt) => {
          if (!IS_TOP) return;
          if (!evt.ctrlKey || !evt.shiftKey || evt.altKey) return;
          if (evt.code !== 'KeyU') return;
          const tag = document.activeElement?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
          evt.preventDefault();
          toggleHudVisibility();
        },
        true
      );
    }

    function bindVisibility() {
      if (visibilityBound) return;
      visibilityBound = true;
      document.addEventListener(
        'visibilitychange',
        () => {
          if (!document.hidden) {
            // A dirty HUD that was hidden must repaint as soon as the tab is
            // back, not on the next timer tick.
            if (dirty) {
              lastRenderedText = '';
              refresh();
            }
            syncRefreshRunner();
          }
        },
        { passive: true }
      );
    }

    function buildInner() {
      if (!document.documentElement || !IS_TOP) return;

      if (root && tabBtn && root.isConnected && tabBtn.isConnected) {
        applyVisibilityAndCollapse();
        syncControls();
        lastRenderedText = '';
        refresh();
        return;
      }

      root?.remove?.();
      tabBtn?.remove?.();
      root = null;
      tabBtn = null;
      bodyEl = null;
      infoEl = null;
      minimizeBtn = null;
      syncAutoBuffBtn = null;
      checkboxSyncList = [];
      lastRenderedText = '';

      tabBtn = document.createElement('button');
      tabBtn.type = 'button';
      tabBtn.style.cssText =
        'position:fixed;top:8px;left:0;z-index:2147483647;' +
        'padding:5px 6px;cursor:pointer;font:bold 11px monospace;' +
        'border:1px solid #484;border-left:none;' +
        'border-radius:0 4px 4px 0;box-sizing:border-box';

      tabBtn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        toggleHudVisibility();
      });

      root = document.createElement('div');
      root.style.cssText =
        'position:fixed;top:8px;left:36px;z-index:2147483647;' +
        'width:268px;box-sizing:border-box;padding:8px;' +
        'background:rgba(0,0,0,.85);color:#9f9;user-select:none;' +
        'contain:layout style;will-change:auto;' +
        'font:12px monospace;border:1px solid #484;border-radius:4px';

      const headerEl = document.createElement('div');
      headerEl.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;' +
        'font-weight:bold;color:#9f9;padding-bottom:4px;' +
        'border-bottom:1px solid #363';

      const titleEl = document.createElement('span');
      titleEl.textContent = `TRAINER BOT v${VERSION}`;

      minimizeBtn = document.createElement('button');
      minimizeBtn.type = 'button';
      minimizeBtn.style.cssText =
        'background:#182418;color:#9f9;border:1px solid #484;' +
        'border-radius:3px;width:22px;height:20px;line-height:16px;' +
        'text-align:center;cursor:pointer;font:bold 12px monospace;padding:0';

      minimizeBtn.addEventListener('click', (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        setMinimized(!cfg.hudMinimized);
      });

      headerEl.append(titleEl, minimizeBtn);
      root.appendChild(headerEl);

      bodyEl = document.createElement('div');
      bodyEl.style.cssText = 'margin-top:4px';

      const autoBuffControl = createToggleButton('Auto Buff (HS + Suite)', cfg.autoBuff, () =>
        autoBuff.setEnabled(!cfg.autoBuff)
      );
      syncAutoBuffBtn = autoBuffControl.syncLabel;
      bodyEl.appendChild(autoBuffControl.btn);

      bodyEl.appendChild(
        createActionButton('Cast Buff Suite Now', () => {
          const ok = autoBuff.castNow();
          setNotice(ok ? 'buff cast requested' : 'buff cast: not ready or busy');
        })
      );

      bodyEl.appendChild(
        createActionButton('Test Command Path', () => {
          const res = autoBuff.testCommand(BUFF_COMMANDS[0]);
          log('command test:', JSON.stringify(res));
          setNotice(
            res.ready
              ? `cmd test: ${Object.keys(res.report)
                  .map((k) => `${k}=${res.report[k]}`)
                  .join(' ')}`
              : 'cmd test: world not ready'
          );
        })
      );

      const actionRow = document.createElement('div');
      actionRow.style.cssText = 'display:flex;gap:4px';
      const startBtn = createActionButton('Start All', () => bot.start());
      const pauseBtn = createActionButton('Pause All', () => bot.stop('manual'));
      startBtn.style.flex = '1';
      startBtn.style.width = 'auto';
      startBtn.style.minWidth = '0';
      pauseBtn.style.flex = '1';
      pauseBtn.style.width = 'auto';
      pauseBtn.style.minWidth = '0';
      actionRow.append(startBtn, pauseBtn);
      bodyEl.appendChild(actionRow);

      bodyEl.appendChild(
        createActionButton('Switch Channel Now', () => {
          const ok = channelSwitcher.switchNow('manual');
          setNotice(ok ? 'channel switch requested' : 'channel switch failed');
        })
      );

      const appendRow = (label, control) => {
        const row = document.createElement('div');
        row.style.cssText =
          'display:flex;align-items:center;justify-content:space-between;margin:2px 0;color:#fff';
        const textSpan = document.createElement('span');
        textSpan.textContent = label;
        row.append(textSpan, control);
        bodyEl.appendChild(row);
      };

      const appendCheckboxRow = (label, getChecked, onToggle) => {
        const wrapper = document.createElement('span');
        wrapper.style.cssText = 'display:flex;align-items:center;gap:4px';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.checked = Boolean(getChecked());

        checkbox.addEventListener('change', () => {
          onToggle(checkbox.checked);
          markDirty();
          restoreGameFocus();
        });

        const labelNode = document.createTextNode(typeof label === 'function' ? label() : label);

        checkboxSyncList.push(() => {
          checkbox.checked = Boolean(getChecked());
          if (typeof label === 'function') {
            const next = label();
            if (labelNode.nodeValue !== next) labelNode.nodeValue = next;
          }
        });

        wrapper.append(checkbox, labelNode);
        appendRow('', wrapper);
      };

      appendCheckboxRow('Auto TP (Lock Lowest HP)', () => cfg.autoTp, (on) => bot.setAutoTp(on));
      appendCheckboxRow('Fast Sweep (in Auto TP)', () => cfg.fastMapSweep, (on) => {
        updateCfg({ fastMapSweep: on });
        bot.refresh();
      });
      appendCheckboxRow('Human jitter', () => cfg.humanJitter, (on) =>
        updateCfg({ humanJitter: on })
      );
      appendCheckboxRow('Mob Vac (Local XY)', () => cfg.mobVac, (on) => mobVac.setEnabled(on));
      appendCheckboxRow('Auto Attack (TP-synced)', () => cfg.autoAttack, (on) =>
        autoAttack.setEnabled(on)
      );
      appendCheckboxRow(manaLabel, () => cfg.autoMana, (on) => autoMana.setEnabled(on));
      appendCheckboxRow('Auto Ch Switch (Stuck/Map)', () => cfg.autoChannelSwitch, (on) =>
        channelSwitcher.setEnabled(on)
      );

      appendRow(
        'Mana %',
        createNumberInput(
          () => Math.round(cfg.manaThresholdPct * 100),
          1,
          52,
          1,
          99,
          (val) => updateCfg({ manaThresholdPct: val / 100 })
        )
      );

      appendRow(
        '10+ Cluster Min',
        createNumberInput(
          () => cfg.priorityClusterMin,
          1,
          52,
          2,
          200,
          (val) => updateCfg({ priorityClusterMin: Math.round(val) })
        )
      );

      appendRow(
        'Sweep spd (ms)',
        createNumberInput(
          () => cfg.tickMs,
          5,
          64,
          15,
          2000,
          (val) => {
            updateCfg({ tickMs: Math.round(val) });
            bot.refresh();
          }
        )
      );

      appendRow(
        'Jitter %',
        createNumberInput(
          () => Math.round(cfg.jitterPct * 100),
          1,
          52,
          0,
          40,
          (val) => updateCfg({ jitterPct: val / 100 })
        )
      );

      appendRow(
        'Buff cd (s)',
        createNumberInput(
          () => Math.round(cfg.autoBuffCooldownMs / 1000),
          5,
          64,
          1,
          3600,
          (val) => updateCfg({ autoBuffCooldownMs: Math.round(val * 1000) })
        )
      );

      appendRow(
        'Attack scan',
        createScanInput(
          () => cfg.attackScan,
          (code) => updateCfg({ attackScan: code })
        )
      );

      appendRow(
        'Attack interval (ms)',
        createNumberInput(
          () => cfg.attackEveryMs,
          20,
          64,
          15,
          5000,
          (val) => {
            updateCfg({ attackEveryMs: Math.round(val) });
            bot.refresh();
          }
        )
      );

      appendRow(
        'Mana scan',
        createScanInput(
          () => cfg.manaScan,
          (code) => updateCfg({ manaScan: code })
        )
      );

      appendRow(
        'Mana interval (ms)',
        createNumberInput(
          () => cfg.manaEveryMs,
          20,
          64,
          20,
          5000,
          (val) => {
            updateCfg({ manaEveryMs: Math.round(val) });
            bot.refresh();
          }
        )
      );

      appendRow(
        'Min TP delay (ms)',
        createNumberInput(
          () => cfg.tpMinMs,
          15,
          64,
          15,
          5000,
          (val) => updateCfg({ tpMinMs: Math.round(val) })
        )
      );

      appendCheckboxRow('Damage Multiplier ON', () => cfg.dmgEnabled, (on) =>
        updateCfg({ dmgEnabled: on })
      );

      appendRow(
        'Multiplier',
        createNumberInput(
          () => cfg.dmgMul,
          0.5,
          52,
          0.1,
          10000,
          (val) => updateCfg({ dmgMul: val })
        )
      );

      appendCheckboxRow('God Mode (HP)', () => cfg.godMode, (on) => godMode.setEnabled(on));

      bodyEl.appendChild(createActionButton('Reset Counters', resetCounters));

      bodyEl.appendChild(
        createActionButton('Reset Config', () => {
          try {
            localStorage.removeItem(STORAGE_KEY);
            localStorage.removeItem(LEGACY_STORAGE_KEY);
          } catch (_) {}
          Object.assign(cfg, DEFAULT_CONFIG, { buffCommands: BUFF_COMMANDS.slice() });
          saveConfig();
          commandRouter.reset();
          bot.resetTarget();
          godMode.setEnabled(cfg.godMode);
          clearNotice();
          rebuild();
          bot.refresh();
          hud.sync();
        })
      );

      infoEl = document.createElement('pre');
      infoEl.style.cssText = 'margin:6px 0 0;white-space:pre-wrap;pointer-events:none';

      bodyEl.appendChild(infoEl);
      root.appendChild(bodyEl);
      document.documentElement.append(tabBtn, root);

      bindShortcut();
      bindVisibility();
      applyVisibilityAndCollapse();
      syncControls();
      refresh();
    }

    function build() {
      if (building) return;
      building = true;
      try {
        buildInner();
      } finally {
        building = false;
      }
    }

    function rebuild() {
      refreshRunner.stop();
      root?.remove?.();
      tabBtn?.remove?.();
      root = null;
      tabBtn = null;
      bodyEl = null;
      infoEl = null;
      minimizeBtn = null;
      syncAutoBuffBtn = null;
      checkboxSyncList = [];
      lastRenderedText = '';
      manaLabelPct = -1;
      clearNotice();
      build();
      if (!root && IS_TOP) document.addEventListener('DOMContentLoaded', build, { once: true });
    }

    function markDirty() {
      dirty = true;
      if (!root || !root.isConnected) {
        if (IS_TOP) build();
        return;
      }
      if (cfg.hudVisible !== false && !cfg.hudMinimized) syncRefreshRunner();
    }

    function sync() {
      dirty = false;
      applyVisibilityAndCollapse();
      syncControls();
      refresh();
    }

    function refresh() {
      if (!IS_TOP) return;
      if (!root || !root.isConnected) {
        build();
        return;
      }
      if (refreshing) return;
      refreshing = true;
      dirty = false;
      try {
        syncControls();
        if (!infoEl || cfg.hudVisible === false || cfg.hudMinimized) return;

        const s = bot.st;
        const b = autoBuff.st;
        const v = mobVac.st;
        const d = damageMultiplier.st;
        const a = autoAttack.st;
        const m = autoMana.st;
        const g = godMode.st;
        const c = channelSwitcher.st;
        const cr = commandRouter.stats;

        const targetLabel =
          s.targetOid == null
            ? 'none'
            : s.targetRatio != null
              ? `oid ${s.targetOid} ${Math.round(s.targetRatio * 100)}% HP`
              : s.targetHp != null
                ? `oid ${s.targetOid} ${Math.round(s.targetHp)} HP`
                : `oid ${s.targetOid}`;

        const statusLines = [s.msg];
        if (cfg.autoBuff) statusLines.push(b.msg);
        if (cfg.autoAttack) statusLines.push(a.msg);
        if (cfg.autoMana) statusLines.push(m.msg);
        if (cfg.mobVac) statusLines.push(v.msg);

        const noticeLine = notice && performance.now() < noticeUntil ? `\n${notice}` : '';

        const unlock = window.__kuroUnlock;
        const compatLine = unlock
          ? `unlock: on · ice ${unlock.cfg?.webrtcPolicy ?? '?'} · vpn ${unlock.cfg?.vpnMode ? 'ON' : 'off'}`
          : 'unlock: not loaded';

        const nextText =
          `${statusLines.join(' | ')}${noticeLine}\n` +
          `target ${targetLabel} | kills ${s.kills} | tps ${s.tps} (prio:${s.priorityHits} skip:${s.skipped})\n` +
          `buffCmds ${b.commandsSent} | vac ${v.pulled} | ch ${c.switches}/${c.failed} | atk ${a.attacks} | mana ${m.presses} (MP ${m.lastPct ?? '-'}%)\n` +
          `cmd ${cr.strategy} (${cr.sent}/${cr.failed}) | alive ${s.mobs} | cluster ${s.clusterSize}\n` +
          compatLine +
          (cfg.dmgEnabled
            ? `\ndmg ON x${cfg.dmgMul} | applied ${d.boosted} | ok ${d.verified} | rej ${d.rejected} | err ${d.errors}`
            : `\ndmg OFF (x${cfg.dmgMul})`) +
          (cfg.godMode ? `\ngod ON | blk ${g.suppressed} | hp ${g.healed} | srv ${g.serverHeals}` : '');

        if (nextText !== lastRenderedText) {
          lastRenderedText = nextText;
          infoEl.textContent = nextText;
        }
      } catch (_) {
      } finally {
        refreshing = false;
      }
    }

    if (document.documentElement) build();
    else document.addEventListener('DOMContentLoaded', build, { once: true });

    return {
      sync,
      refresh,
      markDirty,
      build,
      rebuild,
      setMinimized,
      toggleHudVisibility,
      connected: () => Boolean(root && root.isConnected),
      refreshActive: () => refreshRunner.isActive(),
      notice: (text, ttl) => setNotice(text, ttl),
    };
  })();

  probe.hud = hud;

  probe.diag = () => {
    try {
      return {
        version: probe.version,
        updatedAt: probe.updatedAt,
        uptimeMs: Math.round(performance.now() - START_AT),
        phase: probe.session?.phase ?? null,
        net: Boolean(getActiveNet()),
        sessionCount: probe.sessions.length,
        worldReady: isWorldReady(getActiveNet()),
        channelHooked: isChannelHooked(probe.channel),
        wsHooked: wsHookInstalled && Boolean(wsWrappedFn),
        cmdStrategy: commandRouter.preferred,
        target: bot.getTarget(),
        timers: bot.timers(),
        dmg: { on: cfg.dmgEnabled, mul: cfg.dmgMul, applied: damageMultiplier.st.boosted },
        god: { on: cfg.godMode, healed: godMode.st.healed },
        hud: {
          visible: cfg.hudVisible,
          minimized: cfg.hudMinimized,
          connected: hud.connected(),
          refreshing: hud.refreshActive(),
        },
        compat: {
          unlockScript: Boolean(window.__kuroUnlock),
          icePolicy: window.__kuroUnlock?.cfg?.webrtcPolicy ?? null,
          vpnMode: window.__kuroUnlock?.cfg?.vpnMode ?? null,
          topFrame: IS_TOP,
        },
      };
    } catch (err) {
      return { version: probe.version, error: errText(err) };
    }
  };

  probe.selfTest = () => {
    const out = { version: probe.version };
    const mark = (key, value) => {
      out[key] = Boolean(value);
    };
    try {
      const net = getActiveNet();
      const game = net?.game;
      const player = game?.player;
      const mobs = net?.mobs?.byOid;

      mark('net', net);
      mark('worldReady', isWorldReady(net));
      mark('mobs.byOid', mobs);
      mark('mobs.values', typeof mobs?.values === 'function');
      mark('player.vc.setActive', typeof player?.vc?.setActive === 'function');
      mark('flushMovement', typeof net?.flushMovement === 'function');
      mark('skills.keyDown', typeof game?.skills?.keyDown === 'function');
      mark('mapId', game?.mapId != null);
      mark('mapBounds', Boolean(getMapBounds(net, player)));
      mark('hudConnected', hud.connected());
      mark(
        'channelApi',
        ['changeChannel', 'switchChannel', 'setChannel'].some(
          (n) => typeof game?.[n] === 'function' || typeof net?.[n] === 'function'
        )
      );
      mark(
        'healApi',
        ['heal', 'setHp'].some(
          (n) => typeof game?.[n] === 'function' || typeof player?.[n] === 'function'
        )
      );
      mark(
        'sendApi',
        SEND_METHODS.some((n) => typeof net?.[n] === 'function')
      );
      mark(
        'chatInput',
        Boolean(
          document.querySelector(
            'input[type="text"][placeholder*="chat" i], input[type="text"][id*="chat" i], input.chat-input'
          )
        )
      );
    } catch (err) {
      out.error = errText(err);
    }
    return out;
  };

  probe.reinject = () => {
    clearAllActionTimers();
    bot.resetTarget();
    hud.rebuild();
    godMode.setEnabled(cfg.godMode);
    if (probe.channel) ensureChannelHook(probe.channel);
    bot.refresh();
    hud.sync();
    log(`Trainer Bot v${VERSION} re-synced cleanly.`);
  };

  godMode.setEnabled(cfg.godMode);
  bot.refresh();

  log(`Trainer Bot v${VERSION} loaded. Educational use only.`);
})();
