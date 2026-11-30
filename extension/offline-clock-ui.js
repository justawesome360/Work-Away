import { byId, duration, send } from "./view.js";

export function bindOfflineClock(refresh, openSettings) {
  const actionButton = byId("offline-clock-action");
  const title = byId("offline-clock-title");
  const elapsed = byId("offline-clock-elapsed");
  const reminder = byId("offline-clock-reminder");
  const stay = byId("offline-clock-stay");
  const dialog = byId("clock-in-dialog");
  const form = byId("clock-in-form");
  const cancel = byId("clock-in-cancel");
  const submit = byId("clock-in-save");
  const error = byId("offline-clock-error");
  const formError = byId("clock-in-error");
  let clock;
  let observedAt = -Infinity;
  let busy = false;

  function paint() {
    const now = Date.now();
    const running = Boolean(clock);
    actionButton.disabled = busy || observedAt === -Infinity;
    actionButton.textContent = running ? "Clock out" : "Clock in";
    title.hidden = elapsed.hidden = !running;
    if (running) {
      title.textContent = title.title = clock.label;
      elapsed.textContent = duration(Math.max(0, now - clock.start), true);
    }
    reminder.hidden = !clock?.reminderAt || now < clock.reminderAt;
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
    error.hidden = formError.hidden = true;
    paint();
    try {
      receive(await send("offline-clock", { action }));
      if (action.type === "start") dialog.close();
      await refresh();
    } catch (failure) {
      const output = dialog.open ? formError : error;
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
    change({ type: "start", title: byId("clock-in-title").value, description: byId("clock-in-description").value });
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
  setInterval(paint, 1000);
  return receive;
}
