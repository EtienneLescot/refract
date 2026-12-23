# Timeline scrubbing sequence & gate example

Demonstrates Refract v2:

- `parity/states.json` with `priority: "P0"`, `gate: "smoke-core"`, and `watchPaths`.
- `parity/sequences.json` with animated sequence definitions (`actions[]`, `assertions`, `priority`, `gate`, `watchPaths`).
- `parity capture --sequences` producing `<id>.mp4`, `<id>.sheet.png`, `<id>.metrics.json`, and `_capture.json`.
- `parity gate` evaluating SHA-256 verification, `smoke-core` fresh requirements, `STALE` invalidation via `watchPaths`, and `CARRIED_OVER` from `--prev`.
- `parity gallery` rendering an interactive `<video controls>` player with synchronized play/pause/seek across platforms, contact sheets, and frame metrics.

## Commands

```sh
# 1. Static contracts and invariant links
node dist/packages/cli/index.js check --root examples/sequence-scrubbing --strict
node dist/packages/cli/index.js audit --root examples/sequence-scrubbing --strict

# 2. Capture static states + animated sequences (requires ffmpeg/ffprobe)
node dist/packages/cli/index.js capture --root examples/sequence-scrubbing --platform macos --out .parity/after --sequences --json

# 3. Deterministic RC promotion gate with Smart Carry-Over
node dist/packages/cli/index.js gate --root examples/sequence-scrubbing --after captures/after --prev captures/prev --changed-files captures/changed.txt --json

# 4. Offline video + PNG gallery with synchronized playback
node dist/packages/cli/index.js gallery --root examples/sequence-scrubbing --before captures/prev --after captures/after --out .parity/review --json
```
