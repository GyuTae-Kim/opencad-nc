/**
 * 632차: 깎는 양에 맞춰 이송 고치기 — 깎기 탭의 단추를 누를 때 받는 조각. 재는 셈은 src/sim/bite.ts(워커), 짓는 셈은 src/feeds.ts.
 *
 * - 먼저 깎기 탭의 소재 · 공구 · 해상도 그대로 길의 토막마다 무는 양을 잰다. 공구마다 가장 힘든 자리와 가장 적게 깎는 자리, 허공의 시간을 보이고, 길을 그 색으로 칠할 수 있다.
 * - 한도는 모두 사용자가 넣는다. 앱이 권하는 값은 없고, 처음에는 처음 F를 넘기지 않는다. 비운 칸은 그 쪽으로 바꾸지 않는다.
 * - 지은 것을 다시 읽어 길이 처음과 같고 F가 정한 것과 같을 때만 저장할 수 있다. 값을 고치면 지은 것을 버린다.
 */
import './edit.css';
import { NO_CHANGE, N_WHOLE, keepText, makeFeeds, planFeeds, sameButFeed, type FeedAsk, type FeedLimit, type FeedMade, type FeedPlan } from '../feeds';
import { FLAG_PER_REV, MOVE_RAPID } from '../model';
import { rampColor } from '../mesh';
import type { Why } from '../restart';
import { BITE_AIR, BITE_CUT, type Bites } from '../sim/bite';
import { sourceLine } from '../text';
import { formatDuration, totalTime } from '../view/playback';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { bytesOf, moreList, withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { toolName } from './faces';
import { mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import { readNum } from './panel-info';
import { powerCap } from './power-ui';
import { errorParts, type NcPayload } from './protocol';
import { settingsOpenOptions } from './settings';
import { AIR_RGBA, type BiteFacts, type SimHost, type SimView } from './sim';
import { openModal } from './url-dialog';

const SHOWN = 60;
const F_RANGE = [0.001, 1e6, '0보다 큰 수를 넣으십시오.'] as const;
const STEP_RANGE = [5, 100, '5~100 사이의 수를 넣으십시오.'] as const;
const LEAD_RANGE = [0, 1000, '0 이상의 수를 넣으십시오.'] as const;
const COLUMNS = 300;
const HIGH = 96;

/** 넣은 값은 이 창에서만 기억한다. 한도는 문서와 공구마다 */
let kept = { force: false, over: false, base: 'usual' as FeedAsk['base'], chip: true, step: 25, lead: null as number | null };
const limits = new Map<string, FeedLimit>();

/** 공구마다 잰 것 */
interface ToolSum {
  tool: number;
  /** 적은 F의 가장 작은 값과 큰 값 */
  feed: [number, number];
  /** 이송으로 간 시간과, 그 가운데 허공(초) */
  sec: number;
  air: number;
  /** 가장 큰 부피율과 가장 작은 부피율의 토막 */
  most: number;
  least: number;
}

export function startFeeds(view: SimView, app: SimHost, d: NcDoc): void {
  const nc = d.nc!;
  const inch = nc.units === 'inch';
  const u = unitLabel(d.scene.units);
  const big = inch ? 'in³' : 'cm³';
  const vol = (v: number): string => fmtNum(inch ? v : v / 1000, 2);
  const { moves: m } = nc;
  let job: AbortController | null = null;
  let ready: (() => void) | null = null;
  let facts: BiteFacts | null = null;
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, '짓고 견주기');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const form = h('div', { class: 'pl-form' });
  const seen = h('div', {});
  const about = h('p', {}, '프로그램의 길은 그대로 두고 F만 바꾼 새 파일을 짓습니다. 기준은 이 프로그램이 적은 F로 깎던 자리이고, 앱이 권하는 이송은 없습니다. 넣은 한도 안에서만 바꾸고, 비운 칸은 그 쪽으로 바꾸지 않습니다.');
  const stale = (): void => {
    job?.abort();
    job = null;
    if (!ready && !out.childNodes.length) return;
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 다시 지으십시오.'));
  };
  const close = openModal({
    parent: document.getElementById('app')!,
    title: '깎는 양에 맞춰 이송 고치기',
    body: [about, seen, form, h('div', { class: 'share-actions' }, go), out],
    buttons: [save, no],
    describe: about,
    first: no,
    onCancel: () => job?.abort(),
  });
  const leave = (): void => {
    job?.abort();
    close();
  };
  no.addEventListener('click', leave);
  save.addEventListener('click', () => {
    ready?.();
    if (ready) leave();
  });

  const at = (move: number): HTMLElement => mixSpan(lineAtLabel(d, m.line[move]!));
  const why = (w: Why): HTMLElement => h('li', {}, ...(w.line >= 0 ? [mixSpan(lineAtLabel(d, w.line)), ' ', h('code', { translate: 'no' }, sourceLine(nc.source, w.line).trim().slice(0, 120)), ' '] : []), h('span', {}, w.text));
  const refuse = (whys: readonly Why[], title = '새 파일은 짓지 않았습니다.'): void => {
    out.replaceChildren(h('p', { class: 'ud-error' }, title), h('ul', { class: 'rs-why' }, ...whys.map(why)));
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  };
  const nameOf = (tool: number): HTMLElement => {
    const [text, named] = toolName(d, tool);
    return h('span', { translate: named !== undefined ? 'no' : null }, text);
  };

  // ───────────────────────── 재기 ─────────────────────────
  const failed = (e: unknown, signal: AbortSignal, to: HTMLElement): void => {
    if (signal.aborted) return;
    console.error(e);
    to.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`무는 양을 재지 못했습니다: ${errorParts(e)}`)));
  };
  void (async () => {
    const { signal } = (job = new AbortController());
    const told = h('p', { class: 'hint' }, '길을 따라 무는 양을 재는 중입니다.');
    seen.replaceChildren(told);
    try {
      const got = await view.bites(d, (n) => void (told.textContent = `길을 따라 무는 양을 재는 중입니다. ${n}%`), signal);
      if (signal.aborted) return;
      if (!got) return leave();
      if (typeof got === 'string') return seen.replaceChildren(h('p', { class: 'ud-error' }, got));
      facts = got;
      job = null;
      measured(got);
    } catch (e) {
      failed(e, signal, seen);
    }
  })();

  /** 토막마다 걸리는 시간(적힌 이송 그대로, 초) */
  const secOf = (b: Bites, p: number, feed: number): number => (feed > 0 ? (b.len[p]! / feed) * 60 : 0);
  const timed = (i: number): boolean => m.kind[i] !== MOVE_RAPID && m.feed[i]! > 0 && !(m.flags[i]! & FLAG_PER_REV);
  function sums(b: Bites): ToolSum[] {
    const all = new Map<number, ToolSum>();
    for (let p = 0; p < b.count; p++) {
      const i = b.move[p]!;
      if (!timed(i)) continue;
      const f = m.feed[i]!;
      let s = all.get(m.tool[i]!);
      if (!s) all.set(m.tool[i]!, (s = { tool: m.tool[i]!, feed: [f, f], sec: 0, air: 0, most: -1, least: -1 }));
      s.feed = [Math.min(s.feed[0], f), Math.max(s.feed[1], f)];
      const sec = secOf(b, p, f);
      s.sec += sec;
      if (b.state[p] === BITE_AIR) s.air += sec;
      if (b.state[p] !== BITE_CUT || b.down[p]) continue;
      const rate = (q: number): number => b.area[q]! * m.feed[b.move[q]!]!;
      if (s.most < 0 || rate(p) > rate(s.most)) s.most = p;
      // 칸의 어림보다 뚜렷이 깎는 데 가운데 가장 적은 곳
      if (b.area[p]! > 2 * (b.over[p]! - b.area[p]!) && (s.least < 0 || rate(p) < rate(s.least))) s.least = p;
    }
    return [...all.values()].filter((s) => s.most >= 0 || s.air > 0);
  }
  const spot = (b: Bites, p: number): HTMLElement =>
    p < 0 ? h('td', { class: 'num' }, '—') : h('td', { class: 'num' }, h('div', {}, `${vol(b.area[p]! * m.feed[b.move[p]!]!)} ± ${vol((b.over[p]! - b.area[p]!) * m.feed[b.move[p]!]!)}`), h('div', {}, h('span', {}, `감긴 각 ${fmtNum(b.angle[p]!, 0)}° · 깊이 ${fmtNum(b.depth[p]!, 2)} ${u}`)), at(b.move[p]!));

  function measured(f: BiteFacts): void {
    const { bites: b } = f;
    const list = sums(b);
    if (!list.some((s) => s.most >= 0)) return seen.replaceChildren(h('p', {}, '이송으로 소재를 옆으로 깎는 이동이 없습니다.'));
    const num = (text: string): HTMLElement => h('th', { class: 'num' }, text);
    const color = h('button', { class: 'btn small', type: 'button' }, '3D의 길에 색으로 보기');
    color.addEventListener('click', () => {
      leave();
      view.paint(ribbon(f));
    });
    seen.replaceChildren(
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'grid ce-table', 'aria-label': '공구마다 가장 힘든 자리와 가장 적게 깎는 자리' },
          h('thead', {}, h('tr', {}, h('th', {}, '공구'), num(`F(${u}/min)`), num(`가장 힘든 자리(${big}/min)`), num(`가장 적게 깎는 자리(${big}/min)`), num('허공'))),
          h('tbody', {}, ...list.map((s) => h('tr', {}, h('td', { class: 'wrap' }, nameOf(s.tool), ...(f.skip.has(s.tool) ? [h('div', {}, f.skip.get(s.tool)!)] : [])), h('td', { class: 'num' }, s.feed[0] === s.feed[1] ? fmtNum(s.feed[0], 2) : `${fmtNum(s.feed[0], 2)} ~ ${fmtNum(s.feed[1], 2)}`), spot(b, s.most), spot(b, s.least), h('td', { class: 'num' }, `${formatDuration(s.air)} / ${formatDuration(s.sec)}`)))),
        ),
      ),
      graph(b, null),
      h('p', { class: 'share-actions' }, color),
      ...(f.guessed ? [h('p', { class: 'ud-error' }, '소재의 크기를 정하지 않아 F를 올리지 않습니다. 허공이라 본 데에 살이 있을 수 있습니다. 깎기 탭의 「소재 상자」에 실제 크기를 넣으면 올릴 수 있습니다.')] : []),
    );
    fill(f, list);
    go.disabled = false;
    // 재는 동안 다른 칸으로 옮겼으면 그대로 둔다
    if (document.activeElement === no) form.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  }

  /** 길의 시간을 따라 부피율(가는 선 = 고친 뒤) */
  function graph(b: Bites, after: Float32Array | null): HTMLElement {
    const run = (feed: (p: number) => number): { bars: Float32Array; total: number } => {
      let total = 0;
      for (let p = 0; p < b.count; p++) total += secOf(b, p, feed(p));
      const bars = new Float32Array(COLUMNS);
      let t = 0;
      for (let p = 0; p < b.count; p++) {
        const e = t + secOf(b, p, feed(p));
        const last = Math.min(COLUMNS - 1, Math.floor((e / Math.max(1e-9, total)) * COLUMNS));
        const v = b.down[p] ? 0 : b.area[p]! * feed(p);
        for (let k = Math.min(last, Math.floor((t / Math.max(1e-9, total)) * COLUMNS)); k <= last; k++) if (v > bars[k]!) bars[k] = v;
        t = e;
      }
      return { bars, total };
    };
    const was = run((p) => (timed(b.move[p]!) ? m.feed[b.move[p]!]! : 0));
    const now = after && run((p) => (timed(b.move[p]!) ? after[p]! : 0));
    const top = Math.max(was.bars.reduce((n, v) => Math.max(n, v), 0), now ? now.bars.reduce((n, v) => Math.max(n, v), 0) : 0);
    const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      return e;
    };
    const trace = ({ bars, total }: { bars: Float32Array; total: number }): string => {
      // 두 그림의 가로는 같은 시간이다: 짧아진 만큼 왼쪽에서 끝난다
      const wide = total / Math.max(1e-9, was.total, now?.total ?? 0);
      const cut = (v: number): number => Math.round(v * 100) / 100;
      let t = `M0 ${HIGH}`;
      for (let k = 0; k < COLUMNS; k++) {
        const y = cut(HIGH - (bars[k]! / Math.max(1e-12, top)) * (HIGH - 2));
        t += `L${cut(k * wide)} ${y}L${cut((k + 1) * wide)} ${y}`;
      }
      return `${t}L${cut(COLUMNS * wide)} ${HIGH}`;
    };
    const svg = el('svg', { viewBox: `0 0 ${COLUMNS} ${HIGH}`, preserveAspectRatio: 'none', style: `display:block;width:100%;height:${HIGH}px` });
    svg.append(el('path', { d: trace(was), style: 'fill:var(--accent-soft);stroke:var(--text-dim);stroke-width:1', 'vector-effect': 'non-scaling-stroke' }));
    if (now) svg.append(el('path', { d: trace(now), style: 'fill:none;stroke:var(--accent);stroke-width:1.8', 'vector-effect': 'non-scaling-stroke' }));
    const text = now ? `이송으로 가는 시간에 따른 부피율(가장 큰 값 ${vol(top)} ${big}/min). 옅은 면은 처음, 굵은 선은 고친 뒤` : `이송으로 가는 시간에 따른 부피율(가장 큰 값 ${vol(top)} ${big}/min)`;
    return h('div', {}, h('div', { role: 'img', 'aria-label': text }, svg), h('p', { class: 'hint', 'aria-hidden': 'true' }, text));
  }

  /** 길을 부피율의 색으로 칠한 띠 */
  function ribbon({ bites: b, tip }: BiteFacts): Parameters<SimView['paint']>[0] {
    let top = 0;
    const [lo, hi] = [[Infinity, Infinity], [-Infinity, -Infinity]];
    for (let p = 0; p < b.count; p++) {
      if (!b.down[p]) top = Math.max(top, b.area[p]! * m.feed[b.move[p]!]!);
      for (const a of [0, 1]) {
        const v = m.points[b.move[p]! * 3 + a]!;
        [lo[a], hi[a]] = [Math.min(lo[a]!, v), Math.max(hi[a]!, v)];
      }
    }
    const origin = tip(b.move[0]!, 0);
    const half = Math.max(b.cell / 2, (hi[0]! - lo[0]!) / 160, (hi[1]! - lo[1]!) / 160);
    const positions = new Float32Array(b.count * 12);
    const colors = new Float32Array(b.count * 16);
    const indices = new Uint32Array(b.count * 6);
    for (let p = 0; p < b.count; p++) {
      const [s, e] = [tip(b.move[p]!, b.from[p]!), tip(b.move[p]!, b.to[p]!)];
      const [dx, dy] = [e[0] - s[0], e[1] - s[1]];
      const len = Math.hypot(dx, dy);
      const [nx, ny] = len > 0 ? [(-dy / len) * half, (dx / len) * half] : [half, 0];
      const c = b.state[p] === BITE_AIR ? AIR_RGBA : rampColor((b.area[p]! * m.feed[b.move[p]!]!) / Math.max(1e-12, top));
      for (const [k, [q, w]] of ([[s, 1], [s, -1], [e, -1], [e, 1]] as const).entries()) {
        positions.set([q[0] + nx * w - origin[0], q[1] + ny * w - origin[1], q[2] + half - origin[2]], p * 12 + k * 3);
        colors.set(c, p * 16 + k * 4);
      }
      indices.set([0, 1, 2, 0, 2, 3].map((k) => k + p * 4), p * 6);
    }
    return { mesh: { id: 'sim-feed', name: '무는 양으로 칠한 길', group: '깎인 소재', positions, colors, indices, color: [1, 1, 1, 1], origin, triangleEdges: false }, top: `${vol(top)} ${big}/min` };
  }

  // ───────────────────────── 한도 ─────────────────────────
  const row = (label: string | Node, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': typeof label === 'string' ? label : (label.textContent ?? '') }, h('span', { class: 'k' }, label), h('div', { class: 'pl-cells' }, ...c));
  const field = (label: string, shown: string, value: number | null, range: readonly [number, number, string], set: (v: number | null) => void): HTMLElement => {
    const el = h('input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'num-input', 'aria-label': label });
    el.value = value === null ? '' : String(value);
    el.addEventListener('change', () => {
      const n = readNum(el, range[2], (x) => x >= 0, range);
      if (n !== undefined) set(n);
      stale();
    });
    return h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el);
  };
  const box = (text: string, on: boolean, set: (v: boolean) => void): HTMLElement => {
    const el = h('input', { type: 'checkbox' });
    el.checked = on;
    el.addEventListener('change', () => {
      set(el.checked);
      stale();
    });
    return h('label', { class: 're-check' }, el, h('span', {}, text));
  };
  const keyOf = (tool: number): string => `${d.name}|${tool}`;
  const limitOf = (tool: number): FeedLimit => limits.get(keyOf(tool)) ?? { max: null, min: null, air: null };
  function fill(f: BiteFacts, list: readonly ToolSum[]): void {
    const tools = list.filter((s) => !f.skip.has(s.tool));
    const base = h('select', { class: 'select', 'aria-label': '견주는 기준' }, h('option', { value: 'usual' }, '보통 자리(깎는 길이의 가운뎃값)'), h('option', { value: 'most' }, '가장 힘든 자리'));
    base.value = kept.base;
    base.addEventListener('change', () => {
      kept = { ...kept, base: base.value as FeedAsk['base'] };
      stale();
    });
    kept.lead ??= inch ? 0.12 : 3;
    form.replaceChildren(
      ...tools.map((s) => {
        const text = toolName(d, s.tool)[0];
        const put = (key: keyof FeedLimit) => (v: number | null): void => void limits.set(keyOf(s.tool), { ...limitOf(s.tool), [key]: v || null });
        const l = limitOf(s.tool);
        return row(nameOf(s.tool), field(`가장 작은 F ${text}`, '가장 작은 F', l.min, F_RANGE, put('min')), field(`가장 큰 F ${text}`, '가장 큰 F', l.max, F_RANGE, put('max')), field(`허공의 F ${text}`, '허공의 F', l.air, F_RANGE, put('air')));
      }),
      row('견주는 기준', base),
      row(
        '올리기',
        box('처음 F를 넘겨도 됨', kept.over, (v) => (kept = { ...kept, over: v })),
        box('날 하나의 가장 두꺼운 칩도 기준을 넘지 않게', kept.chip, (v) => (kept = { ...kept, chip: v })),
      ),
      row(
        '힘과 동력',
        box('주축의 동력과 토크, 공구가 견딜 힘도 넘지 않게', kept.force, (v) => (kept = { ...kept, force: v })),
      ),
      row(
        '바꾸는 법',
        field('한 번에 바꾸는 몫(%)', '한 번에(%)', kept.step, STEP_RANGE, (v) => (kept = { ...kept, step: v ?? 25 })),
        field(`귀와 살에 닿기 앞에서 줄이는 거리(${u})`, `앞에서 줄이는 거리(${u})`, kept.lead, LEAD_RANGE, (v) => (kept = { ...kept, lead: v ?? 0 })),
      ),
      h('p', { class: 'ce-note' }, '가장 작은 F를 넣으면 기준보다 많이 깎는 데서 거기까지 줄입니다. 가장 큰 F와 허공의 F는 「처음 F를 넘겨도 됨」을 켰을 때만 듣습니다. 다 깎은 바닥이나 벽에 닿아 지나는 길은 올리지 않습니다.'),
    );
  }

  // ───────────────────────── 짓기 ─────────────────────────
  go.addEventListener('click', () => {
    const wrong = form.querySelector<HTMLInputElement>('[aria-invalid="true"]');
    if (wrong) return wrong.focus({ preventScroll: true });
    job?.abort();
    const { signal } = (job = new AbortController());
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
    void build(signal).catch((e: unknown) => {
      if (signal.aborted) return;
      console.error(e);
      out.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
    });
  });
  const read = async (of: Uint8Array, signal: AbortSignal): Promise<NcPayload | null> => {
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const opts = { ...d.ncOptions, ...settingsOpenOptions(app.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe: false } : {}), from: undefined, steps: true };
    return (await client.open(d.name, of.slice().buffer, opts).finally(() => client.dispose())).nc ?? null;
  };
  async function build(signal: AbortSignal): Promise<void> {
    const alive = (): boolean => !signal.aborted && app.doc === d;
    const f = facts!;
    const first = await bytesOf(d);
    const was = await read(first, signal);
    if (!alive()) return;
    if (!was?.steps || was.moves.count !== m.count) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
    const tools = [...new Set(m.tool)];
    const force = kept.force ? powerCap(view, d, f) : null;
    if (kept.force && !force) return refuse([{ text: '재료의 비절삭 저항과 기계의 한도가 없습니다. 깎기 탭의 「깎는 힘과 동력」에 넣고 다시 여십시오.', line: -1 }]);
    const ask: FeedAsk = { ...(force ? { cap: force.cap } : {}), over: kept.over, base: kept.base, chip: kept.chip, step: kept.step / 100, lead: kept.lead ?? 0, limits: new Map(tools.map((t) => [t, limitOf(t)])), guessed: f.guessed, skip: f.skip, mm: inch ? 1 / 25.4 : 1 };
    const plan = await sliced(planFeeds(was as never, f.bites, ask), alive);
    if (!plan) return;
    if ('ok' in plan) return refuse(plan.whys);
    const r = await sliced(makeFeeds(was as never, first, plan), alive);
    if (!r) return;
    if (!r.ok) return r.whys[0]!.text === NO_CHANGE ? refuse([...r.whys, ...idle(ask)]) : refuse(r.whys);
    const now = await read(r.made.bytes, signal);
    if (!alive()) return;
    if (!now) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
    const said = await sliced(sameButFeed(was as never, now as never, r.made, f.bites, plan, ask), alive);
    if (!said) return;
    if ('text' in said) return refuse([said, ...(said.more ? [{ text: said.more, line: -1 }] : [])]);
    show(was, now, r.made, plan, said.feed, said.off, force);
  }
  /** 바꿀 것이 없는 까닭 */
  const idle = (ask: FeedAsk): Why[] => {
    const l = [...ask.limits.values()];
    return [
      ...(l.every((x) => x.min === null) ? [{ text: '가장 작은 F를 넣지 않아 줄이지 않았습니다.', line: -1 }] : []),
      ...(ask.guessed ? [{ text: '소재의 크기를 정하지 않아 올리지 않았습니다.', line: -1 }] : !ask.over ? [{ text: '「처음 F를 넘겨도 됨」을 켜지 않아 올리지 않았습니다.', line: -1 }] : l.every((x) => x.max === null && x.air === null) ? [{ text: '가장 큰 F와 허공의 F를 넣지 않아 올리지 않았습니다.', line: -1 }] : []),
    ];
  };

  /** 634차: 힘과 동력의 한도를 걸었을 때, 지은 뒤에도 넘는 데(가장 작은 F보다 더 줄여야 하거나 손대지 않는 줄) */
  function forced({ cap, names }: NonNullable<ReturnType<typeof powerCap>>, feed: Float32Array): HTMLElement[] {
    const { bites: b } = facts!;
    const [was, left] = [new Set<number>(), new Set<number>()];
    for (let p = 0; p < b.count; p++) {
      const i = b.move[p]!;
      if (cap[p]! >= 1 || !(m.feed[i]! > 0)) continue;
      was.add(m.line[i]!);
      if (feed[p]! > cap[p]! * m.feed[i]! * 1.001) left.add(m.line[i]!);
    }
    const [first] = [...left].sort((x, y) => x - y);
    return [
      h('p', {}, h('span', {}, `힘과 동력의 한도를 넘던 줄 ${fmtInt(was.size)}개 가운데 ${fmtInt(was.size - left.size)}개를 한도 안으로 줄였습니다.`), ' (', h('span', { translate: 'no' }, names), ')'),
      ...(first === undefined ? [] : [h('p', { class: 'ud-error' }, h('span', {}, `아직 한도를 넘는 줄이 ${fmtInt(left.size)}개 있습니다. 가장 작은 F를 더 낮추거나 절입을 줄이십시오.`), ' ', mixSpan(lineAtLabel(d, first)))]),
    ];
  }

  function show(was: NcPayload, now: NcPayload, made: FeedMade, plan: FeedPlan, feed: Float32Array, off: number, force: ReturnType<typeof powerCap>): void {
    const { bites: b, skip } = facts!;
    const [t0, t1] = [totalTime(was.timeline), totalTime(now.timeline)];
    const num = (text: string): HTMLElement => h('th', { class: 'num' }, text);
    const cell = (...x: (Node | string)[]): HTMLElement => h('td', { class: 'num' }, ...x);
    /** 공구마다: 가장 힘든 자리의 부피율과 이송의 시간, 고치기 전과 뒤 */
    const rows = sums(b).filter((s) => !skip.has(s.tool)).map((s) => {
      let [most, sec] = [-1, 0];
      for (let p = 0; p < b.count; p++) {
        const i = b.move[p]!;
        if (m.tool[i] !== s.tool || !timed(i)) continue;
        sec += secOf(b, p, feed[p]!);
        if (b.state[p] === BITE_CUT && !b.down[p] && (most < 0 || b.area[p]! * feed[p]! > b.area[most]! * feed[most]!)) most = p;
      }
      return { s, most, sec };
    });
    const rate = (p: number, f: number): string => (p < 0 ? '—' : `${vol(b.area[p]! * f)} ${big}/min`);
    const changed: number[] = [];
    const text = (i: number): string => sourceLine(now.source, i);
    // Heidenhain은 줄을 더하면 블록 번호가 모두 밀린다: 번호만 달라진 줄은 바뀐 줄이 아니다
    const bare = (t: string): string => (nc.kind === 'heidenhain' ? t.replace(/^\s*\d+\s+/, '') : t);
    for (let i = 0; i < made.source.length; i++) if (bare(text(i)) !== bare(sourceLine(was.source, made.source[i]!))) changed.push(i);
    const reasons = [...plan.kept].map(([k, v]) => h('li', {}, h('span', {}, keepText(k)), ' — ', h('span', {}, `${fmtInt(v.count)}줄`), ', ', mixSpan(lineAtLabel(d, v.line))));
    const split = new Set(plan.nodes.filter((n) => !n.fixed && n.value !== n.feed && !plan.lines.get(n.step)!.plain).map((n) => n.step));
    out.replaceChildren(
      h('p', {}, h('b', {}, `예상 시간 ${formatDuration(t0)} → ${formatDuration(t1)}`), ' ', h('span', {}, t1 < t0 ? `${formatDuration(t0 - t1)} 줄었습니다.` : `${formatDuration(t1 - t0)} 늘었습니다.`)),
      h('p', {}, h('span', {}, `이동 ${fmtInt(m.count)}개의 길이 모두 처음 파일과 같습니다.`), ...(off > 1e-6 ? [' ', h('span', {}, `나눈 점이 길에서 벗어난 가장 먼 거리 ${fmtNum(off, 5)} ${u}`)] : [])),
      h('p', {}, h('span', {}, `F를 바꾼 줄 ${fmtInt(made.changed)}개`), ' · ', h('span', {}, `나눈 이동 ${fmtInt(made.split)}개`), ' · ', h('span', {}, `더한 줄 ${fmtInt(made.added)}개`)),
      ...(force ? forced(force, feed) : []),
      graph(b, feed),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'grid ce-table', 'aria-label': '공구마다 고치기 전과 뒤' },
          h('thead', {}, h('tr', {}, h('th', {}, '공구'), num('가장 힘든 자리: 처음'), num('고친 뒤'), num('이송의 시간: 처음'), num('고친 뒤'))),
          h('tbody', {}, ...rows.map(({ s, most, sec }) => h('tr', {}, h('td', { class: 'wrap' }, nameOf(s.tool)), cell(rate(s.most, s.most < 0 ? 0 : m.feed[b.move[s.most]!]!)), cell(rate(most, most < 0 ? 0 : feed[most]!)), cell(formatDuration(s.sec)), cell(formatDuration(sec))))),
        ),
      ),
      ...(made.notes.length || split.size ? [h('h3', { class: 'ce-head' }, '조심할 것'), h('ul', { class: 'rs-why' }, ...made.notes.map(why), ...(split.size ? [why({ text: N_WHOLE, line: -1 })] : []))] : []),
      ...(reasons.length || skip.size ? [h('h3', { class: 'ce-head' }, '손대지 않은 것'), h('ul', { class: 'rs-why' }, ...reasons, ...[...skip].filter(([t]) => m.tool.includes(t)).map(([t, w]) => h('li', {}, nameOf(t), ' — ', h('span', {}, w))))] : []),
      h('h3', { class: 'ce-head' }, '바뀐 줄'),
      ...(moreList(d, 'feeds', h('ul', { class: 'rs-why uf-text' }), changed.length, SHOWN, (k) => h('li', {}, h('span', { class: 'ce-at' }, h('span', {}, `새 파일 ${fmtInt(changed[k]! + 1)}번 줄`), ' ← ', mixSpan(lineAtLabel(d, made.source[changed[k]!]!))), ' ', h('code', { translate: 'no' }, text(changed[k]!)))).filter(Boolean) as HTMLElement[]),
      h('p', { class: 'ce-note' }, force ? '부피율은 깎기 탭의 소재 상자와 공구로 잰 값입니다. 소재의 물림과 공구가 나온 길이는 보지 않습니다. 기계에서는 공운전으로 먼저 돌려 보고, 처음에는 이송 오버라이드를 낮춰 살에 들어가는 자리를 지켜보십시오.' : '부피율은 깎기 탭의 소재 상자와 공구로 잰 값입니다. 소재의 물림, 공구가 나온 길이, 재질은 보지 않습니다. 기계에서는 공운전으로 먼저 돌려 보고, 처음에는 이송 오버라이드를 낮춰 살에 들어가는 자리를 지켜보십시오.'),
    );
    delete d.shown?.feeds;
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    ready = (): void => withExport('새 파일로 저장', (x) => x.saveText(d.name, `-feed${ext}`, made.bytes, 'F를 고친 프로그램을 새 파일로 저장했습니다. 처음 파일은 그대로입니다.'));
    save.disabled = false;
    save.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  }
}
