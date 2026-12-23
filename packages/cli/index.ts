#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { diffCore } from "../diff-core/index.js";
import { generateGallery } from "../gallery/index.js";
import { runGate } from "../gate/index.js";
import { check } from "./check.js";
import { context } from "./context.js";
import { initProject } from "./init.js";
import { loadProject, packageRoot } from "./load.js";

const help = `Refract · One spec, refracted into pure native apps.

  parity init
  parity check [contracts|architecture|interactions] [--strict] [--platform <id>] [--baseline <config>]
  parity context <stateId|domain|file>
  parity audit [--strict] [--baseline <config>]
  parity diff-core --matrix <file|dir> --cand <cmd> [--ref <cmd>] [--tolerance <n>] [--timeout <ms>]
  parity capture --platform <id> --out <dir> [--plan <file>] [--states <ids>] [--sequences] [--sequences-file <file>] [--only-sequences] [--binary-sha256 <sha>] [--target <id>] [--timeout <ms>] [--dry-run]
  parity gallery [--before <dir>] --after <dir> --out <dir> [--reference <dir>]
  parity gate --root <dir> --after <dir> [--prev <prev-gate-or-capture.json>] [--changed-files <file>] [--waivers <waivers.json>] [--expected-sha256 <platform=sha,...>] [--json]

All commands accept --root <dir> and --json. Paths are relative to the project root.
Use --help or --version. Exit 0 for success, 1 for findings, 2 for a usage or harness error.`;

const options = {
	root: { type: "string" },
	json: { type: "boolean" },
	help: { type: "boolean", short: "h" },
	version: { type: "boolean", short: "v" },
	platform: { type: "string" },
	strict: { type: "boolean" },
	baseline: { type: "string" },
	matrix: { type: "string" },
	ref: { type: "string" },
	cand: { type: "string" },
	tolerance: { type: "string" },
	timeout: { type: "string" },
	plan: { type: "string" },
	states: { type: "string" },
	target: { type: "string" },
	"dry-run": { type: "boolean" },
	before: { type: "string" },
	after: { type: "string" },
	out: { type: "string" },
	reference: { type: "string" },
	sequences: { type: "boolean" },
	"sequences-file": { type: "string" },
	"only-sequences": { type: "boolean" },
	"binary-sha256": { type: "string" },
	prev: { type: "string" },
	"changed-files": { type: "string" },
	waivers: { type: "string" },
	"expected-sha256": { type: "string" },
} as const;
const allowed: Record<string, string[]> = {
	init: [],
	check: ["platform", "strict", "baseline"],
	context: [],
	audit: ["strict", "baseline"],
	"diff-core": ["matrix", "ref", "cand", "tolerance", "timeout"],
	capture: [
		"platform",
		"out",
		"plan",
		"states",
		"target",
		"timeout",
		"dry-run",
		"sequences",
		"sequences-file",
		"only-sequences",
		"binary-sha256",
	],
	gallery: ["before", "after", "out", "reference"],
	gate: ["after", "prev", "changed-files", "waivers", "expected-sha256"],
};

const args = process.argv.slice(2);
let json = args.includes("--json");
let command = args[0] ?? "help";
function report(payload: object, text: string, exit = 0) {
	process.exitCode = exit;
	console.log(
		json ? JSON.stringify({ command, ok: exit === 0, ...payload }) : text,
	);
}
function required(name: string, value?: string) {
	if (!value?.trim()) throw new Error(`Missing --${name}`);
	return value;
}
function numeric(name: string, value?: string) {
	if (value === undefined) return undefined;
	required(name, value);
	if (!Number.isFinite(Number(value)))
		throw new Error(`Invalid number for --${name}`);
	return Number(value);
}
async function main() {
	const { values: v, positionals } = parseArgs({
		args,
		options,
		allowPositionals: true,
		strict: true,
	});
	json = !!v.json;
	command = positionals[0] ?? "help";
	if (v.version) {
		const { version } = JSON.parse(
			readFileSync(join(packageRoot, "package.json"), "utf8"),
		);
		return report({ version }, version);
	}
	if (v.help || (command === "help" && (!args.length || positionals.length)))
		return report({ help }, help);
	if (!Object.hasOwn(allowed, command))
		throw new Error(
			`Unknown or missing command '${command}'. Try parity --help.`,
		);
	for (const [key, value] of Object.entries(v)) {
		if (!["root", "json", ...allowed[command]].includes(key))
			throw new Error(`${command} does not accept --${key}`);
		if (typeof value === "string") required(key, value);
	}
	if (positionals.length > (["check", "context"].includes(command) ? 2 : 1))
		throw new Error(`Too many arguments for ${command}`);
	const root = resolve(v.root ?? ".");
	const file = (path: string) => resolve(root, path);
	const arg = positionals[1];
	switch (command) {
		case "init": {
			const result = initProject(root);
			return report(
				result,
				`Created ${result.created.length} files in ${root}.\n${result.notice}`,
			);
		}
		case "check":
		case "audit": {
			const scope = command === "audit" ? "audit" : (arg ?? "all");
			if (
				command === "check" &&
				!["all", "contracts", "architecture", "interactions"].includes(scope)
			)
				throw new Error(`Unknown check: ${scope}`);
			if (v.baseline && !["architecture", "audit", "all"].includes(scope))
				throw new Error("--baseline requires an architecture check or audit");
			const result = check(
				loadProject(root),
				scope,
				v.platform,
				v.baseline ? file(v.baseline) : undefined,
			);
			const failures = result.findings.filter(
				(f) => v.strict || f.severity === "error",
			);
			const lines = result.findings.map((f) => {
				const where = [f.platform, f.file, f.line, f.stateId]
					.filter(Boolean)
					.join(":");
				return `${f.severity.toUpperCase()} ${f.code} ${where} ${f.message}`;
			});
			lines.push(
				`${result.files} sources · ${result.platforms.length} platforms · ${result.findings.length} findings · ${failures.length} blocking`,
			);
			return report(result, lines.join("\n"), failures.length ? 1 : 0);
		}
		case "context": {
			if (!arg) throw new Error("Expected state ID, domain or path");
			const result = context(loadProject(root), arg);
			return report(result, JSON.stringify(result, null, 2));
		}
		case "diff-core": {
			const result = await diffCore({
				cwd: root,
				matrix: required("matrix", v.matrix),
				ref: v.ref,
				cand: required("cand", v.cand),
				tolerance: numeric("tolerance", v.tolerance),
				timeoutMs: numeric("timeout", v.timeout),
			});
			const lines = result.differences.map(
				(d) =>
					`${d.fixture} ${d.path || "<root>"} (${d.kind}) expected ${JSON.stringify(d.expected) ?? "<absent>"}, got ${JSON.stringify(d.actual) ?? "<absent>"}`,
			);
			lines.push(
				`${result.failed}/${result.cases} cases diverged · ${result.differences.length} differences`,
			);
			return report(result, lines.join("\n"), result.failed ? 1 : 0);
		}
		case "capture": {
			const { capture } = await import("../capture/index.js");
			const result = await capture({
				root,
				platform: required("platform", v.platform),
				out: required("out", v.out),
				plan: v.plan,
				states: v.states,
				target: v.target,
				timeout: numeric("timeout", v.timeout),
				dryRun: v["dry-run"],
				sequences: v.sequences,
				sequencesFile: v["sequences-file"],
				onlySequences: v["only-sequences"],
				binarySha256: v["binary-sha256"],
			});
			const lines = result.results.map((r) =>
				r.status === "harness"
					? `HARNESS ${r.stateId} ${r.errors.map((e) => `${e.phase} ${e.message}`).join(" | ")}`
					: `${r.status.toUpperCase()} ${r.file}`,
			);
			lines.push(
				`${result.states} states · ${result.captured} captured · ${result.harness} harness issues`,
			);
			return report(result, lines.join("\n"), result.harness ? 2 : 0);
		}
		case "gallery": {
			const project = existsSync(join(root, "parity.config.json"))
				? loadProject(root)
				: undefined;
			const out = file(required("out", v.out));
			const result = generateGallery({
				before: v.before ? file(v.before) : undefined,
				after: file(required("after", v.after)),
				out,
				reference: v.reference ? file(v.reference) : undefined,
				states: project?.states,
				sequences: project?.sequences,
				platforms: project ? Object.keys(project.config.platforms) : undefined,
			});
			const mediaLabel = result.videos
				? `${result.images} screenshots · ${result.videos} videos`
				: `${result.images} screenshots`;
			return report(
				{ ...result, out },
				`${result.states} states · ${mediaLabel} · ${result.missing} unavailable\n${join(out, "index.html")}`,
			);
		}
		case "gate": {
			const verdict = runGate({
				root,
				after: required("after", v.after),
				prev: v.prev,
				changedFiles: v["changed-files"],
				waivers: v.waivers,
				expectedSha256: v["expected-sha256"],
			});
			const lines = verdict.matrix.map(
				(row) =>
					`${row.status} ${row.priority} ${row.gate} ${row.platform}:${row.scenarioId}${row.reason ? ` — ${row.reason}` : ""}`,
			);
			lines.push(
				`Verdict: ${verdict.verdict} (${verdict.counts.pass} pass, ${verdict.counts.carriedOver} carried-over, ${verdict.counts.waived} waived, ${verdict.counts.fail} fail, ${verdict.counts.stale} stale, ${verdict.counts.missing} missing)`,
			);
			return report(
				verdict,
				lines.join("\n"),
				verdict.verdict === "PROMOTE_READY" ? 0 : 1,
			);
		}
	}
}

main().catch((error: unknown) => {
	const message = error instanceof Error ? error.message : String(error);
	if (json) report({ error: { code: "HARNESS_ERROR", message } }, message, 2);
	else {
		console.error(`parity: ${message}`);
		process.exitCode = 2;
	}
});
