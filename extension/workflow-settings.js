import { names } from "./organize.js";
import { hostFromInput } from "./preferences.js";
import { syncEndpoint, syncOrigin } from "./sync.js";
import { byId, element, send } from "./view.js";

export function feedback(id, message, error = false) {
  const note = byId(id);
  note.textContent = message;
  note.classList.toggle("is-error", error);
}

function action(label, run, disabled = false) {
  const button = element("button", "button subtle small", label);
  button.type = "button";
  button.disabled = disabled;
  button.addEventListener("click", run);
  return button;
}

function item(label, controls) {
  const row = element("li");
  const buttons = element("span", "input-actions");
  buttons.append(...controls);
  row.append(element("span", "", label), buttons);
  return row;
}

export function bindWorkflowSettings(apply, reload, settingsSave) {
  let settings;
  let editingRule = -1;
  let settingSync;
  const ruleFields = ["host", "path", "title", "purpose", "category", "project", "tags"];
  const listData = {};
  const value = id => byId(id).value.trim();
  const track = name => settingsSave.track(byId(name + "-form"), byId(name + "-feedback"));
  const ruleSave = track("rules");
  const breakTierSave = track("break-tier");
  const scopedGoalSave = track("scoped-goal");
  const syncSave = track("sync");

  function change(key, next, target, message) {
    return apply({ [key]: next, expected: { key, value: settings[key] } }, message,
      (text, error) => feedback(target, text, error));
  }

  function resetRule() {
    editingRule = -1;
    ruleSave.paint(() => {
      for (const field of ruleFields) byId("rule-" + field).value = "";
      byId("rule-save").textContent = "Add rule";
      byId("rule-cancel").hidden = true;
    });
  }

  byId("rule-cancel").addEventListener("click", resetRule);
  ruleSave.onSubmit(async () => {
    const entered = value("rule-host");
    const rule = {
      site: hostFromInput(entered), path: value("rule-path"), title: value("rule-title"),
      purpose: value("rule-purpose"),
      category: value("rule-category"), project: value("rule-project"), tags: names(value("rule-tags")),
    };
    if ((entered && !rule.site) || (!rule.site && !rule.path && !rule.title) ||
        (!rule.purpose && !rule.category && !rule.project && !rule.tags.length)) {
      return feedback("rules-feedback", "Enter a valid condition and choose a purpose, category, project, or tag.", true);
    }
    if (settings.rules.length >= 100 && editingRule < 0) return feedback("rules-feedback", "Keep up to 100 rules.", true);
    const next = [...settings.rules];
    if (editingRule < 0) next.push(rule);
    else next[editingRule] = rule;
    if (!await change("rules", next, "rules-feedback", "Rule saved.")) return false;
    resetRule();
    return true;
  });

  breakTierSave.onSubmit(async () => {
    const tier = { name: value("break-tier-name"), minutes: byId("break-tier-minutes").valueAsNumber };
    if (!tier.name) return feedback("break-tier-feedback", "Enter a break name.", true);
    if (!await change("breakTiers", [...settings.breakTiers, tier], "break-tier-feedback", "Break type saved.")) return false;
    byId("break-tier-form").reset();
    return true;
  });

  byId("title-privacy-form").addEventListener("submit", async event => {
    event.preventDefault();
    const site = hostFromInput(value("title-privacy-host"));
    if (!site) return feedback("title-privacy-feedback", "Enter a website such as example.com.", true);
    if (await change("titlePrivacy", [...settings.titlePrivacy, site], "title-privacy-feedback", "Website saved.")) {
      byId("title-privacy-host").value = "";
    }
  });

  byId("goal-period").addEventListener("change", () => {
    byId("goal-minutes").max = byId("goal-period").value === "week" ? 10080 : 1440;
  });
  byId("goal-scope").addEventListener("change", () => {
    const name = byId("goal-name");
    const website = byId("goal-scope").value === "site";
    name.placeholder = website ? "example.com" : "Research";
    if (website) name.removeAttribute("list");
    else name.setAttribute("list", "category-names");
  });
  scopedGoalSave.onSubmit(async () => {
    const scope = value("goal-scope");
    const goal = {
      scope, name: scope === "site" ? hostFromInput(value("goal-name")) : value("goal-name").slice(0, 64),
      period: value("goal-period"), minutes: byId("goal-minutes").valueAsNumber,
      limit: byId("goal-limit").checked, remind: byId("goal-remind").checked,
    };
    if (!goal.name) return feedback("scoped-goal-feedback", "Enter the website or category name.", true);
    const same = item => item.scope === goal.scope && item.period === goal.period && item.name.toLowerCase() === goal.name.toLowerCase();
    try {
      if (goal.remind && !await chrome.permissions.request({ permissions: ["notifications"] })) {
        return feedback("scoped-goal-feedback", "Allow notifications or turn off the reminder.", true);
      }
      const next = [...settings.scopedGoals.filter(item => !same(item)), goal];
      if (next.length > 50) return feedback("scoped-goal-feedback", "Keep up to 50 goals.", true);
      return await change("scopedGoals", next, "scoped-goal-feedback", "Goal saved.");
    } catch (error) {
      feedback("scoped-goal-feedback", error.message, true);
    }
  });

  byId("desktop-enabled").addEventListener("change", async event => {
    const input = event.target;
    input.disabled = true;
    try {
      if (input.checked && !await chrome.permissions.request({ permissions: ["nativeMessaging"] })) {
        return feedback("desktop-feedback", "Allow desktop companion access to turn tracking on.", true);
      }
      const enabled = input.checked;
      if (await apply({ desktopEnabled: enabled }) && !enabled) feedback("desktop-feedback", "");
    } catch (error) {
      feedback("desktop-feedback", error.message, true);
    } finally {
      input.checked = settings.desktopEnabled;
      input.disabled = false;
    }
  });

  function showSync(sync, updateFields = false) {
    if (updateFields) {
      syncSave.paint(() => {
        byId("sync-url").value = sync.endpoint ?? "";
        byId("sync-token").value = "";
        byId("sync-token").placeholder = sync.endpoint ? "Saved token" : "";
        byId("sync-auto").checked = Boolean(sync.auto);
        byId("sync-titles").checked = Boolean(sync.titles);
      });
    }
    byId("sync-now").disabled = byId("sync-disable").disabled = settingSync || !sync.endpoint;
    if (sync.error) feedback("sync-feedback", sync.error, true);
    else if (sync.lastSync) feedback("sync-feedback", "Last sync " + new Date(sync.lastSync).toLocaleString());
    else feedback("sync-feedback", sync.endpoint ? "Server saved." : "");
  }

  syncSave.onSubmit(async () => {
    if (settingSync) return false;
    settingSync = true;
    try {
      const endpoint = syncEndpoint(value("sync-url"));
      const granted = await chrome.permissions.request({ origins: [syncOrigin(endpoint)] });
      if (!granted) throw new Error("Allow access to the sync server to connect.");
      const { sync } = await send("sync-settings", { settings: {
        endpoint, token: value("sync-token"), auto: byId("sync-auto").checked, titles: byId("sync-titles").checked,
      } });
      settingSync = false;
      showSync(sync, true);
      return true;
    } catch (error) {
      feedback("sync-feedback", error.message, true);
    } finally {
      settingSync = false;
    }
  });

  for (const [id, type] of [["sync-now", "sync-now"], ["sync-disable", "sync-settings"]]) {
    byId(id).addEventListener("click", async () => {
      if (settingSync) return;
      settingSync = true;
      byId("sync-now").disabled = byId("sync-disable").disabled = true;
      feedback("sync-feedback", type === "sync-now" ? "Syncing history…" : "Disconnecting…");
      try {
        const result = await send(type, { settings: { disabled: true } });
        settingSync = false;
        showSync(result.sync, id === "sync-disable");
        if (id === "sync-now") {
          const conflicts = result.conflicts ? ` · ${result.conflicts} overlapping corrections skipped` : "";
          feedback("sync-feedback", `Synced · ${result.added} new sessions · ${result.extended} updated${conflicts}`);
          await reload();
        }
      } catch (error) {
        byId("sync-now").disabled = byId("sync-disable").disabled = false;
        feedback("sync-feedback", error.message, true);
      } finally {
        settingSync = false;
      }
    });
  }
  send("sync-status").then(({ sync }) => showSync(sync, true))
    .catch(error => feedback("sync-feedback", error.message, true));

  function list(key, id, renderRow) {
    const data = settings[key];
    const next = JSON.stringify(data);
    if (listData[key] === next) return;
    listData[key] = next;
    byId(id).replaceChildren(...data.map(renderRow));
  }

  return next => {
    settings = next;
    if (!byId("desktop-enabled").disabled) byId("desktop-enabled").checked = settings.desktopEnabled;
    list("breakTiers", "break-tiers", (tier, index) =>
      item(`${tier.name} · ${tier.minutes} min and up`, [action("Remove", () => change("breakTiers",
        settings.breakTiers.filter((_, i) => i !== index), "break-tier-feedback", "Break type removed."))]));
    list("titlePrivacy", "title-privacy-list", site => item(site, [action("Remove", () => change("titlePrivacy",
      settings.titlePrivacy.filter(item => item !== site), "title-privacy-feedback", "Website removed."))]));
    list("scopedGoals", "scoped-goals", (goal, index) => item(
      `${goal.name} · ${goal.minutes} min per ${goal.period} · ${goal.limit ? "limit" : "target"}${goal.remind ? " · alert" : ""}`,
      [action("Remove", () => change("scopedGoals",
        settings.scopedGoals.filter((_, i) => i !== index), "scoped-goal-feedback", "Goal removed."))]));
    if (listData.rules !== undefined && listData.rules !== JSON.stringify(settings.rules) && editingRule >= 0) resetRule();
    list("rules", "rules-list", (rule, index) => {
      const conditions = [rule.site, rule.path && `path: ${rule.path}`, rule.title && `title: ${rule.title}`].filter(Boolean);
      const purpose = rule.purpose === "personal" ? "Personal" : rule.purpose === "work" ? "Work" : "";
      const outputs = [purpose, rule.category, rule.project, ...rule.tags].filter(Boolean);
      const move = async amount => {
        const items = [...settings.rules];
        [items[index + amount], items[index]] = [items[index], items[index + amount]];
        await change("rules", items, "rules-feedback", "Rule order saved.");
      };
      return item(`${conditions.join(" · ")} → ${outputs.join(", ")}`, [
        action("Edit", () => {
          editingRule = index;
          ruleSave.paint(() => {
            for (const key of ruleFields) {
              const value = rule[key === "host" ? "site" : key];
              byId("rule-" + key).value = Array.isArray(value) ? value.join(", ") : value;
            }
            byId("rule-save").textContent = "Update rule";
            byId("rule-cancel").hidden = false;
          });
          byId("rule-host").focus();
        }),
        action("Earlier", () => move(-1), index === 0),
        action("Later", () => move(1), index === settings.rules.length - 1),
        action("Remove", () => change("rules", settings.rules.filter((_, i) => i !== index), "rules-feedback", "Rule removed.")),
      ]);
    });
  };
}
