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
import { desktopCapture } from "./desktop.js";
import { mobileCapture } from "./mobile.js";
import { type CaptureRequest, type Plan, resolvePlan } from "./plan.js";
import { maxBytes, type Run, runner } from "./process.js";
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
	  }
	| { status: "harness"; errors: Failure[] }
	| { status: "planned"; file: string }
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

async function captureOne(
	plan: Plan,
	state: Plan["selected"][number],
): Promise<Row> {
	const { config, platform, root, timeout } = plan;
	const stateId = state.id;
	const work = await mkdtemp(join(tmpdir(), "refract-"));
	const file = `${platform}/${stateId}.png`;
	const output = join(work, "frame.png");
	const targetFile = join(work, "target.txt");
	const stateFile = join(work, "state.json");
	const env = {
		REFRACT_PLATFORM: platform,
		REFRACT_STATE_ID: stateId,
		REFRACT_STATE_FILE: stateFile,
		REFRACT_WORK_DIR: work,
		REFRACT_OUTPUT: output,
		REFRACT_TARGET: plan.target,
		REFRACT_TARGET_FILE: targetFile,
	};
	const run = runner(root, env, timeout);
	const errors: Failure[] = [];
	let phase: Phase = "prepare";
	let image: Awaited<ReturnType<typeof validatedPng>> | undefined;
	try {
		await writeFile(stateFile, JSON.stringify(state), "utf8");
		if (config.prepare) await run(config.prepare);
		if (existsSync(targetFile)) {
			const stat = await lstat(targetFile);
			if (!stat.isFile() || stat.size > 4096)
				throw new Error("Invalid target file");
			const target = (await readFile(targetFile, "utf8")).trim();
			if (!target || /[\r\n\0]/.test(target))
				throw new Error("Expected one target in REFRACT_TARGET_FILE");
			if (plan.target && target !== plan.target)
				throw new Error("Prepared target conflicts with the requested target");
			env.REFRACT_TARGET = target;
		}
		if (config.driver !== "command" && !env.REFRACT_TARGET)
			throw new Error("Preparation did not supply a capture target");
		if (existsSync(output))
			throw new Error("Preparation wrote a frame before the capture step");
		if (config.settleMs) await delay(config.settleMs);
		phase = "capture";
		await snapshot(config, env.REFRACT_TARGET, output, run, timeout);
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
	const results: Row[] = [];
	for (const state of selected) {
		if (dryRun)
			results.push({
				stateId: state.id,
				status: "planned",
				file: `${platform}/${state.id}.png`,
			});
		else {
			const { group, surface } = state;
			results.push({
				...(await captureOne(plan, state)),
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
