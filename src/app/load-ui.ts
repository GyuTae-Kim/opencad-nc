/**
 * 605차: 깎기 탭의 「한꺼번에 깎는 양」 — 재생 시간에 따른 부피율 그림, 공구마다의 표, 보통보다 뚜렷이 많이 깎는 곳(셈은 src/sim/load.ts).
 * 606차: 한 공구가 한 가공(황삭 · 다듬기)마다 보통 값이 다르면 표의 줄을 나눈다(src/sim/kinds.ts).
 * 잰 값과 같은 공구 안에서의 비만 적는다: 날 수 · 재질 · 기계의 힘이 파일에 없어 위험한지, 이송을 얼마로 할지는 말하지 않는다.
 */
import { docLate } from './core';
import { lineAtLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { fmtInt, fmtNum } from './format';
import { formatDuration, playbackAt, totalTime } from '../view/playback';
import { SPOT, type LoadKind, type LoadPeak, type LoadSide, type LoadSpot, type SimLoad } from '../sim/load';

/** 그래프의 칸 수 */
const GRAPH = 240;
const HIGH = 44;

/** 재생 막대를 고르게 나눈 경계의 자리(이동 + 비율) */
export function graphMarks(timeline: Float64Array): Float64Array {
  const total = totalTime(timeline);
  return Float64Array.from({ length: GRAPH + 1 }, (_, k) => {
    const p = playbackAt(timeline, (total * k) / GRAPH);
    return k < GRAPH ? p.move + p.frac : timeline.length;
  });
}

interface LoadHost {
  d: NcDoc;
  load: SimLoad;
  /** 소재 상자의 부피 */
  stock: number;
  /** 소재 상자를 절삭 범위에서 추정했음 */
  guessed: boolean;
  /** 깎지 않은 절삭 이동이 있음 */
  skipped: boolean;
  /** 공구 이름과, 파일 글이면 한 번 더 */
  name(tool: number): [string, string?];
  /** 그 줄과 이동으로(자리를 주면 3D에 표시) */
  go(move: number, at?: LoadSpot): void;
}

/** 유효 숫자 셋 */
const sig = (v: number): string => fmtNum(v, Math.max(0, 2 - Math.floor(Math.log10(Math.max(v, 1e-6)))));

/** 묶음의 마디들과, 재생 자리가 바뀔 때 부를 것 */
export function renderLoad(o: LoadHost): { nodes: (Node | null)[]; follow(sec: number | null): void } {
  const { d, load } = o;
  const inch = d.nc!.units === 'inch';
  const u = inch ? 'in' : 'mm';
  const big = inch ? 'in³' : 'cm³';
  const vol = (v: number): string => sig(inch ? v : v / 1000);
  const hint = (text: string | false): HTMLElement | null => (text ? h('p', { class: 'hint' }, text) : null);
  const name = (tool: number): HTMLElement => {
    const [text, named] = o.name(tool);
    return h('span', { translate: named !== undefined ? 'no' : null }, text);
  };
  const line = (move: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!)));
    b.addEventListener('click', () => o.go(move));
    return b;
  };

  const feed = (v: number): string => fmtNum(v, inch ? 2 : 0);
  /** 가공의 이송과, 깎기 시작하는 줄 */
  const kindOf = (k: LoadKind): Node[] => [
    h('div', {}, h('span', {}, k.feed[0] === k.feed[1] ? `이송 ${feed(k.feed[0])} ${u}/min` : `이송 ${feed(k.feed[0])} ~ ${feed(k.feed[1])} ${u}/min`), ...(k.thin ? [' ', h('span', {}, '얇게 깎음')] : [])),
    line(k.move),
  ];

  // ── 공구 표 ──
  const tbody = h('tbody');
  for (const t of load.tools) {
    const row = (s: LoadSide | LoadKind, down: boolean): void => {
      if ('kinds' in s && s.kinds) return s.kinds.forEach((k) => row(k, down));
      const cell = (p: LoadPeak | null, value: (v: number) => string): HTMLElement => h('td', { class: 'num' }, ...(p ? [h('div', {}, value(p.value)), line(p.move)] : ['—']));
      tbody.append(h('tr', {}, h('td', { class: 'wrap' }, name(t.tool), ...(down ? [' ', h('span', {}, '곧장 내려감')] : []), ...('feed' in s ? kindOf(s) : [])), h('td', { class: 'num' }, vol(s.volume)), cell(s.depth, sig), h('td', { class: 'num' }, s.usual === null ? '—' : vol(s.usual)), cell(s.peak, vol)));
    };
    if (t.side) row(t.side, false);
    if (t.down) row(t.down, true);
  }
  const num = (text: string): HTMLElement => h('th', { class: 'num' }, text);
  const table = h(
    'table',
    { class: 'grid', 'aria-label': '공구마다 한꺼번에 깎는 양' },
    h('thead', {}, h('tr', {}, h('th', {}, '번호'), num(`부피(${big})`), num(`가장 깊은 절입(${u})`), num(`보통 부피율(${big}/min)`), num(`가장 큰 부피율(${big}/min)`))),
    tbody,
  );

  // ── 뚜렷이 많이 깎는 곳 ──
  const item = (s: LoadSpot, more: number): HTMLElement => {
    const says = [
      name(s.tool),
      h('b', {}, `보통의 ${fmtNum(s.times, 1)}배`),
      ...(s.usual ? [h('span', {}, `보통 부피율 ${vol(s.usual)} ${big}/min`)] : []),
      ...(s.feed ? [h('span', {}, `이송 ${feed(s.feed[0])} ${u}/min(보통은 ${feed(s.feed[1])})`)] : []),
      ...(s.depth ? [h('span', {}, `깊이 ${sig(s.depth)} ${u}`)] : []),
      ...(s.down ? [h('span', {}, '곧장 내려감')] : s.width ? [h('span', {}, `폭 ${sig(s.width)} ${u}`)] : []),
      h('span', { translate: 'no' }, s.at.map((v, k) => `${'XYZ'[k]}${fmtNum(v)}`).join(' ')),
      ...(more ? [h('span', {}, `비슷한 곳이 ${fmtInt(more)}번 더 되풀이됨`)] : []),
    ];
    const b = h(
      'button',
      { class: 'warn-item', type: 'button', title: '누르면 그 줄로' },
      mixSpan(lineAtLabel(d, d.nc!.moves.line[s.move]!), 'ln'),
      h('span', { class: 'msg' }, ...says.flatMap((x, i) => (i ? [' · ', x] : [x]))),
    );
    b.addEventListener('click', () => o.go(s.move, s));
    return h('li', {}, b);
  };
  const count = load.spots.reduce((n, g) => n + g.length, 0);
  const list = (i: number): HTMLElement => {
    const [top, ...rest] = load.spots[i]!;
    const li = item(top!, rest.length);
    if (rest.length) for (const el of docLate().moreList(d, `load${i}`, h('ul', { class: 'warn-list' }), rest.length, 0, (k) => item(rest[k]!, 0))) if (el) li.append(el);
    return li;
  };
  const rated = load.tools.some((t) => t.side?.usual || t.down?.usual);
  const times = fmtNum(SPOT);
  const rapid = load.tools.reduce((n, t) => n + t.rapid, 0);
  const blind = load.tools.reduce((n, t) => n + t.blind, 0);
  const split = load.tools.some((t) => t.side?.kinds || t.down?.kinds);
  const graph = rated ? drawGraph(o, (v) => `${vol(v)} ${big}/min`) : null;
  return {
    nodes: [
      hint(`걷어 낸 부피는 모두 ${vol(load.volume)} ${big}입니다(소재 상자의 ${fmtNum((load.volume / Math.max(1e-12, o.stock)) * 100, 1)}%).`),
      ...(graph?.nodes ?? []),
      h('div', { class: 'table-wrap' }, table),
      ...(rated
        ? [
            h('h4', { class: 'sim-skip-head' }, h('b', {}, `보통보다 뚜렷이 많이 깎는 곳 ${fmtInt(count)}곳`)),
            ...(load.spots.length ? docLate().moreList(d, 'load', h('ul', { class: 'warn-list' }), load.spots.length, 50, list) : [hint(`부피율이 보통의 ${times}배를 넘는 곳을 찾지 못했습니다.`)]),
            hint(load.unsure > 0 && `보통보다 많이 깎지만 ${times}배가 넘는지는 칸이 커서 알 수 없는 곳이 ${fmtInt(load.unsure)}곳 있습니다. 해상도를 높이면 더 가려집니다.`),
            hint('부피율은 걷어 낸 부피를 적힌 이송으로 걸리는 시간으로 나눈 값입니다. 공구가 제 지름만큼 나아가는 동안의 평균이고, 가속과 감속은 셈하지 않습니다.'),
            hint(`보통 값은 그 공구가 소재를 깎는 시간의 가운뎃값입니다. 보통의 ${times}배가 넘는 곳만 적고, 칸이 커서 확실하지 않은 곳은 적지 않습니다. 폭은 걷어 낸 부피를 나아간 길이와 깊이로 나눈 값입니다.`),
            hint(split && '한 공구가 황삭과 다듬기처럼 깎는 양이 뚜렷이 다른 가공을 하면 나눠 적고, 보통 값도 가공마다 냅니다. 이송이나 회전수가 바뀌거나 멈춘 데, 굵게 깎은 데를 얇게 다시 따라가는 데서 나눕니다. 공구와 함께 적은 줄에서 그 가공이 깎기 시작합니다.'),
          ]
        : [hint('이송을 알 수 없어 부피율은 셈하지 않았습니다.')]),
      hint(o.guessed && '소재 상자를 절삭 범위에서 추정했습니다. 처음 깎는 층과 가장자리의 값은 소재 상자에 달려 있습니다.'),
      hint(rapid > 0 && `급속 이동이 걷어 낸 ${vol(rapid)} ${big}도 모두의 부피에 들었습니다.`),
      hint(rated && blind > 0 && `이송을 모르는 이동이 걷어 낸 부피(${vol(blind)} ${big})는 부피율에 넣지 않았습니다.`),
      hint(load.coarse && '칸에 견주어 가는 공구는 지름 대신 칸 여덟 개만큼 나아가는 동안의 평균으로 쟀습니다.'),
      hint(o.skipped && '깎지 않은 이동이 없앴을 살까지 세어, 그 뒤의 값은 실제보다 클 수 있습니다.'),
    ],
    follow: graph?.follow ?? (() => {}),
  };
}

/** 재생 시간에 따른 부피율(한 가지 값이라 색도 하나). 짚으면 그 때의 값, 누르면 그 때의 줄 */
function drawGraph(o: LoadHost, rate: (v: number) => string): { nodes: Node[]; follow(sec: number | null): void } {
  const { d, load } = o;
  const g = load.graph;
  const { timeline } = d.nc!;
  const total = totalTime(timeline);
  let top = 0;
  for (const v of g) top = Math.max(top, v);
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const y = (v: number): number => Math.round((HIGH - (v / Math.max(1e-12, top)) * (HIGH - 2)) * 100) / 100;
  let path = `M0 ${HIGH}`;
  for (let k = 0; k < g.length; k++) path += `L${k} ${y(g[k]!)}L${k + 1} ${y(g[k]!)}`;
  const text = `재생 시간에 따른 부피율(가장 큰 값 ${rate(top)})`;
  const svg = el('svg', { viewBox: `0 0 ${GRAPH} ${HIGH}`, preserveAspectRatio: 'none', style: `display:block;width:100%;height:${HIGH}px;cursor:pointer;touch-action:pan-y` });
  const thin = { 'vector-effect': 'non-scaling-stroke', y1: 0, y2: HIGH };
  const now = el('line', { ...thin, style: 'stroke:var(--text);stroke-width:1.5', visibility: 'hidden' });
  const here = el('line', { ...thin, style: 'stroke:var(--text-dim);stroke-width:1', visibility: 'hidden' });
  svg.append(
    el('path', { d: `${path}L${GRAPH} ${HIGH}Z`, style: 'fill:var(--accent-soft);stroke:var(--accent);stroke-width:1.5', 'vector-effect': 'non-scaling-stroke' }),
    el('line', { x1: 0, x2: GRAPH, y1: HIGH, y2: HIGH, 'vector-effect': 'non-scaling-stroke', style: 'stroke:var(--border);stroke-width:1' }),
    here,
    now,
  );
  const say = h('p', { class: 'hint', style: 'margin:2px 0 6px' }, h('span', {}, text));
  const at = (e: MouseEvent): number => {
    const r = svg.getBoundingClientRect();
    return Math.max(0, Math.min(GRAPH - 1, Math.floor(((e.clientX - r.left) / Math.max(1, r.width)) * GRAPH)));
  };
  const place = (line: SVGElement, x: number | null): void => {
    line.setAttribute('visibility', x === null ? 'hidden' : 'visible');
    if (x === null) return;
    line.setAttribute('x1', String(x));
    line.setAttribute('x2', String(x));
  };
  svg.addEventListener('pointermove', (e) => {
    const k = at(e as PointerEvent);
    place(here, k + 0.5);
    say.replaceChildren(h('span', { translate: 'no' }, `${formatDuration((total * (k + 0.5)) / GRAPH)} / ${formatDuration(total)} · ${rate(g[k]!)}`));
  });
  svg.addEventListener('pointerleave', () => {
    place(here, null);
    say.replaceChildren(h('span', {}, text));
  });
  svg.addEventListener('click', (e) => o.go(playbackAt(timeline, (total * (at(e as MouseEvent) + 0.5)) / GRAPH).move));
  return {
    // 이름은 HTML 칸에 단다: 번역층은 SVG 요소의 이름을 옮기지 않는다
    nodes: [h('div', { role: 'img', 'aria-label': text }, svg), say],
    follow: (sec) => place(now, sec === null ? null : (sec / Math.max(1e-12, total)) * GRAPH),
  };
}
