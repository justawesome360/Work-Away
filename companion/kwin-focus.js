function report(window) {
    const app = window && !window.desktop && !window.dock
        ? String(window.resourceClass || window.desktopFileName || "") : "";
    callDBus("__SERVICE__", "/Focus", "com.workandaway.Desktop", "Changed", app);
}

const activated = workspace.windowActivated || workspace.clientActivated;
activated.connect(report);
report(workspace.activeWindow || workspace.activeClient);
