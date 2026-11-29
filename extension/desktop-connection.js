import { shortText } from "./organize.js";

const host = "com.workandaway.desktop";
const browsers = /(?:vivaldi|chrome|chromium|firefox|librewolf|waterfox|brave|opera|microsoft-edge|qutebrowser|zen-browser)/i;
let port;
let lastAttempt = 0;
let lastSample = 0;
let app = "";
let detail = "Waiting for the companion.";

export function desktopState() {
  return {
    connected: Boolean(port && Date.now() - lastSample < 12_000),
    app: Date.now() - lastSample < 12_000 ? app : "",
    detail,
  };
}

export async function updateDesktop(enabled, onChange) {
  if (!enabled) {
    const current = port;
    port = undefined;
    current?.disconnect();
    app = "";
    lastSample = lastAttempt = 0;
    return;
  }
  if (port && Date.now() - (lastSample || lastAttempt) >= 15_000) {
    const stale = port;
    port = undefined;
    lastSample = 0;
    app = "";
    stale.disconnect();
    onChange();
  }
  if (port || Date.now() - lastAttempt < 15_000) return;
  lastAttempt = Date.now();
  if (!await chrome.permissions.contains({ permissions: ["nativeMessaging"] })) {
    detail = "Allow the desktop companion in Settings.";
    return;
  }
  try {
    const connection = chrome.runtime.connectNative(host);
    port = connection;
    connection.onMessage.addListener(message => {
      if (port !== connection) return;
      if (typeof message?.app !== "string") {
        detail = shortText(message?.error, 250) || "The companion returned an invalid response.";
        return;
      }
      const next = browsers.test(message.app) ? "" : shortText(message.app, 120);
      const changed = next !== app || !lastSample;
      lastSample = Date.now();
      app = next;
      detail = next ? `Active application: ${next}` : "Connected. No desktop application in focus.";
      if (changed) onChange();
    });
    connection.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      if (port !== connection) return;
      port = undefined;
      lastSample = 0;
      app = "";
      detail = detail === "Connecting to the desktop companion…"
        ? error?.message || "The desktop companion disconnected." : detail;
      onChange();
    });
    detail = "Connecting to the desktop companion…";
  } catch (error) {
    detail = error.message;
  }
}
