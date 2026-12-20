import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const {
	REFRACT_STATE_FILE: file,
	REFRACT_TARGET: device,
	REFRACT_PLATFORM: platform,
} = process.env;
const {
	preconditions: { city, degrees },
} = JSON.parse(readFileSync(file, "utf8"));
if (!/^[A-Za-z]+$/.test(city) || !Number.isInteger(degrees))
	throw new Error("Invalid demo input");

const bundle = "org.refract.sample";
if (platform === "android" && /^emulator-\d+$/.test(device)) {
	execFileSync(
		"adb",
		[
			"-s",
			device,
			"shell",
			"am",
			"start",
			"-W",
			"-S",
			"-n",
			`${bundle}/.MainActivity`,
			"--es",
			"city",
			city,
			"--ei",
			"degrees",
			String(degrees),
		],
		{ stdio: "inherit" },
	);
} else if (platform === "ios" && /^[\da-f-]{36}$/i.test(device)) {
	const folder = process.env.SAMPLE_DOCUMENTS;
	if (!folder)
		throw new Error(
			"Use run.sh to start the sample and resolve the app container.",
		);
	const token = randomUUID();
	const temp = join(folder, "new.json");
	const ready = join(folder, "ready.txt");
	writeFileSync(temp, JSON.stringify({ city, degrees, token }));
	renameSync(temp, join(folder, "request.json"));
	const limit = Date.now() + 35000;
	while (!existsSync(ready) || readFileSync(ready, "utf8") !== token) {
		if (Date.now() > limit)
			throw new Error(`The UIKit scene did not acknowledge ${city}`);
		await delay(80);
	}
} else
	throw new Error(
		"Specify a disposable Android emulator or iOS Simulator for this example",
	);
