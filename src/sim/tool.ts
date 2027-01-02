/**
 * 깎기 시뮬레이션의 공구(3축 — 공구 방향은 늘 +Z): 평 엔드밀·볼 엔드밀·불 노즈(모서리 R)·드릴(원뿔 끝, V 날도 같은 꼴).
 *
 * 공구 끝(프로그램이 움직이는 점)에서 옆으로 d만큼 떨어진 곳의 날 아랫면 높이를 "끝에서 위로 profile(d)"로 본다(d ≤ 반지름).
 * 파일이 알려 주는 것(공구 주석·공구 정의의 지름과 이름, 주석의 CR=)을 먼저 쓰고, 모르는 것은 사용자가 공구 번호별로 정한 표
 * (이 브라우저에 기억), 그것도 없으면 기본값(평 엔드밀, 지름 6 mm·0.25 inch)을 쓴다. DOM에 기대지 않는다(워커·시험).
 */
import type { NcTool } from '../model';
import { THREAD_MILL, T_SLOT, teethOf } from './cond';

export type SimToolKind = 'flat' | 'ball' | 'bull' | 'drill';

export const SIM_TOOL_KINDS: readonly SimToolKind[] = ['flat', 'ball', 'bull', 'drill'];

/** 공구 하나(길이 단위 = 프로그램 표시 단위) */
export interface SimTool {
  kind: SimToolKind;
  diameter: number;
  /** 불 노즈 모서리 반지름(볼은 반지름과 같고 평 엔드밀·드릴은 0) */
  corner: number;
  /** 드릴·V 날의 끝 각(도, 전체 각 — 드릴 118, 센터·모따기 90) */
  angle: number;
  /** 650차: 드릴 · V 날에서 평평한 끝의 지름(모따기 공구). 없으면 뾰족하다 */
  tip?: number;
  /**
   * 576차: 날 위쪽의 치수 — 사용자가 적었거나 파일이 적은 것만(없으면 그 쪽은 보지 않는다. 짐작한 기본값을 두지 않는다).
   * 사용자 표(SimToolTable)에는 mm로 기억한다 — 같은 번호의 공구를 인치 프로그램에서 열어도 같은 길이다
   */
  /** 날 길이(공구 끝에서) */
  fluteLen?: number;
  /** 자루 지름 */
  shankDia?: number;
  /** 공구 끝에서 홀더 아랫면까지 */
  holderAt?: number;
  /** 홀더 지름 */
  holderDia?: number;
  /** 619차: 날 수. 파일과 사용자 표에만 들고, 깎는 셈에는 쓰지 않는다(SimToolRow.teeth) */
  teeth?: number;
  /** 657차: 이름이 나사 밀이다(SimToolRow.file에만). 높이 격자는 산을 담지 못하므로 그렇다고 말한다 */
  thread?: boolean;
  /** 658차: 이름이 T홈 커터다(SimToolRow.file에만). 윗면의 아래로 파인 머리는 높이 격자에 담기지 않는다 */
  tee?: boolean;
}

/** 576차: 날 위쪽 치수의 칸들(표의 열 차례) */
export const BODY_KEYS = ['fluteLen', 'shankDia', 'holderAt', 'holderDia'] as const;

/** 값마다 어디서 왔는지: 파일 · 사용자 표 · 기본값 */
export type SimToolSource = 'file' | 'user' | 'default';

export interface SimToolRow {
  number: number;
  tool: SimTool;
  /** 지름의 출처 */
  diameterFrom: SimToolSource;
  /** 종류(모서리 R 포함)의 출처 */
  kindFrom: SimToolSource;
  /** 619차: 날 수(모르면 0 — 짐작하지 않는다) */
  teeth: number;
  /** 파일이 알려 준 값(사용자 표가 덮었을 때 비교용) */
  file: Partial<SimTool>;
  /** 사용자 표 열쇠(없으면 공구 번호 글 — 판재 공구는 'panel:D8', 이름으로 부른 공구는 'name:BULL_D10'처럼 — 124차) */
  key?: string;
}

/** 사용자 표(공구 번호 → 바꾼 값만) */
export type SimToolTable = Record<string, Partial<SimTool>>;

/** 그리드가 쓰는 꼴(종류 번호와 미리 계산한 값) */
export interface PreparedTool {
  /** 0 평, 1 볼, 2 불 노즈, 3 원뿔(드릴) */
  code: 0 | 1 | 2 | 3;
  /** 반지름 */
  r: number;
  /** 모서리 반지름(볼 = r) */
  rc: number;
  /** 평평한 가운데 반지름(불 노즈 r - rc, 끝이 잘린 원뿔이면 끝 지름의 반) */
  flat: number;
  /** 원뿔 기울기: 반지름 1당 높이(cot(끝 각/2)) */
  slope: number;
  /** 576차: 날 위쪽의 둥근 몸통(치수를 적은 공구만) — 자루 0·홀더 1, 반지름, 공구 끝에서 아랫면까지 */
  bodies?: ToolBody[];
}

export interface ToolBody {
  part: 0 | 1;
  r: number;
  up: number;
}

/**
 * 576차: 그 공구에서 볼 몸통 — 자루는 날 길이와 자루 지름, 홀더는 길이와 지름을 둘 다 적은 것만.
 * 날 길이를 날 끝의 비탈(드릴 원뿔·볼)보다 짧게 적었으면 비탈 끝까지는 날로 본다(제가 깎은 비탈에 닿았다고 하지 않게)
 */
export function toolBodies(t: SimTool): ToolBody[] {
  const p = prepareShape(t);
  const tip = profileAt(p, p.r);
  const out: ToolBody[] = [];
  if (t.fluteLen! > 0 && t.shankDia! > 0) out.push({ part: 0, r: t.shankDia! / 2, up: Math.max(tip, t.fluteLen!) });
  if (t.holderAt! > 0 && t.holderDia! > 0) out.push({ part: 1, r: t.holderDia! / 2, up: Math.max(tip, t.holderAt!) });
  return out;
}

/** 576차: 칸 크기 cell의 격자에서 반지름 r인 몸통을 볼 수 있는지 — 칸 하나를 여유로 뺀 원 안에 마디가 늘 하나는 들어야 한다(칸 대각선의 반보다 큼) */
export const bodySeen = (r: number, cell: number): boolean => r >= 1.75 * cell;

const DRILL_RE = /DRILL|SPOT|CENT(?:ER|RE)|CHAMF|C'?SINK|COUNTERSINK|\bTAP\b|BOHR|ZENTRIER|FASE|SENK|REAM|V-?BIT|ENGRAV|드릴|센터|모따기|탭|리머/i;
const POINT90_RE = /SPOT|CENT(?:ER|RE)|CHAMF|C'?SINK|COUNTERSINK|ZENTRIER|FASE|SENK|V-?BIT|ENGRAV|센터|모따기/i;
const BALL_RE = /BALL|\bBN\b|KUGEL|SPHER|볼/i;
const BULL_RE = /BULL|TOR(?:US|IC|O)|CORNER\s*RAD|RADIUS\s*(?:END\s*)?MILL|불\s*노즈/i;

/** 기본 지름(지름을 모를 때) */
export function defaultDiameter(units: 'mm' | 'inch'): number {
  return units === 'inch' ? 0.25 : 6;
}

/** 649차: 가공 짓기가 적는 날의 온 각(TIP=60) */
const ANGLE_RE = /\bTIP=(\d{1,3}(?:\.\d+)?)(?![\d.])/;

/** 공구 이름·주석 글 → 종류와 끝 각(모르면 kind 없음) */
export function toolKindFromText(text: string | undefined): { kind?: SimToolKind; angle?: number; tip?: number } {
  if (!text) return {};
  if (BALL_RE.test(text)) return { kind: 'ball' };
  // 적은 각이 없으면 이름에서 어림한다
  const own = Number(ANGLE_RE.exec(text)?.[1]);
  // 650차: 평평한 끝의 지름(FLAT=1.5)도 가공 짓기가 적는다
  const flat = Number(/\bFLAT=(\d+(?:\.\d*)?|\.\d+)(?![\d.])/.exec(text)?.[1]);
  if (DRILL_RE.test(text)) return { kind: 'drill', angle: own > 0 && own < 180 ? own : POINT90_RE.test(text) ? 90 : 118, ...(flat > 0 ? { tip: flat } : {}) };
  if (BULL_RE.test(text)) return { kind: 'bull' };
  return {};
}

/** 주석 안의 모서리 반지름(CR=1.5 · CRAD 1.5 · CORNER RAD 1.5) */
export function cornerFromText(text: string): number | undefined {
  const m = /(?:^|[^A-Z])(?:CR|CRAD|CORNER\s*RAD(?:IUS)?|R\s*CORNER)\s*[=:]?\s*(\d+(?:\.\d*)?|\.\d+)/i.exec(text);
  if (!m) return undefined;
  const v = parseFloat(m[1]!);
  return Number.isFinite(v) && v >= 0 ? v : undefined;
}

/** 주석에서 찾은 것 */
interface ToolHint {
  corner?: number;
  text: string;
  /** 576차: 날 위쪽의 치수 */
  body?: Partial<SimTool>;
}

/**
 * 576차: `(TOOL T1 TYPE=FLAT D=6.35 CR=0 FL=19. SD=6.35 SO=32.)` 꼴 주석의 날 길이(FL)·자루 지름(SD)·공구 끝에서 홀더까지(SO) — 프로그램 단위.
 * SD가 없거나 0이면 날 지름과 같다(그 꼴의 설명 글이 그렇게 정한다). 홀더의 모양(HOLDER= 여러 토막)은 지름 하나로 옮길 수 없어 읽지 않는다.
 * 다른 주석의 FL은 날 수를 뜻하기도 해, `TOOL T번호`로 시작하고 D=가 함께 있는 이 꼴만 읽는다
 */
function bodyFromText(text: string): Partial<SimTool> | undefined {
  if (!/^\s*TOOL\s+T\d+\s/i.test(text)) return undefined;
  const v: { D?: number; FL?: number; SD?: number; SO?: number } = {};
  for (const m of text.matchAll(/\s(D|FL|SD|SO)=(\d+(?:\.\d*)?|\.\d+)(?=\s|$)/gi)) v[m[1]!.toUpperCase() as keyof typeof v] ??= pos(parseFloat(m[2]!));
  const { D: d, FL: fl, SO: so } = v;
  if (!d || !(fl ?? so)) return undefined;
  return { ...(fl ? { fluteLen: fl, shankDia: v.SD ?? d } : {}), ...(so ? { holderAt: so } : {}) };
}

/** 줄 글에서 주석 부분만(괄호 주석과 ; 뒤) */
function commentsOf(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/\(([^()]*)\)/g)) out.push(m[1]!);
  const semi = line.indexOf(';');
  if (semi >= 0) out.push(line.slice(semi + 1));
  return out;
}

/** 주석이 말하는 공구 번호 */
const named = (c: string): number | undefined => {
  const m = /(?:^|[^A-Z0-9])T\s*(\d{1,6})(?![\d.])/i.exec(c);
  return m ? Number(m[1]) : undefined;
};

/** 590차: 다른 공구를 말하는 주석인가(「T2 D=6. - DRILL」 · 「TOOL 2 - 6MM DRILL」) — 바로 뒤에서 부른 T1의 날이 드릴이 되었다 */
const others = (c: string, t: number, lathe: boolean): boolean => {
  const n = named(c) ?? /^\s*TOOL\s*#?\s*(\d{1,6})\s*[-:=|]/i.exec(c)?.[1];
  return n !== undefined && Number(n) !== t && !(lathe && Number(n) >= 100 && Math.floor(Number(n) / 100) === t);
};

/**
 * 파일 주석에서 공구마다 모서리 반지름·종류 낱말을 찾는다(해석기는 이름에서 CR= 같은 값을 뺀다).
 * 630차: 선반의 (T0505 - CUT OFF W=3)은 공구 5의 것이다(lathe) — 300줄 뒤의 공구에서 폭과 노즈 반지름을 잃었다.
 * 머리(처음 300줄과 그 뒤로 주석이 이어지는 동안 — 520차: 공구가 수백이면 301째 줄부터 빠져 모서리 R·종류를 잃었다)의 "T1 D=6. CR=0.5 …" 꼴 공구 목록과, 공구가 처음 나온 줄 둘레(앞 두 줄 ~ 뒤 한 줄)의 주석을 본다
 */
export function toolHintsFromSource(lineAt: (i: number) => string, lineCount: number, tools: readonly Pick<NcTool, 'number' | 'firstLine'>[], lathe = false): Map<number, ToolHint> {
  const out = new Map<number, ToolHint>();
  const put = (n: number, c: string): void => {
    const cur = out.get(n) ?? { text: '' };
    cur.body ??= bodyFromText(c);
    const corner = cornerFromText(c);
    if (cur.corner === undefined && corner !== undefined) cur.corner = corner;
    cur.text = cur.text ? `${cur.text} ${c}` : c;
    out.set(n, cur);
  };
  for (let i = 0; i < lineCount; i++) {
    const cs = commentsOf(lineAt(i));
    if (i >= 300 && !cs.length) break;
    for (const c of cs) {
      const n = named(c);
      if (n !== undefined) put(n, c);
    }
  }
  for (const t of tools) {
    if (t.number < 0 || out.has(t.number)) continue;
    for (let i = Math.max(0, t.firstLine - 2); i <= Math.min(lineCount - 1, t.firstLine + 1); i++) for (const c of commentsOf(lineAt(i))) if (!others(c, t.number, lathe)) put(t.number, c);
  }
  return out;
}

/** 파일이 알려 주는 공구 값(NcTool 이름·지름 + 주석 힌트) */
export function fileTool(t: Pick<NcTool, 'diameter' | 'name'>, hint?: ToolHint): Partial<SimTool> {
  const out: Partial<SimTool> = { ...hint?.body };
  if (t.diameter && t.diameter > 0) out.diameter = t.diameter;
  const byName = toolKindFromText(t.name);
  const byHint = toolKindFromText(hint?.text);
  const k = byName.kind ? byName : byHint;
  if (k.kind) out.kind = k.kind;
  if (k.angle) out.angle = k.angle;
  // 650차: 해석기는 이름에서 D10이나 TIP=60 같은 값을 뺀다. 이름의 낱말로 어림한 각보다 주석이 적은 각이 먼저다(60도 모따기 날을 90도로 깎아 보였다)
  if (out.kind === 'drill' && byHint.angle && !ANGLE_RE.test(t.name ?? '') && ANGLE_RE.test(hint?.text ?? '')) out.angle = byHint.angle;
  const tip = byName.tip ?? byHint.tip;
  if (out.kind === 'drill' && tip) out.tip = tip;
  const teeth = teethOf(t.name) || teethOf(hint?.text);
  if (teeth) out.teeth = teeth;
  // 곁의 주석은 다른 공구나 다음 공정을 말할 수 있다: 이름이 없을 때만 본다
  if (THREAD_MILL.test(t.name || hint?.text || '')) out.thread = true;
  if (T_SLOT.test(t.name || hint?.text || '')) out.tee = true;
  const corner = hint?.corner;
  if (corner !== undefined && out.kind !== 'drill') {
    const r = out.diameter ? out.diameter / 2 : undefined;
    if (r !== undefined && corner >= r - 1e-6) out.kind = 'ball';
    else if (corner > 0) {
      out.kind = 'bull';
      out.corner = corner;
    } else if (!out.kind) out.kind = 'flat';
  }
  return out;
}

/** 값 하나를 쓸 만한 수로(아니면 undefined) */
const pos = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

/**
 * 공구 번호 하나의 최종 값: 사용자 표 → 파일 → 기본값 차례로 고른다(사용자가 바꾼 값은 파일 값보다 먼저).
 * 볼은 모서리 = 반지름, 불 노즈 모서리는 반지름 안으로(모르면 반지름의 1/4), 드릴 끝 각은 1~179도, 끝 지름은 지름 안으로(0을 넣으면 파일이 적은 것도 버리고 뾰족한 날)
 */
export function resolveTool(number: number, file: Partial<SimTool>, user: Partial<SimTool> | undefined, units: 'mm' | 'inch'): SimToolRow {
  const u = user ?? {};
  const userD = pos(u.diameter);
  const diameter = userD ?? pos(file.diameter) ?? defaultDiameter(units);
  const diameterFrom: SimToolSource = userD ? 'user' : pos(file.diameter) ? 'file' : 'default';
  const userKind = u.kind && SIM_TOOL_KINDS.includes(u.kind) ? u.kind : undefined;
  const kind: SimToolKind = userKind ?? file.kind ?? 'flat';
  const kindFrom: SimToolSource = userKind || u.corner !== undefined || u.angle !== undefined || (kind === 'drill' && u.tip !== undefined) ? 'user' : file.kind ? 'file' : 'default';
  const r = diameter / 2;
  let corner = 0;
  if (kind === 'ball') corner = r;
  else if (kind === 'bull') corner = Math.min(r, pos(u.corner) ?? pos(file.corner) ?? r / 4);
  const angleIn = pos(u.angle) ?? pos(file.angle) ?? 118;
  const angle = Math.max(1, Math.min(179, angleIn));
  const tool: SimTool = { kind, diameter, corner, angle };
  const tip = kind === 'drill' ? Math.min(diameter, pos(u.tip) ?? (u.tip === 0 ? 0 : (pos(file.tip) ?? 0))) : 0;
  if (tip) tool.tip = tip;
  for (const k of BODY_KEYS) {
    const mm = pos(u[k]);
    const v = mm ? (units === 'inch' ? mm / 25.4 : mm) : pos(file[k]);
    if (v) tool[k] = v;
  }
  return { number, tool, diameterFrom, kindFrom, teeth: Math.round(pos(u.teeth) ?? file.teeth ?? 0), file };
}

/** 그리드용 꼴 */
export function prepareTool(t: SimTool): PreparedTool {
  const p = prepareShape(t);
  const bodies = toolBodies(t);
  return bodies.length ? { ...p, bodies } : p;
}

function prepareShape(t: SimTool): PreparedTool {
  const r = Math.max(1e-9, t.diameter / 2);
  switch (t.kind) {
    case 'ball':
      return { code: 1, r, rc: r, flat: 0, slope: 0 };
    case 'bull': {
      const rc = Math.max(0, Math.min(r, t.corner));
      if (rc <= 1e-12) return { code: 0, r, rc: 0, flat: r, slope: 0 };
      if (rc >= r - 1e-12) return { code: 1, r, rc: r, flat: 0, slope: 0 };
      return { code: 2, r, rc, flat: r - rc, slope: 0 };
    }
    case 'drill':
      return { code: 3, r, rc: 0, flat: Math.max(0, Math.min(r, (t.tip ?? 0) / 2)), slope: 1 / Math.tan(((Math.max(1, Math.min(179, t.angle)) / 2) * Math.PI) / 180) };
    default:
      return { code: 0, r, rc: 0, flat: r, slope: 0 };
  }
}

/** 공구 끝에서 옆으로 d(0 ≤ d ≤ r) 떨어진 곳의 날 높이(끝 위로) */
export function profileAt(t: PreparedTool, d: number): number {
  switch (t.code) {
    case 0:
      return 0;
    case 1: {
      const q = t.r * t.r - d * d;
      return t.r - (q > 0 ? Math.sqrt(q) : 0);
    }
    case 2: {
      if (d <= t.flat) return 0;
      const e = d - t.flat;
      const q = t.rc * t.rc - e * e;
      return t.rc - (q > 0 ? Math.sqrt(q) : 0);
    }
    default:
      return Math.max(0, d - t.flat) * t.slope;
  }
}
