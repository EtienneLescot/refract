import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

export interface Fixture {
	name: string;
	input: unknown;
	expected?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Reject numeric overflows (JSON.parse("1e400") returns Infinity).
export function parseJson(text: string, label: string): unknown {
	try {
		return JSON.parse(text.replace(/^\uFEFF/, ""), (_key, value: unknown) => {
			if (typeof value === "number" && !Number.isFinite(value)) {
				throw new Error("number outside the finite range");
			}
			return value;
		});
	} catch (error) {
		throw new Error(`${label}: invalid JSON (${String(error)})`);
	}
}

const limit = 10_000;

function expand(
	name: string,
	data: Record<string, unknown>,
	remaining: number,
): Fixture[] {
	const { axes, base = {}, goldens } = data;
	if (!isRecord(axes) || !Object.keys(axes).length || !isRecord(base)) {
		throw new Error(
			`${name}: expected non-empty axes and optional base objects`,
		);
	}
	if (
		Object.keys(data).some((key) => !["axes", "base", "goldens"].includes(key))
	) {
		throw new Error(`${name}: matrix keys must be axes, base or goldens`);
	}

	let rows: Record<string, unknown>[] = [{}];
	for (const [key, values] of Object.entries(axes)) {
		if (!Array.isArray(values) || !values.length) {
			throw new Error(`${name}: axis ${key} must be a non-empty array`);
		}
		if (rows.length * values.length > remaining) {
			throw new Error(`${name}: matrix exceeds ${limit} cases`);
		}
		rows = rows.flatMap((row) =>
			values.map((value) => ({ ...row, [key]: value })),
		);
	}
	if (
		goldens !== undefined &&
		(!Array.isArray(goldens) || goldens.length !== rows.length)
	) {
		throw new Error(`${name}: expected ${rows.length} golden snapshots`);
	}
	return rows.map((row, i) => ({
		name: `${name}#${i + 1} ${JSON.stringify(row)}`,
		input: { ...base, ...row },
		expected: goldens?.[i],
	}));
}

export function loadFixtures(path: string): Fixture[] {
	const files = statSync(path).isDirectory()
		? readdirSync(path)
				.filter((file) => file.endsWith(".json"))
				.sort()
				.map((file) => join(path, file))
		: [path];
	const fixtures: Fixture[] = [];
	for (const file of files) {
		const name = basename(file);
		const data = parseJson(readFileSync(file, "utf8"), name);
		if (isRecord(data) && Object.hasOwn(data, "axes")) {
			fixtures.push(...expand(name, data, limit - fixtures.length));
		} else if (isRecord(data) && Object.hasOwn(data, "input")) {
			if (
				Object.keys(data).some((key) => !["input", "expected"].includes(key))
			) {
				throw new Error(
					`${name}: wrap all input fields under input, with optional expected`,
				);
			}
			fixtures.push({ name, input: data.input, expected: data.expected });
		} else {
			fixtures.push({ name, input: data });
		}
		if (fixtures.length > limit)
			throw new Error(`Matrix exceeds ${limit} cases`);
	}
	if (!fixtures.length) throw new Error(`No JSON fixtures found in ${path}`);
	return fixtures;
}
