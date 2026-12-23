import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const {
	REFRACT_MODE,
	REFRACT_OUTPUT,
	REFRACT_PLATFORM = "macos",
	REFRACT_STATE_ID = "timeline_idle",
} = process.env;

if (!REFRACT_OUTPUT) {
	throw new Error("Missing REFRACT_OUTPUT");
}

if (REFRACT_MODE === "sequence") {
	const color = REFRACT_PLATFORM === "macos" ? "0x125e53" : "0x1d4ed8";
	const res = spawnSync(
		"ffmpeg",
		[
			"-y",
			"-v",
			"error",
			"-f",
			"lavfi",
			"-i",
			`testsrc2=size=160x120:rate=12:duration=0.8`,
			"-vf",
			`drawbox=x=4:y=4:w=152:h=16:color=${color}@0.8:t=fill`,
			"-c:v",
			"libx264",
			"-pix_fmt",
			"yuv420p",
			"-movflags",
			"+faststart",
			REFRACT_OUTPUT,
		],
		{ windowsHide: true, encoding: "utf8" },
	);
	if (res.status !== 0) {
		const fallback = join(
			"captures",
			"after",
			REFRACT_PLATFORM,
			`${REFRACT_STATE_ID}.mp4`,
		);
		if (existsSync(fallback)) {
			copyFileSync(fallback, REFRACT_OUTPUT);
		} else {
			throw new Error(res.stderr || "ffmpeg failed to synthesize sequence");
		}
	}
} else {
	const pngBase64 =
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
	const fallback = join(
		"captures",
		"after",
		REFRACT_PLATFORM,
		`${REFRACT_STATE_ID}.png`,
	);
	if (existsSync(fallback)) {
		copyFileSync(fallback, REFRACT_OUTPUT);
	} else {
		writeFileSync(REFRACT_OUTPUT, Buffer.from(pngBase64, "base64"));
	}
}
