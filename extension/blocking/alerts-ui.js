import { chimeNames, DEFAULT_CHIME_VOLUME, MAX_ALERT_SECONDS, MAX_CHIME_VOLUME } from "./alert-options.js";
import { playChimeSound } from "./chime-sounds.js";
import { value } from "./controls.js";

export function secondsFields(name, label, max = MAX_ALERT_SECONDS) {
  return `<fieldset class="blocking-fields" data-seconds="${name}">
    <label>${label}<input name="${name}" type="number" min="1" max="${max}" step="1" required></label>
    <label>Unit<select name="${name}Unit" aria-label="${label} unit"><option value="1">Seconds</option>
    <option value="60">Minutes</option></select></label></fieldset>`;
}

export function secondsValue(form, name) {
  return value(form, name).valueAsNumber * Number(value(form, name + "Unit").value);
}

export function showSeconds(form, name, shown, max = MAX_ALERT_SECONDS) {
  const fields = form.querySelector(`[data-seconds="${name}"]`);
  fields.hidden = fields.disabled = !shown;
  value(form, name).max = String(Math.floor(max / Number(value(form, name + "Unit").value)));
}

export function paintSeconds(form, name, seconds) {
  const unit = seconds % 60 === 0 ? 60 : 1;
  value(form, name + "Unit").value = unit;
  value(form, name).value = seconds / unit;
}

export const alertFields = `
  <details class="card settings-card blocking-options-panel" aria-labelledby="blocking-notice-heading">
    <summary><h2 id="blocking-notice-heading">Advance notices</h2></summary>
    <div class="blocking-form">
      <p class="form-help">Show notices over matching websites. Launch limits can warn when the next launch would start a block.</p>
      <label class="check-label"><input type="checkbox" name="noticeWarning"> Warn before blocking</label>
      ${secondsFields("warningLead", "Warning lead time")}
      <label class="check-label"><input type="checkbox" name="noticeCountdown"> Show a countdown before blocking</label>
      ${secondsFields("countdownLead", "Countdown starts with")}
      <div class="blocking-fields">
        <label>Display<select name="noticePresentation"><option value="corner">Floating in a corner</option>
          <option value="modal">Cover the page until dismissed</option></select></label>
        <label id="blocking-notice-corner">Corner<select name="noticeCorner">
          <option value="top-left">Top left</option><option value="top-right">Top right</option>
          <option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option>
        </select></label>
      </div>
      <label>Dismiss notice<select name="noticeDismissal"><option value="button">Click OK</option>
        <option value="automatic">Fade away automatically</option></select></label>
      ${secondsFields("noticeDelay", "Fade away after")}
      <label class="check-label"><input type="checkbox" name="noticeAppearance"> Follow main appearance for notices</label>
    </div>
  </details>
  <details class="card settings-card blocking-options-panel" aria-labelledby="blocking-chime-heading">
    <summary><h2 id="blocking-chime-heading">Block-end chime</h2></summary>
    <div class="blocking-form">
      <label class="check-label"><input type="checkbox" name="chimeEnabled"> Play a chime when a block ends</label>
      <p class="form-help">Individual blockers can override this switch and use the sound and repeat settings below.</p>
      <div class="blocking-fields">
        <label>Sound<select name="chimeSound">${Object.entries(chimeNames).map(([id, name]) => `<option value="${id}">${name}</option>`).join("")}</select></label>
        <label>Repeat<select name="chimeRepeat"><option value="count">Set number of plays</option>
          <option value="duration">Set duration</option><option value="until-dismissed">Until dismissed</option></select></label>
      </div>
      <div class="range-control">
        <label for="blocking-chime-volume">Chime volume</label>
        <output id="blocking-chime-volume-value" for="blocking-chime-volume" aria-hidden="true"></output>
        <input type="range" name="chimeVolume" id="blocking-chime-volume" min="0" max="${MAX_CHIME_VOLUME}" step="1" value="${DEFAULT_CHIME_VOLUME}">
      </div>
      <label id="blocking-chime-count">Number of plays<input name="chimeCount" type="number" min="1" max="100" step="1" required></label>
      ${secondsFields("chimeTime", "Repeat for")}
      <label class="check-label"><input type="checkbox" name="chimeNotice"> Show a pop-up when the chime plays</label>
      <label id="blocking-chime-dismissal">Dismiss pop-up<select name="chimeDismissal"><option value="button">Click OK</option>
        <option value="automatic">Fade away automatically</option></select></label>
      ${secondsFields("chimeDelay", "Fade away after")}
      <button class="button secondary small" id="blocking-chime-preview" type="button">Preview chime</button>
    </div>
  </details>`;

function showChimeVolume(form) {
  const slider = value(form, "chimeVolume");
  const percent = slider.value + "%";
  form.querySelector("#blocking-chime-volume-value").value = percent;
  slider.setAttribute("aria-valuetext", percent);
}

export function readAlertFields(form) {
  return {
    notice: {
      warning: value(form, "noticeWarning").checked, warningSeconds: secondsValue(form, "warningLead"),
      countdown: value(form, "noticeCountdown").checked, countdownSeconds: secondsValue(form, "countdownLead"),
      presentation: value(form, "noticePresentation").value, corner: value(form, "noticeCorner").value,
      dismissal: value(form, "noticeDismissal").value, dismissSeconds: secondsValue(form, "noticeDelay"),
      syncAppearance: value(form, "noticeAppearance").checked,
    },
    chime: { enabled: value(form, "chimeEnabled").checked, sound: value(form, "chimeSound").value,
      volume: value(form, "chimeVolume").valueAsNumber,
      repeat: value(form, "chimeRepeat").value, count: value(form, "chimeCount").valueAsNumber, seconds: secondsValue(form, "chimeTime"),
      showNotice: value(form, "chimeNotice").checked, dismissal: value(form, "chimeDismissal").value,
      dismissSeconds: secondsValue(form, "chimeDelay") },
  };
}

export function paintAlertFields(form, { notice, chime }) {
  value(form, "noticeWarning").checked = notice.warning;
  value(form, "noticeCountdown").checked = notice.countdown;
  value(form, "noticePresentation").value = notice.presentation;
  value(form, "noticeCorner").value = notice.corner;
  value(form, "noticeDismissal").value = notice.dismissal;
  value(form, "noticeAppearance").checked = notice.syncAppearance;
  paintSeconds(form, "warningLead", notice.warningSeconds);
  paintSeconds(form, "countdownLead", notice.countdownSeconds);
  paintSeconds(form, "noticeDelay", notice.dismissSeconds);
  value(form, "chimeEnabled").checked = chime.enabled;
  value(form, "chimeSound").value = chime.sound;
  value(form, "chimeVolume").value = chime.volume ?? DEFAULT_CHIME_VOLUME;
  showChimeVolume(form);
  value(form, "chimeRepeat").value = chime.repeat;
  value(form, "chimeCount").value = chime.count;
  paintSeconds(form, "chimeTime", chime.seconds);
  value(form, "chimeNotice").checked = chime.showNotice;
  value(form, "chimeDismissal").value = chime.dismissal;
  paintSeconds(form, "chimeDelay", chime.dismissSeconds);
}

export function showAlertFields(form) {
  showSeconds(form, "warningLead", value(form, "noticeWarning").checked);
  showSeconds(form, "countdownLead", value(form, "noticeCountdown").checked);
  showSeconds(form, "noticeDelay", value(form, "noticeDismissal").value === "automatic");
  form.querySelector("#blocking-notice-corner").hidden = value(form, "noticePresentation").value === "modal";
  const repeat = value(form, "chimeRepeat").value;
  form.querySelector("#blocking-chime-count").hidden = value(form, "chimeCount").disabled = repeat !== "count";
  showSeconds(form, "chimeTime", repeat === "duration");
  const chimeNotice = value(form, "chimeNotice").checked;
  form.querySelector("#blocking-chime-dismissal").hidden = value(form, "chimeDismissal").disabled = !chimeNotice;
  showSeconds(form, "chimeDelay", chimeNotice && value(form, "chimeDismissal").value === "automatic");
}

export function bindChimePreview(form, feedback) {
  let stop;
  const volume = value(form, "chimeVolume");
  volume.addEventListener("input", () => showChimeVolume(form));
  form.querySelector("#blocking-chime-preview").addEventListener("click", async event => {
    const control = event.currentTarget;
    control.disabled = true;
    try {
      stop?.();
      stop = await playChimeSound(value(form, "chimeSound").value, volume.valueAsNumber);
    } catch (error) {
      feedback(error.message, true);
    } finally {
      control.disabled = false;
    }
  });
}
