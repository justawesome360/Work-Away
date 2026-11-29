import { isDay } from "./tracking.js";

export function readDayNotes(value) {
  const rows = new Map();
  if (!Array.isArray(value)) return [];
  for (const note of value) {
    if (!isDay(note?.day) || typeof note.text !== "string" ||
      !Number.isSafeInteger(note.updatedAt) || note.updatedAt < 0) continue;
    const normalized = { day: note.day, text: note.text.trim().slice(0, 2000), updatedAt: note.updatedAt };
    const previous = rows.get(note.day);
    if (!previous || normalized.updatedAt > previous.updatedAt ||
        (normalized.updatedAt === previous.updatedAt && normalized.text > previous.text)) {
      rows.set(note.day, normalized);
    }
  }
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day));
}
