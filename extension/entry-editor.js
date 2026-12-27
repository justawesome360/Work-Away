import { hasTimes, localDay, phaseOf, throughDay } from "./tracking.js";
import { byId, send } from "./view.js";
import { sessionReference } from "./privacy-history.js";

const dialog = byId("entry-dialog");
const form = byId("entry-form");
const start = byId("entry-start");
const end = byId("entry-end");
const save = byId("save-entry");
const remove = byId("remove-entry");
const errorBox = byId("entry-error");
const close = byId("close-entry");

function localTimestamp(time) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

export function bindEntryEditor(onChange) {
  let source;
  let originalStart;
  let originalEnd;
  let initialStart;
  let initialEnd;
  let busy = false;

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });

  function reference() {
    if (source?.entryStart !== undefined) return { id: source.id, revision: source.updatedAt };
    if (source) {
      const { day, id, start, end } = source;
      return { origin: { day, id, start, end } };
    }
    return {};
  }

  async function submit(type, entry) {
    busy = save.disabled = remove.disabled = close.disabled = true;
    errorBox.hidden = true;
    try {
      if (source && !hasTimes(source)) {
        await send("privacy-edit-summary", { input: { ...entry, newSite: entry.site, newCategory: entry.category,
          refs: [sessionReference(source)], from: source.day, to: throughDay(source) } });
      } else await send(type, { ...reference(), entry });
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      return;
    } finally {
      busy = save.disabled = remove.disabled = close.disabled = false;
    }
    dialog.close();
    await onChange(source && !hasTimes(source) ? null : entry, type, source);
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const entry = {
      start: start.value === initialStart ? originalStart : Date.parse(start.value),
      end: end.value === initialEnd ? originalEnd : Date.parse(end.value),
      kind: byId("entry-kind").value,
      personal: byId("entry-personal").checked,
      site: byId("entry-site").value,
      label: byId("entry-label").value,
      category: byId("entry-category").value,
      note: byId("entry-note").value,
      project: byId("entry-project").value,
      tags: byId("entry-tags").value,
    };
    submit("save-entry", entry);
  });
  remove.addEventListener("click", () => submit("remove-entry"));

  return (row, day) => {
    source = row;
    const untimed = Boolean(row && !hasTimes(row));
    byId("entry-times").hidden = byId("entry-overlap-help").hidden = start.disabled = end.disabled = untimed;
    const now = Date.now();
    const defaultEnd = day === localDay(now) ? now : Date.parse(day + "T09:15:00");
    originalStart = row?.entryStart ?? row?.start ?? defaultEnd - 900_000;
    originalEnd = row?.entryEnd ?? row?.end ?? defaultEnd;
    start.value = localTimestamp(originalStart);
    end.value = localTimestamp(originalEnd);
    initialStart = start.value;
    initialEnd = end.value;
    byId("entry-kind").value = row ? phaseOf(row) : "work";
    byId("entry-personal").checked = Boolean(row?.personal);
    for (const name of ["site", "label", "category", "note", "project"]) byId("entry-" + name).value = row?.[name] ?? "";
    byId("entry-tags").value = (row?.tags ?? []).join(", ");
    byId("entry-heading").textContent = row ? "Edit entry" : "Add entry";
    byId("entry-help").textContent = untimed ? "No time log present. Edit the details for this entry."
      : row ? "Adjust the time or add details." : "Log work or a break in your timeline.";
    remove.hidden = !row?.origin;
    remove.textContent = row?.origin ? "Undo correction" : "Remove entry";
    errorBox.hidden = true;
    dialog.showModal();
  };
}
