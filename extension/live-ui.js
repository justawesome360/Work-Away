import { byId, element } from "./view.js";
import { pauseUntil } from "./tracking-alerts.js";

export function bindPause(toggle, preferences, change) {
  const dialog = element("dialog", "pause-dialog");
  dialog.setAttribute("aria-labelledby", "pause-heading");
  const title = element("h2", "", "Pause tracking");
  title.id = "pause-heading";
  dialog.append(title, element("p", "field-help", "Your usual tracking hours apply when you resume."));
  const choices = element("div", "pause-choices");
  for (const [value, label] of [["15", "15 minutes"], ["60", "1 hour"],
    ["tomorrow", "Until tomorrow"], ["manual", "Until I resume"]]) {
    const option = element("button", "button secondary", label);
    option.type = "button";
    option.addEventListener("click", () => {
      dialog.close();
      change({ paused: true, pausedUntil: pauseUntil(value, Date.now()) });
    });
    choices.append(option);
  }
  const cancel = element("button", "button subtle", "Cancel");
  cancel.type = "button";
  cancel.addEventListener("click", () => dialog.close());
  dialog.append(choices, cancel);
  document.body.append(dialog);
  toggle.addEventListener("click", () => {
    if (preferences().paused) change({ paused: false });
    else dialog.showModal();
  });
}

export function renderLiveSummary(live, visible = true) {
  const summary = byId("live-summary");
  summary.hidden = !visible || !(live?.earnings || live?.forecast);
  if (summary.hidden) return;
  const amount = byId("live-earnings");
  amount.hidden = !live.earnings;
  amount.textContent = live.earnings ? "Estimated today · " + live.earnings : "";
  const forecast = byId("live-forecast");
  forecast.hidden = !live.forecast;
  forecast.textContent = live.forecast ? "Weekly goal · " + live.forecast : "";
}
