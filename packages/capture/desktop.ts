import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Run } from "./process.js";

const hosts = {
	windows: "win32",
	macos: "darwin",
	x11: "linux",
	wayland: "linux",
} as const;
type Driver = keyof typeof hosts;

// Keep the PowerShell program constant. Both values arrive through the environment.
const printWindow = `
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class RefractWindow {
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect bounds);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);

    public static void Capture(long id, string output) {
        var hwnd = new IntPtr(id);
        if (hwnd == IntPtr.Zero || hwnd == GetDesktopWindow() || !IsWindowVisible(hwnd) || IsIconic(hwnd))
            throw new InvalidOperationException("Expected a visible, non-minimized application window.");
        var previous = SetThreadDpiAwarenessContext(new IntPtr(-4)); // Per-monitor V2
        if (previous == IntPtr.Zero)
            throw new InvalidOperationException("Unable to enable per-monitor DPI awareness.");
        try {
            Rect rect;
            if (!GetWindowRect(hwnd, out rect))
                throw new InvalidOperationException("Unable to measure the target window.");
            int width = checked(rect.Right - rect.Left);
            int height = checked(rect.Bottom - rect.Top);
            if (width <= 0 || height <= 0)
                throw new InvalidOperationException("Empty window bounds.");
            using (var bitmap = new Bitmap(width, height, PixelFormat.Format32bppRgb)) {
                using (var graphics = Graphics.FromImage(bitmap)) {
                    var dc = graphics.GetHdc();
                    try {
                        const uint PW_RENDERFULLCONTENT = 2;
                        if (!PrintWindow(hwnd, dc, PW_RENDERFULLCONTENT))
                            throw new InvalidOperationException("PrintWindow failed.");
                    } finally {
                        graphics.ReleaseHdc(dc);
                    }
                }
                bitmap.Save(output, ImageFormat.Png);
            }
        } finally {
            SetThreadDpiAwarenessContext(previous);
        }
    }
}
'@
[RefractWindow]::Capture([long]$env:REFRACT_HWND, $env:REFRACT_OUTPUT)
`;

function windowId(driver: Exclude<Driver, "wayland">, target: string) {
	const valid =
		/^\d{1,19}$/.test(target) ||
		(driver !== "macos" && /^0x[\da-f]{1,16}$/i.test(target));
	const id = valid ? BigInt(target) : 0n;
	const max = driver === "windows" ? 0x7fff_ffff_ffff_ffffn : 0xffff_ffffn;
	if (id < 1n || id > max)
		throw new Error(`${driver} requires an explicit positive window ID`);
	return id;
}

function validRegion(target: string) {
	const parts =
		/^(-?\d{1,10}),(-?\d{1,10}) ([1-9]\d{0,9})x([1-9]\d{0,9})$/.exec(target);
	if (!parts) return false;
	const [x, y, width, height] = parts.slice(1).map(Number);
	// grim uses signed 32-bit layout coordinates. The far edges must fit too.
	return [x, y, width, height, x + width, y + height].every(
		(n) => n >= -2147483648 && n <= 2147483647,
	);
}

export async function desktopCapture(
	driver: Driver,
	target: string,
	output: string,
	run: Run,
	host: NodeJS.Platform = process.platform,
): Promise<void> {
	if (host !== hosts[driver])
		throw new Error(`${driver} capture requires ${hosts[driver]}`);
	if (!output.trim() || output.includes("\0"))
		throw new Error("Missing capture output path");
	const path = resolve(output);
	if (driver === "wayland") {
		if (!validRegion(target))
			throw new Error("Wayland requires an explicit x,y WIDTHxHEIGHT region");
		await run(["grim", "-g", target, "-t", "png", path]);
		return;
	}
	const id = windowId(driver, target);
	if (driver === "windows") {
		await run(
			[
				"powershell.exe",
				"-NoProfile",
				"-NonInteractive",
				"-Command",
				printWindow,
			],
			{
				REFRACT_HWND: id.toString(),
				REFRACT_OUTPUT: path,
			},
		);
		return;
	}
	if (driver === "macos") {
		await run([
			"/usr/sbin/screencapture",
			"-x",
			"-o",
			"-t",
			"png",
			"-l",
			id.toString(),
			path,
		]);
		return;
	}

	// Reject the root XID too, even if supplied numerically instead of as "root".
	const xid = `0x${id.toString(16)}`;
	const info = await run(["xwininfo", "-id", xid, "-children"], {
		LC_ALL: "C",
	});
	const root = /^\s*Root window id:\s*(0x[\da-f]+)\b/im.exec(info.toString());
	if (!root || BigInt(root[1]) === id)
		throw new Error("Expected an X11 application window");
	// Route stdout to the file ourselves so ImageMagick never interprets the path.
	const png = await run(["import", "-silent", "-window", xid, "png:-"]);
	await writeFile(path, png);
}
