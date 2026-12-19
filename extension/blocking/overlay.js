import { paintAppearance } from "../appearance.js";
import { findAppearancePreset } from "../appearance-presets.js";
import { watchAppearance } from "../appearance-runtime.js";
import { bundledThemeGroups, loadBundledAppearance } from "../bundled-themes.js";
import { byId, calendarTime, duration, send, setTheme } from "../view.js";
import { DEFAULT_MESSAGE } from "./rules.js";

const preview = new URLSearchParams(location.search).has("preview");
const themes = bundledThemeGroups.flatMap(group => group.themes);
let cover;
let appearance;
let loadedAppearance;
let painted;
let imageUrl;
let reading = false;
let themeRequest = 0;

function photoUrl(data) {
  const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: "image/webp" }));
}

async function renderTheme() {
  if (!cover?.options || !appearance) return;
  const request = ++themeRequest;
  const chosen = cover.options.syncAppearance ? "" : cover.options.preset;
  const [type, id] = chosen.split(":");
  let selected = appearance.active.appearance;
  if (type === "preset") selected = findAppearancePreset(appearance.library, id)?.appearance ?? {};
  else if (type === "theme") {
    const theme = themes.find(item => item.id === id);
    if (theme) {
      try {
        if (loadedAppearance?.id !== id) loadedAppearance = { id, value: await loadBundledAppearance(theme) };
        selected = loadedAppearance.value;
      } catch {
        selected = theme.appearance;
      }
    }
  } else if (!cover.options.syncAppearance) selected = appearance.library.presets[0]?.appearance ?? {};
  if (request === themeRequest && painted !== selected) {
    const settings = paintAppearance({ ...selected, popupSync: true });
    setTheme(settings.theme);
    painted = selected;
  }
}

function clock() {
  if (!cover?.until) return;
  const remaining = Math.max(0, cover.until - Date.now());
  byId("block-overlay-counter").textContent = remaining
    ? duration(Math.ceil(remaining / 1000) * 1000, true) : "Ending…";
}

function paint(data) {
  const change = cover?.key !== data.key || preview;
  cover = data;
  if (!data.until) return;
  byId("block-overlay-name").textContent = data.name + (data.others ? " + " + data.others + " more" : "");
  if (change) {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = data.photo ? photoUrl(data.photo.data) : undefined;
    const photo = byId("block-overlay-photo");
    photo.hidden = !imageUrl;
    if (imageUrl) photo.src = imageUrl;
    else photo.removeAttribute("src");
  }
  const message = byId("block-overlay-message");
  message.textContent = data.message || (imageUrl ? "" : DEFAULT_MESSAGE);
  message.hidden = !message.textContent;
  byId("block-overlay-label").textContent = preview ? "Preview · Available in" : "Until " + calendarTime(data.until);
  byId("block-overlay-open").hidden = preview;
  byId("block-overlay-dismiss-chime").hidden = preview || !data.chimeId;
  byId("block-overlay").hidden = false;
  clock();
  renderTheme();
  if (!preview) parent.postMessage("work-and-away-blocking-ready", "*");
}

async function refresh() {
  if (reading) return;
  reading = true;
  try {
    const data = await send("blocking-cover", { key: cover?.key });
    if (data.until) paint(data);
    else {
      cover = data;
      byId("block-overlay-counter").textContent = "Ending…";
      byId("block-overlay-open").disabled = true;
      byId("block-overlay-dismiss-chime").hidden = true;
    }
  } catch {
    // The parent verifies its own grant and removes the curtain if the worker
    // stops responding. Keep a visible message during a service-worker wake.
  } finally {
    reading = false;
  }
}

function showError(error) {
  const feedback = byId("block-overlay-error");
  feedback.textContent = error.message;
  feedback.hidden = false;
}

byId("block-overlay-open").addEventListener("click", async () => {
  try {
    await send("blocking-open");
  } catch (error) {
    showError(error);
  }
});

byId("block-overlay-dismiss-chime").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { chimeId } = await send("blocking-stop-chime", { id: cover?.chimeId });
    button.hidden = !chimeId;
  } catch (error) {
    showError(error);
  } finally {
    button.disabled = false;
  }
});

if (preview) {
  window.addEventListener("message", event => {
    if (event.source !== parent || event.origin !== location.origin || event.data?.type !== "blocking-preview") return;
    const { name, message, photo, options } = event.data;
    paint({ name, message, photo, options, until: Date.now() + 15 * 60_000 });
  });
} else {
  refresh();
  setInterval(refresh, 4000);
}
setInterval(clock, 1000);
watchAppearance(state => {
  appearance = state;
  renderTheme();
}, error => console.warn("Couldn’t load block appearance", error));
