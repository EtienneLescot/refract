import { existsSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadProject, localFile, readDocument } from "../cli/load.js";
import type { CaptureSettings, Sequence } from "../model.js";

export interface Scene {
	id: string;
	group?: string;
	surface?: string;
	preconditions?: Record<string, unknown>;
}
export type PlanTarget =
	{ kind: "state"; item: Scene } | { kind: "sequence"; item: Sequence };

interface Standalone {
	platforms: Record<string, CaptureSettings>;
	states?: Scene[];
	sequences?: Sequence[];
}
export interface CaptureRequest {
	root: string;
	plan?: string;
	platform: string;
	out: string;
	target?: string;
	states?: string;
	timeout?: number;
	dryRun?: boolean;
	sequences?: boolean;
	sequencesFile?: string;
	onlySequences?: boolean;
	binarySha256?: string;
}

function readPlan(
	root: string,
	platform: string,
	request: CaptureRequest,
): {
	config: CaptureSettings;
	states: Scene[];
	sequences: Sequence[];
} {
	if (request.plan) {
		const plan = readDocument<Standalone>(
			resolve(root, request.plan),
			"capture-plan",
		);
		if (!Object.hasOwn(plan.platforms, platform))
			throw new Error(`Unknown platform '${platform}'`);
		const sequences = request.sequencesFile
			? readDocument<{ sequences: Sequence[] }>(
					localFile(root, request.sequencesFile),
					"sequences",
				).sequences
			: (plan.sequences ?? []);
		return {
			config: plan.platforms[platform],
			states: plan.states ?? [],
			sequences,
		};
	}
	const project = loadProject(root);
	if (!Object.hasOwn(project.config.platforms, platform))
		throw new Error(`Unknown platform '${platform}'`);
	const setting = project.config.platforms[platform].capture;
	if (!setting)
		throw new Error(`Configure platforms.${platform}.capture or use --plan`);
	const config: CaptureSettings =
		typeof setting === "string"
			? { driver: "command", command: [localFile(root, setting)] }
			: setting;
	let sequences = project.sequences ?? [];
	if (request.sequencesFile) {
		sequences = readDocument<{ sequences: Sequence[] }>(
			localFile(root, request.sequencesFile),
			"sequences",
		).sequences;
	} else if (!sequences.length && request.sequences) {
		const fallback = join(root, "parity", "sequences.json");
		if (existsSync(fallback)) {
			sequences = readDocument<{ sequences: Sequence[] }>(
				fallback,
				"sequences",
			).sequences;
		}
	}
	return { config, states: project.states, sequences };
}

// Prevent collisions and special device names even for artifacts shared across OSes.
function portableId(id: string) {
	if (
		id.endsWith(".") ||
		/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(id)
	)
		throw new Error(`Unsafe capture name '${id}'`);
}

function select(targets: PlanTarget[], filter?: string): PlanTarget[] {
	const keys = new Set<string>();
	for (const { item } of targets) {
		portableId(item.id);
		if (keys.has(item.id.toLowerCase()))
			throw new Error(`Duplicate or case-colliding state '${item.id}'`);
		keys.add(item.id.toLowerCase());
	}
	if (filter === undefined) return targets;
	const ids = new Set<string>();
	for (const raw of filter.split(",")) {
		const token = raw.trim();
		const matches = targets.filter(({ item }) =>
			token.endsWith("*")
				? item.id.startsWith(token.slice(0, -1))
				: item.id === token,
		);
		if (!matches.length) throw new Error(`No state matches '${token}'`);
		for (const match of matches) ids.add(match.item.id);
	}
	return targets.filter((t) => ids.has(t.item.id));
}

export function resolvePlan(request: CaptureRequest) {
	const { platform } = request;
	const root = realpathSync(request.root);
	const { config, states, sequences } = readPlan(root, platform, request);
	portableId(platform);
	const includeSequences =
		Boolean(request.sequences) ||
		Boolean(request.sequencesFile) ||
		Boolean(request.onlySequences) ||
		(states.length === 0 && sequences.length > 0);
	const targets: PlanTarget[] = [];
	if (!request.onlySequences) {
		for (const item of states) targets.push({ kind: "state", item });
	}
	if (includeSequences) {
		for (const item of sequences) {
			if (!item.platforms || item.platforms.includes(platform)) {
				targets.push({ kind: "sequence", item });
			}
		}
	}
	const selected = select(targets, request.states);
	const timeout = request.timeout ?? config.timeoutMs ?? 30000;
	if (!Number.isInteger(timeout) || timeout < 1 || timeout > 3600000)
		throw new Error("Timeout must be an integer from 1 to 3600000 ms");
	const target = request.target ?? config.target ?? "";
	if (config.driver !== "command" && !config.prepare) {
		if (!target)
			throw new Error(
				"Set --target or configure a prepare hook to supply a target",
			);
		if (selected.length !== 1)
			throw new Error(
				"Use a prepare hook for multiple states or select one pre-staged state with --states",
			);
	}
	const out = resolve(root, request.out);
	return {
		platform,
		config,
		selected,
		root,
		timeout,
		target,
		out,
		dir: join(out, platform),
		binarySha256: request.binarySha256,
	};
}
export type Plan = ReturnType<typeof resolvePlan>;
