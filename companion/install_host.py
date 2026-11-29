#!/usr/bin/env python3
"""Register this checkout as a native messaging host for one Chromium extension."""
import argparse
import json
import os
from pathlib import Path
import re
import shlex
import sys

HOST = "com.workandaway.desktop"
BROWSERS = {"vivaldi": "vivaldi", "chrome": "google-chrome", "chromium": "chromium",
            "brave": "BraveSoftware/Brave-Browser"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("browser", choices=BROWSERS)
    parser.add_argument("extension_id", help="ID shown on the browser’s extensions page")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-p]{32}", args.extension_id):
        parser.error("Use the 32-letter extension ID shown in the browser.")
    home = Path.home()
    base = Path(os.environ.get("XDG_CONFIG_HOME", home / ".config"))
    directory = base / BROWSERS[args.browser] / "NativeMessagingHosts"
    directory.mkdir(parents=True, exist_ok=True)
    runner = directory / (HOST + ".sh")
    command = shlex.join([sys.executable, str(Path(__file__).resolve().with_name("desktop_host.py"))])
    runner.write_text("#!/bin/sh\nexec " + command + "\n", encoding="utf-8")
    runner.chmod(0o700)
    manifest = {
        "name": HOST, "description": "Work & Away foreground app detector", "type": "stdio",
        "path": str(runner), "allowed_origins": [f"chrome-extension://{args.extension_id}/"],
    }
    (directory / (HOST + ".json")).write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Registered Work & Away for {args.browser}. Enable Desktop tracking in the extension.")


if __name__ == "__main__":
    main()
