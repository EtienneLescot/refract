import type { Finding, InteractionRule, SourceFile } from "../model.js";
import { location, pattern, scan, scope } from "./source.js";

/** Match grouping tokens once per source. Quoted and commented delimiters are blank. */
function delimiters(code: string) {
	const pairs = new Map<number, number>();
	const stack: number[] = [];
	for (const { index } of code.matchAll(/[()[\]{}]/g)) {
		if ("([{".includes(code[index])) {
			stack.push(index);
		} else {
			const start = stack.pop();
			if (
				start !== undefined &&
				"([{".indexOf(code[start]) === ")]}".indexOf(code[index])
			) {
				pairs.set(start, index);
			}
		}
	}
	return pairs;
}

/** Visit top-level tokens only, skipping argument lists and nested closures. */
function* outer(pairs: Map<number, number>, start: number, end: number) {
	for (let i = start; i < end; i = (pairs.get(i) ?? i) + 1) yield i;
}

function expressionEnd(
	code: string,
	pairs: Map<number, number>,
	start: number,
) {
	for (const i of outer(pairs, start, code.length)) {
		if (";,)]}".includes(code[i])) return i;
		if (code[i] === "\n" && !/^\s*(?:[.{(]|label\s*:)/.test(code.slice(i + 1)))
			return i;
	}
	return code.length;
}

function coversFrame(
	code: string,
	pairs: Map<number, number>,
	start: number,
	end: number,
) {
	// A modifier on a child inside HStack (or inside the action) cannot cover the label.
	const shape =
		/\.\s*contentShape\s*\(\s*(?:\.interaction\s*,\s*)?(?:SwiftUI\.)?Rectangle\s*\(\s*\)\s*\)/y;
	const resize = /\.\s*(?:frame|padding|fixedSize|contentShape)\s*\(/y;
	function covered(from: number, to: number, hasShape = false) {
		for (const i of outer(pairs, from, to)) {
			if (code[i] !== ".") continue;
			shape.lastIndex = resize.lastIndex = i;
			if (resize.test(code)) hasShape = shape.test(code);
		}
		return hasShape;
	}

	let labelCovered = false;
	const first = /\S/g;
	first.lastIndex = start + "Button".length;
	const opener = first.exec(code)?.index;
	if (opener === undefined) return false;
	const argsEnd = code[opener] === "(" ? pairs.get(opener) : undefined;
	const label = /\blabel\s*:\s*\{/y;
	// Support both Button(action: ..., label: { ... }) and trailing label closures.
	for (const i of outer(pairs, argsEnd ? opener + 1 : opener, end)) {
		label.lastIndex = i;
		if (code[i] === "l" && label.test(code)) {
			const brace = label.lastIndex - 1;
			labelCovered = covered(brace + 1, pairs.get(brace) ?? end);
			break;
		}
	}
	if (argsEnd && /\baction\s*:/.test(code.slice(opener, argsEnd))) {
		first.lastIndex = argsEnd + 1;
		const brace = first.exec(code)?.index;
		if (brace !== undefined && brace < end && code[brace] === "{") {
			labelCovered = covered(brace + 1, pairs.get(brace) ?? end);
		}
	}
	return covered(opener, end, labelCovered);
}

export function checkInteractions(
	files: SourceFile[],
	rules: InteractionRule[],
	platforms: string[],
): Finding[] {
	const findings: Finding[] = [];
	const sources = files.map(scan);
	const blocks = new Map<SourceFile, Map<number, number>>();
	for (const rule of rules) {
		const { id, platform, kind } = rule;
		if (!platforms.includes(platform)) continue;
		const base = { platform, ruleId: id };
		const { selected, missing } = scope(sources, platform, rule.files);
		for (const file of missing) {
			findings.push({
				...base,
				file,
				severity: "error",
				code: "INTERACTION_FILE_MISSING",
				message: `Cannot check ${id} in missing source ${file}.`,
			});
		}

		const swift = kind === "swift-button";
		const trigger = swift
			? /\bButton\b(?=\s*[({])/g
			: pattern(rule.pattern, id);
		const expected = kind === "require" ? pattern(rule.expect, id) : undefined;
		for (const file of selected) {
			const source = swift ? file.code : file.text;
			for (const match of source.matchAll(trigger)) {
				const start = match.index;
				const at = () => ({
					...base,
					...location(file, start),
					severity: rule.severity ?? "error",
				});
				if (kind === "forbid") {
					findings.push({
						...at(),
						code: "INTERACTION_FORBIDDEN",
						message: rule.message ?? `${id} forbids /${rule.pattern}/.`,
					});
					continue;
				}
				let pairs = blocks.get(file);
				if (!pairs) {
					pairs = delimiters(file.code);
					blocks.set(file, pairs);
				}
				const end = expressionEnd(file.code, pairs, start);
				if (swift && !coversFrame(file.code, pairs, start, end)) {
					findings.push({
						...at(),
						code: "SWIFT_BUTTON_HIT_TARGET",
						message:
							rule.message ??
							"Apply .contentShape(Rectangle()) after sizing the outer button label.",
					});
				} else if (expected && source.slice(start, end).search(expected) < 0) {
					findings.push({
						...at(),
						code: "INTERACTION_REQUIRED",
						message:
							rule.message ?? `${id} expects /${rule.expect}/ on this control.`,
					});
				}
			}
		}
	}
	return findings;
}
