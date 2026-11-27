import { summarize } from "./analytics.js";
import { localDay } from "./tracking.js";
import { byId, duration, element, send, setTheme, siteMark } from "./view.js";
import { readPreferences } from "./preferences.js";

const toggle = byId("toggle");
let preferences = readPreferences();
let inFlight = false;
let changing = false;

function paint(data) {
  preferences = data.preferences;
  setTheme(preferences.theme);
  const { totals, sites } = summarize(data.sessions);
  byId("work-total").textContent = duration(totals.work, true);
  byId("pause-total").textContent = duration(totals.pause, true);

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

  const rows = sites.slice(0, 3).map(({ site, elapsed }) => {
    const item = element("li");
    item.append(siteMark(site), element("strong", "domain-name", site), element("span", "duration", duration(elapsed, true)));
    return item;
  });
  byId("sites").replaceChildren(...rows);
  byId("empty-sites").hidden = rows.length > 0;
}

async function update() {
  if (inFlight || changing) return;
  inFlight = true;
  try {
    const data = await send("day", { day: localDay() });
    if (!changing) paint(data);
  } catch (error) {
    byId("status").textContent = error.message;
  } finally {
    inFlight = false;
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
    await chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") + "#" + page });
    window.close();
  } catch {
    byId("status").textContent = "Couldn’t open the dashboard.";
  }
}

byId("open-dashboard").addEventListener("click", () => openPage("overview"));
byId("settings-link").addEventListener("click", () => openPage("settings"));
update();
setInterval(update, 2000);
