import { duration, element } from "../view.js";
import { mayConfirmCodeLength, needsCode, needsWait, waitUntil } from "./code-length.js";
import { MAX_CODE_LENGTH } from "./rules.js";

export function bindCodeLength({ button, status, act, say }) {
  const dialog = element("dialog", "blocking-dialog");
  dialog.setAttribute("aria-labelledby", "code-length-title");
  dialog.innerHTML = `
    <form class="blocking-form">
      <h2 id="code-length-title">Change emergency code length</h2>
      <p class="field-help" id="code-length-help"></p>
      <label id="code-length-field">New length (characters)
        <input name="length" type="number" min="4" max="${MAX_CODE_LENGTH}" step="1" required>
      </label>
      <p id="code-length-review" hidden></p>
      <div id="code-length-current-code" hidden>
        <code class="blocking-code" id="code-length-challenge"></code>
        <label>Current emergency code
          <input name="code" type="text" maxlength="${MAX_CODE_LENGTH}" spellcheck="false" autocomplete="off"
            autocapitalize="characters" aria-describedby="code-length-challenge">
        </label>
        <button class="button secondary small" type="button" id="code-length-renew">New current code</button>
      </div>
      <p id="code-length-error" class="alert" role="alert" hidden></p>
      <div class="blocking-actions">
        <button type="button" class="button subtle" id="code-length-close">Close</button>
        <button type="button" class="button secondary" id="code-length-back" hidden>Change number</button>
        <button type="submit" class="button primary" id="code-length-confirm">Continue</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const get = id => dialog.querySelector("#code-length-" + id);
  const form = dialog.querySelector("form");
  const length = form.elements.namedItem("length");
  const code = form.elements.namedItem("code");
  const submit = get("confirm");
  let data;
  let gate = "closed";
  let change;
  let pending = false;
  let timer;

  function error(message = "") {
    get("error").textContent = message;
    get("error").hidden = !message;
  }

  function paint() {
    if (!data) return;
    button.disabled = gate === "closed";
    status.textContent = data.options.codeLength + " characters"
      + (gate === "closed" ? " · Use Emergency unlock to change the length now." : " per emergency code.");
    if (!dialog.open) return;
    const at = Date.now();
    const policy = data.options.codeLengthPolicy;
    get("field").hidden = length.disabled = Boolean(change);
    get("review").hidden = get("back").hidden = !change;
    get("review").textContent = change ? `New code length · ${change.length} characters` : "";
    const showCode = Boolean(change && needsCode(gate));
    get("current-code").hidden = code.disabled = !showCode;
    const activeCode = showCode && change.challenge?.expires > at ? change.challenge.code : "";
    get("challenge").hidden = !activeCode;
    get("challenge").textContent = activeCode;
    code.disabled = !activeCode;
    get("renew").disabled = pending;
    get("back").disabled = pending;
    get("close").disabled = pending;
    submit.textContent = change ? "Confirm" : "Continue";
    submit.disabled = pending || (change
      ? !mayConfirmCodeLength(gate, change, policy, code.value, at) : gate === "closed");
    let help = "Choose a length from 4 to " + MAX_CODE_LENGTH + " characters.";
    if (gate === "closed") help = "Changing the length is locked right now. Use Emergency unlock or wait for the block to end.";
    else if (change && needsWait(gate) && waitUntil(change, policy) > at) {
      const left = duration(Math.ceil((waitUntil(change, policy) - at) / 1000) * 1000, true);
      help = "Confirm in " + left + (gate === "either" ? " or enter the code below to confirm now." : ".");
    } else if (change && showCode && gate === "code") {
      help = activeCode ? "Enter the code below. It uses your current code length." : "Request a new current code to continue.";
    } else if (change) help = "Confirm to use this length for future emergency codes.";
    if (get("help").textContent !== help) get("help").textContent = help;
  }

  async function run(action) {
    if (pending) return;
    pending = true;
    error();
    paint();
    try {
      const result = await act(action);
      if (Object.hasOwn(result, "change")) {
        change = result.change;
        gate = result.gate;
        code.value = "";
      }
      return result;
    } catch (reason) {
      error(reason.message);
    } finally {
      pending = false;
      paint();
    }
  }

  button.addEventListener("click", async () => {
    change = undefined;
    length.value = data.options.codeLength;
    dialog.showModal();
    paint();
    timer = setInterval(paint, 500);
    await run({ type: "code-length-details" });
  });
  dialog.addEventListener("cancel", event => {
    if (pending) event.preventDefault();
  });
  dialog.addEventListener("close", () => clearInterval(timer));
  get("close").addEventListener("click", () => dialog.close());
  get("back").addEventListener("click", async () => {
    const value = change.length;
    if (await run({ type: "code-length-cancel", id: change.id })) {
      length.value = value;
      length.focus();
    }
  });
  get("renew").addEventListener("click", async () => {
    if (await run({ type: "code-length-new-code", id: change.id })) code.focus();
  });
  code.addEventListener("input", paint);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!change) {
      if (await run({ type: "code-length-start", length: length.valueAsNumber })) {
        if (!code.disabled) code.focus();
        else (submit.disabled ? get("close") : submit).focus();
      }
    } else if (await run({ type: "code-length-confirm", id: change.id, code: code.value })) {
      dialog.close();
      say("Emergency code length saved.");
    }
  });

  return snapshot => {
    data = snapshot;
    gate = snapshot.codeLengthGate;
    paint();
  };
}
