import {
	closeSync,
	existsSync,
	fstatSync,
	mkdirSync,
	openSync,
	readFileSync,
	readdirSync,
	readSync,
	writeFileSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { writePage } from "./page.js";

type State = { id: string; group: string; surface: string };
type Options = {
	before?: string;
	after: string;
	out: string;
	reference?: string;
	states?: State[];
	platforms?: string[];
};
type Stage = "reference" | "before" | "after";
type Verdict = "pass" | "bug" | "unreviewed" | "harness";
type Severity = "none" | "low" | "medium" | "high" | "critical";
type Review = {
	stateId: string;
	platform: string;
	verdict: Verdict;
	severity?: Severity;
	note?: string;
};
type Comparison = {
	platform: string;
	verdict: Verdict;
	severity: Severity;
	note: string;
	files: Partial<Record<Stage, string | null>>;
	unavailable: { stage: Stage; reason: "missing" | "invalid PNG" }[];
};
export type GalleryReport = {
	version: 1;
	summary: {
		states: number;
		images: number;
		missing: number;
		bugs: number;
		harness: number;
	};
	platforms: string[];
	stages: Stage[];
	states: (State & { comparisons: Comparison[] })[];
};

const key = (platform: string, id: string) => JSON.stringify([platform, id]);

function readReviews(dir: string, ids: Set<string>, platforms: Set<string>) {
	const file = join(dir, "_reviews.json");
	const reviews = new Map<string, Review>();
	if (!existsSync(file)) return reviews;
	let data: unknown;
	try {
		data = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
	} catch (error) {
		throw new Error(`Could not load ${file}: ${error}`);
	}
	if (!Array.isArray(data))
		throw new Error(`${file} must contain a review array`);
	for (const [index, item] of data.entries()) {
		if (
			!item ||
			!ids.has(item.stateId) ||
			!platforms.has(item.platform) ||
			!["pass", "bug", "unreviewed", "harness"].includes(item.verdict) ||
			(item.severity !== undefined &&
				!["none", "low", "medium", "high", "critical"].includes(
					item.severity,
				)) ||
			(item.note !== undefined && typeof item.note !== "string")
		) {
			throw new Error(`Invalid or unknown review at ${file}[${index}]`);
		}
		const id = key(item.platform, item.stateId);
		if (reviews.has(id))
			throw new Error(`Duplicate review for ${id} in ${file}`);
		reviews.set(id, item);
	}
	return reviews;
}

// Check the PNG signature, IHDR and IEND without decoding every capture.
function isPng(file: string) {
	const header = Buffer.alloc(24);
	const footer = Buffer.alloc(12);
	const fd = openSync(file, "r");
	try {
		const size = fstatSync(fd).size;
		if (size < 57) return false;
		readSync(fd, header);
		readSync(fd, footer, 0, footer.length, size - footer.length);
		return (
			header.toString("hex", 0, 16) === "89504e470d0a1a0a0000000d49484452" &&
			header.readUInt32BE(16) > 0 &&
			header.readUInt32BE(20) > 0 &&
			footer.toString("hex") === "0000000049454e44ae426082"
		);
	} finally {
		closeSync(fd);
	}
}

// Failed standalone captures leave a report without a PNG. Keep those states visible.
function captureRows(
	root: string,
	platform: string,
	ids: Set<string>,
	platforms: Set<string>,
	meta: Map<string, State>,
) {
	const failed = new Set<string>();
	const file = join(root, platform, "_capture.json");
	if (!existsSync(file)) return failed;
	const report = JSON.parse(readFileSync(file, "utf8"));
	if (
		report?.version !== 1 ||
		report.platform !== platform ||
		!Array.isArray(report.results)
	)
		throw new Error(`Invalid capture report ${file}`);
	platforms.add(platform);
	for (const row of report.results) {
		if (
			!row ||
			typeof row.stateId !== "string" ||
			!["captured", "harness"].includes(row.status)
		)
			throw new Error(`Invalid capture row in ${file}`);
		ids.add(row.stateId);
		if (row.status === "harness") failed.add(row.stateId);
		if (
			!meta.has(row.stateId) &&
			typeof row.group === "string" &&
			typeof row.surface === "string"
		)
			meta.set(row.stateId, {
				id: row.stateId,
				group: row.group,
				surface: row.surface,
			});
	}
	return failed;
}

function scan(
	root: string,
	shared: boolean,
	ids: Set<string>,
	platforms: Set<string>,
	meta: Map<string, State>,
) {
	const captures = new Map<string, string>();
	function add(platform: string, filename: string) {
		if (!/\.png$/i.test(filename) || filename.length === 4) return;
		const id = filename.slice(0, -4);
		const slot = key(platform, id);
		if (captures.has(slot))
			throw new Error(`Duplicate capture for ${slot} in ${root}`);
		if (platform) platforms.add(platform);
		ids.add(id);
		captures.set(slot, join(root, platform, filename));
	}
	for (const item of readdirSync(root, { withFileTypes: true })) {
		if (shared && item.isFile()) add("", item.name);
		if (!item.isDirectory() || item.name.startsWith(".")) continue;
		const failed = captureRows(root, item.name, ids, platforms, meta);
		for (const image of readdirSync(join(root, item.name), {
			withFileTypes: true,
		})) {
			if (image.isFile() && !failed.has(image.name.slice(0, -4)))
				add(item.name, image.name);
		}
	}
	return captures;
}

export function generateGallery(options: Options) {
	const { out, reference } = options;
	const declared = new Map(options.states?.map((state) => [state.id, state]));
	const ids = new Set(declared.keys());
	const platforms = new Set(options.platforms);
	const stages: Stage[] = ["after"];
	if (options.before) stages.unshift("before");
	if (reference) stages.unshift("reference");
	const album = new Map<Stage, Map<string, string>>();
	for (const stage of stages) {
		const root = options[stage];
		if (root)
			album.set(
				stage,
				scan(root, stage === "reference", ids, platforms, declared),
			);
	}
	if (!ids.size || !platforms.size) {
		throw new Error(
			"No gallery states or platforms. Supply <platform>/<stateId>.png or a manifest.",
		);
	}

	const reviews = readReviews(options.after, ids, platforms);
	const images = new Map<string, string>();
	const report: GalleryReport = {
		version: 1,
		summary: { states: ids.size, images: 0, missing: 0, bugs: 0, harness: 0 },
		platforms: [...platforms].sort(),
		stages,
		states: [],
	};
	const counts = report.summary;
	for (const id of [...ids].sort()) {
		const meta = declared.get(id);
		const comparisons: Comparison[] = [];
		for (const platform of report.platforms) {
			const slot = key(platform, id);
			const review = reviews.get(slot);
			const files: Comparison["files"] = {};
			const unavailable: Comparison["unavailable"] = [];
			for (const stage of stages) {
				const collection = album.get(stage);
				const file = collection?.get(slot) ?? collection?.get(key("", id));
				if (!file || !isPng(file)) {
					files[stage] = null;
					unavailable.push({ stage, reason: file ? "invalid PNG" : "missing" });
					counts.missing++;
					continue;
				}
				const path = relative(out, file).split(sep).join("/");
				files[stage] = path;
				images.set(path, file);
			}

			// Capture gaps must never erase a known product defect or count as a pass.
			let verdict = review?.verdict ?? "unreviewed";
			if (unavailable.length > 0 && verdict !== "bug") verdict = "harness";
			if (verdict === "bug") counts.bugs++;
			if (verdict === "harness" || unavailable.length > 0) counts.harness++;
			comparisons.push({
				platform,
				verdict,
				files,
				unavailable,
				severity: review?.severity ?? (verdict === "bug" ? "medium" : "none"),
				note: review?.note ?? "",
			});
		}
		report.states.push({
			id,
			group: meta?.group ?? "Other",
			surface: meta?.surface ?? id,
			comparisons,
		});
	}

	counts.images = images.size;
	mkdirSync(out, { recursive: true });
	writePage(join(out, "index.html"), report, images);
	writeFileSync(
		join(out, "_report.json"),
		`${JSON.stringify(report, null, 2)}\n`,
	);
	return {
		states: counts.states,
		images: counts.images,
		missing: counts.missing,
	};
}
