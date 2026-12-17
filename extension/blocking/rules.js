import { atLocalTime, isClockTime } from "../schedule.js";
import { localDay, offsetDay } from "../tracking.js";
import { defaultChime, defaultNotice, readChime, readNotice } from "./alert-options.js";

export const MINUTE = 60_000;
export const MAX_RULES = 50;
export const MAX_TARGETS = 50;
export const MAX_CODE_LENGTH = 50;
export const MAX_PHOTO_BYTES = 1_500_000;
export const DEFAULT_MESSAGE = "Take a break. You can come back when this block ends.";
export const ACTIVE_POLICIES = ["allow", "self", "all"];
const lockModes = ["none", "timer", "schedule", "emergency"];
const confirmations = ["immediate", "wait", "code", "either"];
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const clean = (value, length) => typeof value === "string" ? value.trim().slice(0, length) : "";

function whole(value, min, max, label) {
  if (Number.isInteger(value) && value >= min && value <= max) return value;
  throw new Error("Enter a whole number from " + min + " to " + max + " for " + label + ".");
}

export function webUrl(value) {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    url.hostname = url.hostname.replace(/\.$/, "");
    return url;
  } catch {
    return null;
  }
}

export function readTargets(lines) {
  const values = typeof lines === "string" ? lines.split(/\r?\n/).map(line => line.trim()).filter(Boolean) : [];
  if (!values.length || values.length > MAX_TARGETS) {
    throw new Error("Enter 1 to " + MAX_TARGETS + " domains or full URLs, one per line.");
  }
  const targets = new Map();
  for (const value of values) {
    if (value.length > 2048 || /\s/.test(value)) throw new Error("Enter a domain or a full HTTP or HTTPS URL on each line.");
    const exact = /^https?:\/\//i.test(value);
    const url = webUrl(exact ? value : "https://" + value);
    if (!url || !/^[a-z0-9.-]+$/i.test(url.hostname) || (!exact && /[/:?#@\\%]/.test(value))) {
      throw new Error("Use a domain like example.com or a full URL like https://example.com/page.");
    }
    const key = exact ? url.href : url.hostname;
    targets.set(key, { type: exact ? "url" : "domain", value: key });
  }
  return [...targets.values()];
}

export function matchesTarget(target, url) {
  if (!url) return false;
  return target.type === "url" ? url.href === target.value
    : url.hostname === target.value || url.hostname.endsWith("." + target.value);
}

export const matchesRule = (rule, url) => rule.targets.some(target => matchesTarget(target, url));

export function permissionsFor(targets) {
  const origins = new Set();
  for (const target of targets) {
    if (target.type === "url") {
      const url = webUrl(target.value);
      origins.add(url.protocol + "//" + url.hostname + "/*");
    } else {
      const subdomains = target.value.includes(".") && !/^\d+(?:\.\d+){3}$/.test(target.value);
      const host = (subdomains ? "*." : "") + target.value;
      for (const scheme of ["http", "https"]) origins.add(scheme + "://" + host + "/*");
    }
  }
  return { permissions: ["scripting"], origins: [...origins] };
}

export function readSchedule(value) {
  const days = Array.isArray(value?.days) ? [...new Set(value.days)].sort() : [];
  if (!days.length || !days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)
    || !isClockTime(value.start) || !isClockTime(value.end)) {
    throw new Error("Choose at least one day and enter both times.");
  }
  return { days, start: value.start, end: value.end };
}

// Days are the local days on which the window starts. Keep individual windows
// separate so a pause can skip one occurrence, including an overnight one.
export function scheduleAt(schedule, at) {
  const today = localDay(at);
  for (let i = -1; i <= 7; i++) {
    const day = offsetDay(today, i);
    if (!schedule.days.includes(new Date(day + "T12:00:00").getDay())) continue;
    const start = atLocalTime(day, schedule.start);
    const end = atLocalTime(schedule.end <= schedule.start ? offsetDay(day, 1) : day, schedule.end);
    if (end <= at || end <= start) continue;
    return start <= at ? { start, end } : { next: start };
  }
  return {};
}

export function readLock(value, previous, at) {
  if (!lockModes.includes(value?.mode)) throw new Error("Choose when changes should be locked.");
  switch (value.mode) {
    case "timer": {
      const minutes = whole(value.minutes, 1, 525_600, "the lock duration");
      const until = previous?.mode === "timer" && previous.minutes === minutes && !value.restart
        ? previous.until : at + minutes * MINUTE;
      return { mode: "timer", minutes, until };
    }
    case "schedule":
      return { mode: "schedule", schedule: readSchedule(value.schedule) };
    default:
      return { mode: value.mode };
  }
}

export function defaultOptions() {
  return {
    activePolicy: "allow", editLock: { mode: "none" }, codeLength: 12,
    codeLengthPolicy: { whenIdle: true, whileActive: false, confirmation: "immediate", waitMinutes: 5 },
    syncAppearance: true, preset: "", notice: defaultNotice(), chime: defaultChime(),
  };
}

export function restoreCodeOptions(saved) {
  const defaults = defaultOptions();
  return {
    ...defaults,
    ...saved,
    codeLength: Number.isInteger(saved.codeLength) && saved.codeLength >= 4
      ? Math.min(saved.codeLength, MAX_CODE_LENGTH) : defaults.codeLength,
    codeLengthPolicy: saved.codeLengthPolicy ?? defaults.codeLengthPolicy,
  };
}

function readCodeLengthPolicy(value) {
  if (!confirmations.includes(value.confirmation)) throw new Error("Choose how to confirm a code length change.");
  return {
    whenIdle: value.whenIdle === true, whileActive: value.whileActive === true, confirmation: value.confirmation,
    waitMinutes: whole(value.waitMinutes, 1, 1_440, "the confirmation wait"),
  };
}

export function readCodeLength(length) {
  return whole(length, 4, MAX_CODE_LENGTH, "the unlock code length");
}

export function readOptions(value, previous, at) {
  if (!ACTIVE_POLICIES.includes(value?.activePolicy)) throw new Error("Choose what happens to editing during a block.");
  const preset = clean(value.preset, 100);
  if (preset && !/^(preset|theme):[\w-]+$/.test(preset)) throw new Error("Choose a saved preset or a bundled theme.");
  return {
    activePolicy: value.activePolicy,
    editLock: readLock(value.editLock, previous.editLock, at),
    codeLength: previous.codeLength,
    codeLengthPolicy: value.codeLengthPolicy ? readCodeLengthPolicy(value.codeLengthPolicy) : previous.codeLengthPolicy,
    syncAppearance: value.syncAppearance !== false,
    preset,
    notice: readNotice(value.notice, previous.notice ?? defaultNotice()),
    chime: readChime(value.chime, previous.chime ?? defaultChime()),
  };
}

export function readRule(value, previous, at) {
  const name = clean(value?.name, 80);
  if (!name) throw new Error("Name this blocker.");
  if (!["default", ...ACTIVE_POLICIES].includes(value.onActive)) throw new Error("Choose how this blocker handles edits.");
  let trigger;
  const kind = value.trigger?.kind;
  if (kind === "time") {
    const countMode = value.trigger.countMode === "continuous" ? "continuous" : "cumulative";
    trigger = {
      kind, minutes: whole(value.trigger.minutes, 1, 10_080, "the browsing limit"), countMode,
      ...(countMode === "continuous" ? { resetMinutes: whole(value.trigger.resetMinutes, 0, 10_080, "the time away before a reset") } : {}),
      ...(value.trigger.pauseWhileIdle === true ? { pauseWhileIdle: true } : {}),
    };
  } else if (kind === "launches") {
    trigger = { kind, count: whole(value.trigger.count, 1, 200, "the launch limit"),
      minutes: whole(value.trigger.minutes, 1, 10_080, "the launch window") };
  } else if (kind === "schedule") {
    trigger = { kind, schedule: readSchedule(value.trigger.schedule) };
  } else {
    throw new Error("Choose what starts this block.");
  }
  return {
    id: previous?.id ?? crypto.randomUUID(), name, enabled: value.enabled === true,
    targets: readTargets(value.targets), trigger,
    blockMinutes: kind === "schedule" ? 0 : whole(value.blockMinutes, 1, 10_080, "the block duration"),
    message: clean(value.message, 320), photoName: previous?.photoName ?? "",
    onActive: value.onActive, editLock: readLock(value.editLock, previous?.editLock, at),
    allowIndividualUnlock: value.allowIndividualUnlock === true,
    chime: ["on", "off"].includes(value.chime) ? value.chime : "default",
  };
}

export function readPause(value) {
  return whole(value, 1, 10_080, "the pause");
}

export function createCode(length) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), byte => alphabet[byte % alphabet.length]).join("");
}

export function checkCode(challenge, value, at) {
  return Boolean(challenge && at < challenge.expires && challenge.id === value?.id
    && typeof value.code === "string" && value.code.trim().toUpperCase() === challenge.code);
}
