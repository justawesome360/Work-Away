import { automaticBreak, callCorrection, readCalendar, suggestCalls } from "./call-calendar.js";
import { daysInRange, localDay, offsetDay } from "./tracking.js";
import { dateLabel, duration, element, send, timeLabel } from "./view.js";

const storageKey = "meetingCalendar";
const pageSize = 20;
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const timeSpan = ({ start, end }) => `${timeLabel(start)} – ${timeLabel(end)}`;
const gapLabel = row => `${dateLabel(row.day)} · ${timeSpan(row)} · ${duration(row.end - row.start, true)}`;
const phase = row => row.kind === "pause" ? "Short idle" : "Long idle";

function button(text, run, style = "secondary") {
  const node = element("button", "button small " + style, text);
  node.type = "button";
  node.addEventListener("click", run);
  return node;
}

function field(title, input) {
  const label = element("label", "call-field", title);
  label.append(input);
  return label;
}

function heading(text) {
  const header = element("header", "card-header");
  header.append(element("h2", "", text));
  return header;
}

function input(type) {
  const node = element("input");
  node.type = type;
  return node;
}

// The dialog uses a snapshot of the offered gaps. A popup refresh must not
// move an in-progress split to another gap. review-idle rechecks it at save.
function editCall(choices, onSaved) {
  const dialog = element("dialog", "call-dialog");
  dialog.setAttribute("aria-label", "I was on a call");
  const form = element("form");
  const period = element("select");
  choices.forEach(({ row }, i) => period.add(new Option(gapLabel(row), i)));
  const mode = element("div", "segmented");
  const all = button("All work", () => select("all"));
  const part = button("Part work", () => select("part"));
  const match = button("Calendar match", () => select("match"));
  mode.append(all, part, match);
  const meeting = element("select");
  const meetingField = field("Meeting overlap", meeting);
  const position = element("select");
  position.add(new Option("Call first", "first"));
  position.add(new Option("Call last", "last"));
  const amount = input("number");
  const units = element("span");
  const slider = input("range");
  slider.setAttribute("aria-label", "Call duration");
  const split = element("div", "call-split");
  const length = field("", amount);
  length.prepend(units);
  split.append(field("Order", position), length, slider);
  const bar = element("div", "call-bar");
  const fill = element("span");
  bar.append(fill);
  const preview = element("p", "call-preview");
  preview.setAttribute("aria-live", "polite");
  const label = input("text");
  label.maxLength = 100;
  const useTitle = button("Use meeting name", () => { label.value = meetingChoice().title; }, "subtle");
  const name = element("div", "call-name");
  name.append(field("Label", label), useTitle);
  const privacy = element("p", "field-help", "Saved labels appear in history, backups and any enabled history sync.");
  const error = element("p", "alert");
  error.hidden = true;
  error.setAttribute("role", "alert");
  const actions = element("footer", "entry-actions");
  const cancel = button("Leave as is", () => dialog.close(), "subtle");
  const save = element("button", "button primary small", "Save as work");
  save.type = "submit";
  actions.append(cancel, save);
  form.append(heading("I was on a call"), choices.length > 1 ? field("Idle period", period)
    : element("p", "", gapLabel(choices[0].row)), mode, meetingField, split, bar, preview, name, privacy, error, actions);
  dialog.append(form);
  document.body.append(dialog);

  let current;
  let unit;
  let selected;
  const meetingChoice = () => current.matches[meeting.selectedIndex];

  function interval() {
    if (selected === "match") return meetingChoice();
    const { start, end } = current.row;
    if (selected === "all") return { start, end };
    const size = amount.valueAsNumber * unit;
    return position.value === "first" ? { start, end: start + size } : { start: end - size, end };
  }

  function paint() {
    const row = current.row;
    const total = row.end - row.start;
    const call = interval();
    const size = call.end - call.start;
    const valid = amount.disabled || amount.validity.valid;
    fill.style.marginLeft = valid ? `${100 * (call.start - row.start) / total}%` : "0";
    fill.style.width = valid ? `${100 * size / total}%` : "0";
    if (!valid) {
      preview.textContent = `Enter 1 to ${amount.max} ${units.textContent.toLowerCase()}.`;
      return;
    }
    const rest = size < total ? ` · ${duration(total - size, true)} stays ${phase(row).toLowerCase()}` : "";
    preview.textContent = `${timeSpan(call)} · ${duration(size, true)} work${rest}`;
    slider.setAttribute("aria-valuetext", duration(size, true));
  }

  function select(value) {
    selected = value;
    all.setAttribute("aria-pressed", String(value === "all"));
    part.setAttribute("aria-pressed", String(value === "part"));
    match.setAttribute("aria-pressed", String(value === "match"));
    meetingField.hidden = useTitle.hidden = value !== "match";
    split.hidden = amount.disabled = value !== "part";
    label.placeholder = value === "match" ? "Meeting" : "Call";
    paint();
  }

  function choosePeriod() {
    current = choices[period.selectedIndex];
    const { row, matches } = current;
    const elapsed = row.end - row.start;
    unit = elapsed < 120_000 ? 1000 : 60_000;
    units.textContent = unit === 1000 ? "Seconds" : "Minutes";
    part.hidden = elapsed < 2000;
    amount.required = true;
    amount.min = slider.min = "1";
    amount.max = slider.max = String(Math.max(1, Math.ceil(elapsed / unit) - 1));
    amount.value = slider.value = String(Math.max(1, Math.floor(elapsed / unit / 2)));
    position.selectedIndex = 0;
    meeting.replaceChildren(...matches.map((event, i) => new Option(`${timeSpan(event)} · ${event.title}`, i)));
    match.hidden = !matches.length;
    label.value = "";
    select(matches.length ? "match" : "all");
  }

  period.addEventListener("change", choosePeriod);
  position.addEventListener("change", paint);
  meeting.addEventListener("change", () => { label.value = ""; paint(); });
  slider.addEventListener("input", () => { amount.value = slider.value; paint(); });
  amount.addEventListener("input", () => { slider.value = amount.value; paint(); });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("cancel", event => { if (save.disabled) event.preventDefault(); });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (save.disabled) return;
    error.hidden = true;
    save.disabled = cancel.disabled = true;
    try {
      const { start, end } = interval();
      const correction = callCorrection(current.row, start, end, label.value.trim() || label.placeholder);
      await send("review-idle", { entries: [correction] });
      dialog.close();
      onSaved(end - start);
    } catch (reason) {
      error.textContent = reason.message;
      error.hidden = false;
      save.disabled = cancel.disabled = false;
    }
  });
  choosePeriod();
  dialog.showModal();
}

function calendarControls(feedback) {
  const card = element("section", "card settings-card");
  const header = heading("Local calendar");
  const actions = element("div", "input-actions");
  const file = input("file");
  file.accept = ".ics,text/calendar";
  file.hidden = true;
  const load = button("Import .ics", () => file.click(), "primary");
  const remove = button("Remove calendar", () => change(null), "subtle");
  remove.hidden = true;
  const description = element("p", "field-help",
    "Import a calendar export to match meetings with idle time. Names and times stay in this profile. Reimporting replaces the calendar. Saved calls stay in your timeline.");
  const summary = element("p", "call-calendar-summary");
  actions.append(file, load, remove);
  header.append(actions);
  card.append(header, description, summary);
  file.addEventListener("change", () => {
    const selected = file.files[0];
    file.value = "";
    if (selected) change(selected);
  });

  async function change(selected) {
    load.disabled = remove.disabled = true;
    try {
      if (selected) {
        if (selected.size > 5 * 1024 * 1024) throw new Error("Choose a calendar file up to 5 MB.");
        const calendar = readCalendar(await selected.text());
        await chrome.storage.local.set({ [storageKey]: { ...calendar, imported: Date.now() } });
        feedback.textContent = "Calendar imported. Review each match before saving.";
      } else {
        await chrome.storage.local.remove(storageKey);
        feedback.textContent = "Calendar removed from this profile.";
      }
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      load.disabled = remove.disabled = false;
    }
  }

  return { card, paint(calendar) {
    remove.hidden = !calendar;
    load.textContent = calendar ? "Replace .ics" : "Import .ics";
    summary.textContent = calendar ? `${calendar.events.length} timed events or series · Imported ${dateLabel(localDay(calendar.imported))}`
      + (calendar.skipped ? ` · ${calendar.skipped} cancelled, free, all-day or unsupported events skipped` : "") : "";
  } };
}

export function bindCalls({ root, reload, compact = false }) {
  const feedback = element("p", "call-feedback");
  feedback.setAttribute("role", "status");
  const panel = element("section", compact ? "card calls-compact" : "card settings-card calls-review");
  const list = element("div", "call-list");
  let recent = [];
  let key;
  let calendar;
  let history;
  let page = 0;
  let controls;
  let dates;
  let filter;
  let request = 0;
  if (compact) {
    root.hidden = true;
    root.append(panel);
  } else {
    root.classList.add("settings-grid", "calls-page");
    controls = calendarControls(feedback);
    const form = element("form", "call-dates");
    const from = input("date");
    const to = input("date");
    from.required = to.required = true;
    from.value = offsetDay(localDay(), -6);
    to.value = localDay();
    const find = element("button", "button small secondary", "Show dates");
    const recentButton = button("Recent", () => {
      request++;
      history = undefined;
      page = 0;
      paint();
    }, "subtle");
    const only = input("checkbox");
    const matches = element("label", "check-label", "Calendar matches only");
    matches.prepend(only);
    only.addEventListener("change", () => { page = 0; paint(); });
    filter = { only, matches };
    dates = { from, to, recentButton };
    form.append(field("From", from), field("Through", to), find, recentButton);
    form.addEventListener("submit", event => {
      event.preventDefault();
      showRange(from.value, to.value);
    });
    const header = heading("Review idle time");
    header.append(matches);
    panel.append(header, form);
    root.append(controls.card, panel);
  }
  panel.append(feedback, list);

  async function showRange(from, to) {
    const token = ++request;
    feedback.textContent = "Loading idle periods…";
    try {
      if (from > to || to > localDay() || daysInRange(from, to) > 31) {
        throw new Error("Choose up to 31 days ending today or earlier.");
      }
      const data = await send("report", { from, to });
      if (request !== token) return;
      history = { from, to, rows: data.sessions.filter(row => automaticBreak(row) && row.end <= data.observedAt) };
      feedback.textContent = "";
      page = 0;
      paint();
    } catch (error) {
      if (request === token) feedback.textContent = error.message;
    }
  }

  async function saved(size) {
    try {
      await reload();
      if (history) await showRange(history.from, history.to);
      feedback.textContent = `Saved ${duration(size, true)} as work. Undo in Timeline.`;
      if (compact) root.hidden = false;
    } catch (error) {
      feedback.textContent = "Call saved. " + error.message;
    }
  }

  function paint() {
    const choices = suggestCalls(history?.rows ?? recent, calendar?.events ?? []);
    if (compact) {
      root.hidden = !choices.length && !feedback.textContent;
      list.replaceChildren();
      if (!choices.length) return;
      const { row, matches } = choices[0];
      const summary = element("div");
      const when = row.day === localDay() ? "" : dateLabel(row.day) + " · ";
      summary.append(element("strong", "", `${phase(row)} · ${duration(row.end - row.start, true)}`),
        element("p", "field-help", when + clock.format(row.start) + " – " + clock.format(row.end)
          + (matches.length ? " · Calendar match" : "")));
      const more = element("a", "text-link", "Meetings");
      more.href = chrome.runtime.getURL("dashboard.html#meetings");
      more.target = "_blank";
      list.append(summary, button("I was on a call", () => editCall(choices, saved)), more);
      return;
    }
    dates.from.max = dates.to.max = localDay();
    dates.recentButton.hidden = !history;
    filter.matches.hidden = !calendar;
    if (!calendar) filter.only.checked = false;
    const items = filter.only.checked ? choices.filter(item => item.matches.length) : choices;
    page = Math.min(page, Math.max(0, Math.ceil(items.length / pageSize) - 1));
    const title = history ? `${dateLabel(history.from)} – ${dateLabel(history.to)}` : "Latest 20 from today and yesterday";
    const count = choices.filter(item => item.matches.length).length;
    list.replaceChildren(element("p", "field-help", title + (calendar ? ` · ${count} matching idle periods` : "")));
    if (!items.length) list.append(element("p", "empty", filter.only.checked
      ? "No meetings overlap these idle periods." : "No automatic idle periods to review. Try another date range."));
    for (const item of items.slice(page * pageSize, (page + 1) * pageSize)) {
      const { row, matches } = item;
      const line = element("div", "call-row");
      const details = element("div");
      details.append(element("strong", "", gapLabel(row)), element("p", "field-help", phase(row)));
      if (matches.length) {
        const more = matches.length > 1 ? ` (+${matches.length - 1} more)` : "";
        details.append(element("p", "call-meeting", `${matches[0].title} · ${duration(matches[0].end - matches[0].start, true)} overlap${more}`));
      }
      line.append(details, button(matches.length ? "Review match" : "I was on a call", () => editCall([item], saved),
        matches.length ? "primary" : "secondary"));
      list.append(line);
    }
    if (items.length > pageSize) {
      const nav = element("div", "pagination");
      const back = button("Previous", () => { page--; paint(); });
      const next = button("Next", () => { page++; paint(); });
      back.disabled = !page;
      next.disabled = (page + 1) * pageSize >= items.length;
      nav.append(back, element("span", "", `Page ${page + 1} of ${Math.ceil(items.length / pageSize)}`), next);
      list.append(nav);
    }
  }

  function setCalendar(value) {
    calendar = value;
    controls?.paint(calendar);
    paint();
  }
  chrome.storage.local.onChanged.addListener(changes => {
    if (storageKey in changes) setCalendar(changes[storageKey].newValue);
  });
  chrome.storage.local.get(storageKey).then(result => setCalendar(result[storageKey]))
    .catch(error => { feedback.textContent = error.message; });

  return data => {
    if (!data?.live?.recentBreaks) return;
    const fresh = data.live.recentBreaks;
    const next = JSON.stringify(fresh.map(row => [row.id, row.start, row.end, row.kind]));
    if (key === next) return;
    key = next;
    recent = fresh;
    if (!history) paint();
  };
}
