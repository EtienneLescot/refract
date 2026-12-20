import assert from "node:assert/strict";
import test from "node:test";
import type { Contract, SourceFile } from "../packages/model.js";
import { checkContracts } from "../packages/verifiers/contracts.js";

const catalog: Contract = {
	id: "placements",
	catalogId: "position",
	states: ["edit"],
	platforms: {
		mac: { pattern: "\\banchor\\(", min: 2, max: 2, forbid: ["[↑↓]"] },
		win: { pattern: "anchor!", min: 2, max: 2, files: ["main.rs"] },
	},
};
const file = (text: string, path = "Panel.swift"): SourceFile => ({
	platform: "mac",
	path,
	text,
});

test("contracts count per platform across selected files and ignore nested comments", () => {
	const files = [
		file('anchor("http://x") // ↑ anchor()'),
		file('/* /* ↑ */ anchor() */ anchor("top")', "More.swift"),
		{ platform: "win", path: "main.rs", text: "anchor!(); anchor!()" },
		{ platform: "win", path: "other.rs", text: "anchor!()" },
	];
	assert.deepEqual(checkContracts(files, [catalog], ["mac", "win"]), []);
});

test("a degraded icon reports the responsible state, file and line", () => {
	const findings = checkContracts(
		[file('anchor("left")\r\nanchor("↑")')],
		[catalog],
		["mac"],
	);
	assert.equal(findings.length, 1);
	assert.deepEqual(
		{ ...findings[0], message: "" },
		{
			code: "CONTRACT_FORBIDDEN",
			severity: "error",
			ruleId: "placements",
			stateId: "edit",
			file: "Panel.swift",
			line: 2,
			platform: "mac",
			message: "",
		},
	);
});

test("both missing and excess occurrences fail with the count and first excess location", () => {
	const [excess, missing] = checkContracts(
		[
			file("anchor()\nanchor()\nanchor()"),
			{ platform: "win", path: "main.rs", text: "anchor!()" },
		],
		[catalog],
		["mac", "win"],
	);
	assert.equal(excess.code, "CONTRACT_CARDINALITY");
	assert.equal(excess.line, 3);
	assert.match(excess.message, /found 3/);
	assert.equal(missing.code, "CONTRACT_CARDINALITY");
	assert.match(missing.message, /found 1/);
});

test("missing sources are visible and platform selection excludes other rules", () => {
	assert.deepEqual(
		checkContracts([], [catalog], ["mac", "win", "other"]).map((f) => f.code),
		["CONTRACT_CARDINALITY", "CONTRACT_FILE_MISSING"],
	);
	assert.deepEqual(checkContracts([], [catalog], ["other"]), []);
});

test("an invalid expression names the contract instead of being treated as an absent control", () => {
	const broken = { ...catalog, platforms: { mac: { pattern: "[" } } };
	assert.throws(() => checkContracts([], [broken], ["mac"]), /placements/);
});
