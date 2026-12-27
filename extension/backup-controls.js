import { backupParts, blockingFromBackup } from "./backup-files.js";
import { readBackup } from "./backup.js";
import { readBlockingBackup } from "./blocking/backup.js";
import { readSettingsFile } from "./settings-file.js";
import { localDay, throughDay } from "./tracking.js";
import { byId, deviceTheme, download, element, rangeLabel, send } from "./view.js";

const modes = {
  both: { label: "Settings and history", action: "backup-all", suffix: "full-backup" },
  settings: { label: "Settings only", action: "export-settings", suffix: "settings" },
  history: { label: "History only", action: "backup", suffix: "history" },
  blockers: { label: "Blockers only", action: "export-blockers", suffix: "blockers" },
};

const count = (number, name) => number.toLocaleString() + " " + name + (number === 1 ? "" : "s");

export function blockerExportSummary(blocking) {
  if (!Array.isArray(blocking?.rules)) {
    throw new Error("Reload the installed Work & Away extension and reopen the dashboard before making this backup.");
  }
  const message = count(blocking.rules.length, "blocker") + " included.";
  return blocking.rules.length ? message : message + " To move rules, back them up where they are listed in Blocking.";
}

function blockingRestoreMessage(result) {
  if (!result) return "The selected file contains 0 blockers.";
  if (result.error) return "Couldn’t restore blockers. " + result.error + " Restore the same file again to retry.";
  const message = count(result.count, "blocker") + " restored.";
  if (result.needsAccess) {
    return message + " " + count(result.needsAccess, "blocker") + " still "
      + (result.needsAccess === 1 ? "needs" : "need") + " site access.";
  }
  if (result.count && result.needsAccess === undefined) return message + " Open Blocking to check site access.";
  return message;
}

function show(node, message, error = false) {
  node.textContent = message;
  node.classList.toggle("is-error", error);
}

export function showBackupRestore(status, messages, result) {
  const text = [...messages, blockingRestoreMessage(result)].join(" ");
  show(status, text, Boolean(result?.error));
  if (!result?.siteAccess) return;
  const grant = element("button", "button secondary small", "Grant site access");
  grant.type = "button";
  const detail = element("span");
  status.append(" ", grant, " ", detail);
  grant.addEventListener("click", async () => {
    grant.disabled = true;
    try {
      if (await chrome.permissions.request(result.siteAccess)) {
        if (grant.isConnected) show(status, [...messages, count(result.count, "blocker") + " restored. Site access granted."].join(" "));
      } else detail.textContent = "Access was declined. You can grant it later in Blocking.";
    } catch (error) {
      detail.textContent = error.message || "Couldn’t grant site access.";
    } finally {
      grant.disabled = false;
    }
  });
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
    for (const row of sessions) { include(row.day); include(throughDay(row)); }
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
      count(layouts.presets.length, "layout")].join(" · ");
    if (blocking) result.blockers = count(blocking.rules.length, "blocker");
  }
  if (parts.blocking) result.blockers = count(readBlockingBackup(parts.blocking, Date.now()).rules.length, "blocker");
  return result;
}

export function bindBackupControls({ withSettings, onStatus, reload, notice }) {
  const quickBackup = byId("quick-backup");
  const quickRestore = byId("quick-restore");
  const quickRestoreFile = byId("quick-restore-file");
  const quickRestoreStatus = byId("quick-restore-status");
  const blockerBackup = byId("backup-blockers");
  const blockerRestore = byId("restore-blockers");
  const blockerFile = byId("blocker-backup-file");
  const blockerStatus = byId("blocker-backup-status");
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

  function controls() {
    quickBackup.disabled = quickRestore.disabled = quickRestoreFile.disabled = open.disabled = busy;
    blockerBackup.disabled = blockerRestore.disabled = blockerFile.disabled = busy;
    close.disabled = save.disabled = backupScope.disabled = files.disabled = busy;
    restore.disabled = restoreScope.disabled = busy || !restoreScope.value;
  }

  function updatePreview() {
    const scope = restoreScope.value;
    preview.hidden = !scope;
    byId("restore-preview-history").hidden = scope === "settings" || scope === "blockers";
    byId("restore-preview-settings").hidden = scope === "history" || scope === "blockers";
    byId("restore-preview-blockers").hidden = scope === "history";
  }

  function setSources(parts, summary = {}) {
    available = parts;
    const options = [];
    if (parts.settings && parts.history) options.push("both");
    for (const part of ["settings", "history"]) if (parts[part]) options.push(part);
    if (blockingFromBackup(parts) !== undefined) options.push("blockers");
    restoreScope.replaceChildren(...(options.length
      ? options.map(key => new Option(modes[key].label, key))
      : [new Option("Choose backup files", "")]));
    restoreScope.value = options[0] ?? "";
    byId("restore-preview-history").textContent = summary.history ?? "";
    byId("restore-preview-settings").textContent = summary.settings ?? "";
    byId("restore-preview-blockers").textContent = summary.blockers ?? "0 blockers";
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
      const { backup, settings } = await (scope === "settings" || scope === "both" ? withSettings(request) : request());
      const blocking = scope === "blockers" ? backup : (settings ?? backup?.settings)?.blocking;
      const detail = scope === "history" ? "" : " " + blockerExportSummary(blocking);
      download(JSON.stringify(backup ?? settings), `work-and-away-${suffix}-${localDay()}.json`, "application/json");
      if (scope === "both" || scope === "history") {
        try {
          onStatus(await send("backup-started"));
        } catch {
          feedback("Backup download started." + detail + " The reminder couldn’t be reset.", true);
          return;
        }
      }
      feedback("Backup download started." + detail);
    } catch (error) {
      feedback(error.message || "Couldn’t create the backup.", true);
    } finally {
      busy = false;
      controls();
    }
  }

  async function restoreFrom(readParts, status, { blockersOnly = false, historySelected = false } = {}) {
    if (busy) return;
    busy = true;
    controls();
    show(status, "Restoring backup…");
    try {
      const parts = await readParts();
      const { settings, history } = parts;
      const onlyBlockers = blockersOnly || parts.blocking !== undefined;
      const blocking = blockingFromBackup(parts);
      if (onlyBlockers && blocking === undefined) {
        throw new Error("This file contains 0 blockers. Use Back up blockers in the installation where your rules are listed.");
      }
      const request = () => onlyBlockers ? send("restore-blockers", { blocking })
        : send("restore-backup", { settings, history, scheme: deviceTheme() });
      const result = await (settings && !onlyBlockers ? withSettings(request, true) : request());
      if (!onlyBlockers) await reload();
      const messages = [];
      if (settings && !onlyBlockers) messages.push("Settings restored.");
      if (history && !onlyBlockers) {
        messages.push(`History merged. ${result.added} new sessions · ${result.extended} updated sessions · ${result.entries} timeline changes`);
        if (result.skipped) messages.push(`${result.skipped} overlapping entries skipped`);
      }
      if (historySelected) show(status, [...messages, "Choose Blockers only to restore the rules from this file."].join(" "));
      else showBackupRestore(status, messages, result.blockingRestore);
    } catch (error) {
      const message = error instanceof SyntaxError ? "Choose a valid JSON backup file." : error.message;
      show(status, message || "Couldn’t restore the backup.", true);
    } finally {
      busy = false;
      controls();
    }
  }

  function pickBackup(input, status, blockersOnly = false) {
    const [file] = input.files;
    input.value = "";
    if (file) restoreFrom(async () => backupParts(JSON.parse(await file.text())), status, { blockersOnly });
  }

  quickBackup.addEventListener("click", () => create("both", notice));
  quickRestore.addEventListener("click", () => quickRestoreFile.click());
  quickRestoreFile.addEventListener("change", () => pickBackup(quickRestoreFile, quickRestoreStatus));
  blockerBackup.addEventListener("click", () => create("blockers", (message, error) => show(blockerStatus, message, error)));
  blockerRestore.addEventListener("click", () => blockerFile.click());
  blockerFile.addEventListener("change", () => pickBackup(blockerFile, blockerStatus, true));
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
        for (const kind of ["settings", "history", "blocking"]) {
          if (!sources[kind]) continue;
          if (parts[kind]) throw new Error(`Choose one source for ${kind}.`);
          parts[kind] = sources[kind];
        }
      }
      if (parts.settings?.blocking !== undefined && parts.blocking !== undefined) {
        throw new Error("Choose one file containing blocker data.");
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
    if (scope === "blockers") {
      restoreFrom(() => ({ blocking: blockingFromBackup(available) }), restoreStatus, { blockersOnly: true });
      return;
    }
    restoreFrom(() => ({
      settings: scope === "history" ? undefined : available.settings,
      history: scope === "settings" ? undefined : available.history,
    }), restoreStatus, { historySelected: scope === "history" && blockingFromBackup(available) !== undefined });
  });
}
