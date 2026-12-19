import { atLocalTime, isClockTime } from "../schedule.js";
import { localDay, offsetDay } from "../tracking.js";
import { defaultChime, defaultNotice, readChime, readNotice } from "./alert-options.js";

export const MINUTE = 60_000;
export const MAX_RULES = 50;
export const MAX_TARGETS = 50;
export const MAX_CODE_LENGTH = 50;
export const MAX_CODE_WAIT_SECONDS = 1_440 * 60;
export const MAX_LOCK_SECONDS = 525_600 * 60;
export const MAX_PRE_BLOCK_SECONDS = 86_400;
export const MAX_PHOTO_BYTES = 1_500_000;
export const DEFAULT_MESSAGE = "Take a break. You can come back when this block ends.";
export const ACTIVE_POLICIES = ["allow", "self", "all"];
const lockModes = ["none", "timer", "schedule", "emergency"];
const confirmations = ["immediate", "wait", "code", "either"];
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_ADDRESS_LENGTH = 8192;
const DEFAULT_PRE_BLOCK_SECONDS = 60;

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

const ipHost = host => host.startsWith("[") || /^\d+(?:\.\d+){3}$/.test(host);
const domainSubdomains = host => host.includes(".") && !ipHost(host);

function addressDetails(url) {
  // URL.search and URL.hash both drop a delimiter when its value is empty.
  const suffix = url.href.slice(url.origin.length + url.pathname.length);
  const fragment = suffix.indexOf("#");
  return fragment < 0 ? { search: suffix, hash: "" }
    : { search: suffix.slice(0, fragment), hash: suffix.slice(fragment) };
}

function parseAddress(value) {
  if (value.length > MAX_ADDRESS_LENGTH || /[\u0000-\u001f\u007f\\]/.test(value)) return null;
  const [, prefix = "", wildcard = "", authority, suffix] = /^((?:https?:)?\/\/)?(\*\.)?([^/?#]+)(.*)$/i.exec(value) ?? [];
  const host = /^(?:\[[\da-f:.]+\]|[^\s:@*\[\]]+)(?::(\d+))?$/i.exec(authority ?? "");
  if (!host) return null;
  const hasScheme = prefix !== "" && prefix !== "//";
  const url = webUrl((hasScheme ? prefix : "https://") + authority + suffix);
  if (!url || !/^(?:[a-z\d_.-]+|\[[\da-f:.]+\])$/i.test(url.hostname) || (wildcard && ipHost(url.hostname))) return null;
  return { url, protocol: hasScheme ? url.protocol : "", subdomains: Boolean(wildcard),
    port: host[1] === undefined ? "" : String(Number(host[1])), suffix };
}

function parseTarget(value) {
  const modifier = /^(path|query):/i.exec(value);
  const mode = modifier?.[1].toLowerCase();
  const address = parseAddress(modifier ? value.slice(modifier[0].length).trim() : value);
  if (!address) return null;
  const { url, protocol, subdomains, port, suffix } = address;
  if (protocol && !subdomains && !mode) return { type: "url", value: url.href };
  if (!protocol && !mode && !port && !suffix && (!subdomains || domainSubdomains(url.hostname))) {
    return { type: "domain", value: url.hostname };
  }
  const queryParams = mode === "query" ? [...url.searchParams] : undefined;
  if (queryParams && (!queryParams.length || queryParams.some(([name]) => !name))) return null;
  const { search, hash } = mode === "path" ? { search: "", hash: "" } : addressDetails(url);
  const host = (subdomains ? "*." : "") + url.hostname + (port ? ":" + port : "");
  const prefix = (mode ? mode + ":" : "") + (protocol ? protocol + "//" : "");
  return { type: "path", value: prefix + host + url.pathname + search + hash,
    host: url.hostname, protocol, subdomains, port, pathname: url.pathname, search, hash,
    ...(queryParams && { queryParams }) };
}

export function readTargets(lines, { optional = false } = {}) {
  const targets = new Map();
  const entries = typeof lines === "string" ? lines.split(/\r?\n/) : [];
  let count = 0;
  for (const [index, line] of entries.entries()) {
    const value = line.trim();
    if (!value) continue;
    if (++count > MAX_TARGETS) throw new Error("Enter up to " + MAX_TARGETS + " entries, one per line.");
    const target = parseTarget(value);
    if (!target || target.value.length > MAX_ADDRESS_LENGTH) {
      const help = /^query:/i.test(value) ? "Use query:example.com/page?name=value with a named query parameter."
        : "Enter a domain, an address with a path, or a full HTTP or HTTPS URL.";
      throw new Error("Check line " + (index + 1) + ". " + help);
    }
    targets.set(target.value, target);
  }
  if (!targets.size && !optional) throw new Error("Enter at least one website or URL.");
  return [...targets.values()];
}

export function readTestUrl(value) {
  const address = parseAddress(value.trim());
  if (!address || address.subdomains) throw new Error("Enter an HTTP or HTTPS page address to test.");
  return address.url;
}

const matchesHost = (host, target, subdomains) => host === target || (subdomains && host.endsWith("." + target));

export function matchesTarget(target, url) {
  if (!url) return false;
  if (target.type === "url") return url.href === target.value;
  if (target.type === "domain") return matchesHost(url.hostname, target.value, true);
  if (target.type !== "path" || !matchesHost(url.hostname, target.host, target.subdomains)) return false;
  if (target.protocol && url.protocol !== target.protocol) return false;
  if (target.port && target.port !== (url.port || (url.protocol === "https:" ? "443" : "80"))) return false;
  if (target.search || target.hash) {
    if (url.pathname !== target.pathname) return false;
    const { search, hash } = addressDetails(url);
    const matchesQuery = target.queryParams
      ? target.queryParams.every(([name, value]) => url.searchParams.has(name, value))
      : !target.search || search === target.search;
    return matchesQuery && (!target.hash || hash === target.hash);
  }
  const prefix = target.pathname.endsWith("/") ? target.pathname : target.pathname + "/";
  return url.pathname === target.pathname || url.pathname.startsWith(prefix);
}

export const matchesRule = (rule, url) => rule.targets.some(target => matchesTarget(target, url))
  && !rule.exceptions?.some(target => matchesTarget(target, url));

export function permissionsFor(targets) {
  const origins = new Set();
  for (const target of targets) {
    if (target.type === "url") {
      const url = webUrl(target.value);
      origins.add(url.protocol + "//" + url.hostname + "/*");
    } else {
      const path = target.type === "path";
      const subdomains = path ? target.subdomains : domainSubdomains(target.value);
      const host = (subdomains ? "*." : "") + (path ? target.host : target.value);
      const protocols = path && target.protocol ? [target.protocol] : ["http:", "https:"];
      for (const protocol of protocols) origins.add(protocol + "//" + host + "/*");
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
      const seconds = value.seconds === undefined
        ? whole(value.minutes, 1, MAX_LOCK_SECONDS / 60, "the lock duration in minutes") * 60
        : whole(value.seconds, 1, MAX_LOCK_SECONDS, "the lock duration in seconds");
      const previousSeconds = previous?.seconds ?? (previous?.minutes ?? 0) * 60;
      const until = previous?.mode === "timer" && previousSeconds === seconds && !value.restart
        ? previous.until : at + seconds * 1000;
      return { mode: "timer", ...(seconds % 60 === 0 ? { minutes: seconds / 60 } : { seconds }), until };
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
    preBlockLock: { scope: "none", seconds: DEFAULT_PRE_BLOCK_SECONDS },
    codeLengthPolicy: { whenIdle: true, whileActive: false, confirmation: "immediate", waitMinutes: 5 },
    syncAppearance: true, preset: "", notice: defaultNotice(), chime: defaultChime(),
  };
}

export function restoreCodeOptions(saved) {
  const defaults = defaultOptions();
  return {
    ...defaults,
    ...saved,
    chime: { ...defaults.chime, ...saved.chime },
    codeLength: Number.isInteger(saved.codeLength) && saved.codeLength >= 4
      ? Math.min(saved.codeLength, MAX_CODE_LENGTH) : defaults.codeLength,
    preBlockLock: saved.preBlockLock ?? defaults.preBlockLock,
    codeLengthPolicy: saved.codeLengthPolicy ?? defaults.codeLengthPolicy,
  };
}

function readCodeLengthPolicy(value) {
  if (!confirmations.includes(value.confirmation)) throw new Error("Choose how to confirm a code length change.");
  const seconds = value.waitSeconds === undefined
    ? whole(value.waitMinutes, 1, MAX_CODE_WAIT_SECONDS / 60, "the confirmation wait in minutes") * 60
    : whole(value.waitSeconds, 1, MAX_CODE_WAIT_SECONDS, "the confirmation wait in seconds");
  return {
    whenIdle: value.whenIdle === true, whileActive: value.whileActive === true, confirmation: value.confirmation,
    ...(seconds % 60 === 0 ? { waitMinutes: seconds / 60 } : { waitSeconds: seconds }),
  };
}

export function readCodeLength(length) {
  return whole(length, 4, MAX_CODE_LENGTH, "the unlock code length");
}

function readPreBlockLock(value, previous, restore) {
  if (value === undefined) return previous;
  if (!["none", "self", "all"].includes(value?.scope)) throw new Error("Choose which blockers to lock before a block.");
  const seconds = value.scope === "none" && !restore ? previous?.seconds ?? DEFAULT_PRE_BLOCK_SECONDS
    : whole(value.seconds, 1, MAX_PRE_BLOCK_SECONDS, "the time before a block");
  return { scope: value.scope, seconds };
}

export function readOptions(value, previous, at, { restore = false } = {}) {
  if (!ACTIVE_POLICIES.includes(value?.activePolicy)) throw new Error("Choose what happens to editing during a block.");
  const preset = clean(value.preset, 100);
  if (preset && !/^(preset|theme):[\w-]+$/.test(preset)) throw new Error("Choose a saved preset or a bundled theme.");
  return {
    activePolicy: value.activePolicy,
    editLock: readLock(value.editLock, previous.editLock, at),
    codeLength: previous.codeLength,
    preBlockLock: readPreBlockLock(value.preBlockLock, previous.preBlockLock ?? defaultOptions().preBlockLock, restore),
    codeLengthPolicy: value.codeLengthPolicy ? readCodeLengthPolicy(value.codeLengthPolicy) : previous.codeLengthPolicy,
    syncAppearance: value.syncAppearance !== false,
    preset,
    notice: readNotice(value.notice, previous.notice ?? defaultNotice(), restore),
    chime: readChime(value.chime, previous.chime ?? defaultChime(), restore),
  };
}

export function readRule(value, previous, at, { restore = false } = {}) {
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
  const preBlockLock = value.preBlockLock === null ? undefined
    : readPreBlockLock(value.preBlockLock, previous?.preBlockLock, restore);
  return {
    id: previous?.id ?? crypto.randomUUID(), name, enabled: value.enabled === true,
    targets: readTargets(value.targets), exceptions: readTargets(value.exceptions, { optional: true }), trigger,
    blockMinutes: kind === "schedule" ? 0 : whole(value.blockMinutes, 1, 10_080, "the block duration"),
    message: clean(value.message, 320), photoName: previous?.photoName ?? "",
    onActive: value.onActive, editLock: value.editLock === undefined ? previous?.editLock ?? { mode: "none" }
      : readLock(value.editLock, previous?.editLock, at),
    ...(preBlockLock && { preBlockLock }),
    allowIndividualUnlock: value.allowIndividualUnlock === true,
    chime: ["on", "off"].includes(value.chime) ? value.chime : "default",
  };
}

export function readPause(value) {
  return whole(value, 1, 10_080, "the pause");
}

export function cycleKey(rule) {
  const { pauseWhileIdle, ...trigger } = rule.trigger;
  return JSON.stringify([rule.enabled, trigger, rule.targets, rule.exceptions ?? [], rule.blockMinutes]);
}

export function readBlockingPhoto(photo) {
  if (photo == null) return photo;
  const data = photo.data;
  if (typeof data !== "string" || data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4
      || data.length % 4 !== 0 || !/^[a-z0-9+/]+={0,2}$/i.test(data)) throw new Error("Choose a smaller photo.");
  const header = atob(data.slice(0, 16));
  if (!header.startsWith("RIFF") || header.slice(8, 12) !== "WEBP") throw new Error("Choose a valid photo.");
  return { name: typeof photo.name === "string" ? photo.name.slice(0, 100) : "Photo", data };
}

export function createCode(length) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), byte => alphabet[byte % alphabet.length]).join("");
}

export function checkCode(challenge, value, at) {
  return Boolean(challenge && at < challenge.expires && challenge.id === value?.id
    && typeof value.code === "string" && value.code.trim().toUpperCase() === challenge.code);
}
