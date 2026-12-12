import { readDayNotes } from "./day-notes.js";
import { readLabels } from "./organize.js";
import { isDay, localDay, readTabTitle } from "./tracking.js";
import { hostFromInput, readCategoryRules } from "./preferences.js";
import { readEdit, validId } from "./sessions.js";
import { HISTORY_FORMAT, supportsBackup } from "./backup-files.js";

export function makeBackup(sessions, edits, categories, notes = []) {
  return { format: HISTORY_FORMAT, version: 3, createdAt: new Date().toISOString(), sessions, edits, categories, notes };
}

export function readBackup(backup) {
  if (!supportsBackup(backup, HISTORY_FORMAT) || !Array.isArray(backup.sessions)) {
    throw new Error("Choose a JSON backup from Work & Away.");
  }

  const sessions = backup.sessions.map(session => {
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
      ...(tabTitle ? { tabTitle } : {}), ...(syncSource ? { syncSource } : {}) };
  });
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
  if (backup.version === 3 && (!Array.isArray(backup.notes) || notes.length !== backup.notes.length)) {
    throw new Error("The backup has missing or invalid day notes. No history was imported.");
  }
  return { sessions, edits, categories: readCategoryRules(backup.categories), notes };
}
