"""Supervise the fixture window and verify Refract's real desktop captures."""

import argparse
import ctypes
import json
import multiprocessing
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import tkinter as tk

sys.dont_write_bytecode = True
from client.palette import selection, show


HERE = Path(__file__).resolve().parent
CLI = HERE.parents[1] / "dist/packages/cli/index.js"


def expected(state):
    return next(c["default"] for c in state["requiredControls"] if c["id"] == "swatch")


def load_states():
    manifest = json.loads((HERE / "parity/states.json").read_text(encoding="utf-8"))
    states = {state["id"]: state for state in manifest["states"]}
    if len(manifest["states"]) != 10 or len({expected(s) for s in states.values()}) != 10:
        raise ValueError("This smoke test needs ten distinct states and swatches")
    for key, state in states.items():
        _, preview, _ = selection(state["preconditions"])
        if preview != expected(state):
            raise ValueError(f"{key} would preview {preview}, expected {expected(state)}")
    return states


def window_handle(root):
    if sys.platform == "linux":
        return root.winfo_id()
    # On Windows winfo_id() is Tk's client HWND. Capture its top-level wrapper.
    get_ancestor = ctypes.windll.user32.GetAncestor
    get_ancestor.argtypes = [ctypes.c_void_p, ctypes.c_uint]
    get_ancestor.restype = ctypes.c_void_p
    return get_ancestor(root.winfo_id(), 2)  # GA_ROOT


def display(settings, ready):
    # A disposable client owns the whole GUI thread for exactly one state.
    if sys.platform == "win32":
        ctypes.windll.user32.SetProcessDPIAware()
    root = tk.Tk()
    root.title("Inkwell")
    root.resizable(False, False)
    show(root, settings)

    def mapped():
        if not root.winfo_viewable():
            root.after(15, mapped)
            return
        ready.send(window_handle(root))
        ready.close()

    root.after(50, mapped)
    root.mainloop()


def stop_client(client):
    if client is None:
        return
    # PrintWindow can leave Tcl/Tk unable to process another event. Only stop
    # our own throwaway fixture, without relying on its window message loop.
    if client.is_alive():
        client.terminate()
    client.join(timeout=2)
    if client.is_alive():
        client.kill()
        client.join(timeout=2)
    client.close()


def serve(states, platform, out, session):
    command = ["node", str(CLI), "capture", "--root", str(HERE),
               "--platform", platform, "--out", str(out), "--json"]
    env = {**os.environ, "REFRACT_DESKTOP_RUN": str(session)}
    context = multiprocessing.get_context("spawn")
    process = subprocess.Popen(command, env=env)
    prepared = set()
    cleaned = set()
    deadline = time.monotonic() + 180
    client = None
    try:
        while process.poll() is None:
            if time.monotonic() >= deadline:
                raise TimeoutError("Refract did not finish in three minutes")
            path = next(session.glob("*.request"), None)
            if path is None:
                time.sleep(0.015)
                continue
            item = json.loads(path.read_text(encoding="utf-8"))
            path.unlink()
            key = item["id"]
            if key not in states:
                raise ValueError(f"Unknown state {key}")
            print(f"{item['action']} {key}", file=sys.stderr, flush=True)
            target = 0
            if item["action"] == "prepare" and item["state"] == states[key]:
                if client is not None:
                    raise RuntimeError("The previous client was not cleaned up")
                reader, writer = context.Pipe(duplex=False)
                with reader, writer:
                    settings = item["state"]["preconditions"]
                    client = context.Process(target=display, args=(settings, writer), daemon=True)
                    client.start()
                    writer.close()
                    if not reader.poll(7):
                        raise TimeoutError(f"No visible test window for {key}")
                    target = reader.recv()
                if not target or not client.is_alive():
                    raise RuntimeError(f"No window handle for {key}")
                prepared.add(key)
            elif item["action"] == "cleanup":
                stop_client(client)
                client = None
                cleaned.add(key)
            else:
                raise ValueError(f"Unexpected hook or state payload for {key}")
            pending = path.with_suffix(".writing")
            pending.write_text(str(target), encoding="ascii")
            pending.replace(path.with_suffix(".reply"))
        if process.returncode:
            raise SystemExit(process.returncode)
        if prepared != states.keys() or cleaned != states.keys():
            raise RuntimeError("The hooks did not prepare and clean up all ten states")
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        stop_client(client)


def check_images(root, states, folder):
    report = json.loads((folder / "_capture.json").read_text(encoding="utf-8"))
    if report["captured"] != 10 or report["harness"] != 0:
        raise RuntimeError(f"Incomplete capture report under {folder}")
    if {file.stem for file in folder.glob("*.png")} != states.keys():
        raise RuntimeError(f"Expected exactly ten named captures under {folder}")
    for key, state in states.items():
        image = tk.PhotoImage(master=root, file=str(folder / f"{key}.png"))
        width, height = image.width(), image.height()
        w, h = state["preconditions"]["window"]
        if not (w <= width <= w + 60 and h <= height <= h + 100):
            raise ValueError(f"{key} has unexpected window dimensions {width}x{height}")
        color = bytes.fromhex(expected(state)[1:])
        # Sample inside the actual preview, away from text, borders and OS chrome.
        for x in (0.55, 0.63, 0.72):
            for y in (0.38, 0.45, 0.52):
                pixel = image.get(int(x * width), int(y * height))
                if any(abs(a - b) > 3 for a, b in zip(pixel, color)):
                    raise ValueError(f"{key} expected {expected(state)}, got {pixel}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--out", type=Path, help="Fresh capture directory")
    mode.add_argument("--check", action="store_true", help="Validate the fixture without a display")
    args = parser.parse_args()
    states = load_states()
    if args.check:
        print("Validated ten distinct preview states without opening a window.")
        return
    platform = {"win32": "windows", "linux": "linux"}.get(sys.platform)
    if platform is None:
        parser.error("Use an isolated Windows desktop or an X11 test display")
    out = args.out.resolve()
    folder = out / platform
    if folder.exists():
        parser.error(f"Choose a fresh output directory. {folder} already exists.")
    if not CLI.is_file():
        parser.error("Build the CLI with npm run build first")
    with TemporaryDirectory(prefix="refract-desktop-") as directory:
        serve(states, platform, out, Path(directory))
    root = tk.Tk()
    try:
        root.withdraw()
        check_images(root, states, folder)
    finally:
        root.destroy()
    print(f"Verified ten distinct captures on {platform}.", file=sys.stderr)


if __name__ == "__main__":
    main()
