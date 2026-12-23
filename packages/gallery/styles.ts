export const styles = `
* { box-sizing: border-box }
[hidden] { display: none !important }
:root {
  --ink: #172625; --muted: #596966; --paper: #fff; --border: #dce3e1;
  --accent: #125e53; --tint: #e2f4ee; --panel: #f7f9f8;
  color: var(--ink); background: var(--paper);
  font: 14px/1.5 system-ui, sans-serif;
}
body, h1 { margin: 0 }
button, select, input {
  color: inherit; background: var(--paper); font: inherit; font-size: 13px;
  border: 1px solid #cfd9d6; border-radius: 7px; padding: 8px 10px;
  min-width: 0; max-width: 100%; height: 38px;
}
button, select { cursor: pointer; font-weight: 500 }
button:hover:enabled, select:hover { border-color: #9cafa9; background: var(--panel) }
button:disabled { opacity: .46; cursor: default }
:focus-visible { outline: 3px solid #057e77; outline-offset: 2px }
code, kbd, small { color: var(--muted); font-size: 12px }
code { font-family: ui-monospace, 'Cascadia Mono', monospace }
small { font-variant-numeric: tabular-nums }
header, .brand, #summary, .row, .steps, .switch, .keys, .badge {
  display: flex; align-items: center; gap: 10px;
}
header, .row { justify-content: space-between }
header { height: 68px; padding: 0 28px; border-bottom: 1px solid var(--border) }
.brand { font-size: 18px; font-weight: 700; letter-spacing: -.5px }
.brand span {
  font-size: 14px; font-weight: 500; color: var(--muted); letter-spacing: 0;
  border-left: 1px solid var(--border); margin-left: 8px; padding-left: 18px;
}
#summary { gap: 18px; color: var(--muted); font-size: 13px; font-weight: 500 }
.workspace { display: grid; grid-template-columns: 280px minmax(0, 1fr) }
aside {
  background: var(--panel); border-right: 1px solid var(--border);
  display: flex; flex-direction: column; height: calc(100dvh - 68px); position: sticky; top: 0;
}
.filters { padding: 24px 20px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 8px }
.filters label { font-size: 12px; color: var(--muted); font-weight: 550 }
.filters select { display: block; width: 100%; margin-top: 4px; padding-inline: 7px; color: var(--ink) }
.search, .wide { grid-column: 1 / -1 }
.search { position: relative }
.search svg { position: absolute; left: 10px; top: 10px }
.search input { width: 100%; padding-left: 34px; font-weight: 400; color: var(--ink) }
.list-title { border-top: 1px solid var(--border); padding: 13px 20px 10px; font-size: 13px }
#reset { padding: 0; border: 0; color: var(--accent); background: transparent; height: auto; font-size: 12px }
#reset:hover { text-decoration: underline }
nav { padding: 4px 12px; flex-grow: 1; overflow: auto }
nav button {
  display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center;
  gap: 1px 9px; width: 100%; height: auto; padding: 11px 12px;
  text-align: left; background: transparent; border: 0; margin-bottom: 4px;
}
nav button:hover:enabled { background: #ecf1ef }
nav button[aria-current="true"] { background: var(--tint); color: var(--accent); box-shadow: inset 3px 0 var(--accent) }
nav strong, nav code { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 600 }
nav code { grid-column: 2; font-size: 11px; font-weight: 400 }
.keys { padding: 14px 20px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; gap: 5px }
kbd { border: 1px solid var(--border); background: white; border-radius: 4px; text-align: center; width: 22px }
kbd:last-child { margin-left: 14px }
main { padding: clamp(20px, 3vw, 52px); padding-top: 28px }
#empty { padding: 10vh 0; color: var(--muted); text-align: center }
#groupName { color: var(--accent); text-transform: uppercase; letter-spacing: 1.4px; font-weight: 700; font-size: 11px }
.steps { gap: 6px; flex-shrink: 0 }
.steps small { margin-right: 6px }
.steps button, dialog button { padding: 0; width: 34px; height: 32px; font-size: 18px }
h1 { font-size: clamp(24px, 2.4vw, 36px); letter-spacing: -.04em; font-weight: 650; line-height: 1.2; margin: 2px 0 5px }
main, #caption { overflow-wrap: anywhere }
.toolbar { flex-wrap: wrap; margin: 26px 0 18px }
.toolbar select { min-width: min(120px, 100%) }
.switch { gap: 2px; padding: 4px; background: #eef2f1; border-radius: 9px; max-width: 100% }
.switch button { padding: 6px 13px; border: none; background: transparent; height: auto; color: var(--muted) }
.switch [aria-pressed=true] {
  background: var(--paper); color: var(--accent); font-weight: 650; box-shadow: 0 1px 4px #17262521;
}
#toolbar[hidden] + #cards { margin-top: 20px }
#cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(224px, 100%), 1fr)); gap: 16px }
article { display: flex; flex-direction: column; border-radius: 11px; border: 1px solid var(--border); overflow: hidden }
article .row { padding: 13px 15px; flex-wrap: wrap; gap: 6px }
.frame {
  width: 100%; height: auto; min-height: 165px; flex: 1; display: grid; place-items: center;
  grid-template-columns: minmax(0, 1fr);
  padding: clamp(10px, 1.3vw, 24px); background: #edf1f0; border: 0;
  border-radius: 0; border-top: 1px solid var(--border); cursor: zoom-in;
}
.frame:hover:enabled { background: #e4edeb }
.frame:focus-visible { outline-offset: -4px }
.frame img, .frame video {
  display: block; min-width: 0; max-width: 100%; max-height: 58vh; border-radius: 3px;
  box-shadow: 0 2px 5px #142c2812, 0 8px 14px #142c2815;
}
.video-frame { cursor: default }
.seq-toolbar { background: var(--panel); border: 1px solid var(--border); border-radius: 9px; padding: 10px 14px; gap: 12px }
.seq-toolbar [aria-pressed="true"] { background: var(--tint); color: var(--accent); border-color: var(--accent) }
.seq-controls { display: flex; align-items: center; gap: 8px; flex: 1 1 260px; min-width: 0 }
.seq-controls input[type="range"] { flex: 1; padding: 0; border: 0; height: 24px; background: transparent }
.seq-meta { padding: 12px 15px; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; background: var(--paper) }
.metrics-grid { display: flex; flex-wrap: wrap; gap: 6px 12px; font-size: 12px; color: var(--muted) }
.metrics-grid strong { color: var(--ink) }
.sheet-btn { align-self: flex-start; height: auto; padding: 5px 10px; font-size: 12px }
.assertion-fail { color: #b42439; font-size: 12px; font-weight: 500 }
.placeholder { cursor: default; color: var(--muted); font-size: 13px; text-align: center }
.unreviewed { --tone: #556765; --surface: #eef2f1 }
.harness { --tone: #925300; --surface: #fff1d8 }
.bug { --tone: #b42439; --surface: #ffe9eb }
.pass { --tone: #116752; --surface: var(--tint) }
.dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--tone) }
.badge {
  display: inline-flex; gap: 6px; font-weight: 600; font-size: 11px; color: var(--tone);
  background-color: var(--surface); padding: 3px 9px; border-radius: 30px; white-space: nowrap;
}
#summary .badge { background: transparent; font-size: 13px; padding: 0; font-weight: 500 }
#details { margin-top: 20px }
.detail {
  display: flex; align-items: baseline; gap: 7px 12px; flex-wrap: wrap;
  border-bottom: 1px solid var(--border); padding: 12px 0; font-size: 13px;
}
.detail > strong { min-width: 74px }
.detail > span:last-child:not(.badge) { flex: 1 1 200px; white-space: pre-wrap; color: var(--muted) }
dialog { padding: 0; max-width: 96vw; max-height: 94vh; border: 0; border-radius: 12px; background: var(--panel) }
dialog::backdrop { background: #081c1dd1 }
dialog .row { padding: 12px 18px }
dialog button { flex-shrink: 0 }
dialog img { display: block; max-width: 96vw; max-height: 82vh; margin: auto }
@media (max-width: 850px), (max-height: 530px) {
  header { padding: 12px 16px; height: auto; flex-wrap: wrap }
  .brand span, .keys { display: none }
  .workspace { display: block }
  aside { height: auto; border: none; border-bottom: 1px solid var(--border); position: static }
  .filters { padding: 12px 16px 0; grid-template-columns: 2fr 1.4fr 1fr 1fr }
  .search, .wide { grid-column: auto; align-self: end; min-width: 0 }
  .list-title { border: none; padding: 10px 16px 0 }
  nav { display: flex; gap: 5px; padding: 8px 16px }
  nav button { width: auto; flex: 0 0 auto; max-width: 200px; margin: 0 }
  main { padding: 16px }
}
@media (max-width: 570px) {
  .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px }
  .search { grid-column: 1 / -1 }
  .wide { grid-column: 1 / -1 }
  #summary { gap: 10px; flex-wrap: wrap }
  .toolbar { margin: 18px 0 12px }
}
`;
