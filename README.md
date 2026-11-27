# Five-Minute Web Timer

A local browser extension that separates active work on websites from short breaks and longer idle time.

## Update in Vivaldi

Extract the ZIP and copy the files inside its `five-minute-web-timer` folder into the **same folder Vivaldi already loaded**. Open `vivaldi://extensions` and click the circular **Reload** arrow on the existing Five-Minute Web Timer card. Using the same folder and extension card carries your history forward.

For a first install, open `vivaldi://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the extracted folder containing `manifest.json`. In Chrome, the Extensions page is at `chrome://extensions`.

## How the timer counts

- **Active work** is time on a website in the focused browser window.
- **Short idle** is the full length of a break shorter than your cutoff. It has its own total.
- **Not working / Idle** records the entire break when it reaches the cutoff. You can review those periods in the timeline and CSV.

At the default five minutes, a three-minute break goes to Short idle and a seven-minute break appears as seven minutes of Not working. A break remains in progress until you return. Then its entire duration is classified and added to the appropriate total. **Settings → Tracking → Idle cutoff** changes the cutoff for the next break. Set it to zero to classify every detected break as Not working.

The browser reports inactivity after about 15 seconds. Once it does, the timer estimates the break from the last input, including those first seconds. Shorter pauses remain in Active work. Switching away from Vivaldi starts a break, even if you continue using another desktop or app. Returning to an active Vivaldi website ends the break. Screen lock also starts a break. If the browser restarts, an unfinished break is closed at its last saved observation so offline time is not guessed.

Entries from version 1 carry forward as Active work because they were saved as single website totals. The new labels apply to newly observed breaks.

## Dashboard and data

Choose Today, 7 days, 30 days, or a custom date range. Click an activity bar or a website to filter the timeline. CSV export follows the date range and any timeline filters. CSV timestamps use UTC.

Settings includes a light, dark, or system theme, excluded domains, and JSON backup and restore. Restore merges sessions by their saved identifiers. Use the toolbar popup or dashboard to pause or resume the tracker.

Website hostnames, timestamps, and preferences are stored in your local browser profile. Removing the extension deletes that profile's records. Fonts are bundled alongside their licenses in `assets`.

## Credits

This was made by ChatGPT (Codex).
