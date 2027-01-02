/**
 * 659차: 밀링 짓기 상자의 「고정구와 홀더」 칸과 답 — 바이스의 조의 크기 · 클램프 · 공구마다의 자루와 홀더를 사람이 넣고, 지은 글이 거기에 닿으면 어느 가공의 어디에서 무엇에 얼마나인지 말한다. 셈은 src/craft-hold.ts, 짓는 차례는 craft-ui.ts다.
 *
 * - 앱이 짐작하는 값은 없다. 비워도 짓지만, 무엇을 보지 않았는지를 답과 글의 머리에 적는다. 비운 것을 「닿지 않음」이라고 하지 않는다.
 * - 클램프의 자리는 그 물림의 X0 · Y0에서 잰 것이다: 뒤집은 물림의 가공은 앞에서 본 좌표로 넣지만, 클램프는 테이블에 선 그대로(넘긴 뒤 위에서 본 자리) 넣는다.
 * - 두 번 물리면 무는 데와 조의 높이는 뒤집기의 칸(craft-flip-ui.ts)에 있고, 한 번 물리면 여기에 있다.
 */
import { stockShape, type CraftJob } from '../craft';
import type { Clamp, HoldAsk, HoldGap, HoldHit, HoldSeen, Jaws, ToolBody } from '../craft-hold';
import { jawBoxes } from '../craft-hold';
import { numbered } from '../craft-sizes';
import type { FlipPick } from './craft-flip-ui';
import { marked } from './craft-sizes-ui';
import { h } from './dom';
import { ANY, MONEY, SIZE, finiteIn, formOf } from './form-rows';
import { fmtInt } from './format';
import { plain } from './settings';

type Num = number | null;
type Setup = 1 | 2;
const SPAN = ['wide', 'mid', 'thick'] as const;
const CLAMP = ['x0', 'x1', 'y0', 'y1', 'top'] as const;
const BODY = ['flute', 'shank', 'out', 'holder'] as const;
/** 662차: 바뀌지 않는 번호. 앞의 클램프를 빼도 치수표의 열이 제 클램프를 가리킨다 */
type Held = Clamp & { id: number };
type Span = Record<(typeof SPAN)[number], Num> & { clamps: Held[] };
type Body = Record<(typeof BODY)[number], Num>;
export interface HoldPick {
  spare: Num;
  one: Span;
  two: Span;
  /** 공구를 부르는 글마다 */
  bodies: Record<string, Body>;
  /** 662차: 클램프에 마지막으로 단 번호. 뺀 클램프의 번호를 다시 쓰지 않는다 */
  seq: number;
}
const nums = <K extends string>(v: unknown, keys: readonly K[]): Record<K, Num> => ((o) => Object.fromEntries(keys.map((k) => [k, finiteIn(o[k])])) as Record<K, Num>)(plain(v) ? v : {});
const MOST = 50;
export const holdIn = (v: unknown): HoldPick => {
  const o = plain(v) ? v : {};
  const span = (x: unknown): Span => ({ ...nums(x, SPAN), clamps: plain(x) && Array.isArray(x.clamps) ? x.clamps.slice(0, MOST).map((c): Held => ({ id: plain(c) ? (c.id as number) : 0, ...nums(c, CLAMP) })) : [] });
  const [one, two] = [span(o.one), span(o.two)];
  // 번호가 없는 옛 일감에는 여기서 단다
  const seq = numbered([one.clamps, two.clamps], o.seq);
  return { spare: finiteIn(o.spare), one, two, seq, bodies: plain(o.bodies) ? Object.fromEntries(Object.entries(o.bodies).slice(0, 200).map(([k, b]) => [k.slice(0, 32), nums(b, BODY)])) : {} };
};
/** 지은 일이 부르는 공구들 */
export interface HoldTool {
  call: string;
  /** 화면의 이름: T3이나, 부르지 않는 컨트롤러면 ⌀10 */
  name: string;
}
interface HoldHost {
  inch(): boolean;
  twice(): boolean;
  pick(): HoldPick;
  put(patch: Partial<HoldPick>): void;
  /** 무는 데와 조의 높이(뒤집기의 칸과 함께 쓴다) */
  flip(): FlipPick;
  putFlip(patch: Partial<FlipPick>): void;
  changed(): void;
}
const WAYS = [['', '고르지 않음(보지 않음)'], ['x', '왼쪽과 오른쪽 옆'], ['y', '앞과 뒤 옆'], ['none', '바이스로 물지 않음']] as const;
const VISE: Record<Setup, string> = { 1: '바이스', 2: '둘째 물림의 바이스' };

/** 660차: 치수표가 같은 이름의 칸들을 가를 글 */
const titled = (title: string, row: HTMLElement): HTMLElement => {
  row.setAttribute('data-title', title);
  return row;
};
export class HoldCard {
  readonly el = h('section', { class: 'cr-card pl-form', role: 'group', 'aria-label': '고정구와 홀더' });
  tools: readonly HoldTool[] = [];
  constructor(private readonly host: HoldHost) {
    this.draw();
  }
  /** 공구마다의 칸을 맞춘다(값을 고칠 때마다 부르므로, 달라졌을 때만 다시 그린다) */
  show(tools: readonly HoldTool[]): void {
    if (tools.length === this.tools.length && tools.every((t, k) => t.call === this.tools[k]!.call && t.name === this.tools[k]!.name)) return;
    this.tools = tools;
    this.draw();
  }
  /** 셈에 넘길 것. jaws = 그 물림의 조(바이스가 아니거나 고르지 않았으면 null) */
  ask(setup: Setup, jaws: Pick<Jaws, 'axis' | 'sides' | 'top'> | null): HoldAsk {
    const p = this.host.pick();
    const { wide, mid, thick, clamps } = p[setup === 1 ? 'one' : 'two'];
    return { jaws: jaws && { ...jaws, wide, mid, thick }, clamps, bodies: Object.entries(p.bodies).map(([call, b]): ToolBody => ({ call, ...b })), spare: p.spare };
  }
  /** 한 번 물릴 때의 조 */
  jaws(job: CraftJob): Pick<Jaws, 'axis' | 'sides' | 'top'> | null {
    const { way1, grip1 } = this.host.flip();
    if (way1 !== 'x' && way1 !== 'y') return null;
    const s = stockShape(job);
    return { axis: way1 === 'x' ? 0 : 1, sides: way1 === 'x' ? [s.x - s.hx, s.x + s.hx] : [s.y - s.hy, s.y + s.hy], top: grip1 === null ? null : job.stock.bottom + grip1 };
  }
  draw(): void {
    const named = (e: Element): string => `${e.closest('[role="group"]')?.getAttribute('aria-label')}|${e.getAttribute('aria-label') ?? e.textContent!}`;
    const kept = this.el.contains(document.activeElement) ? named(document.activeElement!) : null;
    const { host } = this;
    const f = formOf(() => {});
    const u = host.inch() ? 'inch' : 'mm';
    const l = (t: string): string => `${t}(${u})`;
    const p = host.pick();
    const two = host.twice();
    const done = (): void => {
      this.draw();
      host.changed();
    };
    const vise = (n: Setup): HTMLElement | null => {
      const key = n === 1 ? 'one' : 'two';
      const own = p[key];
      const { way1, way2, grip1 } = host.flip();
      const way = n === 1 ? way1 : way2;
      const put = (patch: Partial<Span>): void => {
        host.put({ [key]: { ...host.pick()[key], ...patch } });
        done();
      };
      const on = way === 'x' || way === 'y';
      const holds: (HTMLElement | null)[] = two
        ? []
        : [
            f.field('무는 데', f.pick('무는 데', way1, WAYS, (x) => {
              host.putFlip({ way1: x as FlipPick['way1'] });
              done();
            })),
            on ? f.num('받침부터 조의 윗면까지', l('받침부터 조의 윗면까지'), grip1, SIZE, (x) => {
              host.putFlip({ grip1: x });
              done();
            }, '', 'grip1') : null,
          ];
      if (!on && two) return null;
      return titled(VISE[n], f.row(
        VISE[n],
        h('span', {}, VISE[n]),
        ...holds,
        ...(on
          ? [
              f.num('조의 폭', l('조의 폭'), own.wide, SIZE, (wide) => put({ wide }), '넓게 봄', `${key}.wide`),
              way === 'x' ? f.num('조의 가운데 Y', '조의 가운데 Y', own.mid, ANY, (mid) => put({ mid }), '넓게 봄', `${key}.mid`) : f.num('조의 가운데 X', '조의 가운데 X', own.mid, ANY, (mid) => put({ mid }), '넓게 봄', `${key}.mid`),
              f.num('조의 두께', l('조의 두께(무는 옆에서 바깥으로)'), own.thick, SIZE, (thick) => put({ thick }), '넓게 봄', `${key}.thick`),
            ]
          : []),
      ));
    };
    const clamps = (n: Setup): HTMLElement[] => {
      const key = n === 1 ? 'one' : 'two';
      const list = p[key].clamps;
      const put = (next: Held[], seq = host.pick().seq): void => {
        host.put({ [key]: { ...host.pick()[key], clamps: next }, seq });
        done();
      };
      const names: Record<(typeof CLAMP)[number], readonly [string, string]> = { x0: ['왼쪽 끝 X', '왼쪽 X'], x1: ['오른쪽 끝 X', '오른쪽 X'], y0: ['앞쪽 끝 Y', '앞쪽 Y'], y1: ['뒤쪽 끝 Y', '뒤쪽 Y'], top: ['가장 높은 데의 Z(볼트의 머리까지)', '가장 높은 데의 Z(볼트의 머리까지)'] };
      const more = h('button', { class: 'btn small', type: 'button' }, n === 1 ? '클램프 더하기' : '둘째 물림에 클램프 더하기');
      more.addEventListener('click', () => {
        const id = host.pick().seq + 1;
        put([...list, { id, x0: null, y0: null, x1: null, y1: null, top: null }], id);
        this.el.querySelectorAll<HTMLElement>(`[data-clamp="${n}"]`)[list.length]?.querySelector('input')?.focus({ preventScroll: true });
      });
      return [
        ...list.map((c, k) => {
          const out = h('button', { class: 'btn small', type: 'button' }, '빼기');
          out.addEventListener('click', () => {
            put(list.filter((_, i) => i !== k));
            (this.el.querySelectorAll<HTMLElement>(`[data-clamp="${n}"]`)[Math.min(k, list.length - 2)]?.querySelector<HTMLElement>('button') ?? this.el.querySelector<HTMLElement>(`[data-more="${n}"] button`))?.focus({ preventScroll: true });
          });
          const name = n === 1 ? `클램프 ${fmtInt(k + 1)}` : `둘째 물림의 클램프 ${fmtInt(k + 1)}`;
          const row = f.row(name, h('span', {}, name), ...CLAMP.map((q) => f.num(names[q][0], names[q][1], c[q], ANY, (x) => put(list.map((b, i) => (i === k ? { ...b, [q]: x } : b))), '', q)), out);
          row.dataset.clamp = String(n);
          return marked(row, `clamp#${c.id}`, name);
        }),
        h('div', { class: 'share-actions', 'data-more': String(n) }, more),
      ];
    };
    const body = (t: HoldTool): HTMLElement => {
      const b = p.bodies[t.call] ?? { flute: null, shank: null, out: null, holder: null };
      const num = (q: (typeof BODY)[number], label: string): HTMLElement =>
        f.num(label, l(label), b[q], q === 'flute' || q === 'out' ? SIZE : MONEY, (x) => {
          host.put({ bodies: { ...host.pick().bodies, [t.call]: { ...b, [q]: x || null } } });
          done();
        }, '보지 않음', `${t.call}.${q}`);
      return titled(t.name, f.row(`${t.name}의 자루와 홀더`, h('span', { translate: 'no' }, t.name), num('flute', '날의 길이'), num('shank', '자루의 지름'), num('out', '공구 끝에서 홀더까지'), num('holder', '홀더의 지름')));
    };
    this.el.replaceChildren(
      ...[
        h('div', { class: 'cr-title' }, h('h4', {}, '고정구와 홀더')),
        h('p', { class: 'ce-note' }, '넣은 것만 봅니다. 비워도 짓지만, 보지 않은 것을 답과 글의 머리에 적습니다. 클램프는 네모로 넣고, 볼트가 더 높으면 볼트를 클램프 하나로 더 넣으십시오.'),
        two ? h('p', { class: 'ce-note' }, '클램프와 조의 자리는 그 물림의 X0 · Y0에서 잰 것입니다. 둘째 물림의 것은 넘긴 뒤에 위에서 본 자리로 넣으십시오.') : null,
        f.row('여유', h('span', {}, '여유'), f.num('고정구에서 떼어 둘 여유', l('고정구에서 떼어 둘 여유'), p.spare, MONEY, (spare) => {
          host.put({ spare });
          done();
        }, '거리만 말함', 'spare')),
        vise(1),
        ...clamps(1),
        ...(two ? [vise(2), ...clamps(2)] : []),
        ...this.tools.map(body),
      ].filter((e) => e !== null),
    );
    if (kept) [...this.el.querySelectorAll<HTMLElement>('button, input, select')].find((e) => named(e) === kept)?.focus({ preventScroll: true });
  }
}

// ───────────────────────── 답 ─────────────────────────

type Len = (v: number) => string;
/** 덩이(날 · 자루 · 홀더)마다: [조에, 클램프에] */
const HIT: readonly (readonly [(x: string, y: string, d: string) => string, (x: string, y: string, d: string, k: string) => string])[] = [
  [(x, y, d) => `X${x} Y${y}에서 공구의 날이 바이스의 조에 ${d} 깊이로 닿습니다.`, (x, y, d, k) => `X${x} Y${y}에서 공구의 날이 클램프 ${k}에 ${d} 깊이로 닿습니다.`],
  [(x, y, d) => `X${x} Y${y}에서 공구의 자루가 바이스의 조에 ${d} 깊이로 닿습니다.`, (x, y, d, k) => `X${x} Y${y}에서 공구의 자루가 클램프 ${k}에 ${d} 깊이로 닿습니다.`],
  [(x, y, d) => `X${x} Y${y}에서 공구의 홀더가 바이스의 조에 ${d} 깊이로 닿습니다.`, (x, y, d, k) => `X${x} Y${y}에서 공구의 홀더가 클램프 ${k}에 ${d} 깊이로 닿습니다.`],
];
const NEAR: readonly (readonly [(n: string, g: string, x: string, y: string) => string, (n: string, g: string, x: string, y: string, k: string) => string])[] = [
  [(n, g, x, y) => `고정구에 가장 가까운 자리는 ${n}번 가공의 공구의 날과 바이스의 조 사이 ${g}입니다(X${x} Y${y}).`, (n, g, x, y, k) => `고정구에 가장 가까운 자리는 ${n}번 가공의 공구의 날과 클램프 ${k} 사이 ${g}입니다(X${x} Y${y}).`],
  [(n, g, x, y) => `고정구에 가장 가까운 자리는 ${n}번 가공의 공구의 자루와 바이스의 조 사이 ${g}입니다(X${x} Y${y}).`, (n, g, x, y, k) => `고정구에 가장 가까운 자리는 ${n}번 가공의 공구의 자루와 클램프 ${k} 사이 ${g}입니다(X${x} Y${y}).`],
  [(n, g, x, y) => `고정구에 가장 가까운 자리는 ${n}번 가공의 공구의 홀더와 바이스의 조 사이 ${g}입니다(X${x} Y${y}).`, (n, g, x, y, k) => `고정구에 가장 가까운 자리는 ${n}번 가공의 공구의 홀더와 클램프 ${k} 사이 ${g}입니다(X${x} Y${y}).`],
];
const span = (t: string): HTMLElement => h('span', {}, t);
/** 닿아서 내지 않는 까닭들. part = 가공의 이름(몇 번 가공), nameOf = 공구의 이름. 닿지 않으면 빔 */
export function holdWhyRows(q: HoldSeen, job: CraftJob, ask: HoldAsk, part: (k: number) => (Node | string)[], nameOf: (call: string) => string, len: Len): (Node | string)[][] {
  if (q.loose) return [[span('조의 폭과 가운데가 소재의 옆을 비켜나 있어 물 수 없습니다. 조의 가운데 자리를 확인하십시오.')]];
  if (q.low) {
    const need = len(q.low.top + Math.max(ask.spare ?? 0, job.gap));
    return [[span(q.low.item ? `안전 높이(Z${len(job.safe)})가 클램프 ${fmtInt(q.low.item)}의 윗면(Z${len(q.low.top)})보다 높지 않습니다. 가공 사이를 급속으로 건너가다 칩니다. 안전 높이를 Z${need} 이상으로 올리십시오.` : `안전 높이(Z${len(job.safe)})가 바이스의 조의 윗면(Z${len(q.low.top)})보다 높지 않습니다. 가공 사이를 급속으로 건너가다 칩니다. 안전 높이를 Z${need} 이상으로 올리십시오.`)]];
  }
  // 날이 친 것을 같은 가공의 자루나 홀더도 친다는 말은 접는다: 공구를 길게 해도 날은 그대로 치므로, 길게 하라는 말이 틀린 길을 가리킨다
  const hits = q.hits.filter((r) => !r.lump || !q.hits.some((o) => !o.lump && o.part === r.part && o.item === r.item));
  const row = (r: HoldHit): (Node | string)[] => [
    ...part(r.part),
    span(r.item ? HIT[r.lump]![1](len(r.x), len(r.y), len(r.deep), fmtInt(r.item)) : HIT[r.lump]![0](len(r.x), len(r.y), len(r.deep))),
    ' ',
    span(r.rapid ? '급속으로 가는 중입니다.' : '이송으로 깎는 중입니다.'),
    ...(r.side > 0 ? [' ', span(`옆으로 겹친 폭은 ${len(r.side)}입니다.`)] : []),
  ];
  const rubs = q.rubs.map((r): (Node | string)[] => [...part(r.part), span(r.lump === 1 ? `X${len(r.x)} Y${len(r.y)}에서 공구의 자루가 남은 소재에 ${len(r.deep)} 깊이로 닿습니다.` : `X${len(r.x)} Y${len(r.y)}에서 공구의 홀더가 남은 소재에 ${len(r.deep)} 깊이로 닿습니다.`)]);
  /** 공구마다 얼마나 더 길어야 하나: 가장 깊이 닿은 데만큼 */
  const need = new Map<string, number>();
  for (const r of [...hits, ...q.rubs]) if (r.lump) need.set(`${r.lump}${r.call}`, Math.max(need.get(`${r.lump}${r.call}`) ?? 0, r.deep));
  return [
    ...hits.map(row),
    ...rubs,
    ...(hits.some((r) => !r.lump) ? [[span('물리는 자리나 조의 높이를 바꾸거나, 그 가공을 다른 물림에서 하십시오. 안전 높이를 올려도 깎는 높이에서 닿는 것은 그대로입니다.')]] : []),
    ...[...need].map(([key, d]) => [span(key[0] === '1' ? `공구 ${nameOf(key.slice(1))}의 날이 ${len(d)}보다 더 길면 자루가 닿지 않습니다.` : `공구 ${nameOf(key.slice(1))}을(를) ${len(d)}보다 더 길게 빼면 홀더가 닿지 않습니다.`)]),
  ];
}
/** 여유보다 가까이 지나는 데(붉게) */
export const holdAlarms = (q: HoldSeen, ask: HoldAsk, len: Len): string[] => (q.near && ask.spare !== null && q.near.gap < ask.spare - 1e-9 ? [`고정구에서 떼어 둘 여유(${len(ask.spare)})보다 가까이 지나는 데가 있습니다. 가장 가까운 거리는 ${len(q.near.gap)}입니다.`] : []);
const nearText = (q: HoldSeen, no: (k: number) => string, len: Len): string => ((n) => (n.item ? NEAR[n.lump]![1](no(n.part), len(n.gap), len(n.x), len(n.y), fmtInt(n.item)) : NEAR[n.lump]![0](no(n.part), len(n.gap), len(n.x), len(n.y))))(q.near!);
/** 본 것과 보지 않은 것 */
export function holdNotes(q: HoldSeen, ask: HoldAsk, no: (k: number) => string, nameOf: (call: string) => string, len: Len): string[] {
  const calls = (what: HoldGap['what']): string => q.gaps.flatMap((g) => (g.what === what && 'call' in g ? [nameOf(g.call)] : [])).join(', ');
  const [shank, holder, small] = [calls('shank'), calls('holder'), calls('small')];
  const seen = ask.jaws?.top != null || ask.clamps.length > q.gaps.filter((g) => 'clamp' in g).length;
  return [
    ...(q.near ? [nearText(q, no, len)] : []),
    ...q.gaps.flatMap((g) => (g.what === 'none' ? ['바이스와 클램프를 넣지 않아 공구가 거기에 닿는지 보지 않았습니다. 「고정구와 홀더」에 넣으면 봅니다.'] : g.what === 'jaw' ? ['조의 윗면의 높이를 넣지 않아 공구가 바이스에 닿는지 보지 않았습니다.'] : g.what === 'top' ? [`클램프 ${fmtInt(g.clamp)}의 높이를 넣지 않아 공구가 거기에 닿는지 보지 않았습니다.`] : g.what === 'place' ? [`클램프 ${fmtInt(g.clamp)}의 자리를 넣지 않아 공구가 거기에 닿는지 보지 않았습니다.`] : [])),
    ...(shank ? [`자루가 닿는지 보지 않은 공구: ${shank}. 날의 길이와 자루의 지름을 모두 넣으면 봅니다.`] : []),
    ...(holder ? [`홀더가 닿는지 보지 않은 공구: ${holder}. 공구 끝에서 홀더까지의 길이와 홀더의 지름을 모두 넣으면 봅니다.`] : []),
    ...(small ? [`자루나 홀더가 가늘어 소재에 닿는지 보지 못한 공구: ${small}. 새 문서의 깎기 탭에서 확인하십시오.`] : []),
    ...(ask.jaws?.top != null && (ask.jaws.wide === null || ask.jaws.mid === null || ask.jaws.thick === null) ? ['조의 크기를 넣지 않은 쪽은 끝없이 이어진 것으로 봤습니다. 조의 폭과 가운데, 두께를 넣으면 그 크기로 봅니다.'] : []),
    ...(seen ? ['고정구는 넣은 네모의 윗면 아래가 모두 찬 것으로 봤습니다. 바이스의 몸통과 평행대, 테이블, 주축은 보지 않았습니다.'] : []),
    ...(seen && q.lifted ? ['기계 끝까지 올린 높이에서 옆으로 가는 이동과, 어디에서 오는지 모르는 첫 이동은 보지 않았습니다.'] : []),
  ];
}
/** 위에서 본 그림에 그릴 네모들 [x0, y0, x1, y1]과 이름. 끝없이 본 쪽은 by만큼만 */
export function holdFrames(ask: HoldAsk, job: CraftJob, by: number): { box: [number, number, number, number]; name: string }[] {
  const s = stockShape(job);
  const near = [s.x - s.hx - by, s.y - s.hy - by, s.x + s.hx + by, s.y + s.hy + by] as const;
  const { jaws } = ask;
  return [
    ...(jaws ? jawBoxes({ ...jaws, top: jaws.top ?? 0 }, 1e6).map(({ min, max }) => ({ box: [min[0] < -1e5 ? near[0] : min[0], min[1] < -1e5 ? near[1] : min[1], max[0] > 1e5 ? near[2] : max[0], max[1] > 1e5 ? near[3] : max[1]] as [number, number, number, number], name: '' })) : []),
    ...ask.clamps.flatMap((c, k) => (c.x0 === null || c.x1 === null || c.y0 === null || c.y1 === null ? [] : [{ box: [Math.min(c.x0, c.x1), Math.min(c.y0, c.y1), Math.max(c.x0, c.x1), Math.max(c.y0, c.y1)] as [number, number, number, number], name: `C${fmtInt(k + 1)}` }])),
  ];
}
