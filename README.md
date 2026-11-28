# Work & Away

A local browser extension that separates active work on websites from short breaks and longer idle time.

## Update in Vivaldi

Extract the ZIP and copy the files inside the `work-and-away` folder into the **same folder Vivaldi already loads**. Open `vivaldi://extensions` and click **Reload** on the existing timer card. The card will show **Work & Away** and use your existing history.

For a first install, open `vivaldi://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the extracted folder containing `manifest.json`. In Chrome, the Extensions page is at `chrome://extensions`.

## How the timer counts

- **Active work** is time on a website in the focused browser window.
- **Short idle** is the full length of a break shorter than your cutoff. It has its own total.
- **Not working / Idle** records the entire break when it reaches the cutoff. You can review those periods in the timeline and CSV.

At the default five minutes, a three-minute break goes to Short idle and a seven-minute break appears as seven minutes of Not working. A break remains in progress until you return. Then its entire duration is classified and added to the appropriate total. **Settings → Tracking → Idle cutoff** changes the cutoff for the next break. Set it to zero to classify every detected break as Not working.

The browser reports inactivity after about 15 seconds. Once it does, the timer estimates the break from the last input, including those first seconds. Shorter pauses remain in Active work. Switching away from Vivaldi starts a break, even if you continue using another desktop or app. Returning to an active Vivaldi website ends the break. Screen lock also starts a break. If the browser restarts, an unfinished break is closed at its last saved observation so offline time is not guessed.

Entries from version 1 carry forward as Active work because they were saved as single website totals. The new labels apply to newly observed breaks.

## Dashboard and data

Choose Today, 7 days, 30 days, or a custom date range. Each checkbox in the activity chart controls one series. Click an activity bar or a website to filter the timeline. CSV export follows the date range and any timeline filters. CSV timestamps use UTC.

Use **Show dashboard** at the top of the toolbar popup. The popup also shows activity and top sites for today or the past seven days and provides shortcuts to the timeline and settings.

In **Settings → Appearance**, each vibrant or pastel preset sets both accents to the selected color. Short idle uses the color two positions to the right, and Long idle uses the color three positions to the right, wrapping from purple to red. You can also set those colors individually. **Accent 2** controls secondary buttons, settings icons, borders, and appearance controls. Choose Light, Dark, or Match device to set the sidebar and other interface surfaces.

Under **Dashboard background**, choose **Solid color** to pick a preset, use a custom color, or follow the theme color. The background and accent preset lists use the same names. Switch to **Image** to upload a photo, adjust its blur and overlay, and choose whether it appears in the toolbar popup. Switching between solid color and image keeps both choices in your browser profile.

Under **Dashboard panels**, choose a panel color or use the theme color, then adjust transparency and blur. Set panel transparency to 0% for fully opaque panels. Turn on **Glass finish** to choose Glossy, Aero, Water, Crystal, Space, or Aurora, or upload a custom texture. Use **Glass color** to tint the finish and **Use original color** to restore its original look. Glass transparency fades the finish from its selected intensity at 0% to invisible at 100%. Saturation ranges from grayscale at 0% to extra color at 200% for colored or tinted finishes. Glass textures are stored locally in the browser profile.

Under **Sidebar appearance**, give the sidebar its own color, transparency, blur, and glass finish. Turn on **Sync with dashboard panels** to use the dashboard panel settings there too. Turning sync off restores your sidebar choices.

Settings also includes excluded domains and JSON backup and restore. Restore merges sessions by their saved identifiers. Use the toolbar popup or dashboard to pause or resume the tracker.

Website hostnames, timestamps, and preferences are stored in your local browser profile. Removing the extension deletes that profile's records. Fonts are bundled alongside their licenses in `assets`.

## Credits

Made with ChatGPT.
