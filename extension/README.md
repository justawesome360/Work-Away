# Work & Away

A local browser extension that separates active work on websites from short breaks and longer idle time.

## Install and update

For a first install, extract the downloaded repository ZIP and open `vivaldi://extensions`. Turn on **Developer mode**, click **Load unpacked**, and select the extracted `extension` folder containing `manifest.json`. In Chrome, the Extensions page is at `chrome://extensions`.

To update an existing installation, copy the files next to the new `manifest.json` into the **same folder Vivaldi already loads**. Open `vivaldi://extensions`, click **Reload** on the existing Work & Away card, and reopen the dashboard. Vivaldi uses that installation's extension ID to find your saved data.

## How the timer counts

- **Active work** includes time on a website in the focused browser window, time logged with the offline clock, and idle gaps short enough to count as work.
- **Short idle** records short breaks and time away from the browser, such as work in another app.
- **Not working / Idle** records long idle time. You can review it in the timeline and CSV.

In **Settings → Tracking → Idle logging**, set the maximum durations for Active idle, Short idle, and Long idle. Each limit is measured from the start of the gap. The entire gap receives one classification based on its total duration.

For example, with the limits set to 1, 5, and 15 minutes, a gap of 52 seconds counts entirely as Active, 1 minute 52 seconds counts entirely as Short idle, and 5 minutes 52 seconds counts entirely as Long idle. A gap of 15 minutes 52 seconds is not logged.

Gaps exactly at the Active or Short idle maximum move to the next category. A gap exactly at the Long idle maximum counts as Long idle. Longer gaps are not logged. Set the Active or Short idle maximum to 0 to disable that category. Set the Long idle maximum to 0 for no maximum. The Short idle maximum, when enabled, must be at least the Active maximum. The Long idle maximum, when set, must be at least both other limits.

The final category is saved when the gap ends, so an open gap is not yet included in history or totals. The live status shows what the current gap would count as if it ended now. These examples show the status at the four durations above.

![A 52-second gap currently qualifies as Active work](../docs/idle-work.png)

![A 1-minute-52-second gap currently qualifies as Short idle](../docs/idle-pause.png)

![A 5-minute-52-second gap currently qualifies as Long idle](../docs/idle-idle.png)

![A gap exceeding the maximum will not be logged](../docs/idle-skipped.png)

Changing the limits applies to the next gap. An already open gap retains the rules in effect when it began. Existing recorded history is not changed. Saved limit values are retained when updating, and they now measure the total gap length. Check the limits after updating, especially if the previous Active setting was greater than the Short idle setting.

The browser reports inactivity after about 15 seconds. The tracker estimates the start of the gap from the last input, including those first seconds. Pauses shorter than the detection interval count as Active work. Switching away from Vivaldi also starts a gap, even if you continue using another desktop or app. Returning to an active Vivaldi website ends the gap. Screen lock also starts a gap. If the browser restarts, an unfinished gap is closed at its last saved observation.

Entries from version 1 carry forward as Active work because they were saved as single website totals. The new labels apply to newly observed breaks.

## Dashboard and data

Use the arrows in the Overview header to browse one day at a time. Select the date label to return to Today, or choose 7 days, 30 days, or a custom range. Overview shows Active, Short Idle, Long Idle, and Total. Total adds Active and Short Idle. **Copy decimal hours** on the Total card copies that sum for one spreadsheet cell. Each checkbox in the activity chart controls one series. Click an activity bar or a website to filter the timeline.

Use **Show dashboard** at the top of the toolbar popup. The popup also shows activity and top sites for today or the past seven days and provides shortcuts to the timeline and settings.

Open **Insights → Totals** to choose a week, month, year, or custom date range. Choose **Daily**, **Weekly**, **Monthly**, or **Yearly** under **Group by**. Year view opens with monthly tiles until you choose a grouping. Under **Week starts**, choose a weekday or a day of the month. The month-based option starts new seven-day groups on that day each month. A shorter month uses its last date, and the group immediately before a new anchor can be shorter than seven days. This setting applies to both the Week range and Weekly grouping.

Active time and short idle count by default. Use **Include short idle** and **Include long idle** to adjust the period total and every tile. **Copy hours** copies the period total for one spreadsheet cell. The copy button above the tiles copies every group in the selected range as two columns, period and decimal hours. For example, 7 hours and 30 minutes copies as `7.50`.

If your spreadsheet already lists the dates, check **Copy hours without dates** to paste a single column. Each group keeps its place, including days with zero hours. Select a tile to inspect its sessions in Timeline. Partial weeks open only the dates inside the selected range, through today.

![A week of example totals with a single-column copy option](../docs/totals-hours.png)

## Clock in for offline work

Select **Offline clock** in the Overview header or **Clock in** in the toolbar popup. Add a title and description, or leave them blank to use the defaults. Work & Away saves your start time. When you **Clock out**, it uses the two timestamps to save an editable Active work entry in Timeline. You can shut down the computer between those actions. Automatic tracking resumes under your usual tracking settings.

Set a reminder in minutes in the **Clock in** window. Turn on your computer’s sound to hear the repeating alarm. If the reminder comes due while the browser is closed, the alarm starts when you reopen it. Open the offline clock and choose **Clock out** to finish or **Stay clocked in** to restart that session’s reminder interval.

In **Settings → Offline clock**, turn on **Clock out when I return to the browser** to end the session when you focus a website, switch to a web tab, or resume input on a focused website after inactivity. The setting is off by default. Once the alarm is due, the offline clock waits for you to choose an action.

## Explore your activity

Open **Insights → Graphs** and choose a date range. Switch between stacked bars and line trends, review the activity mix, and pick a day on the session map to see its recorded time blocks. The heatmap groups active time by weekday and local hour. The session-length histogram counts active entries in each duration range.

In **Top activity** and **Active time breakdown**, choose websites, categories, or recorded tab titles. In the ring chart's Categories view, expand a category to see its leading websites. Select a chart bar, time block, or legend entry to open the matching sessions in Timeline. Graphs uses history from this browser profile.

The trend, activity breakdown, session map, heatmap, and session lengths each have their own **Websites**, **Categories**, and **Tab titles** controls. The trend and activity breakdown open in Websites with a separate series for each of the top five websites, plus any remaining websites, offline work, and idle time. Choose a group from the picker or select **All activity**. The **Timeline** button opens the selected group's entries. Clicking a plotted value also applies that time, phase, or duration filter. The Overview activity chart supports the same group picker.

## Edit and organize your history

Use **Timeline → Add entry** to record a call, offline work, or a break. Open a session’s editor to correct its timestamps or activity type, or to add a label and notes. An entry replaces automatic time it overlaps, so the same minutes only count once. **Undo correction** restores the original tracked time. Entries, labels, notes, and website categories are included in history backups. The timeline can filter by category and search notes.

**Tab titles** are enabled by default. Change this setting in **Privacy → Default logging**. Long titles appear shortened beneath the website in Timeline. Hover over a title or click it to see the full title and session details. Saved titles stay in your browser profile and are included in history backups.

Search across websites, desktop apps, categories, labels, projects, tags, break names, and entry notes. Saved titles are searchable while **Tab titles** is on. The summary adds up recorded durations for matching sessions across every page, even when entries are combined. Use **Copy** to copy active work plus short idle as decimal hours. **Clear filters** keeps the date range.

![A sample Timeline search finds three Bluebird sessions totaling 2.78 decimal hours](../docs/timeline-search.png)

Sort Timeline by newest, oldest, shortest, longest, or website name in either direction. Turn on **Combine website sessions** and choose whether to match by website or by website and tab title. Each group shows the sum of the matching sessions. Expand a group to see and edit its individual entries.

### Privacy controls

Under **Privacy → Default logging**, choose which details to record for new visits across all websites. Turn off **Exact times** to save visits by date. Turn off **Duration** to omit elapsed time and the end time. Visits without duration appear in Timeline and are excluded from duration totals and pay estimates. Turn off all the options to skip browsing history. The controls apply to automatic website activity. Use **History cleanup** for entries already saved.

Open **Privacy → Site tracking** to hide tab titles, record a website alone, record only its category, or skip tracking for that site. A rule also applies to subdomains, and a more specific rule takes precedence. Category-only activity uses the site's assigned category or the override you enter.

Use **Privacy → History cleanup** to preview changes for a date range or all saved dates. Filter by websites or category, or select specific rows in **Timeline** and choose **Privacy actions for selection**. You can remove titles, exact times, and entry details independently, keep only a website or category, group matching totals, or combine the selection into a single named entry. The **Actions** menu on each Timeline row can replace it with Short idle or Long idle or delete it. Click **Edit** to change the entry's details.

Untimed entries show **No time log present** below the timed rows. View a range covering the whole date span to see a multi-day total. Hourly charts use timed entries. Pay estimates use dated entries and daily totals with an identifiable pay date.

Cleanup confirmation uses a random letter code followed by two five-second holds by default. Change the code length, hold duration, and number of holds in **Privacy → Cleanup confirmation**. Changing the length requires entering a code at the current length first. A history backup can be downloaded from the preview before applying the changes. Copies made before cleanup keep their original details.

In **Timeline**, select **Day**, **Week**, **Month**, or **Year** and use the arrows or date field to browse periods. Week follows your **Totals → Week starts** settings. Current periods show activity through today. Choose **Last X days** for a rolling range that includes today or **Custom range** to choose both dates.

In **Settings → Reporting**, assign a category to a website and its subdomains. A specific website rule takes priority over a broader one. A category on an individual entry overrides its website rule. The dashboard shows active work by category.

In **Settings → Reporting → Work goals**, enter your targets in minutes. The daily goal shows time remaining and an estimated finish on Overview and in the popup's Today view. The estimate assumes uninterrupted work from now until the target. It disappears during a break, while paused or clocked in offline, or if reaching the goal would carry you beyond this tracking window or into tomorrow.

Daily and weekly work goals count active time by default. You can include short idle too. Website and category goals always use active time. Weekly goals and reminders follow **Insights → Totals → Week starts**, including shorter weeks at a monthly reset. The same target applies to a short week. Offline work counts once you clock out.

With a weekly goal and tracking hours set, Overview and the popup estimate when you can finish if you work every remaining scheduled minute. The estimate accounts for split shifts, overnight shifts, timed pauses, and tracking overrides. If you’re short, it shows the extra time needed per remaining scheduled workday. Without tracking hours, it shows the average daily pace needed through the end of the week.

![Example daily and weekly goals alongside focus timer controls](../docs/overview-goals.png)

In **Settings → Tracking**, choose days and local tracking hours. An overnight window continues into the next day, and matching start and end times run until the same time the next day. The tracker closes any open session or break when scheduled tracking ends. Select **Track for 1 hour** in the dashboard or popup to temporarily track outside those hours. During a live gap, the timer shows the elapsed time and how it counts.

Select **Daily log** at the top of **Overview** to write what you worked on and save it for the selected date. Pick another date in the editor to read or edit a past log. Saved logs appear on the matching day in Overview and Timeline and are included in history backups.

Open **Backups** in the sidebar. **Quick backup** downloads settings, blockers, and history in one JSON file. **Quick restore** applies the contents of the selected file. History merges with your existing records. Settings replace your saved preferences, appearance presets, and layouts.

If an earlier version reports that its database connection is closing, install the update in the existing extension folder and reload the existing card. Check the dashboard for your saved data before using **Quick restore**.

To check a file first, open **Backup and restore**. Select a combined, history, settings, or blocker backup. The preview shows date coverage and counts for the selected contents before you choose **Restore selected**. Counts describe the files, so a merge that skips duplicates can add fewer entries. If a combined file is missing either section, restore stops without applying the other section.

Turn on **Backup reminders** to see a badge on the toolbar icon and a reminder in the dashboard and popup. Starting a backup that includes history resets the reminder.

Under **Backups → Activity exports**, choose the date range and CSV format. Turn on **Use Timeline filters** to limit CSV exports and timesheets to the matching sessions. Choose **Print timesheet** to print or save a PDF.

- **Simple** has one row per day with Active, Short Idle, Long Idle, and Total hours. Total adds Active and Short Idle.
- **Detailed** adds per-day website and tab-title totals and a timeline of contiguous Active or Idle blocks with minutes shown in UTC.
- **Full detail** also includes the original sessions with exact UTC timestamps, activity type, recorded titles, and metadata. Select one `row_type` to sum the time for totals, activity blocks, or original sessions.

## Blocking websites

Open **Blocking → New blocker** and enter one address per line under **Websites or URLs**. Entries in one blocker share a counter and schedule. Enable the blocker and grant access to its websites.

- `example.com` covers the whole domain and its subdomains.
- `example.com/feed` covers `/feed` and pages under it, such as `/feed/news`. It works on HTTP and HTTPS and includes all queries and fragments. Use `*.example.com/feed` to cover the same path on subdomains too.
- `example.com/feed?view=popular` requires that exact path and query on either HTTP or HTTPS. A fragment such as `#top` can narrow the match further.
- `https://example.com/feed?view=popular#top` matches the exact address. Put `path:` before a full URL to keep its scheme, host, and path while matching its subpages and any query or fragment.
- `query:https://example.com/feed?view=popular` requires the exact path and the parameter `view=popular` in any position. Add more required parameters with `&`. The page can include extra parameters, and an optional `#fragment` narrows the match. Use `query:https://www.google.com/search?udm=50` for Google AI Mode.

Open **Matching options, exceptions and URL test** in the editor to exempt pages from the current blocker. Exceptions use the same formats. Use **Test URL** to see whether an address matches the current entries or an exception before you save. The tester assumes HTTPS when the test address omits the scheme.

- **After a browsing time limit** counts focused time on sites in the rule. **Cumulative across visits** keeps the time you used when you leave and come back. **All at once** starts fresh after you spend the chosen number of minutes away from every site in the group. Set the grace period to 0 to reset as soon as you leave. For example, with a five-minute limit and a two-minute grace period, returning after one minute leaves you with your previous progress. Returning after two minutes gives you the full five minutes again.
- **After a number of launches** counts completed page loads and reloads in a rolling window. Switching to an already open tab does not count. Navigation within a page can count when it matches an exact URL or enters a path blocker's scope. On the launch that reaches the limit, the overlay starts for the duration you set.
- **On a schedule** applies the overlay during the chosen local hours and days. A Friday window from 10 PM to 2 AM carries into Saturday morning. Choose matching times for a full day starting at that time.

Click the Work & Away icon in your browser toolbar to see how much browsing time remains or when a scheduled block starts for the current site.

The overlay covers the website without closing its tab. Use **Open Blocking** on the overlay, or open the dashboard from the toolbar, to manage your rules. **Pause** stops one blocker for the duration you choose. Browsing and launch counters start from zero afterward. If a schedule is in progress when the pause ends, that occurrence is skipped and the next window applies.

### Advance notices and end chimes

In the **Advance notices** panel in Blocking, enable a warning, a countdown, or both. Set how many seconds or minutes before the block each one appears. Pick a corner for a floating notice or cover the page until the notice closes. Dismiss it with **OK** or let it fade after the time you set. **Follow main appearance for notices** uses your dashboard look. Launch limits can warn when the next launch would trigger the block. Timed and scheduled limits have a countdown.

In a timed blocker's editor, **Pause the browsing timer while idle** stops accruing time when Chrome reports that you've been inactive. It picks up at the same point when you become active on the matching page. If you leave the site or group, an all-at-once timer still follows its reset setting.

Use the **Block-end chime** panel to choose and preview one of ten sounds. Set **Chime volume** from 0% to 500%. Use 100% for the standard level or go up to 500% for five times the gain. The preview uses the slider value as you adjust it. At 0%, you can still show the pop-up with the sound muted. Play a chime a set number of times, repeat it for a duration, or repeat until you dismiss it. A blocker can follow the global switch, always play when that block ends, or stay silent. **Show a pop-up when the chime plays** displays a notice on the affected website. Choose **Click OK** to keep the notice until you dismiss it, or **Fade away automatically** and set how long it stays. Dismissing the pop-up stops the chime. Use **Dismiss chime** from the toolbar popup, the Blocking dashboard, or a blocking overlay that's still on the page.

### Editing locks

In **Editing locks**, choose whether an active blocker allows edits, locks only itself, or locks every blocker. A rule can override that default. On a blocker card, open **Lock modifications of this blocker** to set a duration in seconds, minutes, hours, or days, scheduled local hours, or a lock that requires emergency unlock. You can also set a lock for all blockers in **Editing locks**. These locks cover editing, pausing, disabling, and deleting the affected blockers.

Use **Before a blocker starts** to lock edits within a lead time you set in seconds or minutes. Choose **Lock only the approaching blocker** or **Lock all blockers**. For browsing limits, the lock follows time remaining and stays in effect while a tab switch pauses the countdown. A visit reset clears it. Scheduled blocks use the window's start time. The active-block policy takes over when the block begins. Emergency unlock can temporarily open editing.

In a blocker's editor, **Before this blocker starts** lets you use the default policy, set a custom lead time and scope, or allow edits before that blocker starts. Each rule applies its policy as its browsing limit or scheduled window approaches.

**Emergency unlock** shows a random code of the length you set (4–50 letters and numbers). Type it to open editing. You can then pause, disable, or change individual blockers. The code expires after five minutes. **Re-lock everything** restores the configured editing locks, and restarting your browser also restores them. Your changes made during the unlock are saved.

Enable **Allow unlocking just this blocker** in a rule's editor to give its card an **Unlock blocker** button when locked. Entering its code opens editing only for that rule. Both unlock dialogs re-lock after one minute by default. Change **Unlock duration** in seconds or minutes, or uncheck **Keep unlocked for a set time** to keep editing unlocked until you re-lock or restart the browser.

Use **Change code length** in the Emergency unlock card. Under **Editing locks**, choose whether length changes are allowed when no blocker is active and while a block is active. During a block, you can allow immediate confirmation, require a wait in seconds or minutes, require typing a random code at the current length, or allow either the wait or the code. The wait starts when you choose a new length and continue. The same request can be reopened while the browser is running. To change the policy itself during an active block, first use Emergency unlock.

### Overlay appearance

Add a **Custom message**, a **Custom photo**, or both in the blocker editor. In **Overlay appearance**, leave **Sync with main appearance settings** on to use the active main appearance preset. Turn it off to select an independent preset or one of the bundled looks, including Aero & Y2K. For your own colors, backgrounds, and glass effects, customize a saved preset in **Appearance** and select it here. **Preview overlay** shows the result without starting a block. Use **Save blocking settings** to apply your changes. It stays in view while you scroll if you have unsaved changes.

Blocking works on ordinary HTTP and HTTPS pages with site access. Some browser-protected pages prevent overlays. If a site refuses to load the themed frame, the overlay uses a simpler design.

To move blockers to a new installation, use **Backups → Back up blockers** where your rules are listed. Check the count after downloading. **Restore blockers** can read a blocker, settings, or full backup. It imports the blocker rules, photos, and Blocking preferences from that file. Use **Grant site access** in the restore result if the new installation needs permission for those websites.

**Quick backup** and **Export settings** also save blockers. Restore adds rules from the file and updates matching rules by ID. It respects current editing locks. New rules and rules with changed targets or timing start fresh counters. Blocker data is available in full and settings backups created from 3.4.2 onward. **Back up history** saves sessions and notes.

## Break reminders and timed pauses

In **Settings → Tracking → Idle logging**, set **Break warning** to the number of minutes before the Short idle cutoff. For example, with a 20-minute cutoff and a two-minute warning, you hear one chime 18 minutes into the break. Set it to 0 to turn it off. A break follows the idle limits it started with.

From Overview or the popup, **Pause tracking** offers 15 minutes, one hour, until local midnight, or until you resume it. **Resume tracking** cancels a timed pause early. Your regular tracking hours apply when a pause ends.

## Calls and calendar matches

Select **I was on a call** in the popup or **Accounting → Meetings** to mark all or part of an automatic break as active work. **Part work** lets you put the call at the beginning or end of the gap and preview the time that stays idle. Undo the change in Timeline.

In **Accounting → Meetings**, import an `.ics` calendar file and review events that overlap saved idle time. The import supports timed events in local time, UTC, or a recognized time zone, plus common daily and weekly repeats. All-day, cancelled, and unsupported events are skipped. Only the overlapping portion becomes work when you approve a match. The imported calendar stays in this browser profile. Reimport to refresh it. If you use a meeting name as the label for a correction, that label will follow your history into backups and any enabled sync.

## Separate work from personal browsing

In **Settings → Rules and goals → Automatic labeling**, choose **Personal** as a rule’s purpose. For example, put a **Work** rule for `youtube.com` with **Tab title contains** set to `tutorial` above a general **Personal** rule for `youtube.com`. The first rule that matches and sets a purpose wins. Title rules need title recording enabled for that site. Unmatched sessions still count as work.

**Timeline** can filter by purpose and shows separate totals for personal activity and idle. Gaps inherit the purpose of the session where they began. Use **Personal time** in the entry editor to correct a session. Personal time is excluded from work totals, charts, goals, earnings, CSV exports, and printed timesheets. It remains in history backups and optional sync. Use **Excluded websites** to skip recording entirely.

## Pay and timesheets

In **Accounting → Pay → Pay settings**, turn on **Show estimated earnings** and choose an hourly rate and currency. You can include short idle as paid time. Overview and the popup show today’s estimate. The Pay view shows estimated gross earnings for today, this week, and the current pay period. Open breaks and offline work count once they end.

Choose a weekly, biweekly, semimonthly, monthly, or custom pay period. Weekly pay and optional overtime use the week boundaries from **Insights → Totals**. Biweekly and custom periods use the first date of a known pay period as their anchor. Set the threshold and multiplier for weekly overtime.

Use **Dated hourly rates** to enter a raise or other rate change starting on a local date. Dates before the first change still use your base rate. Overtime uses the rate for the day the hours were logged.

**Copy timesheet** copies rows for your spreadsheet. **Download CSV** exports daily paid hours, rates, and estimated gross earnings. **Mark as submitted** saves a local snapshot of the hours and pay rules. **Compare hours** checks for later corrections using those rules. Use **Record payment** on a submitted timesheet to save the date and actual gross amount and see how it compares with the submitted estimate.

Settings exports include your hourly rates. Submitted timesheets and their payments stay in this browser profile, and you can download a CSV from any saved timesheet.

## Work patterns and Time machine

In **Accounting → Patterns**, choose a date range to see your busiest hours, average and longest stretches of active work, and direct switches between websites per hour of web activity. Breaks and gaps end a stretch of work.

Use **Time machine** to preview how other idle limits would change the totals for saved automatic breaks. The preview leaves history and settings unchanged. It can’t recover gaps that were skipped or already merged into Active work. Manual corrections and visibly incomplete breaks keep their recorded classifications.

## Appearance

The cards on **Settings**, **Appearance**, and **Layout** start collapsed and collapse again when you leave the section. Click a card title to open or collapse it. Use **Expand all panels** or **Collapse all panels** at the top, or open a specific card from **On this page**.

The four options panels in **Blocking** also start collapsed and close when you leave the section. In **Blocking**, **Settings**, **Backups**, and **Accounting → Pay**, the save bar stays in view while your settings have unsaved changes.

Open **Appearance → Presets** to manage complete looks. Your current appearance starts as **Default**. **New preset** copies the selected preset’s saved appearance, including its images. Click a thumbnail to select it, then use **Rename** or edit its appearance controls below. Use the arrows to move the selected preset earlier or later in the saved order.

**Bundled themes** offers 44 looks in four collections. Choose from eight black-and-white themes, 12 vibrant and pastel color themes, 12 creative themes, and 12 Aero and Y2K themes. Click a theme to preview it in Appearance. Choose **Save to presets** to keep an editable copy or **Exit preview** to return to the previous look. The wallpapers are included with the extension and work offline.

Bundled themes use 50% panel transparency. The Black & white and Color collections use plain panels. Creative and Aero & Y2K themes use glass patterns and blur chosen for each theme. Glass starts at 100% intensity and 0% transparency. **Neon Spectrum** and **Cyberpunk District** are in Creative. **Lime Circuit** is in Aero & Y2K.

Use **On this page** in the sidebar to jump to a section of the current dashboard page.

Edits preview in Appearance and stay with their preset while the dashboard is open. Click **Save preset** to apply them or **Discard changes** to restore that preset’s saved appearance. **Expand all panels** and **Collapse all panels** are in the sticky **Editing** bar.

- **Manual** applies the preset you click. A single preset works, and you can switch its theme directly under **Theme and colors**.
- **Match device theme** lets you choose separate presets for the light and dark preferences reported by your browser. Click a thumbnail to preview and edit that preset while automatic switching continues.
- **Set schedule** repeats your list of start times each day in local time. For example, set Sunrise at 6:30 AM, Daylight at 8 AM, Sunset at 6 PM, and Night at 9 PM. The last preset of the day continues until the first switch the next morning.

Each preset has its own theme, colors, background, panels, sidebar, and toolbar popup appearance. Under **Theme and colors**, choose **Light**, **Dark**, or **Match device (auto)** for the preset's base theme. Use **Corner rounding** to set the panel radius from 0 to 48 px. Buttons and controls scale with it.

The default uses Morning Mist accents, 50% panel transparency, and theme colors for the background and panels. Blur and glass start off. The sidebar and toolbar popup follow the dashboard appearance.

Each vibrant or pastel accent preset sets both accents to the selected color and makes the panel outline follow **Accent 1**. **Active**, **Short idle**, and **Long idle** use the next three colors in the same row, wrapping back to the start. For example, High Tide uses Grape Soda purple for Active. Choose any of the five colors individually to customize the palette. Active controls the active-time series and progress bars. **Accent 2** controls secondary buttons, settings icons, and control borders.

Under **Dashboard background**, choose **Solid color** to pick a preset, use a custom color, or follow the theme color. The background and accent preset lists use the same names. Switch to **Image** to upload a photo and adjust its blur and overlay. Switching between solid color and image keeps both choices in your browser profile.

Turn on **Glass finish on background** to layer a glass style or custom texture over a solid color or image. The background has its own tint, intensity, transparency, saturation, and glass blur.

Under **Dashboard panels**, choose a panel color or use the theme color. Panel transparency ranges from a solid fill at 0% to clear at 100%. Blur behind panels applies to the wallpaper. Turn on **Glass finish** to choose a pattern, including Fluted, Rain, Prism, Wire, and Circuit glass, or upload a custom texture. Pick either glass color for a single tint, or set both to use **Glass color 1** for shadows and **Glass color 2** for highlights. Reset both to restore the finish’s original colors. Glass transparency fades the finish from full strength to invisible. **Glass blur** softens the design while leaving text sharp. Saturation ranges from grayscale at 0% to extra color at 200% for colored or tinted finishes. Glass textures are stored locally in the browser profile.

Set **Panel outline** to **Outline**, **Off**, or **Neon glow**. Choose an outline color or click **Use Accent 1** to let the outline follow the primary accent.

Under **Sidebar appearance**, give the sidebar its own color, transparency, blur, and glass finish. Turn on **Sync with dashboard panels** to use the dashboard panel settings there too. Turning sync off restores your sidebar choices.

Under **Toolbar popup**, turn on **Sync with dashboard appearance** to use the dashboard’s background, palette, and panel effects in the toolbar menu. With sync off, choose a separate background or image, accents, panel color, outline, transparency, blur, and glass finish. Saving with sync on keeps your custom popup settings for later. The gear in the popup opens these controls directly.

In **Appearance**, change the bundled font, text size, and spacing.

Choose **Slideshow** in the background settings to rotate through up to 24 local images. Adjust how long each photo is shown and how it fades. With an image or slideshow selected, **Suggest colors from image** samples the image locally. Apply the suggested colors, then adjust the swatches before saving. The extra glass finishes include brushed metal, glossy plastic, and retro pixel. Panel outlines have separate controls for width, glow strength, spread, and pulse. Pulse and slideshow fades respect your device’s reduced-motion setting.

Use **Export preset** to share a single saved appearance, including its background and glass images. **Import preset** adds it to your gallery as a new preset.

## Layout

Open **Layout** from the sidebar. Under **Sidebar**, reorder sections with **Earlier** and **Later**, or clear a checkbox to hide a section. **Restore default sidebar** brings back the starting order and visibility. Layout always stays visible. These choices are stored in the selected layout when you click **Save layout**.

Reorder or hide dashboard cards under **Overview**. Under **Insights**, arrange the Graphs, Calendar, and Totals tabs and choose which graph cards appear and in what order. Insights opens on the first tab in your saved layout.

You can also style individual panels, customize graphs, or assign an emoji or image to a website. Click **Save layout** to apply your edits. **New layout** copies the current saved layout. Use **Active layout** to switch between your named layouts. The selection carries across theme previews and automatic theme changes.

On upgrade, distinct layouts previously saved with themes become named layouts. The layout from the theme in use when you first open the extension becomes the active one.

Open **Widgets** and choose **Add to dashboard** or **Add to popup** on any card. Place a widget in both places if you like. The dashboard shows it on Overview, and the popup opens when you click the Work & Away icon in your browser toolbar. Use **Layout → Overview** or **Layout → Toolbar popup** to move it among the other cards, then choose **Save layout**. Placements and order belong to the active saved layout.

Try the **Pocket calendar** for the current week, use **Breathing bubble** for a one-minute pause, or roll two dice in **Dice tray**. The Goal aquarium grows as you approach your daily goal, and the Activity visualizer follows tracker activity. Use **Arrange previews** to arrange or resize the library previews, and **Wallpaper & themes** to choose a live sky or assign appearance presets to work, breaks, and the end of your day.

The mini timer opens from Overview or Widgets. It floats above other windows when the browser supports Document Picture-in-Picture and opens in a regular window otherwise.

## Calendar, focus, and reports

Open **Insights → Calendar** to switch between a week of activity blocks, a month of daily totals, and a year of active-time squares. In Month view, each recorded day shows its active time and a color bar for active, short idle, and long idle. Hover over the day for exact durations. Click a block in Week view to edit it or select a day in any view to open its Timeline. Use **Add log** or **View log** in Week view to write or read a day's summary. When printing a timesheet from **Backups**, you can include individual entries and notes.

Use **Review idle** in Timeline to label one or more idle periods together. Select Active work to count time you spent on calls or in other apps. Timeline entries can have a project and multiple tags. **Graphs** shows totals by project or tag and compares the selected range with the preceding range of the same length.

The Calendar week follows **Insights → Totals → Week starts**, including short weeks at a monthly reset. The month and year grids use the selected weekday to keep columns and rows aligned.

**Focus timer** on Overview runs alongside automatic tracking. Set the focus and break lengths, choose whether a break starts automatically, and optionally enable notifications. Use **Pause timer**, **Resume timer**, or **+5 min** during a focus session or break. Pausing the countdown keeps your remaining time and lets activity tracking continue. The popup shows the countdown and its paused state.

In **Settings → Tracking**, add separate tracking windows for individual days, including split and overnight shifts. Named break thresholds label recorded breaks based on their duration. Use **Privacy → Site tracking** to omit titles or other details for future sessions on chosen websites.

In **Settings → Rules and goals**, combine a website, URL path text, and tab title text to assign categories, projects, and tags to new sessions. Rules run in the order shown. The first matching category or project wins and matching tags are combined. The URL path is used for matching in memory. Title matching follows your recording and per-site privacy settings. Add daily or weekly targets or limits for websites and categories, with optional notifications.

## Connections

Optional desktop tracking records app names from a Linux X11 or KDE Plasma Wayland companion. Optional history sync exchanges data through a server you control. Setup for both is in the [companion guide](../companion/README.md).

## Transfer settings

Open **Backups → Export settings** to download preferences, appearance presets, theme switch rules, layouts, blockers, and uploaded images as JSON. On the other browser, use **Import settings** to apply the file. Older settings exports move any saved layout settings into the layout list. Importing settings starts a new backup reminder interval.

Open **About** in the sidebar for the installed version, privacy information, credits, and GitHub project.

Settings also includes excluded domains. Use the toolbar popup or dashboard to pause or resume the tracker.

Website hostnames, timestamps, and preferences are stored in your local browser profile. Removing the extension deletes that profile's records. Fonts are bundled alongside their licenses in `assets`.

## Development

Run `node --test tests/*.test.mjs` from the repository root with Node.js 24. The tests use the built-in test runner and require no package installation.

## Credits

[JustAwesome360](https://github.com/justawesome360) on GitHub.

Made with ChatGPT.
