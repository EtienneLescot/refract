import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { compare, type Difference } from "./compare.js";
import { type Fixture, loadFixtures, parseJson } from "./fixtures.js";

export type { Difference } from "./compare.js";

export interface DiffCoreOptions {
	cwd: string;
	matrix: string;
	ref?: string;
	cand: string;
	tolerance?: number;
	timeoutMs?: number;
}

interface Command {
	file: string;
	args: string[];
	role: string;
}

// Only group quoted paths and arguments. Never pass a fixture or command to a shell.
function command(text: string, role: string): Command {
	const words: string[] = [];
	let word = "";
	let quote = "";
	let started = false;
	for (const char of text) {
		if (quote) {
			if (char === quote) quote = "";
			else word += char;
		} else if (/\s/u.test(char)) {
			if (started) words.push(word);
			word = "";
			started = false;
		} else {
			started = true;
			if (char === '"' || char === "'") quote = char;
			else word += char;
		}
	}
	if (quote) throw new Error(`${role}: unclosed quote in command`);
	if (started) words.push(word);
	const [file, ...args] = words;
	if (!file) throw new Error(`${role}: missing command`);
	return { file, args, role };
}

async function run(
	cmd: Command,
	fixture: Fixture,
	cwd: string,
	timeout: number,
): Promise<unknown> {
	const label = `${cmd.role} (${fixture.name})`;
	const output = await new Promise<string>((accept, reject) => {
		const child = execFile(
			cmd.file,
			cmd.args,
			{
				cwd,
				windowsHide: true,
				timeout,
				killSignal: "SIGKILL",
				maxBuffer: 8 * 1024 * 1024,
			},
			(error, stdout, stderr) => {
				if (!error) return accept(stdout);
				const reason = error.killed
					? `timeout after ${timeout} ms`
					: `failed (${error.code ?? error.signal})`;
				reject(
					new Error(
						`${label}: ${reason} ${stderr.trim().slice(0, 500)}`.trim(),
					),
				);
			},
		);
		// A command may fail before the pipe has accepted its input.
		child.stdin?.on("error", (error) =>
			reject(new Error(`${label}: stdin: ${error.message}`)),
		);
		child.stdin?.end(`${JSON.stringify(fixture.input)}\n`);
	});
	return parseJson(output, label);
}

export async function diffCore(options: DiffCoreOptions): Promise<{
	cases: number;
	failed: number;
	differences: Difference[];
}> {
	const { cwd, matrix, ref, cand, tolerance = 0, timeoutMs = 5000 } = options;
	if (!Number.isFinite(tolerance) || tolerance < 0) {
		throw new Error("Tolerance must be finite and non-negative");
	}
	if (
		!Number.isInteger(timeoutMs) ||
		timeoutMs <= 0 ||
		timeoutMs > 2_147_483_647
	) {
		throw new Error(
			"Timeout must be a positive 32-bit integer in milliseconds",
		);
	}
	const reference = ref === undefined ? undefined : command(ref, "reference");
	const candidate = command(cand, "candidate");
	const fixtures = loadFixtures(resolve(cwd, matrix));
	if (!reference) {
		const missing = fixtures.find((fixture) => fixture.expected === undefined);
		if (missing)
			throw new Error(`${missing.name}: missing golden snapshot or --ref`);
	}

	const differences: Difference[] = [];
	let failed = 0;
	for (const fixture of fixtures) {
		const [expected, actual] = await Promise.allSettled([
			reference ? run(reference, fixture, cwd, timeoutMs) : fixture.expected,
			run(candidate, fixture, cwd, timeoutMs),
		]);
		if (expected.status === "rejected") throw expected.reason;
		if (actual.status === "rejected") throw actual.reason;
		const delta = compare(
			fixture.name,
			expected.value,
			actual.value,
			tolerance,
		);
		if (delta.length) failed++;
		for (const difference of delta) differences.push(difference);
	}
	return { cases: fixtures.length, failed, differences };
}
