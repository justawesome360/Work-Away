import { currencyDigits, paymentRecord } from "./accounting.js";
import { localDay } from "./tracking.js";
import { rangeLabel } from "./view.js";

export function bindPayments(root, save, announce) {
  const dialog = document.createElement("dialog");
  dialog.id = "payment-dialog";
  dialog.setAttribute("aria-labelledby", "payment-heading");
  dialog.innerHTML = `
    <form>
      <header class="card-header">
        <div><h2 id="payment-heading">Record payment</h2><p id="payment-period"></p></div>
      </header>
      <p class="field-help" id="payment-expected"></p>
      <div class="form-fields">
        <label>Gross received <input name="amount" type="number" min="0" max="1000000000000" required></label>
        <label>Payment date <input name="day" type="date" min="0001-01-01" required></label>
      </div>
      <p class="alert" role="alert" hidden></p>
      <footer class="entry-actions">
        <button class="button subtle" id="payment-clear" type="button" hidden>Clear payment</button>
        <button class="button secondary" id="payment-cancel" type="button">Cancel</button>
        <button class="button primary" type="submit">Save payment</button>
      </footer>
    </form>`;
  root.append(dialog);
  const form = dialog.querySelector("form");
  const submit = form.querySelector("[type='submit']");
  const cancel = dialog.querySelector("#payment-cancel");
  const clear = dialog.querySelector("#payment-clear");
  const feedback = dialog.querySelector("[role='alert']");
  const { amount, day } = form.elements;
  let selected;
  let saving = false;

  async function commit(payment) {
    if (saving) return;
    saving = submit.disabled = clear.disabled = cancel.disabled = true;
    feedback.hidden = true;
    try {
      await save(selected, payment);
      dialog.close();
      announce(payment ? "Payment saved." : "Payment cleared.");
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    } finally {
      saving = submit.disabled = clear.disabled = cancel.disabled = false;
    }
  }

  dialog.addEventListener("cancel", event => {
    if (saving) event.preventDefault();
  });
  cancel.addEventListener("click", () => dialog.close());
  clear.addEventListener("click", () => commit(null));
  form.addEventListener("submit", event => {
    event.preventDefault();
    try {
      commit(paymentRecord(day.value, amount.valueAsNumber, selected.pay.currency, localDay()));
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    }
  });

  return function open(sheet) {
    selected = sheet;
    const { period, pay, payment } = sheet;
    const gross = new Intl.NumberFormat(undefined, { style: "currency", currency: pay.currency }).format(period.amount);
    dialog.querySelector("#payment-heading").textContent = payment ? "Edit payment" : "Record payment";
    dialog.querySelector("#payment-period").textContent = rangeLabel(period.from, period.to);
    dialog.querySelector("#payment-expected").textContent = "Submitted gross estimate " + gross + " · " + pay.currency;
    amount.step = String(10 ** -currencyDigits(pay.currency));
    amount.value = payment?.amount ?? "";
    day.max = localDay();
    day.value = payment?.day ?? day.max;
    clear.hidden = !payment;
    feedback.hidden = true;
    dialog.showModal();
    amount.focus();
  };
}
