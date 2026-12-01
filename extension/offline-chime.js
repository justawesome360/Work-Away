const chime = document.getElementById("offline-chime");

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.target !== "offline-chime") return false;
  if (!chime.paused) {
    respond({ ok: true });
    return false;
  }
  chime.currentTime = 0;
  chime.play().then(
    () => respond({ ok: true }),
    error => respond({ ok: false, error: error.message }),
  );
  return true;
});
