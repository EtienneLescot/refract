import {
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { packageRoot } from "./load.js";

export function initProject(root: string) {
	const planned = new Map<string, string>();
	const json = (name: string, body: object) =>
		planned.set(name, `${JSON.stringify(body, null, 2)}\n`);
	const asset = (name: string) => readFileSync(join(packageRoot, name), "utf8");
	for (const name of [
		"parity.config",
		"states",
		"contracts",
		"rubric",
		"invariants",
	]) {
		const path = `schema/${name}.schema.json`;
		planned.set(`parity/${path}`, asset(path));
	}
	json("parity.config.json", {
		$schema: "./parity/schema/parity.config.schema.json",
		name: basename(root) || "native-app",
		platforms: { example: { lang: "swift", root: "parity/sample" } },
		ssot: {
			states: "parity/states.json",
			contracts: "parity/contracts.json",
			rubric: "parity/rubric.md",
			invariants: "parity/invariants.yaml",
		},
	});
	json("parity/states.json", {
		$schema: "./schema/states.schema.json",
		states: [
			{
				id: "editor",
				group: "Document",
				surface: "Editor",
				preconditions: { document: "open" },
				requiredControls: [
					{ id: "save", cardinality: 1, labels: { en: "Save" } },
				],
				visibilityRules: [],
				platformExceptions: [],
			},
		],
	});
	json("parity/contracts.json", {
		$schema: "./schema/contracts.schema.json",
		contracts: [
			{
				id: "editor-save",
				commandId: "save",
				states: ["editor"],
				platforms: {
					example: {
						pattern: "dispatch\\(\\.save\\)",
						files: ["parity/sample/Save.swift"],
						min: 1,
						max: 1,
					},
				},
			},
		],
		interactions: [
			{ id: "full-button", platform: "example", kind: "swift-button" },
		],
	});
	planned.set(
		"parity/sample/Save.swift",
		`// Example only. Replace this shell in parity.config.json with your native source tree.
Button(action: { dispatch(.save) }) {
    Text("Save").frame(minWidth: 88).contentShape(Rectangle())
}
.help("Save the document")
`,
	);
	planned.set(
		"parity/invariants.yaml",
		`# yaml-language-server: $schema=./schema/invariants.schema.json
invariants:
  - id: save-document
    domain: editor
    description: The entire Save button must activate the save action.
    states: [editor]
    files: [parity/sample/Save.swift]
    checks:
      - { kind: contract, id: editor-save }
      - { kind: interaction, id: full-button }
`,
	);
	planned.set("parity/rubric.md", asset("templates/rubric.md"));
	planned.set(
		".github/workflows/parity.yml",
		asset("templates/github-actions/parity.yml"),
	);

	// Preflight all destinations. Existing shell files and workflows are never replaced.
	for (const name of planned.keys()) {
		let path = root;
		for (const part of name.split("/").slice(0, -1)) {
			path += sep + part;
			if (existsSync(path) && !lstatSync(path).isDirectory())
				throw new Error(`Cannot write through ${path}`);
		}
		if (lstatSync(join(root, name), { throwIfNoEntry: false }))
			throw new Error(`Already exists: ${name}`);
	}
	for (const [name, body] of planned) {
		const file = join(root, name);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, body, { flag: "wx" });
	}
	return {
		created: [...planned.keys()],
		notice:
			"The example shell is a fixture. Point platforms at your own sources and replace the sample rules before using this as a gate.",
	};
}
