import assert from "node:assert/strict";
import test from "node:test";
import { backupParts, BLOCKERS_FORMAT, blockingFromBackup, fullBackup, HISTORY_FORMAT, SETTINGS_FORMAT } from "../extension/backup-files.js";
import { makeBackup, readBackup } from "../extension/backup.js";
import { makeSettingsFile, readSettingsFile } from "../extension/settings-file.js";
import { applyBackground } from "../extension/appearance.js";
import { upgradeAppearance } from "../extension/appearance-presets.js";
import { changeLayoutLibrary, migrateLayouts } from "../extension/layout-presets.js";
import { readLayout, sidebarSections } from "../extension/customization.js";
import { bindBackupTransfers, transferBackup } from "../extension/backup-transfer.js";
import { makeBlockingBackup, planBlockingRestore, readBlockingBackup } from "../extension/blocking/backup.js";
import { createState } from "../extension/blocking/engine.js";
import { MINUTE, readRule } from "../extension/blocking/rules.js";

test("a combined backup requires both supported sections", () => {
  const settings = { format: SETTINGS_FORMAT, version: 3 };
  const history = makeBackup([], [], []);
  assert.deepEqual(backupParts(fullBackup(settings, history)), { settings, history });
  for (const bad of [null, undefined, {}, { ...settings, version: 99 }, history]) {
    assert.throws(() => backupParts(fullBackup(bad, history)), /incomplete/);
  }
  assert.throws(() => backupParts(fullBackup(settings, { ...history, version: 99 })), /unsupported/);
  assert.throws(() => backupParts(fullBackup(settings)), /incomplete/);
  assert.deepEqual(backupParts(settings), { settings });
  assert.deepEqual(backupParts(history), { history });
});

test("old history formats load and invalid current notes are rejected", () => {
  const history = { format: HISTORY_FORMAT, version: 1, sessions: [] };
  assert.deepEqual(readBackup(history).notes, []);
  assert.deepEqual(readBackup({ ...history, version: 2, categories: [], edits: [] }).notes, []);
  const current = makeBackup([], [], []);
  assert.throws(() => readBackup({ ...current, notes: undefined }), /day notes/);
  assert.throws(() => readBackup({ ...current, notes: [{}] }), /day notes/);
  assert.throws(() => readBackup({ ...current, sessions: [{}] }), /invalid session/);
});

const backupAt = Date.parse("2026-12-18T10:00:00Z");

function sampleBlocker(name, overrides = {}) {
  return readRule({ name, enabled: true, targets: "path:https://media.test/feed\nwww.example.com/search",
    exceptions: "media.test/feed/favorites", trigger: { kind: "time", minutes: 7, countMode: "continuous",
      resetMinutes: 3, pauseWhileIdle: true }, onActive: "self", blockMinutes: 10, message: "Break time",
    allowIndividualUnlock: true, editLock: { mode: "none" }, chime: "on", ...overrides }, undefined, backupAt);
}

test("full and settings backups carry blocker rules, photos, and preferences without their live state", async () => {
  const state = createState();
  const rule = sampleBlocker("Videos", { editLock: { mode: "timer", minutes: 5 }, preBlockLock: { scope: "self", seconds: 15 } });
  rule.photoName = "Break photo";
  const photo = { name: rule.photoName, data: btoa("RIFF\u0000\u0000\u0000\u0000WEBP") };
  state.rules.push(rule);
  state.cycles[rule.id] = { blockUntil: backupAt + 20 * MINUTE };
  state.options = { ...state.options, codeLength: 18, syncAppearance: false, preset: "preset:quiet",
    notice: { ...state.options.notice, countdownSeconds: 51 }, chime: { ...state.options.chime, seconds: 42 } };
  const appearance = upgradeAppearance({}, "dark");
  const layouts = migrateLayouts(appearance, "light", new Date(backupAt));
  const blocking = makeBlockingBackup(state, new Map([[rule.id, photo]]));
  const settings = await makeSettingsFile({ dailyGoal: 330 }, { appearance, layouts, blocking });
  assert.deepEqual(Object.keys(settings.blocking), ["version", "options", "rules"]);
  const history = makeBackup([], [], []);
  const parsed = backupParts(JSON.parse(JSON.stringify(fullBackup(settings, history))));
  const restored = await readSettingsFile(parsed.settings, backupAt + 6 * MINUTE, {}, "light");
  assert.deepEqual(restored.blocking.options, state.options);
  assert.deepEqual(restored.blocking.rules, [rule]);
  assert.deepEqual(restored.blocking.photos.get(rule.id), photo);
  assert.equal(restored.blocking.rules[0].editLock.until, backupAt + 5 * MINUTE);
  const { blocking: _blocking, ...oldSettings } = settings;
  assert.equal((await readSettingsFile(oldSettings, backupAt, {}, "light")).blocking, undefined);
  const repeated = { ...blocking, rules: [...blocking.rules, blocking.rules[0]] };
  await assert.rejects(readSettingsFile({ ...settings, blocking: repeated }, backupAt, {}, "light"), /duplicate blocker ID/);
  const invalidPhoto = { ...blocking.rules[0], photo: { name: "Photo", data: "AAAA" } };
  assert.throws(() => readBlockingBackup({ ...blocking, rules: [invalidPhoto] }, backupAt), /valid photo/);
});

test("blocker-only transfers read rules from current backups and distinguish older files", () => {
  const state = createState();
  const rule = sampleBlocker("Quick lock", { editLock: { mode: "timer", seconds: 17 } });
  state.rules.push(rule);
  const backup = { format: BLOCKERS_FORMAT, ...makeBlockingBackup(state, new Map()) };
  const settings = { format: SETTINGS_FORMAT, version: 3, blocking: backup };
  const history = makeBackup([], [], []);
  for (const file of [backup, settings, fullBackup(settings, history)]) {
    const data = blockingFromBackup(backupParts(JSON.parse(JSON.stringify(file))));
    assert.deepEqual(readBlockingBackup(data, backupAt + MINUTE).rules, [rule]);
  }
  assert.equal(blockingFromBackup(backupParts(history)), undefined);
  const old = fullBackup({ format: SETTINGS_FORMAT, version: 3 }, history);
  assert.equal(blockingFromBackup(backupParts(old)), undefined);
});

test("restoring blockers merges by stable ID and preserves unrelated or unchanged rule progress", () => {
  const state = createState();
  const local = sampleBlocker("Local only");
  const shared = sampleBlocker("Shared");
  state.rules = [local, shared];
  state.cycles = { [local.id]: { used: 2500 }, [shared.id]: { used: 5000 } };
  state.last = { at: backupAt, session: "profile", running: [local.id, shared.id] };
  const added = sampleBlocker("From backup");
  const imported = { ...shared, name: "Restored name" };
  const previousPhotos = new Map();
  const normalized = rules => readBlockingBackup(makeBlockingBackup({ ...state, rules }, new Map()), backupAt);
  const backup = normalized([imported, added]);
  const first = planBlockingRestore(state, backup, previousPhotos);
  assert.deepEqual(first.next.rules, [local, imported, added]);
  assert.deepEqual(first.next.cycles, state.cycles);
  assert.equal(planBlockingRestore(first.next, backup, previousPhotos).next, first.next);
  const locked = { ...imported, preBlockLock: { scope: "all", seconds: 60 } };
  const lockRestore = planBlockingRestore(first.next, normalized([locked]), previousPhotos);
  assert.deepEqual(lockRestore.changed, [shared.id]);
  assert.deepEqual(lockRestore.next.rules, [local, locked, added]);
  assert.deepEqual(lockRestore.next.cycles, state.cycles);
  const retargeted = { ...locked, trigger: { ...locked.trigger, minutes: 10 } };
  const changed = planBlockingRestore(lockRestore.next, normalized([retargeted]), previousPhotos);
  assert.deepEqual(changed.next.cycles, { [local.id]: { used: 2500 } });
  assert.deepEqual(changed.next.last.running, [local.id]);
});

test("portable goal and week options round-trip while device settings stay local", async () => {
  const appearance = upgradeAppearance({}, "dark");
  const layouts = migrateLayouts(appearance, "light", new Date());
  const totalsWeeks = { mode: "month", monthDay: 24, weekday: 0 };
  const saved = await makeSettingsFile({ dailyGoal: 390, goalShortIdle: true, totalsWeeks }, { appearance, layouts });
  const restored = await readSettingsFile(saved, Date.now(), { paused: true, desktopEnabled: true }, "dark");
  assert.equal(restored.preferences.dailyGoal, 390);
  assert.equal(restored.preferences.goalShortIdle, true);
  assert.deepEqual(restored.preferences.totalsWeeks, totalsWeeks);
  assert.equal(restored.preferences.paused, true);
  assert.equal(restored.preferences.desktopEnabled, true);
  await assert.rejects(readSettingsFile({ ...saved, layouts: {} }, Date.now(), {}, "light"), /layouts/);
});

test("sidebar preferences survive settings transfer and always leave Layout accessible", async () => {
  const appearance = upgradeAppearance({}, "dark");
  const layouts = migrateLayouts(appearance, "light", new Date());
  const defaults = readLayout();
  assert.deepEqual(defaults.sidebarOrder, Object.keys(sidebarSections));
  assert.deepEqual(defaults.sidebarOrder.slice(-2), ["privacy", "settings"]);
  assert.deepEqual(defaults.hiddenSidebar, []);
  layouts.presets[0].layout = {
    ...defaults, sidebarOrder: ["accounting", "unknown", "widgets", "accounting"],
    hiddenSidebar: ["widgets", "unknown", "layout"],
  };
  const pay = { enabled: true, rate: 20, rateChanges: [{ day: "2026-12-18", rate: 25 }] };
  const saved = await makeSettingsFile({ pay }, { appearance, layouts });
  const restored = await readSettingsFile(saved, Date.now(), {}, "dark");
  const sidebar = restored.layouts.presets[0].layout;
  assert.deepEqual(sidebar.sidebarOrder, ["accounting", "widgets",
    ...Object.keys(sidebarSections).filter(id => id !== "accounting" && id !== "widgets")]);
  assert.deepEqual(sidebar.hiddenSidebar, ["widgets"]);
  assert.deepEqual(restored.preferences.pay.rateChanges, pay.rateChanges);
});

test("old default sidebars pick up the new order and explicit reorders can still use the old positions", () => {
  const defaults = readLayout().sidebarOrder;
  const old = defaults.filter(id => id !== "privacy");
  const withPrivacy = [...old.slice(0, 2), "privacy", ...old.slice(2)];
  for (const sidebarOrder of [old, withPrivacy, [...old, "privacy"]]) {
    assert.deepEqual(readLayout({ sidebarOrder }).sidebarOrder, defaults);
  }
  const library = migrateLayouts(upgradeAppearance({}, "dark"), "light", new Date());
  const preset = library.presets[0];
  preset.layout = { sidebarOrder: withPrivacy };
  const saved = changeLayoutLibrary(library, { id: preset.id, type: "update", patch: { sidebarOrder: withPrivacy } });
  assert.deepEqual(readLayout(saved.presets[0].layout).sidebarOrder, withPrivacy);
});

test("widget placements and orders are independent across surfaces and saved layouts", async () => {
  const appearance = upgradeAppearance({}, "dark");
  let layouts = migrateLayouts(appearance, "light", new Date());
  const [preset] = layouts.presets;
  // Old layouts contain neither placement list nor a popup order.
  preset.layout = { widgetOrder: ["total", "focus"], hiddenWidgets: ["activity"] };
  const defaultLayout = readLayout(preset.layout);
  assert.deepEqual(defaultLayout.widgetOrder.slice(0, 2), ["total", "focus"]);
  assert.deepEqual(defaultLayout.overviewWidgets, []);
  assert.deepEqual(defaultLayout.popupWidgets, []);
  const change = action => { layouts = changeLayoutLibrary(layouts, { id: preset.id, ...action }); };
  change({ type: "place-widget", surface: "overview", widget: "reef", added: true });
  change({ type: "place-widget", surface: "popup", widget: "reef", added: true });
  change({ type: "place-widget", surface: "popup", widget: "dice", added: true });
  change({ type: "place-widget", surface: "overview", widget: "reef", added: false });
  change({ type: "place-widget", surface: "overview", widget: "date", added: true });
  change({ type: "update", patch: { widgetOrder: ["date", "total", "focus"], popupOrder: ["dice", "popup-clock", "reef"] } });
  change({ type: "create", name: "Away", newId: "away" });
  layouts = changeLayoutLibrary(layouts, { id: "away", type: "place-widget", surface: "popup", widget: "reef", added: false });
  assert.throws(() => change({ type: "place-widget", surface: "menu", widget: "active", added: true }), /where to place/);
  const saved = await makeSettingsFile({}, { appearance, layouts });
  const restored = await readSettingsFile(saved, Date.now(), {}, "light");
  const [original, copy] = restored.layouts.presets.map(item => item.layout);
  assert.deepEqual(original.hiddenWidgets, ["activity"]);
  assert.deepEqual(original.overviewWidgets, ["date"]);
  assert.deepEqual(original.popupWidgets, ["reef", "dice"]);
  assert.deepEqual(original.widgetOrder.slice(0, 3), ["date", "total", "focus"]);
  assert.deepEqual(original.popupOrder.slice(0, 3), ["dice", "popup-clock", "reef"]);
  assert.deepEqual(copy.popupWidgets, ["dice"]);
  assert.deepEqual(copy.overviewWidgets, ["date"]);
});

test("one-slide wallpapers and thumbnails use the slide instead of an older photo", async () => {
  const root = { toggleAttribute() {}, style: new Map() };
  root.style.setProperty = root.style.set;
  root.style.removeProperty = root.style.delete;
  const photo = id => ({ id, image: new Blob([id]) });
  const settings = { backgroundMode: "slideshow", background: photo("old"), slides: [photo("first")] };
  applyBackground(root, settings);
  const url = root.style.get("--wallpaper-image").slice(5, -2);
  assert.equal(await (await fetch(url)).text(), "first");
  applyBackground(root, { ...settings, slides: [] });
  assert.equal(root.style.has("--wallpaper-image"), false);
});

function event() {
  const listeners = new Set();
  return {
    addListener: listener => listeners.add(listener),
    removeListener: listener => listeners.delete(listener),
    emit: value => listeners.forEach(listener => listener(value)),
  };
}

function runtime() {
  const onConnect = event();
  const sizes = [];
  function connect({ name }) {
    const client = { name, onMessage: event(), onDisconnect: event() };
    const worker = { ...client, sender: { id: "test" }, onMessage: event(), onDisconnect: event() };
    let closed = false;
    for (const [port, peer] of [[client, worker], [worker, client]]) {
      port.postMessage = data => {
        if (closed) throw new Error("Disconnected");
        if (typeof data === "string") sizes.push(data.length);
        queueMicrotask(() => { if (!closed) peer.onMessage.emit(data); });
      };
      port.disconnect = () => {
        if (!closed) queueMicrotask(() => peer.onDisconnect.emit());
        closed = true;
      };
    }
    onConnect.emit(worker);
    return client;
  }
  return { id: "test", connect, onConnect, sizes };
}

test("backup ports split large requests and replies and keep Unicode intact", async t => {
  globalThis.chrome = { runtime: runtime() };
  t.after(() => { delete globalThis.chrome; });
  bindBackupTransfers(({ backup }) => ({ backup }));
  const backup = "🌊".repeat(600_000) + "done";
  const result = await transferBackup({ type: "restore", backup });
  assert.equal(result.ok, true);
  assert.equal(result.backup, backup);
  assert.ok(chrome.runtime.sizes.length >= 4);
  assert.ok(Math.max(...chrome.runtime.sizes) <= 1024 * 1024);
  assert.equal((await transferBackup({ type: "preferences" })).ok, false);
});

test("a partial transfer never starts a restore", async t => {
  globalThis.chrome = { runtime: runtime() };
  t.after(() => { delete globalThis.chrome; });
  let calls = 0;
  bindBackupTransfers(() => { calls += 1; });
  const port = chrome.runtime.connect({ name: "work-and-away-backup" });
  port.postMessage('{"type":"restore-backup"');
  await Promise.resolve();
  port.disconnect();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 0);
});
