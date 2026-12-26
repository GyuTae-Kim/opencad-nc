/**
 * 630차: 선반 프로그램 여럿을 한 파일로 합치는 상자 — 「줄 번호 · 펼치기 · 합치기」 상자의 단추를 누를 때 받는 조각(짓는 셈은 src/join-lathe.ts).
 *
 * - 연 파일이 처음 프로그램이고, 더한 프로그램마다 놓는 법(같은 봉의 척 쪽 · 멈추고 다시 물림 · 같은 부품을 이어서)과 거리를 정한다. 거리는 프로그램을 홀로 깎아 본 부품의 길이와 절단 폭에 여유를 더한 것을 보여 준다.
 * - 이름과 치수가 같은 공구를 하나로 볼지는 묻는다. 고르기 전에는 짓지 않는다.
 * - 지은 파일을 다시 읽어 부품마다의 이동과 깎은 모양이 같을 때만 저장할 수 있다. 값을 고치면 지은 것을 버린다.
 */
import './edit.css';
import { rerunWhy, wcsNames } from '../join';
import { byFlat, wordsWcs } from '../join-words';
import { aloneOf, checkTurned, makeTurnJoined, settle, type Alone, type Shaped, type TurnJoined, type TurnPart, type TurnWay } from '../join-lathe';
import { aloneWords, checkTurnWords, makeTurnWords, zeroOf } from '../join-lathe-words';
import type { Why } from '../restart';
import { turnComp, turnPoints, turnStock, turnToolRows, type TurnToolRow, type TurnToolTable } from '../sim/turn-setup';
import { sourceLine } from '../text';
import { makeFlat, sameUnfolded, type UnfoldAsk } from '../unfold';
import { makeFlatWords } from '../unfold-words';
import { formatDuration, totalTime } from '../view/playback';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import type { NcDoc } from './doc';
import { bytesOf, moreList, withExport } from './doc-late';
import { h, mixSpan, toast } from './dom';
import { TURN_KEY, readJson } from './faces';
import { mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { NUM_ANY, pickFiles, readNum, type InfoPanel } from './panel-info';
import { errorParts, type NcPayload } from './protocol';
import { settingsOpenOptions, type NcSettings } from './settings';
import { openModal } from './url-dialog';

const FIRST = 60;
/** 선반 사이클의 윤곽은 줄 번호나 이름으로 부르므로 함께 풀어야 한다 */
const FLAT: UnfoldAsk = { subs: true, macros: true, cycles: true, arcs: 0, frames: false };
const NOT_ASKED = '이름과 치수가 같은 공구가 있습니다. 같은 공구인지 고르십시오.';
const NOT_READ = '지은 파일을 읽지 못했습니다.';
const COPIES = [1, 200, '1~200 사이의 정수를 넣으십시오.'] as const;
const SIZE = [0, 100_000, '0보다 큰 수를 넣으십시오.'] as const;

interface Entry {
  name: string;
  bytes: Uint8Array;
  /** 해석한 것과, 화면의 원점을 뺀 것(settle) */
  nc: NcPayload;
  doc: NcPayload;
  rows: TurnToolRow[];
  /** 이 상자에서 넣은 홈 폭과 드릴 지름(문서 단위) */
  sizes: Map<number, number>;
  alone: (Alone & { unknown: number[] }) | null;
  way: TurnWay;
  /** 앞 부품과의 거리(null = 프로그램에서 읽은 것) */
  gap: number | null;
  /** 작업 좌표계('' = 앱이 고름) */
  wcs: string;
  copies: number;
  /** 공구대의 자리 → 같은 공구(「파일:자리」), '' = 다른 공구, 없으면 아직 고르지 않음 */
  same: Map<number, string>;
  /** 부르기와 변수와 사이클을 풀어 적은 것으로 합친다 */
  flat: boolean;
}

export function startTurnJoin(p: InfoPanel, d: NcDoc): void {
  const app = p.host as unknown as { readonly doc: NcDoc | null; readonly settings: NcSettings };
  const nc = d.nc!;
  const inch = nc.units === 'inch';
  const u = inch ? 'in' : 'mm';
  const digits = inch ? 4 : 3;
  /** 633차: Sinumerik은 줄의 낱말이 달라 짓는 셈이 따로다(join-lathe-words.ts) */
  const words = nc.dialect === 'siemens';
  const names = words ? wordsWcs(false) : wcsNames(nc.dialect);
  const wide = d.ncOptions.latheDiameter === false ? 1 : 0.5;
  const files: Entry[] = [];
  let open = true;
  let job: AbortController | null = null;
  let order: 'part' | 'tool' = 'part';
  let spare = inch ? 0.02 : 0.5;
  let outer: number | null = null;
  let ready: Uint8Array<ArrayBuffer> | null = null;
  /** 펼친 프로그램마다 펼친 글의 줄 → 처음 줄 */
  const flats = new Map<number, Int32Array>();
  /** 지은 것의 몇 번째 부품이 어느 파일인가 */
  let of: number[] = [];

  // ── 칸 ──
  const list = h('div', { class: 'pl-form' });
  const same = h('div', { class: 'jn-tools' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, '짓고 견주기');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const add = h('button', { class: 'tbtn outline', type: 'button' }, '다른 프로그램 더하기…');
  const stale = (): void => {
    job?.abort();
    job = null;
    if (!ready && !out.childNodes.length) return;
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 다시 지으십시오.'));
  };
  const pick = (label: string, value: string, options: readonly (readonly [string, string, boolean?])[], set: (v: string) => void): HTMLSelectElement => {
    const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t, own]) => h('option', { value: v, ...(own ? { translate: 'no' } : {}) }, t)));
    el.value = value;
    el.addEventListener('change', () => {
      set(el.value);
      stale();
    });
    return el;
  };
  const num = (label: string, shown: string, value: number | null, set: (n: number | null) => void, range: readonly [number, number, string], hint = '', whole = false): HTMLElement => {
    const el = h('input', { type: 'number', step: whole ? 1 : 'any', inputmode: whole ? 'numeric' : 'decimal', class: 'num-input', 'aria-label': label, ...(hint ? { placeholder: hint } : {}) });
    el.value = value === null ? '' : String(value);
    el.addEventListener('change', () => {
      const n = readNum(el, whole ? range[2] : NUM_ANY, (x) => (whole ? Number.isInteger(x) : x > 0 || range === ZERO), range as never);
      if (n !== undefined) set(n);
      stale();
    });
    return h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el);
  };
  const ZERO = [0, 1000, '0~1,000 사이의 수를 넣으십시오.'] as const;
  const at = (v: number): string => String(Number(v.toFixed(digits)));
  /** 앞 부품에서 이 부품까지: 앞 부품을 끊은 왼쪽 끝에서 이 부품의 앞면까지에 여유를 더한 것 */
  const auto = (before: Entry, now: Entry): number | null => (before.alone?.parted && now.alone ? Number((now.alone.front - before.alone.parted[0] + spare).toFixed(digits)) : null);
  const says = (i: number): string => `${fmtInt(i + 1)}번째 프로그램`;
  const program = (x: Entry, i: number): HTMLElement => {
    const drop = h('button', { class: 'btn small', type: 'button' }, '빼기');
    drop.addEventListener('click', () => {
      files.splice(i, 1);
      // 빠진 프로그램의 공구와 같다고 한 것은 다시 묻는다(뒤의 번호도 하나씩 당겨진다)
      for (const e of files) for (const [t, v] of e.same) if (v) e.same.delete(t);
      draw();
      stale();
      add.focus({ preventScroll: true });
    });
    const gap = i ? auto(files[i - 1]!, x) : auto(x, x);
    const a = x.alone;
    const read = a?.parted ? `부품의 길이 ${fmtNum(a.front - a.parted[1], digits)} · 절단 폭 ${fmtNum(a.parted[1] - a.parted[0], digits)} ${u}` : a?.unknown.length ? '폭이나 지름을 모르는 공구가 있어 부품의 길이를 읽지 못했습니다. 「날의 폭과 지름」에 값을 넣으십시오.' : a ? '봉을 끊는 이동이 없습니다.' : '홀로 깎아 보지 못했습니다.';
    const cells = [
      ...(i
        ? [
            pick(`${says(i)} 놓는 법`, x.way, [['bar', '같은 봉에서 이어서'], ['stop', '멈추고 다시 물림(M0)'], ['same', '같은 부품을 이어서']], (v) => {
              x.way = v as TurnWay;
              draw();
              list.querySelectorAll<HTMLSelectElement>('.jn-row')[i]?.querySelector('select')?.focus({ preventScroll: true });
            }),
          ]
        : []),
      num(`${says(i)} 개수`, '개수', x.copies, (v) => {
        x.copies = v ?? 1;
        go.disabled = total() < 2;
      }, COPIES as never, '', true),
      num(`${says(i)} 앞 부품과의 거리`, `거리(${u})`, x.gap, (v) => (x.gap = v), SIZE as never, gap === null ? '' : at(gap)),
      ...(i ? [pick(`${says(i)} 작업 좌표계`, x.wcs, [['', words ? '원점은 TRANS로 옮김' : '작업 좌표계는 앱이 고름'], ...names.slice(0, 12).map((n) => [n, n, true] as const)], (v) => (x.wcs = v)), drop] : []),
    ];
    return h('div', { class: 'prop-row edit pl-row jn-row', role: 'group', 'aria-label': says(i) }, h('span', { class: 'k' }, h('b', { translate: 'no' }, `${i + 1} `), h('span', { translate: 'no' }, x.name)), h('div', { class: 'pl-cells' }, ...cells, h('span', { class: 'ce-at' }, read)));
  };
  const total = (): number => files.reduce((n, x) => n + x.copies, 0);
  const nameOf = (x: Entry, t: number): string => x.nc.tools.find((q) => q.number === t)?.name ?? '';
  /** 이름으로 부르는 공구(Sinumerik)인가 */
  const called = (t: number): boolean => words && t >= 100000;
  const callOf = (t: number): string => (called(t) ? '' : `T${String(t).padStart(words ? 1 : 2, '0')}`);
  /** 적힌 치수: 드릴의 지름 · 홈의 폭 · 노즈 반지름 */
  const sizeOf = ({ tool: t, from }: TurnToolRow): string => [from.size === 'file' && t.size > 0 ? `${t.kind === 'drill' ? 'ø' : 'W'}${fmtNum(t.size, digits)}` : '', from.r === 'file' && t.r > 0 ? `R${fmtNum(t.r, digits)}` : ''].filter(Boolean).join(' ');
  /** 「1 · T03 CUT OFF W3」 */
  const toolText = (i: number, r: TurnToolRow): string => [`${fmtInt(i + 1)} ·`, callOf(r.number), nameOf(files[i]!, r.number), sizeOf(r)].filter(Boolean).join(' ');
  /** 앞 파일의 공구 가운데 이름과 치수가 같은 것 */
  const alike = (i: number, r: TurnToolRow): string => {
    const key = (x: Entry, t: TurnToolRow): string => `${nameOf(x, t.number).toUpperCase().replace(/\s+/g, ' ').trim()}|${sizeOf(t)}`;
    // 이름으로 부르는 공구는 이름이 같으면 기계가 같은 공구를 꽂는다: 묻지 않는다
    if (called(r.number) || !nameOf(files[i]!, r.number).trim()) return '';
    for (let j = 0; j < i; j++) for (const t of files[j]!.rows) if (!files[j]!.same.get(t.number) && key(files[j]!, t) === key(files[i]!, r)) return `${j}:${t.number}`;
    return '';
  };
  const waiting = (): number => files.reduce((n, x, i) => n + (i ? x.rows.filter((r) => !x.same.has(r.number) && alike(i, r)).length : 0), 0);
  /** 폭이나 지름을 모르는 공구 */
  const blank = (x: Entry): TurnToolRow[] => x.rows.filter((r) => (r.tool.kind === 'groove' || r.tool.kind === 'face' || r.tool.kind === 'drill') && !r.thread && (!(r.tool.size > 0) || x.sizes.has(r.number)));
  function draw(): void {
    // 칸을 새로 놓으면 그 안의 단추가 초점을 잃는다
    const held = document.activeElement === add;
    const stock = files.reduce((n, x) => Math.max(n, turnStock(x.doc, x.rows)?.outer ?? 0), 0);
    const line = (label: string, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': label }, h('span', { class: 'k' }, label), h('div', { class: 'pl-cells' }, ...c));
    list.replaceChildren(
      ...files.map(program),
      h('div', { class: 'share-actions' }, add),
      h('p', { class: 'ce-note' }, '거리는 앞 부품에서 척 쪽으로 옮기는 만큼입니다. 비워 두면 프로그램에서 읽은 부품의 길이와 절단 폭에 여유를 더합니다. 개수가 여럿이면 같은 거리로 이어 놓습니다.'),
      line('봉', num('봉의 바깥지름', `바깥지름(${u})`, outer, (v) => (outer = v), SIZE as never, stock ? at(stock * 2) : ''), num('다듬질 여유', `다듬질 여유(${u})`, spare, (v) => {
        spare = v ?? 0;
        draw();
      }, ZERO as never)),
      line('깎는 차례', pick('깎는 차례', order, [['part', '부품마다 끝까지'], ['tool', '공구마다 모아서']], (v) => (order = v as typeof order))),
    );
    const sizes = files.flatMap((x, i) => blank(x).map((r) => h('div', { class: 'prop-row edit pl-row jn-tool' }, h('span', { class: 'k' }, h('span', { translate: 'no' }, toolText(i, r))), num(r.tool.kind === 'drill' ? `드릴의 지름 ${toolText(i, r)}` : `날의 폭 ${toolText(i, r)}`, r.tool.kind === 'drill' ? `지름(${u})` : `폭(${u})`, x.sizes.get(r.number) ?? null, (v) => {
      if (v === null) x.sizes.delete(r.number);
      else x.sizes.set(r.number, v);
      void measure(x);
    }, SIZE as never))));
    const rows = files.flatMap((x, i) =>
      i
        ? x.rows.map((r) => {
            const like = alike(i, r);
            const earlier = files.slice(0, i).flatMap((f, j) => f.rows.filter((q) => !f.same.get(q.number)).map((q) => [`${j}:${q.number}`, toolText(j, q), true] as const));
            const now = x.same.get(r.number) ?? (like ? '?' : '');
            const label = toolText(i, r);
            return h('div', { class: 'prop-row edit pl-row jn-tool' }, h('span', { class: 'k' }, h('span', { translate: 'no' }, label)), pick(label, now, [...(now === '?' ? [['?', '고르십시오'] as const] : []), ['', '따로 쓰는 공구'], ...earlier], (v) => {
              if (v !== '?') x.same.set(r.number, v);
            }));
          })
        : [],
    );
    const all = h('button', { class: 'btn small', type: 'button' }, '이름과 치수가 같은 것은 모두 같은 공구로');
    all.addEventListener('click', () => {
      files.forEach((x, i) => {
        if (i) for (const r of x.rows) if (!x.same.has(r.number) && alike(i, r)) x.same.set(r.number, alike(i, r));
      });
      draw();
      stale();
      same.querySelector('select')?.focus({ preventScroll: true });
    });
    same.replaceChildren(
      ...(sizes.length ? [h('h3', { class: 'ce-head' }, '날의 폭과 지름'), h('p', { class: 'ce-note' }, '프로그램에 적히지 않은 값입니다. 넣으면 부품의 길이와 깎은 모양까지 봅니다.'), ...sizes] : []),
      ...(rows.length ? [h('h3', { class: 'ce-head' }, '같은 공구 고르기'), h('p', { class: 'ce-note' }, '더한 프로그램의 공구가 앞 프로그램의 공구와 같은 것인지 고릅니다. 앞의 수는 몇 번째 프로그램인지입니다. 다른 공구는 공구대의 자리와 보정 번호가 부딪치면 빈 번호로 옮깁니다.'), ...(words && files.some((x) => x.rows.some((q) => called(q.number))) ? [h('p', { class: 'ce-note' }, '이름으로 부르는 공구는 이름이 같으면 한 공구입니다. 다른 공구면 프로그램에서 이름을 먼저 바꾸십시오.')] : []), ...(waiting() ? [h('div', { class: 'share-actions' }, all)] : []), ...rows] : []),
    );
    for (const el of same.querySelectorAll('select')) el.dataset.i18nKeep = 'aria-label';
    go.disabled = total() < 2;
    if (held) add.focus({ preventScroll: true });
  }

  // ── 상자 ──
  const about = h('p', {}, words ? '한 봉에서 여러 부품을 이어 깎거나, 나눠 짠 선반 프로그램을 한 번에 돌리는 파일을 짓습니다. 부품마다 원점을 TRANS로 척 쪽으로 옮기고, 부딪치는 공구 번호와 부프로그램 · 표지의 이름을 고칩니다. 봉을 당기거나 뒤집는 일은 짓지 않고 멈춤(M0)만 넣습니다. 다시 읽어 이동과 깎은 모양이 처음과 같을 때만 저장합니다.' : '한 봉에서 여러 부품을 이어 깎거나, 나눠 짠 선반 프로그램을 한 번에 돌리는 파일을 짓습니다. 부품마다 원점을 척 쪽으로 옮기고, 부딪치는 공구 자리와 보정과 줄 번호를 고칩니다. 봉을 당기거나 뒤집는 일은 짓지 않고 멈춤(M0)만 넣습니다. 다시 읽어 이동과 깎은 모양이 처음과 같을 때만 저장합니다.');
  const leave = (shut = true): void => {
    open = false;
    job?.abort();
    if (shut) close();
  };
  list.append(add);
  const close = openModal({
    parent: document.getElementById('app')!,
    title: '선반 프로그램을 한 파일로 합치기',
    body: [about, list, same, h('div', { class: 'share-actions' }, go), out],
    buttons: [save, no],
    describe: about,
    first: add,
    onCancel: () => leave(false),
  });
  no.addEventListener('click', () => leave());
  save.addEventListener('click', () => {
    if (!ready) return;
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    const bytes = ready;
    withExport('새 파일로 저장', (m) => m.saveText(d.name, `-joined${ext}`, bytes, '합친 프로그램을 새 파일로 저장했습니다. 프로그램 번호는 처음 파일과 같습니다.'));
    leave();
  });

  // ── 읽기 ──
  /** 연 파일을 읽은 대로 읽는다(같은 기계에서 돌릴 것이다). auto = 방언과 선반인지, 체계를 새로 가린다 */
  const read = async (name: string, bytes: Uint8Array, signal?: AbortSignal, auto2 = false, twice = false): Promise<NcPayload | null> => {
    const client = new ParseWorkerClient();
    signal?.addEventListener('abort', () => client.dispose());
    const opts = { ...d.ncOptions, ...settingsOpenOptions(app.settings), from: undefined, steps: true, ...(twice ? { again: true } : {}), ...(auto2 ? { dialect: undefined, lathe: undefined, latheSystem: undefined } : { dialect: nc.dialect, lathe: true, ...(nc.latheSystem ? { latheSystem: nc.latheSystem } : {}) }) };
    return (await client.open(name, bytes.slice().buffer, opts).finally(() => client.dispose())).nc ?? null;
  };
  const rowsOf = (name: string, doc: NcPayload, sizes: ReadonlyMap<number, number>): TurnToolRow[] => {
    const all = readJson<Record<string, unknown>>(TURN_KEY, {});
    const user = { ...((Object.hasOwn(all, name) ? all[name] : {}) as TurnToolTable) };
    for (const [t, v] of sizes) user[t] = { ...user[t], size: inch ? v * 25.4 : v };
    return turnToolRows(doc, (i) => sourceLine(doc.source, i), doc.source.lineCount, user);
  };
  const compOf = (doc: NcPayload, rows: readonly TurnToolRow[]): TurnPart['comp'] => turnComp(doc, rows, inch ? 0.00002 : 0.0005, (l) => sourceLine(doc.source, l));
  /** 깎은 모양을 셈할 때 쓰는 것: 봉, 노즈 중심의 길, 홈 날의 두 귀 */
  const shapeOf = (doc: NcPayload, rows: readonly TurnToolRow[]): Pick<TurnPart, 'stock' | 'comp' | 'cut'> => ({ stock: turnStock(doc, rows, words ? zeroOf(doc) : 0), comp: compOf(doc, rows), ...(words ? { cut: turnPoints(doc, rows) } : {}) });
  /** 홀로 깎아 부품의 길이와 절단 폭을 읽는다 */
  async function measure(x: Entry): Promise<void> {
    x.rows = rowsOf(x.name, x.doc, x.sizes);
    const got = await sliced((words ? aloneWords : aloneOf)({ doc: x.doc, bytes: x.bytes, file: 0, way: 'same', pitch: 0, wcs: null, tools: x.rows, ...shapeOf(x.doc, x.rows), wide }), () => open);
    if (!open || !got) return;
    x.alone = 'text' in got ? null : got;
    // 다시 그린 칸 가운데 쥐고 있던 것으로(폭을 넣어도 칸의 수와 차례는 같다)
    const boxes = (): HTMLElement[] => [list, same].flatMap((el) => [...el.querySelectorAll<HTMLElement>('input, select')]);
    const was = boxes().indexOf(document.activeElement as HTMLElement);
    draw();
    if (was >= 0) boxes()[was]?.focus({ preventScroll: true });
  }
  const entry = (name: string, bytes: Uint8Array, got: NcPayload): Entry => {
    const doc = settle(got as never) as NcPayload;
    return { name, bytes, nc: got, doc, rows: rowsOf(name, doc, new Map()), sizes: new Map(), alone: null, way: 'bar', gap: null, wcs: '', copies: 1, same: new Map(), flat: false };
  };
  const failed = (name: string, e: unknown): void => {
    toast([mixSpan(mix`${{ file: name }}을(를) 더하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error', 8000);
  };
  let adding = true;
  void (async () => {
    const bytes = await bytesOf(d);
    const got = await read(d.name, bytes);
    if (!open || !got) return;
    files.unshift(entry(d.name, bytes, got));
    await measure(files[0]!);
    adding = false;
  })().catch((e: unknown) => {
    adding = false;
    if (open) failed(d.name, e);
  });
  add.addEventListener('click', () => {
    if (adding) return;
    pickFiles({ body: out, host: p.host } as unknown as InfoPanel, (picked) => {
      void (async () => {
        adding = true;
        for (const f of picked) {
          try {
            const bytes = new Uint8Array(await f.arrayBuffer());
            const first = await read(f.name, bytes, undefined, true);
            if (!first) throw new Error('공구 경로가 있는 프로그램이 아닙니다.');
            // 다른 컨트롤러나 다른 체계라고 스스로 말하는 글은 그대로 두어 까닭을 말하게 한다
            const other = !first.lathe || (first.dialect !== nc.dialect && first.dialect !== 'iso' && !(nc.dialect === 'iso' && first.dialect === 'fanuc')) || (first.latheSystem !== 'A' && first.latheSystem !== nc.latheSystem);
            const got = other ? first : ((await read(f.name, bytes)) ?? first);
            if (!open) return;
            files.push(entry(f.name, bytes, got));
            await measure(files[files.length - 1]!);
          } catch (e) {
            failed(f.name, e);
          }
        }
        adding = false;
        if (!open) return;
        draw();
        stale();
        add.focus({ preventScroll: true });
      })();
    });
  });

  // ── 짓기 ──
  type Said = Why & { part?: number };
  /** 부품 k의 줄(펼친 글이면 처음 글의 줄로) */
  const line = (k: number, l0: number): (Node | string)[] => {
    const l = l0 < 0 ? -1 : (flats.get(of[k]!)?.[l0] ?? l0);
    return l < 0 ? [] : [h('span', { class: 'ce-at' }, `${fmtInt(l + 1)}번 줄`), ' ', h('code', { translate: 'no' }, sourceLine(files[of[k]!]!.nc.source, l).trim().slice(0, 120)), ' '];
  };
  const fileOf = (k: number): HTMLElement => h('b', { translate: 'no' }, `${k + 1} ${files[of[k]!]!.name}`);
  const why = (w: Said): HTMLElement => h('li', {}, ...(w.part !== undefined && w.part >= 0 ? [fileOf(w.part), ' ', ...line(w.part, w.line)] : []), h('span', {}, w.text));
  const refuse = (whys: readonly Said[]): void => {
    const hit = whys.find((w) => byFlat(w.text) && w.part !== undefined && w.part >= 0);
    const x = hit && files[of[hit.part!]!]!;
    const more = h('button', { class: 'btn', type: 'button' }, '이 프로그램을 펼쳐서 다시 짓기');
    more.addEventListener('click', () => {
      x!.flat = true;
      go.click();
      out.focus({ preventScroll: true });
    });
    out.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...whys.map(why)), ...(x && !x.flat ? [h('p', { class: 'ce-note' }, '부프로그램과 변수를 풀어 적으면 이 까닭이 없어질 수 있습니다. 처음 파일은 그대로 둡니다.'), h('div', { class: 'share-actions' }, more)] : []));
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  };
  go.addEventListener('click', () => {
    const wrong = [...list.querySelectorAll<HTMLInputElement>('[aria-invalid="true"]'), ...same.querySelectorAll<HTMLInputElement>('[aria-invalid="true"]')][0];
    if (wrong) return wrong.focus({ preventScroll: true });
    if (waiting()) {
      refuse([{ text: NOT_ASKED, line: -1 }]);
      return [...same.querySelectorAll('select')].find((el) => el.value === '?')?.focus({ preventScroll: true });
    }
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
  /** 부르기와 변수를 풀어 적은 것. 처음 프로그램과 움직임이 모두 같을 때만 쓴다 */
  async function flatten(x: Entry, signal: AbortSignal, alive: () => boolean): Promise<Why | { doc: NcPayload; bytes: Uint8Array; source: Int32Array } | null> {
    const r = await sliced((words ? makeFlatWords : makeFlat)(x.nc as never, x.bytes, FLAT), alive);
    if (!r) return null;
    if (!r.ok) return r.whys[0]!;
    const doc = await read(x.name, r.made.bytes, signal);
    if (signal.aborted) return null;
    if (!doc) return { text: NOT_READ, line: -1 };
    const said = await sliced(sameUnfolded(x.nc as never, doc as never, r.made, FLAT), alive);
    return said && ('text' in said ? said : { doc, bytes: r.made.bytes, source: r.made.source });
  }
  async function build(signal: AbortSignal): Promise<void> {
    const alive = (): boolean => !signal.aborted;
    of = files.flatMap((x, i) => Array.from({ length: x.copies }, () => i));
    flats.clear();
    const parts: TurnPart[] = [];
    for (const [i, x] of files.entries()) {
      let [doc, bytes] = [x.doc, x.bytes];
      if (x.flat) {
        const got = await flatten(x, signal, alive);
        if (signal.aborted || !got) return;
        if ('text' in got) {
          x.flat = false;
          return refuse([{ ...got, part: parts.length }]);
        }
        flats.set(i, got.source);
        [doc, bytes] = [settle(got.doc as never) as NcPayload, got.bytes];
      }
      const rows = x.flat ? rowsOf(x.name, doc, x.sizes) : x.rows;
      const one = { doc, bytes, file: i, tools: rows, ...shapeOf(doc, rows), wide, alone: x.alone };
      for (let c = 0; c < x.copies; c++) {
        const before = c ? x : files[i - 1];
        parts.push({ ...one, way: c ? 'bar' : x.way, pitch: x.gap ?? (before ? auto(before, x) : null) ?? 0, wcs: c || !x.wcs ? null : x.wcs });
      }
    }
    /** 파일마다 처음 부품의 번호 */
    const first = files.map((_, i) => of.indexOf(i));
    const picked = new Map<string, string>();
    parts.forEach((_, k) => {
      const i = of[k]!;
      for (const r of files[i]!.rows) {
        const root = files[i]!.same.get(r.number);
        if (root) picked.set(`${k}:${r.number}`, `${first[Number(root.split(':')[0])]!}:${root.split(':')[1]}`);
        else if (k !== first[i]) picked.set(`${k}:${r.number}`, `${first[i]!}:${r.number}`);
      }
    });
    const ask = { order, same: picked, outer: outer === null ? null : outer / 2 };
    /** 짓는 것과 견주는 것은 같은 갈래의 것이어야 한다 */
    const make = words ? { make: () => makeTurnWords(parts, ask), check: checkTurnWords } : { make: () => makeTurnJoined(parts, ask), check: checkTurned };
    const r = await sliced(make.make() as ReturnType<typeof makeTurnJoined>, alive);
    if (!r || signal.aborted) return;
    if (!r.ok) return refuse(r.whys);
    const now = await read(d.name, r.made.bytes, signal, false, true);
    if (signal.aborted || app.doc !== d) return;
    if (!now) return refuse([{ text: NOT_READ, line: -1 }]);
    const said = await sliced((make.check as typeof checkTurned)(parts, now as never, r.made), alive);
    if (!said) return;
    if ('text' in said) return refuse([said, ...(said.more ? [{ text: said.more, line: -1 }] : [])]);
    const rerun = rerunWhy(now, r.made);
    if (rerun) return refuse([rerun]);
    show(r.made, now, parts, said);
  }

  function show(made: TurnJoined<Shaped>, now: NcPayload, parts: readonly TurnPart[], said: { moves: number; unsure: { part: number; line: number } | null }): void {
    const apart = of.reduce((n, i) => n + totalTime(files[i]!.nc.timeline), 0);
    const cell = (...c: (Node | string)[]): HTMLElement => h('td', { translate: 'no' }, ...c);
    const two = (n: number): string => String(n).padStart(2, '0');
    const warn = [
      ...[...flats].map(([i, l]) => h('li', {}, fileOf(of.indexOf(i)), ' ', h('span', {}, `부프로그램과 변수를 풀어 적은 것을 합쳤습니다(${fmtInt(files[i]!.nc.source.lineCount)}줄 → ${fmtInt(l.length)}줄).`))),
      ...(said.unsure ? [why({ text: '홀로 돌려도 급속이 소재를 지나는 줄입니다. 봉의 바깥지름이 맞는지 확인하십시오. 이 공구가 깎은 모양은 견주지 않았습니다.', ...said.unsure })] : []),
      ...made.notes.map(why),
    ];
    const seen = new Set<string>();
    const numbers = made.tools.flatMap((l, k) => l.flatMap(([s, o]) => {
      const m = made.maps[k]!;
      const [a, b] = made.called ? [called(s) ? nameOf(files[of[k]!]!, s) : `T${s}`, called(s) || made.called[k]!.get(s)![0] === '"' ? made.called[k]!.get(s)!.replace(/"/g, '') : `T${made.called[k]!.get(s)}`] : [`T${two(s)}${two(o)}`, `T${two(m.st.get(s) ?? s)}${two(m.off.get(o) ?? o)}`];
      const key = `${of[k]} ${a} ${b}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [h('tr', {}, cell(fmtInt(k + 1)), cell(nameOf(files[of[k]!]!, s)), cell(a === b ? a : `${a} → ${b}`))];
    }));
    const { rows } = made;
    const change = (i: number): HTMLElement => {
      const x = rows[i]!;
      return h('li', {}, h('div', { class: 'ce-change pl-change' }, h('span', { class: 'ce-at' }, h('span', {}, `새 파일 ${fmtInt(x.at + 1)}번 줄`), ' · ', h('span', { translate: 'no' }, fmtInt(x.copy + 1))), ...(x.from >= 0 ? [h('del', { translate: 'no' }, sourceLine(parts[x.copy]!.doc.source, x.from))] : []), h('ins', { translate: 'no' }, x.text)));
    };
    const runs: { tool: string; parts: number[] }[] = [];
    for (const x of made.order) {
      const last = runs[runs.length - 1];
      if (last && !x.swap) {
        if (!last.parts.includes(x.part)) last.parts.push(x.part);
      } else runs.push({ tool: x.name === undefined ? `T${two(x.tool)}` : /^\d+$/.test(x.name) ? `T${x.name}` : x.name, parts: [x.part] });
    }
    out.replaceChildren(
      h('p', {}, h('b', {}, `부품 ${fmtInt(parts.length)}개의 이동 ${fmtInt(said.moves)}개가 모두 처음 프로그램과 같습니다.`)),
      h('p', {}, h('span', {}, `공구 교환 ${fmtInt(made.swaps[0])}번 → ${fmtInt(made.swaps[1])}번`), ' · ', h('span', {}, `예상 시간 ${formatDuration(totalTime(now.timeline))}(따로 돌리면 모두 ${formatDuration(apart)})`)),
      ...(made.offsets.length
        ? [
            h('h3', { class: 'ce-head' }, '기계에 넣을 작업 좌표계'),
            h('ul', { class: 'rs-why' }, ...made.offsets.map((x) => h('li', {}, fileOf(x.part), ' ', h('b', { translate: 'no' }, x.name), ' ', x.z === null ? h('span', {}, '다시 물린 부품에서 새로 잡으십시오.') : h('span', {}, `Z 원점을 ${x.from}보다 ${fmtNum(-x.z, digits)} ${u} 작게 넣으십시오(척 쪽). X는 같습니다.`)))),
          ]
        : []),
      ...(warn.length ? [h('h3', { class: 'ce-head' }, '조심할 것'), h('ul', { class: 'rs-why' }, ...warn)] : []),
      picture(made, parts),
      h('h3', { class: 'ce-head' }, words ? '부르는 공구' : '공구대의 자리와 보정 번호'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': words ? '부르는 공구' : '공구대의 자리와 보정 번호' }, h('thead', {}, h('tr', {}, h('th', {}, '프로그램'), h('th', {}, '이름'), h('th', { translate: 'no' }, 'T'))), h('tbody', {}, ...numbers))),
      h('h3', { class: 'ce-head' }, '깎는 차례'),
      h('ol', { class: 'jn-order' }, ...runs.map((x) => h('li', {}, h('b', { translate: 'no' }, x.tool), ...x.parts.flatMap((k) => [' ', h('span', { translate: 'no' }, `${fmtInt(k + 1)} ${files[of[k]!]!.name}`)])))),
      h('h3', { class: 'ce-head' }, `바뀐 줄 ${fmtInt(rows.length)}개`),
      ...(moreList(d, 'join', h('ul', { class: 'ce-list' }), rows.length, FIRST, change).filter(Boolean) as HTMLElement[]),
      h('p', { class: 'ce-note' }, '봉이 모든 부품의 길이만큼 척 밖으로 나와 있는지, 척과 심압대에 닿지 않는지 확인하십시오. 처음에는 이송을 낮춰 한 블록씩 돌리십시오.'),
    );
    delete d.shown?.join;
    ready = made.bytes;
    save.disabled = false;
    save.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  }
  /** 옆에서 본 봉: 부품마다 앞면에서 끊는 데까지의 네모와 몇 번째인지 */
  function picture(made: TurnJoined<Shaped>, parts: readonly TurnPart[]): HTMLElement {
    const f = h('figure', { class: 'rs-fig pl-fig' });
    const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      return e;
    };
    const { shift } = made;
    const runs = made.runs.flatMap((g) => (g.cut ? [{ of: g.of, stock: g.cut.stock }] : []));
    const size = runs.reduce((n, g) => Math.max(n, g.stock.front - g.stock.back), 1e-6);
    const n = (v: number): number => Math.round((v / size) * 3800) / 10;
    const high = runs.reduce((v, g) => v + n(g.stock.outer * 2) + 14, 6);
    const svg = el('svg', { viewBox: `0 0 400 ${Math.max(24, high)}`, role: 'img', 'aria-label': uiText('옆에서 본 봉과 부품들의 자리') });
    let top = 10;
    for (const g of runs) {
      const { stock } = g;
      const x = (z: number): number => 10 + n(z - stock.back);
      svg.append(el('rect', { class: 'jn-bar', x: x(stock.back), y: top, width: n(stock.front - stock.back), height: n(stock.outer * 2) }));
      const seen = new Set<number>();
      for (const k of g.of) {
        const p2 = parts[k]!;
        // 같은 부품을 이어 깎는 프로그램은 앞의 네모에 든다
        if (seen.has(shift[k]!)) continue;
        seen.add(shift[k]!);
        const [front, back] = [p2.alone?.front ?? p2.stock?.front ?? 0, p2.alone?.parted?.[1] ?? p2.stock?.back ?? 0];
        const [a, b] = [x(back + shift[k]!), x(front + shift[k]!)];
        svg.append(el('rect', { class: 'jn-box', x: a, y: top, width: Math.max(0, b - a), height: n(stock.outer * 2) }));
        const t = el('text', { class: 'jn-no', x: (a + b) / 2, y: top + n(stock.outer) });
        t.textContent = fmtInt(k + 1);
        t.setAttribute('translate', 'no');
        svg.append(t);
      }
      top += n(stock.outer * 2) + 14;
    }
    f.append(svg, h('figcaption', {}, '옆에서 본 봉입니다. 점선은 부품마다의 자리이고, 수가 클수록 척에 가깝습니다.'));
    return f;
  }
}
