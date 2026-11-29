import { byId, element, symbol } from "./view.js";

const weekdays = [...byId("schedule-fields").querySelectorAll('input[type="checkbox"]')];
const defaultDays = [1, 2, 3, 4, 5];

function revealFields(name) {
  const fields = byId(name + "-fields");
  fields.hidden = fields.disabled = !byId(name + "-enabled").checked;
}

function savingFeedback(name) {
  return (message, error = false) => {
    const note = byId(name + "-feedback");
    note.textContent = message;
    note.classList.toggle("is-error", error);
  };
}

export function bindReportingSettings(apply) {
  for (const name of ["schedule", "reminder"]) {
    byId(name + "-enabled").addEventListener("change", () => revealFields(name));
  }
  byId("schedule-form").addEventListener("submit", event => {
    event.preventDefault();
    const schedule = {
      days: weekdays.filter(input => input.checked).map(input => Number(input.value)),
      start: byId("schedule-start").value,
      end: byId("schedule-end").value,
    };
    apply({ schedule: byId("schedule-enabled").checked ? schedule : null }, "Schedule saved.", savingFeedback("schedule"));
  });
  byId("reminder-form").addEventListener("submit", event => {
    event.preventDefault();
    const reminder = { days: byId("reminder-days").valueAsNumber, time: byId("reminder-time").value };
    apply({ backupReminder: byId("reminder-enabled").checked ? reminder : null }, "Reminder saved.", savingFeedback("reminder"));
  });
  byId("goals-form").addEventListener("submit", event => {
    event.preventDefault();
    apply({
      dailyGoal: byId("daily-goal").valueAsNumber,
      weeklyGoal: byId("weekly-goal").valueAsNumber,
    }, "Work goals saved.", savingFeedback("goals"));
  });
  byId("combined-toggle").addEventListener("change", () => {
    apply({ combinedTotal: byId("combined-toggle").checked }, "Display preference saved.");
  });
  byId("category-form").addEventListener("submit", async event => {
    event.preventDefault();
    const site = byId("category-site");
    const name = byId("category-name");
    if (await apply({ setCategory: { site: site.value, name: name.value } }, "Category saved.", savingFeedback("category"))) {
      site.value = name.value = "";
    }
  });

  let lastSettings;
  return settings => {
    const { categories, combinedTotal, schedule, dailyGoal, weeklyGoal, backupReminder } = settings;
    if (!lastSettings || JSON.stringify(lastSettings.schedule) !== JSON.stringify(schedule)) {
      byId("schedule-enabled").checked = Boolean(schedule);
      byId("schedule-start").value = schedule?.start ?? "09:00";
      byId("schedule-end").value = schedule?.end ?? "17:00";
      for (const day of weekdays) day.checked = (schedule?.days ?? defaultDays).includes(Number(day.value));
      revealFields("schedule");
    }
    if (!lastSettings || lastSettings.backupReminder?.days !== backupReminder?.days
      || lastSettings.backupReminder?.time !== backupReminder?.time) {
      byId("reminder-enabled").checked = Boolean(backupReminder);
      byId("reminder-days").value = backupReminder?.days ?? 7;
      byId("reminder-time").value = backupReminder?.time ?? "09:00";
      revealFields("reminder");
    }
    if (lastSettings?.dailyGoal !== dailyGoal) byId("daily-goal").value = dailyGoal;
    if (lastSettings?.weeklyGoal !== weeklyGoal) byId("weekly-goal").value = weeklyGoal;
    byId("combined-toggle").checked = combinedTotal;

    if (JSON.stringify(lastSettings?.categories) !== JSON.stringify(categories)) {
      const names = new Set(["Research", "Prospecting", "Administration", "Personal", ...categories.map(rule => rule.name)]);
      byId("category-names").replaceChildren(...[...names].sort().map(name => new Option(name, name)));
      const rows = [...categories].sort((a, b) => a.site.localeCompare(b.site)).map(({ site, name }) => {
        const item = element("li");
        const edit = element("button", "text-link rule-site", site);
        edit.type = "button";
        edit.title = site;
        edit.setAttribute("aria-label", "Edit category for " + site);
        edit.addEventListener("click", () => {
          byId("category-site").value = site;
          byId("category-name").value = name;
          byId("category-name").focus();
        });
        const remove = element("button", "icon-button subtle");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove category for " + site);
        remove.append(symbol("close"));
        remove.addEventListener("click", () =>
          apply({ removeCategory: site }, "Category rule removed.", savingFeedback("category")));
        item.append(edit, element("span", "category-tag", name), remove);
        return item;
      });
      byId("category-rules").replaceChildren(...rows);
    }
    lastSettings = settings;
  };
}
