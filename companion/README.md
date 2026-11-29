# Work & Away companion services

## Desktop tracking on Linux

The desktop host reports the foreground application name to the extension. It supports X11 with `xprop` and KDE Plasma on Wayland with a KWin script. Chrome, Vivaldi and other common browsers are handled by the extension’s website tracker. The companion does not read window titles.

1. Keep this folder at a stable path. You need Python 3. For KDE Wayland, install the `dbus-next` package in the Python environment that runs the installer. For X11, install your distribution’s `xprop` package if it is missing.
2. Open the browser’s extensions page and copy the Work & Away extension ID.
3. Run `python3 companion/install_host.py vivaldi YOUR_EXTENSION_ID` from the repository. Use `chrome`, `chromium` or `brave` for those browsers.
4. In Work & Away, enable **Settings → Connections → Track desktop applications** and grant companion access.

For a separate Python environment on KDE Wayland, create a virtual environment, install `dbus-next` there, and run the installer with that environment’s Python. The generated launcher uses that interpreter.

If you move the companion folder or change the unpacked extension’s ID, run the installer again. Turn off **Track desktop applications** to stop receiving observations.

## Self-hosted history sync

The sync service is for one person’s browser profiles. All profiles with the token can read and update snapshots on that server. Each profile uploads its own tracked sessions and exchanges corrections, day notes, and website categories. Full settings and appearance presets can still be transferred with their JSON exports.

From this folder, use Docker Compose or run the Python service directly:

1. Set `WORK_AND_AWAY_SYNC_TOKEN` to a unique random token, at least 24 characters. For Docker Compose, save it in a local `.env` file next to `compose.yaml`. You can generate a token with `python3 -c 'import secrets; print(secrets.token_urlsafe(32))'`.
2. Run `docker compose up -d`, or set the token in the environment and run `python3 sync_server.py`. Either setup listens on port 8765 on the server’s loopback interface by default.
3. On the same computer, enter `http://127.0.0.1:8765/sync` in **Settings → Connections**. For a remote machine such as a CasaOS server, put the service behind your HTTPS reverse proxy and forward `/sync` and its subpaths to port 8765. Enter the resulting HTTPS URL.
4. Enter the same token on each profile and click **Save server**, then **Sync now**. Turn on **Sync every 15 minutes** to sync periodically while that browser is running. Tab titles are included only when you enable that option on the uploading profile.

The service retains each profile’s latest snapshot in SQLite, up to 32 profiles and 32 MB per snapshot. Identical uploads reuse the same revision. Reports count overlapping time once and prefer active work to idle time. Conflicting manual corrections are skipped and counted in the sync summary. Disconnecting stops future transfers from that profile. History already imported into a profile remains available locally.

For Docker Compose, the database lives in the `work-away-sync-data` volume. For the direct Python setup, it lives in `work-away-sync.sqlite3` unless you pass `--database`.
