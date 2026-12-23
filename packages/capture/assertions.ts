import type { SequenceAssertions, SequenceMetrics } from "../model.js";

export function evaluateSequenceAssertions(
	metrics: SequenceMetrics,
	assertions?: SequenceAssertions,
): string[] {
	const failures: string[] = [];
	if (metrics.decodeExitCode !== 0) {
		failures.push(
			`Video decode failed with exit code ${metrics.decodeExitCode}`,
		);
	}
	if (!assertions) return failures;
	if (
		assertions.minDurationSec !== undefined &&
		metrics.ffprobe.duration < assertions.minDurationSec
	) {
		failures.push(
			`Duration ${metrics.ffprobe.duration.toFixed(3)}s is below minDurationSec ${assertions.minDurationSec}s`,
		);
	}
	if (
		assertions.maxDurationSec !== undefined &&
		metrics.ffprobe.duration > assertions.maxDurationSec
	) {
		failures.push(
			`Duration ${metrics.ffprobe.duration.toFixed(3)}s exceeds maxDurationSec ${assertions.maxDurationSec}s`,
		);
	}
	if (assertions.maxFrozenFrameRun !== undefined) {
		const maxRun = metrics.frozenFrameRuns.reduce<number>((best, run) => {
			const len = typeof run === "number" ? run : run.length;
			return Math.max(best, len);
		}, 0);
		if (maxRun > assertions.maxFrozenFrameRun) {
			failures.push(
				`Frozen frame run of ${maxRun} frames exceeds maxFrozenFrameRun ${assertions.maxFrozenFrameRun}`,
			);
		}
	}
	if (assertions.requireMonotonicTimecode && !metrics.monotonicTimecode) {
		failures.push("Video timestamps are not monotonically non-decreasing");
	}
	if (assertions.requireAudioTrack) {
		const hasAudio =
			metrics.hasAudio ??
			metrics.ffprobe.hasAudio ??
			Boolean(metrics.ffprobe.audioCodec);
		if (!hasAudio) failures.push("Required audio track is missing");
	}
	if (assertions.maxPreviewExportDelta !== undefined) {
		if (metrics.previewExportDelta === undefined) {
			failures.push(
				"Missing previewExportDelta measurement for maxPreviewExportDelta assertion",
			);
		} else if (metrics.previewExportDelta > assertions.maxPreviewExportDelta) {
			failures.push(
				`previewExportDelta ${metrics.previewExportDelta} exceeds maxPreviewExportDelta ${assertions.maxPreviewExportDelta}`,
			);
		}
	}
	return failures;
}
