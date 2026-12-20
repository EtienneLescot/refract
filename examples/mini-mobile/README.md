# Offline notes on iOS and Android

Type **Train at 14:30** offline. Dismiss the keyboard and reopen the editor
on the same device, still offline. The exact text should return.

SwiftUI binds the editor to `@AppStorage("note.draft")`. Jetpack Compose
reads and writes `"body"` in private preferences. Each client owns its state
and storage. They share only the behavior described in `parity/`.

The iOS toolbar adds **Done**. Android uses system Back. The exception in
`draft_offline` applies only to the `keyboard-done` rule. Both clients must
still expose an editor named **Note** and persist the draft.

Run from the repository root with Node.js. The checks need no mobile SDK.

```sh
npm ci
npm run build
node dist/packages/cli/index.js check --root examples/mini-mobile --strict
node dist/packages/cli/index.js context resume_draft --root examples/mini-mobile
node --test dist/tests/mobile.test.js
```

The test changes the Android read key in a temporary copy and expects
`CONTRACT_CARDINALITY` on `restore-draft`. The clients are source fixtures.
Static checks inspect the bindings, labels and call sites. Confirm actual
persistence, keyboard dismissal and accessibility on each device.
