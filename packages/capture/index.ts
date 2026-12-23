import { existsSync } from "node:fs";
import {
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Sequence, SequenceMetrics } from "../model.js";
import { desktopCapture } from "./desktop.js";
import { mobileCapture } from "./mobile.js";
import {
	type CaptureRequest,
	type Plan,
	type PlanTarget,
	resolvePlan,
	type Scene,
} from "./plan.js";
import { maxBytes, type Run, runner } from "./process.js";
import {
	analyzeSequenceMedia,
	evaluateSequenceAssertions,
	validateMp4File,
} from "./sequence.js";
import { webdriverCapture } from "./webdriver.js";

type Phase = "prepare" | "capture" | "validate" | "cleanup" | "publish";
interface Failure {
	phase: Phase;
	message: string;
}
type Row = { stateId: string } & (
	| {
			status: "captured";
			file: string;
			width: number;
			height: number;
			bytes: number;
			kind?: "sequence";
			metricsFile?: string;
			sheetFile?: string;
			duration?: number;
			fps?: number;
			codec?: string;
			assertionsPassed?: boolean;
			assertionFailures?: string[];
			metrics?: SequenceMetrics;
	  }
	| { status: "harness"; kind?: "sequence"; errors: Failure[] }
	| { status: "planned"; kind?: "sequence"; file: string }
);

async function snapshot(
	config: Plan["config"],
	target: string,
	output: string,
	run: Run,
	timeout: number,
) {
	const { driver } = config;
	switch (driver) {
		case "command":
			if (!config.command)
				throw new Error("A command driver needs command arguments");
			await run(config.command);
			break;
		case "android":
		case "ios-simulator":
			await mobileCapture(driver, target, output, run);
			break;
		case "webdriver":
			await webdriverCapture(target, output, timeout);
			break;
		default:
			await desktopCapture(driver, target, output, run);
	}
}

async function validatedPng(file: string) {
	const info = await lstat(file);
	if (!info.isFile() || info.size > maxBytes)
		throw new Error("Expected a regular PNG file up to 64 MiB");
	const bytes = await readFile(file);
	if (
		bytes.length < 57 ||
		bytes.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452" ||
		bytes.toString("hex", bytes.length - 12) !== "0000000049454e44ae426082"
	)
		throw new Error("Missing or incomplete PNG");
	const width = bytes.readUInt32BE(16);
	const height = bytes.readUInt32BE(20);
	if (!width || !height || width * height > 40000000)
		throw new Error("Invalid dimensions or capture exceeds 40 megapixels");
	const { PNG } = await import("pngjs");
	try {
		PNG.sync.read(bytes, { checkCRC: true });
	} catch {
		throw new Error("PNG decoding failed");
	}
	return { bytes, width, height };
}

function failure(phase: Phase, error: unknown): Failure {
	return {
		phase,
		message: error instanceof Error ? error.message : String(error),
	};
}

async function readTargetFile(
	targetFile: string,
	requestedTarget: string,
): Promise<string | undefined> {
	if (!existsSync(targetFile)) return undefined;
	const stat = await lstat(targetFile);
	if (!stat.isFile() || stat.size > 4096)
		throw new Error("Invalid target file");
	const target = (await readFile(targetFile, "utf8")).trim();
	if (!target || /[\r\n\0]/.test(target))
		throw new Error("Expected one target in REFRACT_TARGET_FILE");
	if (requestedTarget && target !== requestedTarget)
		throw new Error("Prepared target conflicts with the requested target");
	return target;
}

async function captureOneState(
	plan: Plan,
	state: Scene,
	detectedSha256: { value?: string },
): Promise<Row> {
	const { config, platform, root, timeout } = plan;
	const stateId = state.id;
	const work = await mkdtemp(join(tmpdir(), "refract-"));
	const file = `${platform}/${stateId}.png`;
	const output = join(work, "frame.png");
	const targetFile = join(work, "target.txt");
	const stateFile = join(work, "state.json");
	const shaFile = join(work, "binary.sha256");
	const env = {
		REFRACT_PLATFORM: platform,
		REFRACT_STATE_ID: stateId,
		REFRACT_STATE_FILE: stateFile,
		REFRACT_WORK_DIR: work,
		REFRACT_OUTPUT: output,
		REFRACT_TARGET: plan.target,
		REFRACT_TARGET_FILE: targetFile,
		REFRACT_BINARY_SHA256_FILE: shaFile,
	};
	const run = runner(root, env, timeout);
	const errors: Failure[] = [];
	let phase: Phase = "prepare";
	let image: Awaited<ReturnType<typeof validatedPng>> | undefined;
	try {
		await writeFile(stateFile, JSON.stringify(state), "utf8");
		if (config.prepare) await run(config.prepare);
		const preparedTarget = await readTargetFile(targetFile, plan.target);
		if (preparedTarget) env.REFRACT_TARGET = preparedTarget;
		if (config.driver !== "command" && !env.REFRACT_TARGET)
			throw new Error("Preparation did not supply a capture target");
		if (existsSync(output))
			throw new Error("Preparation wrote a frame before the capture step");
		if (config.settleMs) await delay(config.settleMs);
		phase = "capture";
		await snapshot(config, env.REFRACT_TARGET, output, run, timeout);
		if (existsSync(shaFile)) {
			const sha = (await readFile(shaFile, "utf8")).trim().toLowerCase();
			if (sha) detectedSha256.value ??= sha;
		}
		phase = "validate";
		image = await validatedPng(output);
	} catch (error) {
		errors.push(failure(phase, error));
	} finally {
		try {
			if (config.cleanup) await run(config.cleanup);
		} catch (error) {
			errors.push(failure("cleanup", error));
		}
		await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch((e) =>
			errors.push(failure("cleanup", e)),
		);
	}
	if (!image || errors.length) return { stateId, status: "harness", errors };
	try {
		await writeFile(join(plan.dir, `${stateId}.png`), image.bytes, {
			flag: "wx",
		});
		return {
			stateId,
			status: "captured",
			file,
			width: image.width,
			height: image.height,
			bytes: image.bytes.length,
		};
	} catch (error) {
		return { stateId, status: "harness", errors: [failure("publish", error)] };
	}
}

async function captureOneSequence(
	plan: Plan,
	sequence: Sequence,
	detectedSha256: { value?: string },
): Promise<Row> {
	const { config, platform, root, timeout } = plan;
	const stateId = sequence.id;
	const work = await mkdtemp(join(tmpdir(), "refract-seq-"));
	const file = `${platform}/${stateId}.mp4`;
	const metricsRel = `${platform}/${stateId}.metrics.json`;
	const sheetRel = `${platform}/${stateId}.sheet.png`;
	const output = join(work, "sequence.mp4");
	const outputMetrics = join(work, "sequence.metrics.json");
	const outputSheet = join(work, "sequence.sheet.png");
	const targetFile = join(work, "target.txt");
	const stateFile = join(work, "sequence.json");
	const shaFile = join(work, "binary.sha256");
	const env = {
		REFRACT_MODE: "sequence",
		REFRACT_PLATFORM: platform,
		REFRACT_STATE_ID: stateId,
		REFRACT_SEQUENCE_ID: stateId,
		REFRACT_STATE_FILE: stateFile,
		REFRACT_SEQUENCE_FILE: stateFile,
		REFRACT_WORK_DIR: work,
		REFRACT_OUTPUT: output,
		REFRACT_OUTPUT_METRICS: outputMetrics,
		REFRACT_OUTPUT_SHEET: outputSheet,
		REFRACT_TARGET: plan.target,
		REFRACT_TARGET_FILE: targetFile,
		REFRACT_BINARY_SHA256_FILE: shaFile,
	};
	const run = runner(root, env, timeout);
	const errors: Failure[] = [];
	let phase: Phase = "prepare";
	let mp4Bytes: Buffer | undefined;
	let sheetBytes: Buffer | undefined;
	let metrics: SequenceMetrics | undefined;
	try {
		await writeFile(stateFile, JSON.stringify(sequence), "utf8");
		if (config.prepare) await run(config.prepare);
		const preparedTarget = await readTargetFile(targetFile, plan.target);
		if (preparedTarget) env.REFRACT_TARGET = preparedTarget;
		if (
			config.driver !== "command" &&
			!config.sequenceCommand &&
			!env.REFRACT_TARGET
		)
			throw new Error("Preparation did not supply a capture target");
		if (existsSync(output))
			throw new Error("Preparation wrote a sequence before the capture step");
		if (config.settleMs) await delay(config.settleMs);
		phase = "capture";
		const seqCmd = config.sequenceCommand ?? config.command;
		if (!seqCmd)
			throw new Error(
				"Sequence capture requires driver 'command' or capture.sequenceCommand",
			);
		await run(seqCmd);
		if (existsSync(shaFile)) {
			const sha = (await readFile(shaFile, "utf8")).trim().toLowerCase();
			if (sha) detectedSha256.value ??= sha;
		}
		phase = "validate";
		mp4Bytes = await validateMp4File(output);
		const analyzed = await analyzeSequenceMedia(output, timeout, {
			stateId,
			platform,
			metricsPath: outputMetrics,
			sheetPath: outputSheet,
			bytes: mp4Bytes.length,
		});
		metrics = analyzed.metrics;
		if (existsSync(outputSheet)) {
			sheetBytes = (await validatedPng(outputSheet)).bytes;
		}
	} catch (error) {
		errors.push(failure(phase, error));
	} finally {
		try {
			if (config.cleanup) await run(config.cleanup);
		} catch (error) {
			errors.push(failure("cleanup", error));
		}
		await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch((e) =>
			errors.push(failure("cleanup", e)),
		);
	}
	if (!mp4Bytes || !metrics || errors.length) {
		return { stateId, status: "harness", kind: "sequence", errors };
	}
	try {
		await writeFile(join(plan.dir, `${stateId}.mp4`), mp4Bytes, {
			flag: "wx",
		});
		await writeFile(
			join(plan.dir, `${stateId}.metrics.json`),
			`${JSON.stringify(metrics, null, 2)}\n`,
			{ flag: "wx" },
		);
		if (sheetBytes) {
			await writeFile(join(plan.dir, `${stateId}.sheet.png`), sheetBytes, {
				flag: "wx",
			});
		}
		const assertionFailures = evaluateSequenceAssertions(
			metrics,
			sequence.assertions,
		);
		return {
			stateId,
			kind: "sequence",
			status: "captured",
			file,
			metricsFile: metricsRel,
			...(sheetBytes ? { sheetFile: sheetRel } : {}),
			width: metrics.ffprobe.width,
			height: metrics.ffprobe.height,
			duration: metrics.ffprobe.duration,
			fps: metrics.ffprobe.fps,
			codec: metrics.ffprobe.codec,
			bytes: mp4Bytes.length,
			assertionsPassed: assertionFailures.length === 0,
			...(assertionFailures.length ? { assertionFailures } : {}),
			metrics,
		};
	} catch (error) {
		return {
			stateId,
			kind: "sequence",
			status: "harness",
			errors: [failure("publish", error)],
		};
	}
}

async function captureTarget(
	plan: Plan,
	target: PlanTarget,
	detectedSha256: { value?: string },
): Promise<Row> {
	return target.kind === "sequence"
		? captureOneSequence(plan, target.item, detectedSha256)
		: captureOneState(plan, target.item, detectedSha256);
}

export async function capture(request: CaptureRequest) {
	const plan = resolvePlan(request);
	const { platform, config, selected, out, dir } = plan;
	const dryRun = !!request.dryRun;
	if (!dryRun) {
		await mkdir(out, { recursive: true });
		// Reserve this client's output exclusively. Never mix evidence from two runs.
		if (existsSync(dir))
			throw new Error(
				`Capture folder already exists: ${dir}. Choose a fresh --out directory.`,
			);
		await mkdir(dir);
	}
	const detectedSha256: { value?: string } = {
		value:
			plan.binarySha256?.trim().toLowerCase() ||
			process.env.REFRACT_BINARY_SHA256?.trim().toLowerCase() ||
			undefined,
	};
	const results: Row[] = [];
	for (const target of selected) {
		if (dryRun) {
			results.push(
				target.kind === "sequence"
					? {
							stateId: target.item.id,
							kind: "sequence",
							status: "planned",
							file: `${platform}/${target.item.id}.mp4`,
						}
					: {
							stateId: target.item.id,
							status: "planned",
							file: `${platform}/${target.item.id}.png`,
						},
			);
		} else {
			const { group, surface } = target.item;
			results.push({
				...(await captureTarget(plan, target, detectedSha256)),
				...(typeof group === "string" && typeof surface === "string"
					? { group, surface }
					: {}),
			});
		}
	}
	const summary = {
		version: 1,
		platform,
		driver: config.driver,
		dryRun,
		...(detectedSha256.value ? { binarySha256: detectedSha256.value } : {}),
		states: results.length,
		captured: results.filter((r) => r.status === "captured").length,
		harness: results.filter((r) => r.status === "harness").length,
		results,
	};
	if (!dryRun)
		await writeFile(
			join(dir, "_capture.json"),
			`${JSON.stringify(summary, null, 2)}\n`,
			{ flag: "wx" },
		);
	return { ...summary, out };
}
