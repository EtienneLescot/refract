import { writeFile } from "node:fs/promises";
import { maxBytes } from "./process.js";

// This driver borrows an existing W3C session. The caller owns its lifecycle.
export async function webdriverCapture(
	target: string,
	output: string,
	timeout: number,
) {
	const url = URL.parse(target);
	if (
		!url ||
		!["http:", "https:"].includes(url.protocol) ||
		url.username ||
		url.password ||
		url.search ||
		url.hash ||
		!/\/session\/[a-zA-Z0-9._-]+\/?$/.test(url.pathname)
	)
		throw new Error(
			"Provide an HTTP(S) WebDriver session URL ending in /session/<id> without credentials or a query",
		);
	url.pathname = url.pathname.replace(/\/?$/, "/screenshot");
	const response = await fetch(url, {
		signal: AbortSignal.timeout(timeout),
		redirect: "error",
		headers: { accept: "application/json" },
	});
	if (!response.ok || !response.body) {
		await response.body?.cancel();
		throw new Error(`Screenshot request failed (HTTP ${response.status})`);
	}
	const chunks: Buffer[] = [];
	let total = 0;
	for await (const chunk of response.body) {
		total += chunk.length;
		if (total > Math.ceil(maxBytes / 3) * 4 + 1024 * 64)
			throw new Error("WebDriver response exceeds limit");
		chunks.push(Buffer.from(chunk));
	}
	const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
	if (typeof result?.value !== "string" || !result.value)
		throw new Error("Missing WebDriver screenshot value");
	await writeFile(output, Buffer.from(result.value, "base64"), { flag: "wx" });
}
