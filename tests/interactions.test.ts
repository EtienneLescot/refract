import assert from "node:assert/strict";
import test from "node:test";
import type { InteractionRule } from "../packages/model.js";
import { checkInteractions } from "../packages/verifiers/interactions.js";

const swift: InteractionRule = {
	id: "hit-area",
	platform: "mac",
	kind: "swift-button",
};
function inspect(text: string, rule = swift) {
	return checkInteractions(
		[{ platform: "mac", path: "View.swift", text }],
		[rule],
		["mac"],
	);
}

test("SwiftUI labels may be trailing, named or configured through the outer modifier chain", () => {
	assert.deepEqual(
		inspect(`
    Button { send("}") }
    label: {
      HStack { Text("Save") }
        .frame(maxWidth: .infinity)
        .contentShape(Rectangle())
    }
    Button(action: save) { Image("Save").padding().contentShape( Rectangle() ) }
    Button(action: save, label: { Text("Save").contentShape(Rectangle()) })
    Button("Save", action: save)
      .frame(width: 100)
      .contentShape(.interaction, SwiftUI.Rectangle())
      .help("Save")
  `),
		[],
	);
});

test("a shape on a sibling, child, action or before the final sizing modifier cannot pass", () => {
	const findings = inspect(`Button("A") { save() }
Button("B", action: save).contentShape(Rectangle())
Button { save() } label: { HStack { Text("C").contentShape(Rectangle()) }.frame(height: 32) }
Button("D") { render().contentShape(Rectangle()) }
Button(action: save) { Text("E").contentShape(Rectangle()).padding(6) }
Button { save() } label: { Text("F").contentShape(Rectangle()) }.frame(width: 120)
Button("G") { save() }.contentShape(Circle())`);
	assert.deepEqual(
		findings.map((f) => f.line),
		[1, 3, 4, 5, 6, 7],
	);
	assert.ok(findings.every((f) => f.code === "SWIFT_BUTTON_HIT_TARGET"));
});

test("fake buttons in comments and strings are ignored, as are commented fixes", () => {
	const findings = inspect(`// Button("Other", action: other)
let mock = #"Button("Fake") {}"#
/* Button {} label: { Text("No") } */
Button(action: save) { Text(".contentShape(Rectangle())") } // .contentShape(Rectangle())`);
	assert.deepEqual(
		findings.map((f) => f.line),
		[4],
	);
});

test("comma-separated controls cannot borrow each other's hit area", () => {
	const findings = inspect(
		'row(Button("X") {}, Button("Y") {}.contentShape(Rectangle()))',
	);
	assert.deepEqual(
		findings.map((f) => f.code),
		["SWIFT_BUTTON_HIT_TARGET"],
	);
});

test("require checks each chained control independently, including multiline argument lists", () => {
	const tooltip: InteractionRule = {
		id: "tooltip",
		kind: "require",
		platform: "mac",
		pattern: "\\bButton\\b",
		expect: "\\.help\\(",
	};
	const findings = inspect(
		`Button(
  "Open", action: open
).help("Open")
Button("Save", action: save) // .help("Save")
Button("Close", action: close)
  .help("Close")
Button("Cut", action: cut); Button("Paste", action: paste).help("Paste")`,
		tooltip,
	);
	assert.deepEqual(
		findings.map((f) => [f.code, f.line]),
		[
			["INTERACTION_REQUIRED", 4],
			["INTERACTION_REQUIRED", 7],
		],
	);
});

test("forbid respects severity, custom messages, path scope and platform selection", () => {
	const rule: InteractionRule = {
		id: "cursor",
		kind: "forbid",
		platform: "mac",
		pattern: "wrongCursor",
		files: ["View.swift"],
		severity: "warning",
		message: "Use a resize cursor.",
	};
	const [warning] = inspect("wrongCursor()", rule);
	assert.equal(warning.severity, "warning");
	assert.equal(warning.message, rule.message);
	assert.equal(warning.code, "INTERACTION_FORBIDDEN");
	assert.deepEqual(inspect("wrongCursor()", { ...rule, platform: "win" }), []);
	assert.deepEqual(
		inspect("wrongCursor()", { ...rule, files: ["Missing.swift"] }).map(
			(f) => f.code,
		),
		["INTERACTION_FILE_MISSING"],
	);
});
