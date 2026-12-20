# Desktop capture targets

Have the preparation hook open the requested state and supply the current
window ID or region. Use a dedicated test session. Window IDs can be reused
after a window closes.

| Driver | Example target | What the driver needs |
| --- | --- | --- |
| `windows` | `"0x2409A"` | A visible, non-minimized HWND in decimal or hexadecimal, Windows PowerShell, System.Drawing and per-monitor DPI V2. |
| `macos` | `"481"` | A decimal window number and permission to capture that window with [screencapture -l](https://leancrew.com/all-this/man/man1/screencapture.html). |
| `x11` | `"0x200004"` | A decimal or hexadecimal XID on the active Linux X display. Install [xwininfo](https://manpages.debian.org/bookworm/x11-utils/xwininfo.1.en.html) and ImageMagick's [import](https://imagemagick.org/import/) executable. Xvfb works for isolated CI jobs. |
| `wayland` | `"-120,30 800x600"` | A Linux compositor with screencopy support and [grim](https://manpages.debian.org/bookworm/grim/grim.1.en.html). Use signed layout coordinates and positive dimensions. |

[PrintWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-printwindow)
asks the Windows application to render its window. Some accelerated surfaces
can return blank pixels even on success. Inspect a known state before relying
on the output. The driver uses [per-monitor DPI](https://learn.microsoft.com/en-us/windows/win32/hidpi/dpi-awareness-context)
when measuring the window.

Wayland captures whatever appears in the supplied rectangle, including
overlapping windows. Keep it clear of unrelated content. No driver retries
with a full-screen capture if the target fails.
