import { bundledThemeGroups } from "../bundled-themes.js";
import { appearanceUpdates, readAppearance } from "../history.js";
import { calendarTime, duration, element, send } from "../view.js";
import {
  matchesTarget, MAX_CODE_LENGTH, MAX_CODE_WAIT_SECONDS, MAX_PRE_BLOCK_SECONDS,
  MINUTE, permissionsFor, readTargets, readTestUrl,
} from "./rules.js";
import { codeWaitSeconds } from "./code-length.js";
import { bindCodeLength } from "./code-length-ui.js";
import { alertFields, bindChimePreview, paintAlertFields, paintSeconds, readAlertFields,
  secondsFields, secondsValue, showAlertFields, showSeconds } from "./alerts-ui.js";
import { MAX_UNLOCK_SECONDS } from "./unlock.js";
import {
  formatTrigger, lockFields, paintLock, preparePhoto, readFormLock, readFormSchedule, reveal,
  scheduleFields, setFormSchedule, showLock, value,
} from "./controls.js";

const activeOptions = '<option value="allow">Allow edits while blocked</option>'
  + '<option value="self">Lock only the active blocker</option><option value="all">Lock all blockers</option>';

function preBlockFields(perRule = false) {
  const label = perRule ? "Before this blocker starts" : "Before a blocker starts";
  const single = perRule ? "Lock only this blocker" : "Lock only the approaching blocker";
  return [
    '<label>' + label + '<select name="preBlockScope">',
    perRule ? '<option value="default">Use the default policy</option>' : '',
    '<option value="none">Allow edits before blocking</option>',
    '<option value="self">' + single + '</option><option value="all">Lock all blockers</option></select></label>',
    secondsFields("preBlockLead", "Lock edits this long before the block", MAX_PRE_BLOCK_SECONDS),
  ].join("");
}

const layout = [
  '<div class="blocking-layout">',
  '<section class="card blocking-top">',
  '<div><h2>Website blockers</h2><p class="field-help">Set a limit for one site or a group. When it starts, a Work &amp; Away overlay covers the page.</p></div>',
  '<button class="button primary" type="button" id="blocking-add" disabled>New blocker</button></section>',
  '<p class="blocking-feedback notice" id="blocking-feedback" role="status" hidden></p>',
  '<section class="card blocking-recovery blocking-heading" id="blocking-chime" hidden>',
  '<div><h2>Block ended</h2><p id="blocking-chime-name" class="field-help"></p></div>',
  '<button class="button secondary small" type="button" id="blocking-stop-chime">Dismiss chime</button></section>',
  '<div class="blocking-list" id="blocking-list"></div>',
  '<p class="card settings-card field-help" id="blocking-empty">Loading blockers…</p>',
  '<section class="card blocking-recovery" id="blocking-recovery">',
  '<div class="blocking-heading"><div><h2 id="blocking-recovery-title">Emergency unlock</h2>',
  '<p class="field-help" id="blocking-recovery-help">Type a random code to edit or pause locked blockers.</p></div>',
  '<button class="button secondary" type="button" id="blocking-unlock" disabled>Emergency unlock</button>',
  '<button class="button primary" type="button" id="blocking-relock" hidden>Re-lock everything</button></div>',
  '<div class="blocking-heading blocking-code-controls"><p class="field-help" id="blocking-code-status"></p>',
  '<button class="button secondary small" type="button" id="blocking-code-length" disabled>Change code length</button></div></section>',
  '<form class="blocking-form" id="blocking-options">',
  '<fieldset id="blocking-option-fields" aria-label="Blocking settings" disabled>',
  '<details class="card settings-card blocking-options-panel" aria-labelledby="blocking-locks-heading">',
  '<summary><h2 id="blocking-locks-heading">Editing locks</h2></summary><div class="blocking-form">',
  preBlockFields(),
  '<p class="form-help" id="blocking-pre-lock-help" hidden>Uses the remaining browsing time or the scheduled start. The active-block policy takes over when the block starts.</p>',
  '<label>When a blocker is active<select name="activePolicy">' + activeOptions + '</select></label>',
  lockFields(),
  '<fieldset class="settings-block" id="blocking-code-policy"><legend>Changing emergency code length</legend>',
  '<label class="check-label"><input name="changeWhenIdle" type="checkbox">Allow changes when no blocker is active</label>',
  '<label class="check-label"><input name="changeWhileActive" type="checkbox">Allow changes while blockers are active</label>',
  '<label id="blocking-code-confirmation">Confirmation during a block<select name="codeConfirmation">',
  '<option value="immediate">Allow immediately</option><option value="wait">Wait before confirming</option>',
  '<option value="code">Enter the current code</option><option value="either">Wait or enter the current code</option></select></label>',
  secondsFields("codeWait", "Wait before confirmation", MAX_CODE_WAIT_SECONDS),
  '<p class="form-help">This policy can be edited when no block is active or after emergency unlock.</p></fieldset>',
  '</div></details>',
  '<details class="card settings-card blocking-options-panel" aria-labelledby="blocking-overlay-heading">',
  '<summary><h2 id="blocking-overlay-heading">Overlay appearance</h2></summary><div class="blocking-form">',
  '<label class="check-label"><input type="checkbox" name="syncAppearance" checked>Sync with main appearance settings</label>',
  '<label>Independent appearance<select name="preset"><option value="">Default preset</option></select></label>',
  '<p class="form-help">Use a bundled theme or choose a preset you customize in <a class="text-link" href="#appearance">Appearance</a>.</p>',
  '<button class="button secondary" type="button" id="blocking-preview-options">Preview overlay</button></div></details>',
  alertFields,
  '<button class="button primary" type="submit">Save blocking settings</button></fieldset>',
  '<p class="save-feedback" id="blocking-options-note" role="status"></p></form>',
  '</div>',
].join("");

const ruleEditor = [
  '<form class="blocking-form">',
  '<h2 id="blocking-rule-heading">New blocker</h2>',
  '<label>Name<input name="ruleName" maxlength="80" required placeholder="Social feeds"></label>',
  '<label>Websites or URLs<textarea name="targets" rows="3" required spellcheck="false" aria-describedby="blocking-target-help blocking-targets-error" placeholder="example.com&#10;example.net/feed"></textarea></label>',
  '<p class="form-help" id="blocking-target-help">One per line. <code>example.com</code> covers the site and its subdomains. <code>example.net/feed</code> covers that page and its subpages. For a specific query parameter, use <code>query:example.net/feed?view=popular</code>.</p>',
  '<p class="notice is-error" id="blocking-targets-error" role="alert" hidden></p>',
  '<details class="blocking-config" id="blocking-site-options"><summary>Matching options, exceptions and URL test</summary>',
  '<div class="blocking-form"><p class="form-help">Paths without a scheme cover both HTTP and HTTPS. Use <code>*.example.net/feed</code> to include subdomains. Put <code>path:</code> before a full URL to match the path and its subpages regardless of the query or fragment.</p>',
  '<p class="form-help">A full URL matches the entire address. Add a query or fragment to a path entry to match the exact page and the details you entered.</p>',
  '<p class="form-help">With <code>query:</code>, the path and each listed parameter must match. The order can vary and other parameters are allowed. List only the parameters you want to require.</p>',
  '<label>Exceptions (optional)<textarea name="exceptions" rows="2" spellcheck="false" aria-describedby="blocking-exceptions-help blocking-exceptions-error" placeholder="example.net/feed/favorites"></textarea></label>',
  '<p class="form-help" id="blocking-exceptions-help">Enter one exception per line using the same formats. Matching addresses are excluded from this blocker.</p>',
  '<p class="notice is-error" id="blocking-exceptions-error" role="alert" hidden></p>',
  '<label>URL to test<input name="testUrl" type="text" inputmode="url" autocomplete="off" spellcheck="false" aria-describedby="blocking-url-result" placeholder="https://example.net/feed?sort=new"></label>',
  '<button class="button secondary small" type="button" id="blocking-test-url">Test URL</button>',
  '<p class="form-help" id="blocking-url-result" role="status"></p></div></details>',
  '<label>Start blocking<select name="trigger"><option value="time">After a browsing time limit</option>',
  '<option value="launches">After a number of launches</option><option value="schedule">On a schedule</option></select></label>',
  '<fieldset data-trigger="time"><label>Browsing minutes before blocking<input name="browsing" type="number" min="1" max="10080" required></label>',
  '<label>How time adds up<select name="countMode"><option value="cumulative">Cumulative across visits</option>',
  '<option value="continuous">All at once</option></select></label>',
  '<p class="form-help" id="blocking-count-help"></p>',
  '<label id="blocking-reset-minutes">Reset after this many minutes away<input name="resetMinutes" type="number" min="0" max="10080" step="1" required></label>',
  '<label class="check-label"><input type="checkbox" name="pauseWhileIdle"> Pause the browsing timer while idle</label></fieldset>',
  '<fieldset data-trigger="launches"><div class="blocking-fields"><label>Number of launches<input name="launches" type="number" min="1" max="200" required></label>',
  '<label>Within this many minutes<input name="launchWindow" type="number" min="1" max="10080" required></label></div></fieldset>',
  '<fieldset data-trigger="schedule">', scheduleFields("trigger"), '</fieldset>',
  '<label id="blocking-duration">Block for this many minutes<input name="blockMinutes" type="number" min="1" max="10080" required></label>',
  '<fieldset id="blocking-rule-pre-lock">', preBlockFields(true), '</fieldset>',
  '<label>While this blocker is active<select name="onActive"><option value="default">Use the default policy</option>' + activeOptions + '</select></label>',
  '<label class="check-label"><input type="checkbox" name="allowIndividualUnlock"> Allow unlocking just this blocker</label>',
  '<label>Completion chime<select name="ruleChime"><option value="default">Follow blocking settings</option>',
  '<option value="on">Always play for this blocker</option><option value="off">Silent for this blocker</option></select></label>',
  '<div class="settings-block"><h3>What to show on the website</h3>',
  '<label>Custom message<textarea name="ruleMessage" rows="2" maxlength="320" placeholder="Take a break."></textarea></label>',
  '<label>Custom photo<input name="photo" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>',
  '<div class="input-actions"><span class="field-help" id="blocking-photo-name"></span>',
  '<button class="button subtle small" type="button" id="blocking-photo-remove" hidden>Remove photo</button></div></div>',
  '<label class="check-label"><input type="checkbox" name="enabled">Enable this blocker</label>',
  '<p class="alert" id="blocking-rule-error" role="alert" hidden></p>',
  '<div class="blocking-actions"><button class="button subtle" type="button" data-close>Cancel</button>',
  '<button class="button secondary" type="button" id="blocking-rule-preview">Preview overlay</button>',
  '<button class="button primary" type="submit" id="blocking-rule-save">Save blocker</button></div></form>',
].join("");

function button(label, click, kind = "secondary") {
  const control = element("button", "button " + kind + " small", label);
  control.type = "button";
  control.addEventListener("click", click);
  return control;
}

function modal(label, content, className = "") {
  const dialog = element("dialog", "blocking-dialog " + className);
  dialog.setAttribute("aria-labelledby", label);
  dialog.innerHTML = content;
  document.body.append(dialog);
  for (const control of dialog.querySelectorAll("[data-close]")) control.addEventListener("click", () => dialog.close());
  return dialog;
}

async function requestGrant(targets) {
  if (!await chrome.permissions.request(permissionsFor(targets))) {
    throw new Error("Site access was declined. Grant access or save this blocker disabled.");
  }
}

function readFormPreBlockLock(form) {
  const scope = value(form, "preBlockScope").value;
  return scope === "default" ? null : { scope, seconds: secondsValue(form, "preBlockLead") };
}

function showPreBlockLead(form) {
  const shown = ["self", "all"].includes(value(form, "preBlockScope").value);
  showSeconds(form, "preBlockLead", shown, MAX_PRE_BLOCK_SECONDS);
  return shown;
}

function optionsFrom(form) {
  return { activePolicy: value(form, "activePolicy").value, editLock: readFormLock(form),
    preBlockLock: readFormPreBlockLock(form),
    codeLengthPolicy: { whenIdle: value(form, "changeWhenIdle").checked, whileActive: value(form, "changeWhileActive").checked,
      confirmation: value(form, "codeConfirmation").value, waitSeconds: secondsValue(form, "codeWait") || 300 },
    syncAppearance: value(form, "syncAppearance").checked,
    preset: value(form, "preset").value, ...readAlertFields(form) };
}

function ruleFrom(form) {
  const kind = value(form, "trigger").value;
  const trigger = { kind };
  if (kind === "time") {
    trigger.minutes = value(form, "browsing").valueAsNumber;
    trigger.countMode = value(form, "countMode").value;
    trigger.pauseWhileIdle = value(form, "pauseWhileIdle").checked;
    if (trigger.countMode === "continuous") trigger.resetMinutes = value(form, "resetMinutes").valueAsNumber;
  } else if (kind === "launches") {
    trigger.count = value(form, "launches").valueAsNumber;
    trigger.minutes = value(form, "launchWindow").valueAsNumber;
  } else trigger.schedule = readFormSchedule(form, "trigger");
  return {
    name: value(form, "ruleName").value, targets: value(form, "targets").value, exceptions: value(form, "exceptions").value,
    trigger, blockMinutes: value(form, "blockMinutes").valueAsNumber, onActive: value(form, "onActive").value,
    enabled: value(form, "enabled").checked, message: value(form, "ruleMessage").value,
    preBlockLock: kind === "launches" ? undefined : readFormPreBlockLock(form),
    allowIndividualUnlock: value(form, "allowIndividualUnlock").checked, chime: value(form, "ruleChime").value,
  };
}

function configureEditor(form, rule, preBlockDefault) {
  const kind = rule?.trigger.kind ?? "time";
  value(form, "ruleName").value = rule?.name ?? "";
  value(form, "targets").value = rule?.targets.map(target => target.value).join("\n") ?? "";
  value(form, "exceptions").value = rule?.exceptions?.map(target => target.value).join("\n") ?? "";
  value(form, "trigger").value = kind;
  value(form, "browsing").value = kind === "time" ? rule?.trigger.minutes ?? 15 : 15;
  value(form, "countMode").value = rule?.trigger.countMode ?? "cumulative";
  value(form, "pauseWhileIdle").checked = rule?.trigger.pauseWhileIdle === true;
  value(form, "resetMinutes").value = rule?.trigger.resetMinutes ?? 0;
  value(form, "launches").value = kind === "launches" ? rule.trigger.count : 3;
  value(form, "launchWindow").value = kind === "launches" ? rule.trigger.minutes : 60;
  value(form, "preBlockScope").value = rule?.preBlockLock?.scope ?? "default";
  paintSeconds(form, "preBlockLead", rule?.preBlockLock?.seconds ?? preBlockDefault.seconds);
  value(form, "onActive").value = rule?.onActive ?? "default";
  value(form, "allowIndividualUnlock").checked = rule?.allowIndividualUnlock === true;
  value(form, "ruleChime").value = rule?.chime ?? "default";
  value(form, "blockMinutes").value = rule?.blockMinutes || 30;
  value(form, "enabled").checked = rule?.enabled ?? true;
  value(form, "ruleMessage").value = rule?.message ?? "";
  value(form, "photo").value = "";
  setFormSchedule(form, "trigger", rule?.trigger.schedule);
}

function lockLabel(lock) {
  if (!lock) return "";
  if (lock.mode === "timer") return "Locked for " + duration(Math.max(0, Math.ceil((lock.until - Date.now()) / 1000)) * 1000, true);
  if (lock.mode === "upcoming") return "Editing locked before " + lock.name + " starts";
  return lock.mode === "emergency" ? "Locked until emergency unlock"
    : "Locked until " + calendarTime(lock.until) + (lock.mode === "active" ? " while " + lock.name + " is blocked" : "");
}

function statusLabel(rule) {
  if (rule.enabled && !rule.granted) return "Needs access";
  return ({ blocked: "Blocked", paused: "Paused", skipped: "Waiting", waiting: "Scheduled", ready: "Ready", off: "Off" })[rule.mode];
}

export function bindBlocking(root, settingsSave) {
  root.innerHTML = layout;
  const get = id => root.querySelector("#blocking-" + id);
  const options = get("options");
  const optionsNote = get("options-note");
  const optionsSave = settingsSave.track(options, optionsNote);
  const editor = modal("blocking-rule-heading", ruleEditor);
  const form = editor.querySelector("form");
  const siteOptions = editor.querySelector("#blocking-site-options");
  const testUrl = value(form, "testUrl");
  const testResult = editor.querySelector("#blocking-url-result");
  const photoName = editor.querySelector("#blocking-photo-name");
  const removePhoto = editor.querySelector("#blocking-photo-remove");
  const preview = modal("blocking-preview-heading", [
    '<header class="blocking-heading"><h2 id="blocking-preview-heading">Overlay preview</h2>',
    '<button class="button secondary small" type="button" data-close>Close</button></header>',
    '<iframe title="Blocking overlay preview"></iframe>',
  ].join(""), "blocking-preview");
  const previewFrame = preview.querySelector("iframe");
  const pauseDialog = modal("blocking-pause-heading", [
    '<form class="blocking-form"><h2 id="blocking-pause-heading">Pause blocker</h2>',
    '<p class="field-help">Browsing time and launches start from zero when the pause ends.',
    ' A scheduled blocker waits for the next window if its pause ends during a block.</p>',
    '<div class="blocking-fields"><label>Pause for<input type="number" name="minutes" min="1" max="10080" required></label>',
    '<label>Unit<select name="unit"><option value="1">Minutes</option><option value="60">Hours</option><option value="1440">Days</option></select></label></div>',
    '<p class="alert" role="alert" hidden></p><div class="blocking-actions"><button type="button" class="button subtle" data-close>Cancel</button>',
    '<button type="submit" class="button primary">Pause</button></div></form>',
  ].join(""));
  const pauseForm = pauseDialog.querySelector("form");
  const lockDialog = modal("blocking-modifications-heading", [
    '<form class="blocking-form"><h2 id="blocking-modifications-heading">Lock blocker modifications</h2>',
    '<p class="field-help" id="blocking-modifications-name"></p>', lockFields(),
    '<p class="alert" role="alert" hidden></p><div class="blocking-actions">',
    '<button type="button" class="button subtle" data-close>Cancel</button>',
    '<button type="submit" class="button primary">Save modification lock</button></div></form>',
  ].join(""));
  const lockForm = lockDialog.querySelector("form");
  const unlockDialog = modal("blocking-unlock-heading", [
    '<form class="blocking-form"><h2 id="blocking-unlock-heading">Emergency unlock</h2>',
    '<p class="field-help">Enter this code to temporarily unlock edits. Active overlays stay in place until you pause or change their blockers.</p>',
    '<code class="blocking-code" id="blocking-random-code"></code>',
    `<label>Unlock code<input name="unlockCode" type="text" maxlength="${MAX_CODE_LENGTH}" required autocapitalize="characters" spellcheck="false" autocomplete="off" aria-describedby="blocking-random-code"></label>`,
    '<label class="check-label"><input type="checkbox" name="timedUnlock"> Keep unlocked for a set time</label>',
    secondsFields("unlockTime", "Unlock duration", MAX_UNLOCK_SECONDS),
    '<p class="field-help">Leave the box unchecked to keep editing unlocked until you re-lock or restart the browser.</p>',
    '<p class="alert" role="alert" hidden></p><div class="blocking-actions">',
    '<button type="button" class="button subtle" data-close>Cancel</button>',
    '<button type="button" class="button secondary" id="blocking-new-code">New code</button>',
    '<button type="submit" class="button primary">Unlock editing</button></div></form>',
  ].join(""));
  const unlockForm = unlockDialog.querySelector("form");
  let data;
  let busy = false;
  let refreshing = false;
  let editing;
  let pausing;
  let locking;
  let challenge;
  let unlocking;
  let photo;
  let photoRequest = 0;
  let previewRequest = 0;
  let busyPhoto = false;
  let paintedOptions = "";
  let listKey = "";
  let presetList = [];
  const meters = new Map();
  const renderCodeLength = bindCodeLength({ button: get("code-length"), status: get("code-status"), act, say });
  bindChimePreview(options, say);

  function say(message, error = false) {
    const status = get("feedback");
    status.textContent = message;
    status.classList.toggle("is-error", error);
    status.hidden = !message;
  }

  function showError(dialogForm, error = "") {
    const node = dialogForm.querySelector(".alert");
    node.hidden = !error;
    node.textContent = error;
  }

  function presets(selected) {
    const select = value(options, "preset");
    select.replaceChildren(new Option("Default preset", ""));
    const addGroup = (name, items) => {
      const group = element("optgroup");
      group.label = name;
      for (const [id, title] of items) group.append(new Option(title, id));
      if (items.length) select.append(group);
    };
    addGroup("Saved appearance presets", presetList.map(preset => ["preset:" + preset.id, preset.name]));
    for (const group of bundledThemeGroups) addGroup(group.name, group.themes.map(theme => ["theme:" + theme.id, theme.name]));
    if (selected && ![...select.options].some(option => option.value === selected)) {
      select.add(new Option("Unavailable preset", selected));
    }
    select.value = selected;
  }

  async function getPresets() {
    try {
      presetList = (await readAppearance()).presets;
      presets(value(options, "preset").value || data?.options.preset || "");
    } catch {
      // Bundled themes still work if the library could not be read.
    }
  }

  function paintOptions() {
    const settings = data.options;
    const key = JSON.stringify(settings, (name, entry) => name === "codeLength" ? undefined : entry);
    if (key !== paintedOptions) {
      paintedOptions = key;
      optionsSave.paint(() => {
        value(options, "activePolicy").value = settings.activePolicy;
        value(options, "preBlockScope").value = settings.preBlockLock.scope;
        paintSeconds(options, "preBlockLead", settings.preBlockLock.seconds);
        value(options, "changeWhenIdle").checked = settings.codeLengthPolicy.whenIdle;
        value(options, "changeWhileActive").checked = settings.codeLengthPolicy.whileActive;
        value(options, "codeConfirmation").value = settings.codeLengthPolicy.confirmation;
        paintSeconds(options, "codeWait", codeWaitSeconds(settings.codeLengthPolicy));
        value(options, "syncAppearance").checked = settings.syncAppearance;
        paintLock(options, settings.editLock);
        paintAlertFields(options, settings);
        presets(settings.preset);
      });
    }
    get("option-fields").disabled = data.optionsLocked;
    get("code-policy").disabled = data.activeBlock && !data.unlocked;
    showEditingPolicy();
    showAlertFields(options);
    value(options, "preset").disabled = value(options, "syncAppearance").checked;
    if (data.optionsLocked) optionsNote.textContent = "Blocked by an editing lock. Use Emergency unlock to change these settings.";
    else if (optionsNote.textContent.startsWith("Blocked by an editing lock")) optionsNote.textContent = "";
    optionsSave.update();
  }

  function showEditingPolicy() {
    get("pre-lock-help").hidden = !showPreBlockLead(options);
    const active = value(options, "changeWhileActive").checked;
    const confirmation = value(options, "codeConfirmation");
    get("code-confirmation").hidden = confirmation.disabled = !active;
    const wait = active && ["wait", "either"].includes(confirmation.value);
    showSeconds(options, "codeWait", wait, MAX_CODE_WAIT_SECONDS);
  }

  async function act(action) {
    busy = true;
    try {
      const result = await send("blocking-action", { action });
      if (result.options) {
        data = result;
        paint();
      }
      return result;
    } finally {
      busy = false;
    }
  }

  async function ruleAction(rule, action, feedback) {
    try {
      await act({ ...action, id: rule.id, revision: data.revision });
      say(feedback);
    } catch (error) {
      say(error.message, true);
      await refresh();
    }
  }

  function makeCard(rule) {
    const card = element("article", "card settings-card blocking-rule");
    const heading = element("header", "blocking-rule-head");
    const badge = element("span", "blocking-badge", statusLabel(rule));
    badge.dataset.mode = rule.mode;
    heading.append(element("h3", "", rule.name), badge);
    const sites = element("ul", "blocking-sites");
    for (const target of rule.targets.slice(0, 4)) {
      const item = element("li", "", target.value);
      item.title = target.value;
      sites.append(item);
    }
    if (rule.targets.length > 4) sites.append(element("li", "", "+" + (rule.targets.length - 4) + " more"));
    const metric = element("div", "blocking-meter");
    const countdown = element("p", "blocking-rule-note");
    const progress = element("progress");
    progress.setAttribute("aria-label", "Progress toward blocking " + rule.name);
    metric.append(countdown, progress);
    const lock = element("p", "blocking-rule-note");
    meters.set(rule.id, { countdown, progress, lock });
    const actions = element("div", "blocking-actions");
    const edit = button("Edit", () => openEditor(rule));
    const modLock = button("Lock modifications of this blocker", () => openLock(rule));
    modLock.classList.add("blocking-lock-button");
    const enable = button(rule.enabled ? "Disable" : "Enable", async () => {
      enable.disabled = true;
      try {
        if (!rule.enabled) await requestGrant(rule.targets);
        await ruleAction(rule, { type: "enabled", enabled: !rule.enabled }, rule.enabled ? "Blocker disabled." : "Blocker enabled.");
      } catch (error) {
        say(error.message, true);
      } finally {
        enable.disabled = Boolean(rule.lock);
      }
    });
    const pause = button(rule.mode === "paused" ? "Resume" : "Pause", () => {
      if (rule.mode === "paused") ruleAction(rule, { type: "resume" }, "Blocker resumed with a fresh timer.");
      else openPause(rule);
    });
    const remove = button("Delete", () => {
      if (window.confirm("Delete “" + rule.name + "” and its saved overlay photo?")) {
        ruleAction(rule, { type: "remove" }, "Blocker deleted.");
      }
    }, "subtle");
    for (const control of [edit, pause, enable, remove, modLock]) {
      control.disabled = Boolean(rule.lock);
      if (rule.lock) control.title = lockLabel(rule.lock);
    }
    pause.hidden = !rule.enabled;
    actions.append(edit, pause, enable, remove, modLock);
    if (rule.lock && rule.allowIndividualUnlock) actions.append(button("Unlock blocker", () => openUnlock(rule)));
    if (rule.unlock && !data.unlocked) actions.append(button("Re-lock blocker", () => relock(rule)));
    if (rule.enabled && !rule.granted) actions.append(button("Grant site access", async () => {
      try {
        await requestGrant(rule.targets);
        await refresh();
      } catch (error) {
        say(error.message, true);
      }
    }));
    card.append(heading, sites, element("p", "field-help", formatTrigger(rule)), metric, lock, actions);
    return card;
  }

  function paintMeters() {
    for (const rule of data.rules) {
      const { countdown, progress, lock } = meters.get(rule.id);
      lock.textContent = rule.unlock && !data.unlocked ? unlockLabel(rule.unlock.until) : lockLabel(rule.lock);
      const count = rule.mode === "ready" && rule.granted;
      progress.hidden = !count;
      if (rule.enabled && !rule.granted) countdown.textContent = "Grant access to all sites in this blocker to use it.";
      else if (rule.mode === "blocked") countdown.textContent = "Overlay active until " + calendarTime(rule.until);
      else if (rule.mode === "paused") countdown.textContent = "Paused until " + calendarTime(rule.until);
      else if (rule.mode === "skipped") countdown.textContent = "Skipping the current window through " + calendarTime(rule.until);
      else if (rule.mode === "waiting" && rule.next) countdown.textContent = "Next block " + calendarTime(rule.next);
      else if (count && rule.trigger.kind === "time") {
        progress.max = rule.trigger.minutes * MINUTE;
        progress.value = rule.used;
        countdown.textContent = duration(rule.used, true) + " of " + duration(progress.max) + " used";
        if (rule.idlePaused) countdown.textContent += " · Paused while idle";
        if (rule.resetAt > data.at) countdown.textContent += " · Resets in " +
          duration(Math.ceil((rule.resetAt - data.at) / 1000) * 1000, true);
      } else if (count && rule.trigger.kind === "launches") {
        progress.max = rule.trigger.count;
        progress.value = rule.launches;
        countdown.textContent = rule.launches + " of " + progress.max + " launches in the current window";
      } else countdown.textContent = "";
    }
  }

  function unlockLabel(until) {
    return until > data.at
      ? "Re-locks in " + duration(Math.ceil((until - data.at) / 1000) * 1000, true)
      : "Unlocked until you re-lock or restart the browser.";
  }

  function paint() {
    get("add").disabled = Boolean(data.lock);
    get("add").title = lockLabel(data.lock);
    get("empty").hidden = Boolean(data.rules.length);
    get("empty").textContent = "Add a blocker to set your first browsing limit or schedule.";
    get("unlock").disabled = false;
    get("unlock").hidden = data.unlocked;
    get("relock").hidden = !data.unlocked;
    get("recovery").toggleAttribute("data-unlocked", data.unlocked);
    get("recovery-title").textContent = data.unlocked ? "Editing unlocked" : "Emergency unlock";
    get("recovery-help").textContent = data.unlocked
      ? unlockLabel(data.unlockUntil) : "Type a random code to edit or pause locked blockers.";
    get("chime").hidden = !data.chime;
    get("chime-name").textContent = data.chime?.name ?? "";
    paintOptions();
    renderCodeLength(data);
    const key = JSON.stringify([data.revision, data.unlocked, data.rules.map(rule =>
      [rule.mode, rule.until, rule.granted, rule.lock, rule.unlock])]);
    if (key !== listKey) {
      listKey = key;
      meters.clear();
      get("list").replaceChildren(...data.rules.map(makeCard));
    }
    paintMeters();
  }

  async function refresh() {
    if (refreshing || busy || root.hidden || document.hidden) return;
    refreshing = true;
    try {
      const result = await send("blocking-settings");
      if (!busy && (!data || result.at >= data.at)) {
        data = result;
        paint();
      }
    } catch (error) {
      say(error.message, true);
    } finally {
      refreshing = false;
    }
  }

  function showPreview(custom) {
    const token = ++previewRequest;
    previewFrame.onload = () => {
      if (token === previewRequest) previewFrame.contentWindow.postMessage({ type: "blocking-preview", ...custom }, location.origin);
    };
    previewFrame.src = chrome.runtime.getURL("blocking/overlay.html?preview");
    preview.showModal();
  }
  preview.addEventListener("close", () => {
    previewRequest++;
    previewFrame.removeAttribute("src");
  });

  function showEditorOptions() {
    const kind = value(form, "trigger").value;
    reveal(form, "[data-trigger]", kind);
    const scheduled = kind === "schedule";
    editor.querySelector("#blocking-duration").hidden = value(form, "blockMinutes").disabled = scheduled;
    const preBlock = editor.querySelector("#blocking-rule-pre-lock");
    preBlock.hidden = preBlock.disabled = kind === "launches";
    showPreBlockLead(form);
    const continuous = value(form, "countMode").value === "continuous";
    editor.querySelector("#blocking-reset-minutes").hidden = value(form, "resetMinutes").disabled = !continuous;
    editor.querySelector("#blocking-count-help").textContent = continuous
      ? "Time stops when you leave the site or group. Set the time away that resets the visit, or enter 0 to reset immediately."
      : "Time carries over when you leave and come back. Sites in a group share one timer.";
  }

  function pickPhoto() {
    const name = photo === undefined ? editing?.rule?.photoName : photo?.name;
    photoName.textContent = name || "No custom photo";
    removePhoto.hidden = !name;
  }

  function siteError(name, message = "") {
    const input = value(form, name);
    const note = editor.querySelector("#blocking-" + name + "-error");
    note.textContent = message;
    note.hidden = !message;
    if (message) {
      input.setAttribute("aria-invalid", "true");
      if (name === "exceptions") siteOptions.open = true;
      input.focus();
    } else input.removeAttribute("aria-invalid");
  }

  function readSiteField(name, optional = false) {
    siteError(name);
    try {
      return readTargets(value(form, name).value, { optional });
    } catch (error) {
      siteError(name, error.message);
      return null;
    }
  }

  function readEditorSites() {
    const targets = readSiteField("targets");
    if (!targets) return null;
    const exceptions = readSiteField("exceptions", true);
    return exceptions && { targets, exceptions };
  }

  function runUrlTest() {
    testResult.textContent = "";
    const sites = readEditorSites();
    if (!sites) return;
    try {
      const url = readTestUrl(testUrl.value);
      const target = sites.targets.find(entry => matchesTarget(entry, url));
      const exception = sites.exceptions.find(entry => matchesTarget(entry, url));
      testResult.textContent = !target ? "No target matches " + url.href : exception
        ? "This URL is exempt under " + exception.value : "Matches " + target.value;
    } catch (error) {
      testResult.textContent = error.message;
      testUrl.focus();
    }
  }

  for (const name of ["targets", "exceptions"]) {
    value(form, name).addEventListener("input", () => {
      siteError(name);
      testResult.textContent = "";
    });
  }
  testUrl.addEventListener("input", () => { testResult.textContent = ""; });
  testUrl.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    runUrlTest();
  });
  editor.querySelector("#blocking-test-url").addEventListener("click", runUrlTest);

  function openEditor(rule) {
    editing = { rule, revision: data.revision };
    photoRequest++;
    busyPhoto = false;
    photo = undefined;
    editor.querySelector("h2").textContent = rule ? "Edit blocker" : "New blocker";
    showError(form);
    configureEditor(form, rule, data.options.preBlockLock);
    siteOptions.open = Boolean(rule?.exceptions?.length);
    siteError("targets");
    siteError("exceptions");
    testUrl.value = "";
    testResult.textContent = "";
    showEditorOptions();
    pickPhoto();
    editor.showModal();
  }

  value(form, "photo").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    const token = ++photoRequest;
    busyPhoto = true;
    showError(form);
    photoName.textContent = "Preparing photo…";
    try {
      const prepared = await preparePhoto(file);
      if (token === photoRequest) photo = prepared;
    } catch (error) {
      if (token === photoRequest) showError(form, error.message);
    } finally {
      if (token === photoRequest) {
        busyPhoto = false;
        pickPhoto();
      }
    }
  });
  removePhoto.addEventListener("click", () => {
    photoRequest++;
    busyPhoto = false;
    value(form, "photo").value = "";
    photo = null;
    pickPhoto();
  });

  form.addEventListener("change", showEditorOptions);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const save = editor.querySelector("#blocking-rule-save");
    if (save.disabled) return;
    showError(form);
    const sites = readEditorSites();
    if (!sites) return;
    save.disabled = true;
    const edit = editing;
    const image = photo;
    try {
      if (busyPhoto) throw new Error("Wait for the photo to finish preparing.");
      const rule = ruleFrom(form);
      if (rule.enabled) await requestGrant(sites.targets);
      await act({ type: "save", id: edit.rule?.id, rule, photo: image, revision: edit.revision });
      if (editing === edit) editor.close();
      say("Blocker saved.");
    } catch (error) {
      showError(form, error.message);
    } finally {
      save.disabled = false;
    }
  });

  editor.querySelector("#blocking-rule-preview").addEventListener("click", async () => {
    try {
      const rule = ruleFrom(form);
      const image = photo === undefined && editing.rule?.photoName
        ? (await send("blocking-photo", { id: editing.rule.id })).photo : photo;
      showPreview({ name: rule.name.trim() || "Social feeds", message: rule.message, photo: image, options: data.options });
    } catch (error) {
      showError(form, error.message);
    }
  });

  function openLock(rule) {
    locking = { id: rule.id, revision: data.revision };
    lockDialog.querySelector("#blocking-modifications-name").textContent = rule.name;
    paintLock(lockForm, rule.editLock);
    if (rule.editLock?.mode === "timer" && rule.editLock.until <= Date.now()) value(lockForm, "restartLock").checked = true;
    showError(lockForm);
    lockDialog.showModal();
  }
  lockForm.addEventListener("change", () => showLock(lockForm));
  lockForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = event.submitter;
    if (submit.disabled) return;
    submit.disabled = true;
    showError(lockForm);
    try {
      await act({ type: "edit-lock", ...locking, editLock: readFormLock(lockForm) });
      lockDialog.close();
      say("Modification lock saved.");
    } catch (error) {
      showError(lockForm, error.message);
    } finally {
      submit.disabled = false;
    }
  });

  function openPause(rule) {
    pausing = { id: rule.id, revision: data.revision };
    value(pauseForm, "minutes").value = "5";
    value(pauseForm, "unit").value = "1";
    value(pauseForm, "minutes").max = "10080";
    showError(pauseForm);
    pauseDialog.showModal();
  }
  value(pauseForm, "unit").addEventListener("change", () => {
    value(pauseForm, "minutes").max = String(Math.floor(10_080 / Number(value(pauseForm, "unit").value)));
  });
  pauseForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = event.submitter;
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await act({ type: "pause", ...pausing, minutes: value(pauseForm, "minutes").valueAsNumber * Number(value(pauseForm, "unit").value) });
      pauseDialog.close();
      say("Blocker paused.");
    } catch (error) {
      showError(pauseForm, error.message);
    } finally {
      submit.disabled = false;
    }
  });

  async function newCode() {
    try {
      showError(unlockForm);
      ({ challenge } = await act({ type: "challenge", ruleId: unlocking?.id }));
      unlockDialog.querySelector("#blocking-random-code").textContent = challenge.code;
      value(unlockForm, "unlockCode").value = "";
      if (!unlockDialog.open) unlockDialog.showModal();
      value(unlockForm, "unlockCode").focus();
    } catch (error) {
      say(error.message, true);
    }
  }
  function showUnlockTime() {
    showSeconds(unlockForm, "unlockTime", value(unlockForm, "timedUnlock").checked, MAX_UNLOCK_SECONDS);
  }
  function openUnlock(rule) {
    unlocking = rule;
    unlockDialog.querySelector("h2").textContent = rule ? "Unlock " + rule.name : "Emergency unlock";
    value(unlockForm, "timedUnlock").checked = true;
    paintSeconds(unlockForm, "unlockTime", 60);
    showUnlockTime();
    newCode();
  }
  unlockForm.addEventListener("change", showUnlockTime);
  unlockDialog.querySelector("#blocking-new-code").addEventListener("click", newCode);
  unlockForm.addEventListener("submit", async event => {
    event.preventDefault();
    const submit = event.submitter;
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const seconds = value(unlockForm, "timedUnlock").checked ? secondsValue(unlockForm, "unlockTime") : null;
      await act({ type: "unlock", id: challenge.id, ruleId: unlocking?.id,
        code: value(unlockForm, "unlockCode").value, seconds });
      unlockDialog.close();
      say(unlocking ? unlocking.name + " unlocked." : "Editing unlocked in this browser.");
    } catch (error) {
      showError(unlockForm, error.message);
    } finally {
      submit.disabled = false;
    }
  });
  get("unlock").addEventListener("click", () => openUnlock());
  async function relock(rule) {
    try {
      await act({ type: "relock", ruleId: rule?.id });
      say(rule ? rule.name + " re-locked." : "Editing locks restored.");
    } catch (error) {
      say(error.message, true);
    }
  }
  get("relock").addEventListener("click", () => relock());
  get("stop-chime").addEventListener("click", async () => {
    try { await act({ type: "stop-chime" }); }
    catch (error) { say(error.message, true); }
  });
  get("add").addEventListener("click", () => openEditor());

  options.addEventListener("change", () => {
    showLock(options);
    showEditingPolicy();
    showAlertFields(options);
    value(options, "preset").disabled = value(options, "syncAppearance").checked;
  });
  optionsSave.onSubmit(async () => {
    try {
      await act({ type: "options", options: optionsFrom(options), revision: data.revision });
      optionsNote.textContent = "Blocking settings saved.";
      return true;
    } catch (error) {
      optionsNote.textContent = error.message;
      return false;
    }
  });
  get("preview-options").addEventListener("click", () => showPreview({ name: "Social feeds", options: optionsFrom(options) }));
  appearanceUpdates().addEventListener("message", getPresets);
  getPresets();
  setInterval(refresh, 2000);
  return {
    show: refresh,
    hide() {
      for (const panel of options.querySelectorAll(".blocking-options-panel[open]")) panel.open = false;
    },
  };
}
