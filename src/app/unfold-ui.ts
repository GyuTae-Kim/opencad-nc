/**
 * 627차: 프로그램 펼치기와 나누기 — 「프로그램 옮기고 돌리기」 상자의 단추(Heidenhain과 부프로그램을 함께 연 작업은 코드 탭의 단추)를 누를 때 받는 조각. 짓는 셈은 src/unfold.ts · src/divide.ts.
 *
 * - 고른 것만 펼치고, 나누기를 골랐으면 펼친 글을 나눈다. 지은 것을 다시 읽어 움직임이 처음 파일과 모두 같을 때만 저장할 수 있다. 값을 고치면 지은 것을 버린다.
 * - 되풀이가 많아 줄이 크게 늘면 다시 읽기 앞에 몇 줄이 될지 말하고 묻는다.
 * - 629차: 선반이면 사이클과 부프로그램과 변수만 펼친다(「줄 번호 다시 매기기」 상자의 단추에서 연다). 옮기기 · 원호 · 나누기는 없다.
 * - 632차: Sinumerik 선반의 CYCLE93은 날의 두 귀로 깎는다. 부르는 공구의 날의 폭을 넣으면 그 폭의 날 하나로 적고, 비우면 그대로 둔다. 처음 값은 이름과 깎기 탭의 공구 표에서.
 * - 나눌 때 뜻을 모르는 M 코드가 있으면 「이 줄부터 다시 시작」과 같은 표시(restart-ui.ts)로 묻는다: 토막마다 상태를 되살려야 하기 때문이다.
 */
import './edit.css';
import { makeDivided, samePart, type DivideAsk, type Part } from '../divide';
import type { Foreign, Why } from '../restart';
import { plainNc, seatOpts } from '../seats';
import { sourceLine } from '../text';
import { turnToolRows, type TurnToolTable } from '../sim/turn-setup';
import { NOTHING, chained, hasOf, makeFlat, makeFrames, sameUnfolded, worded, type UnfoldAsk, type Unfolded } from '../unfold';
import { makeFlatWords } from '../unfold-words';
import { formatDuration, totalTime } from '../view/playback';
import { zipOf } from '../zip';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { bytesOf, moreList, openJoin, withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { mix } from './filetext';
import { TURN_KEY, readJson } from './faces';
import { fmtInt, fmtNum, formatBytes } from './format';
import { readNum, type InfoPanel } from './panel-info';
import { errorParts, type NcPayload } from './protocol';
import { mark, marked } from './restart-ui';
import { settingsOpenOptions, type NcSettings } from './settings';
import { openModal } from './url-dialog';

const SHOWN = 60;
/** 이보다 많이 늘면 먼저 묻는다: 새 줄의 수와, 처음의 몇 배 */
const MANY = [20_000, 5] as const;
const WIDTH = [0.0001, 100, '0.0001~100 사이의 수를 넣으십시오.'] as const;
const LIMIT = [20, 1e12, '20 이상의 정수를 넣으십시오.'] as const;

/** 넣은 값은 이 창에서만 기억한다 */
let kept = { subs: true, macros: true, cycles: false, turn: true, arcs: false, frames: false, width: 0.01, by: '' as '' | DivideAsk['by'], lines: 5000, bytes: 100_000 };
/** 632차: 문서와 공구마다 넣은 홈 날의 폭(비운 것은 null) */
const blades = new Map<string, number | null>();

/** 나눈 것 하나와 저장할 이름 */
interface Piece {
  part: Part;
  name: string;
  time: number;
}

export function startUnfold(p: InfoPanel, d: NcDoc): void {
  const app = p.host as unknown as { readonly doc: NcDoc | null; readonly settings: NcSettings };
  const nc = plainNc(d.nc!);
  /** 628차: Sinumerik과 Heidenhain은 틀까지 한 번에 푼다(src/unfold-words.ts) */
  const words = worded(nc.dialect);
  const lathe = !!nc.lathe;
  const cycleKey = lathe ? 'turn' : 'cycles';
  const u = unitLabel(d.scene.units);
  let job: AbortController | null = null;
  let ready: (() => void) | null = null;
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button' }, '짓고 견주기');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const stale = (): void => {
    job?.abort();
    job = null;
    if (!ready && !out.childNodes.length) return;
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 다시 지으십시오.'));
  };

  // ── 칸 ──
  const row = (label: string, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': label }, h('span', { class: 'k' }, label), h('div', { class: 'pl-cells' }, ...c));
  const check = (key: 'subs' | 'macros' | 'cycles' | 'turn' | 'arcs' | 'frames', text: string): [HTMLElement, HTMLInputElement] => {
    const el = h('input', { type: 'checkbox' });
    el.checked = kept[key];
    el.addEventListener('change', () => {
      kept = { ...kept, [key]: el.checked };
      sync();
      stale();
    });
    return [h('label', { class: 're-check' }, el, h('span', {}, text)), el];
  };
  const num = (label: string, shown: string, key: 'width' | 'lines' | 'bytes'): [HTMLElement, HTMLInputElement] => {
    const whole = key !== 'width';
    const el = h('input', { type: 'number', step: whole ? 1 : 'any', inputmode: whole ? 'numeric' : 'decimal', class: 'num-input', 'aria-label': label });
    el.value = String(kept[key]);
    el.addEventListener('change', () => {
      const range = whole ? LIMIT : WIDTH;
      const n = readNum(el, range[2], (x) => x > 0 && (!whole || Number.isInteger(x)), range as never);
      if (n) kept = { ...kept, [key]: n };
      if (n === null) el.value = String(kept[key]);
      stale();
    });
    return [h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el), el];
  };
  const [subs, subsBox] = check('subs', words ? '부프로그램 부르기와 구간 되풀이' : '부프로그램 부르기');
  const [macros, macrosBox] = check('macros', '변수와 셈과 갈래(부프로그램도 함께)');
  const [cycles, cyclesBox] = check(cycleKey, lathe ? '선반 사이클(부프로그램도 함께)' : '고정 사이클(탭과 정밀 보링은 그대로)');
  const [arcs, arcsBox] = check('arcs', '원호를 선분으로');
  const [frames] = check('frames', '옮기기 · 돌리기 · 거울 · 배율 · 극좌표를 좌표로');
  const [width] = num(`원호에서 벗어나는 폭(${u})`, `벗어나는 폭(${u})`, 'width');
  const by = h('select', { class: 'select', 'aria-label': '나누기' }, ...([['', '나누지 않음'], ['tool', '공구마다'], ['lines', '줄 수로'], ['bytes', '크기로']] as const).map(([v, t]) => h('option', { value: v }, t)));
  by.value = kept.by;
  by.addEventListener('change', () => {
    kept = { ...kept, by: by.value as typeof kept.by };
    sync();
    stale();
  });
  const [lines] = num('파일 하나의 가장 많은 줄 수', '줄', 'lines');
  const [bytes] = num('파일 하나의 가장 큰 크기(바이트)', '바이트', 'bytes');
  // ── 632차: CYCLE93을 부르는 공구의 날 ──
  const cutters: { number: number; tip: number; name: string }[] = [];
  const bladeOf = (t: number): string => `${d.name}|${t}`;
  const blade = h('div', { class: 'pl-form' });
  if (words && lathe && nc.grooves?.length) {
    const all = readJson<Record<string, unknown>>(TURN_KEY, {});
    const user = (Object.hasOwn(all, d.name) && all[d.name] ? all[d.name] : {}) as TurnToolTable;
    const at = new Set<number>();
    for (let q = 0; q < nc.grooves.length; q += 6) at.add(nc.moves.tool[nc.grooves[q]!]!);
    for (const r of turnToolRows(nc, (i) => sourceLine(nc.source, i), nc.source.lineCount, user)) {
      if (!at.has(r.number)) continue;
      const name = r.number >= 100000 ? (nc.tools.find((x) => x.number === r.number)?.name ?? '') : `T${r.number}`;
      const key = bladeOf(r.number);
      if (!blades.has(key)) blades.set(key, r.tool.size > 0 ? r.tool.size : null);
      cutters.push({ number: r.number, tip: r.tool.tip, name });
      const el = h('input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'num-input', 'aria-label': `날의 폭 ${name}` });
      el.value = String(blades.get(key) ?? '');
      el.addEventListener('change', () => {
        const n = readNum(el, WIDTH[2], (x) => x > 0, WIDTH);
        if (n !== undefined) blades.set(key, n);
        stale();
      });
      blade.append(row(`CYCLE93 ${name}`, h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, `폭(${u})`), el)));
    }
    if (cutters.length) blade.append(h('p', { class: 'ce-note' }, '홈 사이클 CYCLE93은 날의 두 귀로 두 벽을 깎습니다. 날의 폭을 넣으면 그 폭의 날 하나로 적고, 비우면 사이클을 그대로 둡니다.'));
  }
  const sync = (): void => {
    blade.hidden = !cyclesBox.checked || !cutters.length;
    // 변수를 펼치면 부르기도 함께 펼친다. 함께 연 파일은 이 파일 하나에 담으므로 늘 펼친다
    subsBox.disabled = macrosBox.checked || !!d.job || (lathe && cyclesBox.checked);
    subsBox.checked = subsBox.disabled || kept.subs;
    width.hidden = !arcsBox.checked;
    lines.hidden = by.value !== 'lines';
    bytes.hidden = by.value !== 'bytes';
  };
  sync();

  // Heidenhain과 Sinumerik의 선반(633차)에는 「옮기고 돌리기」 상자가 없어, 합치는 상자를 여기서 연다
  const join = h('button', { class: 'tbtn outline', type: 'button' }, '여러 프로그램을 한 파일로 합치기…');
  join.addEventListener('click', () => {
    leave();
    openJoin(p);
  });

  // ── 상자 ──
  const about = h('p', {}, lathe ? '선반 사이클이나 부프로그램, 매크로를 못 돌리는 기계에 보낼 파일을 짓습니다. 고른 것만 펼치고 나머지 줄은 처음 글자 그대로 둡니다. 다시 읽어 움직임이 처음 파일과 모두 같을 때만 저장합니다.' : '부프로그램이나 매크로를 못 돌리는 기계, 기억 장치가 작은 기계에 보낼 파일을 짓습니다. 고른 것만 펼치고 나머지 줄은 처음 글자 그대로 둡니다. 다시 읽어 움직임이 처음 파일과 모두 같을 때만 저장합니다.');
  const form = h('div', { class: 'pl-form' }, row('펼칠 것', subs, macros, cycles, ...(lathe ? [] : [h('span', { class: 'pl-cells' }, arcs, width), frames])), ...(lathe ? [blade] : [row('나누기', by, lines, bytes)]));
  const close = openModal({
    parent: document.getElementById('app')!,
    title: lathe ? '프로그램 펼치기' : '프로그램 펼치기와 나누기',
    body: [about, form, h('div', { class: 'share-actions' }, go, ...((nc.kind === 'heidenhain' || (lathe && words)) && !d.job ? [join] : [])), out],
    buttons: [save, no],
    describe: about,
    first: macrosBox,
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

  // ── 답 ──
  const at = (line: number): HTMLElement => mixSpan(lineAtLabel(d, line));
  const why = (w: Why): HTMLElement => h('li', {}, ...(w.line >= 0 ? [at(w.line), ' ', h('code', { translate: 'no' }, sourceLine(nc.source, w.line).trim().slice(0, 120)), ' '] : []), h('span', {}, w.text));
  const refuse = (whys: readonly Why[], asks: readonly Foreign[] = []): void => {
    out.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), ...(whys.length ? [h('ul', { class: 'rs-why' }, ...whys.map(why))] : []), ...(asks.length ? codes(asks) : []));
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  };
  /** 뜻을 모르는 M 코드: 모두 표시해야 나눈다 */
  const codes = (asks: readonly Foreign[]): HTMLElement[] => {
    const again = h('button', { class: 'btn', type: 'button', disabled: true }, '표시한 것으로 다시 짓기');
    again.addEventListener('click', () => go.click());
    const left = new Set(asks.map((x) => x.code));
    return [
      h('h3', { class: 'ce-head' }, '뜻을 모르는 M 코드'),
      h('p', {}, '기계 제작사가 정한 코드라 앱은 뜻을 짐작하지 않습니다. 기계 설명서를 보고, 공구의 위치와 켜 둔 상태(주축 · 절삭유 · 보정 · 클램프 · 탭 준비)를 바꾸지 않는 것만 표시하십시오. 나눈 파일마다 다시 켜지지 않습니다.'),
      h('ul', { class: 'rs-codes' }, ...asks.map((x) => {
        const cb = h('input', { type: 'checkbox' });
        cb.addEventListener('change', () => {
          mark(d, x.code, cb.checked);
          if (cb.checked) left.delete(x.code);
          else left.add(x.code);
          again.disabled = left.size > 0;
        });
        return h('li', {}, h('label', {}, cb, ' ', h('b', { translate: 'no' }, x.code), ' ', h('span', {}, '위치와 상태를 바꾸지 않음')), h('div', { class: 'rs-code' }, at(x.line), ' ', h('code', { translate: 'no' }, sourceLine(nc.source, x.line).trim().slice(0, 120))));
      })),
      h('p', {}, again),
    ];
  };
  const working = (): void => out.replaceChildren(h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
  go.addEventListener('click', () => {
    const wrong = [...form.querySelectorAll<HTMLInputElement>('[aria-invalid="true"]')].find((el) => !el.closest('[hidden]'));
    if (wrong) return wrong.focus({ preventScroll: true });
    job?.abort();
    const { signal } = (job = new AbortController());
    ready = null;
    save.disabled = true;
    working();
    void build(signal).catch((e: unknown) => {
      if (signal.aborted) return;
      console.error(e);
      out.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
    });
  });

  /** 처음 파일의 예상 시간(돈 차례까지 읽은 것: 선반 윤곽의 원호를 원호로 잰다) */
  let timed = 0;
  /** 처음 파일을 읽은 대로 읽는다. steps = 돈 차례까지 */
  const read = async (of: Uint8Array, signal: AbortSignal, steps: boolean): Promise<NcPayload | null> => {
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const opts = { ...d.ncOptions, ...seatOpts(d.nc!), ...settingsOpenOptions(app.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe, ...(nc.latheSystem ? { latheSystem: nc.latheSystem } : {}) } : {}), from: undefined, ...(steps ? { steps: true } : {}) };
    // 645차: 놓은 자리가 아니라 저마다 제 좌표계의 값으로 고쳐 쓴다
    const got = (await client.open(d.name, of.slice().buffer, opts).finally(() => client.dispose())).nc;
    return got ? plainNc(got) : null;
  };

  async function build(signal: AbortSignal): Promise<void> {
    const alive = (): boolean => !signal.aborted && app.doc === d;
    // 함께 연 부프로그램은 이은 글에만 있다
    const first = d.job ? nc.source.bytes : await bytesOf(d);
    const ask: UnfoldAsk = { subs: kept.subs || kept.macros || !!d.job, macros: kept.macros, cycles: kept[cycleKey], arcs: kept.arcs && !lathe ? kept.width : 0, frames: kept.frames && !lathe, widths: new Map(cutters.flatMap((c) => (blades.get(bladeOf(c.number)) ? [[c.number, { ...c, size: blades.get(bladeOf(c.number))! }] as const] : []))) };
    const split = lathe ? '' : kept.by;
    let [now, bytes, made]: [NcPayload, Uint8Array<ArrayBuffer>, Unfolded | null] = [nc, first as Uint8Array<ArrayBuffer>, null];
    let moves: { moves: number; off: number } | null = null;
    const was = await read(first, signal, true);
    if (!alive()) return;
    if (!was?.steps) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
    timed = totalTime(was.timeline);
    const has = await sliced(hasOf(was as never), alive);
    if (!has) return;
    const flat = (ask.subs && (has.calls || !!d.job)) || (ask.macros && has.flows) || (ask.cycles && has.holes) || (ask.arcs && has.arcs) || (ask.frames && (has.polar || (words && has.frames)));
    if (flat) {
      const r = await sliced((words ? makeFlatWords : makeFlat)(was as never, first, ask), alive);
      if (!r) return;
      if (!r.ok) return refuse(r.whys);
      made = r.made;
      const count = made.source.length;
      if (count > MANY[0] && count > MANY[1] * nc.source.lineCount && !(await sure(count, signal))) return;
      const got = await read(made.bytes, signal, true);
      if (!alive()) return;
      if (!got) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
      [now, bytes] = [got, made.bytes];
    }
    if (ask.frames && has.frames && !words) {
      const r = await sliced(makeFrames((flat ? now : was) as never, bytes, d.ncOptions.integerUnits === true), alive);
      if (!r) return;
      if (!r.ok) return refuse(r.whys.map((w) => ({ ...w, line: made && w.line >= 0 ? made.source[w.line]! : w.line })));
      made = made ? chained(made, r.made) : r.made;
      const got = await read(made.bytes, signal, true);
      if (!alive()) return;
      if (!got) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
      [now, bytes] = [got, made.bytes];
    }
    if (!made && !split) return refuse([{ text: NOTHING, line: -1 }]);
    if (made) {
      const said = await sliced(sameUnfolded(was as never, now as never, made, ask), alive);
      if (!said) return;
      if ('text' in said) return refuse([said, ...(said.more ? [{ text: said.more, line: -1 }] : [])]);
      moves = said;
    }
    if (!split) return show(now, bytes, made!, moves!, []);

    // ── 나누기 ──
    const lineOf = (l: number): number => (made && l >= 0 ? made.source[l]! : l);
    const r = await sliced(makeDivided(now, bytes, { by: split, most: split === 'lines' ? kept.lines : kept.bytes, avoid: nc.source }, marked(d)), alive);
    if (!r) return;
    if (!r.ok) return refuse(r.whys.map((w) => ({ ...w, line: lineOf(w.line) })), r.asks.map((x) => ({ ...x, line: lineOf(x.line) })));
    const { parts, notes, took } = r.made;
    const stem = d.name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    const digits = String(parts.length).length;
    const list: Piece[] = [];
    for (const [k, part] of parts.entries()) {
      const got = await read(part.bytes, signal, false);
      if (!alive()) return;
      const bad = got ? samePart(now, got, part) : { text: '지은 파일을 읽지 못했습니다.', line: -1 };
      if (bad) return refuse([{ ...bad, line: lineOf(bad.line) }]);
      list.push({ part, name: `${stem}-${String(k + 1).padStart(digits, '0')}${ext}`, time: totalTime(got!.timeline) });
    }
    show(now, bytes, made, moves, list, [
      ...notes.map((w) => ({ ...w, line: lineOf(w.line) })),
      ...took.map((x) => ({ text: '위치와 상태를 바꾸지 않는다고 표시한 M 코드입니다. 뒤의 파일에는 다시 적지 않습니다.', line: lineOf(x.line) })),
      ...parts.flatMap((x) => x.notes.map((w) => ({ ...w, line: lineOf(w.line) }))),
    ]);
  }

  /** 줄이 크게 는다: 이어서 지을지 */
  const sure = (count: number, signal: AbortSignal): Promise<boolean> =>
    new Promise((done) => {
      const more = h('button', { class: 'btn', type: 'button' }, '이어서 짓기');
      more.addEventListener('click', () => {
        working();
        out.focus({ preventScroll: true });
        done(true);
      });
      signal.addEventListener('abort', () => done(false));
      out.replaceChildren(h('p', {}, h('b', {}, `새 파일은 ${fmtInt(count)}줄이 됩니다(처음은 ${fmtInt(nc.source.lineCount)}줄).`), ' ', h('span', {}, '되풀이를 모두 펼친 수입니다. 기계의 기억 장치에 드는지 확인하십시오.')), h('p', {}, more));
      more.focus({ preventScroll: true });
      out.scrollIntoView?.({ block: 'nearest' });
    });

  function show(now: NcPayload, bytes: Uint8Array<ArrayBuffer>, made: Unfolded | null, moves: { moves: number; off: number } | null, list: Piece[], more: Why[] = []): void {
    const c = made?.counts;
    const done = c
      ? [
          ...(c.calls ? [`펼친 부르기 ${fmtInt(c.calls)}번`] : []),
          ...(c.values ? [`값으로 바꾼 식 ${fmtInt(c.values)}개`] : []),
          ...(c.holes ? [`사이클을 풀어 적은 줄 ${fmtInt(c.holes)}개`] : []),
          ...(c.arcs ? [`원호 ${fmtInt(c.arcs)}개를 선분 ${fmtInt(c.segments)}개로`] : []),
          ...(c.frames ? [`좌표로 바꾼 틀 ${fmtInt(c.frames)}줄`] : []),
        ]
      : [];
    const notes = [...new Map([...(made?.notes ?? []), ...more].map((w) => [`${w.line} ${w.text}`, w])).values()];
    const cell = (...x: (Node | string)[]): HTMLElement => h('td', { translate: 'no' }, ...x);
    const count = now.source.lineCount;
    const from = (i: number): number => (made ? made.source[i]! : i);
    out.replaceChildren(
      ...(moves ? [h('p', {}, h('b', {}, made?.shifted ? `이동 ${fmtInt(moves.moves)}개가 홈을 날의 폭만큼 옮긴 것 말고는 처음 파일과 같습니다.` : `이동 ${fmtInt(moves.moves)}개가 모두 처음 파일과 같습니다.`), ...(moves.off > 1e-6 ? [' ', h('span', {}, `반올림으로 가장 크게 벗어난 거리 ${fmtNum(moves.off, 5)} ${u}`)] : []))] : []),
      ...(list.length ? [h('p', {}, h('b', {}, `파일 ${fmtInt(list.length)}개로 나눴습니다. 차례로 돌리면 깎는 움직임이 처음 파일과 같습니다.`))] : []),
      ...(done.length ? [h('p', {}, ...done.flatMap((t, i) => [...(i ? [' · '] : []), h('span', {}, t)]))] : []),
      ...(made ? [h('p', {}, h('span', {}, `줄 수 ${fmtInt(nc.source.lineCount)} → ${fmtInt(count)}`), ' · ', h('span', {}, `크기 ${formatBytes(nc.source.bytes.length)} → ${formatBytes(bytes.length)}`), ' · ', h('span', {}, `예상 시간 ${formatDuration(totalTime(now.timeline))}(처음 파일은 ${formatDuration(timed)})`))] : []),
      ...(notes.length ? [h('h3', { class: 'ce-head' }, '조심할 것'), h('ul', { class: 'rs-why' }, ...notes.map(why))] : []),
      ...(list.length
        ? [
            h('h3', { class: 'ce-head' }, '나눈 파일과 돌리는 차례'),
            h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '나눈 파일과 돌리는 차례' }, h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '차례'), h('th', {}, '이름'), h('th', {}, '공구'), h('th', { class: 'num' }, '줄'), h('th', { class: 'num' }, '크기'), h('th', { class: 'num' }, '예상 시간'))), h('tbody', {}, ...list.map((x, k) => h('tr', {}, h('td', { class: 'num' }, fmtInt(k + 1)), cell(x.name), cell(x.part.tools.map((t) => (t >= 100000 ? (now.tools.find((q) => q.number === t)?.name ?? '') : `T${t}`)).join(' ')), h('td', { class: 'num' }, fmtInt(x.part.lines)), h('td', { class: 'num' }, formatBytes(x.part.bytes.length)), h('td', { class: 'num' }, formatDuration(x.time))))))),
          ]
        : []),
      ...(made
        ? [
            h('h3', { class: 'ce-head' }, '새 파일의 글'),
            ...(moreList(d, 'unfold', h('ul', { class: 'rs-why uf-text' }), count, SHOWN, (i) => h('li', {}, h('span', { class: 'ce-at' }, h('span', {}, `새 파일 ${fmtInt(i + 1)}번 줄`), ...(from(i) >= 0 ? [' ← ', at(from(i))] : [])), ' ', h('code', { translate: 'no' }, sourceLine(now.source, i)))).filter(Boolean) as HTMLElement[]),
          ]
        : []),
      h('p', { class: 'ce-note' }, list.length ? '파일마다 공구를 올리고 멈춘 뒤 끝납니다. 뒤의 파일은 공구를 다시 부르고 안전한 높이에서 내려와 이어 깎습니다. 기계에서는 그래픽 확인이나 공운전으로 먼저 돌려 보고, 처음에는 이송을 낮춰 한 블록씩 돌리십시오.' : '기계에서는 그래픽 확인이나 공운전으로 먼저 돌려 보고, 처음에는 이송을 낮춰 한 블록씩 돌리십시오.'),
    );
    delete d.shown?.unfold;
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    ready = (): void => {
      if (!list.length) return withExport('새 파일로 저장', (m) => m.saveText(d.name, `-flat${ext}`, bytes, '펼친 프로그램을 새 파일로 저장했습니다. 프로그램 번호와 이름은 처음 파일과 같습니다.'));
      const order = list.map((x, k) => `${k + 1}. ${x.name}  ${x.part.tools.filter((t) => t < 100000).map((t) => `T${t}`).join(' ')}`.trimEnd()).join('\r\n');
      const files = [{ name: 'order.txt', bytes: new TextEncoder().encode(`${order}\r\n`) }, ...list.map((x) => ({ name: x.name, bytes: x.part.bytes }))];
      withExport('새 파일로 저장', (m) => m.saveZip(d.name, '-parts.zip', zipOf(files), '나눈 프로그램들을 zip 하나로 저장했습니다. order.txt에 적힌 차례로 돌리십시오.'));
    };
    save.disabled = false;
    save.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  }
}
