# Capture ten desktop states

Inkwell is a small Tk palette editor built for testing. The same fixture runs
on Windows and X11. Each capture comes from a real window owned by the test
process. Refract receives that window’s numeric ID for each state.

## Run on a test desktop

Run these commands from the repository root after `npm ci`.
Use Python 3.10 or later with Tk 8.6. No pip packages are needed. Check the
fixture data without opening a window with `python examples/capture-desktop/run.py --check`.

On Ubuntu, use the system Python and a private Xvfb display. The X11 driver
uses `xwininfo` and ImageMagick’s `import`.

```sh
sudo apt-get update
sudo apt-get install -y python3-tk xvfb xauth x11-utils imagemagick
xvfb-run -a -s "-screen 0 1280x900x24" /usr/bin/python3 examples/capture-desktop/run.py --out artifacts/desktop
```

On Windows, use an isolated runner with an unlocked graphical session, Windows
PowerShell 5.1 and Python with Tcl/Tk on `PATH`. The driver uses Win32
`PrintWindow` on the test window’s top-level HWND.

```powershell
python examples/capture-desktop/run.py --out artifacts/desktop
```

Choose a fresh destination for each run. The launcher resolves `--out` from the
current directory and refuses an existing platform subfolder. Each run produces
ten PNGs and `_capture.json` under `artifacts/desktop/linux/` or
`artifacts/desktop/windows/`.

## What the test checks

1. The launcher starts the built Refract CLI with `capture --json`. Its standard
   output contains the capture report.
2. The prepare hook forwards the complete state through a private temporary
   directory. The launcher starts a fresh Tk process with the specified window
   dimensions, selection, search, theme and editing conditions. It returns the
   window ID only after the client confirms its window is visible.
3. Refract captures that window. The cleanup hook asks the launcher to stop
   its disposable client and wait for it to exit. The next state starts with
   an independent UI event loop. This also isolates unresponsive Tk windows.
4. The launcher checks both hooks ran for every state, reads the report and
   decodes the ten PNGs with Tk. It verifies the size and samples nine interior
   pixels against the expected swatch in each state’s `requiredControls`.
   The tolerance is three levels per RGB channel. Each state has a distinct
   expected color, so repeated frames or a blank window fail the run.

The fixture exercises the full library, favorites, search results, empty
search, dark mode, compact layout, RGB details, locked editing, invalid input
and an unsaved draft. Capture success establishes that the expected preview
reached the screen. Review typography and interaction behavior separately.
