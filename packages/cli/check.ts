import { existsSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { loadFixtures } from "../diff-core/fixtures.js";
import type { Budget, Config, Finding, Project } from "../model.js";
import { checkContracts } from "../verifiers/contracts.js";
import { checkInteractions } from "../verifiers/interactions.js";
import { checkArchitecture } from "../verifiers/architecture.js";
import { localFile, readDocument, sources } from "./load.js";

function coverage(project: Project, platforms: string[]) {
	const findings: Finding[] = [];
	for (const state of project.states) {
		const contracts = project.rules.contracts.filter((c) =>
			c.states.includes(state.id),
		);
		for (const { id } of state.requiredControls) {
			if (!contracts.some((c) => c.catalogId === id || c.commandId === id))
				findings.push({
					code: "UNMAPPED_CONTROL",
					severity: "error",
					stateId: state.id,
					ruleId: id,
					message: `No contract for required control ${id}.`,
				});
		}
		for (const c of contracts)
			for (const platform of platforms) {
				if (Object.hasOwn(c.platforms, platform)) continue;
				if (
					state.platformExceptions.some(
						(e) => e.platform === platform && e.ruleId === c.id,
					)
				)
					continue;
				findings.push({
					code: "UNMAPPED_PLATFORM",
					severity: "error",
					stateId: state.id,
					ruleId: c.id,
					platform,
					message: `Missing ${platform} pattern or scoped exception for ${c.id}.`,
				});
			}
	}
	return findings;
}

// Auditing resolves verifier IDs without invoking a command found in the repository.
function linkedDiff(project: Project, id: string): boolean {
	const diff = project.config.diff;
	if (!diff || basename(id) !== id || !id.endsWith(".json")) return false;
	const file = localFile(project.root, join(diff.matrix, id));
	const present = (name: string) => {
		const path = localFile(project.root, name);
		return existsSync(path) && statSync(path).isFile();
	};
	if (
		!existsSync(file) ||
		!present(diff.candidate) ||
		(diff.reference && !present(diff.reference))
	)
		return false;
	const fixtures = loadFixtures(file);
	return (
		!!diff.reference || fixtures.every((item) => item.expected !== undefined)
	);
}

function auditLinks(project: Project): Finding[] {
	const { rules } = project;
	const targets = {
		contract: new Set(rules.contracts.map((c) => c.id)),
		interaction: new Set(rules.interactions.map((r) => r.id)),
		pipeline: new Set(rules.pipelines?.map((p) => p.id)),
		architecture: new Set(
			project.config.budgets ? ["direct-ui-doc-mutation"] : [],
		),
	};
	const findings: Finding[] = [];
	for (const inv of project.invariants) {
		const missing = inv.checks.filter(({ kind, id }) =>
			kind === "diff" ? !linkedDiff(project, id) : !targets[kind].has(id),
		);
		if (!inv.checks.length || missing.length) {
			const bad = missing.map((c) => `${c.kind}/${c.id}`).join(", ");
			findings.push({
				code: "UNENFORCED_INVARIANT",
				severity: "error",
				ruleId: inv.id,
				message: bad
					? `Unresolved verifier for ${inv.id}: ${bad}`
					: `${inv.id} has no verifier.`,
			});
		}
		for (const file of inv.files) {
			if (!existsSync(localFile(project.root, file)))
				findings.push({
					code: "MISSING_INVARIANT_FILE",
					severity: "error",
					ruleId: inv.id,
					file,
					message: "No source at this invariant path.",
				});
		}
	}
	return findings;
}

export function budgetFindings(
	current: Budget | undefined,
	counts: Record<string, number>,
	previous?: Budget,
	audit = false,
) {
	const findings: Finding[] = [];
	const increased = (message: string) =>
		findings.push({
			code: "RATCHET_REGRESSION",
			severity: "error",
			ruleId: "direct-ui-doc-mutation",
			message,
		});
	if (!current) {
		if (previous?.mode === "ratchet")
			increased("A ratcheted budget was removed.");
		return findings;
	}
	if (previous?.mode === "ratchet") {
		if (current.mode !== "ratchet")
			increased("The ratchet cannot be disabled.");
		if (current.max > previous.max)
			increased(`Mutation budget grew from ${previous.max} to ${current.max}.`);
		if (previous.baseline) {
			if (!current.baseline)
				increased("Per-platform mutation limits were removed.");
			for (const [platform, max] of Object.entries(current.baseline ?? {})) {
				const before = Object.hasOwn(previous.baseline, platform)
					? previous.baseline[platform]
					: 0;
				if (max > before)
					increased(
						`${platform} mutation limit grew from ${before} to ${max}.`,
					);
			}
		}
	}
	if (audit && current.mode === "ratchet") {
		const total = Object.values(counts).reduce((a, b) => a + b, 0);
		if (total < current.max)
			findings.push({
				code: "BUDGET_DRIFT",
				severity: "warning",
				ruleId: "direct-ui-doc-mutation",
				message: `Lower max from ${current.max} to ${total} and refresh any platform baselines.`,
			});
		for (const [platform, max] of Object.entries(current.baseline ?? {})) {
			if (counts[platform] < max)
				findings.push({
					code: "BUDGET_DRIFT",
					severity: "warning",
					ruleId: "direct-ui-doc-mutation",
					platform,
					message: `Lower the platform baseline from ${max} to ${counts[platform]}.`,
				});
		}
	}
	return findings;
}

export function check(
	project: Project,
	scope: string,
	platform?: string,
	baseline?: string,
) {
	const { rules, config } = project;
	if (platform !== undefined && !Object.hasOwn(config.platforms, platform))
		throw new Error(`Unknown platform '${platform}'`);
	const platforms = platform
		? [platform]
		: Object.keys(config.platforms).sort();
	const files = sources(project, platforms);
	const findings: Finding[] = [];
	let mutations: Record<string, number> | undefined;
	if (scope === "all" || scope === "contracts" || scope === "audit") {
		findings.push(...coverage(project, platforms));
		if (scope !== "audit")
			findings.push(...checkContracts(files, rules.contracts, platforms));
	}
	if (scope === "all" || scope === "architecture" || scope === "audit") {
		const budget = config.budgets?.directUiDocMutation;
		const result = checkArchitecture(
			files,
			{
				budget,
				pipelines: rules.pipelines,
				mutationPatterns: rules.mutationPatterns,
			},
			platforms,
		);
		if (budget) mutations = result.mutations;
		const previous = baseline
			? readDocument<Config>(baseline, "parity.config").budgets
					?.directUiDocMutation
			: undefined;
		findings.push(
			...result.findings,
			...budgetFindings(budget, result.mutations, previous, scope === "audit"),
		);
	}
	if (scope === "all" || scope === "interactions")
		findings.push(...checkInteractions(files, rules.interactions, platforms));
	if (scope === "audit") findings.push(...auditLinks(project));
	return { scope, platforms, files: files.length, mutations, findings };
}
