/**
 * 616차: 고른 줄부터 다시 시작하는 프로그램 — 코드 탭의 단추를 누를 때 받는 조각(짓는 셈은 src/restart.ts).
 *
 * - 고른 줄이 나쁜 자리면 왜 나쁜지와 가까운 좋은 줄을 말한다. 좋은 줄을 누르면 그 줄로 다시 짓는다.
 * - 지으면 다시 읽어 고른 줄 뒤의 이동이 처음 파일과 같은지 견준다. 견주기가 끝나고 같을 때만 저장할 수 있다.
 * - 저장하기 전에 되살린 상태, 더한 줄과 까닭, 공구가 가는 길의 그림, 닿은 줄의 수를 보인다. 닿은 줄은 처음 파일의 앞줄까지 깎은 소재에서 이어서 센다:
 *   지은 파일만 깎으면 앞에서 깎은 살이 남아 있어 내려가는 길이 모두 닿은 것으로 나온다.
 * - 617차: 앞줄에 기계 제작사가 정한 M 코드가 있으면 모아 묻는다. 사용자가 「위치와 상태를 바꾸지 않음」으로 모두 표시해야 짓고, 표시는 컨트롤러마다 이 브라우저에 기억한다(marks).
 *   다른 기계에서는 같은 번호가 다른 일을 하므로, 지은 상자에도 무엇을 그렇게 보았는지 늘 보이고 거기서 표시를 끌 수 있다.
 */
import './edit.css';
import { moveMapped, sameAfter, makeRestart, type Foreign, type Restart, type RestartResult, type Why } from '../restart';
import { sourceLine } from '../text';
import { formatDuration, totalTime } from '../view/playback';
import { ParseWorkerClient } from './client';
import { createDoc, lineAtLabel, type NcDoc } from './doc';
import { asWritten, timeAside, withExport } from './doc-late';
import { h, mixSpan, toast } from './dom';
import { fmtInt } from './format';
import { uiText } from './i18n';
import type { InfoPanel } from './panel-info';
import { errorParts, type NcPayload } from './protocol';
import { plain, saveValue, settingsOpenOptions, storedObject, type NcSettings } from './settings';
import type { SimView } from './sim';
import { mix, type Mixed } from './filetext';
import { openModal } from './url-dialog';

interface RestartApp {
  readonly doc: NcDoc | null;
  readonly settings: NcSettings;
  selectLine(line: number, moves?: number[], reveal?: boolean): void;
  simLoader(): Promise<SimView>;
}

/** 그림에 넣는 앞줄의 이동과 뒤 이동의 수 */
const BEFORE = 40;
const AFTER = 12;

/** 617차: 위치와 상태를 바꾸지 않는다고 사용자가 표시한 M 코드 — 컨트롤러마다 { M31: true, … } */
const KEY = 'opencad-nc.restart';
type Marks = Record<string, Record<string, boolean>>;
let cached: Marks | null = null;
const readMarks = (): Marks => {
  let v: Record<string, unknown> | null = null;
  try {
    v = storedObject(localStorage.getItem(KEY));
  } catch {
    /* 저장소를 못 쓰면 이번 창에서만 */
  }
  return Object.fromEntries(Object.entries(v ?? {}).flatMap(([k, x]) => (plain(x) ? [[k, Object.fromEntries(Object.keys(x).filter((c) => /^M\d{1,6}$/.test(c) && x[c] === true).map((c) => [c, true]))]] : [])));
};
/** Fanuc 꼴인지 가리지 못한 G-code는 Fanuc과 같은 표를 쓴다: 같은 기계의 파일이 파일마다 달리 가려질 수 있다 */
const controlOf = (d: NcDoc): string => (d.nc!.kind === 'heidenhain' ? 'heidenhain' : d.nc!.dialect === 'iso' ? 'fanuc' : d.nc!.dialect);
const marked = (d: NcDoc): ReadonlySet<string> => new Set(Object.keys((cached ??= readMarks())[controlOf(d)] ?? {}));
function mark(d: NcDoc, code: string, on: boolean): void {
  const was = (cached ??= readMarks());
  const k = controlOf(d);
  const { [code]: _, ...rest } = was[k] ?? {};
  cached = { ...was, [k]: on ? { ...rest, [code]: true } : rest };
  saveValue(KEY, cached, was, readMarks);
}

/** 문서의 바이트: 고친 글을 읽어 보이는 중이면 그 글 */
async function bytesOf(d: NcDoc): Promise<Uint8Array> {
  const nc = d.nc!;
  if (d.edit?.bytes()) return nc.source.bytes;
  return d.original ? new Uint8Array(await d.original.arrayBuffer()) : nc.source.bytes;
}

export async function startRestart(p: InfoPanel, d: NcDoc): Promise<void> {
  const app = p.host as unknown as RestartApp;
  const line = d.selLine;
  if (line < 0) return toast('다시 시작할 줄을 코드에서 먼저 누르십시오.', 'info', 6000);
  const bytes = await bytesOf(d);
  if (app.doc !== d) return;
  show(app, d, bytes, line);
}

type Spare = RestartResult['spare'];
type Tried = { made: Restart; now: NcPayload; spare: Spare } | { whys: Why[]; asks: Foreign[]; spare: Spare };

/** 한 줄에서 짓고, 다시 읽어 견준다. 그만두었으면 null */
async function attempt(app: RestartApp, d: NcDoc, bytes: Uint8Array, line: number, signal: AbortSignal): Promise<Tried | null> {
  const nc = d.nc!;
  const steps = makeRestart(nc, bytes, line, marked(d));
  let s = steps.next();
  while (!s.done) {
    await new Promise((r) => setTimeout(r));
    if (signal.aborted) return null;
    s = steps.next();
  }
  const r = s.value;
  const { spare } = r;
  if (!r.ok) return { whys: r.whys, asks: r.asks, spare };
  // 머리를 줄인 글로 방언을 다시 가리면 달라질 수 있어, 처음 파일을 읽은 대로 읽는다
  const opts = { ...d.ncOptions, ...settingsOpenOptions(app.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe: false } : {}), from: undefined };
  const client = new ParseWorkerClient();
  signal.addEventListener('abort', () => client.dispose());
  const res = await client.open(d.name, r.made.bytes.slice().buffer, opts).finally(() => client.dispose());
  if (signal.aborted || app.doc !== d) return null;
  const now = res.nc;
  if (now) await timeAside({ nc: now, job: null, compAs: d.compAs });
  const bad = now ? sameAfter(nc, now, r.made) : { text: '지은 파일을 읽지 못했습니다.', line: -1 };
  return now && !bad ? { made: r.made, now, spare } : { whys: [bad!], asks: [], spare };
}

function show(app: RestartApp, d: NcDoc, bytes: Uint8Array, line: number): void {
  const stop = new AbortController();
  const body = h('div', { class: 'rs-body', tabindex: -1 }, h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
  const about = h('p', {}, '앞줄까지는 이미 깎았다고 보고, 고른 줄부터 끝까지를 처음 바이트 그대로 이어 붙입니다. 기계가 멈춘 줄이나 그 앞의 줄을 고르십시오.');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const close = openModal({
    parent: document.getElementById('app')!,
    title: `${fmtInt(line + 1)}번 줄부터 다시 시작`,
    body: [about, body],
    buttons: [save, no],
    describe: about,
    first: no,
    onCancel: () => stop.abort(),
  });
  const leave = (): void => {
    close();
    stop.abort();
  };
  no.addEventListener('click', leave);
  const at = (l: number): HTMLElement => mixSpan(lineAtLabel(d, l));
  /** 이 줄로 다시 짓는다(표시를 바꾼 뒤) */
  const redo = (): void => {
    leave();
    show(app, d, bytes, line);
  };
  /** M 코드 하나: 표시 상자, 처음 나온 줄과 그 줄의 글 */
  const code = (x: Foreign, on: boolean, change: (on: boolean) => void): HTMLElement => {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = on;
    cb.addEventListener('change', () => {
      mark(d, x.code, cb.checked);
      change(cb.checked);
    });
    return h('li', {}, h('label', {}, cb, ' ', h('b', { translate: 'no' }, x.code), ' ', h('span', {}, '위치와 상태를 바꾸지 않음')), h('div', { class: 'rs-code' }, at(x.line), ' ', h('code', { translate: 'no' }, sourceLine(d.nc!.source, x.line).trim().slice(0, 120)), ...(x.count > 1 ? [' ', h('span', {}, `모두 ${fmtInt(x.count)}번`)] : [])));
  };
  /** 뜻을 모르는 M 코드를 묻는다. 모두 표시해야 다시 짓는다 */
  const askCodes = (asks: Foreign[], also: boolean): HTMLElement[] => {
    if (!asks.length) return [];
    const go = h('button', { class: 'btn', type: 'button', disabled: true }, '표시한 것으로 다시 짓기');
    go.addEventListener('click', redo);
    const left = new Set(asks.map((x) => x.code));
    return [
      h('h3', { class: 'ce-head' }, '뜻을 모르는 M 코드'),
      h('p', {}, '기계 제작사가 정한 코드라 앱은 뜻을 짐작하지 않습니다. 기계 설명서를 보고, 공구의 위치와 켜 둔 상태(주축 · 절삭유 · 보정 · 클램프 · 탭 준비)를 바꾸지 않는 것만 표시하십시오. 하나라도 바꾸면 그 줄보다 앞에서 시작해야 합니다.'),
      h('ul', { class: 'rs-codes' }, ...asks.map((x) => code(x, false, (on) => {
        if (on) left.delete(x.code);
        else left.add(x.code);
        go.disabled = left.size > 0;
      }))),
      h('p', {}, go, ' ', h('span', { class: 'ce-note' }, also ? '모두 표시해도 먼저 적은 까닭 때문에 이 줄에서는 짓지 못합니다. 가까운 좋은 줄은 더 찾을 수 있습니다.' : '모두 표시해야 이 줄에서 지을 수 있습니다.')),
    ];
  };
  /** 표시해서 지난 M 코드 */
  const tookCodes = (took: Foreign[]): HTMLElement[] =>
    took.length
      ? [
          h('h3', { class: 'ce-head' }, '바꾸지 않는다고 표시한 M 코드'),
          h('p', {}, '더한 줄에는 이 코드가 없습니다(파일의 주석에 적었습니다). 켜 두어야 하는 것(칩 컨베이어 · 에어)은 기계에서 먼저 켜십시오. 표시는 이 브라우저에 기억해 같은 컨트롤러의 다른 파일에도 씁니다. 다른 기계의 프로그램이면 끄고 다시 보십시오.'),
          h('ul', { class: 'rs-codes' }, ...took.map((x) => code(x, true, redo))),
        ]
      : [];
  /** 그 줄로 가서 다시 짓는다 */
  const again = (l: number): HTMLButtonElement => {
    const b = h('button', { class: 'btn small', type: 'button', title: '이 줄부터 다시 짓기' }, at(l));
    b.addEventListener('click', () => {
      leave();
      app.selectLine(l);
      show(app, d, bytes, l);
    });
    return b;
  };
  const why = (w: Why): HTMLElement => h('li', {}, ...(w.line >= 0 && w.line !== line ? [at(w.line), ' '] : []), h('span', {}, w.text));
  /** 앞뒤에서 하나씩, 정말 지어지고 견줌까지 지나는 줄만 권한다: 가까운 것부터 지어 보고 안 되면 다음 것으로 */
  const suggest = async (place: HTMLElement, spare: Spare): Promise<void> => {
    if (!spare[0].length && !spare[1].length) return place.remove();
    const found: number[] = [];
    for (const side of spare)
      for (const l of side) {
        if (l === line) continue;
        // 권할 줄을 지어 보다 난 오류가 고른 줄의 답을 지우지 않게 그 줄만 건너뛴다
        const t = await attempt(app, d, bytes, l, stop.signal).catch((e: unknown): Tried | null => {
          if (stop.signal.aborted) return null;
          console.error(e);
          return { whys: [], asks: [], spare };
        });
        if (!t) return;
        if (!('made' in t)) continue;
        found.push(l);
        break;
      }
    place.replaceChildren(...(found.length ? [h('span', {}, '가까운 좋은 줄(공구를 바꾸는 줄이나 공구가 올라와 있는 줄)'), ' ', ...found.flatMap((l, k) => [k ? ' ' : '', again(l)])] : [h('span', {}, '가까운 곳에서 다시 시작할 수 있는 줄을 찾지 못했습니다.')]));
  };
  const looking = (): HTMLElement => h('p', { class: 'rs-near' }, h('span', {}, '가까운 좋은 줄을 지어 보는 중입니다.'));
  void (async () => {
    const r = await attempt(app, d, bytes, line, stop.signal);
    if (!r) return;
    const place = looking();
    if (!('made' in r)) {
      body.replaceChildren(h('p', { class: 'ud-error' }, '이 줄에서 다시 시작하는 파일은 짓지 않았습니다.'), ...(r.whys.length ? [h('ul', { class: 'rs-why' }, ...r.whys.map(why))] : []), ...askCodes(r.asks, !!r.whys.length), place);
      // 화면 읽기 프로그램이 까닭을 읽게
      body.focus({ preventScroll: true });
      return suggest(place, r.spare);
    }
    const { made, now } = r;
    const touch = h('span', {}, '세는 중');
    const mid = made.notes.some((n) => n.line === line);
    const take = [...(made.notes.length ? [h('h3', { class: 'ce-head' }, '조심할 것'), h('ul', { class: 'rs-why' }, ...made.notes.map(why))] : []), ...(mid ? [place] : [])];
    const [same, touched, ...rest] = describe(d, made, now, at, touch);
    body.replaceChildren(same!, touched!, ...take, ...tookCodes(made.took), ...rest, h('p', { class: 'ce-note' }, '기계의 지금 상태(원점, 보정 값, 기울인 평면, 바이스와 클램프)는 앱이 모릅니다. 저장한 파일은 그래픽 확인이나 공운전으로 다시 확인하고, 처음에는 이송을 낮춰 한 블록씩 돌리십시오.'));
    save.disabled = false;
    save.focus({ preventScroll: true });
    save.addEventListener('click', () => {
      const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
      withExport('새 파일로 저장', (m) => m.saveText(d.name, `-line${line + 1}${ext}`, made.bytes, '다시 시작하는 프로그램을 새 파일로 저장했습니다. 프로그램 번호와 이름은 처음 파일과 같습니다.'));
      leave();
    });
    if (mid) await suggest(place, r.spare);
    const say = await contacts(app, d, now, made, stop.signal);
    if (!stop.signal.aborted) touch.replaceWith(...say);
  })().catch((e: unknown) => {
    if (stop.signal.aborted) return;
    console.error(e);
    body.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}` as Mixed)));
  });
}

/** 되살린 상태, 더한 줄과 까닭, 그림 */
function describe(d: NcDoc, made: Restart, now: NcPayload, at: (l: number) => HTMLElement, touch: HTMLElement): HTMLElement[] {
  const from = first(now, made);
  const count = d.nc!.moves.count - made.move;
  const [all, rest] = [totalTime(d.nc!.timeline), totalTime(now.timeline)];
  const cell = (t: string): HTMLElement => h('td', { translate: 'no' }, t);
  return [
    h('p', {}, h('span', {}, `고른 줄 뒤의 이동 ${fmtInt(count)}개가 처음 파일과 모두 같습니다.`), ' ', h('span', {}, `예상 시간 ${formatDuration(rest)}(처음 파일 전체는 ${formatDuration(all)})`)),
    h('p', {}, h('span', {}, '더한 줄에서 소재 · 고정구 · 홀더에 닿는 줄:'), ' ', touch),
    h('h3', { class: 'ce-head' }, '더한 줄과 까닭'),
    h(
      'div',
      { class: 'table-wrap' },
      h('table', { class: 'grid rs-rows', 'aria-label': '더한 줄과 까닭' }, h('thead', {}, h('tr', {}, h('th', {}, '줄'), h('th', {}, '까닭'))), h('tbody', {}, ...made.head.map((x) => h('tr', {}, h('td', { class: 'mono', translate: 'no' }, x.text), h('td', {}, x.why))))),
    ),
    picture(d.nc!, now, made, from),
    h('h3', { class: 'ce-head' }, '되살린 상태'),
    h(
      'div',
      { class: 'table-wrap' },
      h('table', { class: 'grid', 'aria-label': '되살린 상태' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '값'), h('th', {}, '적은 줄'))), h('tbody', {}, ...made.rows.map((x) => h('tr', {}, h('th', { scope: 'row' }, x.name), x.value ? cell(x.value) : h('td', {}, '적혀 있지 않음'), h('td', {}, x.line >= 0 ? at(x.line) : '—'))))),
    ),
  ];
}

/** 지은 파일에서 고른 줄의 첫 이동 */
function first(now: NcPayload, made: Restart): number {
  const { count, line } = now.moves;
  let i = count;
  while (i > 0 && line[i - 1]! >= made.at) i--;
  return i;
}

/** 더한 줄이 소재 · 고정구 · 홀더에 닿는 줄의 수. 처음 파일의 앞줄까지 깎은 뒤에 이어 깎아 센다 */
async function contacts(app: RestartApp, d: NcDoc, now: NcPayload, made: Restart, signal: AbortSignal): Promise<Node[]> {
  const sim = await app.simLoader();
  if (signal.aborted) return [];
  const count = async (of: NcDoc, v: SimView): Promise<number | string | null> => v.touched(of, signal);
  const a = await count(d, sim);
  if (signal.aborted) return [];
  const joined = createDoc(d.name, d.size, { kind: d.kind, scene: d.scene, nc: moveMapped(asWritten(d.nc!), asWritten(now), made), ms: 0 }, d.ncOptions);
  if (d.compAs) joined.compAs = d.compAs;
  const b = typeof a === 'number' ? await count(joined, sim.aside(joined)) : a;
  if (typeof a !== 'number' || typeof b !== 'number') return [h('span', {}, typeof a === 'string' && a ? a : '세지 못했습니다. 깎기 탭에서 소재와 공구를 정하십시오.')];
  return [b > a ? h('b', { class: 'warn-text' }, `${fmtInt(b - a)}줄 — 저장하기 전에 깎기 탭에서 소재와 고정구의 자리를 확인하십시오.`) : h('span', {}, '없음'), document.createTextNode(' '), h('span', { class: 'ce-note' }, `깎기 탭의 소재 · 공구 · 고정구로 앞줄까지 깎은 뒤에 이어서 셌습니다(처음 파일에서 닿은 줄 ${fmtInt(a)}개).`)];
}

type P3 = [number, number, number];
/** 위에서 본 그림과 옆에서 본 그림: 앞줄의 길, 더한 줄의 길(점선은 급속), 고른 줄부터의 길 */
function picture(was: NcPayload, now: NcPayload, made: Restart, from: number): HTMLElement {
  const lines: { cls: string; pts: P3[] }[] = [];
  const add = (nc: NcPayload, a: number, b: number, cls: (kind: number) => string): void => {
    const m = nc.moves;
    for (let i = Math.max(0, a); i < b; i++) {
      const s = [0, 1, 2].map((k) => m.points[i * 3 + k]!) as P3;
      const e = [0, 1, 2].map((k) => m.points[i * 3 + 3 + k]!) as P3;
      const g = m.arc[i]!;
      const pts: P3[] = [s];
      if (g >= 0 && nc.arcs.plane[g] === 0) {
        const [cx, cy] = [nc.arcs.center[g * 3]!, nc.arcs.center[g * 3 + 1]!];
        const [r, a0] = [Math.hypot(s[0] - cx, s[1] - cy), Math.atan2(s[1] - cy, s[0] - cx)];
        for (let k = 1; k < 24; k++) {
          const t = a0 + (nc.arcs.sweep[g]! * k) / 24;
          pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t), s[2] + ((e[2] - s[2]) * k) / 24]);
        }
      }
      pts.push(e);
      lines.push({ cls: cls(m.kind[i]!), pts });
    }
  };
  add(was, made.move - BEFORE, made.move, () => 'was');
  const gone = lines.length;
  add(was, made.move, Math.min(was.moves.count, made.move + AFTER), () => 'next');
  add(now, 0, from, (kind) => (kind ? 'feed' : 'rapid'));
  const start = [0, 1, 2].map((k) => was.moves.points[made.move * 3 + k]!) as P3;
  const seen = [start, ...lines.slice(gone).flatMap((l) => l.pts)];
  const span = (k: number): [number, number] => {
    let [lo, hi] = [Infinity, -Infinity];
    for (const q of seen) [lo, hi] = [Math.min(lo, q[k]!), Math.max(hi, q[k]!)];
    return [lo, hi];
  };
  const side = span(0)[1] - span(0)[0] >= span(1)[1] - span(1)[0] ? 0 : 1;
  const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const fig = (u: number, v: number, label: string): HTMLElement => {
    const [[a0, a1], [b0, b1]] = [span(u), span(v)];
    const size = Math.max(a1 - a0, b1 - b0, 1e-6) * 1.16;
    const [ox, oy] = [(a0 + a1) / 2 - size / 2, (b0 + b1) / 2 + size / 2];
    const n = (x: number): number => Math.round((x / size) * 2000) / 10;
    const at = (q: P3): string => `${n(q[u]! - ox)},${n(oy - q[v]!)}`;
    const svg = el('svg', { viewBox: '0 0 200 200', role: 'img', 'aria-label': uiText(label) });
    for (const l of lines) svg.append(el('polyline', { class: l.cls, points: l.pts.map(at).join(' ') }));
    svg.append(el('circle', { cx: n(start[u]! - ox), cy: n(oy - start[v]!), r: 3.5 }));
    const f = h('figure', { class: 'rs-fig' });
    f.append(svg, h('figcaption', {}, label));
    return f;
  };
  return h(
    'div',
    {},
    h('div', { class: 'rs-figs' }, fig(0, 1, '위에서(X · Y)'), fig(side, 2, side ? '옆에서(Y · Z)' : '옆에서(X · Z)')),
    h('p', { class: 'ce-note' }, h('span', { class: 'rapid' }, '점선은 더한 급속'), ' · ', h('span', { class: 'feed' }, '굵은 선은 더한 이송'), ' · ', h('span', { class: 'next' }, '가는 선은 고른 줄부터의 길'), ' · ', h('span', { class: 'was' }, '옅은 선은 앞줄의 길')),
  );
}
