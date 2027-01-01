/**
 * 637차: 깎은 면의 거칠기 — 깎기 탭의 단추를 누를 때 받는 조각. 셈은 src/finish-turn.ts · src/finish-mill.ts(식은 src/finish.ts), F를 낮춘 글은 src/finish-feeds.ts.
 *
 * - 도면의 Rz나 Ra를 넣으면 그보다 거친 줄과, 그 값이 되는 이송이나 옆 폭을 말한다. 넣지 않아도 줄마다의 이론 값은 보인다.
 * - Ra는 이론 골이 포물선이라고 보고 바꾼 값이라 늘 「약」을 붙인다.
 * - 이송으로 되는 줄은 F만 낮춘 새 파일을 짓는다. 다시 읽어 길과 나머지 F가 처음과 같을 때만 저장할 수 있다.
 * - 639차: 여러 면에서 깎는 프로그램은 면마다 셈한다(src/finish-faces.ts).
 * - 넣은 값은 문서의 이름마다 이 브라우저에 기억한다(늘 µm로).
 */
import './edit.css';
import { RA_OF_RZ, heightAt, stepFor, timesFor, type FinishKind, type FinishLack, type FinishResult, type FinishSpot } from '../finish';
import { facesFinish, type FinishSide } from '../finish-faces';
import { feedDown, planFinish } from '../finish-feeds';
import { millFinish } from '../finish-mill';
import { turnFinish } from '../finish-turn';
import { keepText, makeFeeds, sameButFeed, type FeedKeep, type FeedMade } from '../feeds';
import { rampColor } from '../mesh';
import { FLAG_MACHINE_EST, FLAG_PER_REV, MOVE_RAPID } from '../model';
import { eachChord, type SimMoves } from '../sim/engine';
import { faceAt } from '../sim/face';
import { turnComp, turnFeeds, turnPoints, turnSpins, type TurnToolRow } from '../sim/turn-setup';
import type { TurnLoop } from '../sim/turn-shape';
import { plainNc, seatOpts } from '../seats';
import { sourceLine } from '../text';
import { formatDuration, totalTime } from '../view/playback';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { bytesOf, moreList, withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { FINISH_KEY, readJson, toolName } from './faces';
import { mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import type { MillParts } from './gauge-doc';
import type { LoadCell } from './load-ui';
import { readNum } from './panel-info';
import { stripMesh } from './power-ui';
import { errorParts, type NcPayload } from './protocol';
import { plain, saveValue, settingsOpenOptions } from './settings';
import { AIR_RGBA, type PowerFacts, type SimHost, type SimView } from './sim';
import { openModal } from './url-dialog';

const [FILES, TOP, PRINTED] = [200, 10, 20];
const KIND: Record<FinishKind, string> = { od: '바깥지름', 'id': '안지름', face: '앞면과 턱', taper: '테이퍼', arc: '원호', wall: '벽', floor: '바닥', ball: '볼로 훑은 면', side: '불 노즈의 코너로 깎은 면', chamfer: 'V날의 옆면' };
const LACK: Record<FinishLack, string> = {
  sharp: '노즈 R을 모르거나 0인 날. 깎기 탭의 공구 표에 노즈 R을 넣으십시오',
  wide: '홈이나 절단 날이 낸 면. 곧은 날이 고르는 면이라 이 식이 맞지 않습니다',
  drill: '드릴이 낸 면',
  thread: '나사',
  edge: '노즈가 아니라 옆날이 낸 면',
  live: '도는 공구가 낸 면이나 모르는 공구',
  spin: '회전수를 모르는 이동',
  feed: '이송을 모르거나 시간으로 적은(G93) 이동',
  teeth: '날 수를 모르는 공구. 날 하나의 이송을 알 수 없어 날 자국은 빼고 셈했습니다. 깎기 탭의 공구 표에 날 수를 넣으십시오',
  size: '지름을 모르는 공구. 깎기 탭의 공구 표에 지름을 넣으십시오',
  flat: '평 엔드밀의 바닥. 날 끝의 기울기와 흔들림이 정하는 면이라 이론 값이 없습니다',
  ramp: '불 노즈가 오르내리며 깎은 면',
  gap: '이웃한 길이 날 끝의 반지름보다 멀리 떨어진 데. 골인지 남긴 모양인지 가를 수 없어 세지 않았습니다. 아주 거칠 수 있습니다',
  cone: 'V날의 끝까지 파고든 홈이나 V날이 오르내리며 깎은 면. 날 끝에서는 지름이 0이라 이론 값이 없습니다',
  tilt: '깎는 동안 회전축이 돌거나 공구의 방향을 모르는 이동',
};
const ABOUT = [
  '날의 둥근 끝이 한 번에 나아가는 거리마다 남기는 골의 높이만 셈한 이론 값입니다. 떨림, 닳은 날, 재질, 구성 인선, 날마다의 높이 차이로 실제는 더 거칩니다. 넣은 값에 들었다는 것이 도면에 든다는 뜻은 아닙니다.',
  'Ra는 골의 꼴이 포물선이라고 보고 이론 Rz를 3.9로 나눈 값입니다. 실제 면은 대개 Rz의 4분의 1에서 7분의 1 사이입니다.',
];
const TURN_NOTE = '골은 노즈 R과 한 바퀴의 이송이 정합니다. 테이퍼와 원호에서는 길을 따라 잰 이송입니다. 같은 자리를 여러 번 지났으면 가장 고운 길보다 거칠지 않습니다.';
const MILL_NOTE = '벽은 공구의 반지름과 날 하나의 이송, 볼로 훑은 면은 볼의 반지름과 면을 따라 잰 옆 폭과 날 하나의 이송이 정합니다. 불 노즈의 바닥은 코너 R만 닿는다고 본 값입니다. V날의 옆면은 남은 면에서 가장 낮은 데를 깎는 자리의 지름으로 셈합니다. 날마다 높이나 반지름이 다르면 자국은 한 바퀴에 하나가 되어 훨씬 거칩니다.';

type Unit = 'rz' | 'ra';
interface Want {
  what: Unit;
  /** µm. 넣지 않았으면 null */
  um: number | null;
}
function saved(): Record<string, Want> {
  const v = readJson<Record<string, unknown>>(FINISH_KEY, {});
  return Object.fromEntries(Object.entries(plain(v.docs) ? v.docs : {}).flatMap(([k, x]): [string, Want][] => (plain(x) ? [[k, { what: x.what === 'ra' ? 'ra' : 'rz', um: typeof x.um === 'number' && x.um > 0 && x.um <= 1e4 ? x.um : null }]] : [])));
}
function remember(name: string, w: Want): void {
  const { [name]: _, ...rest } = saved();
  const old = Object.entries(rest);
  saveValue(FINISH_KEY, { docs: { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), [name]: w } });
}

/** 줄 하나: 가장 거친 자리와, 넣은 값이 되게 이송을 몇 배로 해야 하나(1 = 그대로, 0 = 이송으로는 안 됨) */
interface Row {
  line: number;
  tool: number;
  spot: FinishSpot;
  times: number;
}
interface Facts {
  result: FinishResult;
  /** 깎는 길의 이동 → 프로그램의 이동 */
  own(move: number): number;
  /** 3D에 칠할 길 */
  moves: SimMoves;
  lathe: boolean;
  /** 639차: 그 이동의 공구가 선 쪽(여러 면일 때만) */
  up?(move: number): readonly number[];
}

/** 깎기 탭이 준 것 → 셈의 입력 */
async function measure(nc: NcPayload, got: { turn: { loops: TurnLoop[]; rows: readonly TurnToolRow[] } } | { mill: MillParts; faces?: { sides: FinishSide[]; solid: { min: readonly number[]; max: readonly number[] } | null } }, alive: () => boolean, say: (done: number) => void): Promise<Facts | null> {
  const { moves: m, arcs } = nc;
  const inch = nc.units === 'inch';
  if ('turn' in got) {
    const { loops, rows } = got.turn;
    const moves: SimMoves = { count: m.count, kind: m.kind, points: turnPoints(nc, rows), tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep };
    const comp = turnComp(nc, rows, inch ? 0.00002 : 0.0005, (l) => sourceLine(nc.source, l));
    const result = await sliced(turnFinish({ loops, moves, comp, tools: new Map(rows.filter((r) => !r.thread).map((r) => [r.number, r.tool])), feed: turnFeeds(m), perMin: Float32Array.from(m.feed, (f, i) => (m.flags[i]! & FLAG_PER_REV ? 0 : f)), spins: turnSpins(nc), threads: nc.threads ?? [], inch }), alive);
    return result && { result, own: (i) => i, moves, lathe: true };
  }
  const { wide, via, rows, stock } = got.mill;
  const w = wide.moves;
  const own = (i: number): number => (via ? via.of[i]! : i);
  const moves: SimMoves = { count: w.count, kind: w.kind, points: w.points, tool: w.tool, flags: w.flags, arc: w.arc, arcCenter: wide.arcs.center, arcPlane: wide.arcs.plane, arcSweep: wide.arcs.sweep };
  const ask = { feed: (i: number) => m.feed[own(i)]! * (via?.rate?.[i] ?? 1), spin: (i: number) => m.spindle[own(i)]!, tools: new Map(rows.map((r) => [r.number, { tool: r.tool, sure: r.diameterFrom !== 'default', teeth: r.teeth }])), inch, say };
  const { faces } = wide;
  if (got.faces && faces) {
    const result = await sliced(facesFinish({ ...ask, moves: { ...moves, line: w.line } }, faces, got.faces.sides, got.faces.solid), alive);
    return result && { result, own, moves, lathe: false, up: (i) => faces.list[faceAt(faces, i)]?.dir ?? [0, 0, 1] };
  }
  const result = await sliced(millFinish({ ...ask, moves, stock }), alive);
  return result && { result, own, moves, lathe: false };
}

export function startFinish(view: SimView, app: SimHost, d: NcDoc): void {
  const nc = d.nc!;
  const { moves: m } = nc;
  const inch = nc.units === 'inch';
  const u = unitLabel(d.scene.units);
  const micro = inch ? 'µin' : 'µm';
  /** 문서의 길이 1이 몇 µm(µin)인가, 1 µm가 화면의 몇인가 */
  const [per, show1] = [inch ? 1e6 : 1e3, inch ? 1 / 0.0254 : 1];
  let job: AbortController | null = null;
  let facts: Facts | null = null;
  let note: Node[] = [];
  let ready: (() => void) | null = null;
  let want: Want = saved()[d.name] ?? { what: 'rz', um: null };
  /** 넣은 값을 이론 Rz로(문서의 길이) */
  const most = (): number => (want.um === null ? Infinity : ((want.um * show1) / per) / (want.what === 'ra' ? RA_OF_RZ : 1));

  const about = h('p', {}, '프로그램의 이송과 옆 폭, 공구 표의 노즈 R, 지름, 코너 R로 다 깎은 면의 이론 거칠기를 셈합니다. 도면의 Rz나 Ra를 넣으면 그보다 거친 줄과 고칠 이송을 말합니다.');
  const told = h('p', { class: 'hint', role: 'status' });
  const form = h('div', { class: 'pl-form' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const made = h('div', { tabindex: -1 });
  const csv = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, '거칠기 CSV로 저장');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const close = openModal({ parent: document.getElementById('app')!, title: '깎은 면의 거칠기', body: [about, form, told, out, made], buttons: [save, csv, no], describe: about, first: no, onCancel: () => job?.abort() });
  const leave = (): void => {
    job?.abort();
    close();
  };
  no.addEventListener('click', leave);
  save.addEventListener('click', () => {
    ready?.();
    if (ready) leave();
  });

  // ───────────────────────── 글 ─────────────────────────
  const high = (v: number): string => {
    const x = v * per;
    return x === Infinity ? '∞' : fmtNum(x, x < 10 ? 2 : x < 100 ? 1 : 0);
  };
  const len = (v: number): string => fmtNum(v, inch ? 5 : 4);
  const fText = (v: number, rev: boolean): string => fmtNum(v, rev ? 4 : v >= 100 ? 0 : 2).replaceAll(',', '');
  const toolSpan = (tool: number): HTMLElement => {
    const [text, named] = toolName(d, tool);
    return h('span', { translate: named !== undefined ? 'no' : null }, text);
  };
  const at = (line: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line)));
    b.addEventListener('click', () => {
      leave();
      app.selectLine(line, undefined, true);
    });
    return b;
  };
  /** 넣은 값이 되게 하는 F(버림). 이송으로 되지 않으면 null */
  const feedFor = (r: Row): number | null => {
    const i = facts!.own(r.spot.move);
    return r.times > 0 && r.times < 1 && m.feed[i]! > 0 ? feedDown(m.feed[i]! * r.times, !!(m.flags[i]! & FLAG_PER_REV), inch) : null;
  };
  function says(r: Row): Node[] {
    const { spot: t } = r;
    const i = facts!.own(t.move);
    const rev = !!(m.flags[i]! & FLAG_PER_REV);
    const f = feedFor(r);
    const step = !r.times && t.p ? stepFor(t, most()) : 0;
    const list: Node[] = [
      toolSpan(r.tool),
      h('span', {}, KIND[t.what]),
      t.h === Infinity ? h('b', {}, '이송이 날 끝보다 넓어 골이 이어지지 않습니다') : h(r.times < 1 ? 'b' : 'span', {}, h('span', { translate: 'no' }, `Rz ${t.most ? '≤ ' : ''}${high(t.h)} ${micro}`), ' (', h('span', {}, `Ra 약 ${high(t.h * RA_OF_RZ)}`), ')'),
      ...(t.p ? [h('span', {}, `옆 폭 ${fmtNum(t.p, inch ? 4 : 3)}`)] : []),
      ...(t.s ? [h('span', {}, facts!.lathe ? `한 바퀴에 ${len(t.s)}` : `날 하나에 ${len(t.s)}`)] : []),
      ...(f !== null ? [h('span', { translate: 'no' }, `F${fText(m.feed[i]!, rev)} → F${fText(f, rev)}`)] : []),
      ...(!r.times ? [step ? h('span', {}, `이송으로는 되지 않습니다. 옆 폭 ${len(Math.floor(step * (inch ? 1e4 : 1e3)) / (inch ? 1e4 : 1e3))} 아래로 CAM에서 다시 내십시오`) : h('span', {}, '이송과 옆 폭을 함께 줄여야 합니다')] : []),
    ];
    return list.flatMap((x, k) => (k ? [document.createTextNode(' · '), x] : [x]));
  }

  // ───────────────────────── 셈 ─────────────────────────
  function rowsOf(): Row[] {
    const by = new Map<string, Row>();
    const limit = most();
    for (const [i, list] of facts!.result.spots) {
      const own = facts!.own(i);
      const key = `${m.line[own]} ${m.tool[own]}`;
      const times = limit === Infinity ? 1 : list.reduce((v, t) => Math.min(v, timesFor(t, limit)), 1);
      const had = by.get(key);
      if (!had) by.set(key, { line: m.line[own]!, tool: m.tool[own]!, spot: list[0]!, times });
      else {
        if (list[0]!.h > had.spot.h) had.spot = list[0]!;
        had.times = Math.min(had.times, times);
      }
    }
    return [...by.values()].sort((a, b) => b.spot.h - a.spot.h || a.line - b.line);
  }
  const TOOLS = ['공구', '줄 수', `가장 거친 Rz(${micro})`, `Ra 약(${micro})`, '넣은 값보다 거친 줄'];
  function table(rows: readonly Row[], look: string | null): HTMLElement {
    const tools = [...new Set(rows.map((r) => r.tool))];
    return h(
      'table',
      { class: look, 'aria-label': '공구마다의 이론 거칠기' },
      h('thead', {}, h('tr', {}, ...TOOLS.map((t, k) => h('th', { class: k ? 'num' : null }, t)))),
      h('tbody', {}, ...tools.map((n) => {
        const own = rows.filter((r) => r.tool === n);
        const [top] = own;
        const over = own.filter((r) => r.times < 1).length;
        return h('tr', {}, h('td', { class: 'wrap' }, toolSpan(n)), h('td', { class: 'num' }, fmtInt(own.length)), h('td', { class: 'num' }, h('div', { translate: 'no' }, high(top!.spot.h)), look ? at(top!.line) : mixSpan(lineAtLabel(d, top!.line))), h('td', { class: 'num', translate: 'no' }, high(top!.spot.h * RA_OF_RZ)), h('td', { class: 'num' }, want.um === null ? '—' : h(over ? 'b' : 'span', {}, fmtInt(over))));
      })),
    );
  }
  function lackList(live: boolean): HTMLElement[] {
    return [...facts!.result.lacks].map(([k, set]) => {
      const lines = [...new Set([...set].filter((i) => i >= 0).map((i) => m.line[facts!.own(i)]!))].sort((a, b) => a - b);
      return h('li', {}, h('span', {}, LACK[k]), ...(lines.length ? [' — ', h('span', {}, `${fmtInt(lines.length)}줄`), ', ', live ? at(lines[0]!) : mixSpan(lineAtLabel(d, lines[0]!))] : []));
    });
  }
  const goal = (): (Node | string)[] => (want.um === null ? [] : [h('span', {}, '넣은 값'), ' ', h('span', { translate: 'no' }, `${want.what === 'ra' ? 'Ra' : 'Rz'} ${fmtNum(want.um * show1, 2)} ${micro}`)]);
  const headline = (rows: readonly Row[]): string => {
    if (want.um === null) return '도면의 Rz나 Ra를 넣으면 그보다 거친 줄을 찾습니다.';
    const over = rows.filter((r) => r.times < 1).length;
    return over ? `넣은 값보다 거친 줄 ${fmtInt(over)}개` : '셈한 줄에서는 넣은 값보다 거친 데를 찾지 못했습니다.';
  };

  function show(): void {
    if (!facts) return;
    ready = null;
    save.disabled = csv.disabled = true;
    made.replaceChildren();
    delete d.finish;
    const rows = rowsOf();
    told.textContent = rows.length ? headline(rows) : '이론 거칠기를 셈할 수 있는 면이 없습니다.';
    const lacks = lackList(true);
    const notes = [...(lacks.length ? [h('h3', { class: 'ce-head' }, '셈하지 못한 것'), h('ul', { class: 'rs-why' }, ...lacks)] : []), ...note];
    if (!rows.length) return out.replaceChildren(...notes);
    csv.disabled = false;
    const over = rows.filter((r) => r.times < 1);
    const list = over.length ? over : rows;
    const color = h('button', { class: 'btn small', type: 'button' }, '3D의 길에 색으로 보기');
    color.addEventListener('click', () => {
      const f = facts!;
      leave();
      view.paint(ribbon(f));
    });
    const can = over.filter((r) => r.times > 0).length;
    const go = h('button', { class: 'btn small', type: 'button' }, 'F만 낮춘 새 파일 짓기');
    go.addEventListener('click', () => start(rows));
    const paper = h('input', { type: 'checkbox' });
    paper.addEventListener('change', () => {
      if (paper.checked) d.finish = () => print(rows);
      else delete d.finish;
    });
    delete d.shown?.finish;
    out.replaceChildren(
      h('h3', { class: 'ce-head' }, over.length ? '넣은 값보다 거친 줄' : '가장 거친 줄'),
      ...(moreList(d, 'finish', h('ul', { class: 'rs-why' }), list.length, TOP, (k) => h('li', {}, at(list[k]!.line), ' ', ...says(list[k]!))).filter(Boolean) as HTMLElement[]),
      h('p', { class: 'share-actions' }, ...(can ? [go] : []), color),
      ...(can < over.length ? [h('p', { class: 'ud-error' }, `이송을 낮춰도 되지 않는 줄이 ${fmtInt(over.length - can)}개 있습니다. 옆 폭을 줄여 CAM에서 다시 내야 합니다.`)] : []),
      h('div', { class: 'table-wrap' }, table(rows, 'grid ce-table')),
      ...notes,
      h('h3', { class: 'ce-head' }, '조심할 것'),
      h('ul', { class: 'rs-why' }, ...[...ABOUT, facts.lathe ? TURN_NOTE : MILL_NOTE].map((t) => h('li', {}, t))),
      h('label', { class: 're-check' }, paper, h('span', {}, '이 표를 작업 시트에도 싣기')),
    );
  }
  function print(rows: readonly Row[]): HTMLElement[] {
    const over = rows.filter((r) => r.times < 1);
    const list = (over.length ? over : rows).slice(0, PRINTED);
    const lacks = lackList(false);
    const rest = (over.length || rows.length) - list.length;
    return [
      h('h2', {}, '깎은 면의 이론 거칠기'),
      ...(want.um === null ? [] : [h('p', {}, ...goal(), ' — ', h('b', {}, headline(rows)))]),
      table(rows, null),
      h('ul', {}, ...list.map((r) => h('li', {}, mixSpan(lineAtLabel(d, r.line)), ' · ', ...says(r))), rest > 0 ? h('li', {}, `… ${fmtInt(rest)}개 더`) : null),
      ...(lacks.length ? [h('p', { class: 'sheet-note' }, '셈하지 못한 것'), h('ul', {}, ...lacks)] : []),
      ...[...ABOUT, facts!.lathe ? TURN_NOTE : MILL_NOTE].map((t) => h('p', { class: 'sheet-note' }, t)),
    ];
  }
  csv.addEventListener('click', () => {
    if (!facts) return;
    const rows = rowsOf();
    const num = (v: number): LoadCell => (v === Infinity ? '' : [v * per, 2]);
    const tool = (n: number): LoadCell => ({ file: toolName(d, n)[0] });
    const digits = inch ? 5 : 4;
    const tables: LoadCell[][][] = [
      [
        ['줄', '공구', '면', `Rz(${micro})`, `Ra 약(${micro})`, `날 끝의 반지름(${u})`, `한 번에 나아가는 거리(${u})`, `옆 폭(${u})`, '적힌 F', '넣은 값이 되는 F', `넣은 값이 되는 옆 폭(${u})`],
        ...rows.map((r): LoadCell[] => {
          const { spot: t } = r;
          const f = feedFor(r);
          const i = facts!.own(t.move);
          const step = want.um !== null && !r.times && t.p ? stepFor(t, most()) : 0;
          return [{ line: r.line }, tool(r.tool), KIND[t.what], num(t.h), num(t.h * RA_OF_RZ), [t.r, digits], t.s ? [t.s, digits] : '', t.p ? [t.p, digits] : '', [m.feed[i]!, 4], f === null ? '' : [f, 4], step ? [step, digits] : ''];
        }),
      ],
      [['셈하지 못한 것', '줄 수', '처음 줄'], ...[...facts.result.lacks].map(([k, set]): LoadCell[] => {
        const lines = [...new Set([...set].filter((i) => i >= 0).map((i) => m.line[facts!.own(i)]!))].sort((a, b) => a - b);
        return [LACK[k], [lines.length, 0], lines.length ? { line: lines[0]! } : ''];
      })],
    ];
    withExport('거칠기 CSV로 저장', (x) => x.saveFinish(d, tables));
  });

  /** 길을 이론 거칠기의 색으로 칠한 띠. 넣은 값이 있으면 그 두 배에서 가장 짙다 */
  function ribbon(f: Facts): Parameters<SimView['paint']>[0] {
    const seg: number[] = [];
    const of: number[] = [];
    for (let i = 0; i < f.moves.count; i++) {
      if (f.moves.kind[i] === MOVE_RAPID || f.moves.flags[i]! & FLAG_MACHINE_EST) continue;
      eachChord(f.moves, i, 1, inch ? 0.002 : 0.05, (...q) => {
        if (Math.hypot(q[3] - q[0], q[4] - q[1], q[5] - q[2]) < 1e-9) return;
        for (const v of q) seg.push(v);
        of.push(i);
      });
    }
    let top = 0;
    for (const [t] of f.result.spots.values()) if (t!.h < Infinity) top = Math.max(top, t!.h);
    const limit = most();
    if (limit < Infinity) top = 2 * limit;
    const point = (k: number): number[] => [seg[k]!, seg[k + 1]!, seg[k + 2]!];
    const strip: PowerFacts['strip'] = { count: of.length, at: (p) => [point(p * 6), point(p * 6 + 3)], air: () => false, ups: (p) => (f.lathe ? [[0, 1, 0], [1, 0, 0]] : [f.up?.(of[p]!) ?? [0, 0, 1]]), lift: f.lathe ? 0 : 1, cell: 0 };
    return {
      finish: true,
      mesh: stripMesh(strip, '이론 거칠기로 칠한 길', (p) => {
        const t = f.result.spots.get(of[p]!)?.[0];
        return t ? rampColor(Math.min(1, t.h / Math.max(1e-12, top))) : AIR_RGBA;
      }),
      top: `Rz ${high(top)} ${micro}`,
    };
  }

  // ───────────────────────── 넣기 ─────────────────────────
  function fill(): void {
    const what = h('select', { class: 'select', 'aria-label': '거칠기의 종류' }, h('option', { value: 'rz', translate: 'no' }, 'Rz'), h('option', { value: 'ra', translate: 'no' }, 'Ra'));
    what.value = want.what;
    const value = h('input', { type: 'number', step: 'any', inputmode: 'decimal', class: 'num-input', 'aria-label': `도면의 거칠기(${micro})` });
    value.value = want.um === null ? '' : String(Number((want.um * show1).toPrecision(6)));
    const put = (): void => {
      const n = readNum(value, '0보다 큰 수를 넣으십시오.', (x) => x > 0, [0, inch ? 4e5 : 1e4, '0보다 큰 수를 넣으십시오.']);
      if (n === undefined) return;
      want = { what: what.value as Unit, um: n === null ? null : n / show1 };
      remember(d.name, want);
      job?.abort();
      show();
    };
    what.addEventListener('change', put);
    value.addEventListener('change', put);
    form.replaceChildren(h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': '도면의 거칠기' }, h('span', { class: 'k' }, '도면의 거칠기'), h('div', { class: 'pl-cells' }, what, value, h('span', { translate: 'no' }, micro))));
  }

  // ───────────────────────── 짓기 ─────────────────────────
  const why = (text: string, line = -1): HTMLElement => h('li', {}, ...(line >= 0 ? [mixSpan(lineAtLabel(d, line)), ' ', h('code', { translate: 'no' }, sourceLine(nc.source, line).trim().slice(0, 120)), ' '] : []), h('span', {}, text));
  const refuse = (...list: HTMLElement[]): void => {
    made.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...list));
    made.focus({ preventScroll: true });
    made.scrollIntoView?.({ block: 'nearest' });
  };
  function start(rows: readonly Row[]): void {
    if (d.job) return refuse(why('여러 파일을 함께 연 작업의 이송은 고쳐 쓰지 않습니다. 부프로그램을 부르는 프로그램이면 한 파일로 펼쳐 저장한 뒤 그 파일을 여십시오.'));
    job?.abort();
    const { signal } = (job = new AbortController());
    ready = null;
    save.disabled = true;
    made.replaceChildren(h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
    void build(rows, signal).catch((e: unknown) => {
      if (signal.aborted) return;
      console.error(e);
      made.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
    });
  }
  const read = async (of: Uint8Array, signal: AbortSignal): Promise<NcPayload | null> => {
    const client = new ParseWorkerClient();
    signal.addEventListener('abort', () => client.dispose());
    const opts = { ...d.ncOptions, ...seatOpts(nc), ...settingsOpenOptions(app.settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe: !!nc.lathe } : {}), from: undefined, steps: true };
    // 645차: 놓은 자리가 아니라 저마다 제 좌표계의 값으로 고쳐 쓴다
    const got = (await client.open(d.name, of.slice().buffer, opts).finally(() => client.dispose())).nc;
    return got ? plainNc(got) : null;
  };
  async function build(rows: readonly Row[], signal: AbortSignal): Promise<void> {
    const alive = (): boolean => !signal.aborted && app.doc === d;
    const f = facts!;
    const limit = most();
    const first = await bytesOf(d);
    const was = await read(first, signal);
    if (!alive()) return;
    if (!was?.steps || was.moves.count !== m.count) return refuse(why('지은 파일을 읽지 못했습니다.'));
    if (was.steps.fault) return refuse(why(was.steps.fault.text, was.steps.fault.line));
    const times = new Map<number, number>();
    for (const [i, list] of f.result.spots) {
      const k = list.reduce((v, t) => Math.min(v, timesFor(t, limit)), 1);
      if (k > 0 && k < 1) times.set(f.own(i), Math.min(times.get(f.own(i)) ?? 1, k));
    }
    const { faces } = was;
    const seen = faces ? Uint8Array.from({ length: m.count }, (_, i) => (faceAt(faces, i) < 0 ? 0 : 1)) : null;
    // 부프로그램의 줄까지 고친 것이 다른 차례의 F를 바꾸면, 주 프로그램의 줄만 고친다
    for (const subs of [true, false]) {
      const p = await sliced(planFinish(was as never, times, subs, seen), alive);
      if (!p) return;
      const r = await sliced(makeFeeds(was as never, first, p.plan), alive);
      if (!r) return;
      const left = keptList(p.kept);
      if (!r.ok) return refuse(...r.whys.map((w) => why(w.text, w.line)), ...left);
      const now = await read(r.made.bytes, signal);
      if (!alive()) return;
      if (!now) return refuse(why('지은 파일을 읽지 못했습니다.'));
      const said = await sliced(sameButFeed(was as never, now as never, r.made, p.marks, p.plan, p.ask), alive);
      if (!said) return;
      if ('text' in said) {
        if (subs) continue;
        return refuse(why(said.text, said.line), ...(said.more ? [why(said.more)] : []));
      }
      const feed = new Map(Array.from(said.feed, (v, k) => [p.marks.move[k]!, v]));
      return built(rows, was, now, r.made, left, feed);
    }
  }
  function keptList(kept: ReadonlyMap<number, FeedKeep>): HTMLElement[] {
    const by = new Map<FeedKeep, Set<number>>();
    for (const [i, k] of kept) {
      if (!by.has(k)) by.set(k, new Set());
      by.get(k)!.add(m.line[i]!);
    }
    return [...by].map(([k, lines]) => h('li', {}, h('span', {}, keepText(k)), ' — ', h('span', {}, `${fmtInt(lines.size)}줄`), ', ', at([...lines].reduce((a, b) => Math.min(a, b)))));
  }
  function built(rows: readonly Row[], was: NcPayload, now: NcPayload, r: FeedMade, left: HTMLElement[], feed: ReadonlyMap<number, number>): void {
    const f = facts!;
    const limit = most();
    const [t0, t1] = [totalTime(was.timeline), totalTime(now.timeline)];
    // 새 F로 다시 셈한 높이
    const still = new Set<number>();
    for (const [i, list] of f.result.spots) {
      const own = f.own(i);
      const k = m.feed[own]! > 0 ? (feed.get(own) ?? m.feed[own]!) / m.feed[own]! : 1;
      if (list.some((t) => (k === 1 ? t.h : heightAt(t, k)) > limit * (1 + 1e-6))) still.add(m.line[own]!);
    }
    const bare = (t: string): string => (nc.kind === 'heidenhain' ? t.replace(/^\s*\d+\s+/, '') : t);
    const text = (i: number): string => sourceLine(now.source, i);
    const changed: number[] = [];
    for (let i = 0; i < r.source.length; i++) if (bare(text(i)) !== bare(sourceLine(was.source, r.source[i]!))) changed.push(i);
    const over = rows.filter((x) => x.times < 1).length;
    delete d.shown?.['finish-made'];
    made.replaceChildren(
      h('h3', { class: 'ce-head' }, 'F만 낮춘 새 파일'),
      h('p', {}, h('b', {}, `넣은 값보다 거친 줄 ${fmtInt(over)}개 → ${fmtInt(still.size)}개`), ' ', h('span', {}, `예상 시간 ${formatDuration(t0)} → ${formatDuration(t1)}`)),
      h('p', {}, h('span', {}, `이동 ${fmtInt(m.count)}개의 길이 모두 처음 파일과 같습니다.`), ' ', h('span', {}, '올린 F는 없습니다.')),
      ...(moreList(d, 'finish-made', h('ul', { class: 'rs-why uf-text' }), changed.length, TOP, (k) => {
        const [i, old] = [changed[k]!, r.source[changed[k]!]!];
        const same = r.source[i - 1] !== old && (i + 1 >= r.source.length || r.source[i + 1] !== old);
        return h('li', {}, h('span', { class: 'ce-at' }, mixSpan(lineAtLabel(d, old))), ' ', ...(same || i === r.source.indexOf(old) ? [h('code', { translate: 'no' }, sourceLine(was.source, old).trim()), ' → '] : [h('span', {}, '뒤에 더함'), ' ']), h('code', { translate: 'no' }, text(i).trim()));
      }).filter(Boolean) as HTMLElement[]),
      ...(left.length ? [h('h3', { class: 'ce-head' }, '손대지 않은 것'), h('ul', { class: 'rs-why' }, ...left)] : []),
      ...(r.notes.length ? [h('ul', { class: 'rs-why' }, ...r.notes.map((w) => why(w.text, w.line)))] : []),
      h('p', { class: 'ce-note' }, '이송이 너무 작으면 날이 살을 파고들지 못하고 문질러 오히려 거칠어지고, 칩이 끊기지 않을 수 있습니다. 공구 회사가 적은 가장 작은 이송보다 작아졌는지 보십시오.'),
    );
    const ext = /\.[^.]+$/.exec(d.name)?.[0] ?? '';
    ready = (): void => withExport('새 파일로 저장', (x) => x.saveText(d.name, `-finish${ext}`, r.bytes, 'F를 고친 프로그램을 새 파일로 저장했습니다. 처음 파일은 그대로입니다.'));
    save.disabled = false;
    save.focus({ preventScroll: true });
    made.scrollIntoView?.({ block: 'nearest' });
  }

  // ───────────────────────── 재기 ─────────────────────────
  // 639차 검토: 면이 여럿이고 촘촘하면 몇십 초가 걸린다. 얼마나 했는지 보이고, 상자를 닫지 않고도 그만둘 수 있다
  const stop = h('button', { class: 'btn small', type: 'button' }, '그만두기');
  const again = h('button', { class: 'btn small', type: 'button' }, '다시 셈하기');
  stop.addEventListener('click', () => {
    job?.abort();
    told.textContent = '거칠기 셈을 그만뒀습니다.';
    out.replaceChildren(h('p', { class: 'share-actions' }, again));
    again.focus({ preventScroll: true });
  });
  again.addEventListener('click', () => {
    void run();
    stop.focus({ preventScroll: true });
  });
  async function run(): Promise<void> {
    const { signal } = (job = new AbortController());
    const percent = h('span', { 'aria-hidden': 'true' });
    told.replaceChildren(h('span', {}, '다 깎은 면을 따라 거칠기를 셈하는 중입니다.'), percent);
    out.replaceChildren(h('p', { class: 'share-actions' }, stop));
    const say = (done: number): void => {
      const text = ` ${Math.floor(done * 100)}%`;
      if (percent.textContent !== text) percent.textContent = text;
    };
    try {
      const got = await view.finish(d, signal);
      if (signal.aborted) return;
      if (!got) return leave();
      if (typeof got === 'string') {
        if (document.activeElement === stop) no.focus({ preventScroll: true });
        told.textContent = got;
        out.replaceChildren();
        return;
      }
      facts = await measure(nc, got, () => !signal.aborted && app.doc === d, say);
      if (!facts) return;
      job = null;
      const sure = 'turn' in got ? got.turn.sure : got.mill.stock.sure;
      note = [
        ...('mill' in got && got.seat ? [h('p', { class: 'ce-note' }, h('span', {}, '여러 자리에 놓은 파일이라 이 자리의 부품 하나만 봤습니다. 다른 자리는 깎기 탭의 「고칠 자리」에서 고르십시오:'), ' ', h('b', { translate: 'no' }, got.seat))] : []),
        ...('mill' in got && got.lost ? [h('p', { class: 'ce-note' }, '반경 보정을 켠 줄에 적힌 길이 도면의 윤곽인지 공구 중심의 길인지 모릅니다. 깎기 탭에서 고르지 않으면 원호에서 값이 조금 다를 수 있습니다.')] : []),
        ...('faces' in got && got.faces?.sides.some((x) => !x.joined) && got.faces.sides.length > 1 ? [h('p', { class: 'ce-note' }, '회전축만 돌렸거나 작업 좌표계가 다른 면은 다른 면과의 자리를 몰라 따로 셈했습니다. 다른 면에서 이미 깎아 없앤 데도 거친 줄로 나올 수 있습니다.')] : []),
        ...(sure ? [] : [h('p', { class: 'ce-note' }, '소재의 크기를 어림했습니다. 소재의 끝에 닿은 면이 빠지거나 더 보일 수 있습니다.')]),
      ];
      const lost = document.activeElement === no || document.activeElement === stop;
      fill();
      show();
      if (lost) form.querySelector<HTMLElement>('input')?.focus({ preventScroll: true });
    } catch (e) {
      if (signal.aborted) return;
      console.error(e);
      told.replaceChildren(mixSpan(mix`거칠기를 셈하지 못했습니다: ${errorParts(e)}`));
      const lost = document.activeElement === stop;
      out.replaceChildren(h('p', { class: 'share-actions' }, again));
      if (lost) again.focus({ preventScroll: true });
    }
  }
  void run();
}
