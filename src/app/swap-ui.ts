/**
 * 640차: 공구 바꿔 보기 — 공구 탭의 단추를 누를 때 받는 조각. 셈은 src/swap.ts, S와 F를 고친 글은 src/swap-feeds.ts, 깎아 보는 것은 깎기 탭의 값 그대로(sim.ts swapParts · swapNeed)와 모양 견주기의 워커.
 *
 * - 프로그램의 공구 하나와 가진 공구들을 견줘, 되는 것부터 늘어놓는다: 그대로 쓸 수 있음 · 값을 바꾸면 쓸 수 있음 · 아직 모름 · 쓸 수 없음. 앱이 짐작하는 값은 없고, 모르는 것이 있으면 써도 된다고 하지 않는다.
 * - 가진 공구는 공구함마다 이 브라우저에 기억하고(늘 mm로) 파일로 주고받는다.
 * - 값을 바꾼 파일(S · F, 641차부터 프로그램이 적은 보정 값과 드릴의 Z)은 다시 읽어 길과 다른 공구의 값이 처음과 같을 때만 저장할 수 있다.
 */
import './edit.css';
import { holeTools } from '../holes';
import type { KitNeed } from '../kit';
import { FLAG_MACHINE_EST, MOVE_RAPID } from '../model';
import { toFacePoint } from '../sim/face';
import { cutStages, lengthOf } from '../sim/load';
import type { ShapeInput, ShapeResult } from '../sim/shape';
import type { CompAs } from '../sim/via';
import type { ShapeReply } from '../sim/shape-protocol';
import { OWN_KINDS, SWAP_ORDER, condsOf, firstLook, judgeSwap, opsOf, ownFamily, placesOf, prepareSwap, simOf, tipOf, wasOf, type OwnKind, type OwnTool, type SwapAnswer, type SwapCond, type SwapFacts, type SwapPlace, type SwapSay, type SwapState, type WasTool } from '../swap';
import { slotIn } from '../swap-depth';
import { makeSpeeds, sameButSpeed, type SwapMore } from '../swap-feeds';
import { ownAt, plainNc, seatOpts } from '../seats';
import { sourceLine, sourceText } from '../text';
import { bookBar, readBook, type Book } from './book-ui';
import { ParseWorkerClient } from './client';
import { lineIn } from './comp-ui';
import { sliced } from './compare-ui';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { bytesOf, moreList, withExport } from './doc-late';
import { h, loadDone, loadFailed, mixSpan } from './dom';
import { readJson, toolName } from './faces';
import { mix } from './filetext';
import { COUNT, SIZE, formOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { SWAP } from './kit-ui';
import type { LoadCell } from './load-ui';
import type { InfoPanel } from './panel-info';
import { errorParts, workerFault, type NcPayload } from './protocol';
import { plain, saveValue, settingsOpenOptions } from './settings';
import { bluntOf } from './shape-setup';
import type { SimView, SwapPart } from './sim';
import { openModal } from './url-dialog';

const KIND: Record<OwnKind, string> = { flat: '평 엔드밀', ball: '볼 엔드밀', bull: '불 노즈', drill: '드릴', cone: '센터 · 모따기', tap: '탭', ream: '리머' };
const STATE: Record<SwapState, string> = { ok: '그대로 쓸 수 있음', change: '값을 바꾸면 쓸 수 있음', ask: '아직 모름', no: '쓸 수 없음' };
/** 두 겉의 거리가 이 안이면 같다고 본다(mm). 깎은 모양 견주기와 같은 값 */
const TOL = 0.0127;
const TOLS = [0.002, 5] as const;
const FILES = 200;
const PRINTED = 12;

// ───────────────────────── 기억하는 값 ─────────────────────────

const BOX_KEY = 'opencad-nc.toolbox';
interface Box {
  tools: OwnTool[];
}
const numIn = (v: unknown): number | null => (typeof v === 'number' && v > 0 && v < 1e6 ? v : null);
const toolIn = (v: Record<string, unknown>): OwnTool => ({
  name: typeof v.name === 'string' ? v.name.slice(0, 60) : '',
  kind: OWN_KINDS.find((k) => k === v.kind) ?? 'flat',
  dia: numIn(v.dia),
  corner: numIn(v.corner),
  angle: numIn(v.angle),
  teeth: numIn(v.teeth),
  flute: numIn(v.flute),
  shank: numIn(v.shank),
  reach: numIn(v.reach),
  holder: numIn(v.holder),
  pitch: numIn(v.pitch),
});
const boxIn = (v: unknown): Box => ({ tools: plain(v) && Array.isArray(v.tools) ? v.tools.filter(plain).map(toolIn) : [] });
/** 처음의 빈 공구함 */
const blankBox = (): Book<Box> => ((use) => ({ use, list: { [use]: { tools: [] } } }))(`${uiText('공구함')} 1`);
const readBox = (): Book<Box> => {
  const { use, list } = readBook(BOX_KEY, boxIn);
  return use ? { use, list } : blankBox();
};
const KEY = 'opencad-nc.swap';
/** 지금 공구의 값 가운데 직접 넣은 것(문서의 단위) */
interface Fix {
  dia: number | null;
  teeth: number | null;
  angle: number | null;
}
interface Saved {
  /** 주축의 최고 회전수와 허용할 차이(mm) */
  most: number | null;
  tol: number | null;
  docs: Record<string, Record<string, Fix>>;
}
const readSaved = (): Saved => {
  const v = readJson<Record<string, unknown>>(KEY, {});
  const fixes = (x: unknown): Record<string, Fix> => (plain(x) ? Object.fromEntries(Object.entries(x).flatMap(([k, f]) => (plain(f) ? [[k, { dia: numIn(f.dia), teeth: numIn(f.teeth), angle: numIn(f.angle) }]] : []))) : {});
  return { most: numIn(v.most), tol: numIn(v.tol), docs: Object.fromEntries(Object.entries(plain(v.docs) ? v.docs : {}).map(([k, x]) => [k, fixes(x)])) };
};

// ───────────────────────── 깎아 보기 ─────────────────────────

/** 모양 견주기의 워커 하나로 한 번. 그만두면 null */
function shapeOnce(input: ShapeInput, say: (done: number) => void, signal: AbortSignal): Promise<ShapeResult | null> {
  return new Promise((done, fail) => {
    const w = new Worker(new URL('../worker/shape.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-shape' });
    const end = (run: () => void): void => {
      w.terminate();
      signal.removeEventListener('abort', stop);
      run();
    };
    const stop = (): void => end(() => done(null));
    signal.addEventListener('abort', stop);
    w.onmessage = ({ data: m }: MessageEvent<ShapeReply>) => {
      if (m.type === 'progress') say(m.done);
      else if (m.type === 'done') end(() => done(m.result));
      else if (m.type === 'failed') end(() => fail(new Error(m.why)));
    };
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      end(() => fail(new Error(workerFault(ev, '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'))));
    };
    w.postMessage(input);
  });
}

/** 가진 공구 하나의 답 */
interface Row {
  own: OwnTool;
  answer: SwapAnswer;
  facts: SwapFacts | null;
  conds: SwapCond[];
  /** 허용치 안에서 벽마다 어긋나는 만큼(없으면 0) */
  slight: number;
}
interface Solved {
  number: number;
  was: WasTool;
  rows: Row[];
  /** 갈래가 달라 보지 않은 공구의 수 */
  others: number;
  guessed: boolean;
  /** 641차: 소재 윗면(면이 여럿이면 null) */
  top: number | null;
}

export function startSwap(p: InfoPanel, d: NcDoc): void {
  const nc = d.nc!;
  const { moves: m } = nc;
  const inch = nc.units === 'inch';
  const u = unitLabel(d.scene.units);
  const mm = inch ? 25.4 : 1;
  const digits = inch ? 4 : 3;
  const len = (v: number): string => fmtNum(v, digits);
  let box = readBox();
  let set = readSaved();
  let job: AbortController | null = null;
  let done: Solved | null = null;
  let ready: (() => void) | null = null;
  let live = true;
  /** 깎는 이동이 있는 공구 */
  const numbers = [...new Set(Array.from({ length: m.count }, (_, i) => (m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST) ? m.tool[i]! : -1)))].filter((n) => n >= 0);
  let number = numbers[0] ?? -1;

  const putBox = (next: Book<Box>): void => {
    const was = box;
    box = next;
    saveValue(BOX_KEY, box, was, readBox);
  };
  const tools = (): OwnTool[] => box.list[box.use]!.tools;
  const putTools = (l: OwnTool[]): void => putBox({ ...box, list: { ...box.list, [box.use]: { tools: l } } });
  const put = (next: Partial<Saved>): void => {
    const was = set;
    set = { ...set, ...next };
    saveValue(KEY, set, was, readSaved);
  };
  const fixOf = (): Fix => set.docs[d.name]?.[number] ?? { dia: null, teeth: null, angle: null };
  const putFix = (f: Partial<Fix>): void => {
    const { [d.name]: own = {}, ...rest } = set.docs;
    const old = Object.entries(rest);
    put({ docs: { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), [d.name]: { ...own, [number]: { ...fixOf(), ...f } } } });
  };

  // ── 상자 ──
  const about = h('p', {}, '프로그램이 부르는 공구가 없을 때 가진 다른 공구를 끼워도 되는지 봅니다. 두 공구로 끝까지 깎은 모양을 견주고, 보정 값과 회전수와 이송을 얼마로 바꿀지 셈합니다. 앱이 짐작하는 값은 없고, 모르는 것이 있으면 써도 된다고 하지 않습니다.');
  const { num, text, pick, row, field } = formOf(() => stale());
  const [wasForm, ownForm] = [h('div', { class: 'pl-form' }), h('div', { class: 'pl-form' })];
  const told = h('p', { class: 'hint', role: 'status' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const made = h('div', { tabindex: -1 });
  const button = (label: string, look: string, off = false): HTMLButtonElement => h('button', { class: look, type: 'button', disabled: off }, label);
  const go = button('써도 되는지 보기', 'btn small');
  const stop = button('그만두기', 'btn small');
  const save = button('새 파일로 저장', 'tbtn primary', true);
  const print = button('인쇄', 'tbtn outline', true);
  const csv = button('CSV로 저장', 'tbtn outline', true);
  const no = button('닫기', 'tbtn outline');
  const add = button('공구 더하기', 'btn small');
  stop.hidden = true;
  const head = (t: string): HTMLElement => h('h3', { class: 'ce-head' }, t);

  const label = (n: number): HTMLElement => {
    const [t, named] = toolName(d, n);
    const own = n < 100000 ? (nc.tools.find((x) => x.number === n)?.name ?? '') : '';
    return h('span', { translate: named !== undefined ? 'no' : null }, t, ...(own ? [' ', h('span', { translate: 'no' }, own)] : []));
  };
  const at = (line: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line)));
    b.addEventListener('click', () => {
      leave();
      p.host.selectLine(line, undefined, true);
    });
    return b;
  };
  /** 화면에서는 누르는 줄, 종이에서는 글 */
  type Line = (line: number) => Node;

  function drawWas(): void {
    const f = fixOf();
    const el = pick('프로그램의 공구', String(number), numbers.map((n) => [String(n), label(n).textContent!]), (v) => {
      number = Number(v);
      drawWas();
      stale();
      wasForm.querySelector<HTMLElement>('select')?.focus({ preventScroll: true });
    });
    for (const o of el.options) o.translate = false;
    wasForm.replaceChildren(
      row('프로그램의 공구', h('span', {}, '프로그램의 공구'), el),
      row(
        '파일에 없는 값',
        h('span', {}, '파일에 없는 값'),
        num('프로그램의 공구의 지름', `지름(${u})`, f.dia, SIZE, (dia) => putFix({ dia })),
        num('프로그램의 공구의 날 수', '날 수', f.teeth, COUNT, (teeth) => putFix({ teeth })),
        num('프로그램의 공구의 끝각', '끝각(°)', f.angle, SIZE, (angle) => putFix({ angle: angle !== null && angle < 180 ? angle : null })),
      ),
      // 621차의 물음과 같은 칸: 깎기 탭의 「반경 보정」도 함께 바뀐다
      ...(nc.compRuns?.length
        ? [
            row(
              '보정을 켠 줄에 적힌 길',
              h('span', {}, '보정을 켠 줄에 적힌 길'),
              pick('보정을 켠 줄에 적힌 길', d.compAs ?? '', [['', '모름(앱이 정함)'], ['outline', '도면의 윤곽(공구 반지름만큼 옮겨 깎음)'], ['center', '공구 중심의 길(그대로 깎음)']], (as) => {
                stale();
                if (as) d.compAs = as as CompAs;
                else delete d.compAs;
                // 깎기를 켜 두었으면 거기도 새 길로
                void p.host.simLoader!().then((view) => (view as unknown as SimView).compChanged(), (e: unknown) => console.error(e));
              }),
            ),
          ]
        : []),
      row(
        '한도',
        h('span', {}, '한도'),
        num('주축의 최고 회전수', '주축의 최고 회전수', set.most, COUNT, (most) => put({ most })),
        num('허용할 차이', `허용할 차이(${u})`, set.tol === null ? null : Number((set.tol / mm).toPrecision(6)), SIZE, (v) => put({ tol: v === null ? null : Math.min(TOLS[1], Math.max(TOLS[0], v * mm)) }), fmtNum(TOL / mm, 4)),
      ),
      h('p', { class: 'ce-note' }, '파일과 깎기 탭의 공구 표에 있는 값은 비워 두십시오. 허용할 차이는 두 겉 사이의 거리입니다.'),
    );
  }
  function drawOwn(): void {
    const again = (sel?: string): void => {
      drawOwn();
      stale();
      if (sel) ownForm.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
    };
    const bar = bookBar<Box>({
      word: '공구함',
      say: { name: '공구함의 이름', add: '공구함 더하기', drop: '공구함 지우기', dropped: '공구함과 그 공구를 지웠습니다.', save: '공구함을 파일로 저장', saved: '공구함을 파일로 저장했습니다.', load: '공구함 파일 열기…', alien: '이 앱에서 저장한 공구함 파일이 아닙니다.' },
      mark: 'opencad-nc-toolbox',
      tail: '.toolbox.json',
      field: 'boxes',
      get: () => box,
      put: (next) => putBox(next.use ? next : blankBox()),
      one: boxIn,
      again: () => again('select'),
      alive: () => live,
      touch: p.host.touch,
    });
    const edit = (i: number, patch: Partial<OwnTool>): void => putTools(tools().map((t, k) => (k === i ? { ...t, ...patch } : t)));
    const long = (i: number, says: string, name: string, shown: string, v: number | null, key: 'dia' | 'corner' | 'flute' | 'shank' | 'reach' | 'holder'): HTMLElement => num(`${says} ${name}`, `${shown}(${u})`, v === null ? null : Number((v / mm).toPrecision(8)), SIZE, (n) => edit(i, { [key]: n === null ? null : n * mm }));
    ownForm.replaceChildren(
      ...bar,
      ...tools().map((t, i) => {
        const says = `가진 공구 ${fmtInt(i + 1)}`;
        const drop = button('빼기', 'btn small');
        drop.addEventListener('click', () => {
          putTools(tools().filter((_, k) => k !== i));
          again();
          add.focus({ preventScroll: true });
        });
        const fam = ownFamily(t.kind);
        return row(
          says,
          h('span', {}, says),
          text(`${says} 이름`, '이름', t.name, (name) => edit(i, { name })),
          field(
            '갈래',
            pick(`${says} 갈래`, t.kind, OWN_KINDS.map((k) => [k, KIND[k]]), (kind) => {
              edit(i, { kind: kind as OwnKind });
              again(`select[aria-label="${says} 갈래"]`);
            }),
          ),
          long(i, says, '지름', '지름', t.dia, 'dia'),
          t.kind === 'bull' ? long(i, says, '코너 R', '코너 R', t.corner, 'corner') : null,
          t.kind === 'drill' || t.kind === 'cone' ? num(`${says} 끝각`, '끝각(°)', t.angle, SIZE, (angle) => edit(i, { angle: angle !== null && angle < 180 ? angle : null })) : null,
          t.kind === 'tap' ? num(`${says} 피치`, '피치(mm)', t.pitch, SIZE, (pitch) => edit(i, { pitch })) : null,
          fam === 'mill' || fam === 'cone' ? num(`${says} 날 수`, '날 수', t.teeth, COUNT, (teeth) => edit(i, { teeth })) : null,
          long(i, says, '날 길이', '날 길이', t.flute, 'flute'),
          long(i, says, '홀더 밖 길이', '홀더 밖 길이', t.reach, 'reach'),
          long(i, says, '자루 지름', '자루 지름', t.shank, 'shank'),
          long(i, says, '홀더 지름', '홀더 지름', t.holder, 'holder'),
          drop,
        );
      }),
      h('p', { class: 'ce-note' }, '홀더 밖 길이는 공구 끝에서 홀더까지입니다. 자루 지름을 비우면 날과 같은 굵기로 봅니다. 공구함은 이 브라우저에 기억하고 파일로 주고받습니다.'),
      h('div', { class: 'share-actions' }, add, go, stop),
    );
  }

  /** 값을 고쳤다: 앞의 답은 묵은 것이다 */
  function stale(): void {
    job?.abort();
    job = null;
    stop.hidden = true;
    done = null;
    ready = null;
    for (const b of [save, print, csv]) b.disabled = true;
    out.replaceChildren();
    made.replaceChildren();
    told.textContent = tools().length ? '' : '가진 공구를 하나는 더하십시오.';
  }
  const leave = (): void => {
    live = false;
    job?.abort();
    close();
  };

  // ───────────────────────── 말 ─────────────────────────

  const ownText = (o: OwnTool): (Node | string)[] => [
    ...(o.name ? [h('b', { translate: 'no' }, o.name), ' · '] : []),
    h('span', {}, KIND[o.kind]),
    ' ',
    h('span', { translate: 'no' }, [o.dia ? `ø${len(o.dia / mm)}` : '', o.kind === 'bull' && o.corner ? `R${len(o.corner / mm)}` : '', o.angle && (o.kind === 'drill' || o.kind === 'cone') ? `${fmtNum(o.angle)}°` : '', o.kind === 'tap' && o.pitch ? `P${fmtNum(o.pitch, 3)}` : ''].filter(Boolean).join(' ')),
  ];
  const fText = (v: number, rev: boolean): string => fmtNum(v, rev ? 4 : v >= 100 ? 0 : 2).replaceAll(',', '');
  const condText = (c: SwapCond): string => `S${c.spin} F${fText(c.feed, c.rev)} → ${c.spin2 === null ? '?' : `S${c.spin2}`} ${c.feed2 === null ? 'F?' : `F${fText(c.feed2, c.rev)}`}`;
  function sayText(x: SwapSay, r: Row, go: Line): Node[] {
    const [a = 0, b = 0] = x.v;
    const s = (t: string): Node => h('span', {}, t);
    switch (x.code) {
      case 'family': return [s('갈래가 다른 공구입니다.')];
      case 'hole': return [s(`구멍의 지름이 공구의 지름입니다(프로그램 Ø${len(a)}, 가진 공구 Ø${len(b)}).`)];
      case 'pitch': return [s(`나사의 피치가 다릅니다(${fmtNum(a, 3)} → ${fmtNum(b, 3)} mm).`)];
      case 'more': return [s(`더 깎는 데 ${fmtInt(b)}곳, 가장 크게 ${len(a)} ${u}`)];
      case 'less': return [s(`살이 남는 데 ${fmtInt(b)}곳, 가장 크게 ${len(a)} ${u}`)];
      case 'short': return [s(`날 길이가 ${len(a - b)} ${u} 모자라 자루가 소재에 닿습니다(있어야 하는 길이 ${len(a)}).`)];
      case 'reach': return [s(`홀더 밖 길이가 ${len(a - b)} ${u} 모자라 홀더가 소재에 닿습니다(있어야 하는 길이 ${len(a)}).`)];
      case 'alarm': return [s(`보정을 켠 길에 이 공구보다 작은 안쪽 원호나 짧은 요소가 ${fmtInt(a)}곳 있습니다. 기계가 알람으로 멈추거나 파고듭니다.`)];
      case 'dial':
        return r.facts!.dials.filter((q) => Math.abs(q.to - q.from) > 1e-9).flatMap((q, k): Node[] => [
          ...(k ? [document.createTextNode(' ')] : []),
          s(q.where === 'table' ? `공구 표의 반지름을 바꿉니다: ${len(q.from)} → ${len(q.to)}` : q.where === 'program' ? `프로그램이 적은 보정 값을 고칩니다: ${len(q.from)} → ${len(q.to)}` : `기계의 보정 ${q.slot}: 반지름 ${len(q.from)} → ${len(q.to)}(지름으로 넣는 기계면 ${len(q.from * 2)} → ${len(q.to * 2)})`),
          document.createTextNode(' '),
          go(q.line),
          ...(q.shared ? [document.createTextNode(' '), h('b', {}, '이 칸은 다른 공구도 씁니다. 비어 있는 번호에 값을 넣고 프로그램의 D를 그 번호로 고치십시오.')] : []),
        ]);
      case 'inside': return [h('b', {}, `안쪽 귀 ${fmtInt(a)}곳이 더 파입니다: 반지름 ${len(b)} → ${len(x.v[2]!)}, 가장 크게 ${len(x.v[3]!)} ${u}.`), document.createTextNode(' '), s('도면에 귀의 반지름이 있으면 확인하십시오.')];
      case 'floor': return [h('b', {}, `벽과 바닥 사이 귀의 반지름이 달라집니다: ${len(a)} → ${len(b)} ${u}.`), document.createTextNode(' '), s('도면에 귀의 반지름이 있으면 확인하십시오.')];
      case 'depth': return [s(a > 0 ? `끝각이 다릅니다(${fmtNum(b)}° → ${fmtNum(x.v[2]!)}°). 온 지름의 깊이를 지키려면 Z를 ${len(a)} ${u} 더 깊게 고칩니다.` : `끝각이 다릅니다(${fmtNum(b)}° → ${fmtNum(x.v[2]!)}°). 온 지름의 깊이를 지키려면 Z를 ${len(-a)} ${u} 더 얕게 고칩니다.`)];
      case 'speed': return [s('회전수와 이송을 아래 표의 값으로 바꿉니다.')];
      case 'wasDia': return [s('프로그램에 이 공구의 지름이 없습니다. 「파일에 없는 값」에 넣으십시오.')];
      case 'wasKind': return [s('프로그램에 날 끝의 꼴이 없습니다. 깎기 탭의 공구 표에서 고르십시오.')];
      case 'wasAngle': return [s(`프로그램에 끝각이 없어 ${fmtNum(a)}°로 봤습니다. 맞는 값을 「파일에 없는 값」에 넣으십시오.`)];
      case 'wasTeeth': return [s('프로그램에 날 수가 없어 이송을 셈하지 못했습니다. 「파일에 없는 값」에 넣으십시오.')];
      case 'wasPitch': return [s('프로그램에서 이 탭의 피치를 알 수 없습니다.')];
      case 'dia': return [s('가진 공구의 지름을 넣지 않았습니다.')];
      case 'corner': return [s('가진 공구의 코너 R을 넣지 않았습니다.')];
      case 'angle': return [s('가진 공구의 끝각을 넣지 않았습니다.')];
      case 'teeth': return [s('가진 공구의 날 수를 넣지 않아 이송을 셈하지 못했습니다.')];
      case 'pitchOwn': return [s('가진 탭의 피치를 넣지 않았습니다.')];
      case 'flute': return [s(x.v.length ? `날 길이를 넣지 않았거나 닿는지 잴 수 없습니다(넉넉한 길이 ${len(a)} ${u}).` : '날 길이를 넣지 않았습니다.')];
      case 'holder': return [s(x.v.length ? `홀더 밖 길이나 홀더 지름을 넣지 않아 홀더가 닿는지 모릅니다(넉넉한 길이 ${len(a)} ${u}).` : '홀더 밖 길이를 넣지 않았습니다.')];
      case 'comp': return [s('반경 보정 값을 모르는 길이 있어 두 모양을 견줄 수 없습니다. 「보정을 켠 줄에 적힌 길」을 고르십시오.'), document.createTextNode(' '), go(a)];
      case 'miter': return [s(`공구 중심의 길에 음수의 보정을 넣으면 귀를 도는 법이 기계마다 다릅니다. 안쪽 귀를 ${len(a)} ${u}까지 더 팔 수 있습니다.`)];
      case 'unseen': return [s(`깎아 보지 못한 이동이 ${fmtInt(a)}개 있습니다.`)];
      case 'thread': return [s('나사 밀링 공구는 날의 꼴을 몰라 답하지 않습니다.')];
      case 'spin': return [s('회전수를 적지 않은 길이 있습니다.')];
    }
  }
  const placeText = (x: SwapPlace, go: Line, corner = false): Node[] => [
    h('b', {}, corner ? '안쪽 귀가 더 파임' : x.more ? '더 깎음' : '덜 깎음'),
    document.createTextNode(' '),
    h('span', {}, `${len(x.gap)} ${u}`),
    document.createTextNode(' · '),
    h('span', {}, `높이 ${len(x.high)}`),
    document.createTextNode(' · '),
    h('span', { translate: 'no' }, `X${len(x.at[0])} Y${len(x.at[1])} Z${len(x.at[2])}`),
    ...(x.move < 0 ? [] : [document.createTextNode(' · '), go(m.line[x.move]!)]),
  ];
  const opText = (o: ReturnType<typeof opsOf>[0], go: Line): HTMLElement =>
    h('li', {}, go(m.line[o.first]!), ' ', h('span', {}, o.lost ? '반경 보정 값을 모르는 길이 있습니다.' : o.dial && o.plain > 1e-9 ? '반경 보정을 켠 길과 공구의 가운데 길이 섞여 있습니다. 가운데 길은 지름이 다르면 벽이 어긋납니다.' : o.dial ? '반경 보정을 켠 길입니다. 보정 값을 바꾸면 벽이 그대로 나옵니다. 안쪽 귀는 굵은 공구면 살이 남고 가는 공구면 더 파입니다.' : o.plain ? '공구의 가운데 길이 적혀 있습니다. 지름이 다르면 벽이 반지름의 차이만큼 어긋납니다.' : `구멍 ${fmtInt(o.holes)}개를 뚫습니다.`));

  /** 프로그램이 스스로 적어, 새 파일에서 고칠 수 있는 보정 값인가 */
  const written = (q: SwapFacts['dials'][0]): boolean => q.where === 'program' && Math.abs(q.to - q.from) > 1e-9 && slotIn({ source: q.slot, line: q.line }) !== null;
  /** S와 F 말고 새 파일에서 고칠 것이 있나 */
  const inFile = (r: Row): boolean => r.answer.change.some((x) => x.code === 'depth') || !!r.facts?.dials.some(written);
  /** 답 하나 */
  function item(r: Row, s: Solved, go: Line, screen: boolean, i: number): HTMLElement {
    const { answer: a, facts } = r;
    const list = (l: readonly SwapSay[]): HTMLElement[] => l.map((x) => h('li', {}, ...sayText(x, r, go)));
    const [places, corners] = [facts?.places ?? [], facts?.corners ?? []];
    // 쓸 수 없는 공구에 바꿀 값을 적으면 바꾸면 된다고 읽힌다(CSV에는 둔다)
    const changed = a.state === 'no' ? [] : r.conds.filter((c) => c.spin2 !== c.spin || c.feed2 !== c.feed);
    const items = (name: string, n: number, make: (k: number) => HTMLElement): Node[] => (screen ? (moreList(d, `${name} ${i}`, h('ul', { class: 'rs-why' }), n, 5, make).filter(Boolean) as HTMLElement[]) : [h('ul', {}, ...Array.from({ length: Math.min(n, PRINTED) }, (_, k) => make(k)), ...(n > PRINTED ? [h('li', {}, `… ${fmtInt(n - PRINTED)}개 더`)] : []))]);
    const build = button('값을 바꾼 새 파일 짓기', 'btn small');
    build.addEventListener('click', () => void write(r, s));
    return h(
      'section',
      { class: `sw-one sw-${a.state}` },
      h('h4', {}, h('span', { class: 'sw-state' }, STATE[a.state]), ' ', ...ownText(r.own)),
      ...(a.no.length || a.ask.length || a.change.length || a.note.length ? [h('ul', { class: screen ? 'rs-why' : null }, ...list(a.no), ...list(a.ask), ...(a.state === 'no' ? [] : list(a.change)), ...list(a.note))] : [h('p', {}, '두 공구로 깎은 모양이 같고, 회전수와 이송도 그대로입니다.')]),
      ...(r.slight ? [h('p', { class: 'ce-note' }, `벽은 허용할 차이 안에서 ${len(r.slight)} ${u}까지 다를 수 있습니다.`)] : []),
      ...(places.length ? items('swap', places.length, (k) => h('li', {}, ...placeText(places[k]!, go))) : []),
      ...(corners.length ? items('swap-in', corners.length, (k) => h('li', {}, ...placeText(corners[k]!, go, true))) : []),
      ...(changed.length
        ? [
            h(
              'div',
              { class: screen ? 'table-wrap' : null },
              h('table', { class: screen ? 'grid ce-table' : null, 'aria-label': '회전수와 이송' }, h('thead', {}, h('tr', {}, h('th', {}, '회전수와 이송'), h('th', {}, '처음 줄'), h('th', {}, '비고'))), h('tbody', {}, ...changed.map((c) => h('tr', {}, h('td', { translate: 'no' }, condText(c)), h('td', {}, go(m.line[c.move]!)), h('td', {}, c.capped ? '주축의 한도에 맞춤. 절삭 속도가 처음보다 느림' : ''))))),
            ),
          ]
        : []),
      ...(screen && a.state !== 'no' && (changed.length || inFile(r)) && r.conds.every((c) => c.spin2 !== null && c.feed2 !== null) ? [h('div', { class: 'share-actions' }, build)] : []),
      ...(screen && a.state === 'change' && !changed.length && !inFile(r) ? [h('p', { class: 'ce-note' }, '보정 값이 기계에만 있어 이 파일에는 고칠 줄이 없습니다.')] : []),
    );
  }
  function answer(s: Solved, go: Line, screen: boolean): HTMLElement[] {
    const note = (t: string): HTMLElement => h('p', { class: screen ? 'ce-note' : 'sheet-note' }, t);
    const title = (t: string): HTMLElement => (screen ? head(t) : h('h2', {}, t));
    const { nc: of } = d;
    const g = { ...m, arcCenter: of!.arcs.center, arcPlane: of!.arcs.plane, arcSweep: of!.arcs.sweep };
    const stops = cutStages(m, of!.breaks?.at);
    const ops = opsOf(m, s.number, plan, Array.from({ length: stops.length / 3 }, (_, k) => stops[k * 3]!), (i) => lengthOf(g, i));
    return [
      title('되는 것부터'),
      ...s.rows.map((r, i) => item(r, s, go, screen, i)),
      ...(s.others ? [note(`갈래가 달라 보지 않은 공구 ${fmtInt(s.others)}개`)] : []),
      title('이 공구의 가공'),
      ...(screen ? (moreList(d, 'swap-ops', h('ul', { class: 'rs-why' }), ops.length, 8, (k) => opText(ops[k]!, go)).filter(Boolean) as HTMLElement[]) : [h('ul', {}, ...ops.slice(0, PRINTED).map((o) => opText(o, go)))]),
      title('알아 둘 것'),
      ...(s.guessed ? [note('소재의 크기를 어림했습니다. 깎기 탭에서 소재를 정하면 가장자리까지 바르게 견줍니다.')] : []),
      note('회전수는 절삭 속도가, 이송은 날 하나의 이송이 처음과 같게 셈했습니다. 공구의 재질이나 코팅이 다르면 공구 회사의 표를 따르십시오.'),
      note('길이 보정(H)은 끼운 공구를 다시 재서 넣으십시오.'),
      note('공구가 휘거나 떠는 것, 고정구에 닿는 것, 엔드밀로 곧장 내려갈 수 있는지는 보지 않습니다. 면이 여럿이면 면마다 따로 견줍니다.'),
    ];
  }

  // ───────────────────────── 셈 ─────────────────────────

  let plan: NonNullable<SwapPart['comp']>['plan'] | null = null;
  async function run(): Promise<void> {
    stale();
    if (!tools().length) {
      add.focus({ preventScroll: true });
      return;
    }
    const { signal } = (job = new AbortController());
    const percent = h('span', { 'aria-hidden': 'true' });
    told.replaceChildren(h('span', {}, '두 공구로 깎아 보는 중입니다.'), percent);
    stop.hidden = false;
    stop.focus({ preventScroll: true });
    const alive = (): boolean => !signal.aborted && live && p.doc === d;
    try {
      const view = (await p.host.simLoader!()) as unknown as SimView;
      if (!alive()) return;
      const f = fixOf();
      const parts = view.swapParts(d, number, { ...(f.dia ? { diameter: f.dia } : {}), ...(f.teeth ? { teeth: f.teeth } : {}), ...(f.angle ? { angle: f.angle } : {}) });
      if (typeof parts === 'string') return finish(parts);
      if (!parts.length) return finish('이 공구로 깎는 이동을 깎아 볼 수 없습니다.');
      const { rows: table, comp } = parts[0]!;
      plan = comp?.plan ?? null;
      const was = wasOf(table.find((r) => r.number === number)!, holeTools(nc, table, () => undefined).get(number), bluntOf(nc, table).has(number), inch);
      const same = tools().filter((o) => was.family === 'thread' || ownFamily(o.kind) === was.family);
      const rows: Row[] = [];
      const steps = same.length * parts.length * 2;
      let gone = 0;
      const say = (part: number): void => {
        percent.textContent = ` ${Math.min(99, Math.floor(((gone + part) / Math.max(1, steps)) * 100))}%`;
      };
      say(0);
      for (const own of same) {
        const r = await look(view, parts, was, own, (v) => say(v), () => gone++, alive, signal);
        if (!r || !alive()) return;
        rows.push(r);
      }
      rows.sort((a, b) => SWAP_ORDER[a.answer.state] - SWAP_ORDER[b.answer.state] || worst(a) - worst(b));
      done = { number, was, rows, others: tools().length - same.length, guessed: parts.some((x) => x.guessed), top: parts.length === 1 && !parts[0]!.req.moves.back ? parts[0]!.req.grid.top : null };
      out.replaceChildren(...answer(done, at, true));
      for (const b of [print, csv]) b.disabled = false;
      const n = rows.filter((r) => r.answer.state === 'ok' || r.answer.state === 'change').length;
      finish(rows.length ? `가진 공구 ${fmtInt(rows.length)}개 가운데 쓸 수 있는 것 ${fmtInt(n)}개` : '이 공구와 갈래가 같은 공구가 공구함에 없습니다.');
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      finish('');
      told.replaceChildren(mixSpan(mix`공구를 바꿔 보지 못했습니다: ${errorParts(e)}`));
    }
  }
  const worst = (r: Row): number => r.facts?.places[0]?.gap ?? 0;
  function finish(t: string): void {
    const had = document.activeElement === stop;
    job = null;
    stop.hidden = true;
    told.textContent = t;
    if (had) go.focus({ preventScroll: true });
  }
  async function look(view: SimView, parts: readonly SwapPart[], was: WasTool, own: OwnTool, say: (part: number) => void, step: () => void, alive: () => boolean, signal: AbortSignal): Promise<Row | null> {
    const first = firstLook(was, own, inch);
    const hole = was.family !== 'mill' && was.family !== 'cone';
    /** 구멍을 뚫는 공구는 구멍 깊이만큼의 날이 있어야 칩이 나온다 */
    const drills = hole || !!nc.holes?.tool.includes(number);
    const g = { ...m, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep };
    const conds = own.dia && was.sure.dia ? condsOf(m, was, { dia: own.dia / mm, teeth: own.teeth }, set.most, inch, (i) => lengthOf(g, i)) : [];
    if (!first.carve) {
      for (let k = 0; k < parts.length * 2; k++) step();
      return { own, answer: first, facts: null, conds: first.state === 'no' ? [] : conds, slight: 0 };
    }
    const next = simOf(own, inch);
    const facts: SwapFacts = { places: [], need: { flute: null, reach: null, most: null }, dials: [], lost: -1, warnings: [], corners: [], unseen: 0, miter: 0 };
    const seen = new Uint8Array(m.count);
    const needs: (KitNeed | null)[] = [];
    for (const part of parts) {
      const { req, comp, rows } = part;
      const { via: _, moves, grid } = { ...req };
      for (let i = 0; i < m.count; i++) if (!(moves.flags[i]! & FLAG_MACHINE_EST)) seen[i] = 1;
      const ready = prepareSwap({ nc, comp, moves, spec: grid, tools: rows.map((x) => ({ number: x.number, tool: x.tool })), defaultTool: req.defaultTool, number, tool: was.tool, next, tol: (set.tol ?? TOL) / mm, lineText: lineIn(d), source: nc.dialect === 'siemens' ? sourceText(nc.source) : '' });
      if (!hole) {
        const got = await shapeOnce({ ...ready.sides.input, skip: 'mesh' }, say, signal);
        const places = got && (await sliced(placesOf(ready.sides, got.places), alive));
        if (!places) return null;
        /** 645차: 그렇게 깎은 이동을 알면 그 작업 좌표계의 값으로 */
        const own = (x: SwapPlace): SwapPlace => (x.move < 0 ? x : { ...x, at: ownAt(nc, x.move, x.at) as SwapPlace['at'] });
        for (const x of places) facts.places.push(own(x));
        if (ready.sides.corners) {
          const inner = await shapeOnce({ ...ready.sides.corners.input, skip: 'mesh' }, () => {}, signal);
          const corners = inner && (await sliced(placesOf(ready.sides.corners, inner.places), alive));
          if (!corners) return null;
          for (const x of corners) facts.corners.push(own(x));
        }
        for (const x of ready.dials) if (!facts.dials.some((q) => q.where === x.where && q.slot === x.slot && Math.abs(q.from - x.from) < 1e-6)) facts.dials.push(x);
        if (facts.lost < 0) facts.lost = ready.lost;
        facts.miter = Math.max(facts.miter, ready.miter);
        for (const w of ready.warnings) if (!facts.warnings.includes(w)) facts.warnings.push(w);
      }
      step();
      const need = await view.swapNeed(part, number, next, ready.via, drills, (n) => say(n / 100), signal);
      if (!need || !alive()) return null;
      needs.push(need);
      step();
      // 소재 윗면에서 공구 끝이 가장 깊이 간 데까지면 넉넉하다
      const q = [0, 0, 0];
      let low = Infinity;
      for (let i = 0; i < m.count; i++) {
        if (m.tool[i] !== number || m.kind[i] === MOVE_RAPID || moves.flags[i]! & FLAG_MACHINE_EST) continue;
        for (const e of [0, 3]) {
          const [x, y, z] = [0, 1, 2].map((a) => m.points[i * 3 + e + a]!) as [number, number, number];
          if (moves.back) toFacePoint(moves.back, x, y, z, q, 0);
          low = Math.min(low, moves.back ? q[2]! : z);
        }
      }
      facts.need.most = Math.max(facts.need.most ?? 0, grid.top - low);
    }
    const all = (k: 'flute' | 'reach'): number | null => (needs.every((n) => n![k] !== null) ? needs.reduce((v, n) => Math.max(v, n![k]!), 0) : null);
    [facts.need.flute, facts.need.reach] = [all('flute'), own.holder ? all('reach') : null];
    for (let i = 0; i < m.count; i++) if (m.tool[i] === number && m.kind[i] !== MOVE_RAPID && !seen[i]) facts.unseen++;
    // 보정 값을 모르면 모양을 믿을 수 없다
    if (facts.lost >= 0) [facts.places, facts.corners] = [[], []];
    for (const l of [facts.places, facts.corners]) l.sort((a, b) => b.gap - a.gap);
    const dr = Math.abs(next.diameter - was.tool.diameter) / 2;
    const answer = judgeSwap(was, own, facts, conds, inch);
    return { own, answer, facts, conds, slight: !hole && !facts.places.length && dr > 1e-6 && dr <= (set.tol ?? TOL) / mm ? dr : 0 };
  }

  // ───────────────────────── 새 파일 ─────────────────────────

  const read = async (of: Uint8Array, signal: AbortSignal): Promise<NcPayload | null> => {
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const opts = { ...d.ncOptions, ...seatOpts(nc), ...settingsOpenOptions(p.host.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect } : {}), from: undefined, steps: true };
    // 645차: 놓은 자리가 아니라 저마다 제 좌표계의 값으로 고쳐 쓴다
    const got = (await client.open(d.name, of.slice().buffer, opts).finally(() => client.dispose())).nc;
    return got ? plainNc(got) : null;
  };
  async function write(r: Row, s: Solved): Promise<void> {
    job?.abort();
    const { signal } = (job = new AbortController());
    const alive = (): boolean => !signal.aborted && live && p.doc === d;
    ready = null;
    save.disabled = true;
    const show = (...c: HTMLElement[]): void => {
      made.replaceChildren(...c);
      made.focus({ preventScroll: true });
      made.scrollIntoView?.({ block: 'nearest' });
    };
    const refuse = (t: string, line = -1): void => show(h('p', { class: 'ud-error' }, h('b', {}, '이 프로그램은 고쳐 쓰지 않습니다.')), h('ul', { class: 'rs-why' }, h('li', {}, h('span', {}, t), ...(line < 0 ? [] : [' ', at(line)]))));
    if (d.job) return refuse('여러 파일을 함께 연 작업의 이송은 고쳐 쓰지 않습니다. 부프로그램을 부르는 프로그램이면 한 파일로 펼쳐 저장한 뒤 그 파일을 여십시오.');
    show(h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
    try {
      const bytes = await bytesOf(d);
      const first = await read(bytes, signal);
      if (!alive()) return;
      if (!first?.steps || first.moves.count !== m.count) return refuse('지은 파일을 읽지 못했습니다.');
      const dial = r.facts?.dials.find(written);
      const depth = r.answer.change.find((x) => x.code === 'depth')?.v;
      const more: SwapMore = { dr: dial ? dial.to - dial.from : 0, drop: depth ? { by: depth[0]!, tip: tipOf(r.own.dia! / mm, depth[1]!), top: s.top } : null };
      const got = await sliced(makeSpeeds(first as never, bytes, s.number, r.conds, more), alive);
      if (!got) return;
      if (!got.ok) return refuse(got.whys[0]!.text, got.whys[0]!.line);
      const now = await read(got.made.bytes, signal);
      if (!alive()) return;
      if (!now) return refuse('지은 파일을 읽지 못했습니다.');
      const bad = await sliced(sameButSpeed(first as never, now as never, got.want), () => alive());
      if (!alive()) return;
      if (bad) return refuse(bad.text, bad.line);
      const changed: number[] = [];
      for (let i = 0; i < now.source.lineCount; i++) if (sourceLine(now.source, i) !== sourceLine(first.source, i)) changed.push(i);
      delete d.shown?.['swap-made'];
      const code = (t: string): HTMLElement => h('code', { translate: 'no' }, t.trim());
      // 기계에만 있는 보정 값은 파일로 고칠 수 없다
      const left = r.facts?.dials.filter((q) => Math.abs(q.to - q.from) > 1e-9 && !written(q)) ?? [];
      const by = left.length ? sayText({ code: 'dial', v: [] }, { ...r, facts: { ...r.facts!, dials: left } }, at) : [];
      show(
        head('값을 바꾼 새 파일'),
        h('p', {}, h('b', {}, `고친 줄 ${fmtInt(changed.length)}개`), ' ', h('span', {}, got.whole === null ? '나머지 줄은 바이트까지 처음 그대로이고, 길과 다른 공구의 값도 처음과 같습니다.' : '나머지 줄은 바이트까지 처음 그대로이고, 이 드릴의 구멍 바닥 말고는 길과 다른 공구의 값도 처음과 같습니다.')),
        ...(moreList(d, 'swap-made', h('ul', { class: 'rs-why uf-text' }), changed.length, 10, (k) => h('li', {}, h('span', { class: 'ce-at' }, mixSpan(lineAtLabel(d, changed[k]!))), ' ', code(sourceLine(first.source, changed[k]!)), ' → ', code(sourceLine(now.source, changed[k]!)))).filter(Boolean) as HTMLElement[]),
        ...(by.length ? [h('p', { class: 'ud-error' }, h('b', {}, '이 보정 값은 기계에만 있어 파일에서 고치지 못했습니다. 직접 바꾸십시오.')), h('p', {}, ...by)] : []),
        ...(got.whole === null ? [] : [h('p', {}, h('b', {}, depth![0]! > 0 ? `구멍을 ${len(depth![0]!)} ${u} 더 깊게 뚫습니다.` : `구멍을 ${len(-depth![0]!)} ${u} 더 얕게 뚫습니다.`), ' ', h('span', {}, `소재 윗면에서 잰 온 지름의 깊이가 가장 얕은 구멍: ${len(got.whole)} ${u}. 고친 뒤에도 같습니다.`), ...(depth![0]! > 0 ? [' ', h('span', {}, '뚫고 나가는 구멍이면 드릴 끝이 바이스나 받침에 닿지 않는지 보십시오.')] : []))]),
        ...r.answer.note.map((x) => h('p', {}, ...sayText(x, r, at))),
      );
      const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
      ready = (): void => withExport('새 파일로 저장', (x) => x.saveText(d.name, `-swap${ext}`, got.made.bytes, '값을 바꾼 프로그램을 새 파일로 저장했습니다. 처음 파일은 그대로입니다.'));
      save.disabled = false;
      save.focus({ preventScroll: true });
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      show(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
    }
  }

  // ───────────────────────── 종이와 표 ─────────────────────────

  const lineOnly: Line = (line) => mixSpan(lineAtLabel(d, line));
  function paper(): void {
    const now = done;
    if (!now) return;
    void import('./sheet').then(
      (x) => {
        loadDone(SWAP);
        void x.printNow(h('section', { class: 'sheet' }, h('h1', {}, '공구 바꿔 보기'), h('p', {}, h('span', { translate: 'no' }, d.name), ' · ', label(now.number)), ...answer(now, lineOnly, false)), () => live && done === now);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(SWAP, paper);
      },
    );
  }
  function tables(s: Solved): LoadCell[][][] {
    const n = (v: number | null, k = digits): LoadCell => (v === null ? '' : [v, k]);
    const line = (move: number): LoadCell => (move < 0 ? '' : { line: m.line[move]! });
    const name = (r: Row): LoadCell[] => [{ file: r.own.name }, KIND[r.own.kind], n(r.own.dia && r.own.dia / mm)];
    const heads = ['가진 공구', '갈래', `지름(${u})`];
    return [
      [[...heads, '답', '까닭'], ...s.rows.flatMap((r) => ((l) => (l.length ? l : [null]).map((x): LoadCell[] => [...name(r), STATE[r.answer.state], x ? sayText(x, r, lineOnly).map((q) => q.textContent).join('') : '']))([...r.answer.no, ...r.answer.ask, ...r.answer.change, ...r.answer.note]))],
      [[...heads, '어긋난 데', `크기(${u})`, `높이(${u})`, 'X', 'Y', 'Z', '줄'], ...s.rows.flatMap((r) => [...(r.facts?.places ?? []).map((x) => [x, x.more ? '더 깎음' : '덜 깎음'] as const), ...(r.facts?.corners ?? []).map((x) => [x, '안쪽 귀가 더 파임'] as const)].map(([x, what]): LoadCell[] => [...name(r), what, n(x.gap), n(x.high), n(x.at[0]), n(x.at[1]), n(x.at[2]), line(x.move)]))],
      [[...heads, '처음 S', '처음 F', '새 S', '새 F', '처음 줄', '비고'], ...s.rows.flatMap((r) => r.conds.map((c): LoadCell[] => [...name(r), n(c.spin, 0), n(c.feed, 4), n(c.spin2, 0), n(c.feed2, 4), line(c.move), c.capped ? '주축의 한도에 맞춤' : '']))],
    ];
  }

  drawWas();
  drawOwn();
  const close = openModal({
    parent: document.getElementById('app')!,
    title: '공구 바꿔 보기',
    body: [about, wasForm, head('가진 공구'), ownForm, told, out, made],
    buttons: [save, print, csv, no],
    describe: about,
    first: wasForm.querySelector<HTMLElement>('select')!,
    onCancel: () => {
      live = false;
      job?.abort();
    },
    spare: () => [document.querySelector<HTMLElement>('.kit-swap')],
  });
  stale();
  no.addEventListener('click', leave);
  go.addEventListener('click', () => void run());
  stop.addEventListener('click', () => {
    job?.abort();
    finish('깎아 보기를 그만뒀습니다.');
  });
  add.addEventListener('click', () => {
    putTools([...tools(), toolIn({})]);
    drawOwn();
    stale();
    [...ownForm.querySelectorAll<HTMLElement>('input[type="text"].ga-name')].at(-1)?.focus({ preventScroll: true });
  });
  save.addEventListener('click', () => {
    ready?.();
    if (ready) leave();
  });
  print.addEventListener('click', paper);
  csv.addEventListener('click', () => done && withExport('CSV로 저장', (x) => x.saveSwap(d, tables(done!))));
}
