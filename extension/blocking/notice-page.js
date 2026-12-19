// The page receives timing data for its own granted tab. The extension frame
// applies appearance settings without sharing them with the website.
(() => {
  if (globalThis.workAndAwayNoticePage) return;
  globalThis.workAndAwayNoticePage = true;

  const frameUrl = chrome.runtime.getURL("blocking/notice.html");
  const origin = frameUrl.slice(0, frameUrl.lastIndexOf("/blocking/"));
  let displayed, host, frame, pane, fallback, counter;
  let checkTimer, autoTimer, clockTimer, fading;

  function close() {
    clearTimeout(autoTimer);
    clearInterval(clockTimer);
    host?.remove();
    host = frame = pane = fallback = counter = displayed = null;
    fading = false;
  }

  async function ask(type = "blocking-advance", key) {
    try {
      const result = await chrome.runtime.sendMessage({ type, key });
      if (result?.ok) paint(result.plan);
      else paint(null);
    } catch {
      paint(null);
    }
  }

  function fadeAway(done) {
    if (fading) return;
    fading = true;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    for (const surface of [host, pane]) {
      surface.style.setProperty("transition", "opacity 160ms ease-out", "important");
      surface.style.setProperty("opacity", "0", "important");
    }
    clearTimeout(autoTimer);
    autoTimer = setTimeout(done, 160);
  }

  function dismiss(automatic = false) {
    if (!displayed || fading) return;
    const { key } = displayed;
    if (!automatic) return ask("blocking-dismiss-notice", key);
    fadeAway(() => {
      close();
      ask("blocking-dismiss-notice", key);
    });
  }

  function count() {
    const seconds = Math.max(0, Math.ceil((displayed.deadline - Date.now()) / 1000));
    counter.textContent = seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + seconds % 60 + "s";
  }

  function build(notice) {
    const modal = notice.presentation === "modal";
    const ended = notice.kind === "chime";
    const width = "min(355px, calc(100vw - 28px))";
    displayed = notice;
    host = document.createElement("div");
    const style = { all: "initial", position: "fixed", display: "block", width, height: "180px", "z-index": "2147483646" };
    if (modal) Object.assign(style, { inset: "0", width: "100%", height: "100%", background: "#0b172999" });
    else {
      const [vertical, horizontal] = notice.corner.split("-");
      style[vertical] = style[horizontal] = "14px";
    }
    for (const [name, value] of Object.entries(style)) host.style.setProperty(name, value, "important");
    const shadow = host.attachShadow({ mode: "closed" });
    pane = document.createElement(modal ? "dialog" : "div");
    pane.setAttribute("aria-label", ended ? "Block ended" : "Upcoming website block");
    Object.assign(pane.style, { border: "0", padding: "0", overflow: "hidden", borderRadius: "14px",
      width: modal ? width : "100%", height: "180px", maxHeight: "calc(100vh - 28px)",
      position: modal ? "fixed" : "relative", margin: modal ? "auto" : "0", inset: modal ? "0" : "auto",
      boxShadow: "0 10px 34px #0b172953", background: "#f0f6ff" });
    if (modal) pane.addEventListener("cancel", event => {
      event.preventDefault();
      dismiss();
    });

    fallback = document.createElement("div");
    Object.assign(fallback.style, { font: "15px/1.4 system-ui, sans-serif", boxSizing: "border-box", color: "#132649",
      display: "grid", gap: "6px", alignContent: "start", padding: "13px 15px", overflow: "auto", height: "100%" });
    fallback.setAttribute("role", "status");
    const heading = document.createElement("strong");
    heading.textContent = ended ? "Block ended" : notice.warning ? "Website block approaching" : "Block countdown";
    const name = document.createElement("span");
    name.textContent = notice.name;
    name.style.overflowWrap = "anywhere";
    const text = document.createElement("span");
    text.textContent = ended ? "This page is available again." : notice.kind === "launches"
      ? "The next launch will start this block." : "Save your work before this site is blocked.";
    text.hidden = !ended && !notice.warning;
    counter = document.createElement("strong");
    counter.hidden = !notice.countdown;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "OK";
    Object.assign(button.style, { justifySelf: "end", font: "inherit", border: "1px solid #8fa9cb",
      borderRadius: "7px", cursor: "pointer", padding: "3px 12px", color: "#132649", background: "#d8e8fd" });
    button.addEventListener("click", () => dismiss());
    fallback.append(heading, name, text, counter, button);
    if (notice.countdown) {
      count();
      clockTimer = setInterval(count, 500);
    }
    frame = document.createElement("iframe");
    frame.title = ended ? "Work & Away block-end notice" : "Work & Away advance notice";
    Object.assign(frame.style, { position: "absolute", inset: "0", width: "100%", height: "100%", border: "0", visibility: "hidden" });
    frame.src = frameUrl;
    pane.append(fallback, frame);
    shadow.append(pane);
    document.documentElement.append(host);
    if (modal) {
      try { pane.showModal(); }
      catch { pane.setAttribute("open", ""); }
    }
    if (notice.dismissal === "automatic") {
      const delay = ended ? Math.max(0, notice.dismissAt - Date.now()) : notice.dismissSeconds * 1000;
      autoTimer = setTimeout(() => dismiss(true), delay);
    }
  }

  function paint(plan) {
    clearTimeout(checkTimer);
    const notice = plan?.notice;
    if (!notice) {
      if (displayed?.dismissAt && displayed.dismissAt <= Date.now()) fadeAway(close);
      else close();
    } else if (JSON.stringify(notice) !== JSON.stringify(displayed)) {
      close();
      build(notice);
    }
    if (plan?.nextAt) checkTimer = setTimeout(() => ask(), Math.max(50, plan.nextAt - Date.now() + 20));
  }

  window.addEventListener("message", event => {
    if (!frame || event.origin !== origin || event.source !== frame.contentWindow || event.data?.key !== displayed.key) return;
    if (event.data.type === "work-and-away-notice-ready") {
      const height = Math.max(112, Math.min(290, Number(event.data.height) || 180));
      pane.style.height = height + "px";
      if (displayed.presentation === "corner") host.style.setProperty("height", height + "px", "important");
      fallback.style.display = "none";
      frame.style.visibility = "visible";
    }
    if (event.data.type === "work-and-away-notice-dismiss") dismiss();
  });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.type !== "blocking-advance-page") return false;
    paint(message.plan);
    respond({ ok: true });
    return false;
  });
})();
