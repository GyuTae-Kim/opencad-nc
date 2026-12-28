/**
 * 643차: 소재 고르기에서 크기가 다른 부품을 한 봉이나 판(644차)에 섞어 자르는 답 — 자르는 차례의 표 · 그림 · 알아 둘 것 · CSV의 줄(셈은 src/mix.ts, 상자는 buy-ui.ts). 화면과 종이가 같은 것을 쓴다.
 * 부품은 가 · 나 · 다가 아니라 1 · 2 · 3으로 부른다: 이름을 넣지 않은 부품도 그림과 표에서 짝을 찾아야 한다.
 */
import { pushAll } from '../arrays';
import type { Bar, Fit, Piece } from '../buy';
import { pieceVolume, volumeOf } from '../buy';
import type { Mix, MixAsk, MixUse } from '../mix';
import { h } from './dom';
import { fmtInt, fmtNum } from './format';
import type { LoadCell } from './load-ui';

type Says = (Node | string)[];
export interface MixDone {
  ask: MixAsk;
  mix: Mix;
  /** 부품마다의 이름(넣지 않았으면 빈 글). 맨 앞은 연 문서의 부품 */
  names: string[];
  /** 표의 이름들 */
  shop: { name: string }[];
  have: { name: string }[];
  density: number | null;
  foreign: string;
}
/** 상자가 주는 말 */
export interface MixWords {
  u: string;
  len(mm: number): string;
  money(v: number): string;
  weigh(mm3: number): string;
  shape(b: Bar): string;
  bar(b: Bar): string;
  piece(p: Piece): string;
  whyNot(f: Fit, b: Bar): string;
}
const file = (t: string): HTMLElement => h('span', { translate: 'no' }, t);
/** 부품 하나: 번호와 이름 */
const partName = (s: MixDone, j: number): Says => [h('b', {}, `부품 ${fmtInt(j + 1)}`), ...(s.names[j] ? [' ', file(s.names[j]!)] : [])];
const barAt = (s: MixDone, x: MixUse): Bar => (x.of === 'shop' ? s.ask.shop : s.ask.have)[x.i]!.bar;
const fitAt = (s: MixDone, x: Pick<MixUse, 'of' | 'i'>, j: number): Fit => (x.of === 'shop' ? s.mix.shop : s.mix.have)[x.i]![j]!;
const cutsOf = (x: MixUse): number[] => x.cut.flatMap((n, j) => (n ? [j] : []));

export function mixAnswer(s: MixDone, w: MixWords, screen: boolean): HTMLElement[] {
  const { ask, mix } = s;
  const title = (t: string): HTMLElement => (screen ? h('h3', { class: 'ce-head' }, t) : h('h2', {}, t));
  const note = (...c: Says): HTMLElement => h('p', { class: screen ? 'ce-note' : 'sheet-note' }, ...c);
  const num = (...c: Says): HTMLElement => h('td', { class: 'num' }, ...c);
  const wrap = (t: HTMLElement): HTMLElement => h('div', { class: screen ? 'table-wrap' : null }, t);
  const look = screen ? 'grid ce-table' : null;
  const stuff = (of: 'shop' | 'have', i: number): Says => {
    const { bar } = ask[of][i]!;
    const { name } = s[of][i]!;
    return [...(of === 'have' ? [h('b', {}, '가진 토막'), ' '] : []), h('span', {}, w.shape(bar)), ' ', file(w.bar(bar)), ...(name ? [' ', file(name)] : [])];
  };
  const out: HTMLElement[] = [
    title('함께 자르는 부품'),
    h('ul', { class: screen ? 'rs-why' : null }, ...ask.parts.map((p, j) => h('li', {}, ...partName(s, j), ' ', file(`${w.piece(p.piece)} ${w.u}`), ' ', h('span', {}, `${fmtInt(p.count)}개`)))),
  ];
  const why = (j: number): HTMLElement =>
    h('li', {}, ...partName(s, j), h('ul', {}, ...[...ask.shop.map((x, i) => ['shop', i, x.bar] as const), ...ask.have.map((x, i) => ['have', i, x.bar] as const)].slice(0, 8).map(([of, i, bar]) => h('li', {}, ...stuff(of, i), ' ', h('span', {}, w.whyNot(fitAt(s, { of, i }, j), bar))))));
  if (!mix.uses) {
    out.push(h('p', { class: screen ? 'ud-error' : null }, h('b', {}, mix.lost.length ? '표의 소재 어느 것에서도 나지 않는 부품이 있습니다.' : !mix.sure ? '섞을 수 있는 가짓수가 너무 많아 모두 대어 보지 못했고, 본 것 가운데에는 답이 없습니다.' : '가진 토막만으로는 모자라고, 살 수 있는 소재에서 나지 않는 부품이 있습니다.')));
    if (mix.lost.length) out.push(h('ul', { class: screen ? 'rs-why' : null }, ...mix.lost.map(why)));
  } else {
    const share = mix.used > 0 ? (mix.waste / mix.used) * 100 : 0;
    const bought = mix.buy.some((n) => n);
    pushAll(out, [
      title('살 것과 자르는 차례'),
      h(
        'ul',
        { class: screen ? 'rs-why' : null },
        ...(bought ? mix.buy.flatMap((c, i) => (c ? [h('li', {}, h('b', {}, `${fmtInt(c)}개 삼`), ' ', ...stuff('shop', i))] : [])) : [h('li', {}, h('b', {}, '가진 토막만으로 모두 나옵니다. 살 것이 없습니다.'))]),
        ...(bought && mix.price !== null ? [h('li', {}, h('span', {}, '사는 값'), ' ', h('b', { translate: 'no' }, w.money(mix.price)))] : []),
        h('li', {}, h('span', {}, '버리는 몫(톱밥 · 끝 · 자투리 · 토막보다 굵은 만큼)'), ' ', ...(s.density === null ? [] : [file(w.weigh(mix.waste)), ' ']), file(`${fmtNum(share, 1)}%`)),
      ),
      wrap(
        h(
          'table',
          { class: look, 'aria-label': '섞어 자르는 차례' },
          h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '차례'), h('th', {}, '소재'), h('th', { class: 'num' }, '개수'), h('th', {}, `하나에서 자르는 토막과 길이(${w.u})`), h('th', { class: 'num' }, `남는 것(${w.u})`))),
          h(
            'tbody',
            {},
            ...mix.uses.map((x, k) =>
              h(
                'tr',
                {},
                num(file(fmtInt(k + 1))),
                h('td', { class: 'wrap by-what' }, ...stuff(x.of, x.i)),
                num(file(fmtInt(x.bars))),
                h('td', { class: 'wrap by-what' }, ...cutsOf(x).map((j) => h('div', {}, ...partName(s, j), ' ', ...(x.sheet ? feet(w, x, j) : [file(`${w.len(fitAt(s, x, j).len)} × ${fmtInt(x.cut[j]!)}`)]), ...(x.sheet ? [] : fitAt(s, x, j).axis && ask.parts[j]!.piece.shape !== 'box' ? [' ', h('span', { class: 'ce-note' }, '부품의 축이 소재를 가로지름')] : ask.parts[j]!.piece.shape === 'box' ? [' ', h('span', { class: 'ce-note' }, `소재의 길이 쪽에 부품의 ${'XYZ'[fitAt(s, x, j).axis]}`)] : [])))),
                num(...(x.left > 1e-6 || x.sheet?.left ? [file(leftOf(w, x)), ' ', h('span', {}, x.kept ? '남김' : '버림')] : ['—'])),
              ),
            ),
          ),
        ),
      ),
      ...mix.uses.flatMap((x, k) => (x.sheet ? sheetPicture(s, w, x, x.sheet, k, screen) : [picture(s, w, x, k, screen)])),
    ]);
    if (!mix.sure)
      out.push(note(h('b', {}, '섞을 수 있는 가짓수가 너무 많아 모두 대어 보지 못했습니다. 더 싼 섞음이 있을 수 있습니다.'), ...(mix.byPrice && mix.least > 0 ? [' ', h('span', {}, '아무리 섞어도 이보다 싸지는 않습니다:'), ' ', file(w.money(mix.least))] : [])));
  }
  const li = (...c: Says): HTMLElement => h('li', {}, ...c);
  const sheets = [...ask.shop, ...ask.have].some((y) => y.bar.shape === 'sheet');
  const bars = [...ask.shop, ...ask.have].some((y) => y.bar.shape !== 'sheet');
  const zero = [...(bars && ask.end === 0 ? ['봉마다 못 쓰는 끝'] : []), ...(sheets && ask.edge === 0 ? ['판의 둘레에서 못 쓰는 폭'] : [])];
  const unpriced = mix.byPrice ? ask.shop.flatMap((x, i) => (x.price === null && mix.shop[i]!.some((f) => f.n) ? [i] : [])) : [];
  out.push(
    title('알아 둘 것'),
    h(
      'ul',
      { class: screen ? 'rs-why' : null },
      ...(s.foreign ? [li(h('b', {}, '표의 값은 다른 통화로 넣은 것이라 값으로 고르지 않았습니다. 견적의 통화를 되돌리거나 값을 다시 넣으십시오:'), ' ', file(s.foreign))] : []),
      ...(unpriced.length ? [li(h('b', {}, '값을 모르는 소재는 섞음에서 뺐습니다:'), h('ul', {}, ...unpriced.map((i) => li(...stuff('shop', i)))))] : []),
      ...(!mix.byPrice && ask.shop.length ? [li(h('b', {}, '값을 넣은 소재가 없어 사는 부피가 가장 적은 것으로 골랐습니다.'))] : []),
      ...(bars ? [li(h('span', {}, '봉에서는 토막 사이마다 톱날 폭 하나를 뺐습니다. 마지막 토막의 뒤가 봉의 끝이면 빼지 않습니다.'))] : []),
      ...(sheets ? [li(h('span', {}, '판은 톱이 끝에서 끝까지 지나가는 차례로만 나눴습니다. 레이저나 라우터로 따면 더 나올 수 있습니다.'))] : []),
      ...(zero.length ? [li(h('b', {}, '넣지 않아 0으로 셈한 것'), h('ul', {}, ...zero.map((t) => li(h('span', {}, t)))))] : []),
      li(h('span', {}, '재질이 같은 부품만 함께 넣으십시오. 봉의 길이와 지름의 공차, 휨, 운반비와 절단비, 재고는 보지 않습니다. 사기 전에 파는 곳의 규격을 확인하십시오.')),
    ),
  );
  return out;
}

/** 판에서 부품 j를 놓은 크기(폭 × 길이)마다의 수 */
function feet(w: MixWords, x: MixUse, j: number): Says {
  const l: { w: number; h: number; n: number }[] = [];
  for (const b of x.sheet!.blocks) {
    if (b.part !== j) continue;
    const had = l.find((y) => Math.abs(y.w - b.w) < 1e-6 && Math.abs(y.h - b.h) < 1e-6);
    if (had) had.n += b.nx * b.ny;
    else l.push({ w: b.w, h: b.h, n: b.nx * b.ny });
  }
  return l.map((y) => h('div', {}, `폭 ${w.len(y.w)} × 길이 ${w.len(y.h)}, ${fmtInt(y.n)}개`));
}
const leftOf = (w: MixWords, { left, sheet }: MixUse): string => (sheet ? `${w.len(sheet.left!.width!)} × ${w.len(sheet.left!.length)}` : w.len(left));
const svg = (tag: string, at: Record<string, string | number>, ...c: (Element | string)[]): SVGElement => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, v] of Object.entries(at)) el.setAttribute(key, String(v));
  el.append(...c);
  return el;
};

/** 이보다 많은 토막은 하나하나 그리지 않고 묶음의 둘레만 그린다 */
const DRAWN = 400;
/** 644차: 판을 위에서 본 그림(가로가 판의 길이)과 톱질의 차례 */
function sheetPicture(s: MixDone, w: MixWords, x: MixUse, { blocks, cuts }: NonNullable<MixUse['sheet']>, k: number, screen: boolean): HTMLElement[] {
  const { size, length } = barAt(s, x);
  const { edge, kerf } = s.ask;
  const wide = size[1]!;
  const mark = Math.max(wide, length) * 0.024;
  const [across, along] = [wide - 2 * edge, length - 2 * edge];
  const put = (a: number, b: number): string => `${(b + edge).toFixed(2)} ${(a + edge).toFixed(2)}`;
  const pieces: SVGElement[] = [];
  for (const b of blocks) {
    const whole = b.nx * b.ny > DRAWN;
    const [dx, dy] = whole ? [b.nx * (b.w + kerf) - kerf, b.ny * (b.h + kerf) - kerf] : [b.w, b.h];
    let path = '';
    /** 번호의 글자 높이: 토막에 들어가는 만큼 */
    const high = Math.min(mark * 1.3, dx * 0.85, dy * 0.85);
    for (let i = 0; i < (whole ? 1 : b.nx * b.ny); i++) {
      const [px, py] = [b.x + (i % b.nx) * (b.w + kerf), b.y + Math.floor(i / b.nx) * (b.h + kerf)];
      path += `M${put(px, py)}L${put(px + dx, py)}L${put(px + dx, py + dy)}L${put(px, py + dy)}Z`;
      if (high > mark * 0.3) pieces.push(svg('text', { x: (py + dy / 2 + edge).toFixed(2), y: (px + dx / 2 + edge + high * 0.35).toFixed(2), 'font-size': high.toFixed(2), 'text-anchor': 'middle', class: 'by-part' }, fmtInt(b.part + 1)));
    }
    pieces.unshift(svg('path', { d: path, class: `by-one by-mix${b.part % 4}` }));
  }
  const line = ({ way, at, from, to }: (typeof cuts)[number]): string => {
    const [here, lo, hi, u] = [w.len(at + edge), w.len(from + edge), w.len(to + edge), w.u];
    if (way === 'x') return from > 1e-6 || to < along - 1e-6 ? `폭 ${here} ${u}, 길이 ${lo} ~ ${hi} ${u}의 조각만 자름` : `폭 ${here} ${u}에서 길이 쪽으로 가로질러 자름`;
    return from > 1e-6 || to < across - 1e-6 ? `길이 ${here} ${u}, 폭 ${lo} ~ ${hi} ${u}의 조각만 자름` : `길이 ${here} ${u}에서 폭 쪽으로 가로질러 자름`;
  };
  return [
    h(
      'figure',
      { class: 'by-sheet', 'aria-label': '섞어 자르는 그림' },
      svg(
        'svg',
        { viewBox: `${-mark} ${-mark} ${length + 2 * mark} ${wide + 2 * mark}`, 'aria-hidden': 'true' },
        svg('rect', { x: 0, y: 0, width: length, height: wide, class: 'by-left' }),
        svg('g', { translate: 'no' }, ...pieces),
        ...cuts.map((c) => svg('path', { d: c.way === 'x' ? `M${put(c.at + kerf / 2, c.from)}L${put(c.at + kerf / 2, c.to)}` : `M${put(c.from, c.at + kerf / 2)}L${put(c.to, c.at + kerf / 2)}`, class: 'by-cut' })),
      ) as unknown as HTMLElement,
      h('figcaption', { class: screen ? 'ce-note' : 'sheet-note' }, h('b', { translate: 'no' }, `${k + 1}.`), ' ', h('span', {}, '위에서 본 판입니다. 가로가 판의 길이, 세로가 폭이고 수는 부품의 번호입니다. 굵은 선을 적은 차례대로 자릅니다.')),
    ),
    h(
      'ol',
      { class: 'by-steps' },
      ...cuts.map((c) => h('li', {}, h('span', {}, line(c)))),
      ...blocks.map((b) => h('li', {}, h('b', {}, `부품 ${fmtInt(b.part + 1)}`), ' ', h('span', {}, `토막으로 자름: 폭 ${w.len(b.w)} × 길이 ${w.len(b.h)} ${w.u}, 폭 쪽 ${fmtInt(b.nx)}줄, 길이 쪽 ${fmtInt(b.ny)}줄`))),
    ),
  ];
}

/** 자르는 그림: 봉을 옆에서 본 것. 토막마다 부품의 번호 */
function picture(s: MixDone, w: MixWords, x: MixUse, k: number, screen: boolean): HTMLElement {
  const L = barAt(s, x).length;
  const at = (v: number): number => Math.round((v / L) * 1e5) / 1e3;
  const cells: SVGElement[] = [];
  let from = s.ask.end;
  // 긴 토막부터 자른다
  const order = cutsOf(x).sort((a, b) => fitAt(s, x, b).len - fitAt(s, x, a).len);
  for (const j of order) {
    const { len } = fitAt(s, x, j);
    const step = len + s.ask.kerf;
    // 아주 잘게 자르면 한 덩어리로
    const fine = x.cut[j]! > 400;
    const path = fine ? `M${at(from)} 0H${at(from + step * x.cut[j]! - s.ask.kerf)}V5H${at(from)}Z` : Array.from({ length: x.cut[j]! }, (_, q) => `M${at(from + q * step)} 0H${at(from + q * step + len)}V5H${at(from + q * step)}Z`).join('');
    cells.push(svg('path', { d: path, class: `by-one by-mix${j % 4}` }));
    if (at(step) > 2.4) for (let q = 0; q < x.cut[j]!; q++) cells.push(svg('text', { x: at(from + q * step + len / 2), y: 3.5, 'font-size': 2.8, 'text-anchor': 'middle', class: 'by-no' }, fmtInt(j + 1)));
    from += step * x.cut[j]!;
  }
  return h(
    'figure',
    { class: 'by-bar', 'aria-label': '섞어 자르는 그림' },
    svg('svg', { viewBox: '0 0 100 5', 'aria-hidden': 'true' }, svg('rect', { x: 0, y: 0, width: 100, height: 5, class: 'by-left' }), svg('g', { translate: 'no' }, ...cells)) as unknown as HTMLElement,
    h('figcaption', { class: screen ? 'ce-note' : 'sheet-note' }, h('b', { translate: 'no' }, `${k + 1}.`), ' ', h('span', {}, '자르는 차례'), ' ', ...order.flatMap((j) => [h('span', { class: 'nb' }, h('span', {}, `부품 ${fmtInt(j + 1)}`), ' ', file(`${w.len(fitAt(s, x, j).len)} × ${fmtInt(x.cut[j]!)}`)), ' '])),
  );
}

/** CSV와 엑셀의 표 */
export function mixTables(s: MixDone, L: (mm: number | null | undefined) => LoadCell, money: (v: number | null) => LoadCell, kg: (mm3: number) => LoadCell, shape: (b: Bar) => string, u: string, currency: string): [string, LoadCell[][]][] {
  const { ask, mix } = s;
  const bar = (of: 'shop' | 'have', i: number): LoadCell[] => {
    const b = ask[of][i]!.bar;
    return [of === 'have' ? '가진 토막' : '살 소재', shape(b), L(b.size[0]), L(b.size[1]), L(b.length), { file: s[of][i]!.name }];
  };
  return [
    ['함께 자르는 부품', [['부품', '이름', `토막의 길이(${u})`, '개수', '토막 하나의 무게(kg)'], ...ask.parts.map((p, j): LoadCell[] => [[j + 1, 0], { file: s.names[j]! }, p.piece.shape === 'box' ? '' : L(p.piece.size.at(-1)), [p.count, 0], kg(pieceVolume(p.piece))])]],
    [
      '섞어 자르는 차례',
      [
        ['차례', '어디서', '꼴', `치수 1(${u})`, `치수 2(${u})`, `길이(${u})`, '이름', '개수', '부품', '부품의 이름', '하나에서 나오는 토막', `자르는 길이(${u})`, `남는 폭(${u})`, `남는 길이(${u})`, '남는 것', '하나의 값', '통화'],
        ...(mix.uses ?? []).flatMap((x, k) => cutsOf(x).map((j, q): LoadCell[] => [[k + 1, 0], ...bar(x.of, x.i), [x.bars, 0], [j + 1, 0], { file: s.names[j]! }, [x.cut[j]!, 0], x.sheet ? '' : L(fitAt(s, x, j).len), q ? '' : L(x.sheet?.left?.width), q ? '' : L(x.sheet ? x.sheet.left?.length : x.left), q || (x.left <= 1e-6 && !x.sheet?.left) ? '' : x.kept ? '남김' : '버림', q ? '' : x.of === 'have' ? [0, 0] : money(ask.shop[x.i]!.price), q ? '' : { file: currency }])),
      ],
    ],
    ...(mix.uses?.some((x) => x.sheet)
      ? [
          ['판의 배치', [['차례', '부품', '부품의 이름', `폭 쪽 자리(${u})`, `길이 쪽 자리(${u})`, `폭(${u})`, `길이(${u})`, '폭 쪽 줄', '길이 쪽 줄'], ...mix.uses.flatMap((x, k) => (x.sheet?.blocks ?? []).map((b): LoadCell[] => [[k + 1, 0], [b.part + 1, 0], { file: s.names[b.part]! }, L(b.x + ask.edge), L(b.y + ask.edge), L(b.w), L(b.h), [b.nx, 0], [b.ny, 0]]))]] satisfies [string, LoadCell[][]],
          ['톱질의 차례', [['차례', '톱질', '톱이 지나는 쪽', `자리(${u})`, `부터(${u})`, `까지(${u})`], ...mix.uses.flatMap((x, k) => (x.sheet?.cuts ?? []).map((c, q): LoadCell[] => [[k + 1, 0], [q + 1, 0], c.way === 'x' ? '길이' : '폭', L(c.at + ask.edge), L(c.from + ask.edge), L(c.to + ask.edge)]))]] satisfies [string, LoadCell[][]],
        ]
      : []),
    ['넣은 값', [['항목', '값', '단위'], ['톱날 폭', L(ask.kerf), { file: u }], ['봉마다 못 쓰는 끝', L(ask.end), { file: u }], ['판의 둘레에서 못 쓰는 폭', L(ask.edge), { file: u }], ...(mix.uses ? [['사는 값', money(mix.price), { file: currency }] satisfies LoadCell[], ['버리는 무게(kg)', kg(mix.waste), ''] satisfies LoadCell[], ['쓰는 소재의 무게(kg)', kg(mix.uses.reduce((n, x) => n + x.bars * volumeOf(barAt(s, x)), 0)), ''] satisfies LoadCell[]] : [])]],
  ];
}
