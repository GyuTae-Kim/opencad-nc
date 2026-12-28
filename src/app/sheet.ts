/**
 * 577차: 작업 시트 인쇄 — 지금 문서의 이름·프로그램 번호·단위·좌표계·범위와 소재, 공구 표(판재는 가공 표), 경고, 지금 보는 3D 그림 한 장을 종이에(정보 탭 단추를 누를 때 받는 조각).
 * 파일에 없는 값은 빈칸으로 둔다(짐작해 채우지 않는다). 시간은 프로그램에 적힌 이송과 설정한 급속 속도로 셈한 어림이라고 적는다.
 * 모양은 sheet.css — 화면에서는 숨긴 칸이고 인쇄할 때만 앱 대신 찍힌다. 브라우저 인쇄(Ctrl+P)는 전과 같이 지금 화면을 찍는다.
 */
import { compOf, lineIn, wideNc } from './comp-ui';
import { isFramed } from 'opencad-site-kit/embed/app';
import { FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, MODAL_CSS, MOVE_RAPID, NC_DIALECT_NAMES, carried } from '../model';
import { faceRows, type FaceRow } from '../sim/face';
import { hasCutMoves, simBlocker, simToolRows, usedTools } from '../sim/setup';
import type { SimToolTable } from '../sim/tool';
import { seatNotesIn } from '../seat-note';
import { wrote } from '../seats';
import { driftOf, driftText, seatRows, spotText } from './seat-doc';
import { shop } from './machine';
import { sourceLine, sourceText, type NcSource } from '../text';
import { formatDuration } from '../view/playback';
import { MPR_KIND, docLabel, lineAtLabel, mprOps, sceneFeatures, unitLabel, type NcDoc } from './doc';
import { heldNotes, paceText, timeNotes, turnNotes, unreadNote, wcsLabel, widthName } from './doc-late';
import { h, mixSpan, toast } from './dom';
import { TOOLS_KEY, faceName, faceStock, manyWcs, readJson } from './faces';
import { fileList } from './filetext';
import { fmtFeed, fmtInt, fmtNum, fmtPt } from './format';
import type { InfoPanel } from './panel-info';
import type { NcPayload } from './protocol';
import './sheet.css';

/** 처음 몇 줄만 적는 경고 수 */
const WARNS = 5;
/** 584차: 줄을 적는 면의 수(절삭이 많은 것부터) — 그 밖은 한 줄로 묶는다 */
const FACES = 40;
const FACE: Record<string, string> = { top: '윗면', bottom: '아랫면', left: '왼쪽면', right: '오른쪽면', front: '앞면', back: '뒷면' };

/** 프로그램 번호·이름을 적은 머리 줄(O1 (이름) · :1234 · %_N_이름_MPF · BEGIN PGM 이름 · %이름 G71). 첫 이동 앞에서만 찾고, 없으면 빈 글 */
export function programId(src: NcSource, before: number): string {
  for (let i = 0; i < Math.min(src.lineCount, before + 1, 200); i++) {
    const t = sourceLine(src, i).trim();
    const pgm = /^(?:\d+\s+)?BEGIN\s+PGM\s+(.+?)(?:\s+(?:MM|INCH))?$/i.exec(t) ?? /^%_N_(\w+?)_(?:MPF|SPF)\b/i.exec(t) ?? /^%([\w-]+)\s+G7[01]\b/i.exec(t);
    if (pgm) return pgm[1]!;
    // LinuxCNC의 o100 sub·while 등은 번호가 아니라 흐름 낱말이다
    if (/^(?:N\d+\s*)?(?:[O:]\s*\d+(?!\d)|O<[^>]+>)(?!\s*(?:sub|endsub|call|return|if|elseif|else|endif|while|endwhile|do|repeat|endrepeat|break|continue)\b)/i.test(t)) return t.replace(/;$/, '').trim();
  }
  return '';
}

/** 글에 G54가 있는가(없는 글의 첫 좌표계는 제어기의 기본값이라 파일이 정한 것이 아니다) */
function writesG54(b: Uint8Array): boolean {
  for (let i = b.indexOf(0x35, 2); i > 0; i = b.indexOf(0x35, i + 1))
    if (b[i + 1] === 0x34 && (b[i - 1]! | 32) === 0x67 && !(b[i + 2]! >= 0x30 && b[i + 2]! <= 0x39) && b[i + 2] !== 0x2e) return true;
  return false;
}

/** 공구 하나의 절삭 이동이 쓴 값 */
interface Used {
  h: Set<number>;
  d: Set<number>;
  /** 이송 꼴(0 분당 · FLAG_PER_REV 회전당 · FLAG_INVERSE_TIME 역시간)마다 가장 작은·큰 값 */
  feed: Map<number, [number, number]>;
  /** 회전수의 꼴(0 M3 · 1 M4 · 2 G96 주속 일정)마다 */
  spin: Map<number, [number, number]>;
}

/** 이동을 한 번 훑어 공구마다 H·D·이송·회전수, 쓰는 좌표계를 모은다 */
export function usedValues(nc: NcPayload): { tools: Map<number, Used>; wcs: number[] } {
  const m = nc.moves;
  const tools = new Map<number, Used>();
  const wcs = new Uint8Array(256);
  const add = (at: Map<number, [number, number]>, k: number, v: number): void => {
    const r = at.get(k);
    if (!r) at.set(k, [v, v]);
    else if (v < r[0]) r[0] = v;
    else if (v > r[1]) r[1] = v;
  };
  let was = NaN;
  let u!: Used;
  for (let i = 0; i < m.count; i++) {
    wcs[m.wcs[i]!] = 1;
    const t = m.tool[i]!;
    if (t !== was) {
      was = t;
      u = tools.get(t) ?? { h: new Set(), d: new Set(), feed: new Map(), spin: new Map() };
      tools.set(t, u);
    }
    if (m.hNum[i]! >= 0 && !carried(m, i)) u.h.add(m.hNum[i]!);
    if (m.dNum[i]! >= 0) u.d.add(m.dNum[i]!);
    if (m.kind[i] === MOVE_RAPID) continue;
    if (m.feed[i]! > 0) add(u.feed, m.flags[i]! & (FLAG_PER_REV | FLAG_INVERSE_TIME), m.feed[i]!);
    const s = m.spindle[i]!;
    if (s) add(u.spin, m.modal[i]! & MODAL_CSS ? 2 : s < 0 ? 1 : 0, Math.abs(s));
  }
  // 기계 좌표(255)는 작업 좌표계가 아니다. Heidenhain은 G54 꼴 번호를 쓰지 않는다
  const list = [...wcs.keys()].filter((i) => wcs[i] && i !== 255 && (i || (nc.kind === 'gcode' && writesG54(nc.source.bytes))));
  return { tools, wcs: list };
}

const range = ([a, b]: readonly [number, number]): string => (a === b ? fmtFeed(a) : `${fmtFeed(a)} – ${fmtFeed(b)}`);
const nums = (s: Set<number> | undefined): string => [...(s ?? [])].sort((a, b) => a - b).join(', ');
function feedText(u: Used | undefined): string {
  return [...(u?.feed ?? [])].map(([k, r]) => (k & FLAG_INVERSE_TIME ? 'G93' : `${range(r)}${k ? ' (G95)' : ''}`)).join(', ');
}
function spinText(u: Used | undefined): string {
  return [...(u?.spin ?? [])].map(([k, r]) => (k === 2 ? 'G96' : `${range(r)}${k ? ' M4' : ''}`)).join(', ');
}

export type Cell = string | Node | null;
export const table = (head: [string, string?][], rows: Cell[][]): HTMLElement =>
  h('table', {}, h('thead', {}, h('tr', {}, ...head.map(([t, c]) => h('th', { class: c ?? null }, t)))), h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h('td', { class: head[i]![1] ?? null }, c))))));
const file = (s: string): HTMLElement => h('span', { translate: 'no' }, s);

function toolTable(d: NcDoc, nc: NcPayload, used: Map<number, Used>): HTMLElement {
  const u = unitLabel(d.scene.units);
  return table(
    [['번호'], ['이름'], [`지름(${u})`, 'num'], ['H', 'num'], ['D', 'num'], ['회전수(rpm)', 'num'], [`이송(${u}/분)`, 'num'], [`Z 최저(${u})`, 'num'], ['시간(어림)', 'num nb']],
    nc.tools.map((t) => {
      const x = used.get(t.number);
      return [
        t.number >= 100000 ? '' : t.number >= 0 ? `T${t.number}` : '공구 없음',
        file(t.name ?? ''),
        t.diameter ? fmtNum(t.diameter) : '',
        nums(x?.h),
        nums(x?.d),
        spinText(x),
        feedText(x),
        t.cutMin ? fmtNum(t.cutMin[2]) : '',
        t.time > 0 ? formatDuration(t.time) : '',
      ];
    }),
  );
}

/** 면 하나(row가 없으면 어느 면도 아닌 절삭)에서 쓴 공구, 절삭 시간, 온 시간(초) */
interface FaceTime {
  row: FaceRow | null;
  tools: Set<number>;
  cut: number;
  all: number;
}

/**
 * 584차: 면마다의 시간(처음 깎는 차례). 온 시간을 더하면 프로그램 전체 시간이다.
 * 정한 것: 깎는 면에서 움직인 이동은 그 면에, 면과 면 사이의 이동(회전축과 함께 도는 급속, 깎지 않고 지나는 자세)은 다음에 깎는 면에, 마지막 절삭 뒤의 것은 마지막 면에 넣는다.
 * 공구 교환 시간은 바꾸기 앞 이동에, 휴지도 앞 이동에 들어 있다(emitter.ts — 이동마다의 시간 그대로 쓴다)
 */
export function faceTimes(nc: Pick<NcPayload, 'moves' | 'stats' | 'timeline'>, faces: NonNullable<NcPayload['faces']>): FaceTime[] {
  const m = nc.moves;
  const by = new Map<number, FaceTime>(faceRows(m, faces).rows.map((row) => [row.id, { row, tools: new Set(), cut: 0, all: 0 }]));
  const out = new Set<FaceTime>();
  let last: FaceTime | undefined;
  let wait = 0;
  let was = 0;
  let run = 0;
  for (let i = 0; i < m.count; i++) {
    while (run + 1 < faces.move.length && faces.move[run + 1]! <= i) run++;
    const id = faces.face[run]!;
    const t = nc.timeline[i]! - was;
    was = nc.timeline[i]!;
    const cut = m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);
    let g = by.get(id);
    if (!g && cut) by.set(-1, (g = { row: null, tools: new Set(), cut: 0, all: 0 }));
    if (!g || (!cut && !g.row)) {
      wait += t;
      continue;
    }
    g.all += wait + t;
    wait = 0;
    if (!cut) continue;
    g.cut += t;
    g.tools.add(m.tool[i]!);
    out.add((last = g));
  }
  // 끝에 남은 것: 마지막 절삭 뒤의 이동, 마지막 이동 뒤의 휴지·공구 교환
  if (last) last.all += wait + nc.stats.time - was;
  return [...out];
}

/** 0.1초로 적은 값들을 더해도 적힌 전체와 같게, 앞에서부터 쌓은 시간을 반올림해 나눈다 */
export function evenTenths(sec: readonly number[]): number[] {
  let sum = 0;
  let was = 0;
  return sec.map((v) => {
    const at = Number((sum += v).toFixed(1));
    const d = at - was;
    was = at;
    return Math.max(0, Number(d.toFixed(1)));
  });
}

/** 584차: 면이 둘 이상이면 면마다 공구·시간·소재 상자(깎기 탭의 자동 소재와 같은 값). 아니면 없음 */
function faceTable(d: NcDoc, nc: NcPayload): HTMLElement[] {
  const { faces, moves: m } = nc;
  if (!faces) return [];
  const { lathe, rotaryAxes } = sceneFeatures(d.scene);
  if (simBlocker({ kind: nc.kind, lathe, rotaryAxes, text: sourceText(nc.source), hasCut: hasCutMoves(m), dirs: nc.dirs, faces, moves: m })) return [];
  const all = faceTimes(nc, faces);
  const own = all.flatMap((g) => g.row ?? []);
  if (own.length < 2) return [];
  const u = unitLabel(d.scene.units);
  const many = manyWcs(own);
  const tools = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(m.tool, m.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, readJson<SimToolTable>(TOOLS_KEY, {}));
  const maxR = tools.reduce((r, x) => Math.max(r, x.tool.diameter / 2), 0);
  // 621차: 자동 소재는 깎는 길(반경 보정으로 옮긴 길)에서 어림한다
  const via = compOf(nc, tools, d.compAs ?? null, lineIn(d))?.via;
  const wide = via ? wideNc(nc, via) : nc;
  const top = new Set([...own].sort((a, b) => b.cuts - a.cuts).slice(0, FACES));
  const rest: FaceTime = { row: null, tools: new Set(), cut: 0, all: 0 };
  let hid = 0;
  const list = all.filter((g) => {
    if (!g.row || top.has(g.row)) return true;
    hid++;
    rest.cut += g.cut;
    rest.all += g.all;
    for (const t of g.tools) rest.tools.add(t);
    return false;
  });
  if (hid) list.push(rest);
  const time = evenTenths(list.map((g) => g.all));
  const rows = list.map((g, i): Cell[] => {
    const b = g.row && faceStock({ ...wide, faces: wide.faces! }, g.row, maxR).stock;
    return [
      h('span', {}, g.row ? faceName(g.row.face, many && g.row.face.wcs >= 0 ? wcsLabel(g.row.face.wcs, nc.dialect) : null) : g === rest ? `그 밖의 면 ${fmtInt(hid)}개` : '어느 면도 아닌 이동'),
      // 이름으로 부른 공구(100000번부터)는 이름
      mixSpan(fileList(nc.tools.filter((t) => t.number >= 0 && g.tools.has(t.number)).map((t) => (t.number >= 100000 ? (t.name ?? '') : `T${t.number}`)))),
      formatDuration(g.cut),
      formatDuration(time[i]!),
      b ? h('span', {}, h('span', { class: 'nb' }, b.max.map((v, k) => fmtNum(v - b.min[k]!)).join(' × ')), ' (', h('span', { class: 'nb' }, fmtPt(b.min)), ' / ', h('span', { class: 'nb' }, fmtPt(b.max)), ')') : '',
    ];
  });
  return [
    h('h2', {}, '면마다의 가공'),
    table([['가공하는 면'], ['공구'], ['절삭 시간(어림)', 'num nb'], ['전체 시간(어림)', 'num nb'], [`소재 상자(${u}, 최소 / 최대)`]], rows),
    h('p', { class: 'sheet-note' }, '면 사이의 이동은 다음 면의 시간에 넣었고, 전체 시간을 더하면 예상 시간입니다. 소재 상자는 그 면의 좌표(Z가 공구 쪽)로 절삭 범위에 여유를 더한 추정이며, 똑바로 선 면은 프로그램에 공작물이 있으면 그 값입니다.'),
  ];
}

/** 판재: 켜진 가공을 종류·면·지름·크기·깊이·공구가 같은 것끼리(구멍은 자리 수). 크기는 홈의 폭, 네모 포켓의 길이 × 폭(578차 — 모르면 빈 글) */
export function opRows(d: NcDoc): { kind: string; face: string; count: number; diameter?: number; size: string; depth?: number; through: boolean; tool?: string }[] {
  const out = new Map<string, ReturnType<typeof opRows>[0]>();
  for (const o of mprOps(d.scene)) {
    if (!o.enabled || o.kind === 'comment') continue;
    const face = o.side ?? FACE[o.face ?? (/^(?:drill|contour|groove|pocket)/.test(o.kind) ? 'top' : '')] ?? '';
    const r = { kind: o.kind, face, count: 0, diameter: o.diameter || undefined, size: !o.width ? '' : o.kind === 'groove' ? `폭 ${fmtNum(o.width)}` : o.length ? `${fmtNum(o.length)} × ${fmtNum(o.width)}` : '', depth: o.depth, through: !!o.through, tool: o.tool === undefined ? undefined : String(o.tool) };
    const key = JSON.stringify([r.kind, face, fmtNum(r.diameter), r.size, fmtNum(r.depth), r.through, r.tool]);
    const at = out.get(key) ?? r;
    at.count += o.holeCount || 1;
    out.set(key, at);
  }
  return [...out.values()];
}

function opTable(d: NcDoc): HTMLElement {
  const u = unitLabel(d.scene.units);
  return table(
    [['종류'], ['면'], ['수', 'num'], [`지름(${u})`, 'num'], [`크기(${u})`, 'num nb'], [`깊이(${u})`, 'num'], ['공구']],
    opRows(d).map((r) => [
      MPR_KIND[r.kind] ?? r.kind,
      r.face,
      fmtInt(r.count),
      r.diameter ? fmtNum(r.diameter) : '',
      r.size,
      h('span', {}, r.depth === undefined ? '' : fmtNum(r.depth), r.through ? ' ' : '', r.through ? h('span', {}, '관통') : ''),
      r.tool === undefined ? '' : file(`T${r.tool}`),
    ]),
  );
}

/** 645차: 좌표계마다의 원점. 좌표계가 하나거나, 어느 것도 자리를 모르면 null */
function seatFacts(d: NcDoc): HTMLElement | null {
  const nc = d.nc!;
  const rows = seatRows(nc);
  if (!rows || rows.slice(1).every((r) => r.at.every((v) => v === null))) return null;
  const inch = nc.units === 'inch';
  const digits = inch ? 4 : 3;
  const { use, list } = shop.get();
  const { off } = driftOf(rows, list[use]?.origins ?? {}, inch);
  return h(
    'span',
    {},
    ...rows.map((r) => {
      const moved = r.note?.some((v, a) => !wrote(r, a) && Math.abs(v - (r.at[a] ?? 0)) > 1e-6);
      const by = off.find((x) => x.row === r);
      return h('div', {}, h('span', { translate: 'no' }, `${r.n ? `${r.n} · ` : ''}${r.name} ${spotText(r.at, digits)}`), ...(r.at.some((v) => v === null) ? [' ', h('b', {}, '자리를 모름')] : []), ...(moved ? [' (', h('span', {}, '파일에 적힌 값'), ' ', h('span', { translate: 'no' }, spotText(r.note!, digits)), ')'] : []), ...(by ? [' ', h('b', {}, mixSpan(driftText(by, unitLabel(d.scene.units), digits)))] : []));
    }),
  );
}

/** 시트 한 벌(문서에 넣지 않은 칸). 607차: cut = 공구 표 밑에 싣는 깎는 양(sim.ts printedLoad) */
export function buildSheet(d: NcDoc, picture: string | null, cut: readonly HTMLElement[] = []): HTMLElement {
  const { nc, scene } = d;
  const u = unitLabel(scene.units);
  const facts = h('dl');
  const fact = (k: string, v: Cell): void => facts.append(h('dt', {}, k), h('dd', {}, v || null));
  const size = (b: { min: readonly number[]; max: readonly number[] }): string => `${b.max.map((v, i) => fmtNum(v - b.min[i]!)).join(' × ')} ${u}`;
  const box = (k: string, b: { min: readonly number[]; max: readonly number[] } | undefined): void => {
    fact(k, b ? size(b) : '');
    fact('최소 / 최대', b ? h('span', {}, h('span', { class: 'nb' }, fmtPt(b.min, nc?.lathe)), ' / ', h('span', { class: 'nb' }, fmtPt(b.max, nc?.lathe))) : '');
  };
  const used = nc && usedValues(nc);
  if (nc) {
    const id = programId(nc.source, nc.moves.count ? nc.moves.line[0]! : nc.source.lineCount);
    fact('프로그램 번호', id && file(id));
    fact('형식', nc.kind === 'heidenhain' ? 'Heidenhain 대화식' : `${NC_DIALECT_NAMES[nc.dialect]}${sceneFeatures(scene).lathe ? ' · 선반' : ''}`);
    fact('단위', nc.units);
    fact('작업 좌표계', used!.wcs.map((i) => wcsLabel(i, nc.dialect)).join(', '));
    // 644차: 여러 자리에 놓고 한 번에 깎는 파일. 645차: 그린 자리(정보 탭에서 고친 것까지)를 적고, 파일에 적힌 것이나 기계에 넣은 원점과 다르면 그것도
    const places = seatFacts(d);
    const seats = places ? [] : seatNotesIn(nc.source);
    if (places) fact('자리마다의 원점(처음 자리에서 잰 거리)', places);
    else if (seats.length) fact('자리마다의 원점(처음 자리에서 잰 거리)', h('span', {}, ...seats.map((s) => h('div', { translate: 'no' }, `${s.n} · ${s.wcs ?? '→'} ${s.at ? `X${fmtNum(s.at[0])} Y${fmtNum(s.at[1])} Z${fmtNum(s.at[2])}` : ''}`))));
    box('절삭 범위', nc.cutBounds);
    box('소재', nc.stock);
    fact('공구 수', fmtInt(nc.tools.filter((t) => t.number >= 0).length));
    fact('예상 시간(어림)', formatDuration(nc.stats.time));
  } else {
    const meta = (scene.meta ?? {}) as { workpiece?: { length: number; width: number; thickness: number }; material?: string; stats?: { disabled?: number } };
    const w = meta.workpiece;
    fact('형식', docLabel(d));
    fact('단위', u);
    fact('크기(L × W × T)', w ? `${fmtNum(w.length)} × ${fmtNum(w.width)} × ${fmtNum(w.thickness)} ${u}` : '');
    fact('재료', meta.material ? file(meta.material) : '');
    fact('꺼진 가공', fmtInt(meta.stats?.disabled ?? 0));
  }
  const items = nc?.warnItems ?? d.mpr?.warnItems ?? [];
  const total = scene.warnings?.length ?? 0;
  const warn = (it: (typeof items)[0]): HTMLElement =>
    // 조각마다 따로 옮겨지게(정보 탭의 경고 줄과 같은 꼴)
    h('li', {}, it.line >= 0 ? mixSpan(lineAtLabel(d, it.line)) : null, it.line >= 0 ? ' · ' : null, h('span', {}, it.text), it.count > 1 ? ' · ' : null, it.count > 1 ? h('span', {}, `모두 ${fmtInt(it.count)}번`) : null);
  const edited = d.edit?.bytes();
  const img = picture ? h('img', { src: picture, alt: '3D 보기' }) : null;
  return h(
    'section',
    { class: 'sheet' },
    h('h1', { translate: 'no' }, d.name),
    d.job ? h('p', {}, mixSpan(['작업 파일: ', ...fileList(d.job.files)])) : null,
    edited ? h('p', {}, h('b', {}, `앱에서 ${fmtInt(edited.count)}줄을 고친 글입니다. 이 이름의 처음 파일과 다릅니다.`)) : null,
    facts,
    img,
    img && d.hue ? d.hue() : null,
    h('h2', {}, nc ? '공구' : '가공'),
    nc ? toolTable(d, nc, used!.tools) : opTable(d),
    ...cut,
    ...(nc ? faceTable(d, nc) : []),
    h('h2', {}, `해석 경고 ${fmtInt(total)}개`),
    total ? h('ul', {}, ...items.slice(0, WARNS).map(warn), total > WARNS ? h('li', {}, `… ${fmtInt(total - Math.min(WARNS, items.length))}개 더`) : null) : null,
    ...(nc ? timeNotes(nc).map((t) => h('p', { class: 'sheet-note' }, t)) : []),
    h('p', { class: 'sheet-note' }, nc ? `시간은 프로그램의 이송과 급속 속도 ${fmtNum(nc.stats.rapidFeed)} ${u}/분으로 셈한 어림값입니다. 빈칸은 파일에 없는 값입니다.` : '빈칸은 파일에 없는 값입니다.'),
    nc && h('p', { class: 'sheet-note' }, h('span', {}, nc.pace ? '시간에 기계의 가속과 감속을 넣었습니다:' : '시간에 가속과 감속은 넣지 않았습니다.'), ...(nc.pace ? [' ', h('span', {}, paceText(nc))] : [])),
    ...(nc?.pace?.widths.length ? [h('p', { class: 'sheet-note' }, '프로그램이 적은 폭으로 셈한 시간:'), h('ul', {}, ...nc.pace.widths.map((w) => h('li', {}, mixSpan(widthName(d, w), undefined, true), ` ${formatDuration(w.time)}`)))] : []),
    nc?.pace?.unread.length ? h('p', { class: 'sheet-note' }, mixSpan(unreadNote(d), undefined, true)) : null,
    ...(nc?.turning?.held ? heldNotes(d).map((m) => h('p', { class: 'sheet-note' }, mixSpan(m, undefined, true))) : []),
    ...(nc ? turnNotes(nc).map((t) => h('p', { class: 'sheet-note' }, t)) : []),
  );
}

let sheet: HTMLElement | null = null;
/** 단추로 부른 인쇄(아니면 Ctrl+P·메뉴 인쇄 — 시트를 걷고 지금 화면을 찍는다) */
let asked = false;

/** 시트가 쥔 그림을 놓는다 */
export function free(s: ParentNode | null): void {
  for (const img of s?.querySelectorAll('img') ?? []) URL.revokeObjectURL(img.src);
}

function clear(): void {
  free(sheet);
  sheet?.remove();
  sheet = null;
  document.body.classList.remove('has-sheet');
}
window.addEventListener('beforeprint', () => {
  if (!asked) clear();
  asked = false;
});

/** 지금 보는 카메라 그대로, 흰 종이에 맞게 밝은 테마 색과 빈 바탕으로 다시 그린 그림(그리지 못하면 없음) */
async function picture(p: InfoPanel): Promise<string | null> {
  const v = p.host.viewer;
  if (!v) return null;
  try {
    v.setTheme('light');
    // 그리기는 부르는 자리에서 끝나고(그 뒤는 PNG로 담기) 화면은 그 사이 그려지지 않는다
    const png = v.toBlob({ type: 'image/png', transparent: true, scale: Math.min(3, Math.max(1, 1600 / v.canvas.width)) });
    v.setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    return URL.createObjectURL(await png);
  } catch (e) {
    console.error(e);
    v.setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    return null;
  }
}

/** 그림을 뜨거나 깎는 양을 재는 중(그 사이 다시 눌러도 인쇄 창은 하나) */
let busy = false;

/** 607차: 깎는 양도 실을 때 — 잰 만큼(%)을 말할 곳과 그만두기 */
interface CutAsk {
  say(percent: number): void;
  stop: AbortController;
}

/** far = 619차: 기계의 이동 범위를 점검한 문서면 그 답(reach-ui.ts printReach) */
export async function printSheet(p: InfoPanel, d: NcDoc, ask: CutAsk | null = null, far: (() => Promise<HTMLElement[]>) | null = null): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await show(p, d, ask, far);
  } catch (e) {
    console.error(e);
    clear();
    toast('작업 시트를 만들지 못했습니다.', 'error');
  } finally {
    busy = false;
  }
}

async function show(p: InfoPanel, d: NcDoc, ask: CutAsk | null, far: (() => Promise<HTMLElement[]>) | null): Promise<void> {
  const { nc } = d;
  // 재는 사이에 다른 문서를 열거나 다시 읽었으면 그만둔다
  const alive = (): boolean => p.doc === d && d.nc === nc;
  let cut: HTMLElement[] | null = [];
  if (ask && p.host.simLoader) {
    const sim = await p.host.simLoader();
    const say = (percent: number): void => (alive() ? ask.say(percent) : ask.stop.abort());
    cut = alive() ? await sim.printedLoad(d, say, ask.stop.signal) : null;
  }
  if (cut && far && alive()) cut = [...cut, ...(await far())];
  if (cut && alive()) cut = [...cut, ...(d.compare?.paper?.() ?? []), ...(d.tour?.() ?? []), ...(d.gauge?.() ?? []), ...(d.finish?.() ?? [])];
  // 643차: 돌리기 전 확인은 그 사이 바뀐 값으로 다시 본 뒤에
  if (cut && d.check && alive()) cut = [...cut, ...(await d.check())];
  if (cut && alive()) await printNow(buildSheet(d, await picture(p), cut), alive);
}

/** 다 지은 시트(588차: 여러 짝이면 한 칸에 묶은 것 — set-sheet.ts)를 인쇄 창에 */
export async function printNow(next: HTMLElement, alive: () => boolean): Promise<void> {
  // 그림을 읽기 전에 인쇄 창이 뜨면 그 자리가 빈다. 읽지 못하면 그림 없이
  for (const img of next.querySelectorAll('img')) {
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(img.src);
      img.remove();
    }
  }
  if (!alive()) return free(next);
  clear();
  sheet = next;
  document.body.append(next);
  document.body.classList.add('has-sheet');
  // 번역층은 넣은 마디를 다음 차례에 옮긴다
  await new Promise((r) => setTimeout(r));
  asked = true;
  window.print();
  // 다른 웹페이지에 넣은 화면(iframe)은 그 페이지가 창을 막았으면(sandbox에 allow-modals 없음) 말없이 돌아온다
  if (isFramed())
    setTimeout(() => {
      if (!asked) return;
      asked = false;
      clear();
      toast('인쇄 창이 열리지 않았습니다. 이 화면을 넣은 웹페이지가 막은 것이니, 새 창에서 열어 인쇄하십시오.', 'error', 10_000);
    }, 1000);
}
