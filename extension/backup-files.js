export const HISTORY_FORMAT = "five-minute-web-timer";
export const SETTINGS_FORMAT = "work-and-away-settings";
export const BLOCKERS_FORMAT = "work-and-away-blockers";
const fullFormat = "work-and-away-full-backup";

export function fullBackup(settings, history) {
  return { format: fullFormat, version: 1, settings, history };
}

export function supportsBackup(file, format) {
  return file?.format === format && ([1, 2, 3].includes(file.version) || (format === HISTORY_FORMAT && [4, 5].includes(file.version)));
}

export function backupParts(file) {
  if (supportsBackup(file, SETTINGS_FORMAT)) return { settings: file };
  if (supportsBackup(file, HISTORY_FORMAT)) return { history: file };
  if (file?.format === BLOCKERS_FORMAT && file.version === 1) return { blocking: file };
  if (file?.format === fullFormat && file.version === 1) {
    const { settings, history } = file;
    if (!supportsBackup(settings, SETTINGS_FORMAT) || !supportsBackup(history, HISTORY_FORMAT)) {
      throw new Error("This combined backup is incomplete or uses an unsupported version. Nothing was restored.");
    }
    return { settings, history };
  }
  throw new Error("Choose a settings, history, blocker, or full backup exported from Work & Away.");
}

export const blockingFromBackup = parts => parts.blocking ?? parts.settings?.blocking;
