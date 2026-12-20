import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";

const { data, width, height } = PNG.sync.read(readFileSync(process.argv[2]));
const index = 4 * (Math.floor(height / 2) * width + Math.floor(width / 2));
const [r, g, b] = data.subarray(index, index + 3);
assert.ok(
	g > 120 && g > r + 50 && g > b + 30,
	`Expected the green test surface, found rgb(${r},${g},${b})`,
);
console.log(`Verified ${width}×${height} test surface.`);
