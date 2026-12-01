import { localDay } from "./tracking.js";
import { byId, dateLabel, send, timeLabel } from "./view.js";

export function bindOfflineClock(refresh, openSettings) {
  const actionButton = byId("offline-clock-action");
  const title = byId("offline-clock-title");
  const start = byId("offline-clock-start");
  const reminder = byId("offline-clock-reminder");
  const stay = byId("offline-clock-stay");
  const dialog = byId("clock-in-dialog");
  const form = byId("clock-in-form");
  const minutes = byId("clock-in-reminder");
  const cancel = byId("clock-in-cancel");
  const submit = byId("clock-in-save");
  const feedback = byId("offline-clock-feedback");
  const formError = byId("clock-in-error");
  let clock;
  let observedAt = -Infinity;
  let busy = false;

  function paint() {
    const clockedIn = Boolean(clock);
    actionButton.disabled = busy || observedAt === -Infinity;
    actionButton.textContent = clockedIn ? "Clock out" : "Clock in";
    title.hidden = start.hidden = !clockedIn;
    if (clockedIn) {
      title.textContent = title.title = clock.label;
      const day = localDay(clock.start);
      const dayPrefix = day === localDay(observedAt) ? "" : " on " + dateLabel(day);
      start.dateTime = new Date(clock.start).toISOString();
      start.textContent = `Clocked in${dayPrefix} at ${timeLabel(clock.start)}`;
    }
    reminder.hidden = !clock?.reminderAt || observedAt < clock.reminderAt;
    stay.disabled = cancel.disabled = submit.disabled = busy;
  }

  function receive(data) {
    const at = data.observedAt ?? Date.now();
    if (at < observedAt) return;
    observedAt = at;
    clock = data.offlineClock;
    paint();
  }

  async function change(action) {
    if (busy) return;
    busy = true;
    feedback.hidden = formError.hidden = true;
    paint();
    try {
      const response = send("offline-clock", { action });
      const permission = action.type === "start" && action.reminderMinutes > 0
        ? chrome.permissions.request({ permissions: ["notifications"] }).catch(() => false) : null;
      receive(await response);
      if (action.type === "start") dialog.close();
      await refresh();
      if (permission && !await permission) {
        feedback.textContent = "Your reminder will appear in Work & Away.";
        feedback.hidden = false;
      }
    } catch (failure) {
      const output = dialog.open ? formError : feedback;
      output.textContent = failure.message;
      output.hidden = false;
    } finally {
      busy = false;
      paint();
    }
  }

  actionButton.addEventListener("click", () => {
    if (clock) return change({ type: "stop", id: clock.id });
    form.reset();
    formError.hidden = true;
    dialog.showModal();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    change({
      type: "start", title: byId("clock-in-title").value, description: byId("clock-in-description").value,
      reminderMinutes: minutes.value === "" ? 0 : minutes.valueAsNumber,
    });
  });
  stay.addEventListener("click", () => {
    if (clock) change({ type: "stay", id: clock.id, reminderAt: clock.reminderAt });
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  byId("offline-clock-settings-link").addEventListener("click", event => {
    if (busy || openSettings) event.preventDefault();
    if (busy) return;
    dialog.close();
    openSettings?.();
  });
  return receive;
}
