import { byId, element, symbol } from "./view.js";
import { scheduleSlots } from "./schedule.js";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const scheduleWindows = byId("schedule-windows");
function slotRow({ day, start, end }) {
  const slot = element("div", "schedule-slot");
  const weekday = element("select");
  weekday.setAttribute("aria-label", "Start day");
  [1, 2, 3, 4, 5, 6, 0].forEach(index => weekday.add(new Option(days[index], index)));
  weekday.value = day;
  const time = (label, value) => {
    const input = element("input");
    input.type = "time";
    input.required = true;
    input.value = value;
    const field = element("label", "", label);
    field.append(input);
    return field;
  };
  const remove = element("button", "button subtle small", "Remove");
  remove.type = "button";
  remove.setAttribute("aria-label", "Remove this tracking window");
  remove.addEventListener("click", () => slot.remove());
  slot.append(weekday, time("Start", start), time("End", end), remove);
  return slot;
}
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

export function bindReportingSettings(apply, settingsSave) {
  const track = name => settingsSave.track(byId(name + "-form"), byId(name + "-feedback"));
  const scheduleSave = track("schedule");
  const reminderSave = track("reminder");
  const goalsSave = track("goals");
  const categorySave = track("category");
  for (const name of ["schedule", "reminder"]) {
    byId(name + "-enabled").addEventListener("change", () => revealFields(name));
  }
  byId("add-schedule-window").addEventListener("click", () => {
    if (scheduleWindows.children.length >= 70) return savingFeedback("schedule")("Keep up to 70 time windows.", true);
    const row = slotRow({ day: 1, start: "09:00", end: "17:00" });
    scheduleWindows.append(row);
    row.querySelector("select").focus();
  });
  scheduleSave.onSubmit(() => {
    const windows = [...scheduleWindows.children].map(row => {
      const [start, end] = row.querySelectorAll("input");
      return { day: Number(row.querySelector("select").value), start: start.value, end: end.value };
    });
    const schedule = { windows };
    return apply({ schedule: byId("schedule-enabled").checked ? schedule : null }, "Schedule saved.", savingFeedback("schedule"));
  });
  reminderSave.onSubmit(() => {
    const reminder = { days: byId("reminder-days").valueAsNumber, time: byId("reminder-time").value };
    return apply({ backupReminder: byId("reminder-enabled").checked ? reminder : null }, "Reminder saved.", savingFeedback("reminder"));
  });
  goalsSave.onSubmit(() =>
    apply({
      dailyGoal: byId("daily-goal").valueAsNumber,
      weeklyGoal: byId("weekly-goal").valueAsNumber,
      goalShortIdle: byId("goal-short-idle").checked,
    }, "Work goals saved.", savingFeedback("goals")));
  byId("combined-toggle").addEventListener("change", () => {
    apply({ combinedTotal: byId("combined-toggle").checked }, "Display preference saved.");
  });
  categorySave.onSubmit(async () => {
    const site = byId("category-site");
    const name = byId("category-name");
    if (!await apply({ setCategory: { site: site.value, name: name.value } }, "Category saved.", savingFeedback("category"))) return false;
    site.value = name.value = "";
    return true;
  });

  let lastSettings;
  return settings => {
    const { categories, combinedTotal, schedule, dailyGoal, weeklyGoal, backupReminder } = settings;
    if (!lastSettings || JSON.stringify(lastSettings.schedule) !== JSON.stringify(schedule)) {
      scheduleSave.paint(() => {
        byId("schedule-enabled").checked = Boolean(schedule);
        const slots = schedule ? scheduleSlots(schedule) : defaultDays.map(day => ({ day, start: "09:00", end: "17:00" }));
        scheduleWindows.replaceChildren(...slots.map(slotRow));
        revealFields("schedule");
      });
    }
    if (!lastSettings || lastSettings.backupReminder?.days !== backupReminder?.days
      || lastSettings.backupReminder?.time !== backupReminder?.time) {
      reminderSave.paint(() => {
        byId("reminder-enabled").checked = Boolean(backupReminder);
        byId("reminder-days").value = backupReminder?.days ?? 7;
        byId("reminder-time").value = backupReminder?.time ?? "09:00";
        revealFields("reminder");
      });
    }
    if (lastSettings?.dailyGoal !== dailyGoal || lastSettings?.weeklyGoal !== weeklyGoal
        || lastSettings?.goalShortIdle !== settings.goalShortIdle) {
      goalsSave.paint(() => {
        byId("daily-goal").value = dailyGoal;
        byId("weekly-goal").value = weeklyGoal;
        byId("goal-short-idle").checked = settings.goalShortIdle;
      });
    }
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
          categorySave.paint(() => {
            byId("category-site").value = site;
            byId("category-name").value = name;
          });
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
