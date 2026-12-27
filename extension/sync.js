import { makeBackup, readBackup } from "./backup.js";
import { localDay, offsetDay } from "./tracking.js";

export const SYNC_ALARM = "history-sync";
const devicePattern = /^[a-z0-9-]{1,64}$/i;
const maximumBytes = 32 * 1024 * 1024;
const setupKey = "historySync";

export function syncEndpoint(value) {
  const url = new URL(typeof value === "string" ? value.trim() : "");
  const isLoopback = ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) ||
    url.username || url.password || url.search || url.hash) {
    throw new Error("Enter an HTTPS sync URL or a local loopback HTTP URL.");
  }
  if (url.pathname === "/") url.pathname = "/sync";
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url.href;
}

export function syncOrigin(endpoint) {
  const url = new URL(endpoint);
  return `${url.protocol}//${url.hostname}/*`;
}

export async function syncSetup() {
  return (await chrome.storage.local.get(setupKey))[setupKey] ?? {};
}

export async function syncStatus() {
  const { endpoint, auto, titles, lastSync, error } = await syncSetup();
  return { endpoint, auto, titles, lastSync, error };
}

export async function configureSync(values) {
  const current = await syncSetup();
  if (values.disabled) {
    await chrome.storage.local.remove(setupKey);
    await chrome.alarms.clear(SYNC_ALARM);
    if (current.endpoint) await chrome.permissions.remove({ origins: [syncOrigin(current.endpoint)] });
    return {};
  }
  const endpoint = syncEndpoint(values.endpoint);
  const token = values.token?.trim() || (endpoint === current.endpoint ? current.token : "");
  if (typeof token !== "string" || !/^[!-~]{24,256}$/.test(token)) throw new Error("Enter the server’s sync token.");
  if (!await chrome.permissions.contains({ origins: [syncOrigin(endpoint)] })) {
    throw new Error("Allow access to this sync server first.");
  }
  const sameServer = endpoint === current.endpoint && token === current.token;
  const setup = { endpoint, token, auto: values.auto === true, titles: values.titles === true,
    device: current.device ?? crypto.randomUUID(),
    revisions: sameServer ? current.revisions ?? {} : {},
    ...(sameServer && current.lastSync ? { lastSync: current.lastSync } : {}),
  };
  await chrome.storage.local.set({ [setupKey]: setup });
  if (setup.auto) await chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 15 });
  else await chrome.alarms.clear(SYNC_ALARM);
  if (current.endpoint && syncOrigin(current.endpoint) !== syncOrigin(endpoint)) {
    await chrome.permissions.remove({ origins: [syncOrigin(current.endpoint)] });
  }
  return syncStatus();
}

function withoutTitle(row) {
  if (!row.tabTitle) return row;
  const { tabTitle, ...rest } = row;
  return rest;
}

function localParts(row, device) {
  if (row.durationMs !== undefined) return [{ ...row, syncSource: device }];
  const parts = [];
  for (let day = localDay(row.start), at = row.start; at < row.end; day = offsetDay(day, 1)) {
    const next = Math.min(row.end, Date.parse(offsetDay(day, 1) + "T00:00:00"));
    if (next > at) parts.push({ ...row, day, start: at, end: next, syncSource: device });
    at = Math.max(at, next);
  }
  return parts;
}

async function jsonResponse(response, maximum) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The sync server returned an empty response.");
  let total = 0;
  const chunks = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximum) throw new Error("The sync response is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(await new Blob(chunks).text());
}

export async function exchangeHistory(setup, { sessions, edits, categories, notes }, apply, signal) {
  const { token, endpoint, device, titles, revisions } = setup;
  if (!endpoint) throw new Error("Set up a sync server first.");
  async function request(path, method = "GET", body) {
    const timeout = AbortSignal.timeout(20_000);
    const response = await fetch(endpoint + path, {
      method, body, headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
      redirect: "error", credentials: "omit", cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error(`The sync server returned HTTP ${response.status}.`);
    return response;
  }
  const includeTitle = titles ? row => row : withoutTitle;
  // Keep the v3 envelope accepted by existing sync servers.
  const snapshot = makeBackup(sessions.filter(row => !row.syncSource).map(includeTitle),
    edits.map(includeTitle), categories, notes, { sync: true });
  // The same history has the same server revision after a retry.
  delete snapshot.createdAt;
  const upload = new Blob([JSON.stringify(snapshot)]);
  if (upload.size > maximumBytes) throw new Error("The local sync snapshot exceeds the 32 MB server limit.");
  await request("/" + device, "PUT", upload);
  const index = await jsonResponse(await request(""), 64 * 1024);
  if (!Array.isArray(index?.devices) || index.devices.length > 32) throw new Error("Invalid sync server index.");
  const next = { ...revisions };
  let added = 0, extended = 0, conflicts = 0;
  for (const peer of index.devices) {
    if (!devicePattern.test(peer?.id) || !/^[a-f0-9]{64}$/.test(peer.revision)) throw new Error("Invalid sync device record.");
    if (peer.id === device || next[peer.id] === peer.revision) continue;
    const body = await request("/" + peer.id);
    const revision = body.headers.get("ETag")?.replaceAll('"', "");
    if (revision !== peer.revision) throw new Error("A device changed while syncing. Try Sync now again.");
    const backup = readBackup(await jsonResponse(body, maximumBytes));
    signal?.throwIfAborted();
    const result = await apply({ ...backup, sessions: backup.sessions.flatMap(row => localParts(row, peer.id)) }, peer.id);
    added += result.added;
    extended += result.extended;
    conflicts += result.skipped;
    next[peer.id] = peer.revision;
  }
  return { revisions: next, added, extended, conflicts };
}

export async function recordSync(previous, result, error) {
  const current = await syncSetup();
  if (current.endpoint !== previous.endpoint || current.token !== previous.token || current.device !== previous.device) return;
  const next = error ? { ...current, error } : { ...current, revisions: result.revisions, lastSync: Date.now(), error: "" };
  await chrome.storage.local.set({ [setupKey]: next });
}
