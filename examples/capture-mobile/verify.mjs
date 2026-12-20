import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";

const { states } = JSON.parse(
	readFileSync(new URL("./plan.json", import.meta.url), "utf8"),
);
const screens = [];
for (const state of states) {
	const { width, height, data } = PNG.sync.read(
		readFileSync(join(process.argv[2], `${state.id}.png`)),
	);
	assert.ok(width >= 320 && height >= 480);
	// A modal can dim the whole screen without changing channel order. Check
	// actual background colors in the margins as well as above the reading.
	const { degrees } = state.preconditions;
	const expected =
		degrees < 10
			? [201, 227, 255]
			: degrees >= 22
				? [255, 214, 184]
				: [196, 240, 222];
	for (const [x, y] of [
		[0.33, 0.25],
		[0.1, 0.5],
		[0.9, 0.5],
		[0.5, 0.8],
	]) {
		const pixel = 4 * (Math.floor(height * y) * width + Math.floor(width * x));
		const rgb = data.subarray(pixel, pixel + 3);
		assert.ok(
			expected.every((value, i) => Math.abs(rgb[i] - value) <= 4),
			`${state.id}: expected rgb(${expected}) at (${x}, ${y}), got rgb(${[...rgb]}). Check for overlays.`,
		);
	}
	const content = data.subarray(
		4 * width * Math.floor(height * 0.3),
		4 * width * Math.floor(height * 0.7),
	);
	assert.ok(
		!screens.some((other) => other.equals(content)),
		`Repeat frame for ${state.id}`,
	);
	screens.push(content);
}
console.log(
	`Verified ${screens.length} distinct mobile screens and their expected temperature bands.`,
);
