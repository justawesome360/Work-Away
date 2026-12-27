# Changelog

## 3.6.2

- Move Privacy directly above Settings in the default sidebar and give it a crossed-out eye icon.

## 3.6.1

- Choose which details to record for all websites in **Privacy → Default logging**. Exact times, duration, domains, tab titles, categories, projects, tags, and named breaks can be turned off individually.
- Keep date-only totals or record visits without a duration. Site-specific privacy rules continue to limit what gets saved.

## 3.6.0

- Add a **Privacy** section with per-site tracking rules for tab titles, website-only and category-only recording, and skipped tracking.
- Clean up selected history or whole date ranges. Remove specific details, keep untimed totals by website or category, and merge entries into one named summary.
- Select, edit, reclassify, or delete entries from Timeline. Permanent changes use configurable letter and timed-hold confirmations.

## 3.5.2

- Open **Daily log** from the Overview header to write a work summary and browse entries by date. Existing day notes appear in the log.

## 3.5.1

- Set a pre-block editing lock per blocker. Follow the global default, allow edits, or choose a custom lead time and scope.

## 3.5.0

- Match selected URL query parameters with `query:` entries in blocker targets and exceptions. Use `query:https://www.google.com/search?udm=50` to target Google AI Mode.
- Lock edits before a browsing limit or scheduled block starts. Choose a lead time in seconds or minutes and lock the approaching blocker or all blockers.

## 3.4.7

- Raise the maximum block-end chime volume to 500% of the standard level for both preview and playback.

## 3.4.6

- Re-lock emergency unlocks after one minute by default. Choose your own duration for global and individual unlocks.
- Set the waiting period for emergency code length changes in seconds or minutes.
- Collapse the four Blocking settings panels by default and whenever you leave the section.
- Adjust block-end chime volume from 0% to 100%. The preview uses the current slider value.
- Keep save buttons in view while Blocking, Settings, Backups, or Pay settings have unsaved changes.

## 3.4.5

- Add dedicated blocker backup and restore with rule counts. Restore blockers from full, settings, or blocker backup files and grant site access from the restore result.
- Configure individual modification locks from blocker cards. Use a duration in seconds, minutes, hours, or days, a schedule, or an emergency unlock.

## 3.4.4

- Deliver the blocking overlay after warnings and countdowns by confirming the correct script received the block command.
- Show a pop-up when a block-end chime plays. Choose OK or a timed fade, and dismiss the chime from the website, the blocking overlay, or the toolbar popup.

## 3.4.3

- Give Editing locks, Overlay appearance, Advance notices, and Block-end chime their own always-open panels in Blocking.

## 3.4.2

- Include blocker rules, photos, and Blocking preferences in full and settings backups. Restore matches existing rules by ID and merges them with your other blockers.
- Move Appearance’s expand and collapse controls into the sticky preset editing bar.

## 3.4.1

- Reopen local storage when the browser closes a database connection. The dashboard, tracking, blockers, and backup tools can resume using the existing databases.

## 3.4.0

- Enter custom site paths such as `www.example.com/search` to cover a page and its subpages across changing queries and fragments. Use `*.` to include subdomains or `path:` before a copied full URL to match its path. Existing full URL rules still match exact addresses.
- Add exceptions to each blocker and test an address in the editor before saving. Exceptions apply to browsing time, launch counts, countdowns, and active overlays.
- Count navigation within a site when it enters a path blocker's scope. Changing the query or fragment while already in scope keeps the same launch count.

## 3.3.0

- Turn on an advance warning, a live countdown, or both. Show notices in a corner or over the whole page, and choose how they look and when they dismiss.
- Pause a timed blocker while the browser detects idle time. It resumes with the same progress when you return to the page.
- Choose from ten block-end chimes. Set a number of plays, a duration, or repeat until dismissed. Each blocker can follow or override the global switch.
- Opt in to unlocking a single blocker with its own code. Both kinds of unlock can re-lock after a specified time.

## 3.2.0

- Add widgets to the Overview dashboard and toolbar popup from the Widgets library.
- Reorder widgets alongside the other cards in **Layout → Overview** or **Layout → Toolbar popup**. Each saved layout has its own widget placements and order.
- Try the Pocket calendar, Breathing bubble, and Dice tray on either surface or in the library.

## 3.1.1

- Open panels in Settings, Appearance, and Layout collapse when you leave the section.

## 3.1.0

- Reorder or hide sidebar sections under **Layout → Sidebar**. Each saved layout can have its own sidebar, and Layout stays available to restore hidden links.
- Settings, Appearance, and Layout start with their panels collapsed. Open panels individually, expand or collapse them all, or jump to a panel from the sidebar.
- **Accounting** brings Pay, Patterns, and Meetings together. Existing dashboard links still open the matching view.
- Add hourly rates with effective dates, download current or saved timesheets as CSV, and record gross payments against submitted estimates.
- Timed blockers can add time across visits or reset after you leave for a configurable grace period. The toolbar popup shows when a browsing limit or scheduled block will take effect for the current site.
- Emergency codes can be 4–50 characters. Set when the length can change and whether an active block requires a delay, the current code, or either.

## 3.0.0

### Website blocking

- Create blockers for a domain and its subdomains, an exact URL, or a group. Trigger a block after foreground browsing time, after a number of launches in a rolling window, or on a schedule with selected days and overnight hours.
- Cover matching tabs with a Work & Away overlay while leaving the page open. Add a message, a local photo, or both. Follow the main appearance or choose an independent saved preset or bundled theme.
- Pause individual blockers for a set time. Browsing and launch counters start fresh afterward. A paused scheduled blocker skips a window that is already in effect when it resumes.
- Allow edits during blocks, lock only the active blocker, or lock all blockers. Add global or individual locks for a duration, on a schedule, or until emergency unlock. Set the length of the random unlock code and use **Re-lock everything** to restore the configured locks.
- Add a Chromium release ZIP, checksums, build and test instructions, and a workflow that drafts GitHub releases from version tags.

### Tracking and appearance improvements included in this update

- Estimate earnings with pay periods, overtime, and submitted timesheet snapshots. See weekly finish estimates and use the same week start for totals and goals.
- Mark part of an idle period as a call. Import a local calendar to find meeting overlaps. Separate personal browsing from work, and preview other idle settings in **Patterns → Time machine**.
- Set a short-break warning or pause tracking for a fixed time. Customize the widget board, live wallpaper, activity themes, and mini timer.

## 2.29.1

- Classify an idle gap by its full length. Keep the gap provisional until it ends, and retain the original visit details if it counts as active work.
- Show the current classification and respect the maximum gap length and overnight tracking rules.
