# Five-Minute Web Timer

The timer credits the active website in the focused Chrome window for up to five minutes after your last keyboard or mouse input. It pauses when Chrome reports that you’re idle and resumes on input. Focus loss and screen lock pause the timer as soon as Chrome reports them.

## Install in desktop Chrome

1. Extract the ZIP to a folder you intend to keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the `five-minute-web-timer` folder containing `manifest.json`.
4. Open the extension from Chrome’s Extensions menu. Pin it for quick access.

The toolbar popup shows today’s time and the current tracking status. **Open dashboard** displays the totals by site and the timeline for the selected day. **Export CSV** saves that day’s sessions with UTC timestamps and durations in seconds.

## Verify the cutoff

On an ordinary website, click the page once and leave the browser focused, awake, and unlocked for seven minutes without input. The dashboard should show a session of about five minutes. Chrome supplies the desktop’s idle signal to the extension, so detection can vary slightly. A new session starts when you provide input again.

## Data and timing

The extension stores website hostnames and session timestamps locally in your Chrome profile. It uses Chrome’s tabs permission to identify the open site. It starts collecting new sessions once loaded. Removing the extension deletes its local records.

The tracker saves a checkpoint about every 30 seconds and measures the elapsed time between checkpoints. When Chrome restarts or the next event arrives after more than six unobserved minutes, the tracker keeps the last saved total and starts a new session. An abrupt browser close can lose the time after the last checkpoint.
