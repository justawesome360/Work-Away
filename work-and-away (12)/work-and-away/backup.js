import { isDay, readTabTitle } from "./tracking.js";
import { hostFromInput, readCategoryRules } from "./preferences.js";
import { readEdit, validId } from "./sessions.js";

const format = "five-minute-web-timer";

export function makeBackup(sessions, edits, categories) {
  return { format, version: 2, createdAt: new Date().toISOString(), sessions, edits, categories };
}

export function readBackup(backup) {
  if (backup?.format !== format || ![1, 2].includes(backup.version) || !Array.isArray(backup.sessions)) {
    throw new Error("Choose a JSON backup from Work & Away.");
  }

  const sessions = backup.sessions.map(session => {
    const { id, day, site, start, end, kind = "work" } = session ?? {};
    if (!validId(id)
      || !isDay(day) || typeof site !== "string" || !site || hostFromInput(site) !== site.replace(/\.$/, "")
      || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || !Number.isFinite(new Date(start).getTime()) || !Number.isFinite(new Date(end).getTime())
      || end <= start || end - start > 48 * 3_600_000 || !["work", "pause", "idle"].includes(kind)) {
      throw new Error("The backup contains an invalid session. No history was imported.");
    }
    const tabTitle = kind === "work" ? readTabTitle(session.tabTitle) : undefined;
    return { id, day, site, start, end, kind, ...(tabTitle ? { tabTitle } : {}) };
  });
  if (backup.version === 1) return { sessions, edits: [], categories: [] };
  if (!Array.isArray(backup.edits) || !Array.isArray(backup.categories)) throw new Error("This backup is incomplete.");
  const edits = backup.edits.map(entry => {
    try {
      return readEdit(entry);
    } catch {
      throw new Error("The backup contains an invalid timeline entry. No history was imported.");
    }
  });
  return { sessions, edits, categories: readCategoryRules(backup.categories) };
}
