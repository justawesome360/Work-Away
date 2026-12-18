import { backupParts } from "./backup-files.js";
import { readBackup } from "./backup.js";
import { readSettingsFile } from "./settings-file.js";
import { localDay } from "./tracking.js";
import { byId, deviceTheme, download, rangeLabel, send } from "./view.js";

const modes = {
  both: { label: "Settings and history", action: "backup-all", suffix: "full-backup" },
  settings: { label: "Settings only", action: "export-settings", suffix: "settings" },
  history: { label: "History only", action: "backup", suffix: "backup" },
};

const count = (number, name) => number.toLocaleString() + " " + name + (number === 1 ? "" : "s");

export function blockingRestoreMessage(result) {
  if (!result) return "";
  if (result.error) return "Couldn’t restore blockers. " + result.error + " Restore the same file again to retry.";
  const message = result.count ? count(result.count, "blocker") + " restored." : "";
  if (result.needsAccess) {
    return message + " " + count(result.needsAccess, "blocker") + " still "
      + (result.needsAccess === 1 ? "needs" : "need") + " site access. Open Blocking and choose Grant site access.";
  }
  if (result.count && result.needsAccess === undefined) return message + " Open Blocking to check site access.";
  return message;
}

// Validate with the same readers as the worker, without writing any data.
// These are source counts, since merging may skip duplicates or overlaps.
async function describeBackup(parts) {
  const result = {};
  if (parts.history) {
    const { sessions, edits, notes } = readBackup(parts.history);
    let first;
    let last;
    function include(day) {
      if (!first || day < first) first = day;
      if (!last || day > last) last = day;
    }
    for (const row of sessions) include(row.day);
    for (const row of edits) {
      if (row.deleted) continue;
      include(localDay(row.start));
      include(localDay(row.end - 1));
    }
    const savedNotes = notes.filter(note => note.text);
    for (const note of savedNotes) include(note.day);
    result.history = [first && rangeLabel(first, last), count(sessions.length, "recorded session"),
      count(edits.length, "timeline change"), count(savedNotes.length, "day note")].filter(Boolean).join(" · ");
  }
  if (parts.settings) {
    const { appearance, layouts, blocking } = await readSettingsFile(parts.settings, Date.now(), {}, deviceTheme());
    result.settings = ["Preferences", count(appearance.presets.length, "appearance preset"),
      count(layouts.presets.length, "layout"), ...(blocking ? [count(blocking.rules.length, "blocker")] : [])].join(" · ");
  }
  return result;
}

export function bindBackupControls({ withSettings, onStatus, reload, notice }) {
  const quickBackup = byId("quick-backup");
  const quickRestore = byId("quick-restore");
  const quickRestoreFile = byId("quick-restore-file");
  const quickRestoreStatus = byId("quick-restore-status");
  const open = byId("advanced-backup");
  const dialog = byId("backup-dialog");
  const close = byId("backup-dialog-close");
  const files = byId("restore-files");
  const backupScope = byId("backup-scope");
  const restoreScope = byId("restore-scope");
  const save = byId("backup-download");
  const restore = byId("restore-backup");
  const downloadStatus = byId("backup-download-status");
  const restoreStatus = byId("backup-restore-status");
  const preview = byId("restore-preview");
  let available = {};
  let reading = 0;
  let busy = false;

  function show(node, message, error = false) {
    node.textContent = message;
    node.classList.toggle("is-error", error);
  }

  function controls() {
    quickBackup.disabled = quickRestore.disabled = quickRestoreFile.disabled = open.disabled = busy;
    close.disabled = save.disabled = backupScope.disabled = files.disabled = busy;
    restore.disabled = restoreScope.disabled = busy || !restoreScope.value;
  }

  function updatePreview() {
    const scope = restoreScope.value;
    preview.hidden = !scope;
    byId("restore-preview-history").hidden = scope === "settings";
    byId("restore-preview-settings").hidden = scope === "history";
  }

  function setSources(parts, summary = {}) {
    available = parts;
    const options = [];
    if (parts.settings && parts.history) options.push("both");
    for (const part of ["settings", "history"]) if (parts[part]) options.push(part);
    restoreScope.replaceChildren(...(options.length
      ? options.map(key => new Option(modes[key].label, key))
      : [new Option("Choose backup files", "")]));
    restoreScope.value = options[0] ?? "";
    byId("restore-preview-history").textContent = summary.history ?? "";
    byId("restore-preview-settings").textContent = summary.settings ?? "";
    updatePreview();
    controls();
  }

  async function create(scope, feedback) {
    if (busy) return;
    const { action, suffix } = modes[scope];
    busy = true;
    controls();
    feedback("Preparing backup…");
    try {
      const request = () => send(action, { scheme: deviceTheme() });
      const { backup, settings } = await (scope === "history" ? request() : withSettings(request));
      download(JSON.stringify(backup ?? settings), `work-and-away-${suffix}-${localDay()}.json`, "application/json");
      if (scope !== "settings") {
        try {
          onStatus(await send("backup-started"));
        } catch {
          feedback("Backup download started. The reminder couldn’t be reset.", true);
          return;
        }
      }
      feedback("Backup download started.");
    } catch (error) {
      feedback(error.message || "Couldn’t create the backup.", true);
    } finally {
      busy = false;
      controls();
    }
  }

  async function restoreFrom(readParts, status) {
    if (busy) return;
    busy = true;
    controls();
    show(status, "Restoring backup…");
    try {
      const { settings, history } = await readParts();
      const request = () => send("restore-backup", { settings, history, scheme: deviceTheme() });
      const result = await (settings ? withSettings(request, true) : request());
      await reload();
      const messages = [];
      if (settings) messages.push("Settings restored.");
      if (history) {
        messages.push(`History merged. ${result.added} new sessions · ${result.extended} updated sessions · ${result.entries} timeline changes`);
        if (result.skipped) messages.push(`${result.skipped} overlapping entries skipped`);
      }
      messages.push(blockingRestoreMessage(result.blockingRestore));
      show(status, messages.filter(Boolean).join(" "), Boolean(result.blockingRestore?.error));
    } catch (error) {
      const message = error instanceof SyntaxError ? "Choose a valid JSON backup file." : error.message;
      show(status, message || "Couldn’t restore the backup.", true);
    } finally {
      busy = false;
      controls();
    }
  }

  quickBackup.addEventListener("click", () => create("both", notice));
  quickRestore.addEventListener("click", () => quickRestoreFile.click());
  quickRestoreFile.addEventListener("change", () => {
    const [file] = quickRestoreFile.files;
    quickRestoreFile.value = "";
    if (file) restoreFrom(async () => backupParts(JSON.parse(await file.text())), quickRestoreStatus);
  });
  open.addEventListener("click", () => {
    backupScope.value = "both";
    show(downloadStatus, "");
    show(restoreStatus, "");
    dialog.showModal();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    reading += 1;
    files.value = "";
    setSources({});
  });
  byId("backup-download-form").addEventListener("submit", event => {
    event.preventDefault();
    create(backupScope.value, (message, error) => show(downloadStatus, message, error));
  });
  restoreScope.addEventListener("change", updatePreview);
  files.addEventListener("change", async () => {
    const token = ++reading;
    const chosen = Array.from(files.files);
    setSources({});
    show(restoreStatus, chosen.length ? "Reading backup files…" : "");
    try {
      const parts = {};
      for (const file of chosen) {
        const sources = backupParts(JSON.parse(await file.text()));
        for (const kind of ["settings", "history"]) {
          if (!sources[kind]) continue;
          if (parts[kind]) throw new Error(`Choose one source for ${kind}.`);
          parts[kind] = sources[kind];
        }
      }
      if (token !== reading) return;
      const summary = await describeBackup(parts);
      if (token !== reading) return;
      setSources(parts, summary);
      show(restoreStatus, "");
    } catch (error) {
      if (token !== reading) return;
      show(restoreStatus, error instanceof SyntaxError ? "Choose valid JSON backup files." : error.message, true);
    }
  });
  byId("backup-restore-form").addEventListener("submit", event => {
    event.preventDefault();
    const scope = restoreScope.value;
    if (!scope) return;
    restoreFrom(() => ({
      settings: scope === "history" ? undefined : available.settings,
      history: scope === "settings" ? undefined : available.history,
    }), restoreStatus);
  });
}
