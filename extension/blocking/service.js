import { makeBlockingBackup, planBlockingRestore } from "./backup.js";
import {
  checkCode, createCode, cycleKey, matchesRule, MAX_RULES, MINUTE, permissionsFor,
  readBlockingPhoto, readCodeLength, readLock, readOptions, readPause, readRule, restoreCodeOptions, webUrl,
} from "./rules.js";
import {
  advanceBlocking, blockingStatuses, blocksFor, launchSignal, locksFor, nextBlockingEvent, pausedCycle,
} from "./engine.js";
import { readBlockers, readPhoto, readPhotos, writeBlockers } from "./store.js";
import { codeChangeGate, mayConfirmCodeLength, needsCode } from "./code-length.js";
import { completionChime, currentChime, NOTICE_LOOKAHEAD } from "./alert-options.js";
import { chimeNotice, planNotice, upcomingBlock } from "./notices.js";
import { emergencyUnlocked, individualUnlock, nextUnlockEvent, unlockDeadline } from "./unlock.js";
import { sendChime } from "../chime-client.js";
import { INPUT_IDLE_SECONDS } from "../tracking.js";

const alarmName = "website-blocking";
const sessionKey = "blockingSession";
const pageFile = "blocking/page.js";
const overlayFile = "blocking/overlay.html";
const advancePageFile = "blocking/notice-page.js";
const noticeFile = "blocking/notice.html";
const dashboardFile = "dashboard.html";

export async function sendPage(id, message, file, inject) {
  const acknowledged = async () => (await chrome.tabs.sendMessage(id, message, { frameId: 0 }))?.ok === true;
  if (await acknowledged().catch(() => false)) return true;
  // A script in the tab can receive a message meant for a handler that has not been injected yet.
  if (!inject) return false;
  try {
    await chrome.scripting.executeScript({ target: { tabId: id }, files: [file] });
    return await acknowledged();
  } catch {
    // Injection can be refused by browser pages, closed tabs or revoked grants.
    return false;
  }
}

export function installBlocking() {
  let state;
  let session;
  let permissions;
  let pending = Promise.resolve();
  let scheduled;
  let screenKey;
  let deliveredNotice;
  let playingChime;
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

  async function foreground(idleEvent) {
    const [window, idle] = await Promise.all([chrome.windows.getLastFocused().catch(() => null),
      idleEvent ? Promise.resolve(idleEvent) : chrome.idle.queryState(INPUT_IDLE_SECONDS)]);
    if (!window?.focused || window.incognito || idle === "locked") return {};
    const [tab] = await chrome.tabs.query({ windowId: window.id, active: true });
    return { tab, idle: idle === "idle" };
  }

  async function notifyPage(tab, blocks) {
    if (tab.id === undefined) return;
    if (tab.incognito || !webUrl(tab.url)) {
      coveredTabs.delete(tab.id);
      return;
    }
    const message = { type: "blocking-curtain", until: blocks[0]?.until ?? 0,
      chimeId: blocks.length ? session.chime?.id : undefined };
    if (!message.until) coveredTabs.delete(tab.id);
    if (await sendPage(tab.id, message, pageFile, Boolean(message.until)) && message.until) coveredTabs.add(tab.id);
  }

  async function syncScreens(statuses, allowed, tab, force = false) {
    const active = statuses.filter(({ rule, mode }) => allowed.has(rule.id) && mode === "blocked");
    const key = JSON.stringify([active.map(({ rule, until }) => [rule.id, until, state.revision]),
      active.length ? session.chime?.id : null]);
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

  async function syncAdvance(tab, plan, at, force) {
    const id = tab?.id;
    const near = id !== undefined && plan && (plan.notice || plan.nextAt - at <= NOTICE_LOOKAHEAD);
    const previous = deliveredNotice;
    if (previous && (!near || previous.id !== id)) {
      deliveredNotice = undefined;
      await sendPage(previous.id, { type: "blocking-advance-page", plan: null }, advancePageFile, false);
    }
    if (!near) return null;
    const key = JSON.stringify(plan);
    if (force || previous?.id !== id || previous.key !== key) {
      deliveredNotice = { id, key, plan };
      if (!await sendPage(id, { type: "blocking-advance-page", plan }, advancePageFile, true)) deliveredNotice = undefined;
    }
    return plan;
  }

  async function syncChime(job) {
    const key = job?.id ?? null;
    if (key === playingChime) return;
    try {
      await sendChime({ kind: "blocker-chime", job }, Boolean(job));
      playingChime = key;
    } catch (error) {
      console.warn("Couldn’t update the blocker chime", error);
    }
  }

  async function finishBlocks(statuses, allowed, at) {
    const blockEnds = {};
    const ended = [];
    const settings = state.options.chime;
    for (const { rule, mode, until } of statuses) {
      if (!allowed.has(rule.id)) continue;
      if (mode === "blocked") blockEnds[rule.id] = until;
      else if (["ready", "waiting"].includes(mode) && session.blockEnds?.[rule.id] <= at &&
               (rule.chime === "on" || (rule.chime !== "off" && settings.enabled))) ended.push(rule);
    }
    const job = ended.length ? completionChime(ended, settings, at) : currentChime(session.chime, at);
    if (job !== (session.chime ?? null) || JSON.stringify(blockEnds) !== JSON.stringify(session.blockEnds ?? {})) {
      await saveSession({ ...session, blockEnds, chime: job });
    }
    const silent = job?.volume === 0 || (job?.until && job.until <= at);
    await syncChime(silent ? null : job);
  }

  async function syncAlarm(at, statuses, noticeWake = Infinity) {
    const soundEnd = session.chime?.until;
    const next = Math.min(nextBlockingEvent(state, statuses, at), nextUnlockEvent(session, at),
      soundEnd > at ? soundEnd : Infinity, session.chime?.notice?.dismissAt || Infinity, noticeWake);
    if (next === scheduled) return;
    if (Number.isFinite(next)) await chrome.alarms.create(alarmName, { when: next });
    else if (scheduled !== undefined) await chrome.alarms.clear(alarmName);
    scheduled = next;
  }

  async function tick(event = {}) {
    const at = Date.now();
    const allowed = await allowedRules();
    const { tab: focused, idle } = event.noFocus || !allowed.size ? {} : await foreground(event.idle);
    const next = advanceBlocking(state, { at, foreground: focused?.url, launch: event.launch,
      sameDocumentFrom: event.sameDocumentFrom, session: session.id, allowed, idle });
    if (next !== state) {
      await writeBlockers(next);
      state = next;
    }
    const statuses = blockingStatuses(state, at);
    const advance = planNotice(state, statuses, allowed, focused, session.noticeDismissed ?? [], at);
    const noticeWake = advance?.nextAt - at > NOTICE_LOOKAHEAD ? advance.nextAt - NOTICE_LOOKAHEAD : Infinity;
    await finishBlocks(statuses, allowed, at);
    const ended = advance?.notice ? null : chimeNotice(session.chime, statuses, allowed, focused, state.options.notice);
    const plan = ended ? { notice: ended, nextAt: advance?.nextAt } : advance;
    await syncAlarm(at, statuses, noticeWake);
    const tab = event.tab ?? (focused && !coveredTabs.has(focused.id) ? focused : undefined);
    await syncScreens(statuses, allowed, tab, event.force);
    const notice = await syncAdvance(focused, plan, at, event.force || (focused && event.tab?.id === focused.id));
    return { at, statuses, allowed, focused, notice, noticeWake };
  }

  const hasActiveBlock = ({ statuses, allowed }) =>
    statuses.some(({ rule, mode }) => mode === "blocked" && allowed.has(rule.id));

  function lengthGate(snapshot) {
    return codeChangeGate(state.options.codeLengthPolicy, hasActiveBlock(snapshot), emergencyUnlocked(session, snapshot.at));
  }

  function dashboard(snapshot) {
    const { at, statuses, allowed } = snapshot;
    const unlocked = emergencyUnlocked(session, at);
    const locks = locksFor(state, statuses, at, unlocked, allowed);
    return {
      at, revision: state.revision, options: state.options, unlocked, unlockUntil: unlocked ? session.unlockUntil : 0,
      activeBlock: hasActiveBlock(snapshot), codeLengthGate: lengthGate(snapshot),
      lock: locks.global, optionsLocked: Boolean(locks.global || Object.keys(locks.individual).length),
      chime: session.chime ?? null,
      rules: statuses.map(({ rule, ...status }) => {
        const unlock = individualUnlock(session, rule, at);
        return { ...rule, ...status, granted: allowed.has(rule.id), unlock,
          idlePaused: state.last?.idle?.includes(rule.id) === true,
          lock: unlock ? null : locks.global ?? locks.individual[rule.id] ?? null };
      }),
    };
  }

  function requireEditable(action, snapshot) {
    if (action.revision !== state.revision) throw new Error("Blocking changed in another window. Refresh and try again.");
    const { at, statuses, allowed } = snapshot;
    const locks = locksFor(state, statuses, at, emergencyUnlocked(session, at), allowed);
    const rule = state.rules.find(item => item.id === action.id);
    const locked = action.type === "options" ? locks.global || Object.keys(locks.individual).length
      : (locks.global || locks.individual[action.id]) && !individualUnlock(session, rule, at);
    if (locked) {
      throw new Error("These settings are locked. Wait for the lock to end or use Emergency unlock.");
    }
  }

  async function requireGrant(rule) {
    if (rule.enabled && !await chrome.permissions.contains(permissionsFor(rule.targets))) {
      throw new Error("Grant access to these websites before turning on this blocker.");
    }
  }

  function requireCodePolicy(options, snapshot) {
    if (hasActiveBlock(snapshot) && !emergencyUnlocked(session, snapshot.at) &&
        JSON.stringify(state.options.codeLengthPolicy) !== JSON.stringify(options.codeLengthPolicy)) {
      throw new Error("Wait for active blocks to end or use Emergency unlock to change the code length policy.");
    }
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
    await saveSession({ ...session, challenge: null, codeLengthChange: null });
    return dashboard(snapshot);
  }

  async function change(action, snapshot) {
    const { at } = snapshot;
    if (typeof action.type === "string" && action.type.startsWith("code-length-")) return changeCodeLength(action, snapshot);
    if (action.type === "challenge") {
      const ruleId = action.ruleId ?? "";
      if (ruleId && !state.rules.some(rule => rule.id === ruleId && rule.allowIndividualUnlock)) {
        throw new Error("This blocker requires Emergency unlock.");
      }
      const challenge = { ...newChallenge(crypto.randomUUID(), at), ruleId };
      await saveSession({ ...session, challenge });
      return { challenge };
    }
    if (action.type === "unlock") {
      const ruleId = action.ruleId ?? "";
      if ((session.challenge?.ruleId ?? "") !== ruleId || session.challenge?.code.length !== state.options.codeLength ||
          !checkCode(session.challenge, action, at)) {
        throw new Error("Enter the displayed code. Request a new code if it expired.");
      }
      const until = unlockDeadline(action.seconds, at);
      if (ruleId) {
        if (!state.rules.some(rule => rule.id === ruleId && rule.allowIndividualUnlock)) {
          throw new Error("This blocker requires Emergency unlock.");
        }
        await saveSession({ ...session, challenge: null, ruleUnlocks: { ...session.ruleUnlocks, [ruleId]: until } });
      } else {
        await saveSession({ ...session, unlocked: true, unlockUntil: until, challenge: null, codeLengthChange: null });
      }
      await syncAlarm(at, snapshot.statuses, snapshot.noticeWake);
      return dashboard(snapshot);
    }
    if (action.type === "relock") {
      if (action.ruleId) {
        const ruleUnlocks = { ...session.ruleUnlocks };
        delete ruleUnlocks[action.ruleId];
        await saveSession({ ...session, ruleUnlocks, challenge: null });
      } else {
        await saveSession({ ...session, unlocked: false, unlockUntil: 0, ruleUnlocks: {}, challenge: null, codeLengthChange: null });
      }
      await syncAlarm(at, snapshot.statuses, snapshot.noticeWake);
      return dashboard(snapshot);
    }
    if (action.type === "stop-chime") {
      await stopChime();
      return dashboard(await tick());
    }

    requireEditable(action, snapshot);
    const index = state.rules.findIndex(rule => rule.id === action.id);
    const current = state.rules[index];
    const next = { ...state, rules: [...state.rules], cycles: { ...state.cycles }, revision: state.revision + 1 };
    let photoId, photo;
    if (action.type === "options") {
      next.options = readOptions(action.options, state.options, at);
      requireCodePolicy(next.options, snapshot);
    } else if (action.type === "save") {
      if (action.id && !current) throw new Error("This blocker was removed.");
      if (!current && state.rules.length >= MAX_RULES) throw new Error("Remove an existing blocker before adding another.");
      const rule = readRule(action.rule, current, at);
      await requireGrant(rule);
      photoId = rule.id;
      photo = readBlockingPhoto(action.photo);
      if (photo !== undefined) rule.photoName = photo?.name ?? "";
      if (current) next.rules[index] = rule;
      else next.rules.push(rule);
      if (!current || cycleKey(current) !== cycleKey(rule)) delete next.cycles[rule.id];
    } else if (!current) {
      throw new Error("This blocker is unavailable.");
    } else if (action.type === "edit-lock") {
      next.rules[index] = { ...current, editLock: readLock(action.editLock, current.editLock, at) };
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

    await writeBlockers(next, photoId && photo !== undefined ? [[photoId, photo]] : []);
    state = next;
    await removeUnusedUnlocks();
    permissions = undefined;
    return dashboard(await tick());
  }

  async function removeUnusedUnlocks() {
    const entries = Object.entries(session.ruleUnlocks ?? {});
    if (!entries.length) return;
    const ruleUnlocks = Object.fromEntries(entries.filter(([id]) =>
      state.rules.some(rule => rule.id === id && rule.allowIndividualUnlock)));
    if (Object.keys(ruleUnlocks).length !== entries.length) {
      await saveSession({ ...session, ruleUnlocks });
    }
  }

  function exportBackup() {
    return enqueue(async () => makeBlockingBackup(state, await readPhotos(state.rules.map(rule => rule.id))));
  }

  function restoreBackup(backup, saveSettings = () => ({})) {
    return enqueue(async () => {
      const snapshot = await tick();
      const currentPhotos = await readPhotos(backup.rules.map(rule => rule.id));
      const { next, optionsChanged, changed, photos } = planBlockingRestore(state, backup, currentPhotos);
      const revision = state.revision;
      if (optionsChanged) {
        requireEditable({ type: "options", revision }, snapshot);
        requireCodePolicy(next.options, snapshot);
        if (next.options.codeLength !== state.options.codeLength && lengthGate(snapshot) !== "immediate") {
          throw new Error("Use Emergency unlock in Blocking before restoring a different code length.");
        }
      }
      for (const id of changed) requireEditable({ type: "save", id, revision }, snapshot);

      // Validate both parts and current locks before writing either database.
      // If the second commit fails, report the applied settings and let a retry merge by ID.
      const result = await saveSettings();
      let allowed = snapshot.allowed;
      if (next !== state) {
        try {
          await writeBlockers(next, photos);
        } catch (error) {
          return { ...result, blockingRestore: { error: error.message || "The blocker database could not be written." } };
        }
        state = next;
        permissions = undefined;
        try {
          await removeUnusedUnlocks();
          allowed = (await tick({ force: true })).allowed;
        } catch (error) {
          allowed = undefined;
          console.warn("Couldn’t refresh restored blockers", error);
        }
      }
      const waiting = allowed && backup.rules.filter(rule => rule.enabled && !allowed.has(rule.id));
      const siteAccess = waiting?.length ? permissionsFor(waiting.flatMap(rule => rule.targets)) : undefined;
      return { ...result, blockingRestore: { count: backup.rules.length, needsAccess: waiting?.length, siteAccess } };
    });
  }

  function observe(event) {
    enqueue(() => tick(event)).catch(error => console.warn("Couldn’t refresh website blocking", error));
  }

  chrome.tabs.onUpdated.addListener((id, details, tab) => {
    if (!details.status && !details.url) return;
    const { state: next, reset, launch, sameDocumentFrom } = launchSignal(navigation.get(id), details, tab);
    if (next) navigation.set(id, next);
    if (reset) navigation.delete(id);
    observe({ tab, launch, sameDocumentFrom });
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
  chrome.idle.onStateChanged.addListener(idle => observe({ idle, noFocus: idle === "locked" }));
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
    const chime = session.chime ?? null;
    if (!allowed.size) return { chime };
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const url = tab?.incognito ? null : webUrl(tab?.url);
    if (!url || blocksFor(url, statuses, allowed).length) return { chime };
    let countdown;
    for (const status of statuses) {
      const { rule } = status;
      if (!allowed.has(rule.id) || !matchesRule(rule, url)) continue;
      const candidate = upcomingBlock(status, state, at);
      if (candidate && (!countdown || candidate.remaining < countdown.remaining)) countdown = candidate;
    }
    return { countdown, chime };
  }

  async function stopChime() {
    if (session.chime) await saveSession({ ...session, chime: null });
    await syncChime(null);
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || typeof message?.type !== "string" || !message.type.startsWith("blocking-")) return false;
    const fromDashboard = pageIs(sender, dashboardFile) && !sender.frameId;
    const fromPopup = pageIs(sender, "popup.html") && !sender.frameId;
    const fromOverlay = pageIs(sender, overlayFile) && sender.frameId > 0 && sender.tab?.id !== undefined;
    const fromNotice = pageIs(sender, noticeFile) && sender.frameId > 0 && sender.tab?.id !== undefined;
    const fromPage = sender.frameId === 0 && sender.tab?.id !== undefined && webUrl(sender.url);
    enqueue(async () => {
      if (fromPopup && message.type === "blocking-popup") return popupCountdown();
      if (fromPopup && message.type === "blocking-stop-chime") {
        await stopChime();
        await tick();
        return {};
      }
      if (fromDashboard && message.type === "blocking-settings") return dashboard(await tick());
      if (fromDashboard && message.type === "blocking-action") return change(message.action ?? {}, await tick());
      if (fromDashboard && message.type === "blocking-photo") {
        return { photo: state.rules.some(rule => rule.id === message.id) ? await readPhoto(message.id) : null };
      }
      if ((fromPage || fromNotice) && ["blocking-advance", "blocking-dismiss-notice"].includes(message.type)) {
        const tabId = sender.tab.id;
        const notice = deliveredNotice?.id === tabId ? deliveredNotice.plan.notice : null;
        if (message.type === "blocking-dismiss-notice" && notice && notice.key === message.key) {
          if (notice.kind === "chime") {
            if (session.chime?.id === notice.key) await stopChime();
          } else {
            const closed = [...new Set([...(session.noticeDismissed ?? []), ...notice.keys])].slice(-150);
            await saveSession({ ...session, noticeDismissed: closed });
          }
        }
        const snapshot = await tick();
        return { plan: snapshot.focused?.id === tabId ? snapshot.notice : null };
      }
      if ((!fromPage && !fromOverlay) || !["blocking-cover", "blocking-open", "blocking-stop-chime"].includes(message.type)) {
        throw new Error("This blocking action is unavailable here.");
      }
      const at = Date.now();
      if (fromPage && message.type === "blocking-cover" && Object.values(session.blockEnds ?? {}).some(until => until <= at)) {
        await tick();
      }
      const matching = blocksFor(webUrl(sender.tab.url), blockingStatuses(state, at), await allowedRules());
      const first = matching[0];
      if (!first) return { until: 0 };
      if (message.type === "blocking-open") {
        await chrome.tabs.create({ url: pageUrl(dashboardFile) + "#blocking" });
        return {};
      }
      if (message.type === "blocking-stop-chime") {
        if (session.chime?.id && session.chime.id === message.id) {
          await stopChime();
          await tick();
        }
        return { chimeId: session.chime?.id ?? null };
      }
      const chimeId = session.chime?.id;
      if (!fromOverlay) return { until: first.until, chimeId };
      const key = first.rule.id + "/" + state.revision;
      return {
        until: first.until, name: first.rule.name, message: first.rule.message, chimeId,
        key, ...(message.key === key ? {} : { photo: await readPhoto(first.rule.id) }),
        options: { syncAppearance: state.options.syncAppearance, preset: state.options.preset },
        others: matching.length - 1,
      };
    }).then(result => respond({ ok: true, ...result }),
      error => respond({ ok: false, error: error.message || "Couldn’t update Blocking." }));
    return true;
  });
  return { exportBackup, restoreBackup };
}
