import { localDay } from "./tracking.js";
import { byId, download, duration, element, rangeLabel, send } from "./view.js";

const modeNames = { titles: "Hide tab titles", domain: "Website only", category: "Category only", skip: "Skip tracking" };
const actionNames = { reduce: "Reduce history detail", combine: "Combine history", idle: "Replace history with idle time", delete: "Delete history" };

function bindPrivacyReview() {
  const dialog = byId("privacy-review-dialog");
  const close = byId("privacy-review-close");
  const backup = byId("privacy-download-backup");
  const codeForm = byId("privacy-code-form");
  const codeInput = byId("privacy-code");
  const action = byId("privacy-review-action");
  const confirm = byId("privacy-review-confirm");
  const hint = byId("privacy-hold-instruction");
  const progress = byId("privacy-hold-progress");
  const feedback = byId("privacy-review-feedback");
  let active;
  let press;
  let busy = false;

  function status(message, error = false) {
    feedback.textContent = message;
    feedback.classList.toggle("is-error", error);
  }

  function showAction() {
    codeForm.hidden = true;
    action.hidden = false;
    const { step, holds, seconds } = active;
    const timed = step < holds;
    progress.hidden = !timed;
    progress.max = seconds;
    progress.value = 0;
    const last = step + 1 === holds;
    hint.textContent = timed
      ? (last ? "Confirm that you want to permanently apply these changes." : "Confirm that you have backed up anything you need.")
      : "";
    confirm.textContent = timed ? `Hold for ${seconds}s · ${step + 1} of ${holds}` : active.label;
    confirm.focus();
  }

  async function run(operation) {
    if (!active || busy) return;
    busy = close.disabled = confirm.disabled = true;
    codeForm.inert = true;
    status("");
    try {
      await operation();
    } catch (error) {
      status(error.message, true);
    } finally {
      busy = close.disabled = confirm.disabled = false;
      codeForm.inert = false;
      if (dialog.open && !action.hidden && document.activeElement === document.body) confirm.focus();
    }
  }

  function respond(action, more = {}) {
    return send("privacy-confirm", { id: active.id, action, ...more });
  }

  async function apply() {
    const result = await active.apply(active.id);
    active.resolve(result);
    dialog.close();
  }

  function stopHold() {
    if (!press) return;
    const { timer, id, step } = press;
    press = null;
    clearInterval(timer);
    progress.value = 0;
    send("privacy-confirm", { id, action: "cancel", step }).catch(() => {});
  }

  function startHold() {
    if (!active || action.hidden || busy || press || active.step >= active.holds) return;
    const attempt = press = { id: active.id, step: active.step };
    respond("start", { step: attempt.step }).then(() => {
      if (press !== attempt) return;
      const from = performance.now();
      attempt.timer = setInterval(() => {
        const seconds = (performance.now() - from) / 1000;
        progress.value = seconds;
        if (seconds < active.seconds) return;
        clearInterval(attempt.timer);
        press = null;
        run(async () => {
          const result = await respond("finish", { step: attempt.step });
          active.step = result.step;
          if (result.ready) await apply();
          else showAction();
        });
      }, 40);
    }).catch(error => {
      if (press !== attempt) return;
      press = null;
      status(error.message, true);
    });
  }

  codeForm.addEventListener("submit", event => {
    event.preventDefault();
    run(async () => {
      await respond("code", { code: codeInput.value });
      showAction();
    });
  });
  confirm.addEventListener("click", () => {
    if (active && active.holds === 0) run(apply);
  });
  confirm.addEventListener("pointerdown", event => {
    if (event.button === 0) startHold();
  });
  for (const name of ["pointerup", "pointerleave", "pointercancel", "blur"]) {
    confirm.addEventListener(name, stopHold);
  }
  confirm.addEventListener("keydown", event => {
    if (!active?.holds || ![" ", "Enter"].includes(event.key)) return;
    event.preventDefault();
    if (!event.repeat) startHold();
  });
  confirm.addEventListener("keyup", stopHold);
  window.addEventListener("blur", stopHold);
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    stopHold();
    active?.resolve(null);
    active = null;
  });
  backup.addEventListener("click", async () => {
    backup.disabled = true;
    try {
      const { backup: file } = await send("backup");
      download(JSON.stringify(file, null, 2), `work-and-away-history-${localDay()}.json`, "application/json");
      status("History backup download started.");
    } catch (error) {
      status(error.message, true);
    } finally {
      backup.disabled = false;
    }
  });

  return (challenge, { title, summary, cleanup = false, label, apply }) => new Promise(resolve => {
    if (dialog.open) return resolve(null);
    active = { ...challenge, step: 0, label, apply, resolve };
    byId("privacy-review-heading").textContent = title;
    byId("privacy-review-summary").textContent = summary;
    byId("privacy-backup-warning").hidden = !cleanup;
    byId("privacy-code-display").textContent = challenge.code;
    codeInput.value = "";
    codeForm.hidden = !challenge.code;
    action.hidden = true;
    status("");
    dialog.showModal();
    if (challenge.code) codeInput.focus();
    else showAction();
  });
}

export function bindPrivacy({ applyPreferences, reload, settingsSave, onCleanup }) {
  const showReview = bindPrivacyReview();
  const history = byId("privacy-history-form");
  const site = byId("privacy-site");
  const mode = byId("privacy-mode");
  const siteCategory = byId("privacy-site-category");
  const cancelSite = byId("privacy-site-cancel");
  const ruleList = byId("privacy-site-rules");
  const siteForm = byId("site-privacy-form");
  const loggingForm = byId("default-logging-form");
  const loggingFields = [...loggingForm.querySelectorAll("[data-logging-field]")];
  const titles = byId("show-tab-titles");
  const confirmationForm = byId("privacy-confirmation-form");
  const feedback = byId("privacy-history-feedback");
  const loggingSave = settingsSave.track(loggingForm, byId("default-logging-feedback"));
  const ruleSave = settingsSave.track(siteForm, byId("privacy-site-feedback"));
  const configSave = settingsSave.track(confirmationForm, byId("privacy-settings-feedback"));
  let selection;
  let preferences;
  let loggingKey;
  let rulesKey;
  let configKey;
  let reviewing = false;

  function say(id, message, error = false) {
    const node = byId(id);
    node.textContent = message;
    node.classList.toggle("is-error", error);
  }

  loggingSave.onSubmit(() => applyPreferences({
    showTabTitles: titles.checked,
    websiteLogging: Object.fromEntries(loggingFields.map(input => [input.dataset.loggingField, input.checked])),
  }, "Default logging saved.", (message, error) => say("default-logging-feedback", message, error)));

  function showSite() {
    byId("privacy-site-category-field").hidden = siteCategory.disabled = mode.value !== "category";
  }

  function resetSite() {
    ruleSave.paint(() => {
      siteForm.reset();
      site.readOnly = false;
      cancelSite.hidden = true;
      showSite();
    });
  }
  showSite();
  mode.addEventListener("change", showSite);
  cancelSite.addEventListener("click", resetSite);
  ruleSave.onSubmit(async () => {
    const saved = await applyPreferences({ setSitePrivacy: { site: site.value, mode: mode.value, category: siteCategory.value } },
      "Site privacy rule saved.", (message, error) => say("privacy-site-feedback", message, error));
    if (saved) resetSite();
    return saved;
  });

  configSave.onSubmit(async () => {
    const config = {
      enabled: byId("privacy-confirm-enabled").checked, length: byId("privacy-confirm-length").valueAsNumber,
      seconds: byId("privacy-hold-seconds").valueAsNumber, holds: byId("privacy-hold-count").valueAsNumber,
    };
    const apply = id => send("privacy-settings", { id, config });
    let result;
    if (config.length === preferences.privacyConfirmation.length) result = await apply();
    else {
      const challenge = await send("privacy-settings-challenge");
      result = await showReview(challenge, {
        title: "Confirm the new code length", summary: `Enter a code at the current length to switch to ${config.length} letters.`,
        label: "Save confirmation settings", apply,
      });
    }
    if (!result) return false;
    await reload();
    say("privacy-settings-feedback", "Confirmation settings saved.");
    return true;
  });

  function showHistoryOptions() {
    const operation = byId("privacy-operation").value;
    const reduce = byId("privacy-reduce-fields");
    const combine = byId("privacy-combine-fields");
    reduce.hidden = reduce.disabled = operation !== "reduce";
    combine.hidden = combine.disabled = operation !== "combine";
    byId("privacy-range-fields").hidden = Boolean(selection);
    for (const input of byId("privacy-range-fields").querySelectorAll("input")) input.disabled = Boolean(selection);
    byId("privacy-from").disabled = byId("privacy-to").disabled = Boolean(selection) || byId("privacy-all-dates").checked;
    byId("privacy-selection").hidden = !selection;
    if (selection) byId("privacy-selection-count").textContent = `${selection.refs.length} selected entries`;
  }

  function clearSelection() {
    selection = undefined;
    showHistoryOptions();
  }
  byId("privacy-from").value = byId("privacy-to").value = localDay();
  byId("privacy-operation").addEventListener("change", showHistoryOptions);
  byId("privacy-all-dates").addEventListener("change", showHistoryOptions);
  byId("privacy-clear-selection").addEventListener("click", clearSelection);
  showHistoryOptions();

  async function review(input) {
    if (reviewing) return;
    reviewing = true;
    say("privacy-history-feedback", "");
    try {
      const preview = await send("privacy-preview", { input });
      const count = preview.count.toLocaleString();
      const times = duration(preview.durationMs, true);
      const summary = `${rangeLabel(preview.from, preview.to)} · ${count} visible entries · ${times}\n${preview.sources} stored records affected · ${preview.replacements} replacement entries`;
      const result = await showReview(preview, {
        title: actionNames[input.operation], summary, cleanup: true, label: "Apply permanently",
        apply: id => send("privacy-apply", { id }),
      });
      if (result) {
        clearSelection();
        say("privacy-history-feedback", "History updated.");
        await reload();
        onCleanup();
      }
    } finally {
      reviewing = false;
    }
  }

  history.addEventListener("submit", async event => {
    event.preventDefault();
    const kind = byId("privacy-operation").value;
    const input = {
      ...(selection ?? { from: byId("privacy-from").value, to: byId("privacy-to").value,
        all: byId("privacy-all-dates").checked, sites: byId("privacy-sites").value, category: byId("privacy-category").value }),
      operation: ["pause", "idle"].includes(kind) ? "idle" : kind,
      kind: kind === "combine" ? byId("privacy-combine-kind").value : kind,
      label: byId("privacy-combine-name").value, newCategory: byId("privacy-combine-category").value,
      personal: byId("privacy-combine-personal").checked, identity: byId("privacy-identity").value,
      period: byId("privacy-period").value, group: byId("privacy-group").checked,
      removeTitles: byId("privacy-titles").checked, removeTimes: byId("privacy-times").checked,
      removeDetails: byId("privacy-details").checked,
    };
    byId("privacy-preview").disabled = true;
    try {
      await review(input);
    } catch (error) {
      say("privacy-history-feedback", error.message, true);
    } finally {
      byId("privacy-preview").disabled = false;
    }
  });

  return {
    review,
    select(selected) {
      selection = selected;
      byId("privacy-operation").value = "combine";
      showHistoryOptions();
    },
    render(saved) {
      preferences = saved;
      const logging = JSON.stringify([saved.websiteLogging, saved.showTabTitles]);
      if (logging !== loggingKey) {
        loggingKey = logging;
        loggingSave.paint(() => {
          titles.checked = saved.showTabTitles;
          for (const input of loggingFields) input.checked = saved.websiteLogging[input.dataset.loggingField];
        });
      }
      const rules = JSON.stringify(saved.sitePrivacy);
      if (rules !== rulesKey) {
        rulesKey = rules;
        ruleList.replaceChildren(...saved.sitePrivacy.map(rule => {
          const item = element("li");
          const buttons = element("div", "input-actions");
          const edit = element("button", "button subtle small", "Edit");
          edit.type = "button";
          edit.setAttribute("aria-label", "Edit privacy rule for " + rule.site);
          edit.addEventListener("click", () => {
            ruleSave.paint(() => {
              site.value = rule.site;
              site.readOnly = true;
              cancelSite.hidden = false;
              mode.value = rule.mode;
              siteCategory.value = rule.category ?? "";
              showSite();
            });
            mode.focus();
          });
          const remove = element("button", "button subtle small", "Remove");
          remove.type = "button";
          remove.setAttribute("aria-label", "Remove privacy rule for " + rule.site);
          remove.addEventListener("click", async () => {
            await applyPreferences({ removeSitePrivacy: rule.site }, "Site privacy rule removed.",
              (message, error) => say("privacy-site-feedback", message, error));
            if (site.readOnly && site.value === rule.site) resetSite();
          });
          const description = [rule.site, modeNames[rule.mode], rule.category].filter(Boolean).join(" · ");
          buttons.append(edit, remove);
          item.append(element("span", "", description), buttons);
          return item;
        }));
      }
      const key = JSON.stringify(saved.privacyConfirmation);
      if (key === configKey) return;
      configKey = key;
      configSave.paint(() => {
        const { enabled, length, seconds, holds } = saved.privacyConfirmation;
        byId("privacy-confirm-enabled").checked = enabled;
        byId("privacy-confirm-length").value = length;
        byId("privacy-hold-seconds").value = seconds;
        byId("privacy-hold-count").value = holds;
      });
    },
  };
}
