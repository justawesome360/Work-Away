## How to Install

Get the packaged Chromium extension from [GitHub Releases](https://github.com/justawesome360/Work-Away/releases). Extract the release ZIP, then load the folder containing `manifest.json` as an unpacked extension.

[Past releases](https://github.com/justawesome360/Work-Away/releases/tag/archived-past-versions) lists the original downloads for versions 1.0.0 through 2.10.0.

To install the extension manually from GitHub, follow these steps.

1. Click the green **Code** button near the top of this page and select **Download ZIP**.
2. Extract the downloaded ZIP.
3. Open `vivaldi://extensions` in Vivaldi or `chrome://extensions` in Chrome.
4. Turn on **Developer mode**.
5. Click **Load unpacked** and select the extracted **extension** folder. It contains `manifest.json`.

When updating an unpacked installation, copy the contents of the new **extension** folder into the same folder your browser already loads. Click **Reload** on the existing card to keep your history. **Backups → Quick backup** gives you a copy of your settings and history before you update.

For more details, see the [Work & Away guide](extension/README.md) and the optional [Linux desktop tracking and self-hosted sync setup](companion/README.md).

<img width="3780" height="1703" alt="Screenshot_20261129_112746" src="https://github.com/user-attachments/assets/d6c66e00-5a99-4e4d-be1b-d8c47b6f6f5c" />

**DISCLAIMERS**

* **AI-Generated Project:** This extension was made using significant help from AI. All credit goes to ChatGPT for helping to make the code. I think it did an unbelievable job personally. I understand the controversy regarding vibe-coding however I had it help build this strictly for my own personal use, and decided to share it publicly just in case anyone else finds it useful. Use at your own discretion.

* **100% Free & Open Source:** Look at the code all you want, copy it, change it, and use it for your own purposes, I don't mind one single bit.

* **Privacy** · Work & Away keeps your data in your browser profile by default. If you enable history sync, it uses the server you configure. Work & Away never harvests or sells your data.

# Work & Away
A Chromium extension (Chrome, Vivaldi, Brave, Opera) that automatically tracks your work, break, and away time, and personal browsing habits. Features customizable "soft idle" thresholds for paid short breaks.

You can also split time spent on calls, import calendar meetings, separate personal browsing, estimate weekly finish times and gross pay, and customize a widget dashboard. See the [Work & Away guide](extension/README.md) for setup and examples.

Open **Blocking** to set website limits, schedule an overlay, and choose which edits require an emergency unlock. Use domains, path patterns, or exact URLs in a blocker. Give the overlay a message, a photo, or a different theme. In 3.4 you can also add exceptions and test addresses before saving. [Changelog](CHANGELOG.md)

**New in 3.2.** Add widgets to Overview or the toolbar popup, then move them in **Layout**. Try the Pocket calendar, Breathing bubble, and Dice tray.

Reorder or hide sidebar sections in **Layout**. Settings, Appearance, and Layout start with their panels collapsed. Open **Accounting** for Pay, Patterns, and Meetings, with dated hourly rates, timesheet CSVs, and payment comparisons.

Also added a bunch of appearance customization options to make it look nice and make it yours, including the ability to make it look like **Y2K / Frutiger Aero**.

## Why I Made This
I work from home and got exhausted manually logging my working time. I tried other time-tracking extensions, but they lacked a **"soft idle"** feature. Where I live, the law says any breaks less than 20 minutes are paid, so I built this to automatically separate short paid breaks from actual non-working away time. In addition, if I am doing work that isn't on my browser, then I don't want my time tracker to mark that as "not working." Such as making a phone call or using a desktop program.

You can adjust the soft idle threshold to whatever works for you (1 minute, 5 minutes, 30 minutes, it doesn't matter).

## Supported Browsers
I made this for my **Vivaldi** browser, so it should work any Chromium-based browser:
* Google Chrome
* Vivaldi
* Brave
* Opera
* Microsoft Edge

If it does not work, please let me know and I will try to fix it.

No support for Gecko based browsers like Firefox yet. Sorry. If this somehow becomes super popular I will add Gecko support.

## Build and releases

Use Node.js 24 and `zip`. There are no npm dependencies to install.

```sh
npm test
npm run check
npm run build
```

The build writes the Chromium ZIP and `SHA256SUMS` to `dist/`. Pull request checks upload both files as an Actions artifact. A version tag on `main` matching `extension/manifest.json`, such as `v3.0.0`, runs the checks and creates a draft GitHub release with the matching changelog entry. Review the draft and publish it from Releases. GitHub includes source archives for each tag.

See [Privacy](PRIVACY.md), [Security](SECURITY.md), and [Attribution](NOTICE.md).

# Appearance

The extension also features a massive amount of customization options, allowing you to make it look however you want it to look! 

<img width="1280" height="800" alt="image" src="https://github.com/user-attachments/assets/6de634b5-3283-4413-bbdf-2dfcd5ae633a" />

<img width="1280" height="800" alt="image" src="https://github.com/user-attachments/assets/7632365c-fdec-443f-b10f-2e0d789d3180" />

<img width="3643" height="1665" alt="image" src="https://github.com/user-attachments/assets/74b2f3f0-c02f-40d3-95c4-7e8537fa3117" />

<img width="3764" height="1654" alt="image" src="https://github.com/user-attachments/assets/c6514f90-7271-4b1e-a0cf-05f211f3afcd" />

<img width="1719" height="1531" alt="image" src="https://github.com/user-attachments/assets/ba92aab8-615f-4b75-a543-c59df7af0025" />

<img width="3772" height="1661" alt="image" src="https://github.com/user-attachments/assets/102b13b0-586e-4bcb-8c25-e8a330112700" />

<img width="3773" height="1683" alt="image" src="https://github.com/user-attachments/assets/11da06ce-164f-473f-be19-0767aca4aa11" />

<img width="2016" height="1690" alt="image" src="https://github.com/user-attachments/assets/4186f6bb-1979-4fee-ba79-6bdc71b35d9a" />


<img width="3777" height="1696" alt="image" src="https://github.com/user-attachments/assets/14ded553-027e-44bd-83b0-b5bc303858c1" />
