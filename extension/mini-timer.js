import { duration, element, send } from "./view.js";

function paintTimer(host, floating) {
  const doc = host.document;
  const title = element("strong", "", "Work & Away");
  const clock = element("span", "wa-mini-time", "—");
  const detail = element("span", "wa-mini-info");
  const progress = element("progress");
  progress.hidden = true;
  progress.setAttribute("aria-label", "Daily goal");
  doc.body.className = "wa-mini";
  doc.body.append(title, clock, progress, detail);
  if (!floating) doc.body.append(element("small", "", "Standard window · Always on top unavailable"));
  let pending = false;
  async function refresh() {
    if (pending || doc.hidden) return;
    pending = true;
    try {
      const { live, preferences, observedAt, status, personal, offlineClock, breakStarted, focus } = await send("live");
      const target = preferences.dailyGoal * 60_000;
      progress.hidden = !target;
      if (target) {
        progress.max = target;
        progress.value = Math.min(target, live.today);
      }
      const today = duration(live.today, true);
      title.textContent = "Today · " + (preferences.goalShortIdle ? "Active + short idle" : "Active work");
      clock.textContent = today;
      detail.textContent = personal ? "Personal time" : status === "tracking" ? "Tracking" : status === "manual" ? "Tracking paused"
        : status === "scheduled" ? "Outside tracking hours" : "Waiting for activity";
      if (target) detail.textContent += live.today >= target ? " · Goal reached" : " · " + duration(target - live.today) + " left";
      if (offlineClock || (status === "break" && Number.isFinite(breakStarted))) {
        title.textContent = offlineClock ? "Offline clock" : "Break in progress";
        clock.textContent = duration(Math.max(0, observedAt - (offlineClock?.start ?? breakStarted)), true);
        detail.textContent = today + " recorded today";
      } else if (focus?.end > observedAt || focus?.remaining) {
        title.textContent = (focus.phase === "break" ? "Focus break" : "Focus session") + (focus.remaining ? " · Paused" : "");
        clock.textContent = duration(focus.remaining || focus.end - observedAt, true);
        detail.textContent = today + " recorded today";
      }
    } catch {
      title.textContent = "Timer unavailable";
      clock.textContent = "—";
      progress.hidden = true;
      detail.textContent = "Reconnecting…";
    } finally {
      pending = false;
    }
  }

  const interval = host.setInterval(refresh, 1000);
  host.addEventListener("pagehide", () => host.clearInterval(interval), { once: true });
  doc.addEventListener("visibilitychange", refresh);
  refresh();
}

export async function openMiniTimer() {
  const pip = window.documentPictureInPicture;
  if (pip?.window) return pip.window.focus();
  if (pip) {
    let host;
    try {
      host = await pip.requestWindow({ width: 330, height: 172 });
      host.document.title = "Work & Away · Mini timer";
      const style = host.document.createElement("link");
      style.rel = "stylesheet";
      style.href = chrome.runtime.getURL("widgets.css");
      host.document.head.append(style);
      paintTimer(host, true);
      return;
    } catch {
      // Some Chromium variants expose the API but disallow extension origins.
      host?.close();
    }
  }
  const popup = window.open("mini-timer.html", "work-away-mini-timer", "popup,width=350,height=208");
  if (!popup) throw new Error("Allow popup windows to open the mini timer in this browser.");
  popup.focus();
}

if (document.body.classList.contains("wa-mini")) paintTimer(window, false);
