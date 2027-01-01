/**
 * 열린 NC 문서 하나의 상태와 형식별 도움 함수(순수, DOM 없음).
 * 한 번에 문서 하나만 연다. 새 파일을 열면 문서를 통째로 바꾸고, 방언·단위를 바꿔 다시 읽으면 결과만 바꿔 끼운다.
 */
import type { LineSet3d, MeasureResult, Pick3d, Scene3d } from 'opencad-viewer3d';
import type { SavedEdit } from '../edit';
import { isPanelKind } from '../extensions';
import { MOVE_KIND_NAMES, NC_DIALECT_NAMES } from '../model';
import type { RestRim } from '../rest';
import type { NcCompRunMeta } from '../scene';
import { idRange, moveEndTime, playbackAt } from '../view/playback';
import { filePrefix, fileText, mix, type FileText, type Mixed } from './filetext';
import type { DocFolder } from './folder';
import { fmtCount, fmtFeed, fmtInt, formatBytes, formatMs } from './format';
import type { TrackMark } from './measure';
// 258차: 문서를 연 뒤에만 쓰는 순수 함수(moveState·wcsLabel·toolShape·toolMarker·selectionSummary·moveSegments·replaceResult·selectedLineText)는
// doc-late.ts로 옮겼다(판단 띠 조각 — 첫 화면 JS에서 뺌, 앱·패널은 core.ts docLate()로 부른다)
import type { MprPayload, NcJobInfo, NcKind, NcOpenOptions, NcPayload, ParseResult } from './protocol';

export type PanelTab = 'code' | 'tools' | 'info' | 'ops' | 'vars' | 'sim' | 'cmp';

/** 575차: 다른 프로그램과 견주기(compare-ui.ts CompareView, 판재는 compare-panel.ts — 켤 때 받는 조각). 켠 동안만 문서에 붙는다 */
interface DocCompare {
  /** 장면에 빠진 길·더해진 길을 덧그린다(app.ts applyDoc) */
  overlay(s: Scene3d): Scene3d;
  /** 덧그린 길을 눌렀으면 그 차이로 가고 참 */
  pick(p: Pick3d): boolean;
  /** 탭 몸통 */
  render(body: HTMLElement): void;
  /** 읽고 견준다(다시 읽은 뒤에도) */
  start(): Promise<void>;
  /** 도는 일을 멈추고 결과를 놓는다 */
  drop(): void;
  /** 622차: 연 문서의 시간을 다시 쟀다(반경 보정 — 견준 파일도 같은 규칙으로) */
  retime?(): void;
  /** 622차: 작업 시트에 실을 것(옮기기 전 점검 — 싣기로 고른 때만) */
  paper?(): HTMLElement[];
}

/** 615차: 줄을 고치는 중(edit-ui.ts EditDesk — 고치기를 누를 때 받는 조각). 줄 번호는 모두 지금 글의 것이고, 읽은 결과(NcDoc.nc)는 조금 늦게 따라온다 */
export interface DocEdit {
  /** 찾기 칸 밑의 줄 */
  readonly bar: HTMLElement;
  /** 고치는 줄(없으면 -1) */
  readonly at: number;
  readonly on: boolean;
  count(): number;
  text(i: number): string;
  /** 읽은 결과에서 그 줄의 번호(아직 읽지 않은 줄이면 -2) */
  seen(i: number): number;
  /** 고치는 줄이면 그 줄을 그리고 참 */
  hold(i: number, el: HTMLElement): boolean;
  /** 고친 줄 · 더한 줄 · 지운 자리의 표시 */
  mark(i: number, el: HTMLElement): void;
  /** 고치는 중이면 그 줄을 고치기 시작하고 참 */
  click(i: number, ev: MouseEvent): boolean;
  /** 고친 글의 바이트와 달라진 줄 수(처음 그대로면 null) */
  bytes(): { bytes: Uint8Array<ArrayBuffer>; count: number } | null;
  toggle(): void;
  /** 다른 길로 다시 읽었다(형식 · 기계 설정) */
  reread(): void;
  /** 622차: 시간을 다시 쟀다(반경 보정) */
  retime(): void;
  drop(): void;
}

export interface NcDoc {
  /** 621차: 반경 보정을 켠 길을 무엇으로 볼지 깎기 탭에서 고른 것(sim/via.ts CompAs — 고르지 않았으면 없음) */
  compAs?: 'outline' | 'center';
  /** 파일 이름 */
  name: string;
  /** 파일 크기(바이트) */
  size: number;
  kind: NcKind;
  scene: Scene3d;
  nc: NcPayload | null;
  mpr: MprPayload | null;
  ncOptions: NcOpenOptions;
  /** 여러 파일을 한 작업으로 열었으면 그 파일들(이름 = 주 프로그램) — 아니면 null */
  job: NcJobInfo | null;
  /** 해석 시간(ms) */
  ms: number;
  /** 유입 ④-1: 파일 주소로 열었으면 받은 주소(?open=·「주소로 열기」 — 정보 탭 「링크 복사」). 끌어 놓기·파일 고르기·예제·최근 문서는 없음 */
  source?: string;
  /** 유입 ④-2: 연 원본 파일 바이트 그대로(정보 탭 「공유용 HTML로 저장」 — app.ts openBuffer). 여러 파일을 처음 이은 작업은 없음 */
  original?: Blob;
  /** 583차: 폴더째 열었으면 그 폴더(folder.ts — 폴더째 견줄 때 바꾸기 전 묶음) */
  folder?: DocFolder;
  /** 596차: 함께 놓은 목표 모양 파일(견줄지 묻는 띠 — notices.ts) */
  goal?: File;
  // ── 보기 상태 ──
  /** 닫은 해석 판단 띠(종류 열쇠) — 다시 읽어도 그대로 둔다 */
  dismissedNotices: Set<string>;
  hiddenGroups: Set<string>;
  /** 뷰어 강조(항목 id) */
  highlight: string[];
  pick: Pick3d | null;
  /**
   * 두 점 측정 결과(tangentB = 둘째 점을 원호 접선 잠금으로 찍음, trackA·trackB = 그 점을 다른 점에서 끌어온 축 위에 찍음 —
   * 끌어온 축·모서리 위·축끼리의 교차(measure.ts trackMark), nameA·nameB = 끌어온 점 안내 선이 만나는 점에 찍은 점의 이름(31차 — measure-lock.ts trackDirNames), 앱이 붙인다)
   */
  measure: (MeasureResult & { tangentB?: boolean; trackA?: TrackMark; trackB?: TrackMark; nameA?: string; nameB?: string }) | null;
  /** 코드 보기에서 고른 줄(-1 없음)과 덧그림으로 강조할 이동 */
  selLine: number;
  /** 637차: 그 앞에 고른 줄(gauge-ui.ts가 두 면 사이의 치수를 찾는다) */
  selWas?: number;
  selMoves: number[];
  /** 판재 가공(MPR·PGI·XML)에서 고른 것(가공 번호 글) */
  selKey: string | null;
  /** 재생 시각(초, null = 전체 경로) */
  playSec: number | null;
  /** 한 이동씩 걸을 때 고른 이동(시간이 0인 이동도 하나씩 가도록 — 재생 시각과 맞을 때만 쓴다, 없으면 -1) */
  playMove: number;
  panelTab: PanelTab;
  /** 520차: 정보·깎기 탭의 긴 목록마다 「… n개 더 보기」로 이어 보인 수(doc-late.ts moreList — 탭을 다시 그려도 그대로) */
  shown?: Record<string, number>;
  /** 575차: 켠 견주기(없으면 탭도 덧그림도 없다) */
  compare?: DocCompare;
  /** 635차: 작업 시트에 싣기로 한, 빈 이동을 줄인 표(tour-ui.ts) */
  tour?: () => HTMLElement[];
  /** 636차: 작업 시트에 싣기로 한, 첫 제품의 측정표(gauge-ui.ts) */
  gauge?: () => HTMLElement[];
  /** 637차: 작업 시트에 싣기로 한, 깎은 면의 이론 거칠기(finish-ui.ts) */
  finish?: () => HTMLElement[];
  /** 643차: 작업 시트에 싣기로 한, 돌리기 전 확인(check-ui.ts) */
  check?: () => Promise<HTMLElement[]>;
  /** 637차: 3D의 길에 색을 칠했으면 그 뜻(sim.ts paint). 인쇄한 그림 밑에 적는다 */
  hue?: () => HTMLElement | null;
  /** 641차: 문서 위에 덧그린 길(rest-ui.ts) */
  drawn?: LineSet3d[];
  /** 650차: 도면에서 지어 연 문서면 그 도면의 윤곽과 지을 때의 높이(craft-ui.ts). 다시 읽어 nc가 바뀌면 줄이 달라졌을 수 있어 쓰지 않는다 */
  drawnBy?: { nc: NcPayload; rims: RestRim[]; safe: number; near: number; top: number };
  /** 615차: 줄을 고치는 중 */
  edit?: DocEdit;
  /** 615차: 이 브라우저에 남아 있는, 이 파일에서 고치던 것(이어서 고칠지 묻는 띠 — notices.ts) */
  kept?: SavedEdit;
}

export function createDoc(name: string, size: number, res: ParseResult, ncOptions: NcOpenOptions = {}): NcDoc {
  return {
    name,
    size,
    kind: res.kind,
    scene: res.scene,
    nc: res.nc ?? null,
    mpr: res.mpr ?? null,
    ncOptions: { ...ncOptions },
    job: res.job ?? null,
    ms: res.ms,
    dismissedNotices: new Set(),
    hiddenGroups: new Set(),
    highlight: [],
    pick: null,
    measure: null,
    selLine: -1,
    selMoves: [],
    selKey: null,
    playSec: null,
    playMove: -1,
    panelTab: isPanelKind(res.kind) ? 'ops' : 'code',
  };
}

/** 지금 재생 자리(이동·그 안의 비율). 한 이동씩 걸어 고른 이동이 재생 시각과 맞으면 그것(시간 0 이동도 하나씩). 전체 경로면 null */
export function playPosition(d: Pick<NcDoc, 'nc' | 'playSec' | 'playMove'>): { move: number; frac: number } | null {
  if (!d.nc || d.playSec === null) return null;
  const tl = d.nc.timeline;
  if (d.playMove >= 0 && d.playMove < d.nc.moves.count && Math.abs(moveEndTime(tl, d.playMove) - d.playSec) < 1e-9) return { move: d.playMove, frac: 1 };
  return playbackAt(tl, d.playSec);
}

/**
 * 여러 파일 작업: 이은 글의 줄(0부터) → 그 파일(차례·이름)과 파일 안 줄 번호(1부터 — 함께 연 파일의 표지 줄은 0).
 * 파일 하나면 null. 경고·코드 줄 번호·상태를 원래 파일의 줄로 보이는 데 쓴다
 */
export function jobLineOf(job: NcJobInfo | null | undefined, line: number): { index: number; file: string; local: number } | null {
  if (!job || job.files.length < 2 || !job.starts.length || line < 0) return null;
  const st = job.starts;
  let lo = 0;
  let hi = Math.min(st.length, job.files.length) - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (st[mid]! <= line) lo = mid;
    else hi = mid - 1;
  }
  return { index: lo, file: job.files[lo]!, local: lo === 0 ? line + 1 : line - st[lo]! };
}

/** 여러 파일 작업: 파일 index 안의 줄 번호(1부터) → 이은 글의 줄(0부터). 작업이 아니면 local - 1 */
export function jobLineToGlobal(job: NcJobInfo | null | undefined, index: number, local: number): number {
  if (!job || job.files.length < 2 || !job.starts.length) return local - 1;
  const k = Math.max(0, Math.min(index, job.starts.length - 1));
  const start = job.starts[k]!;
  const next = k + 1 < job.starts.length ? job.starts[k + 1]! : Infinity;
  const line = k === 0 ? local - 1 : start + local;
  return Math.max(k === 0 ? 0 : start + 1, Math.min(line, next - 1));
}

/** 코드 줄 번호 칸의 글: 파일 하나면 줄 번호, 여러 파일 작업이면 그 파일 안 번호(표지 줄은 비움) */
export function lineNumberText(d: Pick<NcDoc, 'job'>, line: number): string {
  const j = jobLineOf(d.job, line);
  if (!j) return String(line + 1);
  return j.local > 0 ? String(j.local) : '';
}

/** "줄 N"(여러 파일 작업이면 "파일 · 줄 N" — 원래 파일의 줄, 파일 이름은 파일 글) */
export function lineLabel(d: Pick<NcDoc, 'job'>, line: number): Mixed {
  const j = jobLineOf(d.job, line);
  return j ? mix`${fileText(j.file)} · 줄 ${fmtInt(j.local)}` : [`줄 ${fmtInt(line + 1)}`];
}

/** "N번 줄"(여러 파일 작업이면 "파일 · N번 줄"). 342차: 줄 번호는 lineLabel 「줄 N」과 같은 셈 수 꼴(fmtInt — 전에는 「1008번 줄」 ↔ 상태 막대 「줄 1,008」) */
export function lineAtLabel(d: Pick<NcDoc, 'job'>, line: number): Mixed {
  const j = jobLineOf(d.job, line);
  return j ? mix`${fileText(j.file)} · ${fmtInt(j.local)}번 줄` : [`${fmtInt(line + 1)}번 줄`];
}

/**
 * 그릴 것이 없는 프로그램 알림의 글(app.ts openBuffer가 「이름: 」 뒤에 잇는다 — 섞은 글 한 칸을 그릴 때 언어로 옮기고 파일 글은 옮기지 않는다): 안내 글, 첫 해석 경고가 있으면
 * 「 (해석 경고: 줄: 경고 글 · 모두 N번)」(경고는 정보 탭 목록처럼 warnItems의 줄과 글), 경고 조각이 없으면 장면 경고 글 그대로.
 * 31차: 사전 틀이 잡은 값을 옮기지 않던 번역층에 한 글로 끼우면 경고가 다른 언어에서도 한국어로 남아 글 마디마다 나눴다(사이 글 「: 」·「 (」·「)」는 옮기지 않아 중국어에서도 반각).
 * 224차: 잡은 앱 글도 옮기는 칸(199차)이라 한 글로 — 층마다 틀 열쇠(「{0}: {1}」·「{0} (해석 경고: {1})」·「{0}번 줄: {1}」·「{0} · {1}번 줄: {2}」·「{0} · 모두 {1}번」)가
 * 사이 글을 그 언어 사전 다수 꼴로 정한다(중국어 「：」·「（…）」, 다른 언어는 같은 글). 경고 글에 나눔 글자가 들면 번역기는 미룬 틀을 채운 글(다 옮겨짐)을 고른다. 한국어 글은 같다
 */
export function emptyProgramParts(res: Pick<ParseResult, 'scene' | 'job' | 'nc' | 'mpr'>): Mixed {
  const it = res.nc?.warnItems?.[0] ?? res.mpr?.warnItems?.[0];
  const w = it ? mix`${it.line >= 0 ? mix`${lineAtLabel({ job: res.job ?? null }, it.line)}: ` : ''}${it.text}${it.count > 1 ? ` · 모두 ${fmtInt(it.count)}번` : ''}` : (res.scene.warnings?.slice(0, 1) ?? []);
  return mix`그릴 공구 경로를 찾지 못했습니다. 이동 명령(G0·G1·L 등)이 없는 프로그램일 수 있습니다.${w.length ? mix` (해석 경고: ${w})` : ''}`;
}

/** 문서 종류별 패널 탭 */
export function panelTabs(d: Pick<NcDoc, 'kind' | 'compare'>): [PanelTab, string][] {
  const compare: [PanelTab, string][] = d.compare ? [['cmp', '견주기']] : [];
  if (isPanelKind(d.kind))
    return [
      ['ops', '가공'],
      ['vars', '변수'],
      ['code', '코드'],
      ['info', '정보'],
      ['sim', '깎기'],
      ...compare,
    ];
  return [
    ['code', '코드'],
    ['tools', '공구'],
    ['info', '정보'],
    ['sim', '깎기'],
    ...compare,
  ];
}

/** 장면 단위 → 글 */
export function unitLabel(u: Scene3d['units']): string {
  return u === 'mm' ? 'mm' : u === 'inch' ? 'in' : u === 'm' ? 'm' : '';
}

/** 형식 설명(상태 막대·정보) */
export function docLabel(d: Pick<NcDoc, 'kind' | 'nc' | 'scene'>): string {
  if (d.kind === 'heidenhain') return 'Heidenhain 대화식';
  if (d.kind === 'pgi') return 'WangShi PGI';
  if (d.kind === 'xml') return 'WangShi XML';
  if (d.kind === 'mpr') {
    const v = (d.scene.meta as { version?: unknown } | undefined)?.version;
    return `woodWOP MPR${typeof v === 'string' && v ? ` ${v}` : ''}`;
  }
  return d.nc ? `G-code · ${NC_DIALECT_NAMES[d.nc.dialect]}` : 'G-code';
}

/** 장면 크기 요약 */
export function sceneCounts(s: Scene3d): { triangles: number; segments: number; points: number } {
  let triangles = 0;
  let segments = 0;
  let points = 0;
  for (const m of s.meshes) triangles += (m.indices ? m.indices.length : m.positions.length / 3) / 3;
  // 578차: 공구 방향 선은 경로가 아니라 세지 않는다
  for (const l of s.lines) if (l.id !== 'tool-dir') segments += l.positions.length / 6;
  for (const p of s.points ?? []) points += p.positions.length / 3;
  return { triangles: Math.round(triangles), segments: Math.round(segments), points: Math.round(points) };
}

/** 판재 가공 목록(scene.meta.operations — MPR·PGI·XML) */
export interface MprOpRow {
  index: number;
  kind: string;
  label: string;
  line?: number;
  enabled: boolean;
  tool?: number;
  diameter?: number;
  depth?: number;
  /** 엣지 밴딩 띠 두께 */
  thickness?: number;
  /** 홈 폭·포켓 크기(MPR — 564차), 윤곽은 경로 길이(565차) */
  width?: number;
  length?: number;
  /** 판을 뚫음(565차) */
  through?: boolean;
  holeCount?: number;
  /** 들어가는 면이 윗면이 아닌 MPR 가공의 면 이름(573차) */
  side?: string;
  /** 파일이 적은 면(PGI·XML — 574차: 가공·구멍 표 CSV) */
  face?: string;
}

/** 판재 가공 종류 이름(가공 탭·깎기 탭의 가공 하나씩 따라가기) */
export const MPR_KIND: Record<string, string> = {
  drillV: '수직 구멍',
  drillH: '수평 구멍',
  contour: '윤곽',
  groove: '홈',
  pocket: '포켓',
  edge: '엣지 밴딩',
  comment: '주석',
  other: '기타',
};

export function mprOps(scene: Scene3d): MprOpRow[] {
  const ops = (scene.meta as { operations?: unknown } | undefined)?.operations;
  return Array.isArray(ops) ? (ops as MprOpRow[]) : [];
}

/**
 * 반투명 판(mpr-board — 투명도 0.35) 너머 고르기(27차 — 3D 뷰어 코어 0.24.0). 뷰어에 올린 장면에 판이 있으면 판 안의 반투명 가공 그물
 * (포켓 0.75·홈 0.85 — mpr-op-*) id를 준다: 앱이 setItemPickOpaque로 고르기에서 불투명으로 보게 해(그림은 그대로) 판 너머 측정·누르기가
 * 판을 지나 그 벽·면에서 멈춘다(불투명인 구멍 그물은 원래 멈춘다). 판이 없으면 null — G-code·Heidenhain 문서와 판을 빼고 불투명 소재 위에
 * 가공 그물을 겹치는 깎기 시뮬레이션 장면은 예전처럼(측정은 겹친 그물을 지나 소재를, 누르기는 가장 앞 면을 고른다)
 */
export function boardThrough(scene: Scene3d): string[] | null {
  if (!scene.meshes.some((m) => m.id === 'mpr-board')) return null;
  return scene.meshes.filter((m) => m.id.startsWith('mpr-op-') && m.color[3] < 0.999).map((m) => m.id);
}

/**
 * 29차(코어 0.27.0 setItemPickThrough): 포켓·홈 그물 id의 뚜껑(들어가는 판 면 자리의 끝면) 삼각형 구간 — 해석기가 장면 meta.lids에 둔다.
 * 판 너머 고르기가 뚜껑은 지나 그 뒤 벽·바닥(같은 그물)과 바닥에 뚫은 구멍 기둥(구멍 그물은 판 면에서 시작한다)에서 멈춘다. 바닥은 주지 않는다 —
 * 바닥까지 지나면 그 뒤에 멈출 면이 없어 판 윗면으로 돌아간다. 없거나 그물 삼각형 밖이면 null(28차처럼 그물 전체에서 멈춘다)
 */
export function boardLid(scene: Scene3d, id: string): { start: number; count: number } | null {
  const r = ((scene.meta as { lids?: Record<string, { start?: unknown; count?: unknown }> } | undefined)?.lids ?? {})[id];
  const m = scene.meshes.find((x) => x.id === id);
  const n = m ? (m.indices ? m.indices.length : m.positions.length / 3) / 3 : 0;
  if (!r || typeof r.start !== 'number' || typeof r.count !== 'number' || !(r.start >= 0 && r.count > 0 && r.start + r.count <= n)) return null;
  return { start: r.start, count: r.count };
}

/** 줄 i를 품은 판재 가공(시작 줄이 i 이하인 마지막 가공). 없으면 -1 */
export function mprOpAtLine(ops: readonly MprOpRow[], line: number): number {
  let best = -1;
  let bestLine = -1;
  for (const o of ops) if (typeof o.line === 'number' && o.line <= line && o.line >= bestLine) {
    best = o.index;
    bestLine = o.line;
  }
  return best;
}

/** 줄 line이 만든 이동 번호들. 520차: 모두 — 전에는 5,000개에서 멈춰 되풀이(WHILE·M98 L) 속 한 줄의 강조와 「이동 N」이 모자랐다 */
export function lineMoveList(nc: Pick<NcPayload, 'lineMoves' | 'moves'>, line: number): number[] {
  const [lo, hi] = lineMoveRange(nc, line);
  return Array.from({ length: hi - lo }, (_, k) => lineMoveAt(nc.lineMoves, lo + k));
}

/**
 * 550차: 줄 line의 이동이 줄 → 이동 표에서 차지하는 자리 [lo, hi)(이동 번호는 lineMoveAt). 자리 표가 없으면(줄 번호가 이동 차례대로 늘기만 하는 글 —
 * model.ts ncLineMoves) 이동 표의 줄 번호에서 그 줄의 구간(playback.ts idRange 이분 탐색) — 자리가 곧 이동 번호. 없는 줄이면 빈 자리(lo = hi)
 */
export function lineMoveRange(nc: Pick<NcPayload, 'lineMoves' | 'moves'>, line: number): [number, number] {
  const o = nc.lineMoves.offsets;
  if (!o) return idRange(nc.moves.line, line);
  return line >= 0 && line + 1 < o.length ? [o[line]!, o[line + 1]!] : [0, 0];
}

/** 549차: 줄 → 이동 표의 자리 k에 든 이동 번호 — 목록이 없으면(줄 번호가 이동 차례대로 늘기만 하는 글, model.ts ncLineMoves) 자리 그대로 */
export function lineMoveAt(lm: NcPayload['lineMoves'], k: number): number {
  return lm.moves ? lm.moves[k]! : k;
}

/** 251차: 공구 경로 묶음의 원점(원점에서 먼 프로그램만 — scene.ts farOrigin, 없으면 undefined). moveSegments(258차 doc-late.ts)가 돌려주는 선분은 이 점 기준이다 */
export const pathOrigin = (s: Scene3d): [number, number, number] | undefined => s.lines.find((l) => l.origin)?.origin;

/** 이동의 직선 끝점(선분을 못 찾을 때) */
export function moveEndPoint(nc: Pick<NcPayload, 'moves'>, i: number): [number, number, number] | null {
  if (i < 0 || i >= nc.moves.count) return null;
  const k = (i + 1) * 3;
  const p = nc.moves.points;
  return [p[k]!, p[k + 1]!, p[k + 2]!];
}

/** 상태 막대 경고 단추 글(경고가 없으면 '') */
export function warningLabel(d: Pick<NcDoc, 'scene'>): string {
  const n = d.scene.warnings?.length ?? 0;
  return n ? `경고 ${fmtCount(n)}` : '';
}

/** 장면 meta의 선택 기능 정보(보정 구간·선반·회전축) */
export function sceneFeatures(s: Scene3d): {
  compRunCount: number;
  compRuns: NcCompRunMeta[] | null;
  lathe: boolean;
  rotaryAxes: boolean;
  disabledOps: number;
} {
  const m = (s.meta ?? {}) as { compRunCount?: number; compRuns?: unknown; lathe?: boolean; rotaryAxes?: boolean; stats?: { disabled?: number } };
  return {
    compRunCount: m.compRunCount ?? 0,
    compRuns: Array.isArray(m.compRuns) ? (m.compRuns as ReturnType<typeof sceneFeatures>['compRuns']) : null,
    lathe: !!m.lathe,
    rotaryAxes: !!m.rotaryAxes,
    disabledOps: m.stats?.disabled ?? 0,
  };
}

/** 상태 막대 왼쪽: 형식·단위·파일 크기·이동(가공)/선분 수·읽은 시간 */
export function statusParts(d: NcDoc): string[] {
  const parts = [docLabel(d)];
  const u = unitLabel(d.scene.units);
  if (u) parts.push(`단위 ${u}`);
  parts.push(formatBytes(d.size));
  const c = sceneCounts(d.scene);
  if (d.nc) parts.push(`이동 ${fmtCount(d.nc.moves.count)}`);
  else if (isPanelKind(d.kind)) parts.push(`가공 ${fmtCount(mprOps(d.scene).length)}`);
  if (c.segments) parts.push(`선분 ${fmtCount(c.segments)}`);
  parts.push(`읽기 ${formatMs(d.ms)}`);
  return parts;
}

/** 이동 종류 이름(moveSummary·doc-late.ts moveState가 함께 쓴다) */
export const KIND_LABEL: Record<string, string> = { rapid: '급속', feed: '직선 이송', arc: '원호 이송', drill: '드릴' };

/** 공구 이름표: T번호(이름만 있는 공구는 이름 — 파일 글) */
export function toolLabel(nc: Partial<Pick<NcPayload, 'tools'>>, t: number): string | FileText {
  if (t < 0) return '';
  const name = t >= 100000 ? nc.tools?.find((x) => x.number === t)?.name : undefined;
  return name !== undefined ? fileText(name) : `T${t}`;
}

/** 이동 하나의 설명("직선 이송 · T1 · F1200") */
export function moveSummary(nc: Pick<NcPayload, 'moves'> & Partial<Pick<NcPayload, 'tools'>>, i: number): Mixed {
  if (i < 0 || i >= nc.moves.count) return [];
  const kind = MOVE_KIND_NAMES[nc.moves.kind[i]!] ?? 'feed';
  const tool = nc.moves.tool[i]!;
  const feed = nc.moves.feed[i]!;
  return mix`${KIND_LABEL[kind] ?? kind}${tool >= 0 ? mix` · ${toolLabel(nc, tool)}` : ''}${kind !== 'rapid' && feed > 0 ? ` · F${fmtFeed(feed)}` : ''}`;
}

/** 장면 항목 이름(고른 것): 이름 붙은 공구의 경로("이름 이송")·MPR 가공 이름으로 지은 이름은 그 앞이 파일 글 */
export function itemName(d: Pick<NcDoc, 'kind' | 'nc' | 'scene'>, id: string, name: string | undefined, group: string | undefined): Mixed {
  if (name === undefined) return [/^s(im|hape)-/.test(id) ? '깎인 소재' : id];
  if (d.nc && group && d.nc.tools.some((t) => t.number >= 100000 && t.name === group)) return filePrefix(name, group);
  const op = d.kind === 'mpr' && /^mpr-op-\d+$/.test(id) ? mprOps(d.scene)[Number(id.slice(7))] : undefined;
  return filePrefix(name, op?.label);
}

/** 판재 가공 이름: MPR은 파일 글(가공 이름 MNM·주석·매크로 이름), PGI·XML은 앱이 지은 이름(수직 드릴 Ø5 × 13 — 옮긴다) */
export function opLabel(d: Pick<NcDoc, 'kind'>, op: Pick<MprOpRow, 'label' | 'kind'>): string | FileText {
  const label = op.label || op.kind;
  return d.kind === 'mpr' ? fileText(label) : label;
}
