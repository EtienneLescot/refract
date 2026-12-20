export interface Difference {
	fixture: string;
	/** RFC 6901 JSON Pointer. The empty string denotes the entire document. */
	path: string;
	kind: "value" | "type" | "missing" | "extra";
	expected?: unknown;
	actual?: unknown;
}

function typeOf(value: unknown): string {
	if (value === null) return "null";
	return Array.isArray(value) ? "array" : typeof value;
}

export function compare(
	fixture: string,
	expected: unknown,
	actual: unknown,
	tolerance: number,
): Difference[] {
	const differences: Difference[] = [];
	function visit(left: unknown, right: unknown, path: string): void {
		if (left === right) return;
		if (left === undefined) {
			differences.push({ fixture, path, kind: "extra", actual: right });
		} else if (right === undefined) {
			differences.push({ fixture, path, kind: "missing", expected: left });
		} else if (typeOf(left) !== typeOf(right)) {
			differences.push({
				fixture,
				path,
				kind: "type",
				expected: left,
				actual: right,
			});
		} else if (Array.isArray(left) && Array.isArray(right)) {
			for (let i = 0; i < Math.max(left.length, right.length); i++) {
				visit(left[i], right[i], `${path}/${i}`);
			}
		} else if (left !== null && typeof left === "object") {
			const a = left as Record<string, unknown>;
			const b = right as Record<string, unknown>;
			const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
			for (const key of [...keys].sort()) {
				const token = key.replaceAll("~", "~0").replaceAll("/", "~1");
				visit(
					Object.hasOwn(a, key) ? a[key] : undefined,
					Object.hasOwn(b, key) ? b[key] : undefined,
					`${path}/${token}`,
				);
			}
		} else {
			if (
				typeof left === "number" &&
				typeof right === "number" &&
				Math.abs(left - right) <= tolerance
			)
				return;
			differences.push({
				fixture,
				path,
				kind: "value",
				expected: left,
				actual: right,
			});
		}
	}
	visit(expected, actual, "");
	return differences;
}
