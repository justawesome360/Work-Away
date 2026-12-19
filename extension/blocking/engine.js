import { defaultOptions, matchesRule, matchesTarget, MINUTE, scheduleAt, webUrl } from "./rules.js";

export function createState() {
  return { rules: [], options: defaultOptions(), cycles: {}, revision: 0, last: null };
}

export function ruleStatus(rule, cycle, at) {
  if (!rule.enabled) return { mode: "off" };
  if (cycle?.pauseUntil > at) return { mode: "paused", until: cycle.pauseUntil };
  if (cycle?.skipUntil > at) return { mode: "skipped", until: cycle.skipUntil };
  if (rule.trigger.kind === "schedule") {
    const { end, next } = scheduleAt(rule.trigger.schedule, at);
    return end ? { mode: "blocked", until: end } : { mode: "waiting", next };
  }
  if (cycle?.blockUntil > at) return { mode: "blocked", until: cycle.blockUntil };
  const resetAt = awayDeadline(rule, cycle);
  return { mode: "ready", used: resetAt !== undefined && resetAt <= at ? 0 : cycle?.used ?? 0,
    launches: cycle?.launches?.length ?? 0, ...(resetAt > at ? { resetAt } : {}) };
}

export function lockStatus(lock, at) {
  if (lock.mode === "emergency") return { mode: "emergency" };
  if (lock.mode === "timer" && lock.until > at) return { mode: "timer", until: lock.until };
  if (lock.mode === "schedule") {
    const { end } = scheduleAt(lock.schedule, at);
    if (end) return { mode: "schedule", until: end };
  }
  return null;
}

export function blockingStatuses(state, at) {
  return state.rules.map(rule => ({ rule, ...ruleStatus(rule, state.cycles[rule.id], at) }));
}

function blockApproaching(state, { rule, mode, used, next }, at, lead) {
  if (mode === "waiting") return next > at && next - at <= lead;
  if (mode !== "ready" || rule.trigger.kind !== "time") return false;
  // Leaving the page freezes the countdown. Editing the rule still requires
  // an unlock until the browsing counter resets or the block begins.
  const cycle = state.cycles[rule.id];
  const reset = awayDeadline(rule, cycle);
  const started = used > 0 || (cycle?.started !== undefined && (reset === undefined || reset > at));
  return started && rule.trigger.minutes * MINUTE - used <= lead;
}

export function locksFor(state, statuses, at, unlocked, allowed) {
  if (unlocked) return { global: null, individual: {} };
  let global = lockStatus(state.options.editLock, at);
  let approachingGlobal = null;
  const individual = {};
  for (const status of statuses) {
    const { rule, mode, until } = status;
    const { scope, seconds } = rule.preBlockLock ?? state.options.preBlockLock ?? {};
    const local = lockStatus(rule.editLock, at);
    if (local) individual[rule.id] = local;
    if (mode === "blocked") {
      const action = rule.onActive === "default" ? state.options.activePolicy : rule.onActive;
      if (action === "all") global ??= { mode: "active", until, name: rule.name };
      if (action === "self") individual[rule.id] ??= { mode: "active", until, name: rule.name };
    } else if ((scope === "self" || scope === "all") && allowed?.has(rule.id)
      && blockApproaching(state, status, at, seconds * 1000)) {
      const lock = { mode: "upcoming", name: rule.name };
      if (scope === "all") approachingGlobal ??= lock;
      else individual[rule.id] ??= lock;
    }
  }
  return { global: global ?? approachingGlobal, individual };
}

export function blocksFor(url, statuses, allowed) {
  if (!url) return [];
  return statuses.filter(({ rule, mode }) => mode === "blocked" && allowed.has(rule.id) && matchesRule(rule, url))
    .sort((a, b) => b.until - a.until);
}

function entersTarget(rule, url, previousUrl) {
  if (!previousUrl) return true;
  if (rule.targets.some(target => target.type === "url" && matchesTarget(target, url))) return true;
  return !matchesRule(rule, previousUrl)
    && rule.targets.some(target => target.type === "path" && matchesTarget(target, url));
}

function awayDeadline(rule, cycle) {
  if (rule.trigger.countMode === "continuous" && cycle?.awaySince !== undefined) {
    return cycle.awaySince + rule.trigger.resetMinutes * MINUTE;
  }
}

function cleanCycle(cycle, rule, at) {
  if (!cycle) return {};
  if (cycle.blockUntil && cycle.blockUntil <= at) return {};
  if (cycle.skipUntil && cycle.skipUntil <= at) return {};
  if (cycle.pauseUntil && cycle.pauseUntil <= at) return cycle.skipUntil > at ? { skipUntil: cycle.skipUntil } : {};
  if (awayDeadline(rule, cycle) <= at) return {};
  if (cycle.launches?.length) {
    const earliest = at - rule.trigger.minutes * MINUTE;
    const launches = cycle.launches.filter(time => time > earliest && time <= at);
    if (launches.length !== cycle.launches.length) return launches.length ? { launches } : {};
  }
  return cycle;
}

// Advance the clock for the page that was in the foreground during the last
// observation. Only the user's current focused web tab starts a new interval.
// Discard long gaps caused by sleep or shutdown and never log page URLs here.
export function advanceBlocking(state, { at, foreground, launch, sameDocumentFrom, session, allowed, idle = false }) {
  const previous = state.last;
  const elapsed = previous?.session === session ? at - previous.at : 0;
  const credit = elapsed > 0 && elapsed <= 90_000 ? elapsed : 0;
  const interrupted = previous && (previous.session !== session || elapsed < 0 || elapsed > 90_000);
  const launchUrl = webUrl(launch);
  const previousUrl = webUrl(sameDocumentFrom);
  const cycles = {};
  let changed = false;
  const previouslyRunning = new Set(previous?.running);
  const previouslyIdle = new Set(previous?.idle);
  for (const rule of state.rules) {
    if (!rule.enabled) continue;
    const old = state.cycles[rule.id];
    let cycle = cleanCycle(old, rule, at);
    if (interrupted && (cycle.started !== undefined || cycle.used) && rule.trigger.countMode === "continuous" &&
        (previouslyRunning.has(rule.id) || (previous?.session !== session && previouslyIdle.has(rule.id)))) {
      const awaySince = Math.min(previous.at, at);
      cycle = cleanCycle({ ...cycle, awaySince }, rule, at);
    }
    if (rule.trigger.kind === "time" && credit && previouslyRunning.has(rule.id) && allowed.has(rule.id)
        && ruleStatus(rule, cycle, at).mode === "ready") {
      const used = (cycle.used ?? 0) + credit;
      cycle = used >= rule.trigger.minutes * MINUTE ? { blockUntil: at + rule.blockMinutes * MINUTE }
        : { used, started: cycle.started ?? previous.at };
    }
    if (Object.keys(cycle).length) cycles[rule.id] = cycle;
    if (cycles[rule.id] !== old) changed = true;
  }
  const next = { ...state, cycles };
  const statuses = blockingStatuses(next, at);
  if (launchUrl && !blocksFor(launchUrl, statuses, allowed).length) {
    for (const { rule, mode } of statuses) {
      if (mode !== "ready" || rule.trigger.kind !== "launches" || !allowed.has(rule.id) || !matchesRule(rule, launchUrl)) continue;
      if (!entersTarget(rule, launchUrl, previousUrl)) continue;
      const launches = [...(cycles[rule.id]?.launches ?? []), at];
      cycles[rule.id] = launches.length >= rule.trigger.count ? { blockUntil: at + rule.blockMinutes * MINUTE } : { launches };
      changed = true;
    }
  }
  const url = webUrl(foreground);
  const current = blockingStatuses(next, at);
  const present = blocksFor(url, current, allowed).length ? [] : current
    .filter(({ rule, mode }) => mode === "ready" && rule.trigger.kind === "time" && allowed.has(rule.id) && matchesRule(rule, url))
    .map(({ rule }) => rule);
  const waiting = idle ? present.filter(rule => rule.trigger.pauseWhileIdle).map(rule => rule.id) : [];
  const running = present.filter(rule => !waiting.includes(rule.id)).map(rule => rule.id);
  for (const { rule } of current) {
    const cycle = cycles[rule.id];
    if (running.includes(rule.id) || waiting.includes(rule.id)) {
      if (cycle?.started !== undefined && cycle.awaySince === undefined) continue;
      if (!cycle && !running.includes(rule.id)) continue;
      cycles[rule.id] = { used: cycle?.used ?? 0, started: cycle?.started ?? at };
    } else if (rule.trigger.countMode === "continuous" && cycle?.started !== undefined && cycle.awaySince === undefined) {
      if (rule.trigger.resetMinutes) cycles[rule.id] = { ...cycle, awaySince: at };
      else delete cycles[rule.id];
    } else continue;
    changed = true;
  }
  const last = running.length || waiting.length ? { at, session, running, ...(waiting.length ? { idle: waiting } : {}) } : null;
  if (last || previous) changed = true;
  return changed ? { ...next, last } : state;
}

export function pausedCycle(rule, until) {
  const skipUntil = rule.trigger.kind === "schedule" ? scheduleAt(rule.trigger.schedule, until).end : undefined;
  return { pauseUntil: until, ...(skipUntil ? { skipUntil } : {}) };
}

// One alarm covers countdowns, schedule boundaries and pause expiration.
// The normal tracker heartbeat reconciles missed alarms and machine wake-up.
export function nextBlockingEvent(state, statuses, at) {
  let next = Infinity;
  const consider = candidate => {
    if (candidate > at) next = Math.min(next, candidate);
  };
  for (const { rule, mode, until, next: start, used, resetAt } of statuses) {
    consider(until);
    consider(start);
    consider(resetAt);
    if (mode === "ready" && state.last?.running.includes(rule.id)) {
      consider(at + rule.trigger.minutes * MINUTE - used);
    }
  }
  return next;
}

// Count completed web launches and same-document URL changes once. Loading
// status may arrive without a URL and a single navigation emits several events.
export function launchSignal(previous, change, tab) {
  const url = webUrl(tab.url);
  if (!url) return { reset: true };
  if (change.status === "loading" || tab.status === "loading") {
    return { state: { href: url.href, loading: true } };
  }
  if (change.status === "complete" || change.url) {
    const changed = previous?.href !== url.href;
    const launch = previous?.loading || changed;
    const before = webUrl(previous?.href);
    // Same-document navigation can enter a page-specific target. The old URL
    // lets a path rule distinguish entering its scope from changing a query.
    const sameDocumentFrom = launch && !previous?.loading && before?.hostname === url.hostname ? before.href : undefined;
    return { state: { href: url.href, loading: false }, ...(launch ? { launch: url.href, sameDocumentFrom } : {}) };
  }
  return {};
}
