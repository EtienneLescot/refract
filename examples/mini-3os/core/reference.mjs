import { readFileSync } from "node:fs";

const { layout, zoomActive, multiClip } = JSON.parse(readFileSync(0, "utf8"));
const scene = {
	layout,
	clipCount: multiClip ? 2 : 1,
	webcam: { reactiveZoom: layout === "pip" && zoomActive },
};
process.stdout.write(JSON.stringify(scene));
