import { localDay } from "./tracking.js";
import { byId, dateLabel, send, timeLabel } from "./view.js";

export function bindOfflineClock(refresh, openSettings) {
  const actionButton = byId("offline-clock-action");
  const launcher = byId("open-offline-clock");
  const launcherLabel = byId("overview-offline-clock-label");
  const statusDialog = byId("offline-clock-dialog");
  const closeStatus = byId("offline-clock-close");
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
    reminder.hidden = stay.hidden = !clock?.reminderAt || observedAt < clock.reminderAt;
    stay.disabled = cancel.disabled = submit.disabled = busy;
    if (launcher) {
      launcher.disabled = actionButton.disabled;
      launcherLabel.textContent = clockedIn
        ? `Offline clock · ${reminder.hidden ? "Clocked in" : "Alarm due"}`
        : "Offline clock";
      closeStatus.disabled = busy;
      if (!clockedIn && statusDialog.open) statusDialog.close();
    }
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
      receive(await send("offline-clock", { action }));
      if (action.type === "start") dialog.close();
      if (action.type === "stay" && statusDialog?.open) statusDialog.close();
      await refresh();
    } catch (failure) {
      const output = dialog.open ? formError : feedback;
      output.textContent = failure.message;
      output.hidden = false;
    } finally {
      busy = false;
      paint();
    }
  }

  function openClockIn() {
    form.reset();
    formError.hidden = true;
    dialog.showModal();
  }

  launcher?.addEventListener("click", () => {
    if (clock) statusDialog.showModal();
    else openClockIn();
  });
  closeStatus?.addEventListener("click", () => statusDialog.close());
  statusDialog?.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  actionButton.addEventListener("click", () => {
    if (clock) change({ type: "stop", id: clock.id });
    else openClockIn();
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
