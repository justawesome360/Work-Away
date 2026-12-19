import { CHIME_INTERVAL } from "./blocking/alert-options.js";
import { playChimeSound } from "./blocking/chime-sounds.js";

const chime = document.getElementById("offline-chime");
let blocking;

function stopBlocking() {
  clearTimeout(blocking?.timer);
  blocking?.stop?.();
  blocking = undefined;
}

async function playBlocking(instance) {
  if (blocking !== instance) return;
  const { until, sound, volume, started } = instance.job;
  const at = Date.now();
  if (until && until <= at) return stopBlocking();
  const slot = Math.floor((at - started) / CHIME_INTERVAL);
  if (instance.slot !== slot) {
    instance.slot = slot;
    instance.stop = await playChimeSound(sound, volume);
    if (blocking !== instance) {
      instance.stop();
      return;
    }
  }
  const next = started + (slot + 1) * CHIME_INTERVAL;
  instance.timer = setTimeout(() => {
    playBlocking(instance).catch(error => {
      if (blocking === instance) stopBlocking();
      console.warn("Couldn’t repeat the blocker chime", error);
    });
  }, Math.max(0, Math.min(until || Infinity, next) - Date.now()));
}

async function syncBlocking(job) {
  if (job?.id === blocking?.job.id) return;
  stopBlocking();
  if (!job) return;
  const instance = blocking = { job };
  try {
    await playBlocking(instance);
  } catch (error) {
    if (blocking === instance) stopBlocking();
    throw error;
  }
}

async function syncOffline(mode) {
  if (mode === "stop") {
    if (chime.loop) chime.pause();
    return;
  }
  const repeat = mode === "repeat";
  if (!chime.paused && chime.loop === repeat) return;
  chime.loop = repeat;
  chime.currentTime = 0;
  await chime.play();
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.target !== "offline-chime") return false;
  const operation = message.kind === "blocker-chime" ? syncBlocking(message.job) : syncOffline(message.mode);
  operation.then(
    () => respond({ ok: true }),
    error => respond({ ok: false, error: error.message }),
  );
  return true;
});
