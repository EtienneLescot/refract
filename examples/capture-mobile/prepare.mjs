import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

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
	execFileSync(
		"xcrun",
		[
			"simctl",
			"launch",
			"--terminate-running-process",
			device,
			bundle,
			city,
			String(degrees),
		],
		{ stdio: "inherit" },
	);
} else
	throw new Error(
		"Specify a disposable Android emulator or iOS Simulator for this example",
	);
