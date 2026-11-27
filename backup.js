import { isDay } from "./tracking.js";
import { hostFromInput } from "./preferences.js";

const format = "five-minute-web-timer";

export function makeBackup(sessions) {
  return { format, version: 1, createdAt: new Date().toISOString(), sessions };
}

export function readBackup(backup) {
  if (backup?.format !== format || backup.version !== 1 || !Array.isArray(backup.sessions)) {
    throw new Error("Choose a JSON backup from Five-Minute Web Timer.");
  }

  return backup.sessions.map(session => {
    const { id, day, site, start, end, kind = "work" } = session ?? {};
    if (typeof id !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(id)
      || !isDay(day) || typeof site !== "string" || !site || hostFromInput(site) !== site.replace(/\.$/, "")
      || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
      || !Number.isFinite(new Date(start).getTime()) || !Number.isFinite(new Date(end).getTime())
      || end <= start || end - start > 48 * 3_600_000 || !["work", "pause", "idle"].includes(kind)) {
      throw new Error("The backup contains an invalid session. No history was imported.");
    }
    return { id, day, site, start, end, kind };
  });
}
