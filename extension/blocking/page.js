// Runs only in the top frame of a matching, granted tab. The extension frame
// keeps photos and theme data separate from the site's JavaScript and CSS.
(() => {
  if (globalThis.workAndAwayBlockingPage) return;
  globalThis.workAndAwayBlockingPage = true;

  const overlayUrl = chrome.runtime.getURL("blocking/overlay.html");
  const overlayOrigin = overlayUrl.slice(0, overlayUrl.lastIndexOf("/blocking/"));
  let host, frame, fallback, dialog, observer, verifyTimer, dismissChime, chimeId;
  let until = 0;

  function clear() {
    clearTimeout(verifyTimer);
    observer?.disconnect();
    host?.remove();
    host = frame = fallback = dialog = observer = dismissChime = chimeId = null;
    until = 0;
  }

  async function verify() {
    try {
      const result = await chrome.runtime.sendMessage({ type: "blocking-cover" });
      if (result?.ok) show(result.until, result.chimeId);
      else clear();
    } catch {
      clear();
    }
  }

  function scheduleVerification() {
    clearTimeout(verifyTimer);
    // Release at the deadline even if Chrome delayed the worker's alarm.
    verifyTimer = setTimeout(verify, Math.min(15_000, Math.max(150, until - Date.now() + 100)));
  }

  function modal() {
    if (dialog.open) return;
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute("open", "");
    }
  }

  function show(deadline, activeChime) {
    if (!(deadline > Date.now())) return clear();
    until = deadline;
    chimeId = activeChime;
    if (host) {
      dismissChime.hidden = !chimeId;
      scheduleVerification();
      return;
    }

    host = document.createElement("div");
    for (const [key, value] of [["all", "initial"], ["position", "fixed"], ["display", "block"],
      ["inset", "0"], ["z-index", "2147483647"]]) host.style.setProperty(key, value, "important");
    const root = host.attachShadow({ mode: "closed" });
    dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", "Website blocked by Work & Away");
    Object.assign(dialog.style, { position: "fixed", inset: "0", width: "100%", height: "100%", maxWidth: "none",
      maxHeight: "none", padding: "0", margin: "0", border: "0", background: "#132044", overflow: "hidden" });
    dialog.addEventListener("cancel", event => event.preventDefault());
    frame = document.createElement("iframe");
    frame.title = "Work & Away website block";
    Object.assign(frame.style, { display: "block", position: "absolute", inset: "0", width: "100%", height: "100%", border: "0" });
    frame.src = overlayUrl;

    // Sites can refuse to frame extensions. Keep a usable local fallback
    // until the extension frame confirms it has rendered.
    fallback = document.createElement("div");
    Object.assign(fallback.style, { position: "absolute", inset: "0", background: "radial-gradient(at top, #334e87, #132044 72%)",
      display: "grid", placeContent: "center", gap: "14px", padding: "24px", textAlign: "center", color: "#fff",
      font: "16px/1.5 system-ui, sans-serif" });
    const title = document.createElement("strong");
    title.textContent = "Website blocked";
    title.style.fontSize = "30px";
    const detail = document.createElement("span");
    detail.textContent = "Work & Away is keeping this page paused.";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "Open Blocking";
    const buttonStyle = { padding: "9px 16px", borderRadius: "9px", border: "1px solid #aec6f8",
      color: "#132044", background: "#e3ecff", font: "inherit", cursor: "pointer", justifySelf: "center" };
    Object.assign(open.style, buttonStyle);
    open.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "blocking-open" }).catch(() => verify());
    });
    dismissChime = document.createElement("button");
    dismissChime.type = "button";
    dismissChime.textContent = "Dismiss chime";
    dismissChime.hidden = !chimeId;
    Object.assign(dismissChime.style, buttonStyle);
    dismissChime.addEventListener("click", async () => {
      await chrome.runtime.sendMessage({ type: "blocking-stop-chime", id: chimeId }).catch(() => {});
      await verify();
    });
    fallback.append(title, detail, open, dismissChime);
    dialog.append(frame, fallback);
    root.append(dialog);
    document.documentElement.append(host);
    modal();

    observer = new MutationObserver(() => {
      if (host && !host.isConnected) {
        document.documentElement.append(host);
        modal();
      }
    });
    observer.observe(document.documentElement, { childList: true });
    scheduleVerification();
  }

  window.addEventListener("message", event => {
    if (frame && event.origin === overlayOrigin && event.source === frame.contentWindow
        && event.data === "work-and-away-blocking-ready") fallback.style.display = "none";
  });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "blocking-curtain") return false;
    show(message.until, message.chimeId);
    respond({ ok: true });
    return false;
  });
})();
