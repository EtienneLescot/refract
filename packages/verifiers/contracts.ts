import type { Contract, Finding, SourceFile } from "../model.js";
import { location, pattern, scan, scope } from "./source.js";

export function checkContracts(
	files: SourceFile[],
	contracts: Contract[],
	platforms: string[],
): Finding[] {
	const findings: Finding[] = [];
	const sources = files.map(scan);
	for (const contract of contracts) {
		for (const platform of platforms) {
			if (!Object.hasOwn(contract.platforms, platform)) continue;
			const rule = contract.platforms[platform];
			const base = {
				platform,
				ruleId: contract.id,
				severity: "error" as const,
				...(contract.states.length === 1 && { stateId: contract.states[0] }),
			};
			const { selected, missing } = scope(sources, platform, rule.files);
			for (const file of missing) {
				findings.push({
					...base,
					code: "CONTRACT_FILE_MISSING",
					file,
					message: `Cannot check ${contract.id} in missing source ${file}.`,
				});
			}

			const required = pattern(rule.pattern, contract.id);
			const prohibited = rule.forbid?.map((p) => pattern(p, contract.id)) ?? [];
			const min = rule.min ?? 1;
			const max = rule.max ?? Infinity;
			let count = 0;
			let excess: ReturnType<typeof location> | undefined;
			for (const file of selected) {
				for (const match of file.text.matchAll(required)) {
					count++;
					if (count === max + 1) excess = location(file, match.index);
				}
				for (const regex of prohibited) {
					for (const match of file.text.matchAll(regex)) {
						findings.push({
							...base,
							...location(file, match.index),
							code: "CONTRACT_FORBIDDEN",
							message: `${contract.id} forbids /${regex.source}/.`,
						});
					}
				}
			}
			if (count > max || (!missing.length && count < min)) {
				const range =
					min === max
						? min
						: max === Infinity
							? `at least ${min}`
							: `${min}–${max}`;
				findings.push({
					...base,
					...(excess ?? (selected.length === 1 && { file: selected[0].path })),
					code: "CONTRACT_CARDINALITY",
					message: `${contract.id} requires ${range} matches of /${required.source}/, found ${count}.`,
				});
			}
		}
	}
	return findings;
}
