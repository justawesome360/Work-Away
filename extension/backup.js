import { readDayNotes } from "./day-notes.js";
import { matchesHost, readLabels, shortText } from "./organize.js";
import { hasDuration, hasTimes, isDay, localDay, readTabTitle } from "./tracking.js";
import { hostFromInput, readCategoryRules } from "./preferences.js";
import { readEdit, readSummary, validId } from "./sessions.js";
import { HISTORY_FORMAT, supportsBackup } from "./backup-files.js";

export function makeBackup(sessions, edits, categories, notes = [], { sync = false } = {}) {
  const version = sync ? 3 : sessions.some(row => !hasDuration(row)) ? 5 : sessions.some(row => !hasTimes(row)) ? 4 : 3;
  const loggedSites = new Set();
  for (const row of sessions) if (row.site && !row.hideCategory) loggedSites.add(row.site);
  for (const row of edits) if (row.site && !row.deleted && !row.hideCategory) loggedSites.add(row.site);
  const sites = [...loggedSites];
  const used = categories.filter(rule => sites.some(site => matchesHost(site, rule.site)));
  const backup = { format: HISTORY_FORMAT, version, createdAt: new Date().toISOString(), sessions, edits, categories: used, notes };
  if (sync) {
    const untimed = sessions.filter(row => !hasTimes(row) && hasDuration(row));
    const visits = sessions.filter(row => !hasDuration(row));
    backup.sessions = sessions.filter(hasTimes);
    if (untimed.length) backup.untimed = untimed;
    if (visits.length) backup.visits = visits;
  }
  return backup;
}

export function readBackup(backup) {
  if (!supportsBackup(backup, HISTORY_FORMAT) || !Array.isArray(backup.sessions)) {
    throw new Error("Choose a JSON backup from Work & Away.");
  }

  const sessions = backup.sessions.map(session => {
    if (backup.version >= 5 && session?.noDuration === true || backup.version >= 4 && session?.durationMs !== undefined) {
      return readSummary(session);
    }
    const { id, day, site, start, end, kind = "work" } = session ?? {};
    if (!validId(id)
      || !isDay(day) || typeof site !== "string" || (site && hostFromInput(site) !== site.replace(/\.$/, ""))
      || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || !isDay(localDay(start)) || !isDay(localDay(end))
      || end <= start || end - start > 48 * 3_600_000 || !["work", "pause", "idle"].includes(kind)) {
      throw new Error("The backup contains an invalid session. No history was imported.");
    }
    const tabTitle = kind === "work" ? readTabTitle(session.tabTitle) : undefined;
    const syncSource = validId(session.syncSource) ? session.syncSource : undefined;
    return { id, day, site, start, end, kind, ...readLabels(session),
      ...(session.label ? { label: shortText(session.label, 100) } : {}),
      ...(session.note ? { note: shortText(session.note, 1000) } : {}),
      ...(tabTitle ? { tabTitle } : {}), ...(syncSource ? { syncSource } : {}) };
  });
  if (backup.version === 3 && backup.untimed !== undefined) {
    if (!Array.isArray(backup.untimed)) throw new Error("Invalid untimed history in the backup.");
    for (const row of backup.untimed) sessions.push(readSummary(row));
  }
  if (backup.version === 3 && backup.visits !== undefined) {
    if (!Array.isArray(backup.visits) || backup.visits.some(row => row?.noDuration !== true)) {
      throw new Error("Invalid visits in the backup.");
    }
    for (const row of backup.visits) sessions.push(readSummary(row));
  }
  if (backup.version === 1) return { sessions, edits: [], categories: [], notes: [] };
  if (!Array.isArray(backup.edits) || !Array.isArray(backup.categories)) throw new Error("This backup is incomplete.");
  const edits = backup.edits.map(entry => {
    try {
      return readEdit(entry);
    } catch {
      throw new Error("The backup contains an invalid timeline entry. No history was imported.");
    }
  });
  const notes = readDayNotes(backup.notes);
  if (backup.version >= 3 && (!Array.isArray(backup.notes) || notes.length !== backup.notes.length)) {
    throw new Error("The backup has missing or invalid day notes. No history was imported.");
  }
  return { sessions, edits, categories: readCategoryRules(backup.categories), notes };
}
