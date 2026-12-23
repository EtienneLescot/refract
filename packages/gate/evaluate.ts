import { evaluateSequenceAssertions } from "../capture/assertions.js";
import type {
	GateTier,
	Invariant,
	Priority,
	Sequence,
	SequenceMetrics,
	State,
	Waiver,
} from "../model.js";

export type GateDecision =
	"PROMOTE_READY" | "BLOCKED_CUT_NEXT_RC" | "NEEDS_OWNER_DECISION";

export type CellStatus =
	| "PASS"
	| "CARRIED_OVER"
	| "WAIVED"
	| "FAIL"
	| "STALE"
	| "MISSING"
	| "UNREVIEWED";

export interface CaptureEvidenceItem {
	scenarioId: string;
	platform: string;
	kind?: "state" | "sequence";
	captured: boolean;
	harnessError?: string;
	reviewVerdict?: "pass" | "bug" | "unreviewed" | "harness";
	reviewNote?: string;
	metrics?: SequenceMetrics;
	assertionsPassed?: boolean;
	assertionFailures?: string[];
}

export interface PrevEvidenceItem {
	scenarioId: string;
	platform: string;
	status: "PASS" | "CARRIED_OVER" | "FAIL" | "WAIVED" | "MISSING" | "STALE";
}

export interface GateInput {
	platforms: string[];
	states: State[];
	sequences?: Sequence[];
	invariants?: Invariant[];
	afterEvidence: CaptureEvidenceItem[];
	prevEvidence?: PrevEvidenceItem[];
	changedFiles?: string[];
	waivers?: Waiver[];
	expectedSha256?: Record<string, string>;
	actualSha256?: Record<string, string>;
	now?: Date | string | number;
}

export interface GateCounts {
	total: number;
	pass: number;
	carriedOver: number;
	waived: number;
	fail: number;
	stale: number;
	missing: number;
	unreviewed: number;
}

export interface GateIssue {
	code: string;
	scenarioId?: string;
	platform?: string;
	priority?: Priority;
	gate?: GateTier;
	message: string;
}

export interface GateMatrixRow {
	scenarioId: string;
	kind: "state" | "sequence";
	group: string;
	surface: string;
	priority: Priority;
	gate: GateTier;
	platform: string;
	status: CellStatus;
	watchPaths: string[];
	matchedChangedFiles: string[];
	reason?: string;
	waiverId?: string;
	metrics?: SequenceMetrics;
}

export interface GateVerdict {
	version: 2;
	verdict: GateDecision;
	sha256Verified: boolean;
	sha256Checks: Record<
		string,
		{ expected: string; actual: string | null; match: boolean }
	>;
	counts: GateCounts;
	byPriority: Record<Priority, GateCounts>;
	blockers: GateIssue[];
	ownerDecisions: GateIssue[];
	matrix: GateMatrixRow[];
}

const priorityRank: Record<Priority, number> = {
	P0: 0,
	P1: 1,
	P2: 2,
	P3: 3,
};

const gateRank: Record<GateTier, number> = {
	"smoke-core": 0,
	"release-blocker": 1,
	core: 2,
	advisory: 3,
};

function emptyCounts(): GateCounts {
	return {
		total: 0,
		pass: 0,
		carriedOver: 0,
		waived: 0,
		fail: 0,
		stale: 0,
		missing: 0,
		unreviewed: 0,
	};
}

function bumpCounts(counts: GateCounts, status: CellStatus) {
	counts.total++;
	switch (status) {
		case "PASS":
			counts.pass++;
			break;
		case "CARRIED_OVER":
			counts.carriedOver++;
			break;
		case "WAIVED":
			counts.waived++;
			break;
		case "FAIL":
			counts.fail++;
			break;
		case "STALE":
			counts.stale++;
			break;
		case "MISSING":
			counts.missing++;
			break;
		case "UNREVIEWED":
			counts.unreviewed++;
			break;
	}
}

export function normalizeRelPath(input: string): string {
	return input
		.trim()
		.replaceAll("\\", "/")
		.replace(/^\.\//, "")
		.replace(/\/+/g, "/");
}

function escapeRegex(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function matchGlob(pattern: string, filePath: string): boolean {
	const pat = normalizeRelPath(pattern);
	const file = normalizeRelPath(filePath);
	if (!pat) return false;
	let regex = "^";
	let i = 0;
	while (i < pat.length) {
		if (pat[i] === "*" && pat[i + 1] === "*") {
			if (pat[i + 2] === "/") {
				regex += "(?:.+/)?";
				i += 3;
			} else if (i > 0 && pat[i - 1] === "/") {
				regex += ".*";
				i += 2;
			} else {
				regex += ".*";
				i += 2;
			}
			continue;
		}
		if (pat[i] === "*") {
			regex += "[^/]*";
			i++;
			continue;
		}
		if (pat[i] === "?") {
			regex += "[^/]";
			i++;
			continue;
		}
		if (pat[i] === "{") {
			const end = pat.indexOf("}", i + 1);
			if (end > i) {
				const alts = pat
					.slice(i + 1, end)
					.split(",")
					.map((s) => escapeRegex(s));
				regex += `(?:${alts.join("|")})`;
				i = end + 1;
				continue;
			}
		}
		regex += escapeRegex(pat[i]);
		i++;
	}
	regex += "$";
	return new RegExp(regex).test(file);
}

function resolvePriorityAndGate(
	ownPriority: Priority | undefined,
	ownGate: GateTier | undefined,
	linked: Invariant[],
): { priority: Priority; gate: GateTier } {
	let priority = ownPriority;
	if (!priority) {
		for (const inv of linked) {
			if (
				inv.priority &&
				(!priority || priorityRank[inv.priority] < priorityRank[priority])
			) {
				priority = inv.priority;
			}
		}
	}
	let gate = ownGate;
	if (!gate) {
		for (const inv of linked) {
			if (inv.gate && (!gate || gateRank[inv.gate] < gateRank[gate])) {
				gate = inv.gate;
			}
		}
	}
	if (!priority && gate) {
		priority =
			gate === "smoke-core" || gate === "release-blocker"
				? "P0"
				: gate === "advisory"
					? "P3"
					: "P1";
	}
	if (!gate && priority) {
		gate =
			priority === "P0"
				? "release-blocker"
				: priority === "P3"
					? "advisory"
					: "core";
	}
	return {
		priority: priority ?? "P1",
		gate: gate ?? "core",
	};
}

function isHardBlockerTier(priority: Priority, gate: GateTier): boolean {
	return (
		priority === "P0" || gate === "smoke-core" || gate === "release-blocker"
	);
}

function isActiveWaiver(
	waiver: Waiver,
	scenarioId: string,
	platform: string,
	nowMs: number,
): boolean {
	const targetId = waiver.scenarioId ?? waiver.stateId;
	if (targetId !== scenarioId) return false;
	if (waiver.platform !== "*" && waiver.platform !== platform) return false;
	if (!waiver.approvedBy.trim() || !waiver.signature.trim()) return false;
	if (waiver.expiresAt) {
		const exp = Date.parse(waiver.expiresAt);
		if (!Number.isFinite(exp) || exp <= nowMs) return false;
	}
	return true;
}

const cellKey = (scenarioId: string, platform: string) =>
	`${platform}\0${scenarioId}`;

export function evaluateGate(input: GateInput): GateVerdict {
	const platforms = [...new Set(input.platforms)].sort();
	const invariants = input.invariants ?? [];
	const changedFiles = (input.changedFiles ?? [])
		.map(normalizeRelPath)
		.filter(Boolean);
	const waivers = input.waivers ?? [];
	const nowMs =
		input.now instanceof Date
			? input.now.getTime()
			: input.now !== undefined
				? new Date(input.now).getTime()
				: Date.now();

	const sha256Checks: GateVerdict["sha256Checks"] = {};
	const failedShaPlatforms = new Set<string>();
	const blockers: GateIssue[] = [];
	const ownerDecisions: GateIssue[] = [];

	const expectedMap = input.expectedSha256 ?? {};
	const actualMap = input.actualSha256 ?? {};
	for (const platform of Object.keys(expectedMap).sort()) {
		const expected = expectedMap[platform].trim().toLowerCase();
		const actualRaw = actualMap[platform];
		const actual = actualRaw ? actualRaw.trim().toLowerCase() : null;
		const match = actual !== null && actual === expected;
		sha256Checks[platform] = { expected, actual, match };
		if (!match) {
			failedShaPlatforms.add(platform);
			blockers.push({
				code:
					actual === null ? "MISSING_BINARY_SHA256" : "BINARY_SHA256_MISMATCH",
				platform,
				message:
					actual === null
						? `Missing binary SHA-256 for ${platform} (expected ${expected}).`
						: `Binary SHA-256 mismatch for ${platform}: expected ${expected}, got ${actual}.`,
			});
		}
	}

	const afterMap = new Map<string, CaptureEvidenceItem>();
	for (const item of input.afterEvidence) {
		afterMap.set(cellKey(item.scenarioId, item.platform), item);
	}
	const prevMap = new Map<string, PrevEvidenceItem>();
	for (const item of input.prevEvidence ?? []) {
		prevMap.set(cellKey(item.scenarioId, item.platform), item);
	}

	type ScenarioEntry = {
		id: string;
		kind: "state" | "sequence";
		group: string;
		surface: string;
		targetPlatforms: string[];
		priority: Priority;
		gate: GateTier;
		watchPaths: string[];
		sequence?: Sequence;
	};

	const scenarios: ScenarioEntry[] = [];
	for (const state of input.states) {
		const linked = invariants.filter((i) => i.states.includes(state.id));
		const { priority, gate } = resolvePriorityAndGate(
			state.priority,
			state.gate,
			linked,
		);
		const watchPaths = [
			...new Set(
				[
					...(state.watchPaths ?? []),
					...linked.flatMap((i) => [...(i.watchPaths ?? []), ...i.files]),
				].map(normalizeRelPath),
			),
		].sort();
		scenarios.push({
			id: state.id,
			kind: "state",
			group: state.group,
			surface: state.surface,
			targetPlatforms: platforms,
			priority,
			gate,
			watchPaths,
		});
	}
	for (const seq of input.sequences ?? []) {
		const linked = invariants.filter((i) => i.states.includes(seq.id));
		const { priority, gate } = resolvePriorityAndGate(
			seq.priority,
			seq.gate,
			linked,
		);
		const watchPaths = [
			...new Set(
				[
					...(seq.watchPaths ?? []),
					...linked.flatMap((i) => [...(i.watchPaths ?? []), ...i.files]),
				].map(normalizeRelPath),
			),
		].sort();
		const targetPlatforms = seq.platforms
			? platforms.filter((p) => seq.platforms?.includes(p))
			: platforms;
		scenarios.push({
			id: seq.id,
			kind: "sequence",
			group: seq.group,
			surface: seq.surface,
			targetPlatforms,
			priority,
			gate,
			watchPaths,
			sequence: seq,
		});
	}
	scenarios.sort((a, b) =>
		a.id < b.id ? -1 : a.id > b.id ? 1 : a.kind.localeCompare(b.kind),
	);

	const counts = emptyCounts();
	const byPriority: Record<Priority, GateCounts> = {
		P0: emptyCounts(),
		P1: emptyCounts(),
		P2: emptyCounts(),
		P3: emptyCounts(),
	};
	const matrix: GateMatrixRow[] = [];

	for (const scenario of scenarios) {
		const matchedChangedFiles = changedFiles.filter((file) =>
			scenario.watchPaths.some((pat) => matchGlob(pat, file)),
		);
		const isTouched = matchedChangedFiles.length > 0;

		for (const platform of scenario.targetPlatforms) {
			const k = cellKey(scenario.id, platform);
			const after = afterMap.get(k);
			const prev = prevMap.get(k);

			let status: CellStatus;
			let reason: string | undefined;
			let waiverId: string | undefined;
			let metrics: SequenceMetrics | undefined;

			if (failedShaPlatforms.has(platform)) {
				status = "FAIL";
				reason = `Platform ${platform} binary SHA-256 verification failed.`;
			} else if (after) {
				metrics = after.metrics;
				if (after.reviewVerdict === "bug") {
					status = "FAIL";
					reason = after.reviewNote || "Marked bug in review.";
				} else if (after.reviewVerdict === "harness" || after.harnessError) {
					status = "FAIL";
					reason =
						after.harnessError ||
						after.reviewNote ||
						"Capture harness failure.";
				} else if (!after.captured) {
					status = "FAIL";
					reason = "Capture was not produced.";
				} else if (scenario.kind === "sequence") {
					if (!after.metrics) {
						status = "FAIL";
						reason = "Missing sequence metrics.";
					} else {
						const failures = [
							...(after.assertionFailures ?? []),
							...evaluateSequenceAssertions(
								after.metrics,
								scenario.sequence?.assertions,
							),
						];
						const uniqueFailures = [...new Set(failures)];
						if (uniqueFailures.length > 0) {
							status = "FAIL";
							reason = uniqueFailures.join("; ");
						} else if (after.assertionsPassed === false) {
							status = "FAIL";
							reason = "Sequence assertions failed.";
						} else if (after.reviewVerdict === "unreviewed") {
							status = "UNREVIEWED";
							reason = "Capture present; review marked unreviewed.";
						} else {
							status = "PASS";
						}
					}
				} else if (after.reviewVerdict === "unreviewed") {
					status = "UNREVIEWED";
					reason = "Capture present; review marked unreviewed.";
				} else {
					status = "PASS";
				}
			} else {
				// Not present in --after: apply Smart Carry-Over policy.
				if (
					scenario.gate === "smoke-core" ||
					isHardBlockerTier(scenario.priority, scenario.gate)
				) {
					if (isTouched) {
						status = "STALE";
						reason = `watchPaths matched changed files (${matchedChangedFiles.join(", ")}); fresh pass required.`;
					} else {
						status = "MISSING";
						reason = `${scenario.gate}/${scenario.priority} requires a fresh pass in every RC.`;
					}
				} else if (isTouched) {
					status = "STALE";
					reason = `watchPaths matched changed files (${matchedChangedFiles.join(", ")}); fresh pass required.`;
				} else if (
					prev &&
					(prev.status === "PASS" || prev.status === "CARRIED_OVER")
				) {
					status = "CARRIED_OVER";
					reason = "Untouched scenario carried over from previous passing run.";
				} else {
					status = "MISSING";
					reason = "No fresh capture and no passing result in --prev.";
				}
			}

			// Apply signed waiver only for non-blocker tiers when SHA-256 passed.
			if (
				!failedShaPlatforms.has(platform) &&
				!isHardBlockerTier(scenario.priority, scenario.gate) &&
				(status === "FAIL" ||
					status === "STALE" ||
					status === "MISSING" ||
					status === "UNREVIEWED")
			) {
				const waiver = waivers.find((w) =>
					isActiveWaiver(w, scenario.id, platform, nowMs),
				);
				if (waiver) {
					status = "WAIVED";
					waiverId = waiver.id ?? `${scenario.id}:${platform}`;
					reason = `Waived by ${waiver.approvedBy}: ${waiver.reason}`;
				}
			}

			bumpCounts(counts, status);
			bumpCounts(byPriority[scenario.priority], status);

			if (status === "FAIL" || status === "STALE" || status === "MISSING") {
				if (scenario.priority === "P3" || scenario.gate === "advisory") {
					ownerDecisions.push({
						code: `ADVISORY_${status}`,
						scenarioId: scenario.id,
						platform,
						priority: scenario.priority,
						gate: scenario.gate,
						message: reason ?? `${scenario.id} (${platform}) is ${status}.`,
					});
				} else {
					blockers.push({
						code: `${scenario.priority}_${status}`,
						scenarioId: scenario.id,
						platform,
						priority: scenario.priority,
						gate: scenario.gate,
						message: reason ?? `${scenario.id} (${platform}) is ${status}.`,
					});
				}
			} else if (status === "UNREVIEWED") {
				if (isHardBlockerTier(scenario.priority, scenario.gate)) {
					blockers.push({
						code: `${scenario.priority}_UNREVIEWED`,
						scenarioId: scenario.id,
						platform,
						priority: scenario.priority,
						gate: scenario.gate,
						message: reason ?? `${scenario.id} (${platform}) is unreviewed.`,
					});
				} else {
					ownerDecisions.push({
						code: "UNREVIEWED_SCENARIO",
						scenarioId: scenario.id,
						platform,
						priority: scenario.priority,
						gate: scenario.gate,
						message: reason ?? `${scenario.id} (${platform}) is unreviewed.`,
					});
				}
			}

			matrix.push({
				scenarioId: scenario.id,
				kind: scenario.kind,
				group: scenario.group,
				surface: scenario.surface,
				priority: scenario.priority,
				gate: scenario.gate,
				platform,
				status,
				watchPaths: scenario.watchPaths,
				matchedChangedFiles,
				...(reason ? { reason } : {}),
				...(waiverId ? { waiverId } : {}),
				...(metrics ? { metrics } : {}),
			});
		}
	}

	const sha256Verified = failedShaPlatforms.size === 0;
	const verdict: GateDecision =
		blockers.length > 0 || !sha256Verified
			? "BLOCKED_CUT_NEXT_RC"
			: ownerDecisions.length > 0
				? "NEEDS_OWNER_DECISION"
				: "PROMOTE_READY";

	return {
		version: 2,
		verdict,
		sha256Verified,
		sha256Checks,
		counts,
		byPriority,
		blockers,
		ownerDecisions,
		matrix,
	};
}
