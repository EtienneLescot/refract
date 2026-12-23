export type Priority = "P0" | "P1" | "P2" | "P3";
export type GateTier = "smoke-core" | "release-blocker" | "core" | "advisory";

export interface SourceFile {
	platform: string;
	/** Normalized project-relative path, using forward slashes. */
	path: string;
	text: string;
}

export interface Finding {
	code: string;
	severity: "error" | "warning";
	message: string;
	platform?: string;
	file?: string;
	line?: number;
	ruleId?: string;
	stateId?: string;
}
export interface PatternRule {
	pattern: string;
	files?: string[];
	min?: number;
	max?: number;
	forbid?: string[];
}
export interface Contract {
	id: string;
	commandId?: string;
	catalogId?: string;
	states: string[];
	platforms: Record<string, PatternRule>;
}
export interface Pipeline {
	id: string;
	platform: string;
	consumers: string[];
	shared: string;
}
export interface Budget {
	max: number;
	mode: "ratchet" | "fixed";
	baseline?: Record<string, number>;
}
export interface Architecture {
	budget?: Budget;
	mutationPatterns?: string[];
	pipelines?: Pipeline[];
}
export interface InteractionRule {
	id: string;
	platform: string;
	kind: "swift-button" | "require" | "forbid";
	files?: string[];
	pattern?: string;
	expect?: string;
	message?: string;
	severity?: "error" | "warning";
}

export interface CaptureSettings {
	driver:
		| "windows"
		| "macos"
		| "x11"
		| "wayland"
		| "android"
		| "ios-simulator"
		| "command"
		| "webdriver";
	target?: string;
	prepare?: string[];
	command?: string[];
	sequenceCommand?: string[];
	cleanup?: string[];
	timeoutMs?: number;
	settleMs?: number;
}

export interface Config {
	name: string;
	reference?: { id: string; label: string; type: string; root?: string };
	platforms: Record<
		string,
		{
			lang: string;
			root: string;
			capture?: string | CaptureSettings;
			extensions?: string[];
		}
	>;
	core?: { root: string };
	ssot: {
		states: string;
		contracts: string;
		rubric: string;
		invariants: string;
		sequences?: string;
	};
	budgets?: { directUiDocMutation: Budget };
	diff?: { matrix: string; reference?: string; candidate: string };
}
export interface State {
	id: string;
	group: string;
	surface: string;
	preconditions: Record<string, unknown>;
	requiredControls: {
		id: string;
		cardinality?: number;
		labels?: Record<string, string>;
		default?: unknown;
		range?: [number, number];
		unit?: string;
	}[];
	visibilityRules: {
		control: string;
		when: string;
		status: "hidden" | "collapsed" | "disabled" | "visible";
	}[];
	platformExceptions: { platform: string; reason: string; ruleId?: string }[];
	rubric?: string[];
	priority?: Priority;
	gate?: GateTier;
	watchPaths?: string[];
}
export interface SequenceAssertions {
	minDurationSec?: number;
	maxDurationSec?: number;
	maxFrozenFrameRun?: number;
	requireMonotonicTimecode?: boolean;
	requireAudioTrack?: boolean;
	maxPreviewExportDelta?: number;
}
export interface Sequence {
	id: string;
	group: string;
	surface: string;
	priority?: Priority;
	gate?: GateTier;
	watchPaths?: string[];
	platforms?: string[];
	preconditions?: Record<string, unknown>;
	actions: Record<string, unknown>[];
	rubric?: string[];
	assertions?: SequenceAssertions;
	platformExceptions?: { platform: string; reason: string; ruleId?: string }[];
}
export type FrozenFrameRun =
	| number
	| {
			startFrame: number;
			length: number;
			startSec?: number;
			durationSec?: number;
	  };
export interface SequenceMetrics {
	$schema?: string;
	stateId?: string;
	platform?: string;
	ffprobe: {
		codec: string;
		fps: number;
		duration: number;
		width: number;
		height: number;
		audioCodec?: string | null;
		hasAudio?: boolean;
		pixelFormat?: string;
	};
	frozenFrameRuns: FrozenFrameRun[];
	frameDeltas: (number | { frame: number; delta: number })[];
	monotonicTimecode: boolean;
	decodeExitCode: number;
	hasAudio?: boolean;
	previewExportDelta?: number;
	totalFrames?: number;
	bytes?: number;
}
export interface Waiver {
	id?: string;
	scenarioId?: string;
	stateId?: string;
	platform: string;
	reason: string;
	approvedBy: string;
	signature: string;
	expiresAt?: string;
}
export interface ContractSet {
	contracts: Contract[];
	interactions: InteractionRule[];
	pipelines?: Pipeline[];
	mutationPatterns?: string[];
}
export interface RubricItem {
	id: string;
	description: string;
}
export interface Rubric {
	adaptations: RubricItem[];
	redLines: RubricItem[];
}
export interface Invariant {
	id: string;
	domain: string;
	description: string;
	states: string[];
	files: string[];
	checks: {
		kind: "contract" | "interaction" | "pipeline" | "architecture" | "diff";
		id: string;
	}[];
	priority?: Priority;
	gate?: GateTier;
	watchPaths?: string[];
}
export interface Project {
	root: string;
	config: Config;
	states: State[];
	sequences?: Sequence[];
	rules: ContractSet;
	rubric: Rubric;
	invariants: Invariant[];
}
