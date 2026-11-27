import { summarize } from "./analytics.js";
import { loadAppearance } from "./appearance.js";
import { localDay, offsetDay } from "./tracking.js";
import { byId, duration, element, send, setTheme, siteMark } from "./view.js";
import { readPreferences } from "./preferences.js";

const toggle = byId("toggle");
const rangeButtons = document.querySelectorAll("[data-popup-range]");
let preferences = readPreferences();
let inFlight = false;
let refreshAgain = false;
let changing = false;
let period = "today";

function paint(data) {
  preferences = data.preferences;
  setTheme(preferences.theme);
  const { totals, sites } = summarize(data.sessions);
  byId("work-total").textContent = duration(totals.work, true);
  byId("pause-total").textContent = duration(totals.pause, true);
  byId("idle-total").textContent = duration(totals.idle, true);

  const labels = {
    tracking: `Tracking ${data.site}`,
    break: "Break in progress · awaiting your return",
    pause: "Short idle · break in progress",
    idle: "Not working / Idle",
    locked: "Device locked",
    unfocused: "Browser out of focus",
    manual: "Tracking paused",
    excluded: "This website is excluded",
    "browser-page": "Open a website to start tracking",
    private: "Private window",
  };
  const status = byId("status");
  status.textContent = labels[data.status];
  status.title = labels[data.status];
  byId("state-dot").dataset.status = data.status;
  const action = preferences.paused ? "Resume tracking" : "Pause tracking";
  toggle.querySelector(".icon").textContent = preferences.paused ? "play_arrow" : "pause";
  toggle.title = action;
  toggle.setAttribute("aria-label", action);
  toggle.disabled = changing;

  const rows = sites.slice(0, 4).map(({ site, elapsed }) => {
    const item = element("li");
    const details = element("div", "domain-details");
    const line = element("div", "domain-line");
    line.append(element("strong", "domain-name", site), element("span", "duration", duration(elapsed, true)));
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
    const data = requested === "week"
      ? await send("report", { from: offsetDay(today, -6), to: today })
      : await send("day", { day: today });
    if (!changing && requested === period) paint(data);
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

toggle.addEventListener("click", async () => {
  changing = true;
  toggle.disabled = true;
  try {
    await send("preferences", { patch: { paused: !preferences.paused } });
  } catch (error) {
    byId("status").textContent = error.message;
  } finally {
    changing = false;
    toggle.disabled = false;
  }
  await update();
});

async function openPage(page) {
  try {
    const url = new URL(chrome.runtime.getURL("dashboard.html"));
    if (period === "week" && page !== "settings") url.searchParams.set("range", period);
    url.hash = page;
    await chrome.tabs.create({ url: url.href });
    window.close();
  } catch {
    byId("status").textContent = "Couldn’t open the dashboard.";
  }
}

byId("open-dashboard").addEventListener("click", () => openPage("overview"));
byId("open-timeline").addEventListener("click", () => openPage("timeline"));
byId("settings-link").addEventListener("click", () => openPage("settings"));
for (const button of rangeButtons) {
  button.addEventListener("click", () => {
    if (period === button.dataset.popupRange) return;
    period = button.dataset.popupRange;
    for (const choice of rangeButtons) {
      choice.setAttribute("aria-pressed", String(choice === button));
    }
    for (const id of ["work-total", "pause-total", "idle-total"]) byId(id).textContent = "—";
    byId("sites").replaceChildren();
    byId("empty-sites").hidden = true;
    update();
  });
}

loadAppearance().catch(error => console.warn("Couldn’t load popup appearance", error));
update();
setInterval(update, 2000);
