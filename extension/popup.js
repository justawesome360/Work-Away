import { paintPopupFocus } from "./focus-ui.js";
import { renderPopupGoal } from "./goal-view.js";
import { bindOfflineClock } from "./offline-clock-ui.js";
import { summarize } from "./analytics.js";
import { paintAppearance } from "./appearance.js";
import { watchAppearance } from "./appearance-runtime.js";
import { activeLayout } from "./layout-presets.js";
import { paintLayout, watchLayouts } from "./layout-runtime.js";
import { localDay, offsetDay } from "./tracking.js";
import { backupIsDue, byId, duration, element, overrideAction, send, setTheme, siteMark, timerStatus } from "./view.js";
import { readPreferences } from "./preferences.js";
import { bindPause, renderLiveSummary } from "./live-ui.js";
import { bindCalls } from "./calls.js";
import { bindPlacedWidgets } from "./widget-tiles.js";

const toggle = byId("toggle");
const override = byId("schedule-override");
const rangeButtons = document.querySelectorAll("[data-popup-range]");
let preferences = readPreferences();
let inFlight = false;
let refreshAgain = false;
let changing = false;
let period = "today";
let observedAt;
const renderOfflineClock = bindOfflineClock(update, () => openPage("offline-clock-settings"));
const renderCalls = bindCalls({ root: byId("calls-root"), reload: update, compact: true });
const popupPanels = byId("popup-panels");
const renderWidgets = bindPlacedWidgets(popupPanels, "popup");

function setWidgetMotion(settings) {
  popupPanels.classList.toggle("wa-still", settings?.motion === false);
}

chrome.storage.local.get("widgetBoard").then(result => setWidgetMotion(result.widgetBoard))
  .catch(error => console.warn("Couldn’t load motion settings", error));
chrome.storage.local.onChanged.addListener(({ widgetBoard }) => {
  if (widgetBoard) setWidgetMotion(widgetBoard.newValue);
});

function paintBlocking({ countdown, chime } = {}) {
  byId("popup-block-chime").hidden = !chime;
  byId("popup-block-ended-name").textContent = chime?.name ?? "";
  byId("popup-block-countdown").hidden = !countdown;
  if (!countdown) return;
  const remaining = duration(Math.ceil(countdown.remaining / 1000) * 1000, true);
  const name = byId("popup-block-name");
  name.textContent = name.title = countdown.name;
  let label = remaining + " of browsing before block";
  if (countdown.kind === "schedule") label = "Scheduled block in " + remaining;
  else if (countdown.running) label = "Blocks in " + remaining;
  byId("popup-block-time").textContent = label;
}

function paint(data) {
  paintPopupFocus(data.focus);
  renderPopupGoal(data, period === "today");
  renderLiveSummary(data.live);
  renderCalls(data);
  renderOfflineClock(data);
  renderWidgets(data);
  preferences = readPreferences(data.preferences);
  observedAt = data.observedAt ?? Date.now();
  const { totals, sites } = summarize(data.sessions);
  byId("work-total").textContent = duration(totals.work, true);
  byId("pause-total").textContent = duration(totals.pause, true);
  byId("idle-total").textContent = duration(totals.idle, true);
  byId("combined-summary").hidden = !preferences.combinedTotal;
  byId("combined-total").textContent = duration(totals.work + totals.pause, true);
  byId("backup-due").hidden = !backupIsDue(data);

  const { label, detail } = timerStatus(data);
  const status = byId("status");
  status.textContent = label;
  status.title = label;
  byId("status-detail").textContent = detail;
  byId("status-detail").hidden = !detail;
  byId("state-dot").dataset.status = data.status;
  const overrideLabel = overrideAction(data);
  override.textContent = overrideLabel;
  override.hidden = !overrideLabel;
  const action = preferences.paused ? "Resume tracking" : "Pause tracking";
  toggle.querySelector(".icon").textContent = preferences.paused ? "play_arrow" : "pause";
  toggle.title = action;
  toggle.setAttribute("aria-label", action);
  toggle.disabled = changing;

  const rows = sites.slice(0, 4).map(({ site, elapsed }) => {
    const item = element("li");
    const details = element("div", "domain-details");
    const line = element("div", "domain-line");
    const name = element("strong", "domain-name", site);
    name.title = site;
    line.append(name, element("span", "duration", duration(elapsed, true)));
    const meter = element("progress");
    meter.max = totals.work;
    meter.value = elapsed;
    meter.setAttribute("aria-label", `Share of active work for ${site}`);
    details.append(line, meter);
    item.append(siteMark(site), details);
    return item;
  });
  byId("sites").replaceChildren(...rows);
  byId("empty-sites").hidden = rows.length > 0;
}

async function update() {
  if (changing) return;
  if (inFlight) {
    refreshAgain = true;
    return;
  }
  inFlight = true;
  const requested = period;
  const today = localDay();
  try {
    const [data, blocking] = await Promise.all([
      requested === "week" ? send("report", { from: offsetDay(today, -6), to: today, live: true }) : send("day", { day: today }),
      send("blocking-popup").catch(() => null),
    ]);
    if (!changing && requested === period) {
      paint(data);
      paintBlocking(blocking ?? undefined);
    }
  } catch (error) {
    byId("status").textContent = error.message;
  } finally {
    inFlight = false;
    if (refreshAgain) {
      refreshAgain = false;
      update();
    }
  }
}

async function changeTracking(patch) {
  changing = true;
  toggle.disabled = override.disabled = true;
  try {
    await send("preferences", { patch });
  } catch (error) {
    byId("status").textContent = error.message;
  } finally {
    changing = false;
    toggle.disabled = override.disabled = false;
  }
  await update();
}

bindPause(toggle, () => preferences, changeTracking);
byId("live-earnings").addEventListener("click", () => openPage("pay"));
override.addEventListener("click", () => changeTracking({ override: preferences.overrideUntil <= observedAt }));

async function openPage(page) {
  try {
    const url = new URL(chrome.runtime.getURL("dashboard.html"));
    if (period === "week" && (page === "overview" || page === "timeline")) url.searchParams.set("range", period);
    url.hash = page;
    await chrome.tabs.create({ url: url.href });
    window.close();
  } catch {
    byId("status").textContent = "Couldn’t open the dashboard.";
  }
}

byId("open-dashboard").addEventListener("click", () => openPage("overview"));
byId("open-blocking").addEventListener("click", () => openPage("blocking"));
byId("popup-block-manage").addEventListener("click", () => openPage("blocking"));
byId("popup-block-chime-dismiss").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await send("blocking-stop-chime");
    await update();
  } catch (error) {
    byId("status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
byId("open-widgets").addEventListener("click", () => openPage("widgets"));
byId("open-timeline").addEventListener("click", () => openPage("timeline"));
byId("settings-link").addEventListener("click", () => openPage("popup-settings"));
byId("open-backup").addEventListener("click", () => openPage("history-settings"));
for (const button of rangeButtons) {
  button.addEventListener("click", () => {
    if (period === button.dataset.popupRange) return;
    period = button.dataset.popupRange;
    for (const choice of rangeButtons) {
      choice.setAttribute("aria-pressed", String(choice === button));
    }
    for (const id of ["work-total", "pause-total", "idle-total", "combined-total"]) byId(id).textContent = "—";
    byId("sites").replaceChildren();
    byId("empty-sites").hidden = true;
    update();
  });
}

watchAppearance(({ active }) => setTheme(paintAppearance(active.appearance).theme),
  error => console.warn("Couldn’t load popup appearance", error));
watchLayouts(library => paintLayout(activeLayout(library).layout),
  error => console.warn("Couldn’t load popup layout", error));
update();
setInterval(update, 2000);
