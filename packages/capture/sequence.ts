import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, open, readFile } from "node:fs/promises";
import { validateDocument } from "../cli/load.js";
import type { FrozenFrameRun, SequenceMetrics } from "../model.js";
import { evaluateSequenceAssertions } from "./assertions.js";

export { evaluateSequenceAssertions };

export const maxVideoBytes = 256 * 1024 * 1024;
const frozenDeltaThreshold = 0.002;

export async function validateMp4File(file: string): Promise<Buffer> {
	const info = await lstat(file);
	if (!info.isFile() || info.size < 16 || info.size > maxVideoBytes)
		throw new Error("Expected a regular MP4 file up to 256 MiB");
	const handle = await open(file, "r");
	try {
		const header = Buffer.alloc(12);
		await handle.read(header, 0, 12, 0);
		if (header.toString("ascii", 4, 8) !== "ftyp")
			throw new Error("Missing MP4 ftyp header");
	} finally {
		await handle.close();
	}
	return readFile(file);
}

function execMedia(
	command: string,
	args: string[],
	timeoutMs: number,
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			shell: false,
			windowsHide: true,
			stdio: ["ignore", "pipe", "pipe"],
		});
		const stdoutChunks: Buffer[] = [];
		let stderr = "";
		let done = false;
		const timer = setTimeout(() => {
			if (done) return;
			done = true;
			child.kill("SIGKILL");
			reject(new Error(`${command} timed out after ${timeoutMs} ms`));
		}, timeoutMs);
		child.on("error", (err: NodeJS.ErrnoException) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			reject(new Error(`Cannot run ${command} (${err.code ?? err.message})`));
		});
		child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
		child.stderr.setEncoding("utf8");
		child.stderr.on("data", (chunk: string) => {
			stderr = (stderr + chunk).slice(-1000);
		});
		child.on("close", (code) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			resolve({
				code: code ?? 1,
				stdout: Buffer.concat(stdoutChunks),
				stderr,
			});
		});
	});
}

function parseFps(rate?: string): number {
	if (!rate) return 0;
	const parts = rate.split("/");
	if (parts.length === 2) {
		const num = Number(parts[0]);
		const den = Number(parts[1]);
		if (Number.isFinite(num) && Number.isFinite(den) && den > 0)
			return Math.round((num / den) * 1000) / 1000;
	}
	const val = Number(rate);
	return Number.isFinite(val) ? val : 0;
}

export function computeFrameStats(
	rawGrayFrames: Buffer,
	frameBytes: number,
	fps: number,
): {
	totalFrames: number;
	frameDeltas: number[];
	frozenFrameRuns: FrozenFrameRun[];
} {
	if (!Number.isFinite(frameBytes) || frameBytes <= 0) {
		throw new RangeError("frameBytes must be a positive number");
	}
	const totalFrames = Math.floor(rawGrayFrames.length / frameBytes);
	const frameDeltas: number[] = [];
	for (let i = 1; i < totalFrames; i++) {
		const prevStart = (i - 1) * frameBytes;
		const currStart = i * frameBytes;
		let sum = 0;
		for (let p = 0; p < frameBytes; p++) {
			sum += Math.abs(
				rawGrayFrames[currStart + p] - rawGrayFrames[prevStart + p],
			);
		}
		const mad = sum / (frameBytes * 255);
		frameDeltas.push(Math.round(mad * 1_000_000) / 1_000_000);
	}
	const frozenFrameRuns: FrozenFrameRun[] = [];
	let runStart: number | null = null;
	let runCount = 1;
	const safeFps = fps > 0 ? fps : 30;
	const flushRun = () => {
		if (runStart !== null && runCount >= 2) {
			frozenFrameRuns.push({
				startFrame: runStart,
				length: runCount,
				startSec: Math.round((runStart / safeFps) * 1000) / 1000,
				durationSec: Math.round((runCount / safeFps) * 1000) / 1000,
			});
		}
		runStart = null;
		runCount = 1;
	};
	for (let i = 0; i < frameDeltas.length; i++) {
		if (frameDeltas[i] <= frozenDeltaThreshold) {
			if (runStart === null) {
				runStart = i;
				runCount = 2;
			} else {
				runCount++;
			}
		} else {
			flushRun();
		}
	}
	flushRun();
	return { totalFrames, frameDeltas, frozenFrameRuns };
}

export async function analyzeSequenceMedia(
	mp4Path: string,
	timeoutMs: number,
	options: {
		stateId?: string;
		platform?: string;
		metricsPath?: string;
		sheetPath?: string;
		bytes?: number;
	} = {},
): Promise<{ metrics: SequenceMetrics; generatedSheet: boolean }> {
	if (options.metricsPath && existsSync(options.metricsPath)) {
		const raw = JSON.parse(await readFile(options.metricsPath, "utf8"));
		const metrics = validateDocument<SequenceMetrics>(raw, "sequence-metrics");
		return { metrics, generatedSheet: false };
	}

	const probe = await execMedia(
		"ffprobe",
		[
			"-v",
			"error",
			"-print_format",
			"json",
			"-show_format",
			"-show_streams",
			mp4Path,
		],
		timeoutMs,
	);
	if (probe.code !== 0) {
		throw new Error(`ffprobe failed (${probe.code}): ${probe.stderr.trim()}`);
	}
	const info = JSON.parse(probe.stdout.toString("utf8")) as {
		format?: { duration?: string };
		streams?: Array<{
			codec_type?: string;
			codec_name?: string;
			width?: number;
			height?: number;
			avg_frame_rate?: string;
			r_frame_rate?: string;
			duration?: string;
			pix_fmt?: string;
		}>;
	};
	const video = info.streams?.find((s) => s.codec_type === "video");
	if (!video?.width || !video.height || !video.codec_name) {
		throw new Error("MP4 contains no valid video stream");
	}
	const audio = info.streams?.find((s) => s.codec_type === "audio");
	const fps =
		parseFps(video.avg_frame_rate) || parseFps(video.r_frame_rate) || 30;
	const duration = Number(video.duration ?? info.format?.duration ?? 0);

	const framesProbe = await execMedia(
		"ffprobe",
		[
			"-v",
			"error",
			"-select_streams",
			"v:0",
			"-show_frames",
			"-show_entries",
			"frame=pts_time,best_effort_timestamp_time",
			"-of",
			"json",
			mp4Path,
		],
		timeoutMs,
	);
	let monotonicTimecode = true;
	if (framesProbe.code === 0) {
		const frameData = JSON.parse(framesProbe.stdout.toString("utf8")) as {
			frames?: Array<{
				pts_time?: string;
				best_effort_timestamp_time?: string;
			}>;
		};
		let prev = -Infinity;
		for (const f of frameData.frames ?? []) {
			const rawTs = f.best_effort_timestamp_time ?? f.pts_time;
			if (rawTs === undefined) continue;
			const ts = Number(rawTs);
			if (!Number.isFinite(ts) || ts < prev - 1e-6) {
				monotonicTimecode = false;
				break;
			}
			prev = ts;
		}
	}

	const decode = await execMedia(
		"ffmpeg",
		["-v", "error", "-i", mp4Path, "-f", "null", "-"],
		timeoutMs,
	);

	const w = 160;
	const h = 90;
	const raw = await execMedia(
		"ffmpeg",
		[
			"-v",
			"error",
			"-i",
			mp4Path,
			"-vf",
			`scale=${w}:${h}:flags=bilinear,format=gray`,
			"-f",
			"rawvideo",
			"pipe:1",
		],
		timeoutMs,
	);
	const stats =
		raw.code === 0
			? computeFrameStats(raw.stdout, w * h, fps)
			: { totalFrames: 0, frameDeltas: [], frozenFrameRuns: [] };

	let generatedSheet = false;
	if (options.sheetPath && !existsSync(options.sheetPath)) {
		const total = Math.max(1, stats.totalFrames);
		const targetTiles = Math.min(8, total);
		const step = Math.max(1, Math.floor(total / targetTiles));
		const cols = Math.min(4, targetTiles);
		const rows = Math.max(1, Math.ceil(targetTiles / cols));
		const sheetRes = await execMedia(
			"ffmpeg",
			[
				"-y",
				"-v",
				"error",
				"-i",
				mp4Path,
				"-vf",
				`select='not(mod(n\\,${step}))',scale=320:-1,tile=${cols}x${rows}`,
				"-frames:v",
				"1",
				options.sheetPath,
			],
			timeoutMs,
		);
		generatedSheet = sheetRes.code === 0 && existsSync(options.sheetPath);
	}

	const metrics: SequenceMetrics = {
		...(options.stateId ? { stateId: options.stateId } : {}),
		...(options.platform ? { platform: options.platform } : {}),
		ffprobe: {
			codec: video.codec_name,
			fps,
			duration: Math.round(duration * 1000) / 1000,
			width: video.width,
			height: video.height,
			audioCodec: audio?.codec_name ?? null,
			hasAudio: Boolean(audio),
			...(video.pix_fmt ? { pixelFormat: video.pix_fmt } : {}),
		},
		frozenFrameRuns: stats.frozenFrameRuns,
		frameDeltas: stats.frameDeltas,
		monotonicTimecode,
		decodeExitCode: decode.code,
		hasAudio: Boolean(audio),
		totalFrames: stats.totalFrames,
		...(options.bytes !== undefined ? { bytes: options.bytes } : {}),
	};
	validateDocument<SequenceMetrics>(metrics, "sequence-metrics");
	return { metrics, generatedSheet };
}
