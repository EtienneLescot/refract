# A desktop migration with three intentional regressions

Three small SwiftUI, Win32/Rust and GTK4/Rust source fixtures share a scene model.
This case is inspired by the OpenScreen V3 migration. The native fragments exist
for static analysis. They need no OS SDK and do not build into an application.

From the repository root, run `npm ci` once. Then run each command separately.
The first two are expected to exit with code 1.

```sh
npm run parity -- check --root examples/mini-3os --strict
npm run parity -- diff-core --root examples/mini-3os --ref "node core/reference.mjs" --cand "node core/candidate.mjs" --matrix fixtures
npm run parity -- context export_ready --root examples/mini-3os
npm run parity -- audit --root examples/mini-3os --strict
npm run parity -- gallery --root examples/mini-3os --reference captures/reference --before captures/before --after captures/after --out .parity/review
```

| Evidence | Injected defect | Repair in a scratch copy |
| --- | --- | --- |
| `CONTRACT_FORBIDDEN` | A Win32 toolbar uses a single arrow for an eight-position picker. | In `native/windows/main.rs` replace `Icon::Text("↗")` with `Icon::AnchorGrid`. |
| `SWIFT_BUTTON_HIT_TARGET` | The SwiftUI label lacks an explicit hit shape. | In `native/macos/Toolbar.swift` add `.contentShape(Rectangle())` after `.frame(…)`. |
| `/webcam/reactiveZoom` | The model shrinks the camera outside picture-in-picture. Cases 7 and 8 fail for split view with active zoom. | In `core/candidate.mjs` set `reactiveZoom` to `layout === "pip" && zoomActive`. |

The integration test makes these repairs in a temporary copy and checks that
both commands pass. The original fixture stays red. An audit can pass before
repair because the checks are wired up and the mutation budget holds.

## Explore the review

Open `.parity/review/index.html` inside this example. The PNGs are synthetic
illustrations of the three states. They are labeled as fixtures. No screenshots
of a real application or recordings from an OS are included. The optional
`captures/after/_reviews.json` file supplies the verdicts.

The zoom defect affects three clients. Together with one icon and one hit area
this produces five affected state/platform pairs. One Linux comparison is
missing a before image to exercise harness reporting. A screenshot cannot
establish whether a whole button is clickable. Confirm the behavior on a device.
