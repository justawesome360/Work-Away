import { byId, send } from "./view.js";

const labels = { ready: "Ready to focus", work: "Focus session", break: "Break",
  "break-ready": "Focus finished · take a break" };

function timeLeft(state) {
  const remaining = state.end ? state.end - Date.now() : state.remaining;
  const seconds = Number.isFinite(remaining) ? Math.max(0, Math.ceil(remaining / 1000))
    : (state.phase === "break-ready" ? state.rest : state.work) * 60;
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

export function bindFocusTimer(refresh) {
  const work = byId("focus-work");
  const rest = byId("focus-rest");
  const automatic = byId("focus-auto");
  const reminders = byId("focus-remind");
  const start = byId("focus-start");
  const pause = byId("focus-pause");
  const extend = byId("focus-extend");
  const stop = byId("focus-stop");
  const takeBreak = byId("focus-break");
  let state;
  let lastSettings;
  let busy = false;

  function paint() {
    if (!state) return;
    const paused = Number.isFinite(state.remaining);
    byId("focus-status").textContent = labels[state.phase] + (paused ? " paused" : "");
    byId("focus-clock").textContent = timeLeft(state);
    const active = Boolean(state.end) || paused;
    for (const input of [work, rest, automatic, reminders, start]) input.disabled = busy || active;
    start.hidden = active;
    pause.hidden = extend.hidden = !active;
    pause.textContent = paused ? "Resume timer" : "Pause timer";
    stop.hidden = state.phase === "ready";
    stop.disabled = takeBreak.disabled = pause.disabled = extend.disabled = busy;
    takeBreak.hidden = state.phase !== "break-ready";
  }

  function receive(focus) {
    if (!focus) return;
    state = focus;
    const key = JSON.stringify([focus.work, focus.rest, focus.automatic, focus.reminders]);
    if (key !== lastSettings) {
      work.value = focus.work;
      rest.value = focus.rest;
      automatic.checked = focus.automatic;
      reminders.checked = focus.reminders;
      lastSettings = key;
    }
    paint();
  }

  async function change(action) {
    if (busy) return;
    busy = true;
    const feedback = byId("focus-feedback");
    feedback.textContent = "";
    paint();
    try {
      if (action.reminders && !await chrome.permissions.request({ permissions: ["notifications"] })) {
        throw new Error("Allow notifications or turn off the reminder.");
      }
      const { focus } = await send("focus", { action });
      receive(focus);
      await refresh();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      busy = false;
      paint();
    }
  }

  byId("focus-form").addEventListener("submit", event => {
    event.preventDefault();
    change({ type: "start", work: work.valueAsNumber, rest: rest.valueAsNumber,
      automatic: automatic.checked, reminders: reminders.checked });
  });
  stop.addEventListener("click", () => change({ type: "stop" }));
  pause.addEventListener("click", () => change({ type: state.remaining ? "resume" : "pause", phase: state.phase }));
  extend.addEventListener("click", () => change({ type: "extend", phase: state.phase }));
  takeBreak.addEventListener("click", () => change({ type: "break" }));
  setInterval(paint, 1000);
  return receive;
}

export function paintPopupFocus(focus) {
  const clock = byId("popup-focus");
  if (!clock) return;
  clock.hidden = !focus || focus.phase === "ready";
  byId("popup-app-name").hidden = !clock.hidden;
  if (!clock.hidden) clock.textContent = focus.phase === "break-ready"
    ? "Focus finished · break ready" : `${labels[focus.phase]}${focus.remaining ? " paused" : ""} · ${timeLeft(focus)}`;
}
