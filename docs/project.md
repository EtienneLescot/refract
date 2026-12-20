# A project in five documents

Each file has a [JSON Schema](../schema). The loader validates the documents
and their cross-references. Paths in data are relative to the project root and
use forward slashes. Editor `$schema` links are relative to the document itself.
Use JSON, YAML without aliases or Markdown containing exactly one fenced JSON
block. Keep one authoritative file for each role.

| Document | Responsibility |
| --- | --- |
| [parity.config.json](../schema/parity.config.schema.json) | Source roots, manifest paths and optional budgets or model files |
| [states](../schema/states.schema.json) | What a reviewer or a test should observe under specific preconditions |
| [contracts](../schema/contracts.schema.json) | How each implementation exposes the behavior in source |
| [rubric](../schema/rubric.schema.json) | Differences a reviewer can accept and defects that block approval |
| [invariants](../schema/invariants.schema.json) | Stable rules, indexed files and links to executable checks |

## Start with the clients

```json
{
  "name": "Notes",
  "platforms": {
    "ios": { "lang": "swift", "root": "ios" },
    "android": { "lang": "kotlin", "root": "android" }
  },
  "ssot": {
    "states": "parity/states.json",
    "contracts": "parity/contracts.json",
    "rubric": "parity/rubric.json",
    "invariants": "parity/invariants.yaml"
  }
}
```

Platform IDs are project-defined. You can model two clients on the same OS.
`lang` documents the implementation. Source discovery recognizes common Swift,
C, C++, Objective-C, Rust, Kotlin, Java, JS, TS, Python, C#, Vala and markup
extensions. Override with `"extensions": [".swift", ".metal"]`. Directory traversal
skips symlinks, Git metadata, `.parity`, build outputs, vendor and dependency
directories. A selected root with no supported source files is a harness error.

`core.root` is optional metadata. With a reference gallery, set `reference` to
an object with `id`, `label`, `type` and a `root` for shared `<stateId>.png` files.
Run [capture](capture.md) to create a platform-specific series. The CLI also supports a standalone plan without a project manifest.

## Describe what must survive

The [notes example](../examples/mini-mobile/parity) defines `draft_offline` and
`resume_draft`. A required control's `id` must match `commandId` or `catalogId` on
a contract linked to the state. Every targeted client needs its own mapping.
An exception permits an omitted mapping only for the named `platform` and
`ruleId` in that state. It never suppresses a finding from a supplied mapping.

```json
{
  "id": "restore-draft",
  "commandId": "restore",
  "states": ["resume_draft"],
  "platforms": {
    "ios": { "pattern": "@AppStorage\\(\"note\\.draft\"\\)", "min": 1, "max": 1 },
    "android": { "pattern": "cache\\.getString\\(\"body\"", "min": 1, "max": 1 }
  }
}
```

In a contract, `min` and `max` count occurrences in source. In a state,
`cardinality` describes what the user sees. A loop might render eight items at
a single call site. Use an appropriate runtime test for dynamic counts, labels,
visibility, defaults, ranges and units. Review metadata alone cannot enforce them.
See [pattern options and interaction rules](../packages/verifiers).

The rubric lists `adaptations` and `redLines`, each with a stable `id` and a
`description`. A state's `rubric` list selects the relevant entries. Omitting it
includes the full rubric in context. Replace the starter text with your own decisions.

## Link the evidence

```yaml
invariants:
  - id: local-restore
    domain: notes
    description: Reopening the editor offline restores the saved text.
    states: [resume_draft]
    files: [ios/NoteEditor.swift, android/NoteField.kt]
    checks:
      - { kind: contract, id: restore-draft }
```

`parity context` looks up an exact state ID, then an exact domain, then an
indexed file path. Include files explicitly in invariants or static rule scopes.
State, contract, interaction, pipeline and rubric IDs should be stable.
`parity audit` reports `UNENFORCED_INVARIANT` when a check list is empty or a
check points to an unavailable verifier. It also checks indexed paths.

| Check kind | How the ID resolves |
| --- | --- |
| `contract` | Entry in `contracts` |
| `interaction` | Entry in `interactions` |
| `pipeline` | Entry in `pipelines` with at least two `consumers` and one `shared` pattern |
| `architecture` | `direct-ui-doc-mutation` when a budget is enabled |
| `diff` | JSON fixture filename inside `diff.matrix` |

For `diff` links, provide a `diff` object in the project config. Set `matrix` to
the fixtures directory, `candidate` to a program path and optionally `reference`
to another program path. An audit checks that files resolve and that goldens
exist when there is no reference. It never invokes a program from a manifest.
Run [diff-core](../packages/diff-core) explicitly in CI for behavior coverage.

## Optional architecture checks

Apps that enforce a command boundary can opt in to a budget.

```json
{
  "budgets": {
    "directUiDocMutation": {
      "mode": "ratchet",
      "max": 2,
      "baseline": { "ios": 1, "android": 1 }
    }
  }
}
```

`check` enforces the aggregate maximum and any per-client limits. Override
`mutationPatterns` in the contracts file for a different model naming scheme.
In `ratchet` mode, `audit --strict` blocks unused budget until you lower the
limits. Use `audit --baseline <previous-parity.config.json>` to reject increases,
removed limits or a switch to `fixed` mode. The [generated workflow](../templates/github-actions/parity.yml)
uses the previous Git revision when available. Run all clients for this gate.
A count budget cannot detect a new write that replaces another within one client.

Independently, list any shared code paths that must use the same entry point.
For instance, an editor preview and export may consume the same scene builder.
Each `pipelines` rule checks for a `shared` regex in **every** declared consumer.
A model test should still compare their outputs.

## CI and trust

The starter workflow checks sources and audit links on Linux. Add a separate
job for your trusted adapters, platform tests and captures when relevant.
Run unfamiliar projects in an isolated CI environment. Regexes run on local
source, executable adapters inherit the caller's environment, and gallery
HTML embeds every included screenshot. Review captures before sharing them.
