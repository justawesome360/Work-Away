export const HISTORY_FORMAT = "five-minute-web-timer";
export const SETTINGS_FORMAT = "work-and-away-settings";
const fullFormat = "work-and-away-full-backup";

export function fullBackup(settings, history) {
  return { format: fullFormat, version: 1, settings, history };
}

export function backupParts(file) {
  if (file?.format === SETTINGS_FORMAT && [1, 2, 3].includes(file.version)) return { settings: file };
  if (file?.format === HISTORY_FORMAT && [1, 2, 3].includes(file.version)) return { history: file };
  if (file?.format === fullFormat && file.version === 1) {
    const settings = file.settings?.format === SETTINGS_FORMAT ? file.settings : undefined;
    const history = file.history?.format === HISTORY_FORMAT ? file.history : undefined;
    if (settings || history) return { settings, history };
  }
  throw new Error("Choose a settings, history, or full backup exported from Work & Away.");
}
