import { hourlySlices, PHASE_LABELS, summarize } from "./analytics.js";
import { daysInRange, elapsedOf, hasTimes, isDay, offsetDay, phaseOf } from "./tracking.js";
import { sessionCategory } from "./preferences.js";
import { byId, dateLabel, duration, element, hourLabel, rangeLabel, send, timeLabel } from "./view.js";

/** Dialogs act on the selected range at the time they open. */
export function bindWorkflows({ reload, current }) {
  const review = byId("idle-review-dialog");
  const note = byId("day-note-dialog");
  const noteDate = byId("day-note-date");
  const noteText = byId("day-note-text");
  const noteSave = byId("day-note-save");
  const noteClose = byId("day-note-close");
  const print = byId("print-dialog");
  let noteDay;
  let noteRevision;
  let savedNoteText = "";
  let printData;
  let noteRequest = 0;

  function status(id, error) {
    byId(id).textContent = error;
  }

  for (const button of document.querySelectorAll("[data-close-dialog]")) {
    button.addEventListener("click", () => byId(button.dataset.closeDialog).close());
  }

  byId("review-idle").addEventListener("click", () => {
    const seen = new Set();
    const rows = current().rows.filter(row => {
      if (!hasTimes(row) || phaseOf(row) === "work") return false;
      const key = row.entryStart === undefined ? [row.id, row.day, row.start].join("/") : row.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    byId("idle-review-form").reset();
    const list = byId("idle-review-list");
    const selectAll = element("label", "check-label review-select", "Select all");
    const all = element("input");
    all.type = "checkbox";
    const inputs = rows.map(row => {
      const label = element("label", "review-period");
      const input = element("input");
      input.type = "checkbox";
      const name = row.label || row.breakType || PHASE_LABELS[phaseOf(row)];
      label.append(input, element("span", "", row.personal ? "Personal · " + name : name),
        element("small", "", `${dateLabel(row.day)} · ${timeLabel(row.start)} · ${duration(row.end - row.start, true)}`));
      return { row, input, label };
    });
    selectAll.prepend(all);
    all.addEventListener("change", () => {
      inputs.forEach(({ input }, i) => { input.checked = all.checked && i < 100; });
      if (all.checked && inputs.length > 100) status("idle-review-feedback", "Selected the first 100 periods.");
    });
    list.replaceChildren(selectAll, ...inputs.map(({ label }) => label));
    status("idle-review-feedback", `${rows.length} idle periods · select up to 100`);
    review.showModal();
    byId("idle-review-form").onsubmit = async event => {
      event.preventDefault();
      const label = byId("idle-review-label").value.trim();
      const kind = byId("idle-review-kind").value;
      if (!label) return status("idle-review-feedback", "Enter a label.");
      const selected = inputs.filter(({ input }) => input.checked);
      if (!selected.length || selected.length > 100) return status("idle-review-feedback", "Select 1 to 100 idle periods.");
      const entries = selected.map(({ row }) => {
        const { id, day, start, end } = row;
        const reference = row.entryStart === undefined ? { origin: { id, day, start, end } }
          : { id, revision: row.updatedAt };
        return { ...reference, entry: { label, kind: kind || phaseOf(row),
          personal: kind === "work" ? false : Boolean(row.personal),
          start: row.entryStart ?? start, end: row.entryEnd ?? end } };
      });
      byId("idle-review-save").disabled = true;
      try {
        await send("review-idle", { entries });
        review.close();
        await reload();
      } catch (error) {
        status("idle-review-feedback", error.message);
      } finally {
        byId("idle-review-save").disabled = false;
      }
    };
  });

  async function loadNote(day, focus = false) {
    const request = ++noteRequest;
    noteDay = day;
    noteRevision = 0;
    noteDate.value = day;
    savedNoteText = noteText.value = "";
    noteText.disabled = noteSave.disabled = true;
    status("day-note-feedback", "Loading daily log…");
    try {
      const { notes } = await send("day", { day });
      if (request !== noteRequest || !note.open) return;
      noteRevision = notes[0]?.updatedAt ?? 0;
      savedNoteText = noteText.value = notes[0]?.text ?? "";
      noteText.disabled = noteSave.disabled = false;
      if (focus) noteText.focus();
      status("day-note-feedback", "");
    } catch (error) {
      if (request === noteRequest && note.open) status("day-note-feedback", error.message);
    }
  }

  function openNote(day) {
    if (note.open) return;
    note.showModal();
    loadNote(day, true);
  }

  function canLeaveNote() {
    return !noteDate.disabled && (noteText.value.trim() === savedNoteText
      || window.confirm("Discard the unsaved changes to this daily log?"));
  }

  noteDate.addEventListener("change", () => {
    const day = noteDate.value;
    if (!isDay(day)) {
      noteDate.value = noteDay;
      status("day-note-feedback", "Choose a valid date.");
    } else if (day !== noteDay) {
      if (canLeaveNote()) loadNote(day);
      else noteDate.value = noteDay;
    }
  });
  noteClose.addEventListener("click", () => {
    if (canLeaveNote()) note.close();
  });
  note.addEventListener("cancel", event => {
    if (!canLeaveNote()) event.preventDefault();
  });
  byId("open-day-note").addEventListener("click", () => openNote(current().to));
  byId("day-note-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (noteSave.disabled || noteDate.value !== noteDay) return;
    noteDate.disabled = noteText.disabled = noteSave.disabled = noteClose.disabled = true;
    status("day-note-feedback", "Saving daily log…");
    try {
      await send("day-note", { day: noteDay, revision: noteRevision, text: noteText.value });
    } catch (error) {
      status("day-note-feedback", error.message);
      return;
    } finally {
      noteDate.disabled = noteText.disabled = noteSave.disabled = noteClose.disabled = false;
    }
    note.close();
    await reload();
  });

  byId("open-timesheet").addEventListener("click", () => {
    printData = current();
    byId("print-range").textContent = rangeLabel(printData.from, printData.to);
    print.showModal();
  });
  byId("print-form").addEventListener("submit", event => {
    event.preventDefault();
    buildTimesheet(byId("timesheet-paper"), printData, byId("print-entries").checked, byId("print-notes").checked);
    print.close();
    window.print();
  });
  window.addEventListener("afterprint", () => byId("timesheet-paper").replaceChildren());
  return openNote;
}

function table(headings, rows) {
  const node = element("table");
  const header = element("thead");
  const row = element("tr");
  row.append(...headings.map(name => {
    const cell = element("th", "", name);
    cell.scope = "col";
    return cell;
  }));
  header.append(row);
  const body = element("tbody");
  for (const values of rows) {
    const row = element("tr");
    row.append(...values.map(value => element("td", "", value)));
    body.append(row);
  }
  node.append(header, body);
  return node;
}

function buildTimesheet(paper, { rows, notes, from, to, preferences }, entries, includeNotes) {
  const totals = summarize(rows).totals;
  paper.replaceChildren(element("h1", "", "Work & Away timesheet"), element("p", "", rangeLabel(from, to)));
  paper.append(table(["Active work", "Short idle", "Long idle", "Active + short idle"],
    [[totals.work, totals.pause, totals.idle, totals.work + totals.pause].map(time => duration(time, true))]));
  const days = new Map();
  for (const row of rows) {
    const key = row.through ? row.day + "/" + row.through : row.day;
    const list = days.get(key) ?? [];
    list.push(row);
    days.set(key, list);
  }
  const notesByDay = new Map(includeNotes ? notes.filter(note => note.text).map(note => [note.day, note.text]) : []);
  for (const key of [...new Set([...days.keys(), ...notesByDay.keys()])].sort()) {
    const [day, through] = key.split("/");
    const rows = (days.get(key) ?? []).sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity));
    const totals = summarize(rows).totals;
    paper.append(element("h2", "", through ? rangeLabel(day, through) : dateLabel(day, true)));
    paper.append(element("p", "", `${duration(totals.work, true)} active · ${duration(totals.pause, true)} short idle · ${duration(totals.idle, true)} long idle`));
    if (notesByDay.has(key)) paper.append(element("p", "printed-note", notesByDay.get(key)));
    if (!entries || !rows.length) continue;
    paper.append(table(["Time", "Activity", "Category / Project", "Duration", ...(includeNotes ? ["Notes"] : [])],
      rows.map(row => [
        hasTimes(row) ? `${timeLabel(row.start)} – ${timeLabel(row.end)}` : "No time log present",
        row.label || row.breakType || row.site || row.app || PHASE_LABELS[phaseOf(row)],
        [sessionCategory(row, preferences.categories), row.project].filter(Boolean).join(" / "),
        duration(elapsedOf(row), true),
        ...(includeNotes ? [row.note ?? ""] : []),
      ])));
  }
}

function signed(time) {
  if (Math.abs(time) < 1000) return "0s";
  return (time < 0 ? "−" : "+") + duration(Math.abs(time), true);
}

function busiestHour(rows) {
  const hours = Array(24).fill(0);
  for (const row of rows) {
    if (phaseOf(row) === "work") {
      for (const { hour, elapsed } of hourlySlices(row)) hours[hour] += elapsed;
    }
  }
  const top = Math.max(...hours);
  return top ? `${hourLabel(hours.indexOf(top))} · ${duration(top)} active` : "No recorded work";
}

function compare(current, prior) {
  const selected = summarize(current);
  const previous = summarize(prior);
  const totals = table(["Activity", "Selected", "Previous", "Change"], Object.entries(selected.totals).map(([phase, time]) => [
    PHASE_LABELS[phase], duration(time, true), duration(previous.totals[phase], true), signed(time - previous.totals[phase]),
  ]));
  const oldSites = new Map(previous.sites.map(site => [site.site, site.elapsed]));
  const changes = new Map([...oldSites].map(([site, time]) => [site, -time]));
  for (const { site, elapsed } of selected.sites) changes.set(site, elapsed - (oldSites.get(site) ?? 0));
  const movers = [...changes].filter(([, time]) => Math.abs(time) >= 1000)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4);
  const bits = [totals, element("p", "compare-summary", "Busiest hour · " + busiestHour(current)
    + " · Previous: " + busiestHour(prior))];
  if (movers.length) {
    bits.push(element("h3", "compare-heading", "Biggest website changes"),
      table(["Website", "Change"], movers.map(([site, time]) => [site, signed(time)])));
  }
  return bits;
}

export function bindExtraReports(showTimeline) {
  let report;
  let previous;
  let pending;
  let group = "project";

  function renderGroups() {
    if (!report) return;
    const groups = new Map();
    const groupBy = group;
    const memberships = row => groupBy === "project" ? (row.project ? [row.project] : []) : row.tags ?? [];
    for (const row of report.sessions) {
      if (phaseOf(row) !== "work") continue;
      for (const name of memberships(row)) {
        const key = name.toLowerCase();
        const value = groups.get(key) ?? { name, time: 0 };
        value.time += elapsedOf(row);
        groups.set(key, value);
      }
    }
    const items = [...groups.values()].sort((a, b) => b.time - a.time || a.name.localeCompare(b.name));
    const content = items.length ? items.map(({ name, time }) => {
      const item = element("li");
      const button = element("button", "domain-row compare-group");
      button.type = "button";
      button.append(element("span", "domain-name", name), element("span", "duration", duration(time, true)));
      button.addEventListener("click", () => showTimeline({ selection: {
        label: name, matches: row => phaseOf(row) === "work" && memberships(row)
          .some(value => value.toLowerCase() === name.toLowerCase()),
      } }));
      item.append(button);
      return item;
    }) : [element("li", "empty", `No ${group === "project" ? "project" : "tag"} activity in this period.`)];
    byId("group-summary").replaceChildren(...content);
  }

  for (const button of document.querySelectorAll("[data-group-report]")) {
    button.addEventListener("click", () => {
      group = button.dataset.groupReport;
      for (const option of document.querySelectorAll("[data-group-report]")) {
        option.setAttribute("aria-pressed", String(option === button));
      }
      renderGroups();
    });
  }

  return async data => {
    report = data;
    if (!data) {
      pending = undefined;
      previous = undefined;
      byId("group-summary").replaceChildren();
      byId("compare-range").textContent = "";
      byId("compare-content").textContent = "Loading activity…";
      return;
    }
    if (!byId("projects-and-tags").hasAttribute("data-widget-hidden")) renderGroups();
    if (byId("period-comparison").hasAttribute("data-widget-hidden")) {
      pending = undefined;
      return;
    }
    const { from, to } = data;
    const previousFrom = offsetDay(from, -daysInRange(from, to));
    const previousTo = offsetDay(from, -1);
    const key = from + "/" + to;
    byId("compare-range").textContent = "Compared with " + rangeLabel(previousFrom, previousTo);
    if (previous?.key === key && previous.current === data.sessions) {
      byId("compare-content").replaceChildren(...compare(data.sessions, previous.sessions));
      return;
    }
    if (pending?.key === key && pending.current === data.sessions) return;
    const query = { key, current: data.sessions };
    pending = query;
    byId("compare-content").textContent = "Loading previous period…";
    try {
      const { sessions } = await send("report", { from: previousFrom, to: previousTo });
      if (pending !== query) return;
      previous = { ...query, sessions };
      byId("compare-content").replaceChildren(...compare(report.sessions, sessions));
    } catch (error) {
      if (pending === query) byId("compare-content").textContent = error.message;
    } finally {
      if (pending === query) pending = undefined;
    }
  };
}
