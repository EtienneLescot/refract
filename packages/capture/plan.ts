import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadProject, localFile, readDocument } from "../cli/load.js";
import type { CaptureSettings } from "../model.js";

interface Scene {
	id: string;
	group?: string;
	surface?: string;
	preconditions?: Record<string, unknown>;
}
interface Standalone {
	platforms: Record<string, CaptureSettings>;
	states: Scene[];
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
}

function readPlan(root: string, platform: string, path?: string) {
	if (path) {
		const plan = readDocument<Standalone>(resolve(root, path), "capture-plan");
		if (!Object.hasOwn(plan.platforms, platform))
			throw new Error(`Unknown platform '${platform}'`);
		return { config: plan.platforms[platform], states: plan.states };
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
	return { config, states: project.states };
}

// Prevent collisions and special device names even for artifacts shared across OSes.
function portableId(id: string) {
	if (
		id.endsWith(".") ||
		/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(id)
	)
		throw new Error(`Unsafe capture name '${id}'`);
}

function select(states: Scene[], filter?: string): Scene[] {
	const keys = new Set<string>();
	for (const { id } of states) {
		portableId(id);
		if (keys.has(id.toLowerCase()))
			throw new Error(`Duplicate or case-colliding state '${id}'`);
		keys.add(id.toLowerCase());
	}
	if (filter === undefined) return states;
	const ids = new Set<string>();
	for (const raw of filter.split(",")) {
		const token = raw.trim();
		const matches = states.filter(({ id }) =>
			token.endsWith("*") ? id.startsWith(token.slice(0, -1)) : id === token,
		);
		if (!matches.length) throw new Error(`No state matches '${token}'`);
		for (const state of matches) ids.add(state.id);
	}
	return states.filter((s) => ids.has(s.id));
}

export function resolvePlan(request: CaptureRequest) {
	const { platform } = request;
	const root = realpathSync(request.root);
	const { config, states } = readPlan(root, platform, request.plan);
	portableId(platform);
	const selected = select(states, request.states);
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
	};
}
export type Plan = ReturnType<typeof resolvePlan>;
