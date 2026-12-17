const page = "offline-chime.html";
let pending = Promise.resolve();

export function sendChime(command, audible) {
  const job = pending.then(async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [chrome.runtime.getURL(page)],
    });
    if (!contexts.length) {
      if (!audible) return;
      await chrome.offscreen.createDocument({
        url: page, reasons: ["AUDIO_PLAYBACK"],
        justification: "Play reminders and blocker completion chimes while the popup is closed.",
      });
    }
    const reply = await chrome.runtime.sendMessage({ target: "offline-chime", ...command });
    if (!reply?.ok) throw new Error(reply?.error || "Couldn’t update the chime.");
  });
  pending = job.catch(() => {});
  return job;
}
