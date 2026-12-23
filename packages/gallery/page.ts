import { appendFileSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { GalleryReport } from "./index.js";
import { styles } from "./styles.js";
import { startViewer } from "./viewer.js";

const maxInlineVideoBytes = 32 * 1024 * 1024;

const shell = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data: blob: 'self'; base-uri 'none'">
<title>Capture review · Refract</title>
<style>${styles}</style>
</head>
<body>
<header>
  <div class="brand">
    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none">
      <rect width="32" height="32" rx="8" fill="#125e53"/>
      <rect x="7" y="7" width="12" height="18" rx="2" stroke="white" stroke-width="2"/>
      <rect x="13" y="7" width="12" height="18" rx="2" stroke="#90eed1" stroke-width="2"/>
    </svg>
    Refract
    <span>Capture review</span>
  </div>
  <div id="summary"></div>
</header>
<div class="workspace">
  <aside aria-label="State filters and navigation">
    <div class="filters">
      <label class="search">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="8.5" cy="8.5" r="5.6"/><path d="M13 13l4 4"/>
        </svg>
        <input id="query" type="search" placeholder="Search states or notes" aria-label="Search states or notes">
      </label>
      <label class="wide">Group<select id="group"></select></label>
      <label>Verdict<select id="verdict"></select></label>
      <label>Severity<select id="severity"></select></label>
    </div>
    <div class="row list-title">
      <strong id="count" aria-live="polite"></strong>
      <button id="reset">Reset filters</button>
    </div>
    <nav id="states" aria-label="States"></nav>
    <div class="keys"><kbd>←</kbd><kbd>→</kbd> States <kbd>/</kbd> Search</div>
  </aside>
  <main>
    <div id="empty" hidden>No matching states. Try changing the filters.</div>
    <section id="review" aria-label="Review selected state">
      <div class="row">
        <div id="groupName"></div>
        <div class="steps">
          <small id="position"></small>
          <button id="prev" aria-label="Previous state">←</button>
          <button id="next" aria-label="Next state">→</button>
        </div>
      </div>
      <div aria-live="polite">
        <h1 id="title"></h1>
        <code id="stateId"></code>
      </div>
      <div id="toolbar" class="row toolbar">
        <div class="switch" role="group" aria-label="Comparison mode">
          <button id="all" aria-pressed="true">All platforms</button>
          <button id="pair" aria-pressed="false">Before / After</button>
        </div>
        <select id="stage" aria-label="Capture stage"></select>
        <select id="platform" aria-label="Platform" hidden></select>
      </div>
      <div id="seqToolbar" class="row toolbar seq-toolbar" hidden>
        <button id="syncToggle" aria-pressed="true">Sync playback</button>
        <div class="seq-controls">
          <button id="seqPlay">Play all</button>
          <button id="seqPause">Pause all</button>
          <input id="seqSeek" type="range" min="0" max="1000" value="0" aria-label="Seek all videos">
          <small id="seqTime">0.00s / 0.00s</small>
        </div>
      </div>
      <div id="cards"></div>
      <div id="details"></div>
    </section>
  </main>
</div>
<dialog id="lightbox" aria-labelledby="caption">
  <form method="dialog" class="row">
    <strong id="caption"></strong>
    <button aria-label="Close preview">×</button>
  </form>
  <img id="preview" alt="">
</dialog>
<noscript>Enable JavaScript to compare captures.</noscript>`;

export function writePage(
	file: string,
	report: GalleryReport,
	images: Map<string, string>,
	videos: Map<string, string> = new Map(),
) {
	// Only the machine report needs the source paths. Keep local folder names out of the HTML.
	const inline = structuredClone(report);
	const refs = new Map([...images.keys()].map((path, i) => [path, `png-${i}`]));
	const embeddedVideos = new Map<string, { id: string; diskPath: string }>();
	let videoIndex = 0;
	for (const [relPath, diskPath] of videos.entries()) {
		if (statSync(diskPath).size <= maxInlineVideoBytes) {
			embeddedVideos.set(relPath, { id: `mp4-${videoIndex++}`, diskPath });
		}
	}
	for (const state of inline.states) {
		for (const entry of state.comparisons) {
			for (const stage of inline.stages) {
				const path = entry.files[stage];
				if (path) {
					if (state.kind === "sequence") {
						const embedded = embeddedVideos.get(path);
						if (embedded) entry.files[stage] = embedded.id;
					} else {
						entry.files[stage] = refs.get(path);
					}
				}
				const sheetPath = entry.sheets?.[stage];
				if (sheetPath && entry.sheets) {
					entry.sheets[stage] = refs.get(sheetPath);
				}
			}
		}
	}
	// Keep the JSON in a non-executable block. A literal '<' could close it even in a string.
	const data = JSON.stringify({ report: inline }).replaceAll("<", "\\u003c");
	writeFileSync(
		file,
		`${shell}\n<script id="data" type="application/json">${data}</script>\n`,
	);
	// One asset per chunk keeps long reviews below the engine's string-length limit.
	let index = 0;
	for (const path of images.values()) {
		const bytes = readFileSync(path).toString("base64");
		appendFileSync(
			file,
			`<script id="png-${index++}" type="image/png">${bytes}</script>\n`,
		);
	}
	for (const { id, diskPath } of embeddedVideos.values()) {
		const bytes = readFileSync(diskPath).toString("base64");
		appendFileSync(
			file,
			`<script id="${id}" type="video/mp4">${bytes}</script>\n`,
		);
	}
	appendFileSync(
		file,
		`<script>(${startViewer.toString()})();</script>\n</body>\n</html>\n`,
	);
}
