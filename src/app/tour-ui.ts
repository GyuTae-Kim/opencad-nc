/**
 * 635차: 빈 이동 줄이기 — 깎기 탭의 단추를 누를 때 받는 조각. 짓고 견주는 셈은 src/tour.ts, 짧은 차례는 src/tour-path.ts.
 *
 * - 구멍을 도는 차례와 물러나는 높이(G98 · G99)만 고친 새 파일을 짓는다. 바꿀 묶음을 먼저 보이고, 묶음마다 끌 수 있다.
 * - 지은 것을 다시 읽어 뚫은 구멍과 나머지 이동이 처음과 같은지 보고, 깎기 탭의 소재 · 공구 · 고정구로 끝까지 깎아 새로 닿는 데가 있으면 그 짝을 피해 다시 짓는다. 닿는 데가 남으면 저장하지 못한다.
 * - 물러나는 높이는 소재의 크기를 넣고, 고정구를 놓았거나 없다고 확인한 때만 낮춘다.
 */
import './edit.css';
import { kindOf, keepText, makeTour, pairKey, rapidLength, readTour, sameHoles, type TourDoc, type TourKeep, type TourMade, type TourPlan } from '../tour';
import type { Why } from '../restart';
import { sourceLine } from '../text';
import { formatDuration, totalTime } from '../view/playback';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { createDoc, lineAtLabel, unitLabel, type NcDoc } from './doc';
import { bytesOf, moreList, withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { toolName } from './faces';
import { mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import type { LoadCell } from './load-ui';
import { errorParts, type ParseResult } from './protocol';
import { settingsOpenOptions } from './settings';
import type { Meets, SimHost, SimView } from './sim';
import { openModal } from './url-dialog';

const SHOWN = 60;
/** 닿는 짝을 피해 다시 짓는 수(가장 많이) */
const ROUNDS = 10;

/** 넣은 값은 이 창에서만 기억한다. 끈 묶음은 문서마다 */
let kept = { order: true, ends: false, low: false, clear: false };

type Row = TourMade['groups'][number];
interface Done {
  made: TourMade;
  bytes: Uint8Array<ArrayBuffer>;
  length: [number, number];
  time: [number, number];
}

export function startTour(view: SimView, app: SimHost, d: NcDoc): void {
  const nc = d.nc!;
  const u = unitLabel(d.scene.units);
  const code = kindOf(nc as unknown as TourDoc);
  let job: AbortController | null = null;
  let ready: (() => void) | null = null;
  let first: { nc: TourDoc; plan: TourPlan; bytes: Uint8Array } | null = null;
  let was: Meets | string | null = null;
  const off = new Set<number>();
  const about = h('p', {}, '구멍을 도는 차례와 구멍 사이에서 물러나는 높이만 바꾼 새 파일을 짓습니다. 차례는 공구 · 사이클과 그 값 · 좌표계가 모두 같은 묶음 안에서만 바꾸고, 구멍의 자리 · 깊이 · 이송 · 회전은 그대로입니다.');
  const seen = h('div', {});
  const form = h('div', { class: 'pl-form' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, '짓고 견주기');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const csv = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, '바뀐 구멍을 CSV로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const told = h('p', { class: 'hint', role: 'status' });
  let done: Done | null = null;
  const stale = (): void => {
    job?.abort();
    job = null;
    told.textContent = '';
    if (!ready && !out.childNodes.length) return;
    ready = done = null;
    save.disabled = csv.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 다시 지으십시오.'));
  };
  const close = openModal({ parent: document.getElementById('app')!, title: '빈 이동 줄이기', body: [about, seen, form, h('div', { class: 'share-actions' }, go), told, out], buttons: [save, csv, no], describe: about, first: no, onCancel: () => job?.abort() });
  const leave = (): void => {
    job?.abort();
    close();
  };
  no.addEventListener('click', leave);
  save.addEventListener('click', () => {
    ready?.();
    if (ready) leave();
  });
  csv.addEventListener('click', () => done && withExport('바뀐 구멍을 CSV로 저장', (x) => x.saveTour(d, tourTables(done!))));

  const why = (w: Why): HTMLElement => h('li', {}, ...(w.line >= 0 ? [mixSpan(lineAtLabel(d, w.line)), ' ', h('code', { translate: 'no' }, sourceLine(nc.source, w.line).trim().slice(0, 120)), ' '] : []), h('span', {}, w.text));
  const refuse = (whys: readonly Why[]): void => {
    told.textContent = '';
    out.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...whys.map(why)));
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  };
  const nameOf = (tool: number): HTMLElement => {
    const [text, named] = toolName(d, tool);
    return h('span', { translate: named !== undefined ? 'no' : null }, text);
  };
  const cycleOf = (n: number): string => (code === 'h' ? `CYCL DEF ${n}` : code === 's' ? `CYCLE${n}` : `G${n}`);
  const lineOf = (step: number): number => first!.nc.steps!.line[step]!;
  const len = (v: number): string => `${fmtNum(v, u === 'in' ? 2 : 0)} ${u}`;

  // ───────────────────────── 읽기 ─────────────────────────
  const read = async (of: Uint8Array, signal: AbortSignal): Promise<ParseResult | null> => {
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const opts = { ...d.ncOptions, ...settingsOpenOptions(app.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe: false } : {}), from: undefined, steps: true };
    const got = await client.open(d.name, of.slice().buffer, opts).finally(() => client.dispose());
    return got.nc ? got : null;
  };
  const failed = (e: unknown, signal: AbortSignal, to: HTMLElement): void => {
    if (signal.aborted) return;
    console.error(e);
    to.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
  };
  void (async () => {
    const { signal } = (job = new AbortController());
    seen.replaceChildren(h('p', { class: 'hint' }, '구멍을 묶는 중입니다.'));
    try {
      if (d.job) return seen.replaceChildren(h('p', { class: 'ud-error' }, '여러 파일을 함께 연 작업은 고쳐 쓰지 않습니다. 부프로그램을 부르는 프로그램이면 한 파일로 펼쳐 저장한 뒤 그 파일을 여십시오.'));
      const bytes = await bytesOf(d);
      const got = await read(bytes, signal);
      if (signal.aborted) return;
      if (!got?.nc?.steps || got.nc.moves.count !== nc.moves.count) return seen.replaceChildren(h('p', { class: 'ud-error' }, '파일을 다시 읽은 것이 지금 화면과 다릅니다. 파일을 다시 여십시오.'));
      const plan = await sliced(readTour(got.nc as unknown as TourDoc, view.sizes(d)), () => !signal.aborted);
      if (!plan) return;
      if ('ok' in plan) return seen.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...plan.whys.map(why)));
      first = { nc: got.nc as unknown as TourDoc, plan, bytes };
      job = null;
      fill();
    } catch (e) {
      failed(e, signal, seen);
    }
  })();

  // ───────────────────────── 고르기 ─────────────────────────
  const box = (text: string | Node, on: boolean, set: (v: boolean) => void, disabled = false): HTMLElement => {
    const el = h('input', { type: 'checkbox', disabled });
    el.checked = on;
    el.addEventListener('change', () => {
      set(el.checked);
      stale();
    });
    return h('label', { class: 're-check' }, el, typeof text === 'string' ? h('span', {}, text) : text);
  };
  const row = (label: string, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': label }, h('span', { class: 'k' }, label), h('div', { class: 'pl-cells' }, ...c));
  function fill(): void {
    const { plan } = first!;
    const many = plan.groups.filter((g) => g.holes.length > 1);
    const left = [...plan.kept].map(([k, v]) => h('li', {}, h('span', {}, keepText(k)), ' — ', h('span', {}, `${fmtInt(v.count)}줄`), ', ', mixSpan(lineAtLabel(d, v.line))));
    const notes = left.length ? [h('h3', { class: 'ce-head' }, '묶지 않은 구멍'), h('ul', { class: 'rs-why' }, ...left)] : [];
    if (!many.length) return seen.replaceChildren(h('p', {}, '차례를 바꿀 수 있는 구멍의 묶음이 없습니다. 고정 사이클로 잇달아 뚫는 구멍 둘부터 묶습니다.'), ...notes);
    seen.replaceChildren(...notes);
    form.replaceChildren(
      row('바꿀 것', box('구멍을 도는 차례', kept.order, (v) => (kept = { ...kept, order: v })), box('묶음의 처음과 마지막 구멍은 그대로', kept.ends, (v) => (kept = { ...kept, ends: v }))),
      ...(code === 'g' ? [row('물러나는 높이', box('다음 구멍까지 처음 높이(G98) 대신 R점까지만(G99)', kept.low, (v) => (kept = { ...kept, low: v })), box('구멍 사이에 클램프와 바이스가 없거나, 깎기 탭의 「고정구」에 모두 놓았음', kept.clear, (v) => (kept = { ...kept, clear: v })))] : []),
      h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': '차례를 바꿀 묶음' }, h('span', { class: 'k' }, '차례를 바꿀 묶음'), h('ul', { class: 'tr-groups' }, ...many.map((g) => h('li', {}, box(h('span', {}, nameOf(g.tool), ' · ', h('span', { translate: 'no' }, cycleOf(g.cycle)), ' · ', h('span', {}, `구멍 ${fmtInt(g.holes.length)}개`), ' · ', mixSpan(lineAtLabel(d, lineOf(g.holes[0]!.step))), ...(g.why ? [' — ', h('span', {}, keepText(g.why))] : [])), !g.why && !off.has(g.id), (v) => {
        if (v) off.delete(g.id);
        else off.add(g.id);
      }, !!g.why))))),
      h('p', { class: 'ce-note' }, '차례에 뜻이 있으면 그 묶음을 끄십시오: 얇은 판에서 열이 한곳에 모이지 않게 띄엄띄엄 뚫는 차례, 한쪽에서만 다가가게 한 차례, 먼저 뚫어야 하는 구멍.'),
    );
    go.disabled = false;
    if (document.activeElement === no) form.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  }

  // ───────────────────────── 짓기 ─────────────────────────
  go.addEventListener('click', () => {
    job?.abort();
    const { signal } = (job = new AbortController());
    ready = done = null;
    save.disabled = csv.disabled = true;
    out.replaceChildren();
    told.textContent = '짓고 다시 읽어 견주는 중입니다.';
    void build(signal).catch((e: unknown) => {
      told.textContent = '';
      failed(e, signal, out);
    });
  });
  async function build(signal: AbortSignal): Promise<void> {
    const alive = (): boolean => !signal.aborted && app.doc === d;
    const { nc: old, plan, bytes } = first!;
    const cut = async (of: NcDoc, text: string): Promise<Meets | string | null> => {
      told.textContent = text;
      return view.meets(of, () => {}, signal);
    };
    was = await cut(d, '처음 파일에서 공구가 닿는 데를 보는 중입니다.');
    if (!alive() || !was) return;
    const known = typeof was !== 'string' && !was.guessed;
    if (kept.low && code === 'g') {
      if (typeof was === 'string') return refuse([{ text: '깎아 볼 수 없는 프로그램이라 물러나는 높이를 낮추지 않습니다.', line: -1 }, { text: was, line: -1 }]);
      if (was.guessed) return refuse([{ text: '소재의 크기를 정하지 않아 구멍 사이에 더 높은 데가 있는지 알 수 없습니다. 깎기 탭의 「소재 상자」에 실제 크기를 넣거나, 「R점까지만」을 끄십시오.', line: -1 }]);
      if (!was.fixtures && !kept.clear) return refuse([{ text: '고정구를 놓지 않았습니다. 깎기 탭의 「고정구」에 바이스와 클램프를 놓거나, 구멍 사이에 없으면 그 칸을 켜십시오.', line: -1 }]);
    }
    const blocked = new Map<string, 'high' | 'never'>();
    const shut = new Set(off);
    for (let round = 0; round < ROUNDS; round++) {
      const r = await sliced(makeTour(old, bytes, plan, { order: kept.order, low: kept.low && code === 'g', ends: kept.ends, off: shut, known, blocked }), alive);
      if (!r) return;
      if (!r.ok) return refuse([...r.whys, ...(shut.size > off.size || blocked.size ? [{ text: keepText('touch'), line: -1 }] : [])]);
      told.textContent = '짓고 다시 읽어 견주는 중입니다.';
      const got = await read(r.made.bytes, signal);
      if (!alive()) return;
      const now = got?.nc as unknown as TourDoc | undefined;
      if (!now?.steps) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
      const said = await sliced(sameHoles(old, now, r.made), alive);
      if (!said) return;
      if ('text' in said) return refuse([said, ...(said.more ? [{ text: said.more, line: -1 }] : [])]);
      if (typeof was === 'string') return show(r.made, now, null);
      const is = await cut(createDoc(d.name, r.made.bytes.length, got!, d.ncOptions), '고친 파일에서 공구가 닿는 데를 보는 중입니다.');
      if (!alive() || !is) return;
      if (typeof is === 'string') return refuse([{ text: is, line: -1 }]);
      if (Math.abs(is.volume - was.volume) > 1e-6 * Math.max(1, was.volume)) return refuse([{ text: '고친 파일로 깎은 모양이 처음과 다릅니다.', line: -1 }]);
      const more = fresh(was, is, r.made, now);
      if (!more.length) return show(r.made, now, is);
      for (const m of more) {
        if (m.pair && blocked.get(m.pair) !== 'never') blocked.set(m.pair, m.low ? 'high' : 'never');
        else if (m.group >= 0) shut.add(m.group);
      }
    }
    refuse([{ text: keepText('touch'), line: -1 }]);
  }

  /** 고친 뒤에 새로 닿은 것: 구멍 사이를 지나다 닿았으면 그 짝을, 그 밖은 묶음을 */
  function fresh(a: Meets, b: Meets, made: TourMade, now: TourDoc): { pair: string | null; low: boolean; group: number }[] {
    const { steps: s, moves } = first!.nc;
    /** 줄 → 그 줄의 구멍과 앞의 구멍 */
    const spots = [...made.spots.values()].sort((x, y) => x.step - y.step);
    const at = new Map<number, number>();
    spots.forEach((x, k) => [x.at, x.step].forEach((q) => at.set(s!.line[q]!, k)));
    const slots = new Map<number, { hole: number; before: number }>();
    for (const c of first!.plan.chains) c.groups.flatMap((g) => g.holes).forEach((x, k, l) => [x.at, x.step].forEach((q) => q >= 0 && slots.set(s!.line[q]!, { hole: x.hole, before: k ? l[k - 1]!.hole : -1 })));
    /** 옆으로 가는 이동에서 닿았나 */
    const side = (m: TourDoc['moves'], i: number): boolean => Math.hypot(m.points[i * 3 + 3]! - m.points[i * 3]!, m.points[i * 3 + 4]! - m.points[i * 3 + 1]!) > 1e-9;
    const keyOf = (r: Meets['rows'][number], m: TourDoc['moves'], x: { hole: number; before: number } | undefined): string => (x ? `${side(m, r.move) ? pairKey(x.before, x.hole) : x.hole} ${r.what}` : `${r.line} ${r.what}`);
    const had = new Set(a.rows.map((r) => keyOf(r, moves, slots.get(r.line))));
    return b.rows.flatMap((r) => {
      const k = at.get(r.line);
      const x = k === undefined ? undefined : spots[k]!;
      if (had.has(keyOf(r, now.moves, x))) return [];
      if (x) return [{ pair: x.before >= 0 ? pairKey(x.before, x.hole) : null, low: k! > 0 && spots[k! - 1]!.low, group: x.group }];
      // 구멍 줄이 아니면 바로 앞의 묶음에서 떠나는 길이다
      const last = spots.filter((q) => s!.line[q.step]! < r.line).at(-1);
      return [{ pair: null, low: false, group: last?.group ?? -1 }];
    });
  }

  // ───────────────────────── 답 ─────────────────────────
  function picture(made: TourMade, after: boolean): HTMLElement {
    const { plan } = first!;
    const all = new Map(plan.groups.flatMap((g) => g.holes.map((x) => [x.hole, x] as const)));
    const lines: [number, number][][] = [];
    for (const c of plan.chains) {
      const slots = c.groups.flatMap((g) => g.holes);
      // 바뀐 사슬만 그린다: 그대로인 묶음의 길이 겹치면 무엇이 달라졌는지 보이지 않는다
      if (!slots.some((x) => made.spots.get(x.step)!.hole !== x.hole || made.spots.get(x.step)!.low)) continue;
      lines.push([c.from, ...slots.map((x): [number, number] => {
        const y = after ? all.get(made.spots.get(x.step)!.hole)! : x;
        return [y.u, y.v];
      }), ...(c.exit ? [c.exit] : [])]);
    }
    const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]];
    for (const l of lines) for (const p of l) for (const a of [0, 1]) [lo[a], hi[a]] = [Math.min(lo[a]!, p[a]!), Math.max(hi[a]!, p[a]!)];
    const pad = 0.04 * Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, 1e-6);
    const n = (v: number): string => String(Math.round(v * 1e4) / 1e4);
    const at = ([x, y]: readonly [number, number]): string => `${n(x - lo[0]! + pad)} ${n(hi[1]! - y + pad)}`;
    const el = (tag: string, attrs: Record<string, string>): SVGElement => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    const svg = el('svg', { viewBox: `0 0 ${n(hi[0]! - lo[0]! + 2 * pad)} ${n(hi[1]! - lo[1]! + 2 * pad)}`, style: 'display:block;width:100%;height:15rem;max-height:45vh' });
    svg.append(
      el('path', { d: lines.map((l) => `M${l.map(at).join('L')}`).join(''), class: after ? 'tr-now' : 'tr-was', 'vector-effect': 'non-scaling-stroke' }),
      el('path', { d: lines.flatMap((l) => l.slice(1)).map((p) => `M${at(p)}h0`).join(''), class: 'tr-hole', 'vector-effect': 'non-scaling-stroke' }),
    );
    const text = after ? '구멍을 도는 길: 고친 파일' : '구멍을 도는 길: 처음 파일';
    return h('figure', { class: 'tr-side' }, h('div', { role: 'img', 'aria-label': text }, svg), h('figcaption', { class: 'hint', 'aria-hidden': 'true' }, text));
  }
  const rowsOf = (made: TourMade): Row[] => made.groups.filter((g) => first!.plan.groups[g.id]!.holes.length > 1 || g.low);
  function table(made: TourMade, look: string | null): HTMLElement {
    const num = (t: string): HTMLElement => h('th', { class: 'num' }, t);
    const cell = (t: string): HTMLElement => h('td', { class: 'num' }, t);
    const low = made.groups.some((g) => g.low);
    return h(
      'table',
      { class: look, 'aria-label': '묶음마다 구멍 사이의 길' },
      h('thead', {}, h('tr', {}, h('th', {}, '공구'), h('th', {}, '사이클'), num('구멍'), num(`구멍 사이의 길(${u}): 처음 파일`), num('고친 파일'), ...(low ? [num('R점까지만')] : []), h('th', { style: 'min-width:9em' }, '비고'))),
      h('tbody', {}, ...rowsOf(made).map((g) => {
        const own = first!.plan.groups[g.id]!;
        return h('tr', {}, h('td', { class: 'wrap' }, nameOf(own.tool), ' ', mixSpan(lineAtLabel(d, lineOf(own.holes[0]!.step)))), h('td', { translate: 'no' }, cycleOf(own.cycle)), cell(fmtInt(own.holes.length)), cell(fmtNum(g.was, u === 'in' ? 2 : 0)), cell(fmtNum(g.now, u === 'in' ? 2 : 0)), ...(low ? [cell(fmtInt(g.low))] : []), h('td', { class: 'wrap' }, noteOf(g)));
      })),
    );
  }
  /** 사용자가 끄지 않았는데 꺼진 묶음은 닿는 길뿐이라 끈 것이다 */
  const noteOf = (g: Row): string => (g.why === null ? '차례를 바꿈' : keepText(g.why === 'off' && kept.order && !off.has(g.id) ? 'touch' : (g.why as TourKeep)));
  const total = ({ length: [a, b], time: [s, t] }: Done): HTMLElement[] => [
    h('p', {}, h('b', {}, `급속의 길이 ${len(a)} → ${len(b)}`), ' ', h('span', {}, `${fmtNum((1 - b / Math.max(1e-9, a)) * 100, 0)}% 줄었습니다.`)),
    h('p', {}, h('span', {}, `예상 시간 ${formatDuration(s)} → ${formatDuration(t)}`), ' ', h('span', {}, `${fmtNum(Math.max(0, s - t), 1)}초 줄었습니다.`)),
  ];

  function show(made: TourMade, now: TourDoc, is: Meets | null): void {
    const old = first!.nc;
    told.textContent = '';
    done = { made, bytes: made.bytes, length: [rapidLength(old), rapidLength(now)], time: [totalTime(old.timeline), totalTime(now.timeline)] };
    const paper = h('input', { type: 'checkbox' });
    const mine = done;
    paper.addEventListener('change', () => {
      if (paper.checked) d.tour = () => [h('h2', {}, '빈 이동 줄이기'), ...total(mine), table(made, null), h('p', { class: 'sheet-note' }, '고친 파일로 돌렸을 때의 값입니다. 이 시트의 나머지는 처음 파일의 것입니다.')];
      else delete d.tour;
    });
    delete d.tour;
    const text = (l: number): string => sourceLine(now.source, l);
    const unit = made.groups.some((g) => !g.why);
    out.replaceChildren(
      ...total(done),
      h('p', {}, `구멍 ${fmtInt(old.holes!.count)}개의 자리 · 깊이 · 공구 · 이송 · 회전과 나머지 이동이 모두 처음 파일과 같습니다.`),
      ...(is ? [h('p', {}, h('span', {}, `공구가 닿는 줄: 처음 ${fmtInt(linesIn(was as Meets))}개, 고친 뒤 ${fmtInt(linesIn(is))}개. 새로 닿는 데는 없습니다.`), ' ', h('span', {}, '깎아 낸 부피도 같습니다.'))] : []),
      h('div', { class: 'tr-maps' }, picture(made, false), picture(made, true)),
      h('div', { class: 'table-wrap' }, table(made, 'grid ce-table')),
      h('h3', { class: 'ce-head' }, '조심할 것'),
      h(
        'ul',
        { class: 'rs-why' },
        ...(typeof was === 'string' ? [h('li', {}, h('span', {}, '깎아 볼 수 없어 새 길에서 공구가 소재와 고정구에 닿는지 보지 못했습니다.'), ' ', h('span', {}, was))] : []),
        ...(is?.guessed ? [h('li', {}, '소재의 크기를 어림해, 소재에 남은 높은 데를 지나는지는 알 수 없습니다. 물러난 높이는 처음과 같습니다.')] : []),
        ...(is && !is.fixtures ? [h('li', {}, '고정구를 놓지 않아 클램프와 바이스에 닿는지는 보지 않았습니다. 처음에 비켜 가던 클램프 위를 새 길이 지날 수 있습니다.')] : []),
        ...(is?.partial ? [h('li', {}, '여러 면에서 깎는 프로그램이라 고른 면에서만 닿는지 봤습니다.')] : []),
        ...(unit ? [h('li', {}, '줄에 적힌 M 코드와 S는 그 줄에 그대로 있습니다. 구멍 이름을 적은 주석은 구멍과 함께 옮겼습니다.')] : []),
        h('li', {}, '기계에서는 공운전으로 먼저 돌려 보고, 구멍 사이를 지나는 높이를 확인하십시오.'),
      ),
      h('label', { class: 're-check' }, paper, h('span', {}, '이 표를 작업 시트에도 싣기')),
      h('h3', { class: 'ce-head' }, `바뀐 줄 ${fmtInt(made.lines.length)}개`),
      ...(moreList(d, 'tour', h('ul', { class: 'rs-why uf-text' }), made.lines.length, SHOWN, (k) => h('li', {}, h('span', { class: 'ce-at' }, mixSpan(lineAtLabel(d, made.lines[k]!))), ' ', h('code', { translate: 'no' }, sourceLine(old.source, made.lines[k]!).trim()), ' → ', h('code', { translate: 'no' }, text(made.lines[k]!).trim()))).filter(Boolean) as HTMLElement[]),
    );
    delete d.shown?.tour;
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    ready = (): void => withExport('새 파일로 저장', (x) => x.saveText(d.name, `-tour${ext}`, made.bytes, '구멍의 차례를 고친 프로그램을 새 파일로 저장했습니다. 처음 파일은 그대로입니다.'));
    save.disabled = csv.disabled = false;
    save.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  }
  const linesIn = (m: Meets): number => new Set(m.rows.map((r) => r.line)).size;

  /** 표 셋: 묶음마다, 구멍마다(새 차례), 바뀐 줄 */
  function tourTables({ made, length, time }: Done): LoadCell[][][] {
    const { plan, nc: old } = first!;
    const digits = u === 'in' ? 4 : 3;
    const tool = (n: number): LoadCell => {
      const [text, named] = toolName(d, n);
      return named === undefined && n < 0 ? text : { file: text };
    };
    const all = plan.groups.flatMap((g) => g.holes);
    const by = new Map(all.map((x) => [x.hole, x]));
    const p = old.holes!;
    const now = made.lines.map((l): LoadCell[] => [{ line: l }, { file: sourceLine(old.source, l).trim() }, { file: newText(made, l) }]);
    return [
      [['', '처음 파일', '고친 파일'], [`급속의 길이(${u})`, [length[0], digits], [length[1], digits]], ['예상 시간(초)', [time[0], 1], [time[1], 1]]],
      [['공구', '사이클', '줄', '구멍', `구멍 사이의 길(${u}): 처음 파일`, '고친 파일', 'R점까지만', '비고'], ...rowsOf(made).map((g): LoadCell[] => {
        const own = plan.groups[g.id]!;
        return [tool(own.tool), { file: cycleOf(own.cycle) }, { line: lineOf(own.holes[0]!.step) }, [own.holes.length, 0], [g.was, digits], [g.now, digits], [g.low, 0], noteOf(g)];
      })],
      [['차례', '공구', '줄', 'X', 'Y', 'Z', '처음 파일의 줄', '다음 구멍까지'], ...[...made.spots.values()].sort((a, b) => a.step - b.step).map((x, k): LoadCell[] => {
        const own = by.get(x.hole)!;
        const at = (a: number): LoadCell => [p.bottom[x.hole * 3 + a]!, digits];
        const ret = plan.groups[x.group]!.ret;
        return [[k + 1, 0], tool(plan.groups[x.group]!.tool), { line: lineOf(x.step) }, at(0), at(1), at(2), { line: lineOf(own.step) }, ret ? (x.low || ret === 99 ? 'R점' : '처음 높이') : ''];
      })],
      [['줄', '처음 파일', '고친 파일'], ...now],
    ];
  }
  const decoder = new TextDecoder();
  const cache = new WeakMap<TourMade, string[]>();
  function newText(made: TourMade, line: number): string {
    let l = cache.get(made);
    if (!l) cache.set(made, (l = decoder.decode(made.bytes).split(/\r\n|\r|\n/)));
    return (l[line] ?? '').trim();
  }
}
