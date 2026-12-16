# Security

Blocking uses an isolated content script on matching tabs with permission. The extension inserts an overlay in the top frame. It checks editable settings and emergency unlocks in the extension worker. Uploaded photos and text are rendered in an extension frame. The overlay executes packaged scripts and uses local images.

Blocking is a personal focus tool. A browser user can disable the extension or remove its site grants. Browser settings pages and some protected websites do not allow overlays. Your browser controls remain available during an active block, and the Blocking dashboard always has Emergency unlock. A site that prevents the themed frame from loading gets a simpler overlay with a link to Blocking.

To report a flaw, include the Work & Away version, browser version, and the steps to see the behavior. Leave out private URLs, titles, unlock codes, and photos. Use [GitHub’s private vulnerability reporting](https://github.com/justawesome360/Work-Away/security/advisories/new) if available.
