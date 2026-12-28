/**
 * 워커 쪽 도움(순수 함수): 들어온 바이트가 NC 프로그램으로 읽을 만한지 보고, 해석 결과를 화면에 보낼 자료로 줄인다.
 * 해석기를 가져오므로 화면 코드(app.ts·panel.ts)에서는 부르지 않는다(워커와 시험만).
 */
import { chainOf, combineNcFiles, detectNcFormat, jobFileLines, ncParsedToScene, parseNcFile, splitNcJob, type NcCompPath, type NcFileKind, type NcParseOptions, type PanelSnapTable } from '../index';
import { NC_EXTENSIONS, XML_EXTENSIONS } from '../extensions';
import { MAX_MOVES, ncLineMoves, ncTimeline, type NcProgram } from '../model';
import { xmlRootName } from '../xml';
import { panelSimSource } from '../sim/panel-source';
import { againDiffers } from '../again';
import { fromUtf16 } from '../text';
import { checkReach } from '../reach';
import { BINARY_MESSAGE, looksBinary } from './format';
import type { NcJobInfo, NcOpenOptions, NcPayload, ParseResult } from './protocol';

/** 형식마다 워커 진행 글 */
const READING: Record<NcFileKind, string> = {
  gcode: 'G-code 읽는 중',
  heidenhain: 'Heidenhain 프로그램 읽는 중',
  mpr: 'woodWOP MPR 읽는 중',
  pgi: 'WangShi PGI 읽는 중',
  xml: 'WangShi XML 읽는 중',
};

/** 확장자도 내용도 NC로 보이지 않을 때 */
export const NOT_NC_MESSAGE = 'NC 프로그램으로 보이지 않습니다. G-code·Heidenhain 대화식(.h)·woodWOP MPR(.mpr)·WangShi PGI(.pgi)·XML(.xml) 파일을 여십시오.';
/** woodWOP MPRX(XML 형식)를 열었을 때 */
export const MPRX_MESSAGE = 'woodWOP MPRX(XML 형식)는 읽지 못합니다. woodWOP에서 MPR(.mpr)로 저장해 여십시오.';
/** WangShi가 아닌 XML을 열었을 때 */
export const OTHER_XML_MESSAGE = 'WangShi PGI(<pgi>)·KDT XML(<KDTPanelFormat>)이 아닌 XML 파일입니다.';

function extOf(name: string): string {
  const m = /\.([^./\\]+)$/.exec(name);
  return m ? m[1]!.toLowerCase() : '';
}

/**
 * 329차(보이지 않는 글자): 확장자·형식 판정에 쓰는 이름 — 너비 없는 글자(U+200B~U+200D·U+2060~U+2064)·방향 글자·BOM(U+FEFF)·soft hyphen(U+00AD)·U+180E와
 * 끝 빈칸(U+00A0 포함)을 뺀다. 확장자 끝·안에 이런 글자가 든 이름(복사해 붙인 이름 꼴)은 확장자가 없는 것으로 보여, 내용만으로 판별되지 않는 작은 G-code·줄 번호 없는
 * Heidenhain 조각을 확장자 없는 이름처럼 거절했다. 판별에만 쓰고 문서 이름·최근 문서·그림 저장 이름은 그대로 둔다(사용자 자료)
 */
function kindName(name: string): string {
  return name.replace(/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '').trimEnd();
}

/**
 * 해석 전 확인: 빈 파일, 글이 아닌 이진 파일, 확장자도 내용도 NC가 아닌 파일을 알기 쉬운 글로 막는다.
 * 읽을 만하면 판별한 형식(모르면 null — 해석기가 G-code로 읽는다)을, 아니면 오류 글을 돌려준다.
 */
export function checkNcInput(name: string, bytes: Uint8Array): { ok: true; kind: NcFileKind | null } | { ok: false; message: string } {
  if (!bytes.length) return { ok: false, message: '빈 파일입니다.' };
  if (looksBinary(bytes.subarray(0, 4096))) return { ok: false, message: BINARY_MESSAGE };
  const n = kindName(name);
  const kind = detectNcFormat(n, bytes);
  const ext = extOf(n);
  // 540차: .xml은 G-code 확장자가 아니라 'gcode'는 내용 셈(G·M 낱말 셋·축 셋)에서만 온다 — 재질 문서의 CDATA처럼 그 글자가 섞인 XML이
  // 빈 G-code 문서(줄마다 「읽을 수 없는 블록」)로 열렸다. 다른 XML처럼 거절한다
  if (!kind || (kind === 'gcode' && XML_EXTENSIONS.includes(ext))) {
    // XML인데 PGI·KDT XML이 아니면 G-code로 읽지 않는다(.xml은 확장자만으로 정하지 않는다)
    const root = xmlRootName(new TextDecoder('latin1').decode(bytes.subarray(0, 4096)));
    if (ext === 'mprx' || ext === 'mprxe' || (root && /mpr|woodwop/i.test(root))) return { ok: false, message: MPRX_MESSAGE };
    if (root || XML_EXTENSIONS.includes(ext)) return { ok: false, message: OTHER_XML_MESSAGE };
    if (!NC_EXTENSIONS.includes(ext)) return { ok: false, message: NOT_NC_MESSAGE };
  }
  return { ok: true, kind };
}

/** NC 모델 → 패널 자료 */
export function ncPayload(p: NcProgram): NcPayload {
  const m = p.moves;
  return {
    kind: p.format,
    dialect: p.dialect,
    units: p.units,
    ...(p.latheSystem ? { latheSystem: p.latheSystem } : {}),
    ...(p.compRuns ? { compRuns: p.compRuns } : {}),
    ...(p.lathe ? { lathe: true, ...(p.threads ? { threads: p.threads } : {}), ...(p.grooves ? { grooves: p.grooves } : {}), ...(p.css ? { css: p.css } : {}) } : {}),
    ...(p.taps ? { taps: p.taps } : {}),
    ...(p.hLengths ? { hLengths: p.hLengths } : {}),
    ...(p.offs ? { offs: p.offs } : {}),
    ...(p.turns ? { turns: p.turns } : {}),
    ...(p.seams ? { seams: p.seams } : {}),
    ...(p.breaks ? { breaks: p.breaks } : {}),
    ...(p.dirs ? { dirs: p.dirs } : {}),
    ...(p.faces ? { faces: p.faces } : {}),
    ...(p.steps ? { steps: p.steps } : {}),
    ...(p.seats ? { seats: p.seats } : {}),
    ...(p.entry === undefined ? {} : { entry: p.entry }),
    source: p.source,
    moves: { count: m.count, kind: m.kind, points: m.points, line: m.line, tool: m.tool, feed: m.feed, spindle: m.spindle, flags: m.flags, wcs: m.wcs, modal: m.modal, hNum: m.hNum, dNum: m.dNum, arc: m.arc },
    arcs: { center: p.arcs.center, plane: p.arcs.plane, sweep: p.arcs.sweep },
    timeline: ncTimeline(p),
    lineMoves: ncLineMoves(p),
    tools: p.tools,
    stats: p.stats,
    notices: p.notices ?? [],
    warnItems: p.warningItems ?? [],
    ...(p.feedBounds ? { cutBounds: { min: [p.feedBounds.min[0], p.feedBounds.min[1], p.feedBounds.min[2]], max: [p.feedBounds.max[0], p.feedBounds.max[1], p.feedBounds.max[2]] } } : {}),
    ...(p.stock ? { stock: { min: [p.stock.min[0], p.stock.min[1], p.stock.min[2]], max: [p.stock.max[0], p.stock.max[1], p.stock.max[2]] } } : {}),
    ...(p.splines ? { splines: p.splines } : {}),
    ...(p.bentArcs ? { bentArcs: p.bentArcs } : {}),
    ...(p.pace ? { pace: { accel: p.pace.accel, corner: p.pace.corner, extra: p.pace.extra, added: p.pace.added, left: p.pace.left, widths: p.pace.widths, unread: p.pace.unread, ...(p.compRuns && !p.lathe && p.pace.marks ? { marks: { ...p.pace.marks, unread: new Set<number>() } as NonNullable<NcPayload['pace']>['marks'] } : {}) } } : {}),
    ...(p.turning ? { turning: p.turning } : {}),
    ...(p.holes.count ? { holes: p.holes } : {}),
  };
}

/** 해석 옵션(화면 고르기) → 해석기 옵션 */
export function parseOptions(kind: NcFileKind | null, o: NcOpenOptions): NcParseOptions {
  return {
    ...(kind ? { kind } : {}),
    gcode: {
      dialect: o.dialect ?? 'auto',
      ...(o.units ? { units: o.units } : {}),
      // 고르지 않았으면 글로 판별(선반처럼 보이면 선반 모드)
      lathe: o.lathe === undefined ? 'auto' : o.lathe,
      ...(o.latheSystem ? { latheSystem: o.latheSystem } : {}),
      ...(o.latheDiameter === undefined ? {} : { latheDiameter: o.latheDiameter }),
      ...(o.rotary ? { rotary: true } : {}),
      ...(o.turns ? { turns: true } : {}),
      ...(o.steps ? { steps: true } : {}),
      ...(o.integerUnits ? { integerUnits: true } : {}),
      ...(o.machMilli === undefined ? {} : { machMilli: o.machMilli }),
      ...(o.seats === undefined ? {} : { seats: o.seats }),
      ...(o.blockDelete ? { blockDelete: true } : {}),
      ...(o.from ? { from: o.from } : {}),
      ...(o.checkToolNumbers === false ? { checkToolNumbers: false } : {}),
      ...(o.machine ? { machine: o.machine } : {}),
      ...(o.maxMoves ? { maxMoves: o.maxMoves } : {}),
    },
    ...(o.machine || o.blockDelete || o.turns || o.steps || o.maxMoves ? { heidenhain: { ...(o.maxMoves ? { maxMoves: o.maxMoves } : {}), ...(o.turns ? { turns: true } : {}), ...(o.steps ? { steps: true } : {}), ...(o.blockDelete ? { blockDelete: true } : {}), ...(o.machine ? { machine: o.machine } : {}) } } : {}),
  };
}

/**
 * 여러 파일 작업: 이은 글의 줄(0부터) → 글 하나에 끼우는 "파일 · 그 파일의 줄"(doc.ts jobLineOf와 같은 줄 — 표지 줄 뒤부터 1).
 * 파일 하나면 그 줄 번호. 보정 경로 경고가 정보 탭에 글 하나로 들어가 화면에서 줄을 바꿀 수 없으므로 워커에서 적는다(62차)
 */
export function jobLineText(job: NcJobInfo, line: number): string {
  const n = Math.min(job.starts.length, job.files.length);
  if (n < 2) return String(line + 1);
  let k = 0;
  while (k + 1 < n && job.starts[k + 1]! <= line) k++;
  return `${job.files[k]} · ${k ? line - job.starts[k]! : line + 1}`;
}

/**
 * 파일 하나를 화면 자료로(워커가 부른다. 시험도 같은 길로): 확인 → 해석 → 장면 → 패널 자료.
 * 읽을 수 없으면 Error(사람이 읽는 글)
 */
export function parseForView(
  name: string,
  bytes: Uint8Array,
  o: NcOpenOptions = {},
  progress: (fraction: number, stage: string) => void = () => {},
  extra: { name: string; bytes: Uint8Array }[] = [],
): ParseResult {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let base = name.replace(/^.*[\\/]/, '');
  progress(0.05, '파일 확인 중');
  // 293차: UTF-16 BOM 파일(메모장 「유니코드」)은 여기서 한 번 UTF-8 바이트로 — 전에는 0x00 바이트로 이진 파일로 막혔다(text.ts fromUtf16, 아니면 같은 배열)
  bytes = fromUtf16(bytes);
  let job: ParseResult['job'];
  // 이미 이은 작업(다시 읽기·최근 문서)이면 파일로 다시 나눈다 — 주 프로그램을 바꾸거나 파일을 더할 때 다시 잇는다
  const chain = chainOf(bytes);
  if (chain && extra.length) throw new Error('차례로 이은 프로그램에는 파일을 더할 수 없습니다.');
  const parts = chain ? null : splitNcJob(base, bytes);
  if (chain) job = { main: base, files: chain.files, starts: chain.starts, skipped: [], chain: chain.heads };
  else if (extra.length || (parts && o.jobMain && o.jobMain !== base)) {
    // 여러 파일을 한 작업으로: 읽을 수 없는 파일(빈·이진·NC 아님)은 빼고 주 프로그램 뒤에 잇는다
    const bad: string[] = [];
    const named = extra.map((f) => ({ name: f.name.replace(/^.*[\\/]/, ''), bytes: fromUtf16(f.bytes) }));
    // 같은 이름을 다시 더하면 새 파일로 바꾼다
    const kept = (parts ?? [{ name: base, bytes }]).filter((p, k) => k === 0 || !named.some((f) => f.name === p.name));
    const files = [...kept, ...named].filter((f) => checkNcInput(f.name, f.bytes).ok || (bad.push(f.name), false));
    if (!files.length) {
      const c = checkNcInput(base, bytes);
      throw new Error(c.ok ? NOT_NC_MESSAGE : c.message);
    }
    const j = combineNcFiles(files, o.jobMain);
    base = j.main;
    bytes = j.bytes;
    job = { main: j.main, files: j.files, starts: [], skipped: [...bad, ...j.skipped] };
  } else if (parts) job = { main: base, files: parts.map((p) => p.name), starts: [], skipped: [] };
  const check = checkNcInput(base, bytes);
  if (!check.ok) throw new Error(check.message);
  progress(0.15, READING[check.kind ?? 'gcode']);
  const { reach } = o;
  if (reach) {
    // 618차: 급속 · 허용 범위 같은 기계 설정과 회전축 감기는 화면의 것이다. 여기서는 축이 가는 자리만 본다(619차: 선반의 노즈는 보정한 길에 든다)
    const { gcode, heidenhain, ...rest } = parseOptions(check.kind, { ...o, machine: o.machine?.latheToolsMm && { latheToolsMm: o.machine.latheToolsMm }, rotary: undefined, turns: undefined, checkToolNumbers: false });
    const kind = (check.kind ?? 'gcode') as ParseResult['kind'];
    const found = checkReach(reach, (pass) => {
      const p = parseNcFile(base, bytes, { ...rest, gcode: { ...gcode, reach: pass }, heidenhain: { ...heidenhain, reach: pass } });
      return 'program' in p ? p.program : null;
    });
    return { kind, scene: { name: base, units: 'mm', meshes: [], lines: [] }, reach: found, ms: 0 };
  }
  const parsed = parseNcFile(base, bytes, parseOptions(check.kind, o));
  progress(0.7, '공구 경로 만드는 중');
  const info = job;
  if (info && !chain) {
    // 파일마다 시작 줄(코드 탭에서 그 파일로 가기): 주 프로그램 0, 그다음은 표지 줄
    const marks = 'part' in parsed ? null : jobFileLines(parsed.program.source);
    info.starts = [0, ...(marks ? [...marks.keys()] : [])].slice(0, info.files.length);
  }
  // 측정 붙잡기 자료: 보정 경로 조각, 판재 원호 중심·윤곽 요소(장면과 같은 묶음 id)
  let comp: NcCompPath | null = null;
  let snap: PanelSnapTable | null = null;
  const scene = ncParsedToScene(parsed, {
    // 보정 경로 경고는 글 하나로 정보 탭에 들어가므로 여기서 원래 파일의 줄로 적는다(62차)
    nc: o.comp ? { compPath: info ? { lineText: (l) => jobLineText(info, l) } : true, onCompPath: (c) => (comp = c) } : {},
    mpr: { ...(o.mprDisabled ? { disabled: true } : {}), onSnapTable: (t) => (snap = t) },
  });
  progress(0.95, '화면으로 보내는 중');
  const out: ParseResult = { kind: parsed.kind, scene, ms: 0 };
  const t = snap as PanelSnapTable | null;
  if ('part' in parsed) out.mpr = { lines: parsed.part.lines, warnItems: parsed.part.warningItems ?? [], ...(t ? { snap: t } : {}), sim: panelSimSource(parsed.part), ...(o.part ? { part: parsed.part } : {}) };
  else {
    out.nc = ncPayload(parsed.program);
    // 646차: 가공 짓기에 넣은 소재(프로그램이 스스로 적었으면 그것)
    if (o.stock && !out.nc.stock) out.nc.stock = o.stock;
    if (o.again) {
      const { gcode, heidenhain, ...rest } = parseOptions(check.kind, { ...o, turns: undefined, steps: undefined });
      const twice = { again: true, maxMoves: 2 * (o.maxMoves ?? MAX_MOVES) + 1 };
      const p = parseNcFile(base, bytes, { ...rest, gcode: { ...gcode, ...twice }, heidenhain: { ...heidenhain, ...twice } });
      out.nc.again = 'program' in p ? againDiffers(p.program) : null;
    }
    const c = comp as NcCompPath | null;
    if (c && c.count) out.nc.comp = { count: c.count, kind: c.kind, move: c.move, points: c.points, center: c.center, sweep: c.sweep, plane: c.plane };
  }
  if (info) out.job = info;
  out.ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return out;
}
