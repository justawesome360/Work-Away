import {
  checkCode, createCode, matchesRule, MAX_PHOTO_BYTES, MAX_RULES, MINUTE, permissionsFor,
  readCodeLength, readOptions, readPause, readRule, restoreCodeOptions, webUrl,
} from "./rules.js";
import {
  advanceBlocking, blockingStatuses, blocksFor, launchSignal, locksFor, nextBlockingEvent, pausedCycle,
} from "./engine.js";
import { readBlockers, readPhoto, writeBlockers } from "./store.js";
import { codeChangeGate, mayConfirmCodeLength, needsCode } from "./code-length.js";

const alarmName = "website-blocking";
const sessionKey = "blockingSession";
const pageFile = "blocking/page.js";
const overlayFile = "blocking/overlay.html";
const dashboardFile = "dashboard.html";

export function installBlocking() {
  let state;
  let session;
  let permissions;
  let pending = Promise.resolve();
  let scheduled;
  let screenKey;
  const navigation = new Map();
  const coveredTabs = new Set();

  async function initialize() {
    if (!state) {
      const saved = await readBlockers();
      const rules = saved.rules.map(rule => rule.trigger.kind === "time" && !rule.trigger.countMode
        ? { ...rule, trigger: { ...rule.trigger, countMode: "cumulative" } } : rule);
      state = { ...saved, rules, options: restoreCodeOptions(saved.options) };
    }
    if (session) return;
    const saved = (await chrome.storage.session.get(sessionKey))[sessionKey];
    if (saved) session = saved;
    else await saveSession({ id: crypto.randomUUID(), unlocked: false });
  }

  function enqueue(run) {
    const result = pending.then(async () => {
      await initialize();
      return run();
    });
    pending = result.catch(() => {});
    return result;
  }

  async function saveSession(next) {
    await chrome.storage.session.set({ [sessionKey]: next });
    session = next;
  }

  async function allowedRules() {
    if (!permissions) {
      const granted = await Promise.all(state.rules.filter(rule => rule.enabled).map(async rule =>
        await chrome.permissions.contains(permissionsFor(rule.targets)) ? rule.id : null));
      permissions = new Set(granted.filter(Boolean));
    }
    return permissions;
  }

  async function foreground() {
    const window = await chrome.windows.getLastFocused().catch(() => null);
    if (!window?.focused || window.incognito || await chrome.idle.queryState(15) === "locked") return "";
    const [tab] = await chrome.tabs.query({ windowId: window.id, active: true });
    return tab?.url;
  }

  async function notifyPage(tab, blocks) {
    if (tab.id === undefined) return;
    if (tab.incognito || !webUrl(tab.url)) {
      coveredTabs.delete(tab.id);
      return;
    }
    const message = { type: "blocking-curtain", until: blocks[0]?.until ?? 0 };
    if (!message.until) coveredTabs.delete(tab.id);
    const send = () => chrome.tabs.sendMessage(tab.id, message, { frameId: 0 });
    try {
      await send();
      if (message.until) coveredTabs.add(tab.id);
    } catch {
      if (!message.until) return;
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [pageFile] });
        await send();
        coveredTabs.add(tab.id);
      } catch {
        // Browser stores, managed pages, closed tabs and revoked grants can
        // refuse injection. Other matching tabs still receive their overlays.
      }
    }
  }

  async function syncScreens(statuses, allowed, tab, force = false) {
    const active = statuses.filter(({ rule, mode }) => allowed.has(rule.id) && mode === "blocked");
    const key = JSON.stringify(active.map(({ rule, until }) => [rule.id, until, state.revision]));
    if (force || key !== screenKey) {
      screenKey = key;
      const tabs = active.length || coveredTabs.size ? await chrome.tabs.query({}) : [];
      await Promise.all(tabs.map(candidate => {
        const matches = blocksFor(webUrl(candidate.url), active, allowed);
        if (matches.length || coveredTabs.has(candidate.id)) return notifyPage(candidate, matches);
      }));
    } else if (tab) {
      const matches = blocksFor(webUrl(tab.url), active, allowed);
      if (matches.length || coveredTabs.has(tab.id)) await notifyPage(tab, matches);
    }
  }

  async function syncAlarm(at, statuses) {
    const next = nextBlockingEvent(state, statuses, at);
    if (next === scheduled) return;
    if (Number.isFinite(next)) await chrome.alarms.create(alarmName, { when: next });
    else if (scheduled !== undefined) await chrome.alarms.clear(alarmName);
    scheduled = next;
  }

  async function tick(event = {}) {
    const at = Date.now();
    if (!state.rules.length) {
      await syncScreens([], new Set(), event.tab, event.force);
      await syncAlarm(at, []);
      return { at, statuses: [], allowed: new Set() };
    }
    const allowed = await allowedRules();
    const focused = event.noFocus || !allowed.size ? "" : await foreground();
    const next = advanceBlocking(state, { at, foreground: focused, launch: event.launch,
      exactOnly: event.exactOnly, session: session.id, allowed });
    if (next !== state) {
      await writeBlockers(next);
      state = next;
    }
    const statuses = blockingStatuses(state, at);
    await syncAlarm(at, statuses);
    await syncScreens(statuses, allowed, event.tab, event.force);
    return { at, statuses, allowed };
  }

  const hasActiveBlock = ({ statuses, allowed }) =>
    statuses.some(({ rule, mode }) => mode === "blocked" && allowed.has(rule.id));

  function lengthGate(snapshot) {
    return codeChangeGate(state.options.codeLengthPolicy, hasActiveBlock(snapshot), session.unlocked);
  }

  function dashboard(snapshot) {
    const { at, statuses, allowed } = snapshot;
    const locks = locksFor(state, statuses, at, session.unlocked);
    return {
      at, revision: state.revision, options: state.options, unlocked: session.unlocked,
      activeBlock: hasActiveBlock(snapshot), codeLengthGate: lengthGate(snapshot),
      lock: locks.global, optionsLocked: Boolean(locks.global || Object.keys(locks.individual).length),
      rules: statuses.map(({ rule, ...status }) => ({
        ...rule, ...status, granted: allowed.has(rule.id), lock: locks.global ?? locks.individual[rule.id] ?? null,
      })),
    };
  }

  function requireEditable(action, snapshot) {
    if (action.revision !== state.revision) throw new Error("Blocking changed in another window. Refresh and try again.");
    const locks = locksFor(state, snapshot.statuses, snapshot.at, session.unlocked);
    const individual = Object.keys(locks.individual).length;
    if (locks.global || locks.individual[action.id] || (action.type === "options" && individual)) {
      throw new Error("These settings are locked. Wait for the lock to end or use Emergency unlock.");
    }
  }

  async function requireGrant(rule) {
    if (rule.enabled && !await chrome.permissions.contains(permissionsFor(rule.targets))) {
      throw new Error("Grant access to these websites before turning on this blocker.");
    }
  }

  function readPhotoAction(photo) {
    if (photo == null) return photo;
    const data = photo.data;
    if (typeof data !== "string" || data.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4
        || !/^[a-z0-9+/]+={0,2}$/i.test(data)) throw new Error("Choose a smaller photo.");
    let header;
    try {
      header = atob(data.slice(0, 16));
    } catch {
      throw new Error("Choose a valid photo.");
    }
    if (!header.startsWith("RIFF") || header.slice(8, 12) !== "WEBP") throw new Error("Choose a valid photo.");
    return { name: typeof photo.name === "string" ? photo.name.slice(0, 100) : "Photo", data };
  }

  function newChallenge(id, at) {
    return { id, code: createCode(state.options.codeLength), expires: at + 5 * MINUTE };
  }

  async function changeCodeLength(action, snapshot) {
    const { at } = snapshot;
    const gate = lengthGate(snapshot);
    const policy = state.options.codeLengthPolicy;
    const change = session.codeLengthChange?.previousLength === state.options.codeLength ? session.codeLengthChange : null;
    if (action.type === "code-length-details") return { change, gate };
    if (action.type === "code-length-start") {
      if (gate === "closed") throw new Error("Use Emergency unlock before changing the code length.");
      const length = readCodeLength(action.length);
      if (length === state.options.codeLength) throw new Error("Choose a different code length.");
      const id = crypto.randomUUID();
      const request = { id, length, since: at, previousLength: state.options.codeLength };
      if (needsCode(gate)) request.challenge = newChallenge(id, at);
      await saveSession({ ...session, codeLengthChange: request });
      return { change: request, gate };
    }
    if (!change || change.id !== action.id) throw new Error("This request changed. Reopen the code length controls.");
    if (action.type === "code-length-cancel") {
      await saveSession({ ...session, codeLengthChange: null });
      return { change: null, gate };
    }
    if (action.type === "code-length-new-code" && needsCode(gate)) {
      const request = { ...change, challenge: newChallenge(change.id, at) };
      await saveSession({ ...session, codeLengthChange: request });
      return { change: request, gate };
    }
    if (action.type !== "code-length-confirm") throw new Error("Choose a valid code length action.");
    if (!mayConfirmCodeLength(gate, change, policy, action.code, at)) {
      throw new Error(gate === "closed" ? "Changing the code length is locked right now."
        : "Complete the waiting period or enter the current code, as required by your settings.");
    }
    const next = { ...state, options: { ...state.options, codeLength: readCodeLength(change.length) }, revision: state.revision + 1 };
    await writeBlockers(next);
    state = next;
    await saveSession({ id: session.id, unlocked: session.unlocked });
    return dashboard(snapshot);
  }

  async function change(action, snapshot) {
    const { at } = snapshot;
    if (typeof action.type === "string" && action.type.startsWith("code-length-")) return changeCodeLength(action, snapshot);
    if (action.type === "challenge") {
      const challenge = newChallenge(crypto.randomUUID(), at);
      await saveSession({ ...session, challenge });
      return { challenge };
    }
    if (action.type === "unlock") {
      if (session.challenge?.code.length !== state.options.codeLength || !checkCode(session.challenge, action, at)) {
        throw new Error("Enter the displayed code. Request a new code if it expired.");
      }
      await saveSession({ id: session.id, unlocked: true });
      return dashboard(snapshot);
    }
    if (action.type === "relock") {
      await saveSession({ id: session.id, unlocked: false });
      return dashboard(snapshot);
    }

    requireEditable(action, snapshot);
    const index = state.rules.findIndex(rule => rule.id === action.id);
    const current = state.rules[index];
    const next = { ...state, rules: [...state.rules], cycles: { ...state.cycles }, revision: state.revision + 1 };
    let photoId, photo;
    if (action.type === "options") {
      next.options = readOptions(action.options, state.options, at);
      if (hasActiveBlock(snapshot) && !session.unlocked &&
          JSON.stringify(state.options.codeLengthPolicy) !== JSON.stringify(next.options.codeLengthPolicy)) {
        throw new Error("Wait for active blocks to end or use Emergency unlock to change the code length policy.");
      }
    } else if (action.type === "save") {
      if (action.id && !current) throw new Error("This blocker was removed.");
      if (!current && state.rules.length >= MAX_RULES) throw new Error("Remove an existing blocker before adding another.");
      const rule = readRule(action.rule, current, at);
      await requireGrant(rule);
      photoId = rule.id;
      photo = readPhotoAction(action.photo);
      if (photo !== undefined) rule.photoName = photo?.name ?? "";
      if (current) next.rules[index] = rule;
      else next.rules.push(rule);
      const cycleKey = row => JSON.stringify([row.enabled, row.trigger, row.targets, row.blockMinutes]);
      if (!current || cycleKey(current) !== cycleKey(rule)) delete next.cycles[rule.id];
    } else if (!current) {
      throw new Error("This blocker is unavailable.");
    } else if (action.type === "enabled") {
      next.rules[index] = { ...current, enabled: action.enabled === true };
      await requireGrant(next.rules[index]);
      delete next.cycles[current.id];
    } else if (action.type === "pause" || action.type === "resume") {
      if (!current.enabled) throw new Error("Enable this blocker before pausing it.");
      const until = action.type === "pause" ? at + readPause(action.minutes) * MINUTE : at;
      next.cycles[current.id] = pausedCycle(current, until);
    } else if (action.type === "remove") {
      next.rules.splice(index, 1);
      delete next.cycles[current.id];
      photoId = current.id;
      photo = null;
    } else {
      throw new Error("Choose a valid blocking action.");
    }

    await writeBlockers(next, photoId, photo);
    state = next;
    permissions = undefined;
    return dashboard(await tick());
  }

  function observe(event) {
    enqueue(() => tick(event)).catch(error => console.warn("Couldn’t refresh website blocking", error));
  }

  chrome.tabs.onUpdated.addListener((id, details, tab) => {
    if (!details.status && !details.url) return;
    const { state: next, reset, launch, exactOnly } = launchSignal(navigation.get(id), details, tab);
    if (next) navigation.set(id, next);
    if (reset) navigation.delete(id);
    observe({ tab, launch, exactOnly });
  });
  chrome.tabs.onActivated.addListener(() => observe());
  chrome.tabs.onRemoved.addListener(id => {
    navigation.delete(id);
    coveredTabs.delete(id);
    observe();
  });
  chrome.tabs.onReplaced.addListener((id, old) => {
    navigation.delete(old);
    coveredTabs.delete(old);
    chrome.tabs.get(id).then(tab => observe({ tab }), () => observe());
  });
  chrome.windows.onFocusChanged.addListener(id => observe({ noFocus: id === chrome.windows.WINDOW_ID_NONE }));
  chrome.idle.onStateChanged.addListener(value => observe({ noFocus: value === "locked" }));
  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === alarmName) scheduled = undefined;
    if (name === alarmName || name === "save-session") observe();
  });
  chrome.runtime.onStartup.addListener(() => observe({ force: true }));
  chrome.runtime.onInstalled.addListener(() => observe({ force: true }));
  const grantsChanged = () => enqueue(async () => {
    permissions = undefined;
    await tick({ force: true });
  }).catch(error => console.warn("Couldn’t check website permissions", error));
  chrome.permissions.onAdded.addListener(grantsChanged);
  chrome.permissions.onRemoved.addListener(grantsChanged);

  const pageUrl = file => chrome.runtime.getURL(file);
  const pageIs = (sender, file) => sender.url?.split(/[?#]/, 1)[0] === pageUrl(file);

  async function popupCountdown() {
    const { at, statuses, allowed } = await tick();
    if (!allowed.size) return {};
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const url = tab?.incognito ? null : webUrl(tab?.url);
    if (!url || blocksFor(url, statuses, allowed).length) return {};
    let countdown;
    for (const { rule, mode, used, next } of statuses) {
      if (!allowed.has(rule.id) || !matchesRule(rule, url)) continue;
      const { kind, minutes } = rule.trigger;
      let candidate;
      if (kind === "time" && mode === "ready") {
        candidate = { kind, name: rule.name, remaining: minutes * MINUTE - used,
          running: state.last?.running.includes(rule.id) === true };
      } else if (kind === "schedule" && mode === "waiting" && next > at) {
        candidate = { kind, name: rule.name, remaining: next - at };
      }
      if (candidate && (!countdown || candidate.remaining < countdown.remaining)) countdown = candidate;
    }
    return { countdown };
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || typeof message?.type !== "string" || !message.type.startsWith("blocking-")) return false;
    const fromDashboard = pageIs(sender, dashboardFile) && !sender.frameId;
    const fromPopup = pageIs(sender, "popup.html") && !sender.frameId;
    const fromOverlay = pageIs(sender, overlayFile) && sender.frameId > 0 && sender.tab?.id !== undefined;
    const fromPage = sender.frameId === 0 && sender.tab?.id !== undefined && webUrl(sender.url);
    enqueue(async () => {
      if (fromPopup && message.type === "blocking-popup") return popupCountdown();
      if (fromDashboard && message.type === "blocking-settings") return dashboard(await tick());
      if (fromDashboard && message.type === "blocking-action") return change(message.action ?? {}, await tick());
      if (fromDashboard && message.type === "blocking-photo") {
        return { photo: state.rules.some(rule => rule.id === message.id) ? await readPhoto(message.id) : null };
      }
      if ((!fromPage && !fromOverlay) || !["blocking-cover", "blocking-open"].includes(message.type)) {
        throw new Error("This blocking action is unavailable here.");
      }
      const at = Date.now();
      const matching = blocksFor(webUrl(sender.tab.url), blockingStatuses(state, at), await allowedRules());
      const first = matching[0];
      if (!first) return { until: 0 };
      if (message.type === "blocking-open") {
        await chrome.tabs.create({ url: pageUrl(dashboardFile) + "#blocking" });
        return {};
      }
      if (!fromOverlay) return { until: first.until };
      const key = first.rule.id + "/" + state.revision;
      return {
        until: first.until, name: first.rule.name, message: first.rule.message,
        key, ...(message.key === key ? {} : { photo: await readPhoto(first.rule.id) }),
        options: { syncAppearance: state.options.syncAppearance, preset: state.options.preset },
        others: matching.length - 1,
      };
    }).then(result => respond({ ok: true, ...result }),
      error => respond({ ok: false, error: error.message || "Couldn’t update Blocking." }));
    return true;
  });
}
