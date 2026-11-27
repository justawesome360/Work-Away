import { readTracking, saveTracking, sessionsForDay } from "./history.js";
import { advance, canContinue, IDLE_SECONDS, localDay } from "./tracking.js";

const HEARTBEAT = "save-session";
let pending = Promise.resolve();
let browserId;
let previous;

function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch(error => console.error("Web timer:", error));
  return result;
}

async function initialize() {
  if (browserId) return;
  const saved = await chrome.storage.session.get("browserId");
  const id = saved.browserId ?? crypto.randomUUID();
  if (!saved.browserId) await chrome.storage.session.set({ browserId: id });
  previous = await readTracking();
  if (!await chrome.alarms.get(HEARTBEAT)) {
    await chrome.alarms.create(HEARTBEAT, { periodInMinutes: 0.5 });
  }
  browserId = id;
}

async function foreground(windowId) {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return { status: "unfocused" };
  const window = windowId === undefined
    ? await chrome.windows.getLastFocused().catch(() => null)
    : await chrome.windows.get(windowId).catch(() => null);
  if (!window || (!window.focused && windowId === undefined)) return { status: "unfocused" };
  if (window.incognito) return { status: "private" };
  const [tab] = await chrome.tabs.query({ windowId: window.id, active: true });
  if (!tab?.url || tab.incognito) return { status: "browser-page" };
  const url = new URL(tab.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return { status: "browser-page" };
  return { status: "tracking", site: url.hostname };
}

async function readSample({ windowId, idleEvent } = {}) {
  const at = Date.now();
  const [front, idle] = await Promise.all([
    foreground(windowId),
    chrome.idle.queryState(IDLE_SECONDS),
  ]);
  const state = idleEvent ?? idle;
  const status = state === "active" ? front.status : state;
  return { at, site: front.site, status, idle };
}

async function findIdleCutoff(sample) {
  const { at, idle } = sample;
  if (idle !== "idle") return at;
  // The API reports a state at any threshold. Locate the duration to the
  // nearest second so a late wake-up does not extend the idle grace period.
  let low = IDLE_SECONDS;
  let high = low + Math.ceil((at - previous.checkedAt) / 1000) + 1;
  while (high - low > 1) {
    const probe = Math.floor((low + high) / 2);
    if (await chrome.idle.queryState(probe) === "idle") low = probe;
    else high = probe;
  }
  return Math.max(previous.checkedAt, at - (low - IDLE_SECONDS) * 1000);
}

function refresh(signal, day) {
  // Read the browser state when the event arrives. Queue the writes in that
  // same order so a tab switch cannot race a heartbeat or an idle event.
  const sample = readSample(signal).then(value => ({ value }), error => ({ error }));
  return enqueue(async () => {
    await initialize();
    const observed = await sample;
    if (observed.error) throw observed.error;
    const current = observed.value;
    if (current.status === "idle" && previous?.visit && canContinue(previous, browserId, current.at)) {
      current.idleCutoff = await findIdleCutoff(current);
    }
    const transition = advance(previous, current, browserId);
    await saveTracking(transition);
    previous = transition.state;
    if (day) {
      return { sessions: await sessionsForDay(day), status: current.status, site: current.site };
    }
  });
}

chrome.idle.setDetectionInterval(IDLE_SECONDS);
chrome.idle.onStateChanged.addListener(idleEvent => refresh({ idleEvent }));
chrome.windows.onFocusChanged.addListener(windowId => refresh({ windowId }));
chrome.tabs.onActivated.addListener(() => refresh());
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.url && tab.active) refresh();
});
chrome.tabs.onRemoved.addListener(() => refresh());
chrome.tabs.onReplaced.addListener(() => refresh());
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === HEARTBEAT) refresh();
});
chrome.runtime.onStartup.addListener(() => refresh());
chrome.runtime.onInstalled.addListener(() => refresh());
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== "day") return false;
  const day = typeof message.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(message.day)
    ? message.day
    : localDay();
  refresh(undefined, day).then(
    data => respond({ ok: true, ...data }),
    () => respond({ ok: false }),
  );
  return true;
});
