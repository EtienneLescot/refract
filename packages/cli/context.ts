import { existsSync } from "node:fs";
import { isAbsolute, posix, relative } from "node:path";
import type { Project } from "../model.js";
import { localFile } from "./load.js";

export function context(project: Project, query: string) {
	const { config, rules } = project;
	const path = posix.normalize(
		(isAbsolute(query) ? relative(project.root, query) : query).replaceAll(
			"\\",
			"/",
		),
	);
	const state = project.states.find((s) => s.id === query);
	const sequence = (project.sequences ?? []).find((s) => s.id === query);
	const domain =
		!state && !sequence && project.invariants.some((i) => i.domain === query);
	const fromFile = !state && !sequence && !domain;
	const contractsForPath = rules.contracts.filter((c) =>
		Object.values(c.platforms).some((p) => p.files?.includes(path)),
	);
	const interactionsForPath = rules.interactions.filter((r) =>
		r.files?.includes(path),
	);
	const pipelinesForPath = (rules.pipelines ?? []).filter((p) =>
		p.consumers.includes(path),
	);
	const direct = new Set(
		[...contractsForPath, ...interactionsForPath, ...pipelinesForPath].map(
			(r) => r.id,
		),
	);
	const invariants = project.invariants.filter((i) =>
		state || sequence
			? i.states.includes(query)
			: domain
				? i.domain === query
				: i.files.includes(path) || i.checks.some((c) => direct.has(c.id)),
	);
	const stateIds = new Set(
		state ? [query] : invariants.flatMap((i) => i.states),
	);
	if (fromFile)
		for (const contract of contractsForPath)
			for (const id of contract.states) stateIds.add(id);
	const states = project.states.filter((s) => stateIds.has(s.id));
	const sequences = (project.sequences ?? []).filter(
		(s) => s.id === query || stateIds.has(s.id),
	);
	const checks = new Set(invariants.flatMap((i) => i.checks.map((c) => c.id)));
	const selected = (r: { id: string }) =>
		checks.has(r.id) || (fromFile && direct.has(r.id));
	const contracts = rules.contracts.filter(
		(c) => selected(c) || c.states.some((id) => stateIds.has(id)),
	);
	const interactions = rules.interactions.filter(selected);
	const pipelines = rules.pipelines?.filter(selected) ?? [];
	if (
		!states.length &&
		!sequences.length &&
		!invariants.length &&
		!interactions.length &&
		!pipelines.length
	)
		throw new Error(
			`No state, invariant domain or indexed file matches '${query}'`,
		);
	const applies = (rule: { id: string }) =>
		states.some((s) => !s.rubric || s.rubric.includes(rule.id)) ||
		sequences.some((s) => !s.rubric || s.rubric.includes(rule.id));
	const rubric = {
		adaptations: project.rubric.adaptations.filter(applies),
		redLines: project.rubric.redLines.filter(applies),
	};
	const root = config.reference?.root;
	const captures = root
		? states.map((s) => {
				const file = posix.join(root, `${s.id}.png`);
				return {
					stateId: s.id,
					file,
					available: existsSync(localFile(project.root, file)),
				};
			})
		: [];
	const diff = invariants.some((i) => i.checks.some((c) => c.kind === "diff"))
		? config.diff
		: undefined;
	const budget = checks.has("direct-ui-doc-mutation")
		? config.budgets?.directUiDocMutation
		: undefined;
	return {
		query,
		states,
		...(sequences.length ? { sequences } : {}),
		invariants,
		contracts,
		interactions,
		pipelines,
		budget,
		diff,
		rubric,
		captures,
	};
}
