/**
 * 625차: 서로 다른 프로그램을 한 파일로 합치기 — 「프로그램 옮기고 돌리기」 상자의 단추를 누를 때 받는 조각(짓는 셈은 src/join.ts).
 *
 * - 연 파일이 처음 프로그램이고, 더한 프로그램마다 놓을 자리(작업 좌표계를 나누거나 좌표를 옮겨 적음)와 도는 각을 정한다.
 * - 이름과 지름이 같은 공구를 하나로 볼지는 묻는다. 고르기 전에는 짓지 않는다(짐작으로 합치면 다른 공구의 길이로 깎는다).
 * - 630차: 변수나 부르기 때문에 공구마다 모으지 못하는 프로그램은 상자에서 바로 펼쳐(src/unfold.ts) 다시 짓는다. 펼친 것이 처음과 같은지 먼저 견준다.
 * - 지은 파일을 다시 읽어 부품마다의 이동이 처음 프로그램과 하나하나 같을 때만 저장할 수 있다. 값을 고치면 지은 것을 버린다.
 */
import './edit.css';
import { rotAxis } from '../affine';
import { N_LABEL, boxOf, crossings, joinNotice, makeJoined, rerunWhy, seatedMoves, tookOver, wcsNames, type JoinBox, type JoinPart, type Joined } from '../join';
import { byFlat, calledTool, checkWords, makeJoinedWords, wordsWcs } from '../join-words';
import { checkPlaced, makePlaced, type PlaceAsk } from '../place';
import { NO_NUMBERS, makeNumbered, type Numbered } from '../renumber';
import type { Why } from '../restart';
import { fixtureHits, type FixturePiece, type FixtureRow } from '../sim/fixture';
import { defaultStock } from '../sim/setup';
import { sourceLine } from '../text';
import { makeFlat, sameUnfolded, worded, type UnfoldAsk } from '../unfold';
import { makeFlatWords } from '../unfold-words';
import { formatDuration, totalTime } from '../view/playback';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import type { NcDoc } from './doc';
import { bytesOf, moreList, withExport } from './doc-late';
import { h, mixSpan, toast } from './dom';
import { mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import { PART, heldFixtures } from './fixture-ui';
import { uiText } from './i18n';
import { kitSlots, toolsOf, type KitTool } from './kit-ui';
import { numberFields, numberedText, numbering } from './number-ui';
import { COORD_RANGE, NUM_ANY, pickFiles, readNum, type InfoPanel } from './panel-info';
import { errorParts, type NcPayload } from './protocol';
import { settingsOpenOptions, type NcSettings } from './settings';
import { openModal } from './url-dialog';

const TITLE = '여러 프로그램을 한 파일로 합치기';
const FIRST = 60;
const HITS = 40;
const ANGLE = [-360, 360, '-360~360 사이의 수를 넣으십시오.'] as const;
/** 좌표계 고르기에서 「좌표를 옮겨 적기」 */
const MOVE = 'move';
const FLAT: UnfoldAsk = { subs: true, macros: true, cycles: false, arcs: 0, frames: false };
const NOT_ASKED = '이름과 지름이 같은 공구가 있습니다. 같은 공구인지 고르십시오.';

/** 더한 프로그램 */
interface Extra {
  name: string;
  bytes: Uint8Array;
  nc: NcPayload;
  tools: KitTool[];
  /** 작업 좌표계(MOVE = 처음 것과 같은 좌표계로 옮겨 적기) */
  wcs: string;
  x: number | null;
  y: number | null;
  turn: number;
  /** 공구 → 같은 공구(「프로그램:T」), '' = 다른 공구, 없으면 아직 고르지 않음 */
  same: Map<number, string>;
  /** 630차: 부르기와 변수를 풀어 적은 것으로 합친다 */
  flat: boolean;
}
const EMPTY: Omit<PlaceAsk, 'move' | 'turn'> = { center: [0, 0], mirror: null, mirrorAt: 0, count: [1, 1], pitch: [0, 0], order: 'tool', only: null, way: 'write' };

export function startJoin(p: InfoPanel, d: NcDoc): void {
  const app = p.host as unknown as { readonly doc: NcDoc | null; readonly settings: NcSettings };
  const nc = d.nc!;
  const mine = toolsOf(nc);
  /** 628차: Sinumerik과 Heidenhain은 src/join-words.ts가 짓는다 */
  const words = worded(nc.dialect);
  const names = words ? wordsWcs(nc.kind === 'heidenhain') : wcsNames(nc.dialect);
  const extras: Extra[] = [];
  let open = true;
  /** 지금 짓는 것. 값을 고치거나 상자를 닫으면 버린다 */
  let job: AbortController | null = null;
  let order: 'tool' | 'part' = 'tool';
  /** 630차: 연 파일을 펼쳐 합치는가, 펼친 프로그램마다 [펼친 글의 줄 → 처음 줄, 처음의 줄 수] */
  let mineFlat = false;
  const flats = new Map<number, Int32Array>();
  /** 줄 번호를 다시 매기는가 */
  let renew = false;
  let ready: Uint8Array<ArrayBuffer> | null = null;
  const file = (name: string): HTMLElement => h('span', { translate: 'no' }, name);
  const nameOf = (k: number): string => (k ? extras[k - 1]!.name : d.name);
  const toolsAt = (k: number): readonly KitTool[] => (k ? extras[k - 1]!.tools : mine);

  // ── 칸 ──
  const list = h('div', { class: 'pl-form' });
  const same = h('div', { class: 'jn-tools' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button' }, '짓고 견주기');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const add = h('button', { class: 'tbtn outline', type: 'button' }, '다른 프로그램 더하기…');
  const pick = (label: string, value: string, options: readonly (readonly [string, string, boolean?])[], set: (v: string) => void): HTMLSelectElement => {
    const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t, own]) => h('option', { value: v, ...(own ? { translate: 'no' } : {}) }, t)));
    el.value = value;
    el.addEventListener('change', () => {
      set(el.value);
      stale();
    });
    return el;
  };
  const sort = pick('깎는 차례', order, [['tool', '공구마다 모아서'], ['part', '부품마다 끝까지']], (v) => (order = v as typeof order));
  const fields = h('div', { class: 'pl-cells', hidden: true }, ...numberFields(stale));
  const number = pick('줄 번호', '', [['', '그대로 두기'], ['new', '다시 매기기']], (v) => {
    renew = !!v;
    fields.hidden = !renew;
  });
  function stale(): void {
    job?.abort();
    job = null;
    if (!ready && !out.childNodes.length) return;
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 다시 지으십시오.'));
  }
  const num = (label: string, shown: string, value: number | null, set: (n: number | null) => void, range: readonly [number, number, string] = COORD_RANGE as never): HTMLElement => {
    const el = h('input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'num-input', 'aria-label': label });
    el.value = value === null ? '' : String(value);
    el.addEventListener('change', () => {
      const n = readNum(el, NUM_ANY, () => true, range as never);
      if (n !== undefined) set(n);
      stale();
    });
    return h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el);
  };
  const program = (k: number): HTMLElement => {
    const x = extras[k - 1];
    const drop = h('button', { class: 'btn small', type: 'button' }, '빼기');
    drop.addEventListener('click', () => {
      extras.splice(k - 1, 1);
      // 빠진 프로그램의 공구와 같다고 한 것은 다시 묻는다(뒤의 번호도 하나씩 당겨진다)
      for (const e of extras) for (const [t, v] of e.same) if (v) e.same.delete(t);
      draw();
      stale();
      add.focus({ preventScroll: true });
    });
    const says = `${fmtInt(k + 1)}번째 프로그램`;
    const cells = x
      ? [
          pick(`${says} 작업 좌표계`, x.wcs, [...[...new Set([...names.slice(0, 12), x.wcs])].filter((n) => n !== MOVE).map((n) => [n, n, true] as const), [MOVE, words ? '처음 것과 같은 좌표계' : '처음 것과 같은 좌표계로 옮겨 적기']], (v) => {
            x.wcs = v;
          }),
          num(`${says} 놓는 자리 X`, 'X', x.x, (v) => (x.x = v)),
          num(`${says} 놓는 자리 Y`, 'Y', x.y, (v) => (x.y = v)),
          ...(words ? [] : [num(`${says} 도는 각(°)`, '각(°)', x.turn, (v) => (x.turn = v ?? 0), ANGLE)]),
          drop,
        ]
      : [h('span', { class: 'ce-at' }, '연 파일. 자리와 번호를 그대로 둡니다.')];
    return h('div', { class: 'prop-row edit pl-row jn-row', role: 'group', 'aria-label': says }, h('span', { class: 'k' }, h('b', { translate: 'no' }, `${k + 1} `), file(nameOf(k))), h('div', { class: 'pl-cells' }, ...cells));
  };
  /** 앞 프로그램들의 공구 가운데 이름표가 같은 것 */
  const alike = (k: number, t: KitTool): string => {
    if (t.by === 'number') return '';
    for (let j = 0; j < k; j++) for (const x of toolsAt(j)) if (x.key === t.key && !(j && extras[j - 1]!.same.get(x.number))) return `${j}:${x.number}`;
    return '';
  };
  const toolText = (t: KitTool): string => [...(t.number < 100000 ? [`T${t.number}`] : []), ...(t.name ? [t.name] : []), ...(t.row.diameterFrom === 'default' ? [] : [`ø${fmtNum(t.row.tool.diameter, 3)}`])].join(' ');
  /** 「2 · T3 END MILL ø10」 */
  const numbered = (k: number, t: KitTool): string => `${fmtInt(k + 1)} · ${toolText(t)}`;
  const waiting = (): number => extras.reduce((n, x, i) => n + x.tools.filter((t) => !x.same.has(t.number) && alike(i + 1, t)).length, 0);
  function draw(): void {
    list.replaceChildren(program(0), ...extras.map((_, i) => program(i + 1)), h('div', { class: 'share-actions' }, add), ...(extras.length ? [h('p', { class: 'ce-note' }, words ? '작업 좌표계마다의 원점은 기계에서 잡습니다. X · Y는 겹치는지 볼 때만 씁니다(처음 프로그램의 원점에서 잰 거리).' : '작업 좌표계를 나누면 원점은 기계에서 잡고, X · Y는 겹치는지 볼 때만 씁니다(처음 프로그램의 원점에서 잰 거리). 「옮겨 적기」를 고르면 좌표를 그만큼 고쳐 적습니다.'), h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': '깎는 차례' }, h('span', { class: 'k' }, '깎는 차례'), h('div', { class: 'pl-cells' }, sort)), ...(words ? [] : [h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': '줄 번호' }, h('span', { class: 'k' }, '줄 번호'), h('div', { class: 'pl-cells' }, number, fields))])] : []));
    const rows = extras.flatMap((x, i) =>
      x.tools.map((t) => {
        const k = i + 1;
        const like = alike(k, t);
        const earlier = Array.from({ length: k }, (_, j) => toolsAt(j).filter((q) => !(j && extras[j - 1]!.same.get(q.number))).map((q) => [`${j}:${q.number}`, numbered(j, q), true] as const)).flat();
        const now = x.same.get(t.number) ?? (like ? '?' : '');
        const says = numbered(k, t);
        return h(
          'div',
          { class: 'prop-row edit pl-row jn-tool' },
          h('span', { class: 'k' }, h('span', { translate: 'no' }, says)),
          pick(says, now, [...(now === '?' ? [['?', '고르십시오'] as const] : []), ['', '따로 쓰는 공구'], ...earlier], (v) => {
            if (v !== '?') x.same.set(t.number, v);
          }),
        );
      }),
    );
    const all = h('button', { class: 'btn small', type: 'button' }, '이름과 지름이 같은 것은 모두 같은 공구로');
    all.addEventListener('click', () => {
      extras.forEach((x, i) => x.tools.forEach((t) => {
        const like = alike(i + 1, t);
        if (like && !x.same.has(t.number)) x.same.set(t.number, like);
      }));
      draw();
      stale();
      same.querySelector('select')?.focus({ preventScroll: true });
    });
    same.replaceChildren(
      ...(rows.length
        ? [
            h('h3', { class: 'ce-head' }, '같은 공구 고르기'),
            h('p', { class: 'ce-note' }, '더한 프로그램의 공구가 앞 프로그램의 공구와 같은 것인지 고릅니다. 앞의 수는 몇 번째 프로그램인지입니다. 같은 공구는 번호와 길이 보정(H)을 함께 쓰고, 다른 공구는 번호가 부딪치면 빈 번호로 옮깁니다.'),
            ...(waiting() ? [h('div', { class: 'share-actions' }, all)] : []),
            ...rows,
          ]
        : []),
    );
    for (const el of same.querySelectorAll('select')) el.dataset.i18nKeep = 'aria-label';
    go.disabled = !extras.length;
  }

  // ── 상자 ──
  const about = h('p', {}, words ? '서로 다른 부품의 프로그램을 한 파일로 이어 한 번에 깎습니다. 겹치는 공구 번호와 표지, 부프로그램 이름은 빈 것으로 옮기고, 같은 공구를 모아 교환을 줄입니다. 지은 파일을 다시 읽어 부품마다의 이동이 처음 프로그램과 하나하나 같을 때만 저장합니다.' : '서로 다른 부품의 프로그램을 한 파일로 이어 한 번에 깎습니다. 공구 번호가 부딪치면 H와 D까지 함께 고치고, 같은 공구를 모아 교환을 줄입니다. 지은 파일을 다시 읽어 부품마다의 이동이 처음 프로그램과 모두 같을 때만 저장합니다.');
  // 상자를 열 때 첫 초점을 받는 단추가 이미 그 안에 있어야 한다
  draw();
  const close = openModal({
    parent: document.getElementById('app')!,
    title: TITLE,
    body: [about, list, same, h('div', { class: 'share-actions' }, go), out],
    buttons: [save, no],
    describe: about,
    first: add,
    onCancel: () => leave(false),
  });
  function leave(shut = true): void {
    open = false;
    job?.abort();
    if (shut) close();
  }
  no.addEventListener('click', () => leave());
  save.addEventListener('click', () => {
    if (!ready) return;
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    const bytes = ready;
    withExport('새 파일로 저장', (m) => m.saveText(d.name, `-joined${ext}`, bytes, '합친 프로그램을 새 파일로 저장했습니다. 프로그램 번호는 처음 파일과 같습니다.'));
    leave();
  });

  /** 처음 파일을 읽은 대로 읽는다. twice = 이어 다시 돌려도 같은지까지(지은 파일만) */
  const read = async (name: string, bytes: Uint8Array, signal?: AbortSignal, auto = false, steps = words, twice = false): Promise<NcPayload | null> => {
    const client = new ParseWorkerClient();
    signal?.addEventListener('abort', () => client.dispose());
    // 단위 · 소수점 없는 수의 뜻은 연 파일에서 고른 것을 따른다(같은 기계에서 돌릴 것이다). 더할 때는 방언과 선반인지만 새로 가린다
    const opts = { ...d.ncOptions, ...settingsOpenOptions(app.settings), from: undefined, ...(steps ? { steps: true } : {}), ...(twice ? { again: true } : {}), ...(auto ? { dialect: undefined, lathe: undefined } : nc.kind === 'heidenhain' ? {} : { dialect: nc.dialect, lathe: false }) };
    return (await client.open(name, bytes.slice().buffer, opts).finally(() => client.dispose())).nc ?? null;
  };
  let adding = false;
  add.addEventListener('click', () => {
    if (adding) return;
    pickFiles({ body: out, host: p.host } as unknown as InfoPanel, (files) => {
      void (async () => {
        adding = true;
        for (const f of files) {
          try {
            const bytes = new Uint8Array(await f.arrayBuffer());
            let got = await read(f.name, bytes, undefined, true);
            if (!got) throw new Error('공구 경로가 있는 프로그램이 아닙니다.');
            // 표지가 없는 글과, 같은 말을 쓰는 컨트롤러는 처음 프로그램의 것으로 읽는다
            if (!got.lathe && got.dialect !== nc.dialect && (got.dialect === 'iso' || (nc.dialect === 'iso' && got.dialect === 'fanuc'))) got = (await read(f.name, bytes)) ?? got;
            if (!open) return;
            const used = new Set([...(nc.kind === 'heidenhain' ? [0] : nc.moves.wcs), ...extras.map((x) => names.indexOf(x.wcs))]);
            extras.push({ name: f.name, bytes, nc: got, tools: toolsOf(got), wcs: names.find((_, i) => i && !used.has(i)) ?? MOVE, x: null, y: null, turn: 0, same: new Map(), flat: false });
          } catch (e) {
            toast([mixSpan(mix`${{ file: f.name }}을(를) 더하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error', 8000);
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
  const line = (part: number, at: number, l = at < 0 ? -1 : (flats.get(part)?.[at] ?? at)): (Node | string)[] => (l < 0 ? [] : [h('span', { class: 'ce-at' }, `${fmtInt(l + 1)}번 줄`), ' ', h('code', { translate: 'no' }, sourceLine((part ? extras[part - 1]!.nc : nc).source, l).trim().slice(0, 120)), ' ']);
  const why = (w: Said): HTMLElement => h('li', {}, ...(w.part !== undefined && w.part >= 0 ? [h('b', { translate: 'no' }, `${w.part + 1} ${nameOf(w.part)}`), ' ', ...line(w.part, w.line)] : []), h('span', {}, w.text));
  const refuse = (whys: readonly Said[]): void => {
    const part = whys.find((w) => byFlat(w.text))?.part ?? -1;
    const more = h('button', { class: 'btn', type: 'button' }, '이 프로그램을 펼쳐서 다시 짓기');
    more.addEventListener('click', () => {
      if (part) extras[part - 1]!.flat = true;
      else mineFlat = true;
      go.click();
      out.focus({ preventScroll: true });
    });
    const can = part >= 0 && !(part ? extras[part - 1]!.flat : mineFlat);
    out.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...whys.map(why)), ...(can ? [h('p', { class: 'ce-note' }, '부프로그램과 변수를 풀어 적으면 이 까닭이 없어질 수 있습니다. 처음 파일은 그대로 둡니다.'), h('div', { class: 'share-actions' }, more)] : []));
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  };
  go.addEventListener('click', () => {
    const wrong = [...list.querySelectorAll<HTMLInputElement>('[aria-invalid="true"]')].find((el) => !el.closest('[hidden]'));
    if (wrong) return wrong.focus({ preventScroll: true });
    if (waiting()) {
      refuse([{ text: NOT_ASKED, line: -1 }]);
      return [...same.querySelectorAll('select')].find((el) => el.value === '?')?.focus({ preventScroll: true });
    }
    job?.abort();
    const now = (job = new AbortController());
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
    void build(now.signal).catch((e: unknown) => {
      if (now.signal.aborted) return;
      console.error(e);
      out.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
    });
  });
  async function build(signal: AbortSignal): Promise<void> {
    const alive = (): boolean => !signal.aborted;
    const parts: JoinPart[] = [];
    const docs: NcPayload[] = [];
    /** 그림과 겹침을 볼 때 놓는 자리. 모르면 null */
    const at: ([number, number] | null)[] = [];
    flats.clear();
    for (let k = 0; k <= extras.length; k++) {
      const x = extras[k - 1];
      let [doc, bytes] = [x?.nc ?? nc, x?.bytes ?? (await bytesOf(d))];
      if (x ? x.flat : mineFlat) {
        const got = await flatten(x?.name ?? d.name, bytes, signal, alive);
        if (signal.aborted || !got) return;
        if ('text' in got) {
          if (x) x.flat = false;
          else mineFlat = false;
          return refuse([{ ...got, part: k }]);
        }
        flats.set(k, got.source);
        [doc, bytes] = [got.doc, got.bytes];
      }
      const move: [number, number, number] = x?.wcs === MOVE ? [x.x ?? 0, x.y ?? 0, 0] : [0, 0, 0];
      if (words) {
        if (x && (x.turn % 360 || move[0] || move[1])) return refuse([{ text: '이 컨트롤러의 프로그램은 좌표를 옮기거나 돌려 적지 않습니다. 작업 좌표계를 나누거나, 처음 것과 같은 자리에 두십시오.', line: -1, part: k }]);
        // 연 파일은 돈 차례 없이 읽었다
        const again = x || mineFlat ? doc : await read(d.name, bytes, signal);
        if (signal.aborted) return;
        if (!again?.steps) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1, part: k }]);
        doc = again;
      }
      if (x && (x.turn % 360 || move[0] || move[1])) {
        const made = await sliced(makePlaced(doc, bytes, { ...EMPTY, move, turn: x.turn }, d.ncOptions.integerUnits === true), alive);
        if (!made || signal.aborted) return;
        if (!made.ok) return refuse(made.whys.map((w) => ({ ...w, part: k })));
        const again = await read(x.name, made.made.bytes, signal);
        if (signal.aborted) return;
        if (!again) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1, part: k }]);
        const said = await sliced(checkPlaced(doc, again, made.made), alive);
        if (!said) return;
        if ('text' in said) return refuse([{ ...said, part: k }]);
        [doc, bytes] = [again, made.made.bytes];
      }
      docs.push(doc);
      const one = new Set(doc.moves.wcs.filter((w) => w !== 255)).size < 2;
      at.push(!x || x.wcs === MOVE ? [0, 0] : one && x.x !== null && x.y !== null ? [x.x, x.y] : null);
      const radius = radiusOf(toolsAt(k));
      parts.push({ doc, bytes, box: at[k] ? boxOf(doc, radius, at[k]!) : null });
    }
    const picked = new Map<string, string>();
    extras.forEach((x, i) => x.same.forEach((v, t) => v && picked.set(`${i + 1}:${t}`, v)));
    const made = await sliced((words ? makeJoinedWords : makeJoined)(parts, { order, wcs: [null, ...extras.map((x) => (x.wcs === MOVE ? null : x.wcs))], same: picked }), alive);
    if (!made || signal.aborted) return;
    if (!made.ok) return refuse(made.whys);
    let again = await read(d.name, made.made.bytes, signal, false, words, true);
    if (signal.aborted || app.doc !== d) return;
    let count: Numbered | null = null;
    if (renew && !words && again) {
      // 합친 파일의 번호를 매긴다: 줄의 수와 차례가 그대로라 견주는 짝도 그대로다
      const g = await sliced(makeNumbered(again, made.made.bytes, { ...numbering }), alive);
      if (!g || signal.aborted) return;
      if (g.ok) {
        count = g.made;
        made.made.bytes = count.bytes;
        made.made.rows = made.made.rows.map((x) => ({ ...x, text: count!.texts.get(x.at) ?? x.text }));
        made.made.notes = [...made.made.notes.filter((x) => x.text !== N_LABEL), ...count.notes.map((x) => ({ ...x, line: -1 }))];
        again = await read(d.name, count.bytes, signal, false, words, true);
        if (signal.aborted) return;
      } else if (g.whys[0]!.text === NO_NUMBERS) made.made.notes.push(g.whys[0]!);
      else {
        const { starts, source } = made.made;
        return refuse(g.whys.map((x) => {
          const from = x.line < 0 ? -1 : source[x.line]!;
          const part = from < 0 ? -1 : starts.reduce((n, s, k) => (s <= from ? k : n), 0);
          return { text: x.text, part, line: part < 0 ? -1 : from - starts[part]! };
        }));
      }
    }
    if (!again) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
    const said = await sliced(words ? checkWords(again, made.made) : checkPlaced(docs[0]!, again, made.made, joinNotice), alive);
    if (!said) return;
    if ('text' in said) return refuse([{ ...said, ...tookOver(made.made, said), part: docs.indexOf(said.side?.doc as NcPayload) }, ...(said.more ? [{ text: said.more, line: -1 }] : [])]);
    const rerun = rerunWhy(again, made.made);
    if (rerun) return refuse([rerun]);
    const over = await sliced(crossings(again, made.made, parts.map((x) => x.box), at, (k, t) => radiusOf(toolsAt(k))(oldTool(made.made, again!, k, t))), alive);
    if (!over || signal.aborted) return;
    const held = await fixtures(made.made, again, docs, at, alive);
    if (signal.aborted) return;
    show(made.made, again, docs, parts.map((x) => x.box), at, over, said.moves, count, held);
  }

  /** 630차: 부르기와 변수를 풀어 적은 것. 처음 프로그램과 움직임이 모두 같을 때만 쓴다 */
  async function flatten(name: string, bytes: Uint8Array, signal: AbortSignal, alive: () => boolean): Promise<Why | { doc: NcPayload; bytes: Uint8Array; source: Int32Array } | null> {
    const lost = { text: '지은 파일을 읽지 못했습니다.', line: -1 };
    const first = await read(name, bytes, signal, false, true);
    if (signal.aborted) return null;
    if (!first?.steps) return lost;
    const r = await sliced((words ? makeFlatWords : makeFlat)(first as never, bytes, FLAT), alive);
    if (!r) return null;
    if (!r.ok) return r.whys[0]!;
    const doc = await read(name, r.made.bytes, signal, false, true);
    if (signal.aborted) return null;
    if (!doc) return lost;
    const said = await sliced(sameUnfolded(first as never, doc as never, r.made, FLAT), alive);
    return said && ('text' in said ? said : { doc, bytes: r.made.bytes, source: r.made.source });
  }

  /** 626차: 프로그램마다 깎기 탭에서 놓은 고정구를 그 부품과 함께 옮겨, 합친 길이 거기에 닿는지. 볼 것이 없으면 null */
  async function fixtures(made: Joined, now: NcPayload, docs: readonly NcPayload[], at: readonly ([number, number] | null)[], alive: () => boolean): Promise<Held | null> {
    const pieces: FixturePiece[] = [];
    const items: Held['items'] = [];
    let [lost, clear] = [0, 0];
    docs.forEach((nc, k) => {
      const x = extras[k - 1];
      // 처음 읽은 것에서: 놓은 값은 그 프로그램의 좌표다
      const own = x?.nc ?? nc;
      const most = toolsAt(k).reduce((n, t) => Math.max(n, radiusOf(toolsAt(k))(t.number)), 0);
      const got = heldFixtures(nameOf(k), own.units, defaultStock({ stock: own.stock ?? null, cutBounds: own.cutBounds ?? null, units: own.units, moves: own.moves }, most));
      lost += got.lost;
      if (got.items.length) clear = Math.max(clear, got.clear);
      const frame = rotAxis(2, x?.turn ?? 0);
      [frame[9], frame[10]] = x?.wcs === MOVE ? [x.x ?? 0, x.y ?? 0] : (at[k] ?? [0, 0]);
      for (const f of got.items) {
        items.push({ part: k, name: f.name });
        for (const box of f.boxes) pieces.push({ item: items.length - 1, box, of: k + 1, frame });
      }
    });
    if (!pieces.length) return lost ? { items, rows: [], lost, seen: false } : null;
    if (at.some((x) => !x) || now.faces) return { items, rows: [], lost, seen: false };
    const { moves: m, arcs } = now;
    const { points, center } = seatedMoves(now, made, at as [number, number][]);
    const tools = new Map(docs.flatMap((_, k) => toolsAt(k).map((t) => [newTool(made, now, k, t.number), t.row.tool] as const)).reverse());
    const hits = fixtureHits({
      moves: { count: m.count, kind: m.kind, points, tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: center, arcPlane: arcs.plane, arcSweep: arcs.sweep },
      line: m.line,
      faces: null,
      views: [{ id: 0, back: null, pieces: pieces.map((_, i) => i) }],
      pieces,
      tools: [...tools].map(([number, tool]) => ({ number, tool })),
      defaultTool: { kind: 'flat', diameter: now.units === 'inch' ? 0.25 : 6, corner: 0, angle: 118 },
      tol: now.units === 'inch' ? 0.0005 : 0.01,
      clear,
    });
    const got = await sliced((function* () {
      for (;;) {
        const r = hits.next();
        if (r.done) return r.value;
        yield;
      }
    })(), alive);
    return { items, rows: (got?.rows ?? []).sort((a, b) => Number(b.touch) - Number(a.touch)), lost, seen: true };
  }

  function show(made: Joined, now: NcPayload, docs: readonly NcPayload[], boxes: readonly (JoinBox | null)[], at: readonly ([number, number] | null)[], over: { move: number; part: number; over: number }[], moves: number, numbered: Numbered | null, held: Held | null): void {
    const count = docs.length;
    const apart = docs.reduce((n, x) => n + totalTime(x.timeline), 0);
    const slots = kitSlots();
    const used = new Set(made.order.map((x) => x.name ?? x.tool));
    const most = made.order.reduce((n, x) => Math.max(n, x.tool < 100000 ? x.tool : 0), 0);
    const pairs: [number, number][] = [];
    boxes.forEach((a, i) => boxes.forEach((b, j) => {
      if (a && b && i < j && [0, 1].every((k) => a.min[k]! < b.max[k]! && b.min[k]! < a.max[k]!)) pairs.push([i, j]);
    }));
    const no2 = (k: number): HTMLElement => h('b', { translate: 'no' }, `${k + 1} ${nameOf(k)}`);
    const warn: HTMLElement[] = [
      ...pairs.map(([i, j]) => h('li', {}, no2(i), h('span', {}, ' · '), no2(j), h('span', {}, ' '), h('span', {}, '깎는 자리가 겹칩니다. 놓는 자리를 확인하십시오. 한 부품을 이어 깎는 프로그램이면 맞습니다.'))),
      ...(slots !== null && (used.size > slots || most > slots) ? [h('li', {}, h('span', {}, `공구가 ${fmtInt(used.size)}개이고 가장 큰 번호가 T${fmtInt(most)}입니다. 공구 준비표에 넣은 공구 자리는 ${fmtInt(slots)}개입니다.`))] : []),
      ...[...flats].map(([k, l]) => h('li', {}, no2(k), ' ', h('span', {}, `부프로그램과 변수를 풀어 적은 것을 합쳤습니다(${fmtInt((k ? extras[k - 1]!.nc : nc).source.lineCount)}줄 → ${fmtInt(l.length)}줄).`))),
      ...made.notes.map(why),
    ];
    const cell = (...c: (Node | string)[]): HTMLElement => h('td', { translate: 'no' }, ...c);
    const to = (a: string, b: string): string => (a === b ? a : `${a} → ${b}`);
    const numbers = docs.flatMap((_, k) =>
      toolsAt(k).map((t) => {
        const m = made.maps[k]!;
        const regs = (c: 'h' | 'd'): string => (made.regs[k]!.get(t.number)?.[c] ?? []).map((n) => to(`${c.toUpperCase()}${n}`, `${c.toUpperCase()}${m[c].get(n) ?? n}`)).join(' ');
        return h('tr', {}, cell(fmtInt(k + 1)), cell(t.name), cell(made.words ? to(t.number < 100000 ? String(t.number) : t.name, (made.words.called[k]!.get(t.number) ?? '').replace(/"/g, '')) : to(`T${t.number}`, `T${m.t.get(t.number) ?? t.number}`)), ...(made.words ? [] : [cell(regs('h')), cell(regs('d'))]));
      }),
    );
    const wcs = made.maps.flatMap((m, k) => [...m.wcs].filter(([a, b]) => a !== b).map(([a, b]) => h('li', {}, no2(k), ' ', h('span', { translate: 'no' }, `${a} → ${b}`))));
    const rows = made.rows;
    const change = (i: number): HTMLElement => {
      const x = rows[i]!;
      return h(
        'li',
        {},
        h(
          'div',
          { class: 'ce-change pl-change' },
          h('span', { class: 'ce-at' }, h('span', {}, `새 파일 ${fmtInt(x.at + 1)}번 줄`), ' · ', h('span', { translate: 'no' }, fmtInt(x.copy + 1))),
          ...(x.from >= 0 ? [h('del', { translate: 'no' }, sourceLine(docs[x.copy]!.source, x.from))] : []),
          h('ins', { translate: 'no' }, x.text),
        ),
      );
    };
    const seen = new Map<string, { line: number; part: number; over: number }>();
    for (const c of over) {
      const l = now.moves.line[c.move]!;
      if (!seen.has(`${l}:${c.over}`)) seen.set(`${l}:${c.over}`, { line: l, part: c.part, over: c.over });
    }
    const cross = [...seen.values()];
    const blind = at.some((x) => !x);
    out.replaceChildren(
      h('p', {}, h('b', {}, `부품 ${fmtInt(count)}개의 이동 ${fmtInt(moves)}개가 모두 처음 프로그램과 같습니다.`)),
      h('p', {}, h('span', {}, `공구 교환 ${fmtInt(made.swaps[0])}번 → ${fmtInt(made.swaps[1])}번`), ' · ', h('span', {}, `예상 시간 ${formatDuration(totalTime(now.timeline))}(따로 돌리면 모두 ${formatDuration(apart)})`)),
      ...(numbered ? [h('p', {}, h('span', {}, numberedText(numbered)), ...(numbered.refs.length ? [' ', h('span', {}, `번호를 가리키는 줄 ${fmtInt(numbered.refs.length)}개도 함께 고쳤습니다.`)] : []))] : []),
      ...(made.swaps[1] < made.swaps[0] && !app.settings.toolChangeSec ? [h('p', { class: 'ce-note' }, '정보 탭의 해석 설정에 공구 교환 시간을 넣지 않아, 줄어든 교환은 예상 시간에 들지 않았습니다.')] : []),
      ...(cross.length
        ? [
            h('h3', { class: 'ce-head' }, `급속이 다른 부품을 지나는 줄 ${fmtInt(cross.length)}개`),
            h('p', { class: 'ce-note' }, '그 부품의 윗면보다 낮게 지납니다. 윗면은 파일에 적힌 소재, 없으면 가장 높이 깎은 데입니다.'),
            ...(moreList(d, 'cross', h('ul', { class: 'rs-why' }), cross.length, 8, (i) => {
              const c = cross[i]!;
              return h('li', {}, h('span', { class: 'ce-at' }, h('span', {}, `새 파일 ${fmtInt(c.line + 1)}번 줄`)), ' ', h('code', { translate: 'no' }, sourceLine(now.source, c.line).trim().slice(0, 120)), ' ', h('span', { translate: 'no' }, `${c.part + 1} → ${c.over + 1}`));
            }).filter(Boolean) as HTMLElement[]),
          ]
        : [h('p', {}, blind ? '놓는 자리를 넣지 않은 프로그램이 있어, 겹치는지와 급속이 그 부품을 지나는지는 보지 않았습니다.' : '낮은 급속이 다른 부품을 지나지 않습니다.')]),
      ...heldSays(held, now),
      ...(warn.length ? [h('h3', { class: 'ce-head' }, '조심할 것'), h('ul', { class: 'rs-why' }, ...warn)] : []),
      ...(wcs.length ? [h('h3', { class: 'ce-head' }, '바뀐 작업 좌표계'), h('ul', { class: 'rs-why' }, ...wcs)] : []),
      h('h3', { class: 'ce-head' }, '공구와 보정 번호'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '공구와 보정 번호' }, h('thead', {}, h('tr', {}, h('th', {}, '프로그램'), h('th', {}, '이름'), h('th', { translate: 'no' }, 'T'), ...(words ? [] : [h('th', { translate: 'no' }, 'H'), h('th', { translate: 'no' }, 'D')]))), h('tbody', {}, ...numbers))),
      h('h3', { class: 'ce-head' }, '깎는 차례'),
      h('ol', { class: 'jn-order' }, ...runs(made).map((x) => h('li', {}, h('b', { translate: 'no' }, x.name ?? `T${x.tool}`), ...x.parts.flatMap((k) => [' ', file(`${fmtInt(k + 1)} ${nameOf(k)}`)])))),
      ...(blind ? [] : [picture(docs, boxes, at as [number, number][])]),
      h('h3', { class: 'ce-head' }, `바뀐 줄 ${fmtInt(rows.length)}개`),
      ...(moreList(d, 'join', h('ul', { class: 'ce-list' }), rows.length, FIRST, change).filter(Boolean) as HTMLElement[]),
      h('p', { class: 'ce-note' }, '좌표계마다의 원점과 새 번호의 길이 · 반지름 값을 기계에 넣고, 처음에는 이송을 낮춰 한 블록씩 돌리십시오. 공구 축은 부품이 바뀔 때마다 기계 끝까지 물립니다.'),
    );
    delete d.shown?.join;
    delete d.shown?.cross;
    ready = made.bytes;
    save.disabled = false;
    save.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  }
}

/** 합친 길이 고정구에 닿는 데 */
interface Held {
  items: { part: number; name: string }[];
  rows: FixtureRow[];
  /** 보지 못한 고정구의 수 */
  lost: number;
  seen: boolean;
}
function heldList(held: Held, now: NcPayload): HTMLElement[] {
  const u = now.units === 'inch' ? 'in' : 'mm';
  return held.rows.slice(0, HITS).map((r) => {
    const it = held.items[r.item]!;
    return h(
      'li',
      {},
      h('span', { class: 'ce-at' }, h('span', {}, `새 파일 ${fmtInt(r.line + 1)}번 줄`)),
      ' ',
      h('code', { translate: 'no' }, sourceLine(now.source, r.line).trim().slice(0, 120)),
      ' ',
      h('span', { translate: 'no' }, `T${r.tool}`),
      ' ',
      h('b', {}, PART[r.part]),
      ' → ',
      h('span', { translate: 'no' }, fmtInt(it.part + 1)),
      ' ',
      h('span', {}, it.name), ' · ', h('span', {}, r.touch ? `깊이 ${fmtNum(r.depth)} ${u}` : `틈 ${fmtNum(r.gap)} ${u}`),
    );
  });
}
function heldSays(held: Held | null, now: NcPayload): HTMLElement[] {
  if (!held) return [h('p', { class: 'ce-note' }, '깎기 탭에서 고정구를 놓은 프로그램이 없어, 바이스와 클램프에 닿는지는 보지 않았습니다.')];
  const touch = held.rows.filter((r) => r.touch).length;
  const more = held.rows.length - HITS;
  return [
    ...(held.seen
      ? [
          ...(touch ? [h('h3', { class: 'ce-head' }, `공구가 고정구에 닿음 ${fmtInt(touch)}곳`)] : [h('p', {}, `프로그램마다 놓은 고정구 ${fmtInt(held.items.length)}개에 닿지 않습니다.`, ...(held.rows.length ? [' ', h('span', {}, '아래는 가까이 지나는 곳입니다.')] : []))]),
          ...(held.rows.length ? [h('ul', { class: 'rs-why' }, ...heldList(held, now), ...(more > 0 ? [h('li', {}, `… ${fmtInt(more)}개 더`)] : []))] : []),
          h('p', { class: 'ce-note' }, '깎기 탭에서 프로그램마다 놓은 바이스와 클램프를 부품과 함께 옮겨 봤습니다. 원점의 높이는 모두 같다고 봤고, 소재 상자는 파일에 적힌 것이나 절삭 범위로 봤습니다.'),
        ]
      : held.items.length ? [h('p', { class: 'ce-note' }, '놓는 자리를 모르거나 여러 면을 깎는 프로그램이 있어, 고정구에 닿는지는 보지 않았습니다.')] : []),
    ...(held.seen && now.compRuns?.length ? [h('p', { class: 'ce-note' }, '반경 보정을 켠 이동은 적힌 길로 봤습니다. 공구는 거기서 보정한 만큼 떨어져 지나갑니다.')] : []),
    ...(held.lost ? [h('p', { class: 'ce-note' }, `보지 못한 고정구가 ${fmtInt(held.lost)}개 있습니다(파일에서 고른 모양, 다른 면에 놓은 것).`)] : []),
  ];
}

const radiusOf = (tools: readonly KitTool[]) => (t: number): number => {
  const row = tools.find((x) => x.number === t)?.row;
  return row && row.diameterFrom !== 'default' ? row.tool.diameter / 2 : 0;
};
/** 프로그램 k의 공구 번호가 새 파일에서 가는 번호와, 그 거꾸로 */
const newTool = (made: Joined, now: NcPayload, k: number, t: number): number => {
  const name = made.words?.called[k]!.get(t);
  return name === undefined ? (made.maps[k]!.t.get(t) ?? t) : calledTool(now, name);
};
function oldTool(made: Joined, now: NcPayload, k: number, t: number): number {
  for (const old of made.maps[k]!.t.keys()) if (newTool(made, now, k, old) === t) return old;
  return t;
}
/** 공구를 바꾸지 않고 이어 깎는 것끼리 묶는다 */
function runs(made: Joined): { tool: number; name?: string; parts: number[] }[] {
  const out: ReturnType<typeof runs> = [];
  for (const x of made.order) {
    const last = out[out.length - 1];
    if (last && !x.swap) last.parts.push(x.part);
    else out.push({ tool: x.tool, ...(x.name ? { name: x.name } : {}), parts: [x.part] });
  }
  return out;
}

/** 위에서 본 부품들: 깎는 길과 네모, 몇 번째 프로그램인지. 점은 그림의 칸보다 촘촘하게 두지 않는다 */
function picture(docs: readonly NcPayload[], boxes: readonly (JoinBox | null)[], at: readonly [number, number][]): HTMLElement {
  const box = [0, 0, 0, 0];
  for (const b of boxes) if (b) for (const k of [0, 1]) [box[k], box[k + 2]] = [Math.min(box[k]!, b.min[k]!), Math.max(box[k + 2]!, b.max[k]!)];
  const size = Math.max(box[2]! - box[0]!, box[3]! - box[1]!, 1e-6) * 1.1;
  const [ox, oy] = [(box[0]! + box[2]!) / 2 - size / 2, (box[1]! + box[3]!) / 2 + size / 2];
  const n = (v: number): number => Math.round((v / size) * 4000) / 10;
  const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const svg = el('svg', { viewBox: '0 0 400 400', role: 'img', 'aria-label': uiText('위에서 본 부품들의 자리') });
  docs.forEach((nc, k) => {
    const { moves: m, arcs } = nc;
    const [dx, dy] = at[k]!;
    const parts: string[] = [];
    let [lx, ly, pen] = [NaN, NaN, false];
    const put = (x: number, y: number, force = false): void => {
      const [a, b] = [n(x + dx - ox), n(oy - y - dy)];
      if (!force && Math.abs(a - lx) < 0.5 && Math.abs(b - ly) < 0.5) return;
      parts.push(`${force ? 'M' : 'L'}${a} ${b}`);
      [lx, ly] = [a, b];
    };
    for (let i = 0; i < m.count; i++) {
      const p = i * 3;
      if (!m.kind[i]) {
        pen = false;
        continue;
      }
      if (!pen) put(m.points[p]!, m.points[p + 1]!, true);
      pen = true;
      const g = m.arc[i]!;
      if (g >= 0 && !arcs.plane[g]) {
        const [cx, cy] = [arcs.center[g * 3]!, arcs.center[g * 3 + 1]!];
        const [x, y] = [m.points[p]! - cx, m.points[p + 1]! - cy];
        const steps = Math.max(2, Math.ceil(Math.abs(arcs.sweep[g]!) / 0.2));
        for (let q = 1; q < steps; q++) {
          const t = (arcs.sweep[g]! * q) / steps;
          put(cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t));
        }
      }
      put(m.points[p + 3]!, m.points[p + 4]!);
    }
    const b = boxes[k];
    if (b) svg.append(el('rect', { class: 'jn-box', x: n(b.min[0] - ox), y: n(oy - b.max[1]), width: n(b.max[0] - b.min[0]), height: n(b.max[1] - b.min[1]) }));
    svg.append(el('path', { class: 'now', d: parts.join('') }));
    if (b) {
      const t = el('text', { class: 'jn-no', x: n((b.min[0] + b.max[0]) / 2 - ox), y: n(oy - (b.min[1] + b.max[1]) / 2) });
      t.textContent = fmtInt(k + 1);
      t.setAttribute('translate', 'no');
      svg.append(t);
    }
  });
  const f = h('figure', { class: 'rs-fig pl-fig' });
  f.append(svg, h('figcaption', {}, '위에서 본 부품들의 자리입니다. 점선은 공구 반지름까지 넣은 깎는 범위, 수는 몇 번째 프로그램인지입니다.'));
  return f;
}
