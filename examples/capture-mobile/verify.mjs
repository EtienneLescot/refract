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
	// Skip system bars. Check the weather fixture, not device-specific typography.
	const pixel = 4 * (Math.floor(height / 4) * width + Math.floor(width / 3));
	const [red, green, blue] = data.subarray(pixel, pixel + 3);
	const degrees = state.preconditions.degrees;
	const matches =
		degrees < 10
			? blue > green && green > red
			: degrees >= 22
				? red > green && green > blue
				: green > blue && blue > red;
	assert.ok(
		matches,
		`${state.id}: unexpected background rgb(${red}, ${green}, ${blue})`,
	);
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
