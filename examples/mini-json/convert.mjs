import { readFileSync } from "node:fs";

const { unit, samples } = JSON.parse(readFileSync(0, "utf8"));
const factors = { mm: 0.001, cm: 0.01, m: 1 };
if (process.argv.includes("--inject-bug")) factors.cm = 0.1;
if (!Object.hasOwn(factors, unit)) throw new Error(`Unknown unit: ${unit}`);

const metres = samples.map((value) => value * factors[unit]);
process.stdout.write(JSON.stringify({ metres }));
