import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import {
	dirname,
	extname,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv, type ValidateFunction } from "ajv";
import { parseDocument } from "yaml";
import type {
	Config,
	ContractSet,
	Invariant,
	Project,
	Rubric,
	Sequence,
	SourceFile,
	State,
} from "../model.js";

export const packageRoot = fileURLToPath(new URL("../../../", import.meta.url));
const engine = new Ajv({
	allErrors: true,
	strict: true,
	strictRequired: false,
	ownProperties: true,
});
const validators = new Map<string, ValidateFunction>();

export function localFile(root: string, name: string): string {
	const full = resolve(root, name);
	const rel = relative(
		realpathSync(root),
		existsSync(full) ? realpathSync(full) : full,
	);
	if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
		throw new Error(`Path outside project: ${name}`);
	return full;
}

export function validateDocument<T>(value: unknown, schema: string): T {
	if (
		schema === "capture-plan" &&
		!engine.getSchema("parity.config.schema.json")
	) {
		engine.addSchema(
			JSON.parse(
				readFileSync(
					join(packageRoot, "schema", "parity.config.schema.json"),
					"utf8",
				),
			),
			"parity.config.schema.json",
		);
	}
	if (!validators.has(schema)) {
		const source = readFileSync(
			join(packageRoot, "schema", `${schema}.schema.json`),
			"utf8",
		);
		validators.set(schema, engine.compile(JSON.parse(source)));
	}
	const validate = validators.get(schema);
	if (!validate) throw new Error(`Missing schema ${schema}`);
	if (!validate(value))
		throw new Error(engine.errorsText(validate.errors, { separator: "; " }));
	return value as T;
}

export function readDocument<T>(file: string, schema: string): T {
	let text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
	try {
		let value: unknown;
		if (/\.ya?ml$/i.test(file)) {
			const doc = parseDocument(text);
			if (doc.errors.length || doc.warnings.length)
				throw doc.errors[0] ?? doc.warnings[0];
			value = doc.toJS({ maxAliasCount: 0 });
		} else {
			if (/\.md$/i.test(file)) {
				const blocks = [
					...text.matchAll(
						/^\x60{3}json[ \t]*\r?\n([\s\S]*?)^\x60{3}[ \t]*\r?$/gm,
					),
				];
				if (blocks.length !== 1)
					throw new Error("Expected one fenced JSON block");
				text = blocks[0][1];
			}
			value = JSON.parse(text);
		}
		return validateDocument<T>(value, schema);
	} catch (e) {
		throw new Error(`${file}: ${e instanceof Error ? e.message : e}`);
	}
}

function unique(rows: { id: string }[], group: string) {
	const index = new Set<string>();
	for (const { id } of rows) {
		if (index.has(id)) throw new Error(`Duplicate ${group} id '${id}'`);
		index.add(id);
	}
	return index;
}

function validateLinks({
	states,
	sequences = [],
	config,
	rules,
	rubric,
	invariants,
}: Project) {
	const platforms = Object.keys(config.platforms);
	const knownPlatform = (name: string) => {
		if (!platforms.includes(name))
			throw new Error(`Unknown platform '${name}'`);
	};
	const stateIds = unique(states, "state");
	const sequenceIds = unique(sequences, "sequence");
	for (const id of sequenceIds) {
		if (stateIds.has(id))
			throw new Error(`Sequence id '${id}' collides with state id '${id}'`);
	}
	const ruleIds = unique(
		[...rules.contracts, ...rules.interactions, ...(rules.pipelines ?? [])],
		"rule",
	);
	const rubricIds = unique(
		[...rubric.adaptations, ...rubric.redLines],
		"rubric",
	);
	unique(invariants, "invariant");
	for (const item of rules.contracts) {
		for (const state of item.states)
			if (!stateIds.has(state) && !sequenceIds.has(state))
				throw new Error(`${item.id}: unknown state '${state}'`);
	}
	for (const item of invariants) {
		for (const state of item.states)
			if (!stateIds.has(state) && !sequenceIds.has(state))
				throw new Error(`${item.id}: unknown state '${state}'`);
	}
	for (const state of states) {
		unique(state.requiredControls, `control in ${state.id}`);
		for (const ctrl of state.requiredControls) {
			if (ctrl.range && ctrl.range[0] > ctrl.range[1])
				throw new Error(`${state.id}: reversed range for ${ctrl.id}`);
		}
		for (const ex of state.platformExceptions) {
			knownPlatform(ex.platform);
			if (ex.ruleId && !ruleIds.has(ex.ruleId))
				throw new Error(`${state.id}: unknown exception rule ${ex.ruleId}`);
		}
		for (const id of state.rubric ?? [])
			if (!rubricIds.has(id))
				throw new Error(`${state.id}: unknown rubric id ${id}`);
	}
	for (const seq of sequences) {
		for (const name of seq.platforms ?? []) knownPlatform(name);
		for (const ex of seq.platformExceptions ?? []) {
			knownPlatform(ex.platform);
			if (ex.ruleId && !ruleIds.has(ex.ruleId))
				throw new Error(`${seq.id}: unknown exception rule ${ex.ruleId}`);
		}
		for (const id of seq.rubric ?? [])
			if (!rubricIds.has(id))
				throw new Error(`${seq.id}: unknown rubric id ${id}`);
	}
	const budget = config.budgets?.directUiDocMutation;
	if (!budget && rules.mutationPatterns)
		throw new Error(
			"mutationPatterns require a configured directUiDocMutation budget",
		);
	if (budget?.baseline) {
		for (const name of Object.keys(budget.baseline)) knownPlatform(name);
		if (
			budget.mode !== "ratchet" ||
			platforms.length !== Object.keys(budget.baseline).length ||
			Object.values(budget.baseline).reduce((a, b) => a + b, 0) > budget.max
		)
			throw new Error(
				"A ratchet baseline needs a count for each platform and a total within max",
			);
	}
	for (const item of rules.contracts) {
		for (const [name, r] of Object.entries(item.platforms)) {
			knownPlatform(name);
			if ((r.min ?? 1) > (r.max ?? Infinity))
				throw new Error(`${item.id}: min exceeds max on ${name}`);
		}
	}
	for (const r of [...rules.interactions, ...(rules.pipelines ?? [])])
		knownPlatform(r.platform);
}

export function loadProject(dir: string): Project {
	const root = realpathSync(dir);
	const config = readDocument<Config>(
		localFile(root, "parity.config.json"),
		"parity.config",
	);
	const load = <T>(name: "states" | "contracts" | "rubric" | "invariants") =>
		readDocument<T>(localFile(root, config.ssot[name]), name);
	const autoSequencesPath = join(
		dirname(localFile(root, config.ssot.states)),
		"sequences.json",
	);
	const sequencesPath = config.ssot.sequences
		? localFile(root, config.ssot.sequences)
		: existsSync(autoSequencesPath)
			? autoSequencesPath
			: undefined;
	const sequences = sequencesPath
		? readDocument<{ sequences: Sequence[] }>(sequencesPath, "sequences")
				.sequences
		: undefined;
	const project: Project = {
		root,
		config,
		states: load<{ states: State[] }>("states").states,
		...(sequences ? { sequences } : {}),
		rules: load<ContractSet>("contracts"),
		rubric: load<Rubric>("rubric"),
		invariants: load<{ invariants: Invariant[] }>("invariants").invariants,
	};
	validateLinks(project);
	return project;
}

const excluded = new Set([
	".git",
	".parity",
	"node_modules",
	"target",
	"dist",
	".build",
	"build",
	"vendor",
	"DerivedData",
]);
const extensions = [
	".swift",
	".m",
	".mm",
	".c",
	".cpp",
	".cc",
	".cxx",
	".h",
	".hh",
	".hpp",
	".kt",
	".kts",
	".java",
	".rs",
	".cs",
	".vala",
	".py",
	".ts",
	".tsx",
	".js",
	".jsx",
	".qml",
	".ui",
	".xml",
	".xaml",
];
export function sources(project: Project, platforms: string[]): SourceFile[] {
	const files: SourceFile[] = [];
	for (const platform of platforms) {
		const spec = project.config.platforms[platform];
		const accepted = new Set(
			(spec.extensions ?? extensions).map((s) => s.toLowerCase()),
		);
		const visit = (dir: string) => {
			const entries = readdirSync(dir, { withFileTypes: true });
			for (const file of entries) {
				const full = join(dir, file.name);
				if (file.isDirectory() && !excluded.has(file.name)) visit(full);
				if (file.isFile() && accepted.has(extname(file.name).toLowerCase())) {
					files.push({
						platform,
						path: relative(project.root, full).split(sep).join("/"),
						text: readFileSync(full, "utf8"),
					});
				}
			}
		};
		const before = files.length;
		visit(localFile(project.root, spec.root));
		if (files.length === before)
			throw new Error(
				`No source files for ${platform} in ${spec.root}. Check root and extensions.`,
			);
	}
	return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
