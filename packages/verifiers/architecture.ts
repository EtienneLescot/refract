import type { Architecture, Finding, SourceFile } from "../model.js";
import { location, pattern, scan } from "./source.js";

const ruleId = "direct-ui-doc-mutation";
const field = String.raw`(?:\s*(?:(?:[?!]?\.|->)\s*\w+|\[[^\]\n]*\]))`;
const assignment = String.raw`(?:=(?![=>])|(?:[+\-*/%|&^]|<<|>>)=|\+\+|--)`;
const mutator = String.raw`(?:[?!]?\.|->)\s*(?:append|push|pop|clear|insert|remove|removeAll|erase|push_back|set)\s*\(`;
const defaults = [
	String.raw`\b(?:doc|document)${field}+\s*${assignment}`,
	String.raw`\b(?:doc|document)${field}*\s*${mutator}`,
];

export function checkArchitecture(
	files: SourceFile[],
	config: Architecture,
	platforms: string[],
): { findings: Finding[]; mutations: Record<string, number> } {
	const findings: Finding[] = [];
	const sources = files.map(scan);
	const patterns = (config.mutationPatterns ?? defaults).map((p) =>
		pattern(p, ruleId),
	);
	const { budget } = config;
	const mutations: Record<string, number> = Object.fromEntries(
		platforms.map((p) => [p, 0]),
	);
	let remaining = budget?.max ?? 0;
	if (budget)
		for (const platform of platforms) {
			const baseline =
				budget.mode === "ratchet" ? budget.baseline?.[platform] : undefined;
			const allowed = Math.min(remaining, baseline ?? Infinity);
			for (const file of sources) {
				if (file.platform !== platform) continue;
				const positions = new Set<number>();
				for (const regex of patterns) {
					for (const match of file.code.matchAll(regex))
						positions.add(match.index);
				}
				for (const index of [...positions].sort((a, b) => a - b)) {
					mutations[platform]++;
					if (mutations[platform] <= allowed) {
						remaining--;
						continue;
					}
					const limit =
						baseline !== undefined && baseline <= allowed
							? `${platform} baseline of ${baseline}`
							: `global budget of ${budget.max}`;
					findings.push({
						...location(file, index),
						platform,
						ruleId,
						code: "DIRECT_UI_DOC_MUTATION",
						severity: "error",
						message: `Direct document mutation exceeds the ${limit}. Dispatch a core command.`,
					});
				}
			}
		}

	for (const pipeline of config.pipelines ?? []) {
		const { platform, id, shared } = pipeline;
		if (!platforms.includes(platform)) continue;
		const entry = pattern(shared, id);
		for (const file of pipeline.consumers) {
			const source = sources.find(
				(f) => f.platform === platform && f.path === file,
			);
			if (source && source.code.search(entry) >= 0) continue;
			findings.push({
				platform,
				file,
				ruleId: id,
				severity: "error",
				code: "PIPELINE_MISMATCH",
				message: source
					? `${file} must use shared pipeline /${shared}/.`
					: `Missing pipeline source ${file}.`,
			});
		}
	}
	return { findings, mutations };
}
