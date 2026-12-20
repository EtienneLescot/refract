import type { SourceFile } from "../model.js";

export interface ScannedFile extends SourceFile {
	/** Source without comments or string contents. Both views keep UTF-16 offsets. */
	code: string;
}

function blank(value: string) {
	return value.replace(/[^\r\n]/g, " ");
}

/** Skip quoted comment markers and preserve string values for catalog checks. */
export function scan(file: SourceFile): ScannedFile {
	const source = file.text;
	const token =
		/\/\/[^\r\n]*|\/\*|"""|(#+)"|"(?:\\[\s\S]|[^"\\])*"|'(?:\\.|[^'\\\r\n])'/g;
	let text = "";
	let code = "";
	let from = 0;
	for (;;) {
		const match = token.exec(source);
		if (!match) break;
		const [opening, hashes] = match;
		if (opening === "/*") {
			// Swift, Rust and Kotlin permit nested block comments.
			const delimiter = /\/\*|\*\//g;
			delimiter.lastIndex = token.lastIndex;
			let depth = 1;
			while (depth) {
				const next = delimiter.exec(source);
				if (!next) break;
				depth += next[0] === "/*" ? 1 : -1;
			}
			token.lastIndex = depth ? source.length : delimiter.lastIndex;
		} else if (opening === '"""' || hashes) {
			const closing = hashes ? `"${hashes}` : opening;
			const end = source.indexOf(closing, token.lastIndex);
			token.lastIndex = end < 0 ? source.length : end + closing.length;
		}
		const prefix = source.slice(from, match.index);
		const value = source.slice(match.index, token.lastIndex);
		const masked = blank(value);
		text += prefix + (opening.startsWith("/") ? masked : value);
		code += prefix + masked;
		from = token.lastIndex;
	}
	const tail = source.slice(from);
	return { ...file, text: text + tail, code: code + tail };
}

export function scope(
	files: ScannedFile[],
	platform: string,
	paths?: string[],
) {
	const selected = files.filter(
		(f) => f.platform === platform && (!paths || paths.includes(f.path)),
	);
	const missing =
		paths?.filter((path) => !selected.some((f) => f.path === path)) ?? [];
	return { selected, missing };
}

export function pattern(value: string | undefined, id: string): RegExp {
	if (!value) throw new Error(`${id} requires a non-empty pattern`);
	try {
		return new RegExp(value, "gm");
	} catch (error) {
		throw new Error(`${id}: ${String(error)}`);
	}
}

export function location(file: SourceFile, index: number) {
	return {
		file: file.path,
		line: file.text.slice(0, index).split("\n").length,
	};
}
