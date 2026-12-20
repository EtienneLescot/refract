import { spawn } from "node:child_process";
import { basename } from "node:path";

export type Run = (
	argv: string[],
	env?: Record<string, string>,
) => Promise<Buffer>;

export const maxBytes = 64 * 1024 * 1024;

// No shell expansion. Binary stdout (e.g. adb) must survive unchanged.
export function runner(
	cwd: string,
	variables: Record<string, string>,
	timeoutMs: number,
): Run {
	return ([file, ...args], extra = {}) =>
		new Promise((resolve, reject) => {
			const label = basename(file);
			const child = spawn(file, args, {
				cwd,
				env: { ...process.env, ...variables, ...extra },
				shell: false,
				windowsHide: true,
				stdio: ["ignore", "pipe", "pipe"],
				detached: process.platform !== "win32",
			});
			let bytes = 0;
			let stderr = "";
			const chunks: Buffer[] = [];
			let finished = false;
			const finish = (error?: Error) => {
				if (finished) return;
				finished = true;
				clearTimeout(timer);
				if (error) reject(error);
				else resolve(Buffer.concat(chunks));
			};
			const stop = (reason: string) => {
				if (finished) return;
				if (child.pid && process.platform !== "win32") {
					try {
						process.kill(-child.pid, "SIGKILL");
					} catch {
						child.kill("SIGKILL");
					}
				} else child.kill("SIGKILL");
				child.stdout.destroy();
				child.stderr.destroy();
				finish(new Error(`${label}: ${reason}`));
			};
			const timer = setTimeout(
				() => stop(`timed out after ${timeoutMs} ms`),
				timeoutMs,
			);
			child.on("error", (error: NodeJS.ErrnoException) =>
				finish(
					new Error(`Cannot run ${label} (${error.code ?? "spawn error"})`),
				),
			);
			child.stdout.on("data", (chunk: Buffer) => {
				bytes += chunk.length;
				if (bytes > maxBytes) return stop("output exceeds 64 MiB");
				chunks.push(chunk);
			});
			child.stderr.setEncoding("utf8");
			child.stderr.on("data", (chunk: string) => {
				stderr = (stderr + chunk).slice(-600);
			});
			child.on("close", (code, signal) => {
				if (code === 0) finish();
				else
					finish(
						new Error(
							`${label} failed (${code ?? signal}) ${stderr.trim()}`.trim(),
						),
					);
			});
		});
}
