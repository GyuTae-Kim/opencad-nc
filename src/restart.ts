/**
 * 616차: 멈춘 줄부터 다시 돌리는 프로그램을 짓는다(순수 셈 — 화면은 src/app/restart-ui.ts).
 *
 * 지은 파일 = 처음 파일의 머리(%, 프로그램 번호, 주석) + **되살리는 줄**(상태와 접근) + 고른 줄부터 끝까지 처음 바이트 그대로.
 *
 * **상태는 해석기의 표가 아니라 글에서 모은다**(readState). 앞줄의 낱말을 하나하나 보고, 뜻을 아는 것만으로 된 줄만 지난다. 모르는 낱말 · 변수 · 되풀이 · 찾지 못한 부프로그램이 하나라도 있으면
 * 그 뒤의 상태는 확실하지 않으므로 짓지 않고 까닭을 돌려준다. 해석기는 모르는 코드를 건너뛰고 읽으므로 해석기의 상태만 믿으면 말없이 틀린다.
 *
 * **지은 뒤에 다시 읽어 견준다**(sameAfter). 글에서 모은 상태와 해석기의 상태가 다르거나 되살리는 줄이 모자라면, 고른 줄 뒤의 이동이 처음 파일과 달라진다. 하나라도 다르면 짓지 않은 것으로 한다.
 *
 * **접근**: 공구를 기계 끝까지 올린 채 공구를 바꾸고 시작점의 위로 옮긴 다음, 길이 보정을 켜고 이 공구가 이 프로그램에서 가는 가장 높은 데로 곧장 내려온다.
 * 거기서 깎는 이송이 시작하는 가장 높은 데까지만 급속이고 그 밑은 이송이다. 시작점은 앞줄까지 돌렸다면 공구가 있던 자리라, 그 바로 위에는 남은 소재가 없다(3축).
 *
 * **뜻을 모르는 M 코드**(617차 — 칩 컨베이어 · 문 · 에어 · 팔레트처럼 기계 제작사가 정한 것)는 짐작하지 않고 모아 돌려준다(asks). 사용자가 「위치와 상태를 바꾸지 않음」으로 표시한 것(known)만 지나고,
 * 무엇을 그렇게 보았는지 지은 파일의 주석에 적는다(took). 컨트롤러의 설명서가 길 · 상태 · 차례를 바꾸는 코드로 적은 것(CONTROL)은 표시로 지날 수 없다.
 *
 * 짓지 않는 것: 선반(X와 Z 가운데 어느 것부터 가야 하는지가 바깥지름과 안지름에서 다르고, 노즈 보정과 사이클이 거의 모든 줄에 걸쳐 있다), 회전축을 쓰는 프로그램, 여러 파일을 이은 작업.
 *
 * 일의 양: 앞줄의 수에 비례한다(부프로그램은 부를 때마다 그 줄 수만큼). 화면이 멈추지 않게 STEP줄마다 쉰다(yield).
 */
import { editBase, type EditBase } from './edit';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_MACHINE, FLAG_MACHINE_EST, FLAG_PER_REV, FLAG_START_EST, FLAG_TOOL_LENGTH, MOVE_ARC, MOVE_RAPID, type NcBentArcs, type NcCompRun, type NcDialect } from './model';
import { sliceComp } from './comp';
import { sourceLine, type NcSource } from './text';

/** 짓지 못하는 까닭이나 조심할 것 하나(line = 그 까닭이 있는 줄, 없으면 -1) */
export interface Why {
  text: string;
  line: number;
}

/** 해석한 이동(protocol.ts NcPayload의 것 그대로) */
interface RestartMoves {
  count: number;
  kind: Uint8Array;
  points: Float64Array;
  line: Uint32Array;
  tool: Int32Array;
  feed: Float32Array;
  spindle: Float32Array;
  flags: Uint16Array;
  wcs: Uint8Array;
  modal: Uint16Array;
  hNum: Int16Array;
  dNum: Int16Array;
  arc: Int32Array;
}
export interface RestartDoc {
  kind: 'gcode' | 'heidenhain';
  dialect: NcDialect;
  units: 'mm' | 'inch';
  lathe?: boolean;
  moves: RestartMoves;
  arcs: { center: Float64Array; plane: Uint8Array; sweep: Float64Array };
  tools: readonly { number: number; name?: string }[];
  source: NcSource;
  notices?: readonly { kind: string; whole?: boolean }[];
}

/** 되살리는 줄 하나와 까닭(화면의 글). 처음 파일에서 베낀 머리는 넣지 않는다 */
interface HeadLine {
  text: string;
  why: string;
}
/** 되살린 상태의 표 한 줄: 이름, 값(파일의 글), 그 값을 적은 줄(적지 않았으면 -1) */
interface StateRow {
  name: string;
  value: string;
  line: number;
}
/** 617차: 뜻을 모르는 M 코드 하나와, 처음 나온 줄 · 돌린 수(부프로그램은 부를 때마다) */
export interface Foreign {
  code: string;
  line: number;
  count: number;
}
export interface Restart {
  bytes: Uint8Array<ArrayBuffer>;
  /** 고른 줄(처음 파일)과, 지은 파일에서 그 줄의 번호 */
  line: number;
  at: number;
  head: HeadLine[];
  rows: StateRow[];
  notes: Why[];
  /** 사용자가 바꾸지 않는다고 표시해 지난 M 코드(더한 줄에는 없다) */
  took: Foreign[];
  /** 처음 파일에서 고른 줄 뒤의 첫 이동 */
  move: number;
  /** 공구를 바꾸고 시작한다: 처음 자리를 견주지 않는 축(4 = Z — 앞 공구로 있던 높이, 7 = 모두 — 공구를 올리는 줄이 없음) */
  loose: number;
}
/** asks = 고른 줄 앞에 있는, 뜻을 모르는 M 코드(표시하면 지날 수 있다). near = 고른 줄 앞뒤의 가장 가까운 좋은 줄, spare = 그것이 지어지지 않을 때 다음으로 볼 줄들(앞의 것 · 뒤의 것, 가까운 것부터 — near의 것도 든다) */
export type RestartResult = ({ ok: true; made: Restart } | { ok: false; whys: Why[]; asks: Foreign[] }) & { near: number[]; spare: [number[], number[]] };

const STEP = 4000;
/** 부르기의 깊이와, 부른 줄까지 모두 센 줄 수의 한도(끝없이 부르는 글) */
const DEEP = 10;
/** 앞뒤에서 들고 있는 좋은 줄의 수 */
const SPARE = 8;
const MOST = 20_000_000;
const EPS = 1e-6;
/** 모든 이송이 시작점보다 낮거나 같은 높이에서만 있으면(정면 가공), 이만큼(mm) 위에서부터 이송으로 내려간다 */
const NEAR = 5;
/** 이름으로 부르는 공구에 해석기가 붙이는 번호의 처음(siemens.ts · heidenhain.ts) */
const NAMED = 100000;

// ───────────────────────── 앞줄의 상태 ─────────────────────────

interface Said {
  text: string;
  line: number;
}
interface State {
  units: Said | null;
  plane: Said | null;
  abs: Said | null;
  per: Said | null;
  back: Said | null;
  wcs: Said | null;
  /** 마지막으로 움직일 때의 작업 좌표계: 시작점의 좌표는 이것으로 적혀 있다(그 뒤에 좌표계만 바꾼 줄이 있을 수 있다) */
  placed: Said | null;
  tool: Said | null;
  /** 바꿀 자리에 미리 불러 둔 공구 */
  staged: Said | null;
  /** 공구를 바꾼 뒤 아직 Z로 움직이지 않음: 시작점의 높이와 길이 보정은 앞 공구의 것이라, 그것으로 내려가면 부딪힌다 */
  unmoved: boolean;
  /** M6으로 바꾸는 프로그램인가 */
  change: Said | null;
  length: Said | null;
  /** Sinumerik: 공구를 바꾸기 앞에 마지막으로 적은 D. 바꾼 뒤 D를 적지 않으면 어느 것이 켜지는지는 기계의 설정에 달려 있어, 같은 차례를 되풀이한다 */
  prior: Said | null;
  speed: Said | null;
  spin: Said | null;
  cool: Map<string, Said>;
  feed: Said | null;
  motion: number;
  /** 작업 좌표로 적은 축(1 X, 2 Y, 4 Z) */
  known: number;
  /** 정밀 제어 · 모서리 다루기처럼 줄째로 되살리는 것(갈래 → 줄) */
  modes: Map<string, Said>;
  /** 원 중심(Heidenhain CC) */
  pole: Said | null;
  /** 공구를 기계 좌표로 올린 줄(그 글 그대로) */
  lift: Said | null;
  // ── 이 자리에서 시작할 수 없게 하는 것(꺼지면 풀린다) ──
  comp: number;
  cycle: number;
  frame: number;
  /** 628차: Heidenhain에서 켜진 틀 — 원점 이동의 축(X · Y · Z)과 사이클 번호(8 · 10 · 11 · 26) → 그 줄. 하나씩 끄므로 따로 센다 */
  frames: Map<string, number>;
  /** 탭 준비(Fanuc M29, 회전수와 함께 적은 다른 M 코드)를 적은 줄. 탭 사이클을 끌 때까지 */
  rigid: number;
  /** 뜻을 모르는 M 코드(표시하지 않은 것 · 표시해서 지난 것) */
  asks: Map<string, Foreign>;
  took: Map<string, Foreign>;
  /** 뒤로 내내 확실하지 않음 */
  lost: Why | null;
}
const fresh = (): State => ({ units: null, plane: null, abs: null, per: null, back: null, wcs: null, placed: null, tool: null, staged: null, unmoved: false, change: null, length: null, prior: null, speed: null, spin: null, cool: new Map(), feed: null, motion: 0, known: 0, modes: new Map(), pole: null, lift: null, comp: -1, cycle: -1, frame: -1, frames: new Map(), rigid: -1, asks: new Map(), took: new Map(), lost: null });

const UNKNOWN = (code: string): string => `뜻을 모르는 「${code}」이(가) 있어 그 뒤의 상태를 확신할 수 없습니다.`;
const BUILT_IN = (code: string): string => `「${code}」은(는) 컨트롤러가 길이나 상태, 차례를 바꾸는 데 쓰는 코드라 그 뒤의 상태를 확신할 수 없습니다.`;
const VARS = '변수나 식, 조건이 있어 그 뒤의 상태를 확신할 수 없습니다.';
const ROTARY = '회전축을 쓰는 프로그램은 공구를 시작점으로 데려가는 길을 정할 수 없습니다.';
const NO_SUB = (name: string): string => `부프로그램 ${name}을(를) 이 파일에서 찾지 못해, 거기서 바뀌는 상태를 알 수 없습니다.`;
const SHIFTED = '원점이나 보정 값을 프로그램이 바꿔(G10 · G92), 컨트롤러에 지금 남아 있는 값을 알 수 없습니다.';
const REPEATS = '같은 줄을 되풀이하는 자리(REP · REPEAT)가 있어, 몇 번째에서 멈췄는지 정할 수 없습니다.';
const COMP = '반경 보정을 켠 동안입니다. 보정은 들어가는 이동에서만 켤 수 있어 가운데에서 다시 시작하면 길이 어긋납니다.';
const CYCLE = '고정 사이클을 켠 동안입니다. 사이클을 켠 줄의 값이 없으면 다음 구멍을 뚫지 못합니다.';
const FRAME = '좌표를 돌리거나 옮기거나 키운 동안입니다. 컨트롤러에 남은 값과 겹칠 수 있습니다.';
const OUTSIDE = '부프로그램 안이거나 주 프로그램이 끝난 뒤의 줄입니다. 주 프로그램에서 부른 줄이나 그 앞을 고르십시오.';
const MIDDLE = '여러 줄로 이어 적은 블록의 가운데입니다. 그 블록의 첫 줄을 고르십시오.';
const EARLY = '첫 이동보다 앞입니다. 처음부터 돌리십시오.';
const LATE = '이 줄 뒤에는 이동이 없습니다.';
const ARC_ON = '원호를 이어 적는 가운데입니다. 이 줄에는 G2 · G3이 없어 앞줄의 것을 물려받습니다.';
const CORNER = '앞줄과 이 줄 사이의 모서리를 다듬는 자리입니다.';
const PER_TIME = '이송을 이동마다의 시간(G93)으로 적는 동안이라, 내려갈 이송을 정할 수 없습니다.';
const MIXED = '앞에서 inch와 mm를 바꿔 적어 값을 확신할 수 없습니다.';
const SIDE = '공구가 Z가 아닌 축으로 서 있어(G18 · G19) 올라가고 내려가는 길을 정할 수 없습니다.';
const NO_PLACE = '공구를 바꾼 뒤 X · Y · Z 가운데 적지 않은 축은 앞 공구가 있던 자리에서 이어 깎는데, 프로그램에 공구를 기계 끝까지 올리는 줄(M91)이 없어 그 자리로 데려갈 수 없습니다.';
const NO_D = '공구를 바꾼 뒤 D를 적지 않는 프로그램입니다. 공구를 올리는 줄에 D0이 있어, 그 뒤에 어느 보정이 켜지는지는 기계의 설정에 달려 있습니다.';
const NO_LIFT = '프로그램에 공구를 기계 좌표로 올리는 줄(SUPA · G53 · G75)이 없어, 이 기계에서 안전하게 올리는 방법을 알 수 없습니다.';
const SKIP = '건너뛰기 표시(/)가 있는 줄이 상태를 바꿉니다. 기계의 건너뛰기 스위치를 알 수 없어 확신할 수 없습니다.';
const STOPPED = '깎는 높이에 있는데 주축이 멈춰 있습니다.';
const DZERO = '공구 길이 보정이 꺼진 채(D0) 깎는 높이에 있습니다.';
const NO_FEED = '이송(F)을 적은 줄이 없어 내려갈 이송을 정할 수 없습니다.';
const DIFFERS = '지은 파일을 다시 읽으니 이 줄의 이동이 처음 파일과 다릅니다. 되살리지 못한 상태가 있습니다.';
const NO_TOOL = '앞줄에 공구를 부르는 줄이 없습니다. 쓰던 공구가 꽂혀 있는지 확인하십시오.';
const SLOWEST = '시작점까지 이송으로 내려갑니다. 이 공구가 곧장 내려갈 때의 가장 느린 이송입니다.';
const HIGH = '공구가 기계의 끝에 있는지 화면에서 알 수 없어, 처음 줄 앞에서 공구를 올리고 시작하십시오.';

/** 주석을 뺀 글 */
export function bare(text: string, semicolon: boolean): string {
  let t = text;
  if (!semicolon) t = t.replace(/\([^()]*\)/g, ' ').replace(/\(.*$/, ' ');
  // 따옴표 안의 ;는 주석이 아니다(MSG("A;B"))
  const m = /^(?:[^;"]|"[^"]*")*/.exec(t);
  return (m ? m[0] : t).toUpperCase().trim();
}

const WORD = /\s*([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/y;
/** 모서리의 ,R · ,C와 그 값 */
const COMMA = /\s*,\s*([RC])\s*([-+]?(?:\d+\.?\d*|\.\d+))/y;
const SIE_WORD =
  /\s*(?:(SUPA|DIAMOF|TRAFOOF|CUT2D)\b|([XYZIJK])\s*=\s*(AC|IC)\s*\(\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*\)|T\s*=?\s*("[^"]*"|\d+)|(CR|AR|AP|RP|TURN|RND|RNDM|CHF|CHR|ADIS|ADISPOS|FAD)\s*=\s*([-+]?(?:\d+\.?\d*|\.\d+))|([A-Z])\s*=?\s*([-+]?(?:\d+\.?\d*|\.\d+))(?!\s*=))/y;
const HEI_WORD = /\s*(?:(R0|RL|RR)\b|(FMAX|FAUTO)\b|F\s*([-+]?(?:\d+\.?\d*|\.\d+))|M\s*(\d+)|(I?[XYZ]|I?PA|PR|IPR|DR|R)\s*([-+]?(?:\d+\.?\d*|\.\d+)|[-+])|([-+]?(?:\d+\.?\d*|\.\d+)))/y;

/**
 * 624차: `M98 P…`의 P와 L을 해석기(gcode.ts m98)처럼 [프로그램 번호, 되풀이]로. Fanuc은 앞자리가 되풀이다(P31000 = O1000을 세 번). LinuxCNC와, P 전체가 번호라고 고른 Haas는 나누지 않는다.
 * 그 번호의 O가 글에 있으면(has) 어디서나 그것이다
 */
export function callOf(d: Pick<RestartDoc, 'dialect' | 'notices'>, p: number, l: number | null, has: (n: number) => boolean): [number, number] {
  const whole = d.dialect === 'linuxcnc' || !!d.notices?.some((n) => n.kind === 'haas-calls' && n.whole);
  if (l !== null || p <= 9999 || whole || has(p)) return [p, l ?? 1];
  return [p % 10000, Math.floor(p / 10000)];
}

/** 한 줄의 상태를 s에 더한다. 부르는 부프로그램이 있으면 그 이름을 돌려준다 */
interface Reader {
  read(text: string, line: number, s: State): { call?: string; times?: number; end?: boolean } | null;
  /** 부르는 이름이 시작하는 줄(없으면 -1) */
  sub(name: string): number;
  /** 부프로그램이 끝나는 줄인가 */
  ret(text: string): boolean;
}

/**
 * 642차: 원호의 중심(I · J · K)을 재는 법인가 — `G91.1` 원호의 시작점에서, `G90.1` 원점에서. CAM이 LinuxCNC와 Mach3의 파일 머리에 늘 적는다. 켜 둔 것이라 되살리는 줄에도 적는다.
 * 뜻이 있는 컨트롤러에서만 지난다: LinuxCNC와 Mach3은 둘 다, GRBL은 `G91.1`만 받는다. 컨트롤러를 가리지 못한 파일(iso)은 축을 적지 않은 줄에서만 지난다: 그 CAM 파일이 대개 이렇게 읽히는데,
 * 이 두 코드는 축과 함께 적지 않으므로 축이 있으면 다른 뜻으로 쓴 것일 수 있다
 */
const centers = (kind: NcDialect, n: number, axes: boolean): boolean => (n === 91.1 || (n === 90.1 && kind !== 'grbl')) && (kind === 'linuxcnc' || kind === 'mach3' || kind === 'grbl' || (kind === 'iso' && !axes));
/** IsoReader가 뜻을 아는 M 코드 */
const ISO_M: ReadonlySet<number> = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 19, 30, 97, 98, 99]);
const lose = (s: State, text: string, line: number): null => {
  s.lost ??= { text, line };
  return null;
};

/**
 * 617차: 컨트롤러의 설명서가 길 · 상태 · 차례를 바꾸는 코드로 적은 M 코드인가(기계 제작사가 정하는 것이 아니다).
 * Fanuc 계열 M96 ~ M98 · M198(매크로 끼어들기 · 부르기), LinuxCNC M61(쥔 공구의 번호) · M70 ~ M73(켜 둔 상태를 담고 되돌림), Mach3 M47(처음부터 되풀이), Sinumerik M70(주축을 축으로),
 * Heidenhain M89부터(M103 내려가는 이송 · M128 공구 끝점 제어 · M136 회전당 이송 · M140 물러나기 …)
 */
function control(kind: NcDialect, n: number): boolean {
  if (kind === 'heidenhain') return n >= 89 && n < 200;
  if (kind === 'siemens') return n === 70;
  return (n >= 96 && n <= 98) || n === 198 || (kind === 'linuxcnc' && (n === 61 || (n >= 70 && n <= 73))) || (kind === 'mach3' && n === 47);
}
/** 뜻을 모르는 M 코드를 적어 둔다: 사용자가 바꾸지 않는다고 표시했으면(known) 지나고, 아니면 묻는다. 컨트롤러의 것이면 거짓 */
function foreign(s: State, kind: NcDialect, known: ReadonlySet<string>, n: number, line: number): boolean {
  const code = `M${n}`;
  if (control(kind, n)) {
    lose(s, BUILT_IN(code), line);
    return false;
  }
  const list = known.has(code) ? s.took : s.asks;
  const was = list.get(code);
  if (was) was.count++;
  else list.set(code, { code, line, count: 1 });
  return true;
}

/** 이 줄이 작업 좌표로 적은 축들 */
function place(s: State, has: (axis: string) => boolean): void {
  let bits = 0;
  if (has('X')) bits |= 1;
  if (has('Y')) bits |= 2;
  if (has('Z')) bits |= 4;
  if (!bits) return;
  s.known |= bits;
  s.placed = s.wcs;
  if (bits & 4) s.unmoved = false;
}

/** Fanuc 계열 · LinuxCNC · GRBL · Mach3 */
class IsoReader implements Reader {
  private index: Map<string, number> | null = null;
  constructor(
    private readonly d: RestartDoc,
    private readonly known: ReadonlySet<string>,
    private readonly src: NcSource = d.source,
    private readonly dialect: NcDialect = d.dialect,
  ) {}

  /** 이 줄의 M 코드가 탭 준비인가: 바로 뒤에 탭 사이클(G84 · G74)이 온다. 그 사이에서 시작하면 준비 없이 탭을 낸다 */
  private taps(line: number): boolean {
    for (let i = line; i < Math.min(this.src.lineCount, line + 4); i++) if (/G\s*0*(?:84(?:\.[23])?|74)(?![\d.])/.test(bare(sourceLine(this.src, i), false))) return true;
    return false;
  }

  sub(name: string): number {
    if (!this.index) {
      this.index = new Map();
      for (let i = 0; i < this.src.lineCount; i++) {
        const m = /^\s*(?:\/\d?\s*)?([ON])\s*0*(\d+)/i.exec(sourceLine(this.src, i));
        if (m && !this.index.has(m[1]!.toUpperCase() + m[2])) this.index.set(m[1]!.toUpperCase() + m[2], i);
      }
    }
    return this.index.get(name) ?? -1;
  }
  ret(text: string): boolean {
    return /^(?:N\d+\s*)?M0?99$/.test(text);
  }

  read(text: string, line: number, s: State): ReturnType<Reader['read']> {
    let t = text;
    if (!t || t === '%') return null;
    const skip = t[0] === '/';
    if (skip) t = t.replace(/^\/\d?/, '');
    if (/[#[\]=<>]|\bIF\b|\bGOTO\b|\bWHILE\b|\bDO\s*\d|\bEND\s*\d/.test(t) || /^(?:N\d+\s*)?O\s*(?:\d+|<)\s*[A-Z]/.test(t)) return lose(s, VARS, line);
    const g: string[] = [];
    const m: number[] = [];
    const w = new Map<string, string>();
    let at = 0;
    while (at < t.length) {
      if (/^\s*$/.test(t.slice(at))) break;
      COMMA.lastIndex = at;
      const comma = COMMA.exec(t);
      if (comma) {
        w.set(`,${comma[1]}`, comma[2]!);
        at = COMMA.lastIndex;
        continue;
      }
      WORD.lastIndex = at;
      const q = WORD.exec(t);
      if (!q) return lose(s, UNKNOWN(t.slice(at).trim().split(/\s/)[0]!), line);
      at = WORD.lastIndex;
      if (q[1] === 'G') g.push(String(Number(q[2])));
      else if (q[1] === 'M') m.push(Number(q[2]));
      else w.set(q[1]!, q[2]!);
    }
    if (skip && !(g.length === 0 && m.every((x) => x < 2 || (!ISO_M.has(x) && !control(this.dialect, x))) && [...w.keys()].every((k) => k === 'N'))) return lose(s, SKIP, line);
    // 매크로를 부르는 줄의 A · B · C는 인수다
    if (g.some((c) => c === '65' || c === '66' || c === '66.1')) return lose(s, VARS, line);
    if (['A', 'B', 'C'].some((k) => w.has(k))) return lose(s, ROTARY, line);
    for (const k of ['U', 'V', 'W', 'E']) if (w.has(k) && !(k === 'E' && g.includes('187'))) return lose(s, UNKNOWN(k + w.get(k)!), line);
    const say = (x: string): Said => ({ text: x, line });
    const axes = ['X', 'Y', 'Z'].some((k) => w.has(k));
    let machine = false;
    let tapped = false;
    for (const c of g) {
      const n = Number(c);
      if (n <= 3 && Number.isInteger(n)) {
        s.motion = n;
        if (s.cycle >= 0) s.rigid = -1;
        s.cycle = -1;
      } else if (n === 4 || n === 9) tapped ||= n === 4;
      else if (n >= 17 && n <= 19) s.plane = say(`G${c}`);
      else if (n === 20 || n === 21) {
        if (s.units && s.units.text !== `G${c}`) return lose(s, MIXED, line);
        s.units ??= say(`G${c}`);
      } else if (n === 28 || n === 30 || n === 53) machine = true;
      else if (n === 40) s.comp = -1;
      else if (n === 41 || n === 42) s.comp = line;
      else if (n === 43 || n === 44) s.length = say(`G${c}`);
      else if (n === 49) s.length = null;
      else if (n === 50 || n === 69 || n === 15) s.frame = -1;
      else if (n === 51 || n === 68 || n === 16) s.frame = line;
      else if (n === 52) s.frame = ['X', 'Y', 'Z'].every((k) => !w.has(k) || Number(w.get(k)) === 0) ? -1 : line;
      else if (n === 10 || (n >= 92 && n < 93)) return lose(s, SHIFTED, line);
      else if (n >= 54 && n <= 59) s.wcs = say(`G${c}${n === 54.1 && w.has('P') ? ` P${w.get('P')}` : ''}`);
      else if (n === 154 && this.dialect === 'haas' && w.has('P')) s.wcs = say(`G154 P${w.get('P')}`);
      else if (n === 61 || n === 64 || n === 61.1) s.modes.set('G61', say(`G${c}${n === 64 && w.has('P') ? ` P${w.get('P')}` : ''}${n === 64 && w.has('Q') ? ` Q${w.get('Q')}` : ''}`));
      else if ((n === 5.1 || n === 8 || n === 187 || (n === 5 && w.has('P'))) && !axes) s.modes.set(`G${c}`, say(text.replace(/^(?:\/\d?)?\s*(?:N\d+\s*)?/, '')));
      else if (n === 80) s.cycle = s.rigid = -1;
      else if (n === 73 || n === 74 || n === 76 || (n >= 81 && n <= 89)) s.cycle = line;
      else if (n === 90 || n === 91) s.abs = say(`G${c}`);
      else if (centers(this.dialect, n, axes)) s.modes.set('center', say(`G${c}`));
      else if (n === 93 || n === 94 || n === 95) s.per = say(`G${c}`);
      else if (n === 98 || n === 99) s.back = say(`G${c}`);
      else return lose(s, UNKNOWN(`G${c}`), line);
    }
    let call: string | undefined;
    let times = 1;
    let end = false;
    let change = false;
    for (const n of m) {
      if (n === 0 || n === 1 || n === 99 || n === 19) continue;
      if (n === 2 || n === 30) end = true;
      else if (n >= 3 && n <= 5) s.spin = say(`M${n}`);
      else if (n === 6) change = true;
      else if (n === 7 || n === 8) s.cool.set(`M${n}`, say(`M${n}`));
      else if (n === 9) s.cool.clear();
      else if ((n === 98 || n === 97) && w.has('P')) {
        const p = Math.round(Number(w.get('P')));
        const l = w.has('L') ? Math.max(1, Number(w.get('L'))) : null;
        const [to, reps] = n === 98 ? callOf(this.d, p, l, (o) => this.sub(`O${o}`) >= 0) : [p, l ?? 1];
        times = reps;
        call = (n === 98 ? 'O' : 'N') + to;
      } else if (n === 29 && (this.dialect === 'fanuc' || this.dialect === 'iso') && this.taps(line)) s.rigid = line;
      else {
        if (!foreign(s, this.dialect, this.known, n, line)) return null;
        // 다른 번호로 정한 기계(M135 S500 등): 표시했더라도 그 뒤의 탭 사이클까지는 시작하지 않는다
        if (w.has('S') && this.taps(line)) s.rigid = line;
      }
    }
    if (w.has('S')) s.speed = say(`S${w.get('S')}`);
    if (w.has('F') && !tapped) s.feed = say(`F${w.get('F')}`);
    if (w.has('T')) {
      s.staged = say(`T${w.get('T')}`);
      if (!s.change && !change) [s.tool, s.unmoved] = [s.staged, true];
    }
    if (change) {
      s.change = say('M6');
      if (s.staged?.text !== s.tool?.text) s.spin = null;
      if (s.staged) s.tool = s.staged;
      s.unmoved = true;
    }
    if (!machine && !tapped && s.frame !== line) place(s, (k) => w.has(k));
    if (w.has('H') && s.length) s.length = Number(w.get('H')) === 0 ? null : say(`${s.length.text.split(' ')[0]} H${w.get('H')}`);
    // 공구만 올리는 줄: 기계 좌표로 Z만
    if (machine && w.has('Z') && !w.has('X') && !w.has('Y')) s.lift = say(g.includes('53') ? `G53 Z${w.get('Z')}` : `G28 Z0.`);
    // 모서리는 다음 이동과 함께 다듬는다: 그 사이의 M 코드만 있는 줄은 아직 모서리의 가운데다
    if (w.has(',R') || w.has(',C')) s.modes.set('corner', say(''));
    else if (axes) s.modes.delete('corner');
    return { ...(call ? { call, times } : {}), end };
  }
}

const SIE_MODES = /^(?:FFWON|FFWOF|SOFT|BRISK|DRIVE|SOFTA|COMPON|COMPOF|COMPCURV|COMPCAD|COMPSURF|CFC|CFTCP|CFIN|CDON|CDOF|CDOF2|ORIAXES|G60|G9|G64|G641|G642|G643|G644|G645|G601|G602|G603|DYNNORM|DYNPOS|DYNROUGH|DYNSEMIFIN|DYNFINISH|ADIS=[\d.]+|ADISPOS=[\d.]+|STOPRE|\s)+$/;
const SIE_FAMILY: readonly [RegExp, string][] = [
  [/FFWO/, 'FFW'],
  [/SOFT|BRISK|DRIVE/, 'SOFT'],
  [/COMP/, 'COMP'],
  [/CFC|CFTCP|CFIN/, 'CF'],
  [/CDO/, 'CD'],
  [/G60|G64|G9/, 'G64'],
  [/DYN/, 'DYN'],
];

/**
 * Sinumerik에서 공구를 바꾸면 어느 D가 켜지는지는 기계의 설정에 달려 있다(정해 둔 것이거나, 앞의 것 그대로). 앞에 적은 D가 있으면 그 차례를 되풀이하면 되지만, 한 번도 적지 않은 프로그램에서
 * 되살리는 줄이 D0으로 올리면(zero) 길이 보정이 꺼진 채 내려갈 수 있다
 */
function unsureD(src: NcSource, line: number, s: State, zero: boolean): boolean {
  if (!zero || s.length || s.prior) return false;
  for (let i = line; i < Math.min(src.lineCount, line + STEP); i++) {
    const t = bareWord(bare(sourceLine(src, i), true));
    if (/(?:^|[^A-Z])D\s*=?\s*[1-9]/.test(t)) return false;
    if (AXIS_OR_CALL.test(t)) return true;
  }
  return true;
}

const D_ZERO = /(?:^|[^A-Z])D\s*=?\s*0(?!\d)/;

/** Sinumerik */
class SieReader implements Reader {
  private index: Map<string, number> | null = null;
  constructor(
    private readonly src: NcSource,
    private readonly known: ReadonlySet<string>,
  ) {}
  sub(name: string): number {
    if (!this.index) {
      this.index = new Map();
      for (let i = 0; i < this.src.lineCount; i++) {
        const m = /^\s*(?:%_N_([A-Z0-9_]+)_SPF|PROC\s+([A-Z0-9_]+))/i.exec(sourceLine(this.src, i));
        if (m) this.index.set((m[1] ?? m[2]!).toUpperCase(), i);
      }
    }
    return this.index.get(name) ?? -1;
  }
  ret(text: string): boolean {
    return /^(?:N\d+\s*)?(?:M17|RET|M0?2|M30)$/.test(text) || /^%_N_/.test(text);
  }

  read(text: string, line: number, s: State): ReturnType<Reader['read']> {
    let t = text;
    if (!t || t[0] === '%') return null;
    const skip = t[0] === '/';
    t = t.replace(/^\/\d?\s*/, '').replace(/^N\d+\s*/, '');
    const say = (x: string): Said => ({ text: x, line });
    if (/^(?:MSG\s*\(|WORKPIECE\s*\(|STOPRE\b|DEF\b)/.test(t)) return /^DEF\b/.test(t) ? lose(s, VARS, line) : null;
    if (SIE_MODES.test(t)) {
      if (skip) return lose(s, SKIP, line);
      const f = SIE_FAMILY.find(([re]) => re.test(t));
      if (f) s.modes.set(f[1], say(t));
      return null;
    }
    if (/^CYCLE832\s*\(/.test(t)) {
      s.modes.set('CYCLE832', say(t));
      return null;
    }
    if (/^MCALL\s*$/.test(t)) {
      s.cycle = -1;
      return null;
    }
    if (/^MCALL\b/.test(t)) {
      s.cycle = line;
      return null;
    }
    // 628차: 그 자리에서 한 번 도는 사이클은 상태를 남기지 않는다(기준면 위 RTP에서 끝난다)
    if (/^(?:CYCLE8[1-9]|CYCLE840|CYCLE801|HOLES[12]|POCKET[1-4]|SLOT[12]|LONGHOLE|CYCLE7[1267]|CYCLE90)\s*\(/.test(t)) return null;
    if (/^(?:TRANS|ROT|SCALE|MIRROR)\s*$/.test(t)) {
      s.frame = -1;
      return null;
    }
    if (/^(?:A?TRANS|A?ROT|A?SCALE|A?MIRROR|A?ROTS)\b/.test(t)) {
      s.frame = line;
      return null;
    }
    if (/^(?:REPEATB?)\b/.test(t)) return lose(s, REPEATS, line);
    if (/^(?:IF|ELSE|ENDIF|FOR|ENDFOR|WHILE|ENDWHILE|LOOP|ENDLOOP|GOTO[FBCS]?|UNTIL|CASE|R\d+\s*=|\$)/.test(t)) return lose(s, VARS, line);
    const sub = /^(?:L(\d+)|(?![GMSTFDHXYZ]\d)([A-Z_][A-Z0-9_]{2,}))(?:\s+P\s*=?\s*(\d+))?$/.exec(t);
    if (sub && !/^(?:SUPA|DIAMOF|DIAMON|CIP|AMIRROR|TRAFOOF|CUT2D)$/.test(t)) return { call: sub[1] ? `L${sub[1]}` : sub[2]!, times: Number(sub[3] ?? 1) };
    // 628차: 극좌표의 극. 앞 자리에서 재는 G110 · G112는 그 자리를 모르면 다시 적을 수 없다
    if (/^G111(?:\s+[XY]\s*[-+]?(?:\d+\.?\d*|\.\d+))*$/.test(t)) {
      s.pole = say(t);
      return null;
    }
    const g: number[] = [];
    const m: number[] = [];
    const w = new Map<string, string>();
    let supa = false;
    let at = 0;
    let round = false;
    let polar = false;
    while (at < t.length && t.slice(at).trim()) {
      SIE_WORD.lastIndex = at;
      const q = SIE_WORD.exec(t);
      if (!q) return lose(s, UNKNOWN(t.slice(at).trim().split(/\s/)[0]!), line);
      at = SIE_WORD.lastIndex;
      if (q[1]) supa ||= q[1] === 'SUPA';
      else if (q[2]) w.set(q[2], `${q[3]}(${q[4]})`);
      else if (q[5]) w.set('T', q[5]);
      else if (q[6]) {
        round ||= /^(?:RND|CHF|CHR)$/.test(q[6]);
        polar ||= q[6] === 'AP' || q[6] === 'RP';
        if (q[6] === 'RNDM' && Number(q[7])) return lose(s, UNKNOWN('RNDM'), line);
      } else if (q[8] === 'G') g.push(Number(q[9]));
      else if (q[8] === 'M') m.push(Number(q[9]));
      else w.set(q[8]!, q[9]!);
    }
    if (skip && (g.length || w.size || m.some((x) => (x > 1 && x < 10) || x === 17 || x === 30 || control('siemens', x)))) return lose(s, SKIP, line);
    if (['A', 'B', 'C'].some((k) => w.has(k))) return lose(s, ROTARY, line);
    for (const k of w.keys()) if (!'XYZIJKRFSTDHNP'.includes(k)) return lose(s, UNKNOWN(k + w.get(k)!), line);
    let machine = supa;
    let dwell = false;
    for (const n of g) {
      if (n <= 3) {
        s.motion = n;
      } else if (n === 4) dwell = true;
      else if (n === 9) continue;
      else if (n >= 17 && n <= 19) s.plane = say(`G${n}`);
      else if (n === 70 || n === 71 || n === 700 || n === 710) {
        if (s.units && s.units.text !== `G${n}`) return lose(s, MIXED, line);
        s.units ??= say(`G${n}`);
      } else if (n === 53 || n === 153 || n === 74 || n === 75) machine = true;
      else if (n === 40) s.comp = -1;
      else if (n === 41 || n === 42) s.comp = line;
      else if ((n >= 54 && n <= 57) || (n >= 505 && n <= 599) || n === 500) s.wcs = say(`G${n}`);
      else if (n === 60 || n === 64 || (n >= 601 && n <= 603) || (n >= 641 && n <= 645)) s.modes.set('G64', say(/ADIS/.test(t) ? t : `G${n}`));
      else if (n === 90 || n === 91) s.abs = say(`G${n}`);
      else if (n >= 93 && n <= 95) s.per = say(`G${n}`);
      else if (n === 450 || n === 451) s.modes.set('G450', say(`G${n}`));
      else return lose(s, UNKNOWN(`G${n}`), line);
    }
    let end = false;
    let change = false;
    for (const n of m) {
      if (n === 0 || n === 1) continue;
      if (n === 2 || n === 30 || n === 17) end = true;
      else if (n >= 3 && n <= 5) s.spin = say(`M${n}`);
      else if (n === 6) change = true;
      else if (n === 7 || n === 8) s.cool.set(`M${n}`, say(`M${n}`));
      else if (n === 9) s.cool.clear();
      else if (!foreign(s, 'siemens', this.known, n, line)) return null;
    }
    if (dwell) return null;
    if (w.has('S')) s.speed = say(`S${w.get('S')}`);
    if (w.has('F')) s.feed = say(`F${w.get('F')}`);
    if (w.has('T')) {
      const v = w.get('T')!;
      s.staged = say(v[0] === '"' ? `T=${v}` : `T${v}`);
      if (!s.change && !change) [s.prior, s.tool, s.length, s.unmoved] = [s.length ?? s.prior, s.staged, null, true];
    }
    if (change) {
      s.change = say('M6');
      if (s.staged) [s.prior, s.tool, s.length] = [s.length ?? s.prior, s.staged, null];
      s.unmoved = true;
    }
    if (!machine) place(s, (k) => w.has(k) || (polar && k !== 'Z'));
    // SUPA … D0은 그 블록에서 보정까지 끈 것이라 뒤에도 꺼진 채다
    if (w.has('D')) s.length = say(`D${w.get('D')}`);
    if (machine && w.has('Z') && !w.has('X') && !w.has('Y') && !m.length && !w.has('T')) s.lift = say(t);
    if (round) s.modes.set('corner', say(''));
    else if (['X', 'Y', 'Z'].some((k) => w.has(k))) s.modes.delete('corner');
    return { end };
  }
}

/** Heidenhain 대화식. 잇는 줄(~)은 부르는 쪽이 합쳐 준다 */
class HeiReader implements Reader {
  private index: Map<string, number> | null = null;
  constructor(
    private readonly src: NcSource,
    private readonly known: ReadonlySet<string>,
  ) {}
  sub(name: string): number {
    if (!this.index) {
      this.index = new Map();
      for (let i = 0; i < this.src.lineCount; i++) {
        const m = /^\s*(?:\d+\s+)?LBL\s+(?:"([^"]+)"|(\d+))/i.exec(sourceLine(this.src, i));
        const key = m && (m[1]?.toUpperCase() ?? String(Number(m[2])));
        if (key && key !== '0' && !this.index.has(key)) this.index.set(key, i);
      }
    }
    return this.index.get(name) ?? -1;
  }
  ret(text: string): boolean {
    return /^(?:\d+\s+)?LBL\s+0\b/.test(text);
  }

  read(text: string, line: number, s: State): ReturnType<Reader['read']> {
    let t = text;
    const skip = t[0] === '/';
    t = t.replace(/^\/\s*/, '').replace(/^\d+\s*/, '');
    if (!t || t[0] === '*') return null;
    const say = (x: string): Said => ({ text: x, line });
    if (skip) return lose(s, SKIP, line);
    if (/^(?:BEGIN PGM|BLK FORM|TOOL DEF|LBL\b)/.test(t)) return null;
    if (/^END PGM/.test(t)) return { end: true };
    if (/^STOP(?:\s+M0?[01])?$/.test(t)) return null;
    const call = /^CALL\s+LBL\s+(?:"([^"]+)"|(\d+))(?:\s+REP\s*(\d+)?.*)?$/.exec(t);
    if (call) return /\bREP/.test(t) && Number(call[3] ?? 1) ? lose(s, REPEATS, line) : { call: call[1] ?? String(Number(call[2])), times: 1 };
    if (/^CALL\s+PGM/.test(t)) return lose(s, NO_SUB(t.replace(/^CALL\s+PGM\s*/, '')), line);
    if (/^(?:FN|Q[LRS]?\d+\s*=|DECLARE|IF\b)/.test(t) || (/[QL]\d+/.test(t) && !/^CYCL DEF/.test(t) && /[-+=\s](?:Q|QL|QR)\d+/.test(t))) return lose(s, VARS, line);
    if (/^PLANE\s+RESET/.test(t)) {
      s.frame = -1;
      return null;
    }
    if (/^PLANE\b/.test(t)) return lose(s, ROTARY, line);
    if (/^TOOL\s+CALL/.test(t)) {
      const q = /^TOOL\s+CALL(?:\s+(?:"[^"]*"|\d+(?:\.\d)?))?(?:\s+([XYZ])\b)?/.exec(t)!;
      if (/^TOOL\s+CALL\s+(?:"|\d)/.test(t)) {
        s.tool = say(t);
        s.unmoved = true;
        s.spin = null;
        s.speed = null;
        if (q[1]) s.plane = say(q[1]);
      }
      const v = /\bS\s*(\d+\.?\d*)/.exec(t);
      if (v) s.speed = say(`S${v[1]}`);
      const f = /\bF\s*(\d+\.?\d*)/.exec(t);
      if (f) s.feed = say(`F${f[1]}`);
      return null;
    }
    if (/^CYCL\s+DEF/.test(t)) {
      const n = /^CYCL\s+DEF\s+(\d+)(?:\.(\d))?/.exec(t);
      const num = n ? Number(n[1]) : -1;
      if (num === 247) s.wcs = say(t);
      else if (num === 32) {
        const was = s.modes.get('32');
        s.modes.set('32', n![2] === '0' ? say(t) : { text: `${was?.text ?? ''}\n${t}`, line: was?.line ?? line });
      } else if (num === 9) return null;
      else if (num === 7 || num === 8 || num === 10 || num === 11 || num === 26) {
        if (/#/.test(t)) return lose(s, SHIFTED, line);
        if (n![2] === '0') return null;
        const rest = t.replace(/^CYCL\s+DEF\s+\d+(?:\.\d)?\s*/, '');
        const set = (key: string, on: boolean): void => void (on ? s.frames.set(key, line) : s.frames.delete(key));
        // 628차: 원점 이동은 적은 축만 바뀐다. 전에는 7.0에서 모두 꺼진 것으로 보고, 돌리기 · 거울 · 배율은 한 번 나오면 꺼진 뒤에도 내내 켜진 것으로 봤다
        if (num === 7) {
          const axes = [...rest.matchAll(/(I?)([XYZ])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g)];
          if (!axes.length) return lose(s, UNKNOWN(t.slice(0, 20)), line);
          for (const [, inc, axis, v] of axes) set(axis!, Number(v) !== 0 || (!!inc && s.frames.has(axis!)));
        } else if (num === 8) set('8', /[XYZ]/.test(rest));
        else {
          const v = /(?:ROT|SCL)\s*([-+]?(?:\d+\.?\d*|\.\d+))$/.exec(rest);
          if (num === 26 || !v || /^IROT/.test(rest)) return lose(s, FRAME, line);
          set(String(num), Number(v[1]) !== (num === 10 ? 0 : 1));
        }
        s.frame = s.frames.size ? [...s.frames.values()].at(-1)! : -1;
      }
      else if (num >= 200 && num < 300) s.modes.set('cycle', say(t));
      else return lose(s, UNKNOWN(t.slice(0, 16)), line);
      return null;
    }
    // 628차: 자리의 무늬는 다시 적을 수 있다
    if (/^PATTERN\s+DEF\b/.test(t)) {
      s.modes.set('pattern', say(t));
      return null;
    }
    t = t.replace(/^CYCL\s+CALL\s+PAT\b/, 'L');
    // CYCL CALL M3처럼 부르면서 주축과 절삭유를 켜기도 한다
    t = t.replace(/^CYCL\s+CALL(?=\s*(?:M\d+\s*)*$)\s*/, '');
    if (!t) return null;
    if (/^CC\b/.test(t)) {
      const q = /^CC\s+X\s*([-+]?(?:\d+\.?\d*|\.\d+))\s+Y\s*([-+]?(?:\d+\.?\d*|\.\d+))$/.exec(t);
      s.pole = q ? say(`CC X${q[1]} Y${q[2]}`) : /^CC$/.test(t) || /I[XY]/.test(t) ? say('') : null;
      return null;
    }
    const kind = /^(?:(L|C|CR|CT|CP|LP|CTP|RND|CHF)\b|(?=M\d))/.exec(t);
    if (!kind) return lose(s, UNKNOWN(t.slice(0, 16)), line);
    let at = kind[0].length;
    let machine = false;
    let axes = '';
    let end = false;
    while (at < t.length && t.slice(at).trim()) {
      HEI_WORD.lastIndex = at;
      const q = HEI_WORD.exec(t);
      if (!q) return /^\s*I?[ABC]\s*[-+\d]/.test(t.slice(at)) ? lose(s, ROTARY, line) : lose(s, UNKNOWN(t.slice(at).trim().split(/\s/)[0]!), line);
      at = HEI_WORD.lastIndex;
      if (q[1]) s.comp = q[1] === 'R0' ? -1 : line;
      else if (q[3]) {
        if (kind[1] !== 'RND' && kind[1] !== 'CHF') s.feed = say(`F${q[3]}`);
      } else if (q[4]) {
        const n = Number(q[4]);
        if (n === 91 || n === 92) machine = true;
        else if (n === 2 || n === 30) end = true;
        else if (n >= 3 && n <= 5) s.spin = say(`M${n}`);
        else if (n === 13 || n === 14) {
          s.spin = say(`M${n - 10}`);
          s.cool.set('M8', say('M8'));
        } else if (n === 7 || n === 8) s.cool.set(`M${n}`, say(`M${n}`));
        else if (n === 9) s.cool.clear();
        else if (n !== 0 && n !== 1 && n !== 99 && !foreign(s, 'heidenhain', this.known, n, line)) return null;
      } else if (q[5]) axes += q[5].replace('I', '');
    }
    if (machine && axes === 'Z') s.lift = say(t);
    if (!machine) place(s, (k) => axes.includes(k));
    if (kind[1] === 'RND' || kind[1] === 'CHF') s.modes.set('corner', say(''));
    else if (axes) s.modes.delete('corner');
    return { end };
  }
}

interface Walk {
  state: State;
  /** 고른 줄 뒤의 첫 이동 */
  move: number;
  /** 고른 줄 앞뒤의 다시 시작하기 좋은 줄(가까운 것부터) */
  near: number[];
  spare: [number[], number[]];
  outside: boolean;
  /** 여러 줄로 이어 적은 블록의 처음 줄(고른 줄이 그 가운데면. 아니면 -1) */
  block: number;
}

const M6 = /\bTOOL\s+CALL\s+(?:"|\d)|(?:^|[^A-Z])M0*6(?!\d)/;
/** 축을 적었거나 부프로그램을 부르는 줄 */
const AXIS_OR_CALL = /(?:^|[^A-Z])I?[XYZ]\s*=?\s*[-+.\dAI]|\bCALL\b|(?:^|[^A-Z])M0*9[789](?!\d)|^L\d/;
const T_WORD = /(?:^|[^A-Z])T\s*=?\s*["\d]/;
/** 공구를 바꾸는 줄인가. Sinumerik은 T를 앞줄에 따로 적는 일이 많아, 그때는 T의 줄이다 */
const changes = (t: string, before: string, after: string): boolean => (M6.test(t) ? !(/^T\S+$/.test(bareWord(before)) && !T_WORD.test(t)) : /^T\S+$/.test(bareWord(t)) && M6.test(after));
const bareWord = (t: string): string => t.replace(/^(?:\/\d?\s*)?(?:N?\d+\s*)?/, '');

const semi = (d: RestartDoc): boolean => d.kind === 'heidenhain' || d.dialect === 'siemens';

/** 깎는 이송이 시작하거나 끝나는 가장 높은 Z(어림한 자리는 빼고) */
function cutTop(m: RestartMoves): number {
  let top = -Infinity;
  for (let i = 0; i < m.count; i++) {
    if (m.kind[i] === MOVE_RAPID || atEnd(m.flags[i]!)) continue;
    if (!(m.flags[i]! & FLAG_START_EST)) top = Math.max(top, m.points[i * 3 + 2]!);
    top = Math.max(top, m.points[i * 3 + 5]!);
  }
  return top;
}

/** 이동의 끝점이 기계 좌표의 자리(어림한 높이)인가. 어림한 높이에서 출발한 급속은 둘 다 켜져 있고 끝점은 실제다 */
const atEnd = (flags: number): boolean => !!(flags & FLAG_MACHINE) || (flags & (FLAG_MACHINE_EST | FLAG_START_EST)) === FLAG_MACHINE_EST;
/** 이동 i가 시작하는 자리가 기계의 끝인가 */
const parked = (m: RestartMoves, i: number): boolean => i > 0 && atEnd(m.flags[i - 1]!);

/** 이동 i가 깎던 길의 가운데에서 시작하나: 깎는 높이보다 낮거나, 앞의 이동이 곧장 올라온 것이 아닌 이송이다 */
function inCut(m: RestartMoves, i: number, top: number): boolean {
  if (i < 1 || parked(m, i)) return false;
  const k = i * 3;
  const [dx, dy, dz] = [0, 1, 2].map((a) => m.points[k + a]! - m.points[k - 3 + a]!) as [number, number, number];
  return m.points[k + 2]! < top - EPS || (m.kind[i - 1] !== MOVE_RAPID && !(dz > EPS && Math.hypot(dx, dy) < EPS));
}

/** 627차: 주 프로그램을 끝까지 훑으며 부르는 것(나눠 적기 — src/divide.ts) */
interface Visit {
  /** 블록 i를 읽기 앞. good = 여기서 새 파일을 시작할 수 있다, swap = 공구를 바꾸는 줄 */
  spot(i: number, good: boolean, swap: boolean, keep: () => Kept): void;
  /** 블록 [i, last]를 읽은 뒤 */
  read(i: number, last: number, call: boolean, end: boolean): void;
}
/** 그 줄에 들어설 때의 상태와 첫 이동 */
export interface Kept {
  s: State;
  move: number;
}
/** 앞줄을 차례로 읽어 고른 줄의 상태와 첫 이동을 찾는다. 고른 줄을 지나 다음 좋은 줄까지 본다 */
function* walk(d: RestartDoc, src: NcSource, target: number, zero: boolean, reader: Reader, visit?: Visit): Generator<void, Walk> {
  const m = d.moves;
  const semicolon = semi(d);
  const top = cutTop(m);
  const s = fresh();
  let j = 0;
  let seen = 0;
  let started = false;
  const textOf = (i: number): string => bare(sourceLine(src, i), semicolon);
  const run = function* (from: number, depth: number): Generator<void, void> {
    for (let i = from; i < src.lineCount && !s.lost; i++) {
      const t = textOf(i);
      while (j < m.count && m.line[j] === i) j++;
      if (++seen % STEP === 0) yield;
      if (seen > MOST) return void lose(s, REPEATS, i);
      if (i > from && reader.ret(t)) return;
      // 부프로그램의 첫 줄(O1000 · %_N_… · LBL 1)은 이름이다
      const r = i === from ? null : reader.read(t, i, s);
      if (r?.call) yield* calls(r.call, r.times ?? 1, i, depth);
      if (r?.end) return;
    }
  };
  const calls = function* (name: string, times: number, line: number, depth: number): Generator<void, void> {
    const at = reader.sub(name);
    if (at < 0 || depth >= DEEP) return void lose(s, NO_SUB(name), line);
    for (let k = 0; k < times && !s.lost; k++) yield* run(at, depth + 1);
  };
  let result: Walk | null = null;
  const before: number[] = [];
  const after: number[] = [];
  const near: number[] = [];
  const spare: [number[], number[]] = [before, after];
  for (let i = 0; i < src.lineCount; i++) {
    const raw = textOf(i);
    // Heidenhain의 이어지는 줄(~)은 앞줄의 것이다
    let t = raw;
    let last = i;
    if (d.kind === 'heidenhain')
      while (/~\s*$/.test(sourceLine(src, last)) && last + 1 < src.lineCount) t = `${t.replace(/\s*~$/, '')} ~\n${textOf(++last).replace(/\s*~$/, '')}`;
    const word = bareWord(t);
    const free = !s.lost && s.comp < 0 && s.cycle < 0 && s.frame < 0 && s.rigid < 0 && !s.asks.size && !s.modes.has('corner');
    const placed = (s.known & 3) === 3 && (!!(s.known & 4) || parked(m, j));
    const high = placed && !inCut(m, j, top);
    const swap = changes(t, i ? textOf(i - 1) : '', last + 1 < src.lineCount ? textOf(last + 1) : '');
    const good = started && free && !!word && word !== '%' && placed && j < m.count && !r1(word) && (swap || (high && !atEnd(m.flags[j]!))) && !unsureD(src, i, s, zero);
    visit?.spot(i, good, swap, () => ({ s: copy(s), move: j }));
    if (result) {
      if (good) {
        if (!after.length) near.push(i);
        after.push(i);
      }
      if (after.length >= SPARE || s.lost || s.asks.size || i - target > 20 * STEP) return result;
    } else if (i <= target && target <= last) {
      result = { state: copy(s), move: j, near, spare, outside: false, block: i < target ? i : -1 };
      if (before.length) near.push(before[0]!);
      if (s.lost) return result;
    } else if (good) {
      before.unshift(i);
      if (before.length > SPARE) before.pop();
    }
    const r = reader.read(t, i, s);
    if (word && !/^(?:O\s*\d+|BEGIN PGM|%)/.test(word)) started = true;
    for (let k = i; k <= last; k++) while (j < m.count && m.line[j] === k) j++;
    visit?.read(i, last, !!r?.call, !!r?.end);
    i = last;
    if (r?.call) {
      yield* calls(r.call, r.times ?? 1, i, 0);
      if (s.lost && s.lost.line >= src.lineCount) s.lost.line = i;
    }
    if (++seen % STEP === 0) yield;
    if (r?.end) break;
    // 앞의 까닭이 있어도 고른 줄이 어디인지는 말한다
    if (s.lost && !result) {
      const end = lastMain(textOf, i, src.lineCount, d);
      return { state: s, move: j, near: before.slice(0, 1), spare, outside: target > end, block: -1 };
    }
  }
  return result ?? { state: s, move: j, near: before.slice(0, 1), spare, outside: true, block: -1 };
}
/** 끝나는 줄이나, 앞줄에 딸린 줄(모서리 · 사이클의 둘째 줄)에서 시작하라고 권하지 않는다 */
const r1 = (word: string): boolean => /^(?:M0*(?:[012]|30)\b|END PGM|STOP|RND\b|CHF\b|CYCL\s+DEF\s+\d+\.[1-9])/.test(word);
const copy = (s: State): State => ({ ...s, cool: new Map(s.cool), modes: new Map(s.modes), frames: new Map(s.frames), asks: tally(s.asks), took: tally(s.took) });
const tally = (l: Map<string, Foreign>): Map<string, Foreign> => new Map([...l].map(([k, v]) => [k, { ...v }]));
/** 주 프로그램이 끝나는 줄 */
function lastMain(text: (i: number) => string, from: number, count: number, d: RestartDoc): number {
  const end = d.kind === 'heidenhain' ? /\bM0*(?:2|30)\b|END PGM/ : /(?:^|[^A-Z])M0*(?:2|30)(?!\d)/;
  for (let i = from; i < count; i++) if (end.test(text(i))) return i;
  return count;
}

// ───────────────────────── 짓기 ─────────────────────────

/** 짧은 십진(소수 여섯 자리까지). 원래 글이 그보다 잘게 적었으면 여섯 자리에서 반올림 */
function decimal(v: number): string {
  for (let n = 0; n <= 6; n++) if (Math.abs(v - Number(v.toFixed(n))) < 5e-8 || n === 6) return String(Number(v.toFixed(n)));
  return String(v);
}
const isoNum = (v: number): string => (decimal(v).includes('.') ? decimal(v) : `${decimal(v)}.`);
const heiNum = (v: number): string => `${v < 0 ? '' : '+'}${decimal(v)}`;

const ASCII = new TextEncoder();

/** 고른 줄부터 다시 시작하는 파일을 짓는다. 다시 읽어 견주기 전의 것이다. known = 사용자가 위치와 상태를 바꾸지 않는다고 표시한 M 코드('M31' 꼴) */
export function* makeRestart(d: RestartDoc, bytes: Uint8Array, line: number, known: ReadonlySet<string> = new Set()): Generator<void, RestartResult> {
  if (d.lathe) return { ok: false, whys: [{ text: '선반 프로그램은 짓지 않습니다. 바깥지름과 안지름에서 공구를 데려가는 길이 달라 정할 수 없습니다.', line: -1 }], asks: [], near: [], spare: [[], []] };
  const base = editBase(bytes);
  // 해석기가 읽은 글(UTF-16은 UTF-8로 바꾼 것). 줄의 수와 차례는 바이트의 것과 같다
  const src = d.source;
  const m = d.moves;
  const reader: Reader = d.kind === 'heidenhain' ? new HeiReader(src, known) : d.dialect === 'siemens' ? new SieReader(src, known) : new IsoReader(d, known);
  const sieLift = d.dialect === 'siemens' ? findLift(src, reader, true) : null;
  const zero = !!sieLift && D_ZERO.test(sieLift.text);
  const { state: s, move, near, spare, outside, block: whole } = yield* walk(d, src, line, zero, reader);
  const whys: Why[] = [];
  const asks = [...s.asks.values()];
  const bad = (text: string, at = -1): void => void whys.push({ text, line: at });
  const semicolon = semi(d);
  const own = bare(sourceLine(src, line), semicolon);
  if (outside) bad(OUTSIDE, line);
  else if (whole >= 0 || (d.kind === 'heidenhain' && /^CYCL\s+DEF\s+\d+\.[1-9]/.test(bareWord(own)))) bad(MIDDLE, whole >= 0 ? whole : line);
  else for (const w of unfit(d, s, move, line, own)) whys.push(w);
  // 올리는 줄이 아예 없는 Sinumerik 프로그램은 어느 줄에서도 지을 수 없다: 다른 줄을 권하지 않는다
  if (d.dialect === 'siemens' && !(s.lift ??= sieLift)) {
    if (!outside) bad(NO_LIFT);
    return { ok: false, whys, asks: [], near: [], spare: [[], []] };
  }
  if (!whys.length && unsureD(src, line, s, zero)) bad(NO_D, s.tool?.line ?? line);
  if (whys.length || asks.length) return { ok: false, whys, asks, near, spare };
  const plan = d.kind === 'heidenhain' ? heiHead(d, s, move, src, line, reader) : isoHead(d, s, move, own, src, line, reader);
  if ('text' in plan) return { ok: false, whys: [plan], asks, near, spare };
  const { head, notes, loose, rows } = plan;
  // 깎던 길의 가운데: 지을 수는 있지만 내려가는 자국이 남는다
  if (!loose && inCut(m, move, cutTop(m))) notes.push({ text: m.kind[move] === MOVE_ARC ? '원호가 시작하는 자리로 곧장 내려갑니다. 자국이 남을 수 있습니다.' : '깎던 길의 가운데로 곧장 내려갑니다. 자국이 남을 수 있습니다.', line });
  // 처음 파일에서 머리를 베낀다: 첫 블록이 나오기 전까지
  const keep = headLines(src, d, line);
  const parts: Uint8Array[] = [base.bytes.subarray(0, base.start[0])];
  const eol = lineEnd(base, line);
  const wide = base.encoding === 'utf-16le' ? 1 : base.encoding === 'utf-16be' ? 2 : 0;
  const put = (t: string): void => {
    const a = ASCII.encode(t);
    if (!wide) return void parts.push(a);
    const b = new Uint8Array(a.length * 2);
    a.forEach((v, i) => (b[i * 2 + (wide === 1 ? 0 : 1)] = v));
    parts.push(b);
  };
  let number = 0;
  for (const i of keep) {
    parts.push(base.bytes.subarray(base.start[i], base.start[i + 1]));
    const n = /^\s*(\d+)\s/.exec(sourceLine(src, i));
    if (n) number = Number(n[1]) + 1;
  }
  const say = (t: string): string => (semicolon ? `; ${t}` : `(${t})`);
  const at = `RESTART FROM LINE ${line + 1}`;
  const block = (t: string): string => (d.kind === 'heidenhain' ? `${number++} ${t}` : t);
  // 표시해서 지난 M 코드: 더한 줄에 없으므로 기계 앞에서도 알 수 있게 적는다
  const took = [...s.took.values()];
  const told = took.length ? [at, 'M CODES MARKED BY USER AS NO STATE CHANGE, NOT REPEATED:'] : [at];
  for (let k = 0; k < took.length; k += 10) told.push(took.slice(k, k + 10).map((x) => x.code).join(' '));
  for (const t of told) {
    put(block(say(t)));
    parts.push(eol);
  }
  for (const x of head) {
    // 이어지는 줄(~)에는 주석을 끼우지 않고 앞에 한 줄로 적는다
    const rows = x.text.split('\n');
    if (rows.length > 1) {
      put(block(say(x.note)));
      parts.push(eol);
    }
    rows.forEach((t, k) => {
      put(k ? t : rows.length > 1 ? block(t) : `${block(t)} ${say(x.note)}`);
      parts.push(eol);
    });
  }
  put(block(say('ORIGINAL PROGRAM')));
  parts.push(eol);
  parts.push(base.bytes.subarray(base.start[line]));
  const all = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of parts) {
    all.set(x, o);
    o += x.length;
  }
  const count = keep.length + 1 + told.length + head.reduce((n, x) => n + (x.text.includes('\n') ? x.text.split('\n').length + 1 : 1), 0);
  return { ok: true, near, spare, made: { bytes: all, line, at: count, head: head.map(({ text, why }) => ({ text, why })), rows, notes, took, move, loose } };
}

/** 그 줄에서 새 파일을 시작할 수 없는 까닭 */
function unfit(d: RestartDoc, s: State, move: number, line: number, own: string): Why[] {
  if (s.lost) return [s.lost];
  const m = d.moves;
  const whys: Why[] = [];
  const bad = (text: string, at: number): void => void whys.push({ text, line: at });
  if (s.comp >= 0) bad(COMP, s.comp);
  if (s.cycle >= 0 || s.rigid >= 0) bad(CYCLE, s.cycle >= 0 ? s.cycle : s.rigid);
  if (s.frame >= 0) bad(FRAME, s.frame);
  if (s.modes.has('corner') || (d.kind === 'heidenhain' && /^(?:RND|CHF)\b/.test(bareWord(own)))) bad(CORNER, line);
  if (s.per?.text === 'G93') bad(PER_TIME, s.per.line);
  if (!whys.length && ((s.known & 3) !== 3 || (!(s.known & 4) && !parked(m, move)))) bad(EARLY, line);
  else if (move >= m.count) bad(LATE, line);
  if (d.kind === 'heidenhain' ? s.plane && s.plane.text !== 'Z' : d.dialect === 'siemens' && s.plane && s.plane.text !== 'G17') bad(SIDE, s.plane!.line);
  return whys;
}

/** 627차: 주 프로그램을 한 번 훑는다. head = 들고 있던 상태에서 새 파일의 머리를 짓는다 */
interface Survey {
  lost: Why | null;
  asks: Foreign[];
  took: Foreign[];
  head(line: number, k: Kept): Plan | Why;
  /** 공구를 끝까지 올리는 줄(그 컨트롤러의 글). 정할 수 없으면 null */
  lift: string | null;
  /** 이 공구가 가는 가장 높은 데로 가는 줄 */
  high(tool: number): string;
}
/** lift = 이 프로그램에 올리는 줄이 없을 때 쓸 것(628차: 함께 합치는 다른 프로그램의 것 — 같은 기계다) */
export function* survey(d: RestartDoc, known: ReadonlySet<string>, visit: Visit, other: string | null = null): Generator<void, Survey> {
  const src = d.source;
  const hei = d.kind === 'heidenhain';
  const sie = d.dialect === 'siemens';
  const reader: Reader = hei ? new HeiReader(src, known) : sie ? new SieReader(src, known) : new IsoReader(d, known);
  const own = findLift(src, reader, semi(d)) ?? (other === null ? null : { text: other, line: -1 });
  const zero = sie && !!own && D_ZERO.test(own.text);
  const { state } = yield* walk(d, src, -1, zero, reader, visit);
  const lift = hei || sie ? (own?.text ?? null) : d.dialect === 'grbl' ? null : own?.text.startsWith('G53') || d.dialect === 'linuxcnc' ? `G0 ${own?.text.startsWith('G53') ? own.text : 'G53 Z0.'}` : 'G91 G28 Z0.';
  return {
    lost: sie && !own ? { text: NO_LIFT, line: -1 } : state.lost,
    asks: [...state.asks.values()],
    took: [...state.took.values()],
    lift,
    high: (tool) => (hei ? `L Z${heiNum(safeZ(d.moves, tool))} R0 FMAX` : `G0 Z${isoNum(safeZ(d.moves, tool))}`),
    head: (line, k) => {
      const s = copy(k.s);
      const text = bare(sourceLine(src, line), semi(d));
      const [why] = unfit(d, s, k.move, line, text);
      if (why) return why;
      if (unsureD(src, line, s, zero)) return { text: NO_D, line: s.tool?.line ?? line };
      if (sie || other !== null) s.lift ??= own;
      return hei ? heiHead(d, s, k.move, src, line, reader) : isoHead(d, s, k.move, text, src, line, reader);
    },
  };
}

/** 628차: 프로그램이 스스로 공구를 기계 끝까지 올리는 줄(없으면 null) */
export function liftOf(d: RestartDoc): string | null {
  const known = new Set<string>();
  const reader: Reader = d.kind === 'heidenhain' ? new HeiReader(d.source, known) : d.dialect === 'siemens' ? new SieReader(d.source, known) : new IsoReader(d, known);
  return findLift(d.source, reader, semi(d))?.text ?? null;
}

/** 줄 끝: 고른 줄의 앞줄 것(마지막 줄에는 없을 수 있다) */
function lineEnd(b: EditBase, line: number): Uint8Array {
  const wide = b.encoding.startsWith('utf-16');
  for (const i of [line - 1, 0]) {
    if (i < 0) continue;
    let e = b.start[i + 1]!;
    const end = e;
    const s = b.start[i]!;
    const unit = (k: number): number => (wide ? (b.encoding === 'utf-16le' ? b.bytes[k]! | (b.bytes[k + 1]! << 8) : (b.bytes[k]! << 8) | b.bytes[k + 1]!) : b.bytes[k]!);
    const w = wide ? 2 : 1;
    while (e - w >= s && (unit(e - w) === 10 || unit(e - w) === 13)) e -= w;
    if (e < end) return b.bytes.subarray(e, end);
  }
  return Uint8Array.of(10);
}

/** 베낄 머리: %, 프로그램 번호, 주석, Heidenhain의 BEGIN PGM · BLK FORM. 첫 블록 앞까지(고른 줄을 넘지 않게) */
export function headLines(src: NcSource, d: RestartDoc, line: number): number[] {
  const out: number[] = [];
  const semicolon = semi(d);
  let more = false;
  for (let i = 0; i < line; i++) {
    const t = bare(sourceLine(src, i), semicolon);
    const rest = d.kind === 'heidenhain' ? t.replace(/^\d+\s*/, '') : t;
    if (more || !rest || rest[0] === '%' || rest[0] === '*' || /^O\s*\d+$/.test(rest) || (d.kind === 'heidenhain' && /^(?:BEGIN PGM|BLK FORM)/.test(rest))) {
      out.push(i);
      more = d.kind === 'heidenhain' && /~$/.test(t);
    } else break;
  }
  return out;
}

/** 고른 줄부터 첫 이동 앞까지에서 공구를 바꾸나: 그러면 앞 공구를 다시 꽂지도, 시작점으로 데려가지도 않는다. 여기까지 왔으면 앞줄은 모두 아는 낱말이라, 축이나 부르기가 없는 줄은 이동하지 않는다 */
function swaps(src: NcSource, line: number, s: State, semicolon: boolean, hei: boolean): boolean {
  for (let i = line; i < Math.min(src.lineCount, line + STEP); i++) {
    const t = bareWord(bare(sourceLine(src, i), semicolon));
    if (M6.test(t) || (!hei && !s.change && T_WORD.test(t))) return true;
    if (AXIS_OR_CALL.test(t)) return false;
  }
  return false;
}
/** 바꾸는 줄이 불러 둔 공구를 쓰나(M6만 적고, 고른 줄부터 거기까지 T가 없음) */
function usesStaged(src: NcSource, line: number, semicolon: boolean): boolean {
  for (let i = line; i < Math.min(src.lineCount, line + STEP); i++) {
    const t = bare(sourceLine(src, i), semicolon);
    if (T_WORD.test(t)) return false;
    if (M6.test(t)) return true;
  }
  return false;
}
const lifts = new WeakMap<Reader, Said | null>();
/** 프로그램이 스스로 공구를 기계 좌표로 올리는 줄(고른 줄 앞에 없으면 뒤에서) */
function findLift(src: NcSource, reader: Reader, semicolon: boolean): Said | null {
  // 627차: 나눠 적기는 토막마다 머리를 짓는다. 올리는 줄이 없는 프로그램에서 그때마다 끝까지 훑지 않게
  const had = lifts.get(reader);
  if (had !== undefined) return had;
  const s = fresh();
  for (let i = 0; i < src.lineCount && !s.lift; i++) {
    s.lost = null;
    const t = bare(sourceLine(src, i), semicolon);
    if (/Z/.test(t) && /SUPA|G\s*(?:53|153|74|75|28|30)(?!\d)|M9[12]/.test(t)) reader.read(t, i, s);
  }
  lifts.set(reader, s.lift);
  return s.lift;
}

interface Row extends HeadLine {
  /** 파일에 다는 주석(어느 컨트롤러 화면에서도 읽히는 영문) */
  note: string;
}
export interface Plan {
  head: Row[];
  notes: Why[];
  rows: StateRow[];
  loose: number;
}

/** 이 공구가 이 프로그램에서 가는 가장 높은 Z(어림한 자리는 빼고) */
function safeZ(m: RestartMoves, tool: number): number {
  let [own, any] = [-Infinity, -Infinity];
  for (let i = 0; i < m.count; i++) {
    // 첫 이동의 출발점도 본다: 처음 내려와 선 높이는 어느 이동의 끝점도 아닐 수 있다
    const from = i ? !atEnd(m.flags[i - 1]!) && m.tool[i - 1] === m.tool[i] : !(m.flags[i]! & (FLAG_START_EST | FLAG_MACHINE_EST));
    const z = Math.max(atEnd(m.flags[i]!) ? -Infinity : m.points[i * 3 + 5]!, from ? m.points[i * 3 + 2]! : -Infinity);
    any = Math.max(any, z);
    if (m.tool[i] === tool) own = Math.max(own, z);
  }
  return own > -Infinity ? own : any;
}

/** 이 공구가 곧장 내려가며 깎을 때의 가장 느린 이송(없으면 null) */
function downFeed(m: RestartMoves, tool: number, flags: number): number | null {
  let least = Infinity;
  for (let i = 0; i < m.count; i++) {
    const k = i * 3;
    if (m.tool[i] !== tool || m.kind[i] === MOVE_RAPID || !(m.feed[i]! > 0) || (m.flags[i]! ^ flags) & FLAG_PER_REV) continue;
    if (m.points[k + 5]! < m.points[k + 2]! - EPS && Math.abs(m.points[k + 3]! - m.points[k]!) < EPS && Math.abs(m.points[k + 4]! - m.points[k + 1]!) < EPS) least = Math.min(least, m.feed[i]!);
  }
  return least < Infinity ? least : null;
}

const ROWS = (s: State): StateRow[] => {
  const row = (name: string, x: Said | null | undefined): StateRow[] => (x ? [{ name, value: x.text, line: x.line }] : [{ name, value: '', line: -1 }]);
  return [
    ...row('공구', s.tool),
    ...(s.staged && s.tool && s.staged.text !== s.tool.text ? row('미리 불러 둔 공구', s.staged) : []),
    ...row('작업 좌표계', s.wcs),
    ...row('공구 길이 보정', s.length),
    ...row('주축', s.spin && { text: [s.speed?.text, s.spin.text].filter(Boolean).join(' '), line: s.spin.line }),
    ...row('절삭유', s.cool.size ? { text: [...s.cool.keys()].join(' '), line: [...s.cool.values()].at(-1)!.line } : { text: 'M9', line: -1 }),
    ...row('이송', s.feed),
    ...row('단위', s.units),
    ...row('좌표 적는 법', s.abs),
    ...row('이송의 뜻', s.per),
    ...row('평면', s.plane),
    ...[...s.modes].filter(([k]) => k !== 'corner' && k !== 'cycle').flatMap(([, v]) => row('그 밖의 켜진 것', { ...v, text: v.text.replace(/\n/g, ' ') })),
  ];
};

function isoHead(d: RestartDoc, s: State, move: number, own: string, src: NcSource, line: number, reader: Reader): Plan | Why {
  const m = d.moves;
  const sie = d.dialect === 'siemens';
  const out: Row[] = [];
  const put = (text: string, note: string, why: string): void => void out.push({ text, note, why });
  const [x, y, z] = [0, 1, 2].map((k) => m.points[move * 3 + k]!) as [number, number, number];
  const swap = swaps(src, line, s, sie, false);
  const up = parked(m, move) || swap || s.unmoved;
  const inch = s.units ? [s.units.text] : [];
  put([...inch, 'G90', ...(sie ? ['G40', 'G94'] : ['G17', 'G40', 'G80', ...(s.length || swap ? ['G49'] : []), 'G94'])].join(' '), 'SAFE START', '앞 프로그램에서 남은 상태를 끕니다.');
  // ── 올리기 ──
  const notes: Why[] = [];
  s.lift ??= findLift(src, reader, sie);
  if (sie) {
    put(s.lift!.text, 'TOOL UP', '프로그램이 쓰는 줄 그대로 공구를 기계 끝까지 올립니다.');
  } else if (d.dialect === 'grbl') notes.push({ text: HIGH, line: -1 });
  else if (s.lift?.text.startsWith('G53') || (!s.lift && d.dialect === 'linuxcnc')) put(`G0 ${s.lift?.text ?? 'G53 Z0.'}`, 'TOOL UP', '공구를 기계 끝까지 올립니다.');
  else {
    put('G91 G28 Z0.', 'TOOL UP', '공구를 기계 끝까지 올립니다.');
    put('G90', 'ABSOLUTE', '좌표를 절대로 적습니다.');
  }
  const num = isoNum;
  // 공구를 바꾸기 앞에 켜져 있던 D까지 처음 프로그램의 차례대로(혼자 적은 D는 움직이지 않는다)
  const before = sie && (swap ? (s.length ?? s.prior) : s.length ? null : s.prior);
  if (before && !(before.text === 'D0' && D_ZERO.test(s.lift!.text))) put(before.text, 'OFFSET BEFORE TOOL CHANGE', '공구를 바꾸기 앞에 켜져 있던 보정입니다.');
  if (!swap && !s.tool) notes.push({ text: NO_TOOL, line: -1 });
  if (!swap && s.tool) {
    const t = s.tool.text;
    if (sie) {
      put(t, 'TOOL', '쓰던 공구를 부릅니다.');
      if (s.change) put('M6', 'TOOL CHANGE', '쓰던 공구로 바꿉니다.');
    } else put(s.change ? `${t} M6` : t, 'TOOL CHANGE', '쓰던 공구로 바꿉니다.');
  }
  if (s.staged && (swap ? usesStaged(src, line, sie) : s.staged.text !== s.tool?.text)) put(s.staged.text, 'NEXT TOOL', '다음 공구를 미리 불러 둡니다.');
  if (s.placed) put(s.placed.text, 'WORK OFFSET', '작업 좌표계를 고릅니다.');
  if (s.per?.text === 'G95') put('G95', 'FEED PER REV', '이송을 한 바퀴에 가는 거리로 적습니다.');
  const top = cutTop(m);
  if (!swap) {
    const turning = s.spin && s.spin.text !== 'M5';
    const cutting = !up && inCut(m, move, top);
    if (cutting && !turning) return { text: STOPPED, line: s.spin?.line ?? -1 };
    if (turning) put([s.speed?.text, s.spin!.text].filter(Boolean).join(' '), 'SPINDLE', '주축을 돌립니다.');
    else if (s.speed) put(s.speed.text, 'SPINDLE SPEED', '회전수를 적어 둡니다.');
    // 기계 끝까지 올리는 줄이 없으면(GRBL) 옆으로 가기 전에 먼저 올린다
    const side = (): void => put(`G0 X${num(x)} Y${num(y)}`, 'ABOVE START POINT', d.dialect === 'grbl' ? '시작점의 위로 갑니다.' : '올린 채로 시작점의 위로 갑니다.');
    if (d.dialect !== 'grbl') side();
    // 기계 끝에서 시작하는 줄이면 올린 채로 둔다: 뒤의 프로그램이 그 높이에서 옆으로 간다
    if (!up) {
      // 깎던 자리면 급속은 stop까지만이고 거기서부터 이송이다
      const stop = Math.max(z, top) + (cutting && z >= top - EPS ? NEAR * (d.units === 'inch' ? 1 / 25.4 : 1) : 0);
      const safe = Math.max(safeZ(m, m.tool[Math.max(0, move - 1)]!), cutting ? stop : z);
      const comp = s.length && s.length.text !== 'D0' ? s.length.text : '';
      // Sinumerik은 공구를 바꾸면 정해 둔 D가 켜진다(기계마다): 프로그램이 적지 않았으면 여기에도 적지 않는다
      if (sie && s.length?.text === 'D0') return { text: DZERO, line: s.length.line };
      if (comp) put(sie ? `G0 Z${num(safe)} ${comp}` : `G0 ${comp} Z${num(safe)}`, 'TOOL LENGTH, SAFE HEIGHT', '길이 보정을 켜고 이 공구가 가는 가장 높은 데로 내려옵니다.');
      else put(`G0 Z${num(safe)}`, 'SAFE HEIGHT', d.dialect === 'grbl' ? '이 공구가 가는 가장 높은 데로 갑니다.' : '이 공구가 가는 가장 높은 데로 내려옵니다.');
      if (d.dialect === 'grbl') side();
      for (const c of s.cool.keys()) put(c, 'COOLANT', '절삭유를 켭니다.');
      const goal = cutting ? stop : z;
      if (goal < safe - EPS) put(`G0 Z${num(goal)}`, cutting ? 'CUTTING START HEIGHT' : 'START HEIGHT', cutting ? '깎는 이송이 시작하는 높이까지만 급속으로 내려옵니다.' : '시작점의 높이로 갑니다.');
      if (z < goal - EPS) {
        const slow = downFeed(m, m.tool[move]!, m.flags[move - 1]!);
        const f = slow ? `F${sie ? decimal(slow) : num(slow)}` : (s.feed?.text ?? laterFeed(src, line));
        if (!f) return { text: NO_FEED, line: -1 };
        put(`G1 Z${num(z)} ${f}`, 'FEED DOWN', slow ? SLOWEST : '시작점까지 이송으로 내려갑니다.');
      }
    }
  } else {
    if (d.dialect !== 'grbl') put(`G0 X${num(x)} Y${num(y)}`, 'POSITION BEFORE TOOL CHANGE', '올린 채로 앞 공구가 있던 자리의 위로 갑니다.');
    if (s.speed && !s.change) put(s.speed.text, 'SPINDLE SPEED', '회전수를 적어 둡니다.');
  }
  // Sinumerik의 D는 혼자 적어도 움직이지 않는다
  if (sie && up && !swap && s.length && s.length.text !== 'D0') put(s.length.text, 'TOOL OFFSET', '공구 보정을 켭니다.');
  if (up) for (const c of s.cool.keys()) put(c, 'COOLANT', '절삭유를 켭니다.');
  if (s.wcs && s.wcs.text !== s.placed?.text) put(s.wcs.text, 'WORK OFFSET AT RESTART LINE', '고른 줄 바로 앞에서 바꾼 작업 좌표계입니다.');
  for (const [k, v] of s.modes) if (k !== 'corner') put(v.text, 'MODE', '프로그램이 켜 둔 것을 다시 켭니다.');
  if (sie && s.pole) put(s.pole.text, 'POLE', '원 중심을 다시 적습니다.');
  // ── 고른 줄이 물려받는 것 ──
  const inherits = !/G\s*0*[0-3](?![\d.])/.test(own) && /[XYZ]\s*=?\s*[-+.\dAI]/.test(own);
  if (s.motion > 1 && inherits) return { text: ARC_ON, line };
  const tail: string[] = [];
  if (s.abs?.text === 'G91') tail.push('G91');
  if (s.plane && s.plane.text !== 'G17') tail.push(s.plane.text);
  else if (sie && s.plane) tail.push(s.plane.text);
  if (s.back) tail.push(s.back.text);
  const last = [...out].reverse().find((r) => /\bG[01]\b/.test(r.text))?.text ?? 'G0';
  if (s.motion <= 1 && !(s.motion ? /\bG1\b/ : /\bG0\b/).test(last)) tail.push(`G${s.motion}`);
  if (s.feed && !out.some((r) => r.text.endsWith(` ${s.feed!.text}`))) tail.push(s.feed.text);
  if (tail.length) put(tail.join(' '), 'STATE AT RESTART LINE', '고른 줄이 물려받는 상태입니다.');
  return { head: out, notes, rows: ROWS(s), loose: swap || (s.unmoved && !parked(m, move)) ? (d.dialect === 'grbl' ? 7 : 4) : 0 };
}

/** 고른 줄부터 처음 나오는 이송 */
function laterFeed(src: NcSource, line: number): string | null {
  for (let i = line; i < Math.min(src.lineCount, line + 20 * STEP); i++) {
    const q = /(?:^|[^A-Z])F\s*([-+]?(?:\d+\.?\d*|\.\d+))/.exec(bare(sourceLine(src, i), false));
    if (q && Number(q[1]) > 0) return `F${q[1]}`;
  }
  return null;
}

/** 고른 줄부터 처음 깎는 줄까지 작업 좌표의 절대값으로 적은 축(Heidenhain) */
function told(src: NcSource, line: number, m: RestartMoves, move: number): number {
  let f = move;
  while (f < m.count && m.kind[f] === MOVE_RAPID) f++;
  const to = f < m.count && m.line[f]! >= line ? m.line[f]! : src.lineCount - 1;
  let bits = 0;
  for (let i = line; i <= to && bits !== 7; i++) {
    const t = bareWord(bare(sourceLine(src, i), true));
    if (/^(?:L|C|CR|CT)\b/.test(t) && !/\bM9[12]\b/.test(t)) for (const q of t.matchAll(/(?:^|\s)([XYZ])\s*[-+.\d]/g)) bits |= 1 << 'XYZ'.indexOf(q[1]!);
  }
  return bits;
}

/** 이 줄부터 처음 깎기까지 F를 적지 않는가(부르는 부프로그램은 들여다보지 않는다: 적지 않은 것으로 본다) */
function borrowsF(src: NcSource, line: number): boolean {
  for (let i = line; i < Math.min(src.lineCount, line + STEP); i++) {
    const t = bareWord(bare(sourceLine(src, i), true));
    if (/(?:^|\s)F(?:[UZ]?\s*[-+]?[\d.Q]|AUTO|\s+AUTO)/.test(t)) return false;
    if (/^(?:CALL|CYCL\s+CALL|C|CR|CT|CP|RND|CHF)\b/.test(t) || (/^LP?\s/.test(t) && !/\bFMAX\b/.test(t) && /\sI?(?:[XYZ]|P[RA])/.test(t))) return true;
  }
  return false;
}
function heiHead(d: RestartDoc, s: State, move: number, src: NcSource, line: number, reader: Reader): Plan | Why {
  const m = d.moves;
  const out: Row[] = [];
  const put = (text: string, note: string, why: string): void => void out.push({ text, note, why });
  const [x, y, z] = [0, 1, 2].map((k) => m.points[move * 3 + k]!) as [number, number, number];
  const swap = swaps(src, line, s, true, true);
  const up = parked(m, move) || swap || s.unmoved;
  const notes: Why[] = [];
  s.lift ??= findLift(src, reader, true);
  if ((swap || s.unmoved) && !s.lift && told(src, line, m, move) !== 7) return { text: NO_PLACE, line };
  if (s.lift) put(s.lift.text, 'TOOL UP', '프로그램이 쓰는 줄 그대로 공구를 기계 끝까지 올립니다.');
  else notes.push({ text: HIGH, line: -1 });
  if (s.placed) put(s.placed.text, 'DATUM', '작업 좌표계를 고릅니다.');
  if (!swap && !s.tool) notes.push({ text: NO_TOOL, line: -1 });
  if (!swap) {
    // 부른 뒤에 회전수나 이송만 바꿨으면 그것으로
    let call = s.tool?.text.replace(/\s+F\s*[\d.]+/, '') ?? 'TOOL CALL';
    if (s.speed) call = /\bS\s*[\d.]+/.test(call) ? call.replace(/\bS\s*[\d.]+/, s.speed.text) : `${call} ${s.speed.text}`;
    if (s.tool || s.speed) put(s.feed ? `${call} ${s.feed.text}` : call, 'TOOL CALL', '쓰던 공구를 부릅니다.');
    const top = cutTop(m);
    const turning = s.spin && s.spin.text !== 'M5';
    const cutting = !up && inCut(m, move, top);
    if (cutting && !turning) return { text: STOPPED, line: s.spin?.line ?? -1 };
    const goal = cutting ? Math.max(z, top) + (z >= top - EPS ? NEAR : 0) : z;
    const safe = Math.max(safeZ(m, m.tool[Math.max(0, move - 1)]!), goal);
    const n = heiNum;
    const spin = turning ? ` ${s.spin!.text}` : '';
    // 올리는 줄이 없으면 높이를 모르니 옆으로 가지 않는다: 뒤의 프로그램이 스스로 올리고 간다
    if (up && !s.lift) {
      if (spin) put(`L${spin}`, 'SPINDLE', '주축을 돌립니다.');
    } else if (up) put(`L X${n(x)} Y${n(y)} R0 FMAX${spin}`, 'ABOVE START POINT', '올린 채로 시작점의 위로 갑니다.');
    else if (s.lift) {
      put(`L X${n(x)} Y${n(y)} R0 FMAX${spin}`, 'ABOVE START POINT', '올린 채로 시작점의 위로 갑니다.');
      put(`L Z${n(safe)} R0 FMAX`, 'SAFE HEIGHT', '이 공구가 가는 가장 높은 데로 내려옵니다.');
    } else {
      put(`L Z${n(safe)} R0 FMAX${spin}`, 'SAFE HEIGHT', '이 공구가 가는 가장 높은 데로 갑니다.');
      put(`L X${n(x)} Y${n(y)} R0 FMAX`, 'ABOVE START POINT', '시작점의 위로 갑니다.');
    }
    if (!up) {
      for (const c of s.cool.keys()) put(`L ${c}`, 'COOLANT', '절삭유를 켭니다.');
      if (goal < safe - EPS) put(`L Z${n(goal)} R0 FMAX`, cutting ? 'CUTTING START HEIGHT' : 'START HEIGHT', cutting ? '깎는 이송이 시작하는 높이까지만 급속으로 내려옵니다.' : '시작점의 높이로 갑니다.');
      if (z < goal - EPS) {
        const slow = d.units === 'mm' ? downFeed(m, m.tool[move]!, m.flags[move - 1]!) : null;
        const f = slow ? `F${decimal(slow)}` : (s.feed?.text ?? laterFeed(src, line));
        if (!f) return { text: NO_FEED, line: -1 };
        put(`L Z${n(z)} R0 ${f}`, 'FEED DOWN', slow ? SLOWEST : '시작점까지 이송으로 내려갑니다.');
        if (s.feed && f !== s.feed.text) put(`L ${s.feed.text}`, 'FEED AT RESTART LINE', '고른 줄이 물려받는 이송입니다.');
      }
    }
  }
  if (swap && s.lift) put(`L X${heiNum(x)} Y${heiNum(y)} R0 FMAX`, 'POSITION BEFORE TOOL CHANGE', '올린 채로 앞 공구가 있던 자리의 위로 갑니다.');
  // 628차: 공구를 바꾼 뒤 이송을 적지 않고 깎으면 앞 공구의 이송을 물려받는다
  if (swap && s.feed && borrowsF(src, line)) put(`L ${s.feed.text}`, 'FEED AT RESTART LINE', '고른 줄이 물려받는 이송입니다.');
  if (up) for (const c of s.cool.keys()) put(`L ${c}`, 'COOLANT', '절삭유를 켭니다.');
  if (s.wcs && s.wcs.text !== s.placed?.text) put(s.wcs.text, 'DATUM AT RESTART LINE', '고른 줄 바로 앞에서 바꾼 작업 좌표계입니다.');
  for (const [k, v] of s.modes) if (k !== 'corner') put(v.text, k === 'cycle' ? 'CYCLE' : 'MODE', k === 'cycle' ? '뒤에서 부르는 사이클의 값을 다시 적습니다.' : '프로그램이 켜 둔 것을 다시 켭니다.');
  if (s.pole?.text) put(s.pole.text, 'CIRCLE CENTER', '원 중심을 다시 적습니다.');
  return { head: out, notes, rows: ROWS(s), loose: swap || (s.unmoved && !parked(m, move)) ? (s.lift ? 4 : 7) : 0 };
}

// ───────────────────────── 다시 읽어 견주기 ─────────────────────────

/**
 * 지은 파일(made)의 고른 줄 뒤 이동이 처음 파일의 것과 토막마다 같은가. 다르면 그 줄과 무엇이 다른지.
 * 견주지 않는 것: 어림한 높이(기계 끝)의 Z — 파일마다 다시 어림한다. 공구를 바꾸거나 기계 끝에서 시작하면 첫 이동의 출발점.
 */
export function sameAfter(was: RestartDoc, now: RestartDoc, r: Pick<Restart, 'line' | 'at' | 'move' | 'loose'>): (Why & { what: string }) | null {
  const [a, b] = [was.moves, now.moves];
  const other = (what: string, k: number): Why & { what: string } => ({ text: DIFFERS, what, line: a.line[Math.min(a.count - 1, k)]! });
  let j = b.count;
  while (j > 0 && b.line[j - 1]! >= r.at) j--;
  let i = r.move;
  // 이름으로 부르는 공구에는 해석기가 나온 차례대로 번호를 붙인다: 앞을 뺀 파일에서는 번호가 달라 이름으로 견준다
  const named = (d: RestartDoc, t: number): string | number => (t >= NAMED ? (d.tools.find((x) => x.number === t)?.name ?? t) : t);
  const tol = was.units === 'inch' ? 2e-6 : 5e-5;
  const near = (p: number, q: number): boolean => Math.abs(p - q) <= tol;
  /** 이동 k가 움직인 축 */
  const axes = (m: RestartMoves, k: number): number => {
    let bits = 0;
    for (let q = 0; q < 3; q++) if (!near(m.points[k * 3 + q]!, m.points[k * 3 + 3 + q]!)) bits |= 1 << q;
    return bits;
  };
  /** 공구를 바꾸고 시작했을 때, 처음 파일에서 아직 움직이지 않은 축: 거기는 앞 공구가 있던 자리일 뿐이다 */
  let still = r.loose;
  /** 이동 k가 끝나는 자리가 다른 쪽이 지금 있는 자리(이동 o의 출발점)와 같은가: k가 움직인 축과, 이미 맞춘 축에서 본다 */
  const there = (m: RestartMoves, k: number, moved: number, n: RestartMoves, o: number): boolean => [0, 1, 2].every((q) => (!(moved & (1 << q)) && !!(still & (1 << q))) || near(m.points[k * 3 + 3 + q]!, n.points[o * 3 + q]!));
  while (i < a.count || j < b.count) {
    if (still) {
      // 다음 공구가 내려올 자리에 앞 공구가 이미 있으면(둘 다 Z50) 처음 파일에는 그 급속이 없다. 지은 파일은 기계 끝에서 오므로 급속이 하나 더 있다. 아직 움직이지 않은 축을 바로 그 자리로 데려오는 것만 짝이 없어도 된다
      const extra = j < b.count && b.kind[j] === MOVE_RAPID && !atEnd(b.flags[j]!) ? axes(b, j) : 0;
      // 처음 자리를 모르면(공구를 올리는 줄이 없음) 해석기는 그 축의 첫 급속을 이동으로 세지 않고, 끝난 자리에서 출발한 것으로 본다
      const lost = r.loose === 7 && i < a.count && a.kind[i] === MOVE_RAPID && !atEnd(a.flags[i]!) ? axes(a, i) : 0;
      const gone = !!lost && !(lost & ~still) && there(a, i, lost, b, j);
      // 627차: 다음 이동이 우연히 앞 공구가 있던 높이로 가면 둘 다로 읽힌다. 처음 파일의 바로 다음 줄과 짝이 맞으면 앞의 것이 빠진 것이다
      const at = b.line[Math.min(j, b.count - 1)]! - r.at;
      const next = gone && i + 1 < a.count && a.line[i]! - r.line !== at && a.line[i + 1]! - r.line === at;
      if (!next && extra && !(extra & ~still) && there(b, j, extra, a, i)) {
        still &= ~extra;
        j++;
        continue;
      }
      if (gone) {
        still &= ~lost;
        i++;
        continue;
      }
    }
    if (i >= a.count || j >= b.count) return other('이동 수', i);
    if (a.line[i]! - r.line !== b.line[j]! - r.at) return other('차례', i);
    if (a.kind[i] !== b.kind[j]) return other('이동 종류', i);
    if ((a.tool[i] !== b.tool[j] || a.tool[i]! >= NAMED) && named(was, a.tool[i]!) !== named(now, b.tool[j]!)) return other('공구', i);
    if (a.spindle[i] !== b.spindle[j]) return other('주축', i);
    if (a.kind[i] !== MOVE_RAPID && a.feed[i] !== b.feed[j]) return other('이송', i);
    if (a.wcs[i] !== b.wcs[j]) return other('작업 좌표계', i);
    const moved = still & axes(a, i);
    // 처음 파일에서는 멈춰 있던 축을 지은 파일이 이 이동에서 함께 데려왔으면(한 줄에 적은 X Y Z) 그 자리여야 한다
    const landed = still & ~moved & axes(b, j) & (atEnd(b.flags[j]!) ? 3 : 7);
    // 높이를 정하지 않은 채 깎기 시작하면 앞 공구가 있던 높이에서 깎는 것이다
    if (a.kind[i] !== MOVE_RAPID && still & 4 & ~moved & ~landed) return other('출발점', i);
    // 기계 끝에 머무는 동안은 앞 공구의 길이 보정이 켜져 있든 꺼져 있든 같다
    const idle = (atEnd(a.flags[i]!) || !!(still & ~moved & 4)) && atEnd(b.flags[j]!);
    // 기계 좌표로 가거나 거기서 떠나는 이동: 그 자리를 셈할 수 있는지는 앞줄의 원점 값에 달려 있어 파일마다 다르다. 같은 줄의 같은 자리다
    const [ends, leaves] = [atEnd(a.flags[i]!) && atEnd(b.flags[j]!), i > r.move && parked(a, i) && parked(b, j)];
    const mask = ~((idle ? FLAG_TOOL_LENGTH : 0) | (still & 4 || ends || leaves ? FLAG_START_EST | FLAG_MACHINE_EST : 0));
    if ((a.flags[i]! & mask) !== (b.flags[j]! & mask) || a.modal[i] !== b.modal[j]) return other('상태', i);
    if (a.hNum[i] !== b.hNum[j] && !idle) return other('길이 보정', i);
    if (a.dNum[i] !== b.dNum[j] && a.flags[i]! & (FLAG_COMP_LEFT | FLAG_COMP_RIGHT)) return other('반경 보정', i);
    const est = a.flags[i]! | b.flags[j]!;
    // 멈춰 있던 축도, 두 파일이 함께 움직이거나 깎기 시작하면 출발점이 같아야 한다
    const firm = a.kind[i] === MOVE_RAPID ? ~still | (moved & axes(b, j)) : 7;
    for (let q = 0; q < 3; q++) {
      const bit = 1 << q;
      if (!(still & ~moved & ~landed & bit) && !(q === 2 && (ends || (est & FLAG_MACHINE_EST && !(est & FLAG_START_EST)))) && !near(a.points[i * 3 + 3 + q]!, b.points[j * 3 + 3 + q]!)) return other('끝점', i);
      if (firm & bit && !(q === 2 && (leaves || est & (FLAG_START_EST | FLAG_MACHINE_EST))) && !near(a.points[i * 3 + q]!, b.points[j * 3 + q]!)) return other('출발점', i);
    }
    still = a.kind[i] === MOVE_RAPID ? still & ~(moved | landed) : 0;
    const [g, e] = [a.arc[i]!, b.arc[j]!];
    if (g >= 0 !== e >= 0) return other('원호', i);
    if (g >= 0) {
      if (was.arcs.plane[g] !== now.arcs.plane[e] || Math.abs(was.arcs.sweep[g]! - now.arcs.sweep[e]!) > 1e-6) return other('원호', i);
      for (let q = 0; q < 3; q++) if (!near(was.arcs.center[g * 3 + q]!, now.arcs.center[e * 3 + q]!)) return other('원호', i);
    }
    i++;
    j++;
  }
  return null;
}

/** 깎기가 쓰는 것까지 든 문서 */
interface JoinDoc extends RestartDoc {
  timeline: Float64Array;
  compRuns?: NcCompRun[];
  bentArcs?: NcBentArcs;
}
/**
 * 처음 파일의 앞줄까지와 지은 파일을 한 줄기로 잇는다: 앞줄까지 깎은 소재에서 더한 줄이 닿는지 볼 때 쓴다.
 * 고른 줄 뒤의 줄 번호는 처음 파일의 것이고, 더한 줄은 처음 파일의 마지막 줄 뒤의 번호를 쓴다. 이름으로 부르는 공구의 번호도 처음 파일의 것으로 맞춘다
 */
export function moveMapped<T extends JoinDoc>(was: T, now: T, r: Pick<Restart, 'line' | 'at' | 'move'>): T {
  const [a, b] = [was.moves, now.moves];
  const n = r.move;
  const tools = new Map(now.tools.filter((t) => t.number >= NAMED).map((t) => [t.number, was.tools.find((x) => x.number >= NAMED && x.name === t.name)?.number ?? t.number]));
  const cat = <A extends Uint8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array>(p: A, q: A, change?: (v: number) => number): A => {
    const out = new (p.constructor as new (n: number) => A)(n + q.length);
    out.set(p.subarray(0, n));
    if (change) for (let i = 0; i < q.length; i++) out[n + i] = change(q[i]!);
    else out.set(q, n);
    return out;
  };
  const points = new Float64Array((n + b.count + 1) * 3);
  points.set(a.points.subarray(0, (n + 1) * 3));
  points.set(b.points.subarray(3), (n + 1) * 3);
  const arcs = was.arcs.plane.length;
  const joined = <A extends Float64Array | Uint8Array>(p: A, q: A): A => {
    const out = new (p.constructor as new (n: number) => A)(p.length + q.length);
    out.set(p);
    out.set(q, p.length);
    return out;
  };
  const timeline = new Float64Array(n + b.count);
  timeline.set(was.timeline.subarray(0, n));
  const t0 = n ? was.timeline[n - 1]! : 0;
  for (let i = 0; i < b.count; i++) timeline[n + i] = t0 + now.timeline[i]!;
  // 621차: 보정 구간과 나눈 원호의 이동 번호도 이은 것으로(깎기가 옮긴 길을 셈한다)
  const [p, q] = [sliceComp(was, 0, n), sliceComp(now, 0, b.count, n)];
  const runs = [...p.compRuns, ...q.compRuns];
  const two = <A extends Uint32Array | Float64Array>(x: A, y: A): A => (x.constructor as unknown as { from(v: Iterable<number>): A }).from([...x, ...y]);
  const [s, t] = [p.bentArcs, q.bentArcs];
  const bent = s && t ? { count: s.count + t.count, move: two(s.move, t.move), moves: two(s.moves, t.moves), center: two(s.center, t.center), normal: two(s.normal, t.normal), sweep: two(s.sweep, t.sweep) } : (s ?? t);
  const { compRuns: _r, bentArcs: _b, ...rest } = was;
  return {
    ...(rest as T),
    ...(runs.length ? { compRuns: runs } : {}),
    ...(bent ? { bentArcs: bent } : {}),
    moves: {
      ...a,
      count: n + b.count,
      points,
      kind: cat(a.kind, b.kind),
      line: cat(a.line, b.line, (l) => (l >= r.at ? l - r.at + r.line : was.source.lineCount + l)),
      tool: cat(a.tool, b.tool, (t) => tools.get(t) ?? t),
      feed: cat(a.feed, b.feed),
      spindle: cat(a.spindle, b.spindle),
      flags: cat(a.flags, b.flags),
      wcs: cat(a.wcs, b.wcs),
      modal: cat(a.modal, b.modal),
      hNum: cat(a.hNum, b.hNum),
      dNum: cat(a.dNum, b.dNum),
      arc: cat(a.arc, b.arc, (g) => (g < 0 ? g : g + arcs)),
    },
    arcs: { center: joined(was.arcs.center, now.arcs.center), plane: joined(was.arcs.plane, now.arcs.plane), sweep: joined(was.arcs.sweep, now.arcs.sweep) },
    timeline,
  };
}
