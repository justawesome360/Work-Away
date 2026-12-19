import { element } from "./view.js";

function values(form) {
  return JSON.stringify([...form.elements]
    .filter(field => field.matches("input, select, textarea"))
    .map(field => ["checkbox", "radio"].includes(field.type) ? field.checked : field.value));
}

export function bindSettingsSaveBar(bar, expand) {
  const actions = bar.querySelector(".input-actions");
  const status = bar.querySelector("[role=status]");
  const updateActions = [];
  let page;

  function update() {
    const pending = updateActions.map(updateAction => updateAction());
    const messages = pending.filter(item => item?.error).map(item => item.error);
    status.hidden = !messages.length;
    const message = messages.join(" ");
    if (status.textContent !== message) status.textContent = message;
    bar.hidden = !pending.some(Boolean);
  }

  return {
    show(panel) {
      page = panel;
      update();
    },
    track(form, feedback) {
      const submit = form.querySelector("button[type=submit]");
      const action = element("button", "button primary small", submit.textContent.trim());
      action.type = "button";
      action.hidden = true;
      actions.append(action);
      let saved = values(form);
      let saving = false;
      let error = "";

      updateActions.push(() => {
        action.hidden = !page?.contains(form) || (!saving && saved === values(form));
        action.disabled = saving || submit.matches(":disabled");
        const label = submit.textContent.trim();
        if (action.textContent !== label) action.textContent = label;
        return action.hidden ? null : { error };
      });
      action.addEventListener("click", () => form.requestSubmit(submit));
      for (const event of ["input", "change", "click"]) {
        form.addEventListener(event, () => {
          if (event !== "click") error = "";
          update();
        });
      }
      form.addEventListener("invalid", event => {
        expand(event.target.closest("[data-page-section]"));
        for (let panel = event.target.closest("details"); panel; panel = panel.parentElement.closest("details")) {
          panel.open = true;
        }
      }, true);

      return {
        paint(render) {
          render();
          saved = values(form);
          error = "";
          update();
        },
        update,
        onSubmit(save) {
          form.addEventListener("submit", async event => {
            event.preventDefault();
            if (saving || submit.matches(":disabled")) return;
            saving = true;
            error = "";
            form.inert = true;
            submit.disabled = true;
            update();
            try {
              if (await save()) saved = values(form);
              else error = feedback.textContent;
            } catch (failure) {
              error = failure.message;
              feedback.textContent = error;
              feedback.classList.add("is-error");
            } finally {
              form.inert = false;
              submit.disabled = saving = false;
              update();
            }
          });
        },
      };
    },
  };
}
