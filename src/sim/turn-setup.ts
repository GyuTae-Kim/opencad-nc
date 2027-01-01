/**
 * 614차: 선반 깎기의 준비(순수 함수) — 공구마다 무엇인지(이름 · 길에서 어림하고 사용자 표가 덮음), 소재의 처음 값, 가공을 나누는 자리, 보정을 켠 길.
 *
 * 선반 프로그램은 날의 모양을 거의 적지 않는다(노즈 반지름과 방향은 컨트롤러의 표에 있다). 그래서 어림한 것은 모두 어디서 왔는지(from)를 함께 돌려주고, 화면이 그렇게 말한다.
 *
 * | 값 | 차례 |
 * |---|---|
 * | 종류 · 향한 쪽 | 사용자 → 주석의 낱말(BORING · GROOVE · DRILL …) → 보정 구간의 공구 방향 → 길: 축 위로만 내려가면 드릴, X로만 깊이 들어가면 홈, 깎고 나서 물러나는 쪽이 축 쪽이면 안지름 |
 * | 노즈 반지름 | 사용자 → 선반 공구 표 · G10 · G41.1(보정 구간) → 주석의 인서트 이름(CNMG120408 = 0.8) · CR= → 0(뾰족한 날) |
 * | 홈 폭 · 드릴 지름 | 사용자 → 주석 → 모름(깎지 않는다) |
 *
 * 인서트 이름의 끝 두 자리가 노즈 반지름(1/10 mm)인 것은 ISO 1832의 표기다.
 */
import { LATHE_TIP, ncCompPath } from '../comp';
import { FLAG_CYCLE, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_OFF_WORK, FLAG_PER_REV, FLAG_START_EST, MODAL_CSS, MOVE_ARC, MOVE_DRILL, MOVE_RAPID, type NcArcs, type NcCompRun, type NcDialect, type NcMoves, type NcProgram, type NcTool } from '../model';
import { eachChord, type SimMoves } from './engine';
import { toolHintsFromSource, type SimToolSource } from './tool';
import { TURN_TOOL_KINDS, type TurnStock, type TurnTool, type TurnToolKind } from './turn';

/** 해석기가 준 것(NcPayload의 일부와 같은 꼴) */
interface TurnProgram {
  dialect: NcDialect;
  units: 'mm' | 'inch';
  moves: Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'tool' | 'flags' | 'arc'>;
  arcs: Pick<NcArcs, 'center' | 'plane' | 'sweep'>;
  compRuns?: readonly NcCompRun[];
  threads?: readonly number[];
  grooves?: readonly number[];
  css?: readonly number[];
  /** 646차: 첫 이동이 떠나는 자리로 급속으로 온 줄 */
  entry?: number;
  tools: readonly NcTool[];
}

/** 사용자 표(공구 번호 글 → 바꾼 값만. 길이는 mm) */
export type TurnToolTable = Record<string, Partial<TurnTool>>;

export interface TurnToolRow {
  number: number;
  tool: TurnTool;
  /** 값마다 어디서 왔나 */
  from: Record<'kind' | 'tip' | 'r' | 'size', SimToolSource>;
  /** 나사만 깎는 공구(종류를 물을 것이 없다) */
  thread: boolean;
}

const WORDS: readonly [RegExp, Partial<Pick<TurnTool, 'kind' | 'tip' | 'angle'>>][] = [
  [/\bLIVE\b|\bMILL|END\s*MILL|CROSS\s*DRILL|FRÄS|엔드밀|밀링|옆\s*구멍|フライス|エンドミル|铣/i, { kind: 'live' }],
  [/\bTAP(?:PING)?\b|GEWINDEBOHR|탭|タップ|丝锥|攻丝/i, { kind: 'none' }],
  [/FACE\s*GROOV|AXIAL\s*GROOV|TREPAN|정면\s*홈|단면\s*홈|앞면\s*홈|端面溝|端面槽|AXIALSTECH/i, { kind: 'face', tip: 4 }],
  [/(?:\bI\.?D\.?|INTERNAL|INSIDE|INNEN|내경|안지름|안쪽|内径|内孔)\s*[-_ ]*(?:GROOV|홈|溝|切?槽|STECH)|INNENSTECH/i, { kind: 'groove', tip: 1 }],
  [/GROOV|PLUNGE?[-_ ]*CUT|PART(?:ING)?[- ]*(?:OFF|TOOL|BLADE)|PARTING|CUT[- ]?OFF|ABSTECH|EINSTECH|STECHD|홈|절단|溝入|突切|切断|切槽|割刀/i, { kind: 'groove', tip: 4 }],
  [/CENT(?:ER|RE)\s*DRILL|SPOT|ZENTRIER|센터\s*드릴|センタ|中心钻/i, { kind: 'drill', angle: 118 }],
  [/REAM|REIBAHLE|리머|リーマ|铰刀/i, { kind: 'drill', angle: 180 }],
  [/U-?DRILL|INSERT(?:ED)?\s*DRILL|WENDEPLATTENBOHR|인서트\s*드릴/i, { kind: 'drill', angle: 180 }],
  [/DRILL|BOHRER\b|드릴|ドリル|钻/i, { kind: 'drill', angle: 118 }],
  [/BOR(?:E|ING)|\bI\.?D\.?\b|INTERNAL|INSIDE|INNEN|AUSDREH|보링|내경|안지름|内径|中ぐり|镗|内孔/i, { kind: 'turn', tip: 1 }],
  // 651차: 가공 짓기가 적는, 앞을 향한 날
  [/\bOD\s+TURN\s+TO\s+FRONT\b/i, { kind: 'turn', tip: 3 }],
  // 630차: 바깥지름이라고 적은 날은 길로 짐작하지 않는다(물러나는 거리가 0인 G71을 안지름 날로 읽어 소재를 관으로 보았다)
  [/\bO\.?D\.?\b|EXTERNAL|OUTSIDE|AUSSEN|AUßEN|외경|바깥지름|외측|外径|外圆/i, { kind: 'turn', tip: 4 }],
  [/TURN|FACE|FACING|PLAN|정삭|황삭|端面|[CDVWTSR][A-Z][MG][A-Z]\s*\d{6}/i, { kind: 'turn' }],
];

/** 인서트 이름(CNMG120408 · DCMT 11T304)의 노즈 반지름(mm) */
const INSERT = /\b[A-Z]{4}\s*-?\s*\d{2}\s*-?\s*[0-9T]\d\s*-?\s*(\d{2})(?!\d)/i;
/** CR=0.8 · R0.4 · NOSE R 0.8 · TNR 0.4 · RE0.8 */
const NOSE = /(?:\bCR|\bNOSE\s*(?:RADIUS|RAD|R)?|\bTNR|\bRE|\bR|노즈\s*(?:R|반지름)?)\s*[=:]?\s*(\d*\.\d+|\d+\.?)(?![\d.])/i;
/** 홈 폭: W=3 · WIDTH 3.0 · 3MM(홈 공구의 주석에서만) */
const WIDE = /(?:\bW(?:IDTH)?|폭|幅|宽|BREITE)\s*[=:]?\s*(\d*\.\d+|\d+\.?)|PLUNGE_CUTTER_(\d+(?:\.\d+)?)|(\d*\.\d+|\d+)\s*(?:MM|IN(?:CH)?|")/i;

/** 648차: 가공 짓기가 적는 안지름 바의 지름(BAR=16)과 드릴의 끝 각(TIP=140). 등호가 있는 꼴만: 「BORING BAR 16」의 16은 바의 지름인지 들어가는 구멍인지 모른다 */
const BAR = /\bBAR\s*=\s*(\d*\.\d+|\d+\.?)/i;
const TIP = /\bTIP\s*=\s*(\d*\.\d+|\d+\.?)/i;
const numberOf = (m: RegExpExecArray | null): number => {
  const v = parseFloat(m?.[1] ?? m?.[2] ?? m?.[3] ?? '');
  return v > 0 ? v : 0;
};

/** 공구 하나의 길을 훑은 것 */
interface Seen {
  /** 이송으로 간 거리: 축 위를 내려감 · X로만 · Z로 */
  axis: number;
  across: number;
  along: number;
  /** 깎는 이동의 수와 그 가운데 나사 */
  cuts: number;
  threads: number;
  /** 깎고 나서 물러난 쪽(바깥이면 +) */
  away: number;
  /** 앞면보다 안쪽(Z가 작은 데)에서 X로 들어간 가장 깊은 거리와, 들어간 길로 곧장 빠져나온 몫(옆으로 비켜 나오면 −) */
  plunge: number;
  back: number;
  /** 회전축(C)을 돌려 세운 뒤의 절삭 */
  posed: number;
}

function survey(p: TurnProgram): Map<number, Seen> {
  const { moves: m } = p;
  const pts = m.points;
  const thread = new Uint8Array(m.count);
  for (let k = 0; k < (p.threads?.length ?? 0); k += 2) thread.fill(1, p.threads![k]!, p.threads![k + 1]!);
  const out = new Map<number, Seen>();
  const gone = leaving(p);
  // Z0이 앞면인 프로그램이 거의 모두다
  let front = 0;
  for (let i = 0; i < m.count; i++) if (isCut(m, i) && !gone[i]) front = Math.max(front, pts[i * 3 + 5]!);
  let was: Seen | null = null;
  /** 바로 앞에서 축 방향으로 깎은 쪽(아니면 0) */
  let along = 0;
  /** 바로 앞에서 X로만 들어간 거리(아니면 0) */
  let dip = 0;
  for (let i = 0; i < m.count; i++) {
    const t = m.tool[i]!;
    let s = out.get(t);
    if (!s) out.set(t, (s = { axis: 0, across: 0, along: 0, cuts: 0, threads: 0, away: 0, plunge: 0, back: 0, posed: 0 }));
    if (s !== was) along = dip = 0;
    was = s;
    const k = i * 3;
    const [x0, z0, x1, z1] = [Math.abs(pts[k]!), pts[k + 2]!, Math.abs(pts[k + 3]!), pts[k + 5]!];
    const [dx, dz] = [x1 - x0, z1 - z0];
    if (dip && Math.abs(dx) + Math.abs(dz) > 1e-6) {
      s.back += dx > 1e-6 && Math.abs(dz) <= 1e-6 ? dip : -dip;
      dip = 0;
    }
    // 축을 따라 깎은 바로 뒤에(더 나아가지 않고) X가 바뀌는 쪽이 살에서 떨어지는 쪽이다: 물러나는 길도, 턱을 따라 올라가는 길도
    if (along && Math.abs(dx) > 1e-6 && !(m.flags[i]! & FLAG_MACHINE_EST)) {
      if (dz * along <= 1e-9) s.away += Math.sign(dx);
      along = 0;
    } else if (along && dz * along < -1e-6) along = 0; // 630차: 깎은 겉을 따라 곧장 되돌아간 뒤에 X가 바뀌는 것은 다음 층으로 들어가는 것이다(물러나는 거리가 0인 G71)
    if (!isCut(m, i) || gone[i]) continue;
    s.cuts++;
    if (m.flags[i]! & FLAG_OFF_WORK) s.posed++;
    s.threads += thread[i]!;
    if (Math.abs(dz) > 1e-6 && Math.abs(dx) <= 0.2 * Math.abs(dz)) along = Math.sign(dz);
    if (Math.abs(x0) < 1e-6 && Math.abs(x1) < 1e-6) s.axis += Math.max(0, -dz);
    else if (Math.abs(dz) <= 0.02 * Math.abs(dx)) {
      s.across += Math.abs(dx);
      if (z1 < front - 1 * (p.units === 'inch' ? 0.04 : 1)) {
        s.plunge = Math.max(s.plunge, -dx);
        dip = Math.max(0, -dx);
      }
    } else s.along += Math.abs(dz);
  }
  return out;
}

/**
 * 631차: 이송으로 공구를 바꾸는 자리까지 물러나는 이동(G1 X200. 뒤에 T0303). 깎는 것이 아니라서 봉의 굵기도 앞면도 말해 주지 않는다 — 전에는 그 끝을 소재의 겉으로 보아 지름 50의 봉이 200이 됐다.
 * 공구를 바꾸거나 끝나는 자리에서 거슬러, X를 바꾸지 않는 급속과 바깥 · 앞으로만 가는 이송을 모은다. X가 바깥으로 가는 것부터만 센다(그 앞에 Z로만 앞으로 간 것은 뒤에서 앞으로 깎은 것일 수 있다).
 * 632차: 공구를 바꾸기 앞에 G28로 가거나 급속으로 더 나가면 위의 것으로는 모인 데가 없다. 그때는 겉을 깎은 것일 수 없는 둘만 센다(그 밖의 X로만 나간 이송은 넓은 턱과 가릴 수 없다):
 * - 다른 이송이 닿은 가장 앞의 Z보다 10 mm 넘게 앞에서 끝나는, 바깥 · 앞으로 가는 이송과 그 바로 앞의 X
 * - 기준점으로 가기 바로 앞에 두 공구가 서로 다른 Z에서 같은 X로 나간 것: 같은 겉에 닿는 턱은 한 Z에만 있다. 그 X에서 깎기 시작하는 이송이 있으면 겉이다
 * 일의 양: 이동의 수
 */
function leaving({ moves: m, units }: TurnProgram): Uint8Array {
  const out = new Uint8Array(m.count);
  const mm = units === 'inch' ? 1 / 25.4 : 1;
  /** 이동마다 바깥으로 간 만큼과 앞으로 간 만큼, 바깥 · 앞으로만 간 이송인가 */
  const [wider, fore, outward] = [new Float64Array(m.count), new Float64Array(m.count), new Uint8Array(m.count)];
  for (let i = 0, k = 0; i < m.count; i++, k += 3) {
    const dx = (wider[i] = Math.abs(m.points[k + 3]!) - Math.abs(m.points[k]!));
    const dz = (fore[i] = m.points[k + 5]! - m.points[k + 2]!);
    if (dx > -1e-6 && (dx > 1e-6 || dz > 1e-6) && isCut(m, i)) outward[i] = 1;
  }
  /** 이 이동에서 끝나는, 바깥으로 나간 이송의 처음(아니면 -1): 비스듬히 간 것 하나나, X로 나간 뒤 앞으로 간 것 */
  const tail = new Int32Array(m.count).fill(-1);
  for (let i = 0; i < m.count; i++) if (outward[i]) tail[i] = wider[i]! > 1e-6 ? i : i && m.tool[i - 1] === m.tool[i] ? tail[i - 1]! : -1;
  // Z0이 앞면인 프로그램이 거의 모두다
  let [top, from] = [0, 0];
  for (let i = 0; i < m.count; i++)
    if (isCut(m, i)) {
      from = Math.max(from, Math.abs(m.points[i * 3]!));
      if (fore[i]! <= 1e-6 || tail[i]! < 0) top = Math.max(top, m.points[i * 3 + 2]!, m.points[i * 3 + 5]!);
    }
  const ends = new Map<number, { at: number[]; tools: Set<number>; low: number; high: number }>();
  for (let i = 0; i < m.count; i++) {
    if (!outward[i] || (i + 1 < m.count && m.tool[i + 1] === m.tool[i] && outward[i + 1])) continue;
    const [x, z] = [Math.abs(m.points[i * 3 + 3]!), m.points[i * 3 + 5]!];
    if (z > top + 10 * mm && tail[i]! >= 0) out.fill(1, tail[i]!, i + 1);
    else if (i + 1 < m.count && m.flags[i + 1]! & FLAG_MACHINE_EST && fore[i]! <= 1e-6 && x > from + 1e-6) {
      const key = Math.round(x / (0.001 * mm));
      const e = ends.get(key) ?? { at: [], tools: new Set<number>(), low: z, high: z };
      e.at.push(i);
      e.tools.add(m.tool[i]!);
      [e.low, e.high] = [Math.min(e.low, z), Math.max(e.high, z)];
      ends.set(key, e);
    }
  }
  for (const e of ends.values()) if (e.tools.size > 1 && e.high - e.low > mm) for (const i of e.at) out[i] = 1;
  // 633차: CYCLE95가 층의 끝에서 바깥 · 앞으로 같은 만큼 비키는 이송(_VRT). 급속으로 돌아가기 바로 앞이다. 봉의 겉으로 보면 절단 공구가 다가간 자리보다 굵어져, 급속이 소재를 지난다고 했다
  for (let i = 0; i + 1 < m.count; i++) if (outward[i] && m.flags[i]! & FLAG_CYCLE && m.kind[i + 1] === MOVE_RAPID && m.line[i + 1] === m.line[i] && wider[i]! > 1e-6 && Math.abs(wider[i]! - fore[i]!) < 1e-6 * Math.max(1, wider[i]!)) out[i] = 1;
  for (let last = 0; last < m.count; last++) {
    if ((last + 1 < m.count && m.tool[last + 1] === m.tool[last]) || m.flags[last]! & FLAG_MACHINE_EST) continue;
    for (let i = last, first = last + 1; i >= 0 && m.tool[i] === m.tool[last]; i--) {
      const k = i * 3;
      const [dx, dz] = [Math.abs(m.points[k + 3]!) - Math.abs(m.points[k]!), m.points[k + 5]! - m.points[k + 2]!];
      if (!isCut(m, i) ? Math.abs(dx) > 1e-6 : dx < -1e-6 || (dx <= 1e-6 && dz <= 1e-6)) break;
      if (dx > 1e-6) {
        for (let j = i; j < first; j++) out[j] = 1;
        first = i;
      }
    }
  }
  return out;
}

const isCut = (m: TurnProgram['moves'], i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST));

/** 공구 표. tables = 정보 탭 선반 공구 표의 값은 해석기가 보정 구간에 이미 넣었다 */
export function turnToolRows(p: TurnProgram, lineAt: (i: number) => string, lineCount: number, user: TurnToolTable): TurnToolRow[] {
  const hints = toolHintsFromSource(lineAt, lineCount, p.tools, true);
  const seen = survey(p);
  const u = p.units === 'inch' ? 1 / 25.4 : 1;
  return [...seen].map(([number, s]) => {
    const t = p.tools.find((x) => x.number === number);
    // T0101 꼴: 주석의 번호는 101로 읽히지만 공구는 1번이다(뒤의 두 자리는 보정 번호)
    const paired = [...hints].find(([k]) => k >= 100 && Math.floor(k / 100) === number && !p.tools.some((x) => x.number === k))?.[1];
    const text = `${t?.name ?? ''} ${(hints.get(number) ?? paired)?.text ?? ''}`;
    const own = user[String(number)] ?? {};
    const run = p.compRuns?.find((r) => p.moves.tool[r.first] === number && (r.radius > 0 || (r.orientation ?? 0) > 0));
    const word = WORDS.find(([re]) => re.test(text))?.[1];
    const from: TurnToolRow['from'] = { kind: 'default', tip: 'default', r: 'default', size: 'default' };
    // ── 길에서 ──
    let kind: TurnToolKind = 'turn';
    let tip = s.away < 0 ? 1 : 4;
    if (s.axis > 0 && s.across + s.along < 0.05 * s.axis) kind = 'drill';
    // C축을 돌려 세운 뒤 X로 들어갔다 나오면 옆 구멍이다(돌지 않는 소재에 홈은 낼 수 없다)
    else if (s.plunge > 0 && s.back > 0 && s.along < 0.5 * s.across) kind = s.posed === s.cuts ? 'live' : 'groove';
    const side = p.compRuns?.find((r) => p.moves.tool[r.first] === number);
    if (side) {
      // 척 쪽으로 가며 켠 G42는 바깥, G41은 안쪽
      let dz = 0;
      for (let i = side.first; i < side.end && i < p.moves.count; i++) if (isCut(p.moves, i)) dz += p.moves.points[i * 3 + 5]! - p.moves.points[i * 3 + 2]!;
      if (dz) tip = (side.side === 2) === dz < 0 ? 4 : 1;
    }
    // ── 주석 ──
    if (word?.kind) [kind, from.kind] = [word.kind, 'file'];
    if (word?.tip) [tip, from.tip] = [word.tip, 'file'];
    if ((run?.orientation ?? 0) > 0 && run!.orientation! < 9 && kind === 'turn') [tip, from.tip] = [run!.orientation!, 'file'];
    let r = 0;
    const insert = INSERT.exec(text);
    if (run && run.radius > 0) [r, from.r] = [run.radius, 'file'];
    else if (insert) [r, from.r] = [(Number(insert[1]) / 10) * u, 'file'];
    else if (numberOf(NOSE.exec(text))) [r, from.r] = [numberOf(NOSE.exec(text)), 'file'];
    let size = 0;
    // Sinumerik 공구 목록의 이름(DRILL_10)은 지름을 적는다
    const drill = t?.diameter || numberOf(/\bDRILL_(\d+(?:\.\d+)?)/i.exec(text));
    if (kind === 'drill' && drill) [size, from.size] = [drill, 'file'];
    else if ((kind === 'groove' || kind === 'face') && (numberOf(WIDE.exec(text)) || t?.diameter)) [size, from.size] = [numberOf(WIDE.exec(text)) || t!.diameter!, 'file'];
    // ── 사용자 ──
    if (own.kind && TURN_TOOL_KINDS.includes(own.kind)) {
      // 종류를 바꾸면 다른 종류로 읽은 크기는 쓰지 않는다
      if (own.kind !== kind && from.size !== 'default') [size, from.size] = [0, 'default'];
      [kind, from.kind] = [own.kind, 'user'];
    }
    if (own.tip && own.tip in LATHE_TIP && own.tip < 9) [tip, from.tip] = [own.tip, 'user'];
    const len = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v * u : undefined);
    if (len(own.r) !== undefined) [r, from.r] = [len(own.r)!, 'user'];
    if (len(own.size)) [size, from.size] = [len(own.size)!, 'user'];
    const angle = typeof own.angle === 'number' && own.angle >= 1 && own.angle <= 180 ? own.angle : Math.min(180, numberOf(TIP.exec(text))) || (word?.angle ?? 118);
    const thread = s.cuts > 0 && s.threads === s.cuts;
    return { number, tool: { kind, tip, r, size, angle, bar: len(own.bar) ?? numberOf(BAR.exec(text)), ...(len(own.wide) ? { wide: len(own.wide)! } : {}) }, from, thread };
  });
}

/**
 * 631차: 이동의 점들. CYCLE93은 홈의 윤곽을 그려 두 벽을 날의 두 귀(D와 D + 1)로 깎는데, 한 귀가 윤곽을 다 따라간다고 보면 홈이 날의 폭만큼 넓어진다.
 * 큰 쪽 벽을 깎는 이동은 큰 귀가 거기 있도록 옮긴다. 날이 바닥보다 좁으면 건너편 벽을 넘지 않는다. 폭을 모르는 날은 깎지 않으니 그대로.
 * 일의 양: 그 구간의 이동 수
 */
export function turnPoints(p: TurnProgram, rows: readonly TurnToolRow[]): Float64Array {
  const { moves: m, grooves: g = [] } = p;
  if (!g.length) return m.points;
  const out = m.points.slice();
  const tools = new Map(rows.map((r) => [r.number, r.tool]));
  for (let k = 0; k < g.length; k += 6) {
    const [first, end, axis, lo, hi, big] = [g[k]!, g[k + 1]!, g[k + 2]!, g[k + 3]!, g[k + 4]!, g[k + 5]!];
    const t = tools.get(m.tool[first] ?? NaN);
    if (!t || !(t.size > 0) || t.kind !== (axis ? 'groove' : 'face')) continue;
    // 날의 작은 쪽 귀에서 적는 자리(기준)까지
    const side = (LATHE_TIP[t.tip] ?? LATHE_TIP[4]!)[axis ? 0 : 1];
    const base = side > 0 ? t.size : side < 0 ? 0 : t.size / 2;
    const fits = t.size <= hi - lo + 1e-9;
    for (let i = first + 1; i <= end; i++) {
      const v = m.points[i * 3 + axis]!;
      const left = big ? Math.max(v - t.size, fits ? lo : -Infinity) : Math.min(v, fits ? hi - t.size : Infinity);
      out[i * 3 + axis] = left + base;
    }
  }
  return out;
}

/** 소재의 처음 값. zero = 프로그램이 원점을 옮겨 둔 Z(633차 — 합치기가 넣는다). 프로그램에는 봉의 크기가 없어 깎는 길과 그 위를 지나는 급속에서 어림한다 */
export function turnStock(p: TurnProgram, rows: readonly TurnToolRow[], zero = 0): TurnStock | null {
  const { moves: m } = p;
  const pts = m.points;
  const mm = p.units === 'inch' ? 1 / 25.4 : 1;
  const tools = new Map(rows.map((r) => [r.number, r]));
  const thread = new Uint8Array(m.count);
  for (let k = 0; k < (p.threads?.length ?? 0); k += 2) thread.fill(1, p.threads![k]!, p.threads![k + 1]!);
  let [wide, turned, low, high, facing, step] = [0, 0, Infinity, -Infinity, -Infinity, -Infinity];
  let outside = false;
  const gone = leaving(p);
  /** 이송으로 물러난 데(가장 바깥) */
  let away = 0;
  /** X로만 축 쪽으로 간 이송의 Z. 이어서 척 쪽으로 깎으면 앞면이 아니라 들어가는 길이다 */
  let across = -Infinity;
  for (let i = 0; i < m.count; i++) {
    const row = tools.get(m.tool[i]!);
    const down = pts[i * 3 + 5]! - pts[i * 3 + 2]!;
    if (across > -Infinity && Math.abs(down) > 1e-6) {
      if (down > 0 || !isCut(m, i)) facing = Math.max(facing, across);
      across = -Infinity;
    }
    if (!isCut(m, i) || thread[i] || !row || row.tool.kind === 'none' || row.tool.kind === 'live') continue;
    const k = i * 3;
    if (gone[i]) {
      away = Math.max(away, Math.abs(pts[k + 3]!));
      continue;
    }
    const [x0, z0, x1, z1] = [Math.abs(pts[k]!), pts[k + 2]!, Math.abs(pts[k + 3]!), pts[k + 5]!];
    if (Math.abs(pts[k + 1]!) > 1e-6 || Math.abs(pts[k + 4]!) > 1e-6 || (m.kind[i] === MOVE_DRILL && x1 > 1e-6)) continue;
    const sharp = row.tool.kind === 'drill' ? row.tool.size / 2 : 0;
    wide = Math.max(wide, x0, x1, sharp);
    low = Math.min(low, z0, z1);
    high = Math.max(high, z0, z1);
    const [dx, dz] = [Math.abs(x1 - x0), Math.abs(z1 - z0)];
    if (row.tool.kind !== 'drill' && (LATHE_TIP[row.tool.tip]?.[1] ?? -1) < 0) outside = true;
    if (dz > 1e-9) turned = Math.max(turned, x0, x1, sharp);
    if (dx > 1e-9 && dz > 1e-9 && !(m.flags[i]! & FLAG_CYCLE)) step = Math.max(step, z0, z1);
    // 앞면: X로만 축 쪽으로
    if (dz <= 0.02 * dx && x1 < x0 && row.tool.kind === 'turn' && (LATHE_TIP[row.tool.tip]?.[1] ?? -1) < 0) across = Math.max(z0, z1);
  }
  facing = Math.max(facing, across);
  if (!(wide > 0) || low === Infinity) return null;
  // 깎은 데보다 바깥을 말해 주는 것이 물러난 데뿐이면(끝까지 급속이 없는 짧은 프로그램) 거기까지. 다만 깎은 지름의 1.5배를 넘으면 공구를 바꾸는 자리로 본다
  if (away > wide && wide - turned < 1e-6) wide = Math.min(away, 1.5 * wide);
  // 앞면을 깎는 것 가운데 가장 앞의 것. 다른 길이 그보다 한참 앞에서 시작하면(턱을 깎는 것 · 뒤에서 앞으로 깎는 것) 앞면이 아니다
  const face = facing >= step - 1e-6 && facing >= low && high - facing <= 10 * mm ? facing : -Infinity;
  // 모서리를 딴 자리나 윤곽의 처음이 Z0보다 앞이면(척 쪽이 Z0인 프로그램) 거기, 아니면 가장 흔한 약속대로 Z0
  let front = face > -Infinity ? face : step > zero + mm ? step : high > zero + 10 * mm ? high : zero;
  if (front < low) front = low + mm;
  let [outer, inner, room] = [wide, 0, mm];
  let faced = false;
  const cutId = new Set<number>();
  let drilled = false;
  for (let i = 0; i < m.count; i++) {
    const k = i * 3;
    const row = tools.get(m.tool[i]!);
    const [x0, z0, x1, z1] = [Math.abs(pts[k]!), pts[k + 2]!, Math.abs(pts[k + 3]!), pts[k + 5]!];
    const inward = (LATHE_TIP[row?.tool.tip ?? 4]?.[1] ?? -1) > 0 && row?.tool.kind !== 'drill';
    if (isCut(m, i)) {
      if (gone[i]) continue;
      if (Math.abs(z1 - face) < 1e-6) faced = true;
      if (row?.tool.kind === 'drill' || (x0 < 1e-6 && x1 < 1e-6)) drilled = true;
      if (inward) cutId.add(m.tool[i]!);
      continue;
    }
    // 647차: 길을 모르는 급속(기준점에서 온 것)으로 안지름 바가 봉의 속에 들어와 있으면 처음부터 관이다
    if (m.kind[i] === MOVE_RAPID && m.flags[i]! & FLAG_START_EST && inward && !drilled && !cutId.has(m.tool[i]!) && z1 < front - 1e-6) inner = Math.max(inner, x1);
    if (m.kind[i] !== MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST || m.flags[i]! & FLAG_START_EST) continue;
    // 소재 위를 축 방향으로 지나는 급속은 소재보다 바깥에 있다
    if (Math.abs(z1 - z0) > 1e-6 && Math.min(z0, z1) < front && !inward) {
      const x = Math.min(x0, x1);
      if (x > turned + 1e-9 && x < outer) outer = x;
    }
    // 뚫은 구멍이 없는데 안지름 바가 급속으로 들어가면 처음부터 관이다
    if (inward && !drilled && !cutId.has(m.tool[i]!) && Math.min(z0, z1) < front - 1e-6) inner = Math.max(inner, x0, x1);
    if (!faced && face > -Infinity && Math.min(z0, z1) > face && Math.min(x0, x1) < turned) room = Math.min(room, Math.min(z0, z1) - face);
  }
  // 647차: 파일의 첫 급속이 온 자리도(이동이 되지 않는다)
  const lead = tools.get(m.tool[0]!)?.tool;
  if (p.entry !== undefined && lead && lead.kind !== 'drill' && (LATHE_TIP[lead.tip]?.[1] ?? -1) > 0 && pts[2]! < front - 1e-6) inner = Math.max(inner, Math.abs(pts[0]!));
  // 급속 없이 이송으로 들어가 깎는 안지름도(처음 깎는 반지름보다 조금 안)
  if (!inner && !drilled) {
    let first = Infinity;
    for (let i = 0; i < m.count && first === Infinity; i++) {
      const row = tools.get(m.tool[i]!);
      if (isCut(m, i) && !thread[i] && row && row.tool.kind === 'turn' && (LATHE_TIP[row.tool.tip]?.[1] ?? -1) > 0 && pts[i * 3 + 5]! < front - mm && Math.abs(pts[i * 3 + 5]! - pts[i * 3 + 2]!) > Math.abs(pts[i * 3 + 3]! - pts[i * 3]!)) first = Math.min(Math.abs(pts[i * 3]!), Math.abs(pts[i * 3 + 3]!));
    }
    if (first < Infinity) inner = Math.max(0, first - mm);
  }
  if (face > -Infinity) front += Math.max(0, room);
  // 바깥을 깎지 않는 프로그램(안지름만)은 봉의 굵기를 알 데가 없다
  if (!outside) outer += Math.max(2 * mm, 0.2 * outer);
  if (inner >= outer) inner = 0;
  return { outer, inner, back: low - Math.max(5 * mm, 0.1 * (front - low)), front };
}

/** 이동마다 한 바퀴에 나아가는 거리. 분당 이송인데 회전수를 모르면 그 값에 음수 부호를 붙여(회전수가 같다고 보고 견주기만 한다), 이송을 모르면 0 */
export function turnFeeds(m: Pick<NcMoves, 'count' | 'kind' | 'feed' | 'spindle' | 'flags'>): Float32Array {
  const out = new Float32Array(m.count);
  for (let i = 0; i < m.count; i++) {
    const f = m.feed[i]!;
    if (m.kind[i] === MOVE_RAPID || !(f > 0) || m.flags[i]! & (FLAG_MACHINE_EST | FLAG_INVERSE_TIME)) continue;
    out[i] = m.flags[i]! & FLAG_PER_REV ? f : m.spindle[i] ? f / Math.abs(m.spindle[i]!) : -f;
  }
  return out;
}

/** 619차: 이동마다의 주속 일정(model.ts css — 없으면 0)과 그 최고 회전수(적지 않았으면 0), 회전수 */
export function turnSpins(p: { css?: readonly number[]; moves: Pick<NcMoves, 'count' | 'modal' | 'spindle'> }): Record<'spin' | 'css' | 'cap', Float32Array> {
  const { moves: m, css: log = [] } = p;
  const out = { spin: new Float32Array(m.count), css: new Float32Array(m.count), cap: new Float32Array(m.count) };
  let k = 0;
  for (let i = 0; i < m.count; i++) {
    while (k + 3 < log.length && log[k + 3]! <= i) k += 3;
    out.spin[i] = Math.abs(m.spindle[i]!);
    if (m.modal[i]! & MODAL_CSS && m.spindle[i] && log.length) [out.css[i], out.cap[i]] = [log[k + 1]!, log[k + 2]!];
  }
  return out;
}

/** 가공이 바뀌는 이동과 그 이름(사이클의 G 코드): 공구가 바뀌거나 사이클이 바뀌는 데 */
export function turnJobs(p: TurnProgram, lineAt: (i: number) => string): { at: Int32Array; code: string[] } {
  const { moves: m } = p;
  const at: number[] = [];
  const code: string[] = [];
  let [tool, now, line] = [NaN, '', -1];
  const known = new Map<number, string>();
  for (let i = 0; i < m.count; i++) {
    const cycle = !!(m.flags[i]! & FLAG_CYCLE);
    let c = m.tool[i] === tool ? now : '';
    if (!cycle) {
      // 사이클 사이의 급속은 그 사이클의 것으로 본다
      if (m.kind[i] !== MOVE_RAPID) c = '';
    } else if (m.line[i] !== line) {
      line = m.line[i]!;
      if (!known.has(line)) known.set(line, codeOf(lineAt(line)));
      // 좌표만 적은 줄은 앞의 사이클을 이어 받는다
      c = known.get(line)! || now;
      // 다듬질(G70)은 윤곽의 줄들을 먼저 따라간 뒤 물러난다: 앞의 줄들이 그것이다
      if (c === 'G70' && at.length && m.tool[i] === tool) code[code.length - 1] = now = c;
    }
    if (m.tool[i] !== tool || c !== now) {
      if (m.tool[i] !== tool || m.kind[i] !== MOVE_RAPID || cycle) {
        at.push(i);
        code.push(c);
        [tool, now] = [m.tool[i]!, c];
      }
    }
  }
  return { at: Int32Array.from(at), code };
}

/** 그 줄이 부르는 선반 사이클(G71 · G90 · CYCLE95 …). 없으면 빈 글 */
function codeOf(text: string): string {
  const t = text.replace(/\([^()]*\)/g, ' ').replace(/;.*/, '');
  const m = /\bCYCLE\d+\b/i.exec(t) ?? /(?:^|[^A-Z0-9.])G\s*0*(7[0-9]|8[1-9]|9[0-4])(?![\d.])/i.exec(t);
  return m ? (m[1] ? `G${m[1]}` : m[0].toUpperCase()) : '';
}

/**
 * 보정(G41 · G42)을 켠 이동의 노즈 중심 경로. 노즈 반지름이 0인 공구는 적힌 길이 곧 날 끝의 길이라 없다.
 * warnings = 요소가 노즈보다 짧아 길이 어긋난 자리 등(컨트롤러는 거기서 멈추기도 한다)
 * 들어가기의 시작과 나오기의 끝은 보정이 없는 자리(적힌 자리가 가상의 날 끝)이므로, 거기서도 노즈의 중심으로 옮겨 앞뒤와 잇는다
 */
export function turnComp(p: TurnProgram, rows: readonly TurnToolRow[], tol: number, lineText?: (line: number) => string): { at: Int32Array; seg: Float64Array; warnings: string[] } | null {
  const { moves: m } = p;
  const tools = new Map(rows.map((r) => [r.number, r.tool]));
  const runs = (p.compRuns ?? []).flatMap((run) => {
    const t = tools.get(m.tool[run.first] ?? NaN);
    // 방향 9 = 노즈의 중심 그대로
    return run.plane === 1 && t?.kind === 'turn' && t.r > 0 ? [{ ...run, radius: t.r, orientation: 9 }] : [];
  });
  if (!runs.length) return null;
  const path = ncCompPath({ ...p, compRuns: runs, lathe: true } as unknown as NcProgram, lineText ? { lineText } : {});
  const segs: number[][] = Array.from({ length: m.count });
  const pts = path.points;
  /** 보정이 없는 자리의 노즈 중심 */
  const rest = (i: number, at: 0 | 1): [number, number] => {
    const t = tools.get(m.tool[i]!)!;
    const [tz, tx] = LATHE_TIP[t.tip] ?? LATHE_TIP[4]!;
    return [m.points[(i + at) * 3 + 2]! - tz * t.r, m.points[(i + at) * 3]! - tx * t.r];
  };
  const starts = new Set(runs.map((r) => r.first));
  const ends = new Set(runs.map((r) => r.end));
  const moves: SimMoves = { count: path.count, kind: path.kind.map((k) => (k ? MOVE_ARC : 1)), points: new Float64Array(6), tool: new Int32Array(1), flags: new Uint16Array(1), arc: Int32Array.of(0), arcCenter: path.center, arcPlane: path.plane, arcSweep: path.sweep };
  let last = -1;
  for (let k = 0; k < path.count; k++) {
    const i = path.move[k]!;
    const list = (segs[i] ??= []);
    const one: SimMoves = { ...moves, count: 1, kind: moves.kind.subarray(k, k + 1), points: pts.subarray(k * 6, k * 6 + 6), arcCenter: path.center.subarray(k * 3, k * 3 + 3), arcPlane: path.plane.subarray(k, k + 1), arcSweep: path.sweep.subarray(k, k + 1) };
    eachChord(one, 0, 1, tol, (ax, _ay, az, bx, _by, bz) => void list.push(az, ax, bz, bx));
    if (i !== last && starts.has(i) && !ends.has(i)) [list[0], list[1]] = rest(i, 0);
    last = i;
  }
  for (const i of ends) {
    const list = segs[i];
    // 구간이 바로 이어지면 나오기가 없다
    if (list?.length && !starts.has(i)) [list[list.length - 2], list[list.length - 1]] = rest(i, 1);
  }
  const at = new Int32Array(m.count + 1);
  let n = 0;
  for (let i = 0; i < m.count; i++) {
    at[i] = n;
    n += (segs[i]?.length ?? 0) / 4;
  }
  at[m.count] = n;
  const seg = new Float64Array(n * 4);
  let o = 0;
  for (const s of segs)
    if (s)
      for (const v of s) seg[o++] = v;
  return { at, seg, warnings: path.warnings };
}
