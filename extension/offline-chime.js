const chime = document.getElementById("offline-chime");

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.target !== "offline-chime") return false;
  const repeat = !message.once;
  if (!chime.paused && chime.loop === repeat) {
    respond({ ok: true });
    return false;
  }
  chime.loop = repeat;
  chime.currentTime = 0;
  chime.play().then(
    () => respond({ ok: true }),
    error => respond({ ok: false, error: error.message }),
  );
  return true;
});
