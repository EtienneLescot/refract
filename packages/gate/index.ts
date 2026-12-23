import {
	closeSync,
	existsSync,
	fstatSync,
	openSync,
	readFileSync,
	readdirSync,
	readSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { evaluateSequenceAssertions } from "../capture/assertions.js";
import { loadProject, readDocument, validateDocument } from "../cli/load.js";
import type { Sequence, SequenceMetrics, Waiver } from "../model.js";
import {
	type CaptureEvidenceItem,
	evaluateGate,
	type GateInput,
	type GateVerdict,
	type PrevEvidenceItem,
} from "./evaluate.js";

export * from "./evaluate.js";

export interface RunGateOptions {
	root: string;
	after: string;
	prev?: string;
	changedFiles?: string;
	waivers?: string;
	expectedSha256?: string;
	now?: Date | string | number;
}

interface CaptureReportRow {
	stateId: string;
	kind?: "state" | "sequence";
	status: "captured" | "harness";
	file?: string;
	metricsFile?: string;
	assertionsPassed?: boolean;
	assertionFailures?: string[];
	metrics?: SequenceMetrics;
	errors?: Array<{ phase: string; message: string }>;
}

interface CaptureReportFile {
	version: number;
	platform: string;
	binarySha256?: string;
	results: CaptureReportRow[];
}

interface ReviewRow {
	stateId: string;
	platform: string;
	verdict: "pass" | "bug" | "unreviewed" | "harness";
	note?: string;
}

export function parseExpectedSha256(
	raw?: string,
): Record<string, string> | undefined {
	if (!raw?.trim()) return undefined;
	const result: Record<string, string> = {};
	for (const part of raw.split(",")) {
		const token = part.trim();
		if (!token) continue;
		const eq = token.indexOf("=");
		if (eq <= 0 || eq === token.length - 1) {
			throw new Error(
				`Invalid --expected-sha256 entry '${token}'. Expected platform=sha256.`,
			);
		}
		const platform = token.slice(0, eq).trim();
		const sha = token
			.slice(eq + 1)
			.trim()
			.toLowerCase();
		if (!/^[a-f0-9]{64}$/.test(sha)) {
			throw new Error(
				`Invalid SHA-256 hex digest for '${platform}': '${sha}'.`,
			);
		}
		result[platform] = sha;
	}
	return result;
}

function readChangedFilesList(file?: string): string[] {
	if (!file) return [];
	if (!existsSync(file))
		throw new Error(`Changed files list not found: ${file}`);
	return readFileSync(file, "utf8")
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l.length > 0 && !l.startsWith("#"));
}

function readWaiversFile(file?: string): Waiver[] {
	if (!file) return [];
	if (!existsSync(file)) throw new Error(`Waivers file not found: ${file}`);
	const parsed = readDocument<Waiver[] | { waivers: Waiver[] }>(
		file,
		"waivers",
	);
	return Array.isArray(parsed) ? parsed : parsed.waivers;
}

function readReviewsMap(afterDir: string): Map<string, ReviewRow> {
	const map = new Map<string, ReviewRow>();
	const file = join(afterDir, "_reviews.json");
	if (!existsSync(file)) return map;
	const rows = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
	if (!Array.isArray(rows)) throw new Error(`${file} must be an array`);
	for (const row of rows as ReviewRow[]) {
		map.set(`${row.platform}\0${row.stateId}`, row);
	}
	return map;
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

function loadMetricsForRow(
	afterDir: string,
	platformDir: string,
	row: CaptureReportRow,
): SequenceMetrics | undefined {
	if (row.metrics) {
		return validateDocument<SequenceMetrics>(row.metrics, "sequence-metrics");
	}
	const candidate = row.metricsFile
		? safeCapturePath(afterDir, row.metricsFile)
		: join(platformDir, `${row.stateId}.metrics.json`);
	if (existsSync(candidate)) {
		const raw = JSON.parse(readFileSync(candidate, "utf8"));
		return validateDocument<SequenceMetrics>(raw, "sequence-metrics");
	}
	return undefined;
}

function isValidPngHeader(file: string): boolean {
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

function isValidMp4Header(file: string): boolean {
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

function readAfterEvidence(
	afterDir: string,
	platforms: string[],
	sequenceIds: Set<string>,
): {
	evidence: CaptureEvidenceItem[];
	actualSha256: Record<string, string>;
} {
	if (!existsSync(afterDir)) {
		throw new Error(`After directory not found: ${afterDir}`);
	}
	const reviews = readReviewsMap(afterDir);
	const evidence: CaptureEvidenceItem[] = [];
	const actualSha256: Record<string, string> = {};
	const seen = new Set<string>();

	const binariesFile = join(afterDir, "binaries.json");
	if (existsSync(binariesFile)) {
		const data = JSON.parse(readFileSync(binariesFile, "utf8")) as Record<
			string,
			unknown
		>;
		for (const [p, sha] of Object.entries(data)) {
			if (typeof sha === "string" && sha.trim()) {
				actualSha256[p] = sha.trim().toLowerCase();
			}
		}
	}

	for (const platform of platforms) {
		const platformDir = join(afterDir, platform);
		const captureFile = join(platformDir, "_capture.json");
		if (existsSync(captureFile)) {
			const report = JSON.parse(
				readFileSync(captureFile, "utf8"),
			) as CaptureReportFile;
			if (report.binarySha256) {
				actualSha256[platform] = report.binarySha256.trim().toLowerCase();
			}
			for (const row of report.results ?? []) {
				const isSeq =
					row.kind === "sequence" ||
					sequenceIds.has(row.stateId) ||
					Boolean(row.file?.endsWith(".mp4"));
				const key = `${platform}\0${row.stateId}`;
				seen.add(key);
				const review = reviews.get(key);
				if (row.status === "harness") {
					evidence.push({
						scenarioId: row.stateId,
						platform,
						kind: isSeq ? "sequence" : "state",
						captured: false,
						harnessError:
							row.errors?.map((e) => `${e.phase}: ${e.message}`).join("; ") ||
							"Capture harness error",
						reviewVerdict: review?.verdict,
						reviewNote: review?.note,
					});
					continue;
				}
				let metrics: SequenceMetrics | undefined;
				let harnessError: string | undefined;
				if (isSeq) {
					try {
						metrics = loadMetricsForRow(afterDir, platformDir, row);
					} catch (err) {
						harnessError = err instanceof Error ? err.message : String(err);
					}
				}
				evidence.push({
					scenarioId: row.stateId,
					platform,
					kind: isSeq ? "sequence" : "state",
					captured: true,
					...(harnessError ? { harnessError } : {}),
					reviewVerdict: review?.verdict,
					reviewNote: review?.note,
					...(metrics ? { metrics } : {}),
					...(row.assertionsPassed !== undefined
						? { assertionsPassed: row.assertionsPassed }
						: {}),
					...(row.assertionFailures
						? { assertionFailures: row.assertionFailures }
						: {}),
				});
			}
		} else if (existsSync(platformDir)) {
			for (const entry of readdirSync(platformDir, { withFileTypes: true })) {
				if (!entry.isFile()) continue;
				if (/\.png$/i.test(entry.name) && !/\.sheet\.png$/i.test(entry.name)) {
					const stateId = entry.name.slice(0, -4);
					const key = `${platform}\0${stateId}`;
					if (seen.has(key)) continue;
					seen.add(key);
					const review = reviews.get(key);
					const fullPath = join(platformDir, entry.name);
					const validPng = isValidPngHeader(fullPath);
					evidence.push({
						scenarioId: stateId,
						platform,
						kind: "state",
						captured: validPng,
						...(validPng ? {} : { harnessError: "Invalid PNG" }),
						reviewVerdict: review?.verdict,
						reviewNote: review?.note,
					});
				} else if (/\.mp4$/i.test(entry.name)) {
					const stateId = entry.name.slice(0, -4);
					const key = `${platform}\0${stateId}`;
					if (seen.has(key)) continue;
					seen.add(key);
					const review = reviews.get(key);
					const fullPath = join(platformDir, entry.name);
					const validMp4 = isValidMp4Header(fullPath);
					let metrics: SequenceMetrics | undefined;
					let harnessError: string | undefined = validMp4
						? undefined
						: "Invalid MP4";
					if (validMp4) {
						try {
							metrics = loadMetricsForRow(afterDir, platformDir, {
								stateId,
								status: "captured",
							});
						} catch (err) {
							harnessError = err instanceof Error ? err.message : String(err);
						}
					}
					evidence.push({
						scenarioId: stateId,
						platform,
						kind: "sequence",
						captured: validMp4 && !harnessError,
						...(harnessError ? { harnessError } : {}),
						reviewVerdict: review?.verdict,
						reviewNote: review?.note,
						...(metrics ? { metrics } : {}),
					});
				}
			}
		}
	}

	// Ensure standalone review entries without capture rows are still visible.
	for (const [key, review] of reviews.entries()) {
		if (seen.has(key)) continue;
		evidence.push({
			scenarioId: review.stateId,
			platform: review.platform,
			captured: false,
			reviewVerdict: review.verdict,
			reviewNote: review.note,
		});
	}

	return { evidence, actualSha256 };
}

function readPrevEvidence(
	prevPath: string | undefined,
	platforms: string[],
	sequences: Map<string, Sequence>,
): PrevEvidenceItem[] {
	if (!prevPath) return [];
	if (!existsSync(prevPath))
		throw new Error(`Previous report or directory not found: ${prevPath}`);

	const sequenceIds = new Set(sequences.keys());
	const items: PrevEvidenceItem[] = [];
	const pushFromDir = (dir: string) => {
		const { evidence } = readAfterEvidence(dir, platforms, sequenceIds);
		for (const item of evidence) {
			const seq = sequences.get(item.scenarioId);
			const seqOk =
				item.kind !== "sequence" ||
				(Boolean(item.metrics) &&
					evaluateSequenceAssertions(
						item.metrics as SequenceMetrics,
						seq?.assertions,
					).length === 0);
			const passed =
				item.captured &&
				!item.harnessError &&
				seqOk &&
				item.reviewVerdict !== "bug" &&
				item.reviewVerdict !== "harness" &&
				item.reviewVerdict !== "unreviewed" &&
				item.assertionsPassed !== false;
			items.push({
				scenarioId: item.scenarioId,
				platform: item.platform,
				status: passed ? "PASS" : "FAIL",
			});
		}
	};

	if (prevPath.endsWith(".json")) {
		const raw = JSON.parse(readFileSync(prevPath, "utf8")) as {
			version?: number;
			matrix?: Array<{
				scenarioId: string;
				platform: string;
				status: PrevEvidenceItem["status"];
			}>;
			platform?: string;
			results?: CaptureReportRow[];
			states?: Array<{
				id: string;
				comparisons: Array<{ platform: string; verdict: string }>;
			}>;
		};
		if (Array.isArray(raw.matrix)) {
			for (const row of raw.matrix) {
				if (
					row.status === "PASS" ||
					row.status === "CARRIED_OVER" ||
					row.status === "WAIVED" ||
					row.status === "FAIL" ||
					row.status === "MISSING" ||
					row.status === "STALE"
				) {
					items.push({
						scenarioId: row.scenarioId,
						platform: row.platform,
						status: row.status,
					});
				}
			}
			return items;
		}
		if (raw.platform && Array.isArray(raw.results)) {
			for (const row of raw.results) {
				const seq = sequences.get(row.stateId);
				const seqOk =
					row.kind !== "sequence" && !sequenceIds.has(row.stateId)
						? true
						: row.metrics
							? evaluateSequenceAssertions(row.metrics, seq?.assertions)
									.length === 0
							: row.assertionsPassed !== false;
				const passed =
					row.status === "captured" && seqOk && row.assertionsPassed !== false;
				items.push({
					scenarioId: row.stateId,
					platform: raw.platform,
					status: passed ? "PASS" : "FAIL",
				});
			}
			return items;
		}
		if (Array.isArray(raw.states)) {
			for (const st of raw.states) {
				for (const cmp of st.comparisons ?? []) {
					items.push({
						scenarioId: st.id,
						platform: cmp.platform,
						status: cmp.verdict === "pass" ? "PASS" : "FAIL",
					});
				}
			}
			return items;
		}
		throw new Error(`Unrecognized --prev JSON format in ${prevPath}`);
	}
	pushFromDir(prevPath);
	return items;
}

export function runGate(options: RunGateOptions): GateVerdict {
	const root = resolve(options.root);
	const project = loadProject(root);
	const platforms = Object.keys(project.config.platforms).sort();
	const sequenceMap = new Map((project.sequences ?? []).map((s) => [s.id, s]));
	const sequenceIds = new Set(sequenceMap.keys());
	const afterDir = resolve(root, options.after);
	const { evidence: afterEvidence, actualSha256 } = readAfterEvidence(
		afterDir,
		platforms,
		sequenceIds,
	);
	const prevEvidence = readPrevEvidence(
		options.prev ? resolve(root, options.prev) : undefined,
		platforms,
		sequenceMap,
	);
	const changedFiles = readChangedFilesList(
		options.changedFiles ? resolve(root, options.changedFiles) : undefined,
	);
	const waivers = readWaiversFile(
		options.waivers ? resolve(root, options.waivers) : undefined,
	);
	const expectedSha256 = parseExpectedSha256(options.expectedSha256);

	const input: GateInput = {
		platforms,
		states: project.states,
		sequences: project.sequences,
		invariants: project.invariants,
		afterEvidence,
		prevEvidence,
		changedFiles,
		waivers,
		expectedSha256,
		actualSha256,
		now: options.now,
	};
	return evaluateGate(input);
}
