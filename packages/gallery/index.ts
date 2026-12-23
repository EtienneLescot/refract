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
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { SequenceAssertions, SequenceMetrics } from "../model.js";
import { writePage } from "./page.js";

type State = { id: string; group: string; surface: string };
type SequenceMeta = State & { assertions?: SequenceAssertions };
type Options = {
	before?: string;
	after: string;
	out: string;
	reference?: string;
	states?: State[];
	sequences?: SequenceMeta[];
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
type AssertionInfo = { passed: boolean; failures: string[] };
type Comparison = {
	platform: string;
	verdict: Verdict;
	severity: Severity;
	note: string;
	files: Partial<Record<Stage, string | null>>;
	sheets?: Partial<Record<Stage, string | null>>;
	metrics?: Partial<Record<Stage, SequenceMetrics>>;
	assertions?: Partial<Record<Stage, AssertionInfo>>;
	unavailable: {
		stage: Stage;
		reason: "missing" | "invalid PNG" | "invalid MP4";
	}[];
};
export type GalleryReport = {
	version: 1;
	summary: {
		states: number;
		images: number;
		videos?: number;
		missing: number;
		bugs: number;
		harness: number;
	};
	platforms: string[];
	stages: Stage[];
	states: (State & {
		kind?: "sequence";
		comparisons: Comparison[];
	})[];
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

function isMp4(file: string) {
	const header = Buffer.alloc(12);
	const fd = openSync(file, "r");
	try {
		const size = fstatSync(fd).size;
		if (size < 16) return false;
		readSync(fd, header, 0, 12, 0);
		return header.toString("ascii", 4, 8) === "ftyp";
	} finally {
		closeSync(fd);
	}
}

interface ScannedMedia {
	file: string;
	kind: "state" | "sequence";
	sheetFile?: string;
	metrics?: SequenceMetrics;
	assertions?: AssertionInfo;
}

interface CaptureReport {
	version?: number;
	platform?: string;
	results?: Array<{
		stateId: string;
		kind?: "state" | "sequence";
		status: string;
		file?: string;
		sheetFile?: string;
		metricsFile?: string;
		assertionsPassed?: boolean;
		assertionFailures?: string[];
		metrics?: SequenceMetrics;
		group?: string;
		surface?: string;
	}>;
}

function safeCapturePath(baseDir: string, relPath: string): string {
	if (!relPath.trim() || relPath.includes("\0") || isAbsolute(relPath)) {
		throw new Error(`Unsafe capture artifact path: ${relPath}`);
	}
	const base = resolve(baseDir);
	const full = resolve(base, relPath);
	const rel = relative(base, full);
	if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
		throw new Error(`Capture artifact path escapes root: ${relPath}`);
	}
	return full;
}

// Failed standalone captures leave a report without media. Keep those states visible.
function captureRows(
	root: string,
	platform: string,
	ids: Set<string>,
	platforms: Set<string>,
	meta: Map<string, State>,
	sequenceIds: Set<string>,
	rowMeta: Map<
		string,
		{
			metrics?: SequenceMetrics;
			assertions?: AssertionInfo;
			sheetFile?: string;
		}
	>,
) {
	const failed = new Set<string>();
	const file = join(root, platform, "_capture.json");
	if (!existsSync(file)) return failed;
	const report = JSON.parse(readFileSync(file, "utf8")) as CaptureReport;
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
		if (row.kind === "sequence" || row.file?.endsWith(".mp4")) {
			sequenceIds.add(row.stateId);
		}
		if (row.status === "harness") failed.add(row.stateId);
		if (
			!meta.has(row.stateId) &&
			typeof row.group === "string" &&
			typeof row.surface === "string"
		) {
			meta.set(row.stateId, {
				id: row.stateId,
				group: row.group,
				surface: row.surface,
			});
		}
		if (row.metrics || row.assertionsPassed !== undefined || row.sheetFile) {
			rowMeta.set(key(platform, row.stateId), {
				metrics: row.metrics,
				assertions:
					row.assertionsPassed !== undefined
						? {
								passed: row.assertionsPassed,
								failures: row.assertionFailures ?? [],
							}
						: undefined,
				sheetFile: row.sheetFile
					? safeCapturePath(root, row.sheetFile)
					: undefined,
			});
		}
	}
	return failed;
}

function scan(
	root: string,
	shared: boolean,
	ids: Set<string>,
	platforms: Set<string>,
	meta: Map<string, State>,
	sequenceIds: Set<string>,
) {
	const captures = new Map<string, ScannedMedia>();
	const rowMeta = new Map<
		string,
		{
			metrics?: SequenceMetrics;
			assertions?: AssertionInfo;
			sheetFile?: string;
		}
	>();
	function addPng(platform: string, filename: string) {
		if (
			!/\.png$/i.test(filename) ||
			/\.sheet\.png$/i.test(filename) ||
			filename.length === 4
		)
			return;
		const id = filename.slice(0, -4);
		const slot = key(platform, id);
		if (captures.has(slot))
			throw new Error(`Duplicate capture for ${slot} in ${root}`);
		if (platform) platforms.add(platform);
		ids.add(id);
		captures.set(slot, {
			file: join(root, platform, filename),
			kind: "state",
		});
	}
	function addMp4(platform: string, filename: string) {
		if (!/\.mp4$/i.test(filename) || filename.length === 4) return;
		const id = filename.slice(0, -4);
		const slot = key(platform, id);
		if (captures.has(slot))
			throw new Error(`Duplicate capture for ${slot} in ${root}`);
		if (platform) platforms.add(platform);
		ids.add(id);
		sequenceIds.add(id);
		const dir = join(root, platform);
		const metaEntry = rowMeta.get(slot);
		const sheetCandidate = metaEntry?.sheetFile ?? join(dir, `${id}.sheet.png`);
		const metricsCandidate = join(dir, `${id}.metrics.json`);
		let metrics = metaEntry?.metrics;
		if (!metrics && existsSync(metricsCandidate)) {
			try {
				metrics = JSON.parse(
					readFileSync(metricsCandidate, "utf8"),
				) as SequenceMetrics;
			} catch {
				// Ignore malformed metrics file here; metrics stays undefined.
			}
		}
		captures.set(slot, {
			file: join(dir, filename),
			kind: "sequence",
			...(existsSync(sheetCandidate) ? { sheetFile: sheetCandidate } : {}),
			...(metrics ? { metrics } : {}),
			...(metaEntry?.assertions ? { assertions: metaEntry.assertions } : {}),
		});
	}
	for (const item of readdirSync(root, { withFileTypes: true })) {
		if (shared && item.isFile()) {
			addPng("", item.name);
			addMp4("", item.name);
		}
		if (!item.isDirectory() || item.name.startsWith(".")) continue;
		const failed = captureRows(
			root,
			item.name,
			ids,
			platforms,
			meta,
			sequenceIds,
			rowMeta,
		);
		for (const file of readdirSync(join(root, item.name), {
			withFileTypes: true,
		})) {
			if (!file.isFile()) continue;
			const base = file.name.replace(/\.(png|mp4)$/i, "");
			if (failed.has(base)) continue;
			addPng(item.name, file.name);
			addMp4(item.name, file.name);
		}
	}
	return captures;
}

export function generateGallery(options: Options) {
	const { out, reference } = options;
	const declared = new Map<string, State>(
		options.states?.map((state) => [state.id, state]),
	);
	const sequenceIds = new Set<string>();
	for (const seq of options.sequences ?? []) {
		declared.set(seq.id, {
			id: seq.id,
			group: seq.group,
			surface: seq.surface,
		});
		sequenceIds.add(seq.id);
	}
	const ids = new Set(declared.keys());
	const platforms = new Set(options.platforms);
	const stages: Stage[] = ["after"];
	if (options.before) stages.unshift("before");
	if (reference) stages.unshift("reference");
	const album = new Map<Stage, Map<string, ScannedMedia>>();
	for (const stage of stages) {
		const root = options[stage];
		if (root)
			album.set(
				stage,
				scan(
					root,
					stage === "reference",
					ids,
					platforms,
					declared,
					sequenceIds,
				),
			);
	}
	if (!ids.size || !platforms.size) {
		throw new Error(
			"No gallery states or platforms. Supply <platform>/<stateId>.png or a manifest.",
		);
	}

	const reviews = readReviews(options.after, ids, platforms);
	const images = new Map<string, string>();
	const videos = new Map<string, string>();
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
		const isSeq = sequenceIds.has(id);
		const comparisons: Comparison[] = [];
		for (const platform of report.platforms) {
			const slot = key(platform, id);
			const review = reviews.get(slot);
			const files: Comparison["files"] = {};
			const sheets: Comparison["sheets"] = {};
			const metrics: Comparison["metrics"] = {};
			const assertions: Comparison["assertions"] = {};
			const unavailable: Comparison["unavailable"] = [];
			for (const stage of stages) {
				const collection = album.get(stage);
				const media = collection?.get(slot) ?? collection?.get(key("", id));
				const file = media?.file;
				if (isSeq || media?.kind === "sequence") {
					if (!file || !isMp4(file)) {
						files[stage] = null;
						unavailable.push({
							stage,
							reason: file ? "invalid MP4" : "missing",
						});
						counts.missing++;
						continue;
					}
					const path = relative(out, file).split(sep).join("/");
					files[stage] = path;
					videos.set(path, file);
					if (media?.sheetFile && isPng(media.sheetFile)) {
						const sheetPath = relative(out, media.sheetFile)
							.split(sep)
							.join("/");
						sheets[stage] = sheetPath;
						images.set(sheetPath, media.sheetFile);
					}
					if (media?.metrics) metrics[stage] = media.metrics;
					if (media?.assertions) assertions[stage] = media.assertions;
				} else {
					if (!file || !isPng(file)) {
						files[stage] = null;
						unavailable.push({
							stage,
							reason: file ? "invalid PNG" : "missing",
						});
						counts.missing++;
						continue;
					}
					const path = relative(out, file).split(sep).join("/");
					files[stage] = path;
					images.set(path, file);
				}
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
				...(Object.keys(sheets).length ? { sheets } : {}),
				...(Object.keys(metrics).length ? { metrics } : {}),
				...(Object.keys(assertions).length ? { assertions } : {}),
				unavailable,
				severity: review?.severity ?? (verdict === "bug" ? "medium" : "none"),
				note: review?.note ?? "",
			});
		}
		report.states.push({
			id,
			group: meta?.group ?? "Other",
			surface: meta?.surface ?? id,
			...(isSeq ? { kind: "sequence" as const } : {}),
			comparisons,
		});
	}

	counts.images = images.size;
	if (videos.size > 0) counts.videos = videos.size;
	mkdirSync(out, { recursive: true });
	writePage(join(out, "index.html"), report, images, videos);
	writeFileSync(
		join(out, "_report.json"),
		`${JSON.stringify(report, null, 2)}\n`,
	);
	return {
		states: counts.states,
		images: counts.images,
		...(videos.size > 0 ? { videos: videos.size } : {}),
		missing: counts.missing,
	};
}
