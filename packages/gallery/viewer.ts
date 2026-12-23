import type { GalleryReport } from "./index.js";

// This function is serialized into the offline page. Keep all runtime dependencies local.
export function startViewer() {
	type State = GalleryReport["states"][number];
	type Entry = State["comparisons"][number];
	type Stage = GalleryReport["stages"][number];
	const get = <T extends HTMLElement = HTMLElement>(id: string) =>
		document.getElementById(id) as T;
	const { report }: { report: GalleryReport } = JSON.parse(
		get("data").textContent ?? "",
	);
	const make = <K extends keyof HTMLElementTagNameMap>(
		tag: K,
		text = "",
		className = "",
	) => {
		const element = document.createElement(tag);
		element.textContent = text;
		element.className = className;
		return element;
	};
	const label = (name: string) =>
		name === "macos"
			? "macOS"
			: name === "ios"
				? "iOS"
				: name.charAt(0).toUpperCase() + name.slice(1);
	const badge = (type: string, text: string) => {
		const node = make("span", text, `badge ${type}`);
		node.prepend(make("span", "", "dot"));
		return node;
	};
	const status = (item: Entry) =>
		badge(
			item.verdict,
			item.severity === "none"
				? label(item.verdict)
				: `${label(item.verdict)} · ${label(item.severity)}`,
		);
	const options = (id: string, values: string[], empty?: string) => {
		const field = get<HTMLSelectElement>(id);
		if (empty) field.add(new Option(empty, ""));
		for (const value of values) field.add(new Option(label(value), value));
		return field;
	};
	const { images, videos, bugs, harness } = report.summary;
	const unreviewed = report.states.reduce(
		(count, state) =>
			count +
			state.comparisons.filter((item) => item.verdict === "unreviewed").length,
		0,
	);
	const totalMedia = images + (videos ?? 0);
	get("summary").append(
		make("span", `${totalMedia} capture${totalMedia === 1 ? "" : "s"}`),
		...(videos
			? [make("span", `${videos} sequence${videos === 1 ? "" : "s"}`)]
			: []),
		...(unreviewed ? [badge("unreviewed", `${unreviewed} unreviewed`)] : []),
		...(bugs ? [badge("bug", `${bugs} bug${bugs === 1 ? "" : "s"}`)] : []),
		...(harness ? [badge("harness", `${harness} harness`)] : []),
	);
	const query = get<HTMLInputElement>("query");
	const groups = [...new Set(report.states.map((s) => s.group))].sort();
	const group = options("group", groups, "All groups");
	const verdict = options(
		"verdict",
		["bug", "pass", "unreviewed", "harness"],
		"All",
	);
	const severity = options(
		"severity",
		["critical", "high", "medium", "low", "none"],
		"All",
	);
	const stage = options("stage", report.stages);
	const platform = options("platform", report.platforms);
	const lightbox = get<HTMLDialogElement>("lightbox");
	const nav = get("states");
	const cards = get("cards");
	const details = get("details");
	const prev = get<HTMLButtonElement>("prev");
	const next = get<HTMLButtonElement>("next");
	const seqToolbar = get("seqToolbar");
	const syncToggle = get<HTMLButtonElement>("syncToggle");
	const seqPlay = get<HTMLButtonElement>("seqPlay");
	const seqPause = get<HTMLButtonElement>("seqPause");
	const seqSeek = get<HTMLInputElement>("seqSeek");
	const seqTime = get("seqTime");
	const single = report.stages.length === 1;
	get("toolbar").hidden = single;
	if (!single && !report.stages.includes("before"))
		get("pair").textContent = "Reference / After";
	stage.value = "after";
	let paired = false;
	let selected = 0;
	let visible = report.states;
	let syncEnabled = true;
	let syncing = false;
	let activeVideos: HTMLVideoElement[] = [];

	function updateSeqTimer(timeSec: number, durationSec: number) {
		const d = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
		const t = Number.isFinite(timeSec) ? Math.min(timeSec, d || timeSec) : 0;
		seqTime.textContent = `${t.toFixed(2)}s / ${d.toFixed(2)}s`;
		if (d > 0) seqSeek.value = String(Math.round((t / d) * 1000));
	}

	function bindVideoSync(video: HTMLVideoElement) {
		activeVideos.push(video);
		video.addEventListener("loadedmetadata", () => {
			if (activeVideos[0] === video) updateSeqTimer(0, video.duration);
		});
		video.addEventListener("play", () => {
			if (!syncEnabled || syncing) return;
			syncing = true;
			for (const other of activeVideos) {
				if (other !== video && other.paused) {
					other.currentTime = Math.min(
						video.currentTime,
						Number.isFinite(other.duration)
							? other.duration
							: video.currentTime,
					);
					void other.play().catch(() => {});
				}
			}
			syncing = false;
		});
		video.addEventListener("pause", () => {
			if (!syncEnabled || syncing) return;
			syncing = true;
			for (const other of activeVideos) {
				if (other !== video && !other.paused) other.pause();
			}
			syncing = false;
		});
		video.addEventListener("seeked", () => {
			if (syncing) return;
			updateSeqTimer(video.currentTime, video.duration);
			if (!syncEnabled) return;
			syncing = true;
			for (const other of activeVideos) {
				if (
					other !== video &&
					Math.abs(other.currentTime - video.currentTime) > 0.05
				) {
					other.currentTime = Math.min(
						video.currentTime,
						Number.isFinite(other.duration)
							? other.duration
							: video.currentTime,
					);
				}
			}
			syncing = false;
		});
		video.addEventListener("timeupdate", () => {
			if (activeVideos[0] === video)
				updateSeqTimer(video.currentTime, video.duration);
		});
	}

	function openLightbox(src: string, description: string) {
		const preview = get<HTMLImageElement>("preview");
		preview.src = src;
		preview.alt = description;
		get("caption").textContent = description;
		lightbox.showModal();
	}

	function showCard(state: State, entry: Entry, when: Stage) {
		const card = make("article");
		const header = make("div", "", "row");
		header.append(make("strong", label(paired ? when : entry.platform)));
		if (!paired) header.append(status(entry));
		card.append(header);
		const file = entry.files[when];
		const isSeq = state.kind === "sequence";
		if (file && isSeq) {
			const description = `${label(entry.platform)} · ${label(when)} · ${state.surface}`;
			const frame = make("div", "", "frame video-frame");
			const video = make("video");
			video.controls = true;
			video.preload = "metadata";
			video.playsInline = true;
			video.setAttribute("aria-label", description);
			const embedded = document.getElementById(file);
			video.src = embedded
				? `data:video/mp4;base64,${embedded.textContent}`
				: file;
			video.onerror = () =>
				frame.replaceWith(
					make("div", "Video unavailable · Harness", "frame placeholder"),
				);
			bindVideoSync(video);
			frame.append(video);
			card.append(frame);

			const sheetRef = entry.sheets?.[when];
			const metric = entry.metrics?.[when];
			const assertion = entry.assertions?.[when];
			if (sheetRef || metric || assertion) {
				const metaBox = make("div", "", "seq-meta");
				if (metric) {
					const grid = make("div", "", "metrics-grid");
					const maxRun = metric.frozenFrameRuns.reduce<number>(
						(best, r) => Math.max(best, typeof r === "number" ? r : r.length),
						0,
					);
					const deltas = metric.frameDeltas.map((d) =>
						typeof d === "number" ? d : d.delta,
					);
					const avgDelta = deltas.length
						? deltas.reduce((a, b) => a + b, 0) / deltas.length
						: 0;
					const items = [
						["Codec", metric.ffprobe.codec],
						["Size", `${metric.ffprobe.width}×${metric.ffprobe.height}`],
						["FPS", String(metric.ffprobe.fps)],
						["Duration", `${metric.ffprobe.duration.toFixed(2)}s`],
						["Monotonic", metric.monotonicTimecode ? "yes" : "no"],
						["Decode", String(metric.decodeExitCode)],
						["Max frozen", `${maxRun}f`],
						["Avg delta", avgDelta.toFixed(4)],
					];
					for (const [k, v] of items) {
						const span = make("span");
						span.append(make("strong", `${k}: `), document.createTextNode(v));
						grid.append(span);
					}
					metaBox.append(grid);
				}
				if (assertion && !assertion.passed) {
					metaBox.append(
						make(
							"div",
							`Assertions failed: ${assertion.failures.join("; ")}`,
							"assertion-fail",
						),
					);
				}
				if (sheetRef) {
					const sheetEl = document.getElementById(sheetRef);
					if (sheetEl) {
						const sheetBtn = make("button", "Contact sheet", "sheet-btn");
						sheetBtn.onclick = () =>
							openLightbox(
								`data:image/png;base64,${sheetEl.textContent}`,
								`${description} · Contact sheet`,
							);
						metaBox.append(sheetBtn);
					}
				}
				card.append(metaBox);
			}
		} else if (file) {
			const description = `${label(entry.platform)} · ${label(when)} · ${state.surface}`;
			const frame = make("button", "", "frame");
			frame.setAttribute("aria-label", `Enlarge ${description}`);
			const image = make("img");
			image.alt = description;
			image.src = `data:image/png;base64,${get(file).textContent}`;
			image.onerror = () =>
				frame.replaceWith(
					make("div", "Image unavailable · Harness", "frame placeholder"),
				);
			frame.onclick = () => openLightbox(image.src, description);
			frame.append(image);
			card.append(frame);
		} else {
			const reason = entry.unavailable.find((i) => i.stage === when)?.reason;
			card.append(
				make(
					"div",
					reason === "invalid PNG"
						? "Invalid PNG · Harness"
						: reason === "invalid MP4"
							? "Invalid MP4 · Harness"
							: "Not captured · Harness",
					"frame placeholder",
				),
			);
		}
		cards.append(card);
	}

	function render() {
		const state = visible[selected];
		if (!state) return;
		activeVideos = [];
		get("all").setAttribute("aria-pressed", String(!paired));
		get("pair").setAttribute("aria-pressed", String(paired));
		stage.hidden = paired || single;
		platform.hidden = !paired;
		seqToolbar.hidden = state.kind !== "sequence";
		seqSeek.value = "0";
		seqTime.textContent = "0.00s / 0.00s";
		cards.replaceChildren();
		details.replaceChildren();
		for (const entry of state.comparisons) {
			if (paired && entry.platform !== platform.value) continue;
			const stages = paired ? report.stages : [stage.value as Stage];
			for (const when of stages) showCard(state, entry, when);
			if (!paired && !entry.note && !entry.unavailable.length) continue;
			const detail = make("div", "", "detail");
			detail.append(make("strong", label(entry.platform)));
			if (paired) detail.append(status(entry));
			if (entry.unavailable.length) {
				const gaps = entry.unavailable.map(
					(g) => `${label(g.stage)} ${g.reason}`,
				);
				if (entry.verdict !== "harness")
					detail.append(badge("harness", "Harness"));
				detail.append(make("span", gaps.join(", ")));
			}
			if (entry.note) detail.append(make("span", entry.note));
			details.append(detail);
		}
	}

	function matches(state: State, entry: Entry) {
		const term = query.value.trim().toLowerCase();
		const text = [
			state.id,
			state.group,
			state.surface,
			entry.platform,
			entry.note,
		].join(" ");
		const gaps = verdict.value === "harness" && entry.unavailable.length > 0;
		return (
			(!verdict.value || entry.verdict === verdict.value || gaps) &&
			(!severity.value || entry.severity === severity.value) &&
			text.toLowerCase().includes(term)
		);
	}

	function select(index: number) {
		if (!visible.length) return;
		selected = (index + visible.length) % visible.length;
		const state = visible[selected];
		const hits = state.comparisons.filter((entry) => matches(state, entry));
		if (!hits.some((entry) => entry.platform === platform.value))
			platform.value = hits[0].platform;
		nav.querySelector("[aria-current]")?.removeAttribute("aria-current");
		const button = nav.children[selected] as HTMLButtonElement;
		button.setAttribute("aria-current", "true");
		if (nav.contains(document.activeElement))
			button.focus({ preventScroll: true });
		button.scrollIntoView({ block: "nearest", inline: "nearest" });
		get("position").textContent = `${selected + 1} / ${visible.length}`;
		get("groupName").textContent = state.group;
		get("title").textContent = state.surface;
		get("stateId").textContent = state.id === state.surface ? "" : state.id;
		render();
	}

	function refresh() {
		const current = visible[selected];
		visible = report.states.filter(
			(state) =>
				(!group.value || group.value === state.group) &&
				state.comparisons.some((item) => matches(state, item)),
		);
		nav.replaceChildren();
		get("count").textContent =
			`States (${visible.length} / ${report.states.length})`;
		get("empty").hidden = visible.length > 0;
		get("review").hidden = !visible.length;
		prev.disabled = next.disabled = visible.length < 2;
		visible.forEach((state, index) => {
			const button = make("button");
			const statuses = state.comparisons.map((item) => item.verdict);
			const worst = (["bug", "harness", "unreviewed", "pass"] as const).find(
				(v) => statuses.includes(v),
			);
			const dot = make("span", "", `dot ${worst}`);
			dot.title = label(worst ?? "unreviewed");
			button.append(dot, make("strong", state.surface));
			if (state.surface !== state.id) button.append(make("code", state.id));
			button.onclick = () => select(index);
			nav.append(button);
		});
		select(Math.max(0, visible.indexOf(current)));
	}

	syncToggle.onclick = () => {
		syncEnabled = !syncEnabled;
		syncToggle.setAttribute("aria-pressed", String(syncEnabled));
	};
	seqPlay.onclick = () => {
		syncing = true;
		for (const video of activeVideos) void video.play().catch(() => {});
		syncing = false;
	};
	seqPause.onclick = () => {
		syncing = true;
		for (const video of activeVideos) video.pause();
		syncing = false;
	};
	seqSeek.oninput = () => {
		const ratio = Number(seqSeek.value) / 1000;
		const master = activeVideos.find(
			(v) => Number.isFinite(v.duration) && v.duration > 0,
		);
		if (!master) return;
		const target = ratio * master.duration;
		syncing = true;
		for (const video of activeVideos) {
			if (Number.isFinite(video.duration)) {
				video.currentTime = Math.min(target, video.duration);
			}
		}
		updateSeqTimer(target, master.duration);
		syncing = false;
	};

	query.oninput = refresh;
	for (const field of [group, verdict, severity]) field.onchange = refresh;
	get("reset").onclick = () => {
		for (const field of [query, group, verdict, severity]) field.value = "";
		refresh();
	};
	get("pair").onclick = () => {
		paired = true;
		render();
	};
	get("all").onclick = () => {
		paired = false;
		render();
	};
	stage.onchange = render;
	platform.onchange = render;
	prev.onclick = () => select(selected - 1);
	next.onclick = () => select(selected + 1);
	lightbox.onclick = (event) => {
		if (event.target === lightbox) lightbox.close();
	};
	document.onkeydown = (event) => {
		if (
			lightbox.open ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			event.target instanceof HTMLInputElement ||
			event.target instanceof HTMLSelectElement
		)
			return;
		if (event.key === "/") {
			event.preventDefault();
			query.focus();
		} else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
			event.preventDefault();
			select(selected + (event.key === "ArrowLeft" ? -1 : 1));
		}
	};
	refresh();
}
