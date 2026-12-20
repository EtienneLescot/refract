import assert from "node:assert/strict";
import test from "node:test";
import type { Architecture, SourceFile } from "../packages/model.js";
import { checkArchitecture } from "../packages/verifiers/architecture.js";

const source = (
	text: string,
	platform = "mac",
	path = "View.swift",
): SourceFile => ({ platform, path, text });
const zero: Architecture = { budget: { mode: "ratchet", max: 0 } };

test("default detector distinguishes field and collection writes from reads, strings and comments", () => {
	const code = [
		"if doc.mode == .night && doc.size >= 0 { dispatch(.edit) }",
		'let msg = "doc.size = 0"; /* document.close = true */',
		"// document.clips.push(item)",
		"self.document.title = newTitle",
		"doc?.tracks[index].length += delta",
		"state.doc.clips.remove(index)",
		'doc->items["key"]->count++',
		"document.push_back(item)",
	].join("\n");
	const { mutations, findings } = checkArchitecture([source(code)], zero, [
		"mac",
	]);
	assert.deepEqual(mutations, { mac: 5 });
	assert.deepEqual(
		findings.map((f) => f.line),
		[4, 5, 6, 7, 8],
	);
	assert.ok(
		findings.every(
			(f) =>
				f.code === "DIRECT_UI_DOC_MUTATION" &&
				f.ruleId === "direct-ui-doc-mutation",
		),
	);
});

test("ratchet rejects a new write even when a different platform paid down debt", () => {
	const config: Architecture = {
		budget: { mode: "ratchet", max: 2, baseline: { mac: 1, win: 1 } },
	};
	const files = [
		source("doc.x = 1;\ndoc.y = 2;"),
		source("dispatch();", "win", "main.rs"),
	];
	const { mutations, findings } = checkArchitecture(files, config, [
		"mac",
		"win",
	]);
	assert.deepEqual(mutations, { mac: 2, win: 0 });
	assert.deepEqual(
		findings.map((f) => [f.platform, f.line]),
		[["mac", 2]],
	);
	assert.deepEqual(checkArchitecture(files, config, ["win"]), {
		mutations: { win: 0 },
		findings: [],
	});
});

test("the aggregate max covers multiple shells even before a baseline is set", () => {
	const files = [source("doc.a = 1"), source("doc.b = 2;", "gtk", "main.rs")];
	for (const mode of ["fixed", "ratchet"] as const) {
		const { findings } = checkArchitecture(
			files,
			{ budget: { mode, max: 1 } },
			["mac", "gtk"],
		);
		assert.equal(findings.length, 1);
		assert.match(findings[0].message, /global budget of 1/);
	}
});

test("project-specific mutation rules replace defaults and count each starting offset once", () => {
	const config = {
		...zero,
		mutationPatterns: ["model\\.edit", "model\\.edit\\("],
	};
	const { mutations } = checkArchitecture(
		[source("doc.a = 1; model.edit(); model.edit();")],
		config,
		["mac"],
	);
	assert.deepEqual(mutations, { mac: 2 });
});

test("preview and export must both reference the shared entry point in code", () => {
	const config = {
		...zero,
		pipelines: [
			{
				id: "scene",
				platform: "mac",
				consumers: ["preview.swift", "export.swift"],
				shared: "core\\.scene\\(",
			},
		],
	};
	const files = [source("core.scene(data)", "mac", "preview.swift")];
	assert.equal(
		checkArchitecture(files, config, ["mac"]).findings[0].file,
		"export.swift",
	);
	files.push(
		source(
			'// core.scene(data)\nlet hint = "core.scene("',
			"mac",
			"export.swift",
		),
	);
	const { findings } = checkArchitecture(files, config, ["mac"]);
	assert.deepEqual(
		findings.map((f) => f.code),
		["PIPELINE_MISMATCH"],
	);
	files[1].text = "let result = core.scene(data)";
	assert.deepEqual(checkArchitecture(files, config, ["mac"]).findings, []);
});
