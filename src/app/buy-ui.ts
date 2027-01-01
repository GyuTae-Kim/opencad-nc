/**
 * 642차: 소재 고르기 — 공구 탭과 가공비 견적의 단추를 누를 때 받는 조각. 셈은 src/buy.ts, 넣은 값과 붙여 넣은 표는 buy-doc.ts, 프로그램이 깎는 범위는 span.ts.
 *
 * - 규격과 값은 비어 있고 앱이 짐작하지 않는다. 부품의 크기를 모르는 프로그램은 묻는다. 톱날 폭을 넣기 전에는 셈하지 않고, 넣지 않은 여유는 0으로 셈했다고 적는다.
 * - 살 수 있는 소재와 가진 토막은 재질마다(공구 준비표의 재질), 톱의 값은 모두에, 부품의 크기는 문서의 이름마다 이 브라우저에 기억한다. 길이는 mm로 기억한다.
 * - 표의 값은 견적의 통화로 본다. 넣을 때의 통화를 함께 기억해, 통화를 바꾸면 값으로 고르지 않고 그렇게 말한다.
 * - 화면 · 종이 · CSV · 엑셀은 같은 셈에서 나온다.
 */
import './edit.css';
import { pushAll } from '../arrays';
import { BAR_SIZES, buyOf, pieceVolume, smallest, volumeOf, type Bar, type BarShape, type Buy, type BuyAsk, type Fit, type PartShape, type Piece, type Plan, type Use } from '../buy';
import { PART_SIZES, askOf, barOf, feeds, kilos, mixAskOf, pastedRows, pieceOf, pounds, thinWall, type HaveRow, type MixRow, type PartValues, type Pasted, type SawValues, type StockRow } from './buy-doc';
import { sliced } from './compare-ui';
import { costBench, giveStock, putDensity } from './cost-ui';
import { unitLabel, type NcDoc } from './doc';
import { withExport } from './doc-late';
import { h, loadDone, loadFailed, toast, undoToast } from './dom';
import { readJson } from './faces';
import { COUNT, MINUTES, MONEY, SIZE, formOf } from './form-rows';
import { fmtInt, fmtNum, screenLanguage } from './format';
import { BUY, addPrograms, dropProgram, kitAgain, kitPrograms, kitStuff, kitStuffs, openCost, useKitStuff, type Program } from './kit-ui';
import type { LoadCell } from './load-ui';
import { mixAnswer, mixTables, type MixDone, type MixWords } from './mix-ui';
import type { InfoPanel } from './panel-info';
import { plain, saveValue } from './settings';
import { INCH, tightOf, type Span, type Tight } from './span';
import { openModal } from './url-dialog';
import { mixOf } from '../mix';

const TITLE = '소재 고르기';
const SHAPES: readonly (readonly [BarShape, string])[] = [['round', '둥근 봉'], ['hex', '육각 봉'], ['flat', '각재'], ['tube', '파이프'], ['sheet', '판재']];
const SHAPE = Object.fromEntries(SHAPES) as Record<BarShape, string>;
const SIZES: Record<BarShape, readonly string[]> = { round: ['지름'], hex: ['맞변'], flat: ['폭', '두께'], sheet: ['두께', '폭'], tube: ['바깥지름', '안지름'] };
const PARTS: readonly (readonly [PartShape, string])[] = [['box', '네모난 것'], ['round', '둥근 것'], ['tube', '속이 빈 둥근 것'], ['hex', '육각']];
const PART_NAMES: Record<PartShape, readonly string[]> = { box: ['X', 'Y', 'Z'], round: ['지름', '길이'], hex: ['맞변', '길이'], tube: ['바깥지름', '안지름', '길이'] };
const BY: readonly (readonly [StockRow['by'], string])[] = [['piece', '하나에'], ['kg', '1 kg에'], ['lb', '1 lb에']];

// ───────────────────────── 기억하는 값 ─────────────────────────

const KEY = 'opencad-nc.stock';
const FILES = 200;
/** 재질마다 기억하는 줄의 수 */
const ROWS = 2000;
/** 643차: 함께 자를 부품의 줄 수 */
const MIXED = 60;
/** 하나에서 이보다 많이 나오면 그림에 토막마다의 줄을 긋지 않는다 */
const DRAWN = 5000;
interface Rack {
  /** 값을 넣을 때의 통화 */
  currency: string;
  shop: StockRow[];
  have: HaveRow[];
}
interface Store {
  saw: SawValues;
  racks: Record<string, Rack>;
  docs: Record<string, PartValues>;
}
const num = (v: unknown, most = 1e6): number | null => (typeof v === 'number' && v >= 0 && v <= most ? v : null);
const some = (v: unknown): number | null => (typeof v === 'number' && v > 0 && v <= 1e6 ? v : null);
const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1e6 ? v : null);
const word = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 60) : '');
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(plain) : []);
const each = <T>(v: unknown, one: (v: Record<string, unknown>) => T): Record<string, T> => (plain(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (plain(x) ? [[k, one(x)]] : []))) : {});
const barIn = (v: Record<string, unknown>): Pick<StockRow, 'name' | 'shape' | 'size' | 'length'> => ({ name: word(v.name), shape: SHAPES.find(([k]) => k === v.shape)?.[0] ?? 'round', size: (Array.isArray(v.size) ? v.size : []).slice(0, 2).map(some), length: some(v.length) });
const rackIn = (v: Record<string, unknown>): Rack => ({
  currency: word(v.currency),
  shop: list(v.shop).slice(0, ROWS).map((x) => ({ ...barIn(x), price: num(x.price, 1e12), by: BY.find(([k]) => k === x.by)?.[0] ?? 'piece' })),
  have: list(v.have).slice(0, ROWS).map((x) => ({ ...barIn(x), count: whole(x.count) })),
});
const partIn = (v: Record<string, unknown>): PartValues => ({
  shape: PARTS.find(([k]) => k === v.shape)?.[0] ?? 'box',
  basis: v.basis === 'blank' ? 'blank' : 'part',
  size: (Array.isArray(v.size) ? v.size : []).slice(0, 3).map(some),
  side: num(v.side),
  top: num(v.top),
  bottom: num(v.bottom),
  hold: num(v.hold),
  grain: v.grain === 0 || v.grain === 1 || v.grain === 2 ? v.grain : null,
  count: whole(v.count),
  spare: whole(v.spare),
  ...(v.way === 'bar' ? { way: 'bar', cut: num(v.cut), rest: num(v.rest) } : {}),
  ...(Array.isArray(v.more) && v.more.length ? { more: list(v.more).slice(0, MIXED).map(mixIn) } : {}),
});
const mixIn = (v: Record<string, unknown>): MixRow => ({ name: word(v.name), shape: PARTS.find(([k]) => k === v.shape)?.[0] ?? 'round', size: (Array.isArray(v.size) ? v.size : []).slice(0, 3).map(some), grain: v.grain === 0 || v.grain === 1 || v.grain === 2 ? v.grain : null, count: whole(v.count) });
function read(): Store {
  const got = readJson<unknown>(KEY, {});
  const v = plain(got) ? got : {};
  const s = plain(v.saw) ? v.saw : {};
  return { saw: { kerf: num(s.kerf), end: num(s.end), edge: num(s.edge), keep: num(s.keep) }, racks: each(v.racks, rackIn), docs: each(v.docs, partIn) };
}

// ───────────────────────── 화면 ─────────────────────────

const file = (t: string): HTMLElement => h('span', { translate: 'no' }, t);
type Says = (Node | string)[];

/** 셈 하나에서 나온, 화면과 종이와 파일이 함께 쓰는 것 */
interface Solved {
  part: PartValues;
  saw: SawValues;
  ask: BuyAsk;
  /** 물음의 번호 → 표의 줄 */
  shop: StockRow[];
  have: HaveRow[];
  buy: Buy;
  density: number | null;
  /** 표의 통화가 견적의 통화와 다르다 */
  foreign: boolean;
}

export function startBuy(p: InfoPanel, d: NcDoc): void {
  const inch = d.nc!.units === 'inch';
  const f = inch ? INCH : 1;
  const u = unitLabel(d.scene.units);
  const digits = inch ? 3 : 2;
  const len = (mm: number): string => fmtNum(mm / f, digits);
  const shown = (mm: number | null): number | null => (mm === null ? null : Number((mm / f).toPrecision(9)));
  const back = (v: number | null): number | null => (v === null ? null : v * f);
  let store = read();
  let was = store;
  let open = true;
  let done: Solved | null = null;
  /** 643차: 섞어 자르는 답(함께 자를 부품을 넣었을 때 done 대신) */
  let mixed: MixDone | null = null;
  let turn = 0;
  const progs = (): readonly Program[] => kitPrograms(d);
  const keep = (patch: Partial<Store>): void => {
    store = { ...store, ...patch };
    saveValue(KEY, store, was, read);
    was = store;
  };
  /** 파일이 적은 소재가 있으면 그 크기로 시작한다(앞면과 뒷면 가운데 큰 것) */
  const fresh = (): PartValues => {
    const told = progs().flatMap((x) => (x.span?.stock ? [x.span.stock] : []));
    const size = told.length ? told[0]!.map((_, k) => k).map((k) => Number(told.reduce((v, s) => Math.max(v, s[k] ?? 0), 0).toFixed(6))) : [];
    return partIn({ shape: d.nc!.lathe ? (size.length > 2 ? 'tube' : 'round') : 'box', basis: size.length ? 'blank' : 'part', size, count: progs()[0]?.parts ?? null });
  };
  const part = (): PartValues => (Object.hasOwn(store.docs, d.name) ? store.docs[d.name]! : fresh());
  const setPart = (patch: Partial<PartValues>): void => {
    const now = { ...part(), ...patch };
    const { [d.name]: _, ...rest } = store.docs;
    const old = Object.entries(rest);
    keep({ docs: { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), [d.name]: now } });
  };
  const rack = (): Rack => (Object.hasOwn(store.racks, kitStuff()) ? store.racks[kitStuff()]! : { currency: '', shop: [], have: [] });
  const setRack = (patch: Partial<Rack>): void => {
    const now = { ...rack(), ...patch };
    // 처음 값을 넣을 때의 통화를 기억한다. 값을 모두 비우면 다시 정한다
    const priced = now.shop.some((x) => x.price !== null);
    keep({ racks: { ...store.racks, [kitStuff()]: { ...now, currency: priced ? now.currency || costBench().currency : '' } } });
  };
  const setSaw = (patch: Partial<SawValues>): void => keep({ saw: { ...store.saw, ...patch } });

  // ── 상자 ──
  const { num: cell, text, pick, row } = formOf(() => paint());
  const forms = { part: h('div', { class: 'pl-form' }), mix: h('div', { class: 'pl-form' }), saw: h('div', { class: 'pl-form' }), shop: h('div', { class: 'pl-form' }), have: h('div', { class: 'pl-form' }) };
  const told = h('p', { class: 'hint', role: 'status' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const button = (label: string, look: string): HTMLButtonElement => h('button', { class: look, type: 'button' }, label);
  const small = (label: string, run: () => void): HTMLButtonElement => {
    const b = button(label, 'btn small');
    b.addEventListener('click', run);
    return b;
  };
  const [give, print, csv, xlsx, no] = [button('견적에 넣기', 'tbtn primary'), button('인쇄', 'tbtn outline'), button('CSV로 저장', 'tbtn outline'), button('엑셀로 저장', 'tbtn outline'), button('닫기', 'tbtn outline')];
  const size = (label: string, name: string, mm: number | null, set: (v: number | null) => void, zero = false, holder = ''): HTMLElement => cell(label, name, shown(mm), zero ? MINUTES : SIZE, (v) => set(back(v)), holder);
  /** 고친 뒤 다시 그린 묶음에서 같은 이름의 칸으로 */
  const refocus = (box: HTMLElement, label: string): void => box.querySelector<HTMLElement>(`[aria-label="${label}"]`)?.focus({ preventScroll: true });

  function drawPart(): void {
    const v = part();
    const names = PART_NAMES[v.shape];
    const sizes = Array.from({ length: PART_SIZES[v.shape] }, (_, k) => v.size[k] ?? null);
    const box = v.shape === 'box';
    const own = v.basis === 'part';
    const bar = feeds(v);
    const redraw = (label: string) => (): void => {
      drawPart();
      paint();
      refocus(forms.part, label);
    };
    forms.part.replaceChildren(
      row(
        '부품의 꼴',
        h('span', {}, '부품의 꼴'),
        pick('부품의 꼴', v.shape, PARTS, (shape) => {
          setPart({ shape: shape as PartShape, size: [], grain: null });
          redraw('부품의 꼴')();
        }),
        pick('넣는 크기의 뜻', v.basis, [['part', '다 깎은 부품의 크기(여유를 더함)'], ['blank', '소재의 크기(여유와 물리는 몫까지 든 것)']], (basis) => {
          setPart({ basis: basis as PartValues['basis'] });
          redraw('넣는 크기의 뜻')();
        }),
      ),
      ...(box
        ? []
        : [
            row(
              '자르는 법',
              h('span', {}, '자르는 법'),
              pick('자르는 법', bar ? 'bar' : '', [['', '톱으로 토막을 냄'], ['bar', '봉을 선반에 물린 채 하나씩 잘라 떨굼']], (way) => {
                const { way: _, ...rest } = part();
                setPart(way ? { way: 'bar', cut: rest.cut ?? null, rest: rest.rest ?? null } : { ...rest, way: undefined });
                drawMix();
                drawSaw();
                redraw('자르는 법')();
              }),
            ),
          ]),
      row('부품 하나의 크기', h('span', {}, `크기(${u})`), ...names.map((name, k) => size(`부품의 ${name}`, name, sizes[k]!, (x) => setPart({ size: sizes.map((y, q) => (q === k ? x : (part().size[q] ?? y))) })))),
      ...(own
        ? [
            row(
              '깎을 여유',
              h('span', {}, `깎을 여유(${u})`),
              ...(box ? [size('옆면마다 깎을 여유', '옆면마다', v.side, (side) => setPart({ side }), true), size('윗면에서 깎을 여유', '윗면', v.top, (top) => setPart({ top }), true), size('아랫면에서 깎을 여유', '아랫면', v.bottom, (bottom) => setPart({ bottom }), true)] : [...(v.shape === 'round' ? [size('바깥면에서 깎을 여유(반지름에)', '바깥면(반지름에)', v.side, (side) => setPart({ side }), true)] : v.shape === 'tube' ? [size('바깥면과 안쪽 면에서 깎을 여유(반지름에)', '바깥면과 안쪽 면(반지름에)', v.side, (side) => setPart({ side }), true)] : []), ...(bar ? [size('앞면에서 깎을 여유', '앞면', v.top, (top) => setPart({ top }), true), size('뒷면에 남길 여유', '뒷면에 남김(둘째 물림에서 깎음)', v.bottom, (bottom) => setPart({ bottom }), true)] : [size('끝면마다 깎을 여유', '끝면마다', v.top, (top) => setPart({ top }), true)])]),
            ),
            ...(bar ? [] : [row('물리는 몫', h('span', {}, `물려서 버리는 몫(${u})`), size('토막마다 물려서 버리는 몫', box ? '바이스에 물리는 두께(Z)' : '척에 물리는 길이', v.hold, (hold) => setPart({ hold }), true))]),
          ]
        : []),
      ...(bar ? [row('봉에서 자르기', h('span', {}, `봉에서 자르기(${u})`), size('절단 폭', '절단 폭', v.cut ?? null, (cut) => setPart({ cut })), size('마지막에 물려 남는 길이', '마지막에 물려 남는 길이', v.rest ?? null, (rest) => setPart({ rest }), true))] : []),
      ...(bar ? [] : [row(
        '결의 방향',
        h('span', {}, '결의 방향'),
        pick('결의 방향', v.grain === null ? '' : String(v.grain), [['', '상관없음(돌려 놓아도 됨)'], ...(box ? names.map((n, k): [string, string] => [String(k), `소재의 길이 쪽에 부품의 ${n}`]) : [['0', '부품의 축이 소재의 길이 쪽'] satisfies [string, string]])], (x) => {
          setPart({ grain: x === '' ? null : Number(x) });
          paint();
        }),
      )]),
      row('개수', h('span', {}, '개수'), cell('만들 개수', '만들 개수', v.count, COUNT, (count) => setPart({ count })), cell('여벌로 더 만들 개수', '여벌', v.spare, COUNT, (spare) => setPart({ spare }), '0')),
      ...spans(),
      h('div', { class: 'share-actions' }, more),
    );
  }
  /** 643차: 한 봉이나 판에 섞어 자를 다른 부품 */
  function drawMix(): void {
    if (feeds(part())) return forms.mix.replaceChildren(h('p', { class: 'ce-note' }, '봉을 물린 채 하나씩 잘라 떨굴 때는 이 부품 하나만 셈합니다.'));
    const rows = (): MixRow[] => part().more ?? [];
    const setAt = (i: number, patch: Partial<MixRow>): void => setPart({ more: rows().map((r, k) => (k === i ? { ...r, ...patch } : r)) });
    const again = (label?: string): void => {
      drawMix();
      paint();
      if (label) refocus(forms.mix, label);
    };
    const add = (r: MixRow): void => {
      if (rows().length >= MIXED) return;
      setPart({ more: [...rows(), r] });
      again(`함께 자를 부품 ${fmtInt(rows().length)}의 꼴`);
    };
    const others = Object.entries(store.docs).flatMap(([name, v]) => ((x) => (name !== d.name && x && v.count ? [{ name, v, x }] : []))(pieceOf(v)));
    const from = others.length ? pick('기억한 부품에서 더하기', '', [['', '기억한 부품에서 더하기…'], ...others.map(({ name }, i): [string, string] => [String(i), name])], (i) => {
      const o = others[Number(i)];
      if (i && o) add({ name: o.name.slice(0, 60), shape: o.x.shape, size: [...o.x.size], grain: o.v.grain, count: o.v.count! + (o.v.spare ?? 0) });
    }) : null;
    for (const o of from?.options ?? []) if (o.value) o.translate = false;
    forms.mix.replaceChildren(
      ...rows().map((r, i) => {
        const says = `함께 자를 부품 ${fmtInt(i + 1)}`;
        const names = PART_NAMES[r.shape];
        return row(
          says,
          h('span', {}, `부품 ${fmtInt(i + 2)}`),
          pick(`${says}의 꼴`, r.shape, PARTS, (shape) => {
            setAt(i, { shape: shape as PartShape, size: [], grain: null });
            again(`${says}의 꼴`);
          }),
          ...names.map((name, k) => size(`${says}의 ${name}`, name, r.size[k] ?? null, (v) => setAt(i, { size: names.map((_, q) => (q === k ? v : (rows()[i]!.size[q] ?? null))) }))),
          pick(`${says}의 결의 방향`, r.grain === null ? '' : String(r.grain), [['', '결은 상관없음'], ...(r.shape === 'box' ? names.map((n, k): [string, string] => [String(k), `소재의 길이 쪽에 부품의 ${n}`]) : [['0', '부품의 축이 소재의 길이 쪽'] satisfies [string, string]])], (x) => {
            setAt(i, { grain: x === '' ? null : Number(x) });
            paint();
          }),
          cell(`${says}의 개수`, '개수', r.count, COUNT, (count) => setAt(i, { count })),
          text(`${says}의 이름`, '이름', r.name, (name) => setAt(i, { name })),
          small('빼기', () => {
            const left = rows().filter((_, k) => k !== i);
            setPart({ more: left });
            again();
            [...forms.mix.querySelectorAll<HTMLElement>('.share-actions button')].at(-1)?.focus({ preventScroll: true });
          }),
        );
      }),
      h('p', { class: 'ce-note' }, '크기가 다른 부품을 넣으면 한 봉이나 판에 섞어 자르는 차례를 찾습니다. 여기에는 깎을 여유와 물리는 몫까지 든 토막의 크기를 넣으십시오.'),
      h('div', { class: 'share-actions' }, small('함께 자를 부품 한 줄 더하기', () => add({ name: '', shape: part().shape, size: [], grain: part().grain, count: null })), from),
    );
  }
  /** 655차: 선반이 봉에서 잘라 떨구는 부품 하나. 아는 것만 적고, 칸에는 단추를 누를 때만 넣는다 */
  function parted({ bar }: Span): Says {
    if (!bar) return [];
    const br = (...c: Says): HTMLElement => h('div', {}, ...c);
    if (bar === 'many') return [br(h('span', {}, '여러 자리에서 잘라 떨궈, 부품 하나의 길이를 말할 수 없습니다.'))];
    const { cut, length, front } = bar;
    const told: [string, number | null][] = [['날의 폭', cut], ['다 깎은 앞면에서 잘라 낸 뒷면까지', length], ['앞면에서 깎는 살', front]];
    return [
      br(
        h('span', {}, `${fmtInt(bar.line + 1)}번째 줄에서 부품을 잘라 떨굽니다.`),
        ...told.filter(([, v]) => v !== null).flatMap(([t, v], k): Says => [k ? ', ' : ' ', h('span', {}, t), ' ', file(`${len(v!)} ${u}`)]),
        ...(cut === null ? [' ', h('span', {}, '날의 폭을 모릅니다. 깎기 탭의 선반 공구에 폭을 넣고 다시 여십시오.')] : length === null ? [' ', h('span', {}, '앞면을 축까지 깎는 길이 없어 부품의 길이를 모릅니다.')] : []),
        ' ',
        ...(cut === null && length === null
          ? []
          : [
              small('잘라 떨구는 값으로 채우기', () => {
                const tidy = (v: number | null): number | null => (v === null ? null : Number(v.toFixed(6)));
                const v = part();
                const shape = bar.outer === null ? (v.shape === 'box' ? 'round' : v.shape) : bar.inner ? 'tube' : 'round';
                const old = shape === v.shape ? v.size : [];
                const whole = bar.outer !== null;
                const long = length === null ? (old[PART_SIZES[shape] - 1] ?? null) : tidy(length + (whole ? (front ?? 0) : 0));
                const cross = whole ? [tidy(bar.outer), ...(bar.inner ? [tidy(bar.inner)] : [])] : Array.from({ length: PART_SIZES[shape] - 1 }, (_, k) => old[k] ?? null);
                setPart({ shape, way: 'bar', basis: whole ? 'blank' : 'part', size: [...cross, long], cut: tidy(cut), rest: v.rest ?? null, ...(whole ? {} : { hold: null }) });
                drawPart();
                drawMix();
                drawSaw();
                paint();
                refocus(forms.part, '마지막에 물려 남는 길이');
              }),
            ]),
      ),
    ];
  }
  /** 프로그램마다의 깎는 범위 */
  function spans(): HTMLElement[] {
    const all = progs();
    const at = (x: Program): Says => {
      const s = x.span;
      if (!s) return [h('span', {}, '깎는 범위를 모릅니다(깎는 이동이 없거나 기울인 면이 있음).')];
      const [a, b, c] = s.size;
      return [
        ...(s.lathe ? [h('span', {}, '깎는 지름은 많아야'), ' ', file(`ø${len(a!)}`), ', ', h('span', {}, '깎는 길이'), ' ', file(`${len(b!)} ${u}`)] : [h('span', {}, '공구 가운데가 가는 범위'), ' ', file(`X ${len(a!)} · Y ${len(b!)}`), ', ', h('span', {}, '옆으로 깎는 가장 높은 데에서 가장 깊은 데까지'), ' ', file(`${len(c!)} ${u}`)]),
        ...(s.stock ? [', ', h('span', {}, '파일이 적은 소재'), ' ', file(s.stock.map(len).join(' × '))] : []),
        ...parted(s),
      ];
    };
    return [
      h(
        'ul',
        { class: 'rs-why' },
        ...all.map((x, i) =>
          h('li', {}, h('b', { translate: 'no' }, x.name), ': ', ...at(x), ...(i ? [' ', small('빼기', () => {
            dropProgram(d, x);
            kitAgain(d);
            drawPart();
            paint();
            more.focus({ preventScroll: true });
          })] : [])),
        ),
      ),
      h('p', { class: 'ce-note' }, '다 깎은 부품의 크기는 프로그램만 봐서는 알 수 없어 도면의 크기를 넣어야 합니다. 앞면과 뒷면의 프로그램이 따로면 함께 더하십시오. 넣은 크기가 어느 프로그램에든 모자라면 알립니다.'),
    ];
  }
  function drawSaw(): void {
    const { kerf, end, edge, keep: left } = store.saw;
    const least = size('남겨 둘 토막의 가장 짧은 길이', '이보다 짧은 토막은 버림', left, (v) => setSaw({ keep: v }), true);
    if (feeds(part())) return forms.saw.replaceChildren(row('톱', h('span', {}, `자르기(${u})`), least), h('p', { class: 'ce-note' }, '봉마다 부품의 수는 마지막에 물려 남는 길이를 뺀 나머지를 부품 하나의 길이와 절단 폭을 더한 값으로 나눈 것입니다. 마지막 부품에도 절단 폭이 듭니다. 톱날 폭과 봉마다 못 쓰는 끝은 쓰지 않습니다. 「이보다 짧은 토막은 버림」을 비우면 물리고도 하나를 더 낼 수 없는 토막을 버리는 것으로 셉니다.'));
    forms.saw.replaceChildren(
      row('톱', h('span', {}, `자르기(${u})`), size('톱날 폭', '톱날 폭', kerf, (v) => setSaw({ kerf: v }), true), size('봉마다 못 쓰는 끝', '봉마다 못 쓰는 끝', end, (v) => setSaw({ end: v }), true, '0'), size('판의 둘레에서 못 쓰는 폭', '판의 둘레에서 못 쓰는 폭', edge, (v) => setSaw({ edge: v }), true, '0'), least),
      h('p', { class: 'ce-note' }, '봉을 척에 물린 채 하나씩 잘라 떨구면 「자르는 법」에서 그것을 고르십시오. 「이보다 짧은 토막은 버림」을 비우면 이 부품을 하나 더 낼 수 없는 토막을 버리는 것으로 셉니다.'),
    );
  }

  let shopOpen = true;
  const paste = h('textarea', { class: 'num-input pw-table by-paste', rows: 4, 'aria-label': '붙여 넣을 소재 표(꼴, 크기, 길이, 값, 이름)', spellcheck: 'false' });
  const bad = h('div', { class: 'by-bad' });
  const lines = <T extends StockRow | HaveRow>(x: T, says: string, set: (patch: Partial<T>) => void, redraw: () => void): HTMLElement[] => [
    pick(`${says}의 꼴`, x.shape, SHAPES, (shape) => {
      set({ shape: shape as BarShape, size: [] } as unknown as Partial<T>);
      redraw();
    }),
    ...SIZES[x.shape].map((name, k) => size(`${says}의 ${name}`, name, x.size[k] ?? null, (v) => set({ size: Array.from({ length: BAR_SIZES[x.shape] }, (_, q) => (q === k ? v : (now(x)?.size[q] ?? null))) } as unknown as Partial<T>))),
    size(`${says}의 길이`, '길이', x.length, (length) => set({ length } as Partial<T>)),
  ];
  /** 고친 뒤의 같은 줄(칸은 처음 그린 값을 쥐고 있다) */
  const now = (x: StockRow | HaveRow): StockRow | HaveRow | undefined => live.get(x);
  const live = new Map<StockRow | HaveRow, StockRow | HaveRow>();
  function drawRacks(): void {
    live.clear();
    const { shop, have } = rack();
    const setAt = <T extends StockRow | HaveRow>(key: 'shop' | 'have', i: number, first: T) => (patch: Partial<T>): void => {
      const next = { ...(rack()[key][i] as T), ...patch };
      live.set(first, next);
      setRack({ [key]: (rack()[key] as T[]).map((y, k) => (k === i ? next : y)) } as unknown as Partial<Rack>);
    };
    for (const x of [...shop, ...have]) live.set(x, x);
    const drop = (key: 'shop' | 'have', i: number, box: HTMLElement): HTMLButtonElement =>
      small('빼기', () => {
        setRack({ [key]: rack()[key].filter((_, k) => k !== i) } as unknown as Partial<Rack>);
        drawRacks();
        paint();
        [...box.querySelectorAll<HTMLElement>('.share-actions button')].at(-1)?.focus({ preventScroll: true });
      });
    const shopRows = shop.map((x, i) => {
      const says = `살 소재 ${fmtInt(i + 1)}`;
      const set = setAt('shop', i, x);
      return row(says, h('span', {}, says), ...lines(x, says, set, () => {
        drawRacks();
        paint();
        refocus(forms.shop, `${says}의 꼴`);
      }), cell(`${says}의 값`, '파는 값', x.price, MONEY, (price) => set({ price })), pick(`${says}의 값의 단위`, x.by, BY, (by) => {
        set({ by: by as StockRow['by'] });
        paint();
      }), text(`${says}의 이름`, '이름', x.name, (name) => set({ name })), drop('shop', i, forms.shop));
    });
    const box = h('details', { class: 'ga-more', open: shopOpen }, h('summary', {}, h('span', {}, `살 수 있는 소재 ${fmtInt(shop.length)}개`)), ...shopRows);
    box.addEventListener('toggle', () => (shopOpen = box.open));
    const blank = { name: '', shape: part().shape === 'box' ? 'flat' : part().shape === 'tube' ? 'tube' : 'round', size: [], length: null } as const;
    const add = (key: 'shop' | 'have', x: StockRow | HaveRow): void => {
      if (rack()[key].length >= ROWS) return;
      setRack({ [key]: [...rack()[key], x] } as unknown as Partial<Rack>);
      shopOpen = true;
      drawRacks();
      paint();
      [...forms[key].querySelectorAll('.pl-row')].at(-1)?.querySelector<HTMLElement>('select')?.focus({ preventScroll: true });
    };
    const stuffs = kitStuffs();
    const stuff = pick('재질', kitStuff(), stuffs.map((n) => [n, n]), (name) => {
      useKitStuff(name);
      kitAgain(d);
      drawRacks();
      paint();
      refocus(forms.shop, '재질');
    });
    for (const o of stuff.options) o.translate = false;
    forms.shop.replaceChildren(
      row('재질', h('span', {}, '재질'), stuffs.length > 1 ? stuff : null, cell('비중(g/cm³)', '비중(g/cm³)', costBench().density, SIZE, (v) => putDensity(v, inch))),
      h('p', { class: 'ce-note' }, h('span', {}, '살 수 있는 소재와 가진 토막은 지금 고른 재질의 것으로 기억합니다:'), ' ', file(kitStuff()), ' ', h('span', {}, '비중을 넣으면 무게를 함께 적고, 무게로 파는 소재의 값도 셈합니다.')),
      ...(shop.length ? [box] : []),
      h('div', { class: 'share-actions' }, small('살 소재 한 줄 더하기', () => add('shop', { ...blank, size: [], price: null, by: 'piece' }))),
      h('p', { class: 'ce-note' }, `카탈로그의 표를 붙여 넣어도 됩니다. 한 줄에 소재 하나씩, 꼴 · 크기 · 길이 · 값 · 이름의 차례로 적으십시오. 단위를 적지 않은 수는 ${u}입니다.`),
      row('붙여 넣을 표', h('span', {}, '붙여 넣을 표'), h('span', { class: 'pw-wide' }, paste)),
      h('div', { class: 'share-actions' }, small('살 소재로 더하기', () => take(false)), small('가진 토막으로 더하기', () => take(true))),
      bad,
    );
    forms.have.replaceChildren(
      ...have.map((x, i) => {
        const says = `가진 토막 ${fmtInt(i + 1)}`;
        const set = setAt('have', i, x);
        return row(says, h('span', {}, says), ...lines(x, says, set, () => {
          drawRacks();
          paint();
          refocus(forms.have, `${says}의 꼴`);
        }), cell(`${says}의 수`, '수', x.count, COUNT, (count) => set({ count })), text(`${says}의 이름`, '이름', x.name, (name) => set({ name })), drop('have', i, forms.have));
      }),
      h('p', { class: 'ce-note' }, '가진 토막은 값을 0으로 보고 먼저 씁니다. 붙여 넣을 때는 값 대신 가진 수를 적으십시오.'),
      h('div', { class: 'share-actions' }, small('가진 토막 한 줄 더하기', () => add('have', { ...blank, size: [], count: 1 }))),
    );
  }
  /** 붙여 넣은 표를 더한다. 읽지 못한 줄은 칸에 남긴다 */
  function take(own: boolean): void {
    const got: Pasted = pastedRows(paste.value, inch, screenLanguage() === 'de', own);
    const rows = own ? got.have : got.shop;
    const key = own ? 'have' : 'shop';
    const old = rack();
    if (!rows.length && !got.bad.length) return toast('붙여 넣은 표에 소재가 없습니다.', 'error');
    const room = ROWS - old[key].length;
    if (rows.length > room) return toast(`한 재질에 ${fmtInt(ROWS)}줄까지 기억합니다. 쓰지 않는 줄을 빼거나 재질을 나누십시오.`, 'error', 8000);
    if (rows.length) {
      setRack({ [key]: [...old[key], ...rows] } as unknown as Partial<Rack>);
      undoToast([h('span', {}, `소재 ${fmtInt(rows.length)}줄을 더했습니다.`)], () => {
        keep({ racks: { ...store.racks, [kitStuff()]: old } });
        if (!open) return;
        drawRacks();
        paint();
      });
    }
    const all = paste.value.split(/\r?\n/);
    paste.value = got.bad.map((x) => all[x.at - 1]).join('\n');
    bad.replaceChildren(...(got.bad.length ? [h('p', { class: 'ud-error' }, `읽지 못한 줄 ${fmtInt(got.bad.length)}개를 칸에 남겼습니다. 고쳐서 다시 더하십시오.`), h('ul', { class: 'rs-why' }, ...got.bad.slice(0, 20).map((x) => h('li', {}, h('code', { translate: 'no' }, x.text), ' ', h('span', {}, x.why))))] : []));
    drawRacks();
    paint();
    paste.focus({ preventScroll: true });
  }
  function draw(): void {
    drawPart();
    drawMix();
    drawSaw();
    drawRacks();
    paint();
  }

  // ── 셈 ──
  /** 셈하지 못하는 까닭(없으면 빈 줄) */
  function lacking(v: PartValues): string[] {
    const names = PART_NAMES[v.shape];
    return [...names.flatMap((n, k) => ((v.size[k] ?? null) === null ? [`부품의 ${n}`] : [])), ...(thinWall(v.shape, v.size) ? ['바깥지름보다 작은 안지름'] : []), ...(feeds(v) ? [] : (v.more ?? [])).flatMap((r, i) => (!r.count || PART_NAMES[r.shape].some((_, k) => (r.size[k] ?? null) === null) || thinWall(r.shape, r.size) ? [`함께 자를 부품 ${fmtInt(i + 1)}의 크기와 개수`] : [])), ...(v.count === null ? ['만들 개수'] : []), ...(feeds(v) ? [...((v.cut ?? null) === null ? ['절단 폭'] : []), ...((v.rest ?? null) === null ? ['마지막에 물려 남는 길이'] : [])] : store.saw.kerf === null ? ['톱날 폭'] : []), ...(rack().shop.some(barOf) || rack().have.some((x) => barOf(x) && x.count) ? [] : ['살 수 있는 소재나 가진 토막'])];
  }
  function paint(): void {
    const mine = ++turn;
    done = mixed = null;
    for (const b of [give, print, csv, xlsx]) b.disabled = true;
    const v = part();
    const lacks = lacking(v);
    if (box?.querySelector('[aria-invalid="true"]')) {
      told.textContent = '받지 않는 값이 든 칸이 있습니다. 고치면 다시 셈합니다.';
      return out.replaceChildren();
    }
    if (lacks.length) {
      told.replaceChildren(h('span', {}, '넣지 않은 값'), ': ', ...lacks.flatMap((t, k) => [...(k ? [', '] : []), h('span', {}, t)]));
      return out.replaceChildren(...lean(v));
    }
    const bench = costBench();
    const { shop, have, currency } = rack();
    const foreign = !!currency && currency !== bench.currency;
    const q = askOf(v, store.saw, foreign ? shop.map((x) => ({ ...x, price: null })) : shop, have, bench.density, volumeOf)!;
    told.textContent = '셈하는 중입니다.';
    const m = v.more?.length ? mixAskOf(v, store.saw, foreign ? shop.map((x) => ({ ...x, price: null })) : shop, have, bench.density, volumeOf) : null;
    if (m) {
      void sliced(mixOf(m.ask), () => open && mine === turn).then(
        (mix) => {
          if (!mix || !open || mine !== turn) return;
          mixed = { ask: m.ask, mix, names: ['', ...v.more!.map((r) => r.name)], shop: m.shop.map((i) => shop[i]!), have: m.have.map((i) => have[i]!), density: bench.density, foreign: foreign ? currency : '' };
          mixed.names[0] = d.name;
          told.textContent = '';
          for (const b of [print, csv, xlsx]) b.disabled = false;
          give.disabled = mix.price === null || !mix.byPrice || !mix.uses;
          out.replaceChildren(...lean(v), ...mixAnswer(mixed, mixWords(), true));
        },
        (e: unknown) => {
          console.error(e);
          if (open && mine === turn) told.textContent = '셈하지 못했습니다.';
        },
      );
      return;
    }
    void sliced(buyOf(q.ask), () => open && mine === turn).then(
      (buy) => {
        if (!buy || !open || mine !== turn) return;
        done = { part: v, saw: store.saw, ask: q.ask, shop: q.shop.map((i) => shop[i]!), have: q.have.map((i) => have[i]!), buy, density: bench.density, foreign };
        told.textContent = '';
        for (const b of [print, csv, xlsx]) b.disabled = false;
        give.disabled = !buy.best || buy.best.price === null || !buy.byPrice;
        out.replaceChildren(...lean(v), ...answer(done, true));
      },
      (e: unknown) => {
        console.error(e);
        if (open && mine === turn) told.textContent = '셈하지 못했습니다.';
      },
    );
  }

  // ───────────────────────── 답 ─────────────────────────

  const piece = (v: PartValues): string => {
    const x = pieceOf(v)!;
    return pieceText(x);
  };
  /** 643차: 속이 빈 것은 바깥지름 / 안지름 */
  const pieceText = (x: Piece): string => (x.shape === 'box' ? x.size.map(len).join(' × ') : x.shape === 'tube' ? `ø${len(x.size[0]!)} / ø${len(x.size[1]!)} × ${len(x.size[2]!)}` : `${x.shape === 'round' ? 'ø' : ''}${len(x.size[0]!)} × ${len(x.size[1]!)}`);
  const barText = (b: Bar): string => b.shape === 'tube' ? `ø${len(b.size[0]!)} / ø${len(b.size[1]!)} × ${len(b.length)}` : `${b.shape === 'round' ? 'ø' : ''}${[...b.size, b.length].map(len).join(' × ')}`;
  /** 토막의 크기와, 프로그램에 견줘 작은 데 */
  function lean(v: PartValues): HTMLElement[] {
    const x = pieceOf(v);
    if (!x) return [];
    const s = smallest(x, feeds(v) ? 0 : v.grain === null ? null : v.shape === 'box' ? v.grain : 0);
    // 봉을 물린 채 자르면 절단 바이트가 부품의 뒷면을 지나 제 폭만큼 더 간다
    const bar = feeds(v) ? { ...x, size: x.size.map((q, k) => (k === x.size.length - 1 ? q + (v.cut ?? 0) : q)) } : null;
    const says: Record<Tight['what'], (t: Tight) => Says> = {
      deep: (t) => [h('span', {}, `옆으로 깎는 가장 높은 데에서 가장 깊은 데까지 ${len(t.need)} ${u}인데 토막의 두께는 ${len(t.have)} ${u}입니다. 뚫고 지나가는 몫이면 괜찮습니다.`)],
      long: (t) => [h('span', {}, bar ? `Z 쪽으로 깎는 길이는 ${len(t.need)} ${u}인데 부품 하나의 길이와 절단 폭을 더하면 ${len(t.have)} ${u}입니다.` : `Z 쪽으로 깎는 길이는 ${len(t.need)} ${u}인데 토막의 길이는 ${len(t.have)} ${u}입니다.`)],
      holes: (t) => [h('span', {}, `구멍의 자리가 ${'XYZ'[t.axis]} 쪽으로 ${len(t.need)} ${u} 벌어져 있는데 토막은 ${len(t.have)} ${u}입니다.`)],
      stock: (t) => [h('span', {}, `파일이 적은 소재는 ${'XYZ'[t.axis]} 쪽이 ${len(t.need)} ${u}인데 토막은 ${len(t.have)} ${u}입니다.`)],
    };
    const tight = progs().flatMap((y) => (y.span ? tightOf(bar ?? x, y.span).map((t) => ({ y, t })) : []));
    return [
      h('p', {}, h('b', {}, '토막 하나'), ' ', file(`${piece(v)} ${u}`), ' — ', h('span', {}, '들어가는 가장 작은 소재'), ': ', ...([['둥근 봉', `ø${len(s.round[0])}`], ['육각 봉', len(s.hex[0])], ['각재', `${len(s.flat[0])} × ${len(s.flat[1])}`], ['판의 두께', len(s.sheet)], ...(s.tube ? [['파이프', `ø${len(s.tube[0])} / ø${len(s.tube[1])}`] as const] : [])] as const).flatMap(([n, t], k) => [...(k ? [' · '] : []), h('span', {}, n), ' ', file(t)])),
      ...(tight.length ? [h('p', { class: 'ud-error' }, h('b', {}, '토막이 프로그램에 견줘 작습니다.')), h('ul', { class: 'rs-why' }, ...tight.map(({ y, t }) => h('li', {}, ...(progs().length > 1 ? [file(y.name), ': '] : []), ...says[t.what](t))))] : []),
    ];
  }
  const mixWords = (): MixWords => ({ u, len, money: costBench().money, weigh: (v) => weigh({ density: costBench().density }, v), shape: (b) => SHAPE[b.shape], bar: barText, piece: pieceText, whyNot });
  const stuffName = (s: Solved, of: 'shop' | 'have', i: number): Says => {
    const x = s[of][i]!;
    return [...(of === 'have' ? [h('b', {}, '가진 토막'), ' '] : []), h('span', {}, SHAPE[x.shape]), ' ', file(barText(s.ask[of][i]!.bar)), ...(x.name ? [' ', file(x.name)] : [])];
  };
  const weigh = (s: Pick<Solved, 'density'>, mm3: number): string => {
    const kg = kilos(mm3, s.density!);
    return inch ? `${fmtNum(pounds(kg), 2)} lb` : `${fmtNum(kg, 2)} kg`;
  };
  const share = (a: number, b: number): string => `${fmtNum(b > 0 ? (a / b) * 100 : 0, 1)}%`;
  /** 버리는 것: 비중을 알면 무게와 몫, 모르면 몫만 */
  const waste = (s: Solved, x: Plan): string => [...(s.density === null ? [] : [weigh(s, x.waste)]), share(x.waste, x.used)].join(' · ');
  /** 어느 쪽을 길이로 놓았나 */
  const laid = (s: Solved, fit: Fit, bar: Bar): string => {
    if (s.part.shape === 'box') return bar.shape === 'sheet' ? `판의 두께 쪽에 부품의 ${'XYZ'[fit.axis]}` : `소재의 길이 쪽에 부품의 ${'XYZ'[fit.axis]}`;
    return bar.shape === 'sheet' ? (fit.axis ? '부품의 축이 판에 누움' : '부품의 축이 판의 두께 쪽') : fit.axis ? '부품의 축이 소재를 가로지름' : '부품의 축이 소재의 길이 쪽';
  };
  const leftText = (x: Use): string => (x.left ? (x.left.width === null ? len(x.left.length) : `${len(x.left.width)} × ${len(x.left.length)}`) : '');
  const fitAt = (s: Solved, x: Use): Fit => s.buy[x.of][x.i]!;
  const barAt = (s: Solved, x: Use): Bar => s.ask[x.of][x.i]!.bar;

  function answer(s: Solved, screen: boolean): HTMLElement[] {
    const { buy, ask } = s;
    const bench = costBench();
    const title = (t: string): HTMLElement => (screen ? h('h3', { class: 'ce-head' }, t) : h('h2', {}, t));
    const note = (...c: Says): HTMLElement => h('p', { class: screen ? 'ce-note' : 'sheet-note' }, ...c);
    const wrap = (t: HTMLElement): HTMLElement => h('div', { class: screen ? 'table-wrap' : null }, t);
    const n = (...c: Says): HTMLElement => h('td', { class: 'num' }, ...c);
    const look = screen ? 'grid ce-table' : null;
    const head = (...l: (string | [string])[]): HTMLElement => h('thead', {}, h('tr', {}, ...l.map((t) => (typeof t === 'string' ? h('th', {}, t) : h('th', { class: 'num' }, t[0])))));
    const { best } = buy;
    const parts = s.part.count!;
    const spare = ask.count - parts;
    const out: HTMLElement[] = [];
    if (!best) pushAll(out, [h('p', { class: screen ? 'ud-error' : null }, h('b', {}, '이 토막이 나오는 소재가 표에 없습니다.')), ...(buy.own ? [note(`가진 토막에서 ${fmtInt(buy.own)}개만 나옵니다.`)] : [])]);
    else {
      const bought = best.buy.reduce((a, b) => a + b, 0);
      pushAll(out, [
        title('살 것과 자르는 차례'),
        h(
          'ul',
          { class: screen ? 'rs-why' : null },
          ...(bought ? best.buy.flatMap((c, i) => (c ? [h('li', {}, h('b', {}, `${fmtInt(c)}개 삼`), ' ', ...stuffName(s, 'shop', i))] : [])) : [h('li', {}, h('b', {}, '가진 토막만으로 모두 나옵니다. 살 것이 없습니다.'))]),
          ...(bought && buy.byPrice && best.price !== null ? [h('li', {}, h('span', {}, '사는 값'), ' ', h('b', { translate: 'no' }, bench.money(best.price)), ' — ', h('span', {}, '부품 하나에'), ' ', file(bench.money(best.price / parts)), ...(spare ? [' ', h('span', {}, `(여벌 ${fmtInt(spare)}개의 몫까지)`)] : []))] : []),
          h('li', {}, h('span', {}, '버리는 몫(톱밥 · 끝 · 자투리 · 토막보다 굵은 만큼)'), ' ', file(waste(s, best)), ...(best.kept > 0 && s.density !== null ? [', ', h('span', {}, '남겨 둘 토막'), ' ', file(weigh(s, best.kept))] : [])),
        ),
        wrap(
          h(
            'table',
            { class: look, 'aria-label': '자르는 차례' },
            head(['차례'], '소재', ['개수'], ['하나에서 나오는 토막'], [`자르는 길이(${u})`], [`남는 것(${u})`], '놓는 방향'),
            h('tbody', {}, ...best.uses.map((x, k) => h('tr', {}, n(file(fmtInt(k + 1))), h('td', { class: 'wrap by-what' }, ...stuffName(s, x.of, x.i)), n(file(fmtInt(x.bars))), n(file(fmtInt(x.cut)), ...(x.cut < fitAt(s, x).n ? [' ', h('span', { class: 'ce-note' }, `(${fmtInt(fitAt(s, x).n)}개까지 나옴)`)] : [])), n(x.nest ? '—' : file(len(fitAt(s, x).len))), n(...(x.left ? [file(leftText(x)), ' ', h('span', {}, x.kept ? '남김' : '버림')] : ['—'])), h('td', { class: 'wrap by-what' }, h('span', {}, laid(s, fitAt(s, x), barAt(s, x))))))),
          ),
        ),
        ...best.uses.flatMap((x, k) => picture(s, x, k, screen)),
      ]);
      if (!buy.sure) out.push(note(h('b', {}, '섞을 수 있는 가짓수가 너무 많아 모두 대어 보지 못했습니다. 더 싼 섞음이 있을 수 있습니다.'), ...(buy.byPrice ? [' ', h('span', {}, '아무리 섞어도 이보다 싸지는 않습니다:'), ' ', file(bench.money(buy.least))] : [])));
    }

    // ── 하나씩 견주기 ──
    const order = buy.alone.flatMap((x, i) => (x ? [{ x, i }] : [])).sort((a, b) => (a.x.price ?? Infinity) - (b.x.price ?? Infinity) || a.x.used - b.x.used || a.i - b.i);
    if (order.length)
      out.push(
        title('한 가지만 사면'),
        wrap(
          h(
            'table',
            { class: look, 'aria-label': '한 가지만 살 때' },
            head('소재', ['하나에서 나오는 토막'], ['사는 수'], ['사는 값'], ['부품 하나에'], ['버리는 몫']),
            h('tbody', {}, ...order.map(({ x, i }) => h('tr', {}, h('td', { class: 'wrap by-what' }, ...stuffName(s, 'shop', i)), n(file(fmtInt(buy.shop[i]!.n))), n(file(fmtInt(x.buy[i]!))), n(x.price === null ? h('span', {}, '값을 모름') : file(bench.money(x.price))), n(x.price === null ? '—' : file(bench.money(x.price / parts))), n(file(waste(s, x)))))),
          ),
        ),
      );
    const none = [...ask.have.map((_, i) => ['have', i] as const), ...ask.shop.map((_, i) => ['shop', i] as const)].filter(([of, i]) => !buy[of][i]!.n);
    if (none.length) out.push(title('토막이 나오지 않는 소재'), h('ul', { class: screen ? 'rs-why' : null }, ...none.map(([of, i]) => h('li', {}, ...stuffName(s, of, i), ': ', h('span', {}, whyNot(buy[of][i]!, ask[of][i]!.bar))))));

    // ── 알아 둘 것 ──
    const v = s.part;
    const bar = feeds(v);
    const zero = [...(v.basis === 'part' ? [...(v.shape !== 'hex' && v.side === null ? [v.shape === 'box' ? '옆면마다 깎을 여유' : v.shape === 'tube' ? '바깥면과 안쪽 면에서 깎을 여유(반지름에)' : '바깥면에서 깎을 여유(반지름에)'] : []), ...(v.shape === 'box' ? [...(v.top === null ? ['윗면에서 깎을 여유'] : []), ...(v.bottom === null ? ['아랫면에서 깎을 여유'] : [])] : bar ? [...(v.top === null ? ['앞면에서 깎을 여유'] : []), ...(v.bottom === null ? ['뒷면에 남길 여유'] : [])] : v.top === null ? ['끝면마다 깎을 여유'] : []), ...(v.hold === null && !bar ? ['토막마다 물려서 버리는 몫'] : [])] : []), ...(!bar && s.saw.end === null && ask.shop.concat(ask.have as never[]).some((x) => x.bar.shape !== 'sheet') ? ['봉마다 못 쓰는 끝'] : []), ...(!bar && s.saw.edge === null && ask.shop.concat(ask.have as never[]).some((x) => x.bar.shape === 'sheet') ? ['판의 둘레에서 못 쓰는 폭'] : [])];
    const unpriced = buy.shop.flatMap((x, i) => (x.n && ask.shop[i]!.price === null ? [i] : []));
    const loose = [...new Set((best?.uses ?? []).filter((x) => x.nest && !fitAt(s, x).sure).map((x) => fitAt(s, x)))];
    const sheets = (best?.uses ?? []).some((x) => x.nest);
    const li = (...c: Says): HTMLElement => h('li', {}, ...c);
    out.push(
      title('알아 둘 것'),
      h(
        'ul',
        { class: screen ? 'rs-why' : null },
        ...(zero.length ? [li(h('b', {}, '넣지 않아 0으로 셈한 것'), ': ', ...zero.flatMap((t, k) => [...(k ? [', '] : []), h('span', {}, t)]))] : []),
        ...(s.foreign ? [li(h('b', {}, '표의 값은 다른 통화로 넣은 것이라 값으로 고르지 않았습니다. 견적의 통화를 되돌리거나 값을 다시 넣으십시오:'), ' ', file(rack().currency))] : []),
        ...(!s.foreign && unpriced.length && buy.byPrice ? [li(h('b', {}, '값을 모르는 소재는 섞음에서 뺐습니다:'), ' ', ...unpriced.flatMap((i, k) => [...(k ? [', '] : []), ...stuffName(s, 'shop', i)]))] : []),
        ...(s.density === null && s.shop.some((x) => x.price !== null && x.by !== 'piece') ? [li(h('b', {}, '무게로 파는 소재의 값은 비중을 넣어야 셈합니다.'))] : []),
        ...(!buy.byPrice && ask.shop.length ? [li(h('b', {}, '값을 넣은 소재가 없어 사는 부피가 가장 적은 것으로 골랐습니다.'))] : []),
        ...loose.map((x) => li(h('b', {}, `판 하나에서 ${fmtInt(x.n)}개가 가장 많은 수인지는 모릅니다. 자리가 너무 많아 모두 대어 보지 못했습니다. 아무리 놓아도 ${fmtInt(x.most)}개를 넘지 못합니다.`))),
        ...(bar ? [li(h('span', {}, '봉마다 마지막에 물려 남는 길이를 뺐고, 마지막 부품에도 절단 폭을 셌습니다. 남는 것의 길이에는 척에 물렸던 데가 들어 있습니다.')), li(h('span', {}, '봉이 주축의 구멍을 지나는지, 척에서 나온 길이에서 휘거나 떠는지는 보지 않습니다.'))] : []),
        ...(!bar && (best?.uses ?? []).some((x) => !x.nest) ? [li(h('span', {}, '봉에서는 토막 사이마다 톱날 폭 하나를 뺐습니다. 마지막 토막의 뒤가 봉의 끝이면 빼지 않습니다.'))] : []),
        ...(sheets ? [li(h('span', {}, '판은 톱이 끝에서 끝까지 지나가는 차례로만 나눴습니다. 레이저나 라우터로 따면 더 나올 수 있습니다.'))] : []),
        ...(buy.own ? [li(h('span', {}, `가진 토막에서 ${fmtInt(buy.own)}개가 나옵니다. 가진 토막의 값은 0으로 봤습니다.`))] : []),
        li(h('span', {}, '봉의 길이와 지름의 공차, 휨, 운반비와 절단비, 재고는 보지 않습니다. 사기 전에 파는 곳의 규격을 확인하십시오.')),
      ),
    );
    return out;
  }
  function whyNot(x: Fit, bar: Bar): string {
    const { what, by } = x.lack!;
    const more = by === null ? '' : `${len(by)} ${u}`;
    if (what === 'length') return `길이가 ${more} 모자랍니다.`;
    if (what === 'thick') return `두께가 ${more} 모자랍니다.`;
    if (what === 'chuck') return '판은 척에 물려 하나씩 잘라 떨굴 수 없습니다.';
    if (what === 'solid') return '속이 빈 소재라 속이 찬 토막은 나오지 않습니다.';
    if (what === 'bore') return `파이프의 안지름이 ${more} 큽니다.`;
    if (what === 'plane') return '판의 폭이나 길이가 모자랍니다.';
    return bar.shape === 'round' || bar.shape === 'tube' ? `지름이 ${more} 모자랍니다.` : bar.shape === 'hex' ? `맞변이 ${more} 모자랍니다.` : '폭이나 두께가 모자랍니다.';
  }

  // ── 그림 ──
  const svg = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, q] of Object.entries(at)) el.setAttribute(k, String(q));
    el.append(...c);
    return el;
  };
  /** 자르는 그림: 봉은 옆에서, 판은 위에서 본 것. 흐린 데는 남거나 버리는 것 */
  function picture(s: Solved, x: Use, k: number, screen: boolean): HTMLElement[] {
    const bar = barAt(s, x);
    const cap = (...c: Says): HTMLElement => h('figcaption', { class: screen ? 'ce-note' : 'sheet-note' }, h('b', { translate: 'no' }, `${k + 1}.`), ' ', ...c);
    const { kerf } = s.ask;
    if (!x.nest) {
      const { len: one } = fitAt(s, x);
      const L = bar.length;
      const high = 5;
      const at = (v: number): string => ((v / L) * 100).toFixed(3);
      // 아주 잘게 자르면 한 덩어리로(줄이 화면의 점보다 가늘다)
      const cells = Array.from({ length: x.cut > DRAWN ? 1 : x.cut }, (_, q) => {
        const from = (s.ask.hold === undefined ? s.ask.end : 0) + q * (one + kerf);
        const to = from + one + (x.cut > DRAWN ? (x.cut - 1) * (one + kerf) : 0);
        return `M${at(from)} 0H${at(to)}V${high}H${at(from)}Z`;
      }).join('');
      return [h('figure', { class: 'by-bar', 'aria-label': '자르는 그림' }, svg('svg', { viewBox: `0 0 100 ${high}`, 'aria-hidden': 'true' }, svg('rect', { x: 0, y: 0, width: 100, height: high, class: 'by-left' }), svg('path', { d: cells, class: 'by-one' })) as unknown as HTMLElement, cap(h('span', {}, `왼쪽 끝에서부터 ${len(one)} ${u}씩 ${fmtInt(x.cut)}토막. 빈 데는 남거나 버리는 것입니다.`), ...(s.ask.hold ? [' ', h('span', {}, `척 쪽의 ${len(s.ask.hold)} ${u}만큼은 마지막까지 물려 있습니다.`)] : [])))];
    }
    const [wide, long] = [bar.size[1]!, bar.length];
    const { edge } = s.ask;
    const put = (a: number, b: number): string => `${(b + edge).toFixed(2)} ${(a + edge).toFixed(2)}`;
    let drawn = '';
    let left = x.cut;
    if (x.cut > DRAWN) for (const b of x.nest.blocks) drawn += `M${put(b.x, b.y)}L${put(b.x + b.nx * (b.w + kerf) - kerf, b.y)}L${put(b.x + b.nx * (b.w + kerf) - kerf, b.y + b.ny * (b.h + kerf) - kerf)}L${put(b.x, b.y + b.ny * (b.h + kerf) - kerf)}Z`;
    else for (const b of x.nest.blocks)
      for (let i = 0; i < b.nx * b.ny && left > 0; i++, left--) {
        const [px, py] = [b.x + (i % b.nx) * (b.w + kerf), b.y + Math.floor(i / b.nx) * (b.h + kerf)];
        drawn += `M${put(px, py)}L${put(px + b.w, py)}L${put(px + b.w, py + b.h)}L${put(px, py + b.h)}Z`;
      }
    const { cuts } = x.nest;
    const room = x.nest.blocks.reduce((v, b) => v + b.nx * b.ny, 0);
    const mark = Math.max(wide, long) * 0.028;
    return [
      h(
        'figure',
        { class: 'by-sheet', 'aria-label': '자르는 그림' },
        svg(
          'svg',
          { viewBox: `${-mark} ${-mark} ${long + 2 * mark} ${wide + 2 * mark}`, 'aria-hidden': 'true' },
          svg('rect', { x: 0, y: 0, width: long, height: wide, class: 'by-left' }),
          svg('path', { d: drawn, class: 'by-one' }),
          ...cuts.map((c) => svg('path', { d: c.way === 'x' ? `M${put(c.at + kerf / 2, c.from)}L${put(c.at + kerf / 2, c.to)}` : `M${put(c.from, c.at + kerf / 2)}L${put(c.to, c.at + kerf / 2)}`, class: 'by-cut' })),
          svg('g', { translate: 'no' }, ...cuts.map((c, q) => svg('text', { x: c.way === 'x' ? c.from + edge + mark * 0.4 : c.at + edge + kerf + mark * 0.4, y: c.way === 'x' ? c.at + edge - mark * 0.3 : c.from + edge + mark * 1.1, 'font-size': mark * 1.2, class: 'by-no' }, fmtInt(q + 1)))),
        ) as unknown as HTMLElement,
        cap(h('span', {}, '위에서 본 판입니다. 가로가 판의 길이, 세로가 폭입니다. 굵은 선은 먼저 자르는 데이고 수는 그 차례입니다.'), ...(room > x.cut ? [' ', h('span', {}, `이 배치대로 자르면 ${fmtInt(room - x.cut)}개가 더 나옵니다.`)] : [])),
      ),
      h(
        'ol',
        { class: 'by-steps' },
        ...cuts.map((c) => h('li', {}, h('span', {}, c.way === 'x' ? `폭 ${len(c.at + edge)} ${u}에서 길이 쪽으로 가로질러 자름` : `길이 ${len(c.at + edge)} ${u}에서 폭 쪽으로 가로질러 자름`))),
        ...x.nest.blocks.map((b) => h('li', {}, h('span', {}, `토막으로 자름: 폭 ${len(b.w)} × 길이 ${len(b.h)} ${u}, 폭 쪽 ${fmtInt(b.nx)}줄, 길이 쪽 ${fmtInt(b.ny)}줄`))),
      ),
    ];
  }
  // ───────────────────────── 표와 종이 ─────────────────────────

  type Sheet = [name: string, rows: LoadCell[][]];
  const lenCell = (mm: number | null | undefined): LoadCell => (mm === null || mm === undefined ? '' : [mm / f, inch ? 4 : 3]);
  const moneyCell = (v: number | null): LoadCell => (v === null ? '' : [v, Math.max(costBench().places, 2)]);
  function mixSheets(s: MixDone): Sheet[] {
    return mixTables(s, lenCell, moneyCell, (v) => (s.density === null ? '' : [kilos(v, s.density), 3]), (b) => SHAPE[b.shape], u, costBench().currency);
  }
  function tables(s: Solved): Sheet[] {
    const bench = costBench();
    const [L, money] = [lenCell, moneyCell];
    const bar = (of: 'shop' | 'have', i: number): LoadCell[] => {
      const b = s.ask[of][i]!.bar;
      return [of === 'have' ? '가진 토막' : '살 소재', SHAPE[b.shape], L(b.size[0]), L(b.size[1]), L(b.length), { file: s[of][i]!.name }];
    };
    const bars = ['어디서', '꼴', `치수 1(${u})`, `치수 2(${u})`, `길이(${u})`, '이름'];
    const { buy } = s;
    const kg = (v: number): LoadCell => (s.density === null ? '' : [kilos(v, s.density), 3]);
    const x = s.ask.piece;
    return [
      ...(buy.best
        ? [
            ['자르는 차례', [['차례', ...bars, '개수', '하나에서 나오는 토막', `자르는 길이(${u})`, `남는 폭(${u})`, `남는 길이(${u})`, '남는 것', '놓는 방향', '하나의 값', '통화'], ...buy.best.uses.map((y, k): LoadCell[] => [[k + 1, 0], ...bar(y.of, y.i), [y.bars, 0], [y.cut, 0], y.nest ? '' : L(fitAt(s, y).len), L(y.left?.width), L(y.left?.length), y.left ? (y.kept ? '남김' : '버림') : '', laid(s, fitAt(s, y), barAt(s, y)), y.of === 'have' ? [0, 0] : money(s.ask.shop[y.i]!.price), { file: bench.currency }])]] satisfies Sheet,
          ]
        : []),
      ['한 가지만 살 때', [[...bars, '하나에서 나오는 토막', '사는 수', '사는 값', '부품 하나에', '통화', '버리는 몫(%)', '버리는 무게(kg)', '비고'], ...s.ask.shop.map((_, i): LoadCell[] => ((y) => [...bar('shop', i), [buy.shop[i]!.n, 0], y ? [y.buy[i]!, 0] : '', money(y?.price ?? null), money(y?.price === null || !y ? null : y.price / s.part.count!), { file: bench.currency }, y ? [(y.waste / y.used) * 100, 2] : '', y ? kg(y.waste) : '', buy.shop[i]!.n ? (y && y.price === null ? '값을 모름' : '') : whyNot(buy.shop[i]!, s.ask.shop[i]!.bar)])(buy.alone[i] ?? null))]],
      ['넣은 값', [['항목', '값', '단위'], ...PART_NAMES[x.shape].map((name, k): LoadCell[] => [`토막의 ${name}`, L(x.size[k]), { file: u }]), ['만들 개수', [s.part.count!, 0], ''], ['여벌', [s.part.spare ?? 0, 0], ''], ...(s.ask.hold === undefined ? ([['톱날 폭', L(s.saw.kerf), { file: u }], ['봉마다 못 쓰는 끝', L(s.saw.end ?? 0), { file: u }], ['판의 둘레에서 못 쓰는 폭', L(s.saw.edge ?? 0), { file: u }]] satisfies LoadCell[][]) : ([['절단 폭', L(s.ask.kerf), { file: u }], ['마지막에 물려 남는 길이', L(s.ask.hold), { file: u }]] satisfies LoadCell[][])), ['비중(g/cm³)', s.density === null ? '' : [s.density, 3], ''], ['토막 하나의 무게(kg)', kg(pieceVolume(x)), ''], ...(buy.best ? [['사는 값', money(buy.best.price), { file: bench.currency }] satisfies LoadCell[], ['버리는 무게(kg)', kg(buy.best.waste), ''] satisfies LoadCell[]] : [])]],
    ];
  }
  function paper(): void {
    const now = done;
    const mix = mixed;
    if (!now && !mix) return;
    void import('./sheet').then(
      (m) => {
        loadDone(BUY);
        void m.printNow(
          h('section', { class: 'sheet' }, h('h1', {}, TITLE), h('p', {}, file(progs().map((x) => x.name).join(', '))), h('p', {}, h('span', {}, '재질'), ' ', file(kitStuff()), ' · ', h('span', {}, '만들 개수'), ' ', file(fmtInt(part().count!)), ...(part().spare ? [' · ', h('span', {}, '여벌'), ' ', file(fmtInt(part().spare!))] : []), ' · ', ...(feeds(part()) ? [h('span', {}, '절단 폭'), ' ', file(`${len(part().cut!)} ${u}`), ' · ', h('span', {}, '마지막에 물려 남는 길이'), ' ', file(`${len(part().rest!)} ${u}`)] : [h('span', {}, '톱날 폭'), ' ', file(`${len(store.saw.kerf!)} ${u}`)])), ...lean(part()), ...(now ? answer(now, false) : mixAnswer(mix!, mixWords(), false))),
          () => open && done === now && mixed === mix,
        );
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(BUY, paper);
      },
    );
  }

  const about = h('p', {}, '부품 하나에 드는 토막의 크기와 살 수 있는 봉 · 판의 표를 넣으면, 하나에서 몇 토막이 나오는지, 가진 토막부터 쓰고 무엇을 몇 개 사야 가장 싼지, 얼마를 버리는지 셈합니다. 앱이 짐작하는 규격과 값은 없습니다. 넣은 값은 이 기기에만 있습니다.');
  const head = (t: string): HTMLElement => h('h3', { class: 'ce-head' }, t);
  const more = small('다른 프로그램 더하기…', () =>
    addPrograms({ body: out, host: p.host, doc: d } as unknown as InfoPanel, d, () => {
      if (!open) return;
      drawPart();
      paint();
      more.focus({ preventScroll: true });
    }),
  );
  let box: HTMLElement | null = null;
  draw();
  const close = openModal({
    parent: document.getElementById('app')!,
    title: TITLE,
    body: [about, head('부품'), forms.part, head('함께 자를 다른 부품'), forms.mix, head('자르기'), forms.saw, head('살 수 있는 소재'), forms.shop, head('가진 토막'), forms.have, told, out],
    buttons: [give, print, csv, xlsx, no],
    describe: about,
    first: forms.part.querySelector<HTMLElement>('select')!,
    onCancel: () => (open = false),
    spare: () => [document.querySelector<HTMLElement>('.kit-buy')],
  });
  box = about.closest<HTMLElement>('.sc-box');
  const leave = (): void => {
    open = false;
    close();
  };
  no.addEventListener('click', leave);
  give.addEventListener('click', () => {
    // 643차: 섞어 자르면 사는 값을 토막의 부피로 나눠 이 부품의 몫만 넣는다
    const share = mixed && ((l) => l[0]! / l.reduce((a, b) => a + b, 0))(mixed.ask.parts.map((x) => pieceVolume(x.piece) * x.count));
    const price = mixed ? mixed.mix.price : done?.buy.best?.price;
    if (price === undefined || price === null) return;
    const count = part().count!;
    giveStock(d, Number(((price * (share ?? 1)) / count).toPrecision(12)));
    leave();
    openCost(p, d);
    toast(share !== null ? `사는 값을 토막의 부피로 나눈 이 부품의 몫을 견적에 넣었습니다(${fmtInt(count)}개를 만들 때). 개수나 함께 자르는 부품이 달라지면 다시 고르십시오.` : `${fmtInt(count)}개를 만들 때 한 개에 드는 소재의 값을 견적에 넣었습니다. 개수가 달라지면 다시 고르십시오.`, 'info', 8000);
  });
  print.addEventListener('click', paper);
  const save = (as: 'csv' | 'xlsx') => (): void => {
    const sheets = mixed ? mixSheets(mixed) : done && tables(done);
    if (sheets) withExport(BUY, (m) => m.saveBuy(d, sheets, as));
  };
  csv.addEventListener('click', save('csv'));
  xlsx.addEventListener('click', save('xlsx'));
}
