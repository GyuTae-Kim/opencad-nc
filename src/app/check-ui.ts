/**
 * 643차: 돌리기 전 확인 한 장 — 정보 탭의 단추를 누를 때 받는 조각. 저마다 다른 화면에 있는 답을 갈래마다 한 줄로 모으고, 사람이 기계에서 확인할 것을 프로그램에서 뽑아 빈칸으로 둔다.
 *
 * - **새로 셈하지 않는다**: 갈래마다의 답은 그 화면의 조각이 제 셈에서 낸다(reachCheck · holeCheck · lengthCheck · condCheck · tapCheck · powerCheck · compCheck · portLine, 닿는 줄은 sim.ts contacts). 여기서는 늘어놓기만 한다.
 * - **보지 않은 것을 괜찮은 것처럼 적지 않는다**: 답은 넷이고(check-doc.ts), 안전하다고 말하지 않는다. 걸린 것이 없는 줄에도 초록을 칠하지 않는다.
 * - 가벼운 것은 열 때 바로 보고, 끝까지 깎아야 아는 다섯(닿음 · 고정구 · 길이 · 절삭 조건 · 힘)은 누르면 한 번에 본다. 소재 · 공구 · 고정구 · 재료를 고치면 닿는 줄만 다시 「보지 않음」이 된다(sim.ts stamp).
 * - 더한 프로그램은 이 창에서만 쥔다. 소재는 그 프로그램의 것이고, 기계와 공구 표, 재료는 이 브라우저에 넣어 둔 것이다.
 */
import './edit.css';
import { CHECKS, lineOf, stopsOf, toolAsks, unreadGaps, withUnread, wordLine, type CheckKey, type CheckLine, type CheckState } from './check-doc';
import { ParseWorkerClient } from './client';
import { compCheck } from './comp-ui';
import { condCheck, tapCheck, type CondHost } from './cond-ui';
import { docLate } from './core';
import { createDoc, lineAtLabel, unitLabel, type NcDoc, type PanelTab } from './doc';
import { h, loadDone, loadFailed, mixSpan, toast } from './dom';
import { toolName } from './faces';
import { fileList, fileText, joinMixed, mix, type Mixed } from './filetext';
import { fmtInt, fmtNum, formatBytes, screenLanguage } from './format';
import { holeCheck } from './hole-ui';
import { lengthCheck } from './kit-ui';
import type { LoadCell } from './load-ui';
import { shop } from './machine';
import { pickFiles, type InfoPanel } from './panel-info';
import { portLine } from './port-ui';
import { powerCheck } from './power-ui';
import { errorParts, type NcPayload } from './protocol';
import { machineOrigins, reachCheck } from './reach-ui';
import { driftOf, driftText, seatCheck, seatRows } from './seat-doc';
import { plainNc } from '../seats';
import { settingsOpenOptions } from './settings';
import type { KitCut, PowerFacts, SimView } from './sim';
import type { TouchHost, TouchRow } from './touch-ui';
import { openModal } from './url-dialog';

const TITLE = '돌리기 전 확인';
/** 갈래마다: 이름, 자세한 답이 있는 탭과 그 묶음의 제목 */
const ABOUT: Record<CheckKey, readonly [name: string, tab: PanelTab, group: string]> = {
  warn: ['해석 경고', 'info', ''],
  seat: ['자리마다의 원점', 'info', '자리마다의 원점'],
  reach: ['기계의 이동 범위', 'info', '기계의 이동 범위'],
  touch: ['공구가 소재에 닿음', 'sim', ''],
  fixture: ['고정구에 닿음', 'sim', '고정구'],
  length: ['날 길이와 나온 길이', 'tools', '공구 준비표와 수명'],
  holes: ['구멍마다의 공정', 'tools', '구멍마다의 공정 점검'],
  tap: ['탭의 이송과 피치', 'sim', ''],
  comp: ['반경 보정 값', 'sim', '반경 보정'],
  cond: ['절삭 조건의 한계', 'sim', '절삭 조건'],
  power: ['깎는 힘과 동력', 'sim', '깎는 힘과 동력'],
  port: ['다른 컨트롤러로 옮길 때', 'info', '다른 컨트롤러로 옮기기 전 점검'],
};
/** 끝까지 깎아야 아는 것 */
const HEAVY: readonly CheckKey[] = ['touch', 'fixture', 'length', 'cond', 'power'];
const STATE: Record<CheckState, string> = { hit: '걸림', clear: '걸린 것 없음', part: '일부는 보지 않았음', blind: '보지 않았음', none: '이 프로그램에는 없음' };
const NOTE = '걸린 것이 없다는 것은 넣은 값으로 본 데까지의 답이고, 안전하다는 뜻이 아닙니다. 처음 돌릴 때는 급속을 낮추고 한 블록씩 확인하십시오.';
/** 줄 번호를 늘어놓는 수 */
const LINES = 8;

// ───────────────────────── 문서마다 ─────────────────────────

/** 깎아 본 답(그때의 값 stamp) */
interface Cut {
  stamp: string;
  touch: { touch: TouchHost; cond: CondHost } | string;
  length: KitCut | string;
  power: PowerFacts | string | null;
  /** 힘까지 잰 때의 재료와 한도가 있었나(없었으면 재지 않았다) */
  powered: boolean;
}
interface Look {
  /** 연 문서는 0, 더한 것은 더한 차례(표시의 열쇠) */
  id: number;
  doc: NcDoc;
  light: Map<CheckKey, CheckLine>;
  cut: Cut | null;
}
interface Open {
  nc: NcPayload;
  main: Look;
  others: Look[];
  /** 화면에서 표시한 것(문서 이름과 열쇠) */
  ticks: Set<string>;
  paper: boolean;
}
let added = 0;
const open = new WeakMap<NcDoc, Open>();
function current(d: NcDoc): Open {
  const was = open.get(d);
  if (was?.nc === d.nc) return was;
  // 줄을 고쳤거나 다시 읽었다: 이 문서의 답은 모두 새로 본다. 표시는 물음이 같을 때만 남는다(열쇠에 값이 든다)
  const now: Open = { nc: d.nc!, main: { id: 0, doc: d, light: new Map(), cut: null }, others: was?.others ?? [], ticks: was?.ticks ?? new Set(), paper: was?.paper ?? false };
  open.set(d, now);
  return now;
}

// ───────────────────────── 갈래마다의 답 ─────────────────────────

function warnLine(d: NcDoc): CheckLine {
  const nc = d.nc!;
  const items = nc.warnItems;
  return lineOf('warn', {
    looked: true,
    count: items.length,
    seen: [[`프로그램 ${fmtInt(nc.source.lineCount)}줄을 읽었습니다.`]],
    worst: items[0] ? { line: items[0].line, text: [items[0].text] } : null,
    gaps: [...unreadGaps(nc), ...(nc.notices.some((n) => n.kind === 'dialect-maybe') ? [['어느 컨트롤러의 프로그램인지 확실하지 않습니다. 정보 탭의 「G-code 형식」에서 고르십시오.']] : [])],
  });
}
/** 닿은 줄의 판정(touch-ui.ts TouchRow.state)마다의 말 */
const stateText = (state: string, n: number): string => {
  if (state === '확실하지 않음') return `확실하지 않음 ${fmtInt(n)}곳`;
  if (state === '가까움') return `가까움 ${fmtInt(n)}곳`;
  if (state === '닿을 수 있음') return `닿을 수 있음 ${fmtInt(n)}곳`;
  return state === '절단한 뒤' ? `절단한 뒤에 깎음 ${fmtInt(n)}곳` : `닿음 ${fmtInt(n)}곳`;
};
/** 닿은 줄에서: 소재에 닿는 것과 고정구(척 · 심압대)에 닿는 것 */
function touchLines(d: NcDoc, t: TouchHost): [CheckLine, CheckLine] {
  const u = unitLabel(d.scene.units);
  // 645차: 옆 자리의 소재는 그 자리의 이름까지 적혀 있다(sim.ts contacts)
  const own = (r: TouchRow): boolean => r.on === '소재' || (typeof r.on === 'string' && r.on.startsWith('옆 자리의 소재'));
  const stock = t.rows.filter(own);
  const held = t.rows.filter((r) => !own(r));
  const kinds = (rows: readonly TouchRow[]): Mixed[] => {
    const by = new Map<string, number>();
    for (const r of rows) by.set(r.state, (by.get(r.state) ?? 0) + 1);
    return by.size ? [joinMixed([...by].map(([k, n]) => [stateText(k, n)]))] : [];
  };
  const worst = (rows: readonly TouchRow[]): CheckLine['worst'] => {
    const r = rows.reduce<TouchRow | null>((p, q) => (!p || Number(q.state === '닿음') - Number(p.state === '닿음') > 0 || (p.state === q.state && q.depth > p.depth) ? q : p), null);
    return r && { line: r.line, text: joinMixed([[{ file: t.name(r.tool)[0] }], [r.part], [r.on], [r.state], ...(r.depth ? [[`깊이 ${fmtNum(r.depth)} ${u}`]] : [])]) };
  };
  const { stock: a, fixture: b } = t.missed;
  return [
    lineOf('touch', { looked: true, count: stock.length, seen: [...kinds(stock), ['급속과 자루 · 홀더가 소재를 지나는지 끝까지 깎아 봤습니다.']], worst: worst(stock), gaps: a.map((x) => [x]) }),
    lineOf('fixture', {
      looked: b !== null && (t.fixtures.length > 0 || !!d.nc!.lathe),
      count: held.length,
      seen: [...kinds(held), d.nc!.lathe ? ['넣은 척과 심압대에 닿는지 봤습니다.'] : [`놓은 고정구 ${fmtInt(new Set(t.fixtures.map((f) => JSON.stringify([f.name, f.face]))).size)}개에 닿는지 급속까지 봤습니다.`]],
      worst: worst(held),
      gaps: b === null ? [d.nc!.lathe ? ['척과 심압대를 넣지 않았습니다. 깎기 탭의 「척과 심압대」에 넣으십시오.'] : ['고정구를 놓지 않았습니다. 깎기 탭의 「고정구」에 바이스와 클램프를 놓으십시오.']] : b.map((x) => [x]),
    }),
  ];
}
/** 지금 아는 답. 아직 깎아 보지 않은 것은 「보지 않음」이다 */
function linesOf(x: Look, stamp: string | null, sim: boolean): CheckLine[] {
  const d = x.doc;
  const fresh = x.cut && (stamp === null || x.cut.stamp === stamp) ? x.cut : null;
  const wait = (key: CheckKey): CheckLine => lineOf(key, { looked: false, count: 0, seen: [], gaps: [[!sim ? '깎기를 쓸 수 없는 화면이라 보지 않았습니다.' : x.cut ? '깎아 본 뒤에 소재나 공구, 고정구의 값이 바뀌었습니다. 다시 보십시오.' : '아직 깎아 보지 않았습니다. 「끝까지 깎아서 보기」를 누르면 봅니다.']] });
  const cutLine = (key: CheckKey): CheckLine => {
    if (key === 'power') {
      const ready = powerCheck(d, null);
      if (ready) return ready;
      return (fresh?.powered && powerCheck(d, fresh.power)) || wait(key);
    }
    if (key === 'length' && d.nc!.lathe) return lengthCheck(d, '선반은 필요한 길이를 재지 않습니다.');
    if (!fresh) return wait(key);
    if (key === 'length') return lengthCheck(d, fresh.length);
    if (typeof fresh.touch === 'string') return lineOf(key, { looked: false, count: 0, seen: [], gaps: [[fresh.touch]] });
    return key === 'cond' ? condCheck(fresh.touch.cond) : touchLines(d, fresh.touch.touch)[key === 'touch' ? 0 : 1];
  };
  const unread = unreadGaps(d.nc!);
  return CHECKS.flatMap((key) => {
    const y = HEAVY.includes(key) ? cutLine(key) : x.light.get(key);
    return y ? [withUnread(y, unread)] : [];
  });
}

// ───────────────────────── 사람이 확인할 것 ─────────────────────────

/** 물음 하나. key에 값이 들어, 값이 바뀌면 표시가 풀린다 */
interface Ask {
  key: string;
  what: Mixed;
  /** 프로그램이나 이 브라우저가 아는 것 */
  known: Mixed[];
  /** 기계의 값을 손으로 적을 칸을 둔다 */
  blank: boolean;
  line: number;
}
function asksOf(d: NcDoc, skips: boolean): { title: Mixed; asks: Ask[] }[] {
  const nc = d.nc!;
  const inch = nc.units === 'inch';
  const u = unitLabel(d.scene.units);
  const k = inch ? 25.4 : 1;
  const size = (v: number): string => fmtNum(v, inch ? 4 : 3);
  const setup = ((s) => s.list[s.use])(shop.get());
  const ask = (what: Mixed, known: Mixed[] = [], blank = false, line = -1): Ask => ({ key: JSON.stringify([what, known]), what, known, blank, line });
  /** 이동 범위에 넣어 둔 기계의 값(축마다) */
  const kept = (v: readonly (number | null)[] | undefined, name: readonly string[]): Mixed[] => {
    const l = (v ?? []).flatMap((x, a) => (x === null || !name[a] ? [] : [`${name[a]}${size(x / k)}`]));
    return l.length ? [[`이동 범위에 넣은 값 ${l.join(' ')}`]] : [];
  };
  const m = nc.moves;
  // 쓰는 작업 좌표계와 처음 쓰는 줄. 기계 좌표(255)는 작업 좌표계가 아니다
  const wcs = new Map<number, number>();
  for (let i = 0, was = -1; i < m.count; i++) {
    const w = m.wcs[i]!;
    if (w !== was && w !== 255 && !wcs.has(w)) wcs.set(w, m.line[i]!);
    was = w;
  }
  // 644차: 여러 자리에 놓은 파일은 머리에 자리마다의 원점이 있다. 645차: 깎아 본 자리(정보 탭에서 고친 것까지)를 적고, 기계에 넣은 원점과 다르면 그것도
  const seats = seatRows(nc);
  const drift = seats && setup ? driftOf(seats, setup.origins, inch).off : [];
  const seatSays = (name: string): Mixed[] =>
    (seats ?? []).flatMap((s, i): Mixed[] => {
      if (!i || s.name !== name || s.at.every((v) => v === null)) return [];
      const [x, y, z] = s.at.map((v) => (v === null ? '?' : size(v)));
      return [[s.n ? `${fmtInt(s.n)}번 자리: 처음 자리의 원점에서 X${x} Y${y} Z${z}` : `처음 좌표계의 원점에서 X${x} Y${y} Z${z}`]];
    });
  const driftSays = (name: string): Mixed[] => drift.filter((x) => x.row.name === name).map((x) => driftText(x, u, inch ? 4 : 3));
  const zero = nc.kind === 'heidenhain' ? [ask(['작업 원점(프리셋)이 부품의 그 자리에 있는지'], [], true)] : [...wcs].map(([w, line]) => ((name) => ask(mix`작업 원점 ${{ file: name }}`, [...seatSays(name), ...kept(setup?.origins[name], ['X', 'Y', 'Z']), ...driftSays(name)], true, wordLine(nc, line, name.replaceAll(' ', ''))))(docLate().wcsLabel(w, nc.dialect)));
  // 645차: 처음 급속의 높이는 그 자리의 작업 좌표로(기계의 화면에 나오는 값)
  const rows = toolAsks(plainNc(nc)).filter((t) => t.tool >= 0);
  const tools = rows.map((t) => {
    const [name] = toolName(d, t.tool);
    const label = nc.tools.find((x) => x.number === t.tool)?.name ?? '';
    const lengths = t.h.length ? t.h.map(({ n, line }) => ask(mix`길이 보정 ${{ file: `H${n}` }}`, [...kept(setup?.lengths[`H${n}`], nc.lathe ? ['X', 'Y', 'Z'] : ['', '', 'Z']), ...(n !== t.tool && t.tool < 100000 && !nc.lathe ? [['공구 번호와 다른 번호입니다.']] : [])], true, line)) : [ask([nc.lathe ? '공구 보정(X · Z)과 노즈 반지름' : '공구 길이'], [], true, t.line)];
    const radii = t.d.map(({ n, line }) => ask(mix`반경 보정 ${{ file: `D${n}` }}`, ((v) => (typeof v === 'number' ? [[`이동 범위에 넣은 값 R${size(v / k)}`]] : []))(setup?.radii?.[`D${n}`]?.[2]), true, line));
    const { first } = t;
    const near = first ? [ask(nc.lathe ? [`처음 급속으로 가는 자리 X${size(first.at[0] * 2)} Z${size(first.at[2])}`] : [`처음 급속으로 가는 높이 Z${size(first.at[2])}`], [], false, first.line)] : [];
    return { title: [{ file: [name, ...(label && label !== name ? [label] : [])].join(' ') }] as Mixed, asks: [...lengths, ...radii, ...near] };
  });
  const stops = stopsOf(nc);
  /** 첫 줄은 따로 누르게 적으므로 둘째부터 */
  const list = (l: readonly number[]): Mixed[] => (l.length > 1 ? [joinMixed([...l.slice(1, LINES).map((x): Mixed => [`줄 ${fmtInt(x + 1)}`]), ...(l.length > LINES ? [['…']] : [])])] : []);
  const s = nc.stock;
  return [
    { title: ['작업 원점'], asks: zero },
    { title: ['소재와 고정구'], asks: [ask(['소재의 크기와 놓은 방향'], [[s ? `파일이 적은 소재 ${s.max.map((v, a) => size(v - s.min[a]!)).join(' × ')} ${u}` : '파일에 소재의 크기가 없습니다.']], !s), ask([nc.lathe ? '척의 조와 물린 길이, 심압대' : '바이스와 클램프의 자리, 물린 깊이'], [], true)] },
    ...tools,
    {
      title: ['기계의 스위치'],
      asks: [
        ...(stops.optional.length ? [ask([`옵션 스톱(M1) ${fmtInt(stops.optional.length)}곳에서 멈출지`], list(stops.optional), false, stops.optional[0]!)] : []),
        ...(stops.stop.length ? [ask([`멈춤 ${fmtInt(stops.stop.length)}곳에서 할 일`], list(stops.stop), true, stops.stop[0]!)] : []),
        ...(stops.skip.length ? [ask([`블록 건너뛰기(/) ${fmtInt(stops.skip.length)}줄을 건너뛸지`], [...list(stops.skip), [skips ? '앱은 건너뛴 것으로 봤습니다.' : '앱은 건너뛰지 않은 것으로 봤습니다.']], false, stops.skip[0]!)] : []),
        ask(['급속과 이송의 배율을 낮췄는지, 한 블록씩 돌리는지']),
      ],
    },
  ];
}

// ───────────────────────── 상자 ─────────────────────────

const keyOf = (x: Look, title: Mixed, a: Ask): string => `${x.id} ${JSON.stringify(title)} ${a.key}`;
const joined = (l: readonly Mixed[]): Node[] => l.flatMap((m, i) => [...(i ? [document.createTextNode(' · ')] : []), mixSpan(m, undefined, true)]);
const answerText = (x: CheckLine): string => (x.state === 'hit' ? `걸림 ${fmtInt(x.count)}곳` : STATE[x.state]);

export function startCheck(p: InfoPanel, d: NcDoc): void {
  const o = current(d);
  const { settings } = p.host;
  let alive = true;
  let job: AbortController | null = null;
  let view: SimView | null = null;
  /** 문서마다 지금 깎기의 값(모르면 null: 깎기 조각을 아직 받지 않았다) */
  const stamps = new Map<Look, string>();
  const sides = new Map<Look, SimView>();
  const heavy = !!p.host.simLoader;
  const looks = (): Look[] => [o.main, ...o.others];

  const about = h('p', {}, '저마다 다른 화면에 있는 점검의 답을 한 장에 모읍니다. 무엇을 어떤 값으로 보았는지와, 보지 않은 것을 줄마다 적습니다.');
  const told = h('p', { class: 'hint', role: 'status' });
  const at = h('span', { 'aria-hidden': 'true' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const button = (label: string, look: string): HTMLButtonElement => h('button', { class: look, type: 'button' }, label);
  const [run, stop, more] = [button('끝까지 깎아서 보기', 'btn small'), button('그만두기', 'btn small'), button('다른 프로그램 더하기…', 'btn small')];
  const [print, csv, no] = [button('인쇄', 'tbtn primary'), button('CSV로 저장', 'tbtn outline'), button('닫기', 'tbtn outline')];
  const paper = h('input', { type: 'checkbox' });
  paper.checked = o.paper;
  paper.addEventListener('change', () => {
    o.paper = paper.checked;
    if (o.paper) d.check = forSheet;
    else delete d.check;
  });

  const now = (x: Look): CheckLine[] => linesOf(x, stamps.get(x) ?? null, heavy);

  // ── 그리기 ──
  const goLine = (line: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line)));
    b.addEventListener('click', () => {
      leave();
      p.host.selectLine(line, undefined, true);
    });
    return b;
  };
  const visit = (key: CheckKey): HTMLElement => {
    const [name, tab, group] = ABOUT[key];
    const b = h('button', { class: 'linkish ck-name', type: 'button', title: '누르면 그 화면으로' }, name);
    b.addEventListener('click', () => {
      leave();
      d.panelTab = tab;
      p.host.togglePanel(true);
      p.render();
      const find = (): void => {
        const el = group ? [...p.body.querySelectorAll<HTMLElement>('[data-group]')].find((x) => x.dataset.group === group) : p.body.firstElementChild;
        if (!(el instanceof HTMLElement)) return;
        el.scrollIntoView?.({ block: 'start' });
        el.querySelector<HTMLElement>('button, input, select')?.focus({ preventScroll: true });
      };
      // 깎기 탭은 조각을 받은 뒤에 그려진다(그 그리기가 같은 약속에 먼저 걸려 있다)
      if (tab === 'sim' && p.host.simLoader) void p.host.simLoader().then(() => p.doc === d && find(), (e: unknown) => console.error(e));
      else find();
    });
    return b;
  };
  const count = (l: readonly CheckLine[], ...s: CheckState[]): number => l.filter((x) => s.includes(x.state)).length;
  const summary = (l: readonly CheckLine[]): string => `걸린 항목 ${fmtInt(count(l, 'hit'))}개 · 보지 않은 것이 있는 항목 ${fmtInt(l.filter((x) => x.state === 'part' || x.state === 'blind' || (x.state === 'hit' && x.gaps.length)).length)}개 · 걸린 것 없는 항목 ${fmtInt(count(l, 'clear'))}개`;
  /** 갈래마다의 표. mine = 연 문서의 것(줄을 누르면 간다) */
  function table(l: readonly CheckLine[], screen: boolean, mine: boolean): HTMLElement {
    const lineNode = (n: number): Node[] => (n < 0 ? [] : [mine && screen ? goLine(n) : mine ? mixSpan(lineAtLabel(d, n)) : h('span', {}, `줄 ${fmtInt(n + 1)}`), document.createTextNode(' ')]);
    return h(
      'table',
      // 휴대폰에서는 한 줄을 세 칸이 아니라 쌓아 보인다(edit.css): 꼴을 바꾸면 브라우저가 표의 뜻을 빼므로 역할을 밝힌다
      { class: screen ? 'grid ck-table ck-rows' : 'ck-table', role: 'table', 'aria-label': '점검 항목마다의 답' },
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, ...['점검 항목', '답', '본 것과 보지 않은 것'].map((t) => h('th', { role: 'columnheader' }, t)))),
      h(
        'tbody',
        { role: 'rowgroup' },
        ...l.map((x) =>
          h(
            'tr',
            { role: 'row', 'data-state': x.state },
            h('td', { role: 'cell', class: 'wrap ck-key' }, screen && mine ? visit(x.key) : ABOUT[x.key][0]),
            h('td', { role: 'cell', class: 'wrap ck-answer' }, h(x.state === 'clear' || x.state === 'none' ? 'span' : 'b', {}, answerText(x))),
            h(
              'td',
              { role: 'cell', class: 'wrap ck-says' },
              ...(x.worst ? [h('div', {}, ...lineNode(x.worst.line), mixSpan(x.worst.text, undefined, true))] : []),
              ...x.seen.map((m) => h('div', { class: 'ce-note' }, mixSpan(m, undefined, true))),
              ...(x.gaps.length ? [h('ul', { class: 'ck-gaps', 'aria-label': '보지 않은 것' }, ...x.gaps.map((g) => h('li', {}, mixSpan(g, undefined, true))))] : []),
            ),
          ),
        ),
      ),
    );
  }
  /** 프로그램이 여럿이면: 프로그램마다 한 줄, 갈래마다 한 칸 */
  function matrix(screen: boolean): HTMLElement {
    const all = looks().map((x) => [x, now(x)] as const);
    return h(
      'table',
      { class: screen ? 'grid ck-table' : 'ck-table', 'aria-label': '프로그램마다의 답' },
      h('thead', {}, h('tr', {}, h('th', {}, '점검 항목'), ...all.map(([x]) => h('th', { translate: 'no' }, x.doc.name)))),
      h('tbody', {}, ...CHECKS.map((key) => h('tr', {}, h('td', { class: 'wrap ck-key' }, ABOUT[key][0]), ...all.map(([, l]) => ((x) => h('td', { class: 'wrap', 'data-state': x?.state }, x ? h(x.state === 'clear' || x.state === 'none' ? 'span' : 'b', {}, answerText(x)) : '—'))(l.find((y) => y.key === key)))))),
    );
  }
  function asks(x: Look, screen: boolean): HTMLElement[] {
    const { doc } = x;
    return asksOf(doc, settings.blockDelete)
      .filter((g) => g.asks.length)
      .map((g) => {
        const rows = g.asks.map((a) => {
          const key = keyOf(x, g.title, a);
          const where: Node[] = a.line < 0 ? [] : [document.createTextNode(' '), x === o.main && screen ? goLine(a.line) : h('span', {}, `줄 ${fmtInt(a.line + 1)}`)];
          const known = a.known.length ? [document.createTextNode(' '), h('span', { class: 'ce-note' }, ...joined(a.known))] : [];
          if (!screen) return h('li', {}, h('span', { translate: 'no' }, o.ticks.has(key) ? '☑ ' : '☐ '), mixSpan(a.what, undefined, true), ...known, ...where, ...(a.blank ? [' ', h('span', { class: 'ck-blank' })] : []));
          const cb = h('input', { type: 'checkbox' });
          cb.checked = o.ticks.has(key);
          cb.addEventListener('change', () => (cb.checked ? o.ticks.add(key) : o.ticks.delete(key)));
          return h('li', {}, h('label', { class: 'group-item' }, cb, h('span', { class: 'name' }, mixSpan(a.what, undefined, true))), ...known, ...where);
        });
        return h('div', { class: 'ck-group' }, h(screen ? 'h4' : 'h3', {}, mixSpan(g.title, undefined, true)), h('ul', { class: 'ck-asks' }, ...rows));
      });
  }
  function paint(): void {
    if (!alive) return;
    const main = now(o.main);
    const many = o.others.length > 0;
    const drop = (x: Look): HTMLElement => {
      const b = button('빼기', 'btn small');
      b.addEventListener('click', () => {
        o.others = o.others.filter((y) => y !== x);
        paint();
        more.focus({ preventScroll: true });
      });
      return b;
    };
    run.textContent = o.main.cut || o.others.some((x) => x.cut) ? '다시 깎아서 보기' : '끝까지 깎아서 보기';
    out.replaceChildren(
      ...(many ? [h('h3', { class: 'ce-head' }, '프로그램마다의 답'), h('div', { class: 'table-wrap' }, matrix(true))] : []),
      h('h3', { class: 'ce-head' }, ...(many ? [h('span', { translate: 'no' }, d.name)] : ['점검 항목마다의 답'])),
      h('p', {}, h('b', {}, summary(main))),
      h('div', { class: 'table-wrap' }, table(main, true, true)),
      h('p', { class: 'ce-note' }, NOTE),
      h('h3', { class: 'ce-head' }, '기계에서 사람이 확인할 것'),
      h('p', { class: 'ce-note' }, '프로그램이 부르는 번호와 자리를 뽑은 것입니다. 본 것에 표시하십시오. 인쇄하면 기계의 값을 적을 빈칸이 나옵니다.'),
      ...asks(o.main, true),
      ...o.others.map((x) => h('details', { class: 'ga-more' }, h('summary', {}, h('span', { translate: 'no' }, x.doc.name), ' — ', h('span', {}, summary(now(x)))), h('div', { class: 'table-wrap' }, table(now(x), true, false)), ...asks(x, true), h('div', { class: 'share-actions' }, drop(x)))),
    );
  }

  // ── 보기 ──
  /** 가벼운 것: 하나가 못 보았어도 나머지는 본다. want = 그 답을 아직 바라는가 */
  async function light(x: Look, want: () => boolean = () => alive): Promise<void> {
    const { doc } = x;
    const nc = doc.nc!;
    const on = (): boolean => want() && doc.nc === nc;
    const put = async (key: CheckKey, make: () => CheckLine | null | Promise<CheckLine | null>): Promise<void> => {
      try {
        const y = await make();
        if (y && on()) x.light.set(key, y);
      } catch (e) {
        console.error(e);
        if (on()) x.light.set(key, lineOf(key, { looked: false, count: 0, seen: [], gaps: [mix`셈하지 못했습니다: ${errorParts(e, false)}`] }));
      }
      paint();
    };
    await put('warn', () => warnLine(doc));
    await put('comp', () => compCheck(doc));
    await put('tap', () => tapCheck(doc, (n) => toolName(doc, n)));
    await put('port', () => portLine(doc, settings.haasCalls, on));
    await put('holes', () => holeCheck(doc, on));
    await put('seat', () => seatCheck(nc, machineOrigins(), unitLabel(doc.scene.units)));
    await put('reach', () => reachCheck(doc, settings));
  }
  async function loadSim(): Promise<SimView> {
    view ??= (await p.host.simLoader!()) as unknown as SimView;
    for (const x of looks()) {
      const v = sides.get(x) ?? (x === o.main ? view : view.other(x.doc));
      sides.set(x, v);
      stamps.set(x, v.stamp(x.doc));
    }
    return view;
  }
  async function heavyRun(): Promise<void> {
    if (job) return;
    const mine = (job = new AbortController());
    const { signal } = mine;
    show('끝까지 깎아 보는 중입니다.');
    try {
      await loadSim();
      const list = looks().filter((x) => !(x.cut && x.cut.stamp === stamps.get(x) && (x.cut.powered || powerCheck(x.doc, null))));
      const todo = list.length ? list : looks();
      for (const [k, x] of todo.entries()) {
        const v = sides.get(x)!;
        const need = powerCheck(x.doc, null) === null;
        const steps = [1, x.doc.nc!.lathe ? 0 : 1, need ? 1 : 0];
        const sum = steps.reduce((a, b) => a + b, 0);
        let gone = 0;
        const say = (n: number): void => {
          if (!alive || p.doc !== d || d.nc !== o.nc) return mine.abort();
          at.textContent = ` ${Math.floor(((k + (gone + n / 100) / sum) * 100) / todo.length)}%`;
        };
        const stamp = stamps.get(x)!;
        const touch = await v.precheck(x.doc, say, signal);
        if (touch === null || signal.aborted) return;
        gone = 1;
        const length = x.doc.nc!.lathe ? '선반은 필요한 길이를 재지 않습니다.' : await v.needs(x.doc, say, signal);
        if (length === null || signal.aborted) return;
        gone = sum - (need ? 1 : 0);
        const power = need ? await v.power(x.doc, say, signal) : null;
        if (signal.aborted || (need && power === null)) return;
        x.cut = { stamp, touch, length, power, powered: need };
        paint();
      }
    } catch (e) {
      console.error(e);
      toast([mixSpan(mix`깎아 보지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error');
    } finally {
      job = null;
      if (alive) {
        show('');
        if (signal.aborted) told.textContent = '그만뒀습니다. 끝까지 보지 못한 항목은 「보지 않았음」으로 둡니다.';
        paint();
      }
    }
  }
  /** 재는 중의 글과 단추. 재는 동안에도 누른 단추에 초점이 남게 막지 않고 흐리게만 */
  function show(text: string): void {
    if (!text && document.activeElement === stop) run.focus({ preventScroll: true });
    run.setAttribute('aria-disabled', String(!!text));
    stop.hidden = !text;
    at.textContent = '';
    told.replaceChildren(...(text ? [h('span', {}, text), at] : []));
  }

  // ── 종이와 표 ──
  /** 작업 시트에: 상자를 닫은 뒤에 기계나 공구의 값을 고쳤을 수 있어, 가벼운 것은 다시 보고 깎아 본 것은 그 값이 그대로인지 안다 */
  async function forSheet(): Promise<HTMLElement[]> {
    if (d.nc !== o.nc) return [h('h2', {}, TITLE), h('p', { class: 'sheet-note' }, '이 프로그램을 확인한 뒤에 글이 바뀌었습니다. 「돌리기 전 확인」을 다시 여십시오.')];
    if (heavy && looks().some((x) => x.cut)) await loadSim().catch((e: unknown) => console.error(e));
    for (const x of looks()) await light(x, () => d.nc === o.nc);
    return sheetOf(false);
  }
  function sheetOf(alone: boolean): HTMLElement[] {
    const when = new Intl.DateTimeFormat(screenLanguage(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
    const many = o.others.length > 0;
    const edited = d.edit?.bytes();
    const one = (x: Look): HTMLElement[] => [
      ...(many ? [h('h2', { translate: 'no' }, x.doc.name)] : []),
      h('p', { class: 'sheet-note' }, h('span', {}, `${fmtInt(x.doc.nc!.source.lineCount)}줄, ${formatBytes(x.doc.nc!.source.bytes.length)}`), ...(x === o.main && edited ? [' · ', h('b', {}, `앱에서 ${fmtInt(edited.count)}줄을 고친 글입니다. 이 이름의 처음 파일과 다릅니다.`)] : [])),
      h('p', {}, h('b', {}, summary(now(x)))),
      table(now(x), false, x === o.main),
      h('h2', {}, '기계에서 사람이 확인할 것'),
      h('div', { class: 'ck-columns' }, ...asks(x, false)),
    ];
    return [h(alone ? 'h1' : 'h2', {}, TITLE), ...(alone ? [h('p', {}, mixSpan(fileList(looks().map((x) => x.doc.name))))] : []), h('p', { class: 'sheet-note' }, h('span', {}, '본 때'), ' ', h('span', { translate: 'no' }, when)), ...(many ? [matrix(false)] : []), ...looks().flatMap(one), h('p', { class: 'sheet-note' }, NOTE), ...(alone ? [h('p', { class: 'ck-sign' }, h('span', {}, '확인한 사람'), ' ', h('span', { class: 'ck-blank' }), ' ', h('span', {}, '날짜'), ' ', h('span', { class: 'ck-blank' }))] : [])];
  }
  function tables(): LoadCell[][][] {
    const say = (l: readonly Mixed[]): LoadCell => ({ file: l.map((m) => mixSpan(m, undefined, true).textContent).join(' ') });
    return [
      [['프로그램', '점검 항목', '답', '걸린 곳의 수', '줄', '가장 나쁜 것', '본 것', '보지 않은 것'], ...looks().flatMap((x) => now(x).map((y): LoadCell[] => [{ file: x.doc.name }, ABOUT[y.key][0], STATE[y.state], [y.count, 0], y.worst && y.worst.line >= 0 ? (x === o.main ? { line: y.worst.line } : [y.worst.line + 1, 0]) : '', y.worst ? say([y.worst.text]) : '', say(y.seen), say(y.gaps)]))],
      [['프로그램', '기계에서 사람이 확인할 것', '', '아는 것', '줄', '표시함', '기계의 값'], ...looks().flatMap((x) => asksOf(x.doc, settings.blockDelete).flatMap((g) => g.asks.map((a): LoadCell[] => [{ file: x.doc.name }, say([g.title]), say([a.what]), say(a.known), a.line < 0 ? '' : x === o.main ? { line: a.line } : [a.line + 1, 0], o.ticks.has(keyOf(x, g.title, a)) ? { file: '☑' } : '', ''])))],
    ];
  }

  // ── 단추 ──
  const close = openModal({
    parent: document.getElementById('app')!,
    title: TITLE,
    body: [about, h('div', { class: 'share-actions' }, ...(heavy ? [run, stop] : []), more), told, out, h('label', { class: 'group-item opt' }, paper, h('span', { class: 'name' }, '이 확인을 작업 시트에도 싣기'))],
    buttons: [print, csv, no],
    describe: about,
    first: heavy ? run : more,
    onCancel: () => {
      alive = false;
      job?.abort();
    },
    spare: () => [document.querySelector<HTMLElement>('.info-check')],
  });
  function leave(): void {
    alive = false;
    job?.abort();
    close();
  }
  show('');
  no.addEventListener('click', leave);
  run.addEventListener('click', () => void heavyRun());
  stop.addEventListener('click', () => job?.abort());
  const printing = (): void =>
    void import('./sheet').then(
      (m) => {
        loadDone(TITLE);
        void m.printNow(h('section', { class: 'sheet' }, ...sheetOf(true)), () => alive);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(TITLE, printing);
      },
    );
  print.addEventListener('click', printing);
  csv.addEventListener('click', () => docLate().withExport(TITLE, (m) => m.saveCheck(d, tables())));
  more.addEventListener('click', () =>
    pickFiles({ body: out, host: p.host, doc: d } as unknown as InfoPanel, (files) => {
      void (async () => {
        const reader = new ParseWorkerClient();
        const opts = settingsOpenOptions(settings);
        for (const f of files) {
          try {
            const got = createDoc(f.name, f.size, await reader.open(f.name, await f.arrayBuffer(), opts), opts);
            if (!got.nc) throw new Error('공구 경로가 있는 프로그램이 아닙니다.');
            if (!alive) break;
            const x: Look = { id: ++added, doc: got, light: new Map(), cut: null };
            o.others.push(x);
            if (view) await loadSim();
            await light(x);
          } catch (e) {
            // 읽지 못한 프로그램을 말없이 빼지 않는다
            toast([mixSpan(mix`${fileText(f.name)}을(를) 더하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error', 8000);
          }
        }
        reader.dispose();
        more.focus({ preventScroll: true });
      })();
    }),
  );
  paint();
  void (async () => {
    // 앞에 깎아 본 답이 있으면, 그 뒤에 값이 바뀌었는지부터 안다
    if (heavy && looks().some((x) => x.cut)) await loadSim().catch((e: unknown) => console.error(e));
    for (const x of looks()) await light(x);
  })();
}
