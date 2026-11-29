#!/usr/bin/env python3
"""Native messaging host for foreground Linux application names."""
import asyncio
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import threading

stopped = threading.Event()


def write_message(message):
    data = json.dumps(message).encode("utf-8")
    try:
        sys.stdout.buffer.write(struct.pack("=I", len(data)) + data)
        sys.stdout.buffer.flush()
    except BrokenPipeError:
        stopped.set()


def watch_input():
    # The extension only reads observations. EOF indicates that it closed the port.
    while sys.stdin.buffer.read(1):
        pass
    stopped.set()


def x11_value(*arguments):
    result = subprocess.run(["xprop", *arguments], capture_output=True, text=True, timeout=2, check=True)
    return result.stdout


def x11():
    while not stopped.is_set():
        active = re.search(r"window id # (0x[0-9a-f]+)", x11_value("-root", "_NET_ACTIVE_WINDOW"), re.I)
        app = ""
        if active and active[1] != "0x0":
            try:
                classes = re.findall(r'"([^"]*)"', x11_value("-id", active[1], "WM_CLASS"))
                app = classes[-1] if classes else ""
            except subprocess.CalledProcessError:
                pass
        write_message({"app": app[:120]})
        stopped.wait(1)


async def plasma():
    try:
        from dbus_next import Message, MessageType, RequestNameReply
        from dbus_next.aio import MessageBus
    except ImportError as error:
        raise RuntimeError("Install the dbus-next Python package for KDE Wayland.") from error

    service = f"com.workandaway.Desktop.p{os.getpid()}"
    script_name = f"work-and-away-{os.getpid()}"
    bus = await MessageBus().connect()

    async def call(destination, path, interface, member, signature="", body=None):
        result = await asyncio.wait_for(bus.call(Message(destination=destination, path=path,
            interface=interface, member=member, signature=signature, body=body or [])), timeout=5)
        if result.message_type == MessageType.ERROR:
            raise RuntimeError(result.body[0] if result.body else result.error_name)
        return result.body

    owner, = await call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
        "GetNameOwner", "s", ["org.kde.KWin"])
    if await bus.request_name(service) not in (RequestNameReply.PRIMARY_OWNER, RequestNameReply.ALREADY_OWNER):
        raise RuntimeError("Could not register the KWin focus listener.")
    app = None
    changed = asyncio.Event()

    def listener(message):
        nonlocal app
        if (message.message_type == MessageType.METHOD_CALL and message.path == "/Focus"
                and message.interface == "com.workandaway.Desktop" and message.member == "Changed"):
            if message.sender != owner or message.signature != "s":
                return Message.new_error(message, "org.freedesktop.DBus.Error.AccessDenied", "Expected a local KWin observation.")
            app = message.body[0][:120]
            changed.set()
            return Message.new_method_return(message)
        return None

    bus.add_message_handler(listener)
    active_script = False
    try:
        with tempfile.TemporaryDirectory(prefix="work-away-kwin-") as directory:
            script_path = Path(directory) / "focus.js"
            template = Path(__file__).with_name("kwin-focus.js").read_text(encoding="utf-8")
            script_path.write_text(template.replace("__SERVICE__", service), encoding="utf-8")
            script_id, = await call("org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting",
                "loadScript", "ss", [str(script_path), script_name])
            if script_id < 0:
                raise RuntimeError("KWin could not load the focus script.")
            active_script = True
            for object_path in (f"/Scripting/Script{script_id}", f"/{script_id}", f"/Scripting/{script_id}"):
                try:
                    await call("org.kde.KWin", object_path, "org.kde.kwin.Script", "run")
                    break
                except RuntimeError:
                    continue
            else:
                raise RuntimeError("KWin could not start the focus script.")
            try:
                await asyncio.wait_for(changed.wait(), timeout=5)
            except TimeoutError as error:
                raise RuntimeError("KWin did not report the focused application.") from error
            next_owner_check = 0
            while not stopped.is_set():
                now = asyncio.get_running_loop().time()
                if now >= next_owner_check:
                    current_owner, = await call("org.freedesktop.DBus", "/org/freedesktop/DBus",
                        "org.freedesktop.DBus", "GetNameOwner", "s", ["org.kde.KWin"])
                    if current_owner != owner:
                        raise RuntimeError("KWin restarted. Reconnecting the companion.")
                    next_owner_check = now + 8
                write_message({"app": app})
                changed.clear()
                try:
                    await asyncio.wait_for(changed.wait(), timeout=1)
                except TimeoutError:
                    pass
    finally:
        if active_script:
            try:
                await call("org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting", "unloadScript", "s", [script_name])
            except (RuntimeError, TimeoutError):
                pass
        bus.disconnect()


def main():
    threading.Thread(target=watch_input, daemon=True).start()
    try:
        if os.environ.get("XDG_SESSION_TYPE") == "wayland":
            if "KDE" not in os.environ.get("XDG_CURRENT_DESKTOP", "").upper():
                raise RuntimeError("The Wayland companion requires KDE Plasma.")
            asyncio.run(plasma())
        elif os.environ.get("DISPLAY"):
            x11()
        else:
            raise RuntimeError("No supported Linux desktop session was found.")
    except (RuntimeError, OSError, subprocess.SubprocessError, TimeoutError) as error:
        write_message({"error": str(error)[:250]})


if __name__ == "__main__":
    main()
