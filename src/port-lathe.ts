/**
 * 622차: 옮기기 전 점검의 선반(밀링은 port.ts). 선반은 컨트롤러마다 뜻이 더 많이 갈려 같은 프로그램이 말없이 다른 데로 간다: Fanuc은 G 코드 체계가 셋이라 `G90`이 사이클이기도 절대값이기도 하고,
 * 복합 사이클(G71 ~ G76)은 한 줄로 적는 기계와 두 줄로 적는 기계가 있고, LinuxCNC는 X를 반지름으로 읽으며 시작한다.
 *
 * 줄마다 코드의 뜻을 두 쪽에서 찾아 견준다. 표(T)의 칸은 Fanuc A · B · C · Haas · LinuxCNC · Mach3 · Sinumerik의 차례이고 글의 꼴은 port.ts와 같다(첫 글자 근거, `-` 없는 코드, 빈 칸 모름).
 * Sinumerik의 ISO 모드는 Fanuc의 코드를 읽는 모드라 Fanuc의 칸을 쓴다(근거 i). 체계를 정하지 않았으면 세 체계가 같은 뜻인 코드만 안다.
 *
 * 단순 사이클(A의 G90 · G92 · G94)과 나사(G32 · G33)는 모달이다: 뜻이 달라지면 뒤에 X · Z만 적은 줄도 함께 달라지므로 그 줄까지 적는다. 이송 방식이나 G41처럼 상태만 바꾸는 코드는 켜는 줄에만 적는다(밀링과 같음).
 * 뜻이 상태에 달린 것(켤 때의 이송 방식과 평면, LinuxCNC의 G7)은 프로그램을 처음부터 따라가며 정한다.
 *
 * 일의 양: 글자 수에 비례(줄마다 낱말을 한 번 훑는다).
 */
import { ENDS, G, LISTED, M, MS, PAREN, PLAIN, RULES, SEC, SEMI, SIE_WORD, TINY, args, judge, mean, owords, size, strip, val, wordsOf, type Cell, type Cells, type Line, type PortAsk, type PortResult, type PortRow, type PortSet, type State } from './port';

export type LatheCtl = 'fanuc' | 'haas' | 'linuxcnc' | 'mach3' | 'siemens' | 'sieiso';
export const LATHE_CTLS: readonly LatheCtl[] = ['fanuc', 'haas', 'linuxcnc', 'mach3', 'siemens', 'sieiso'];
/** 연 문서: 컨트롤러와 G 코드 체계(Fanuc 계열만) */
export interface LatheFrom {
  ctl: LatheCtl;
  sys: 'A' | 'B' | 'C';
}
type Side = { ctl: LatheCtl; sys: 'A' | 'B' | 'C' | null };

const COLS = ['A', 'B', 'C', 'haas', 'linuxcnc', 'mach3', 'siemens'] as const;
const family = (c: LatheCtl): boolean => c === 'fanuc' || c === 'sieiso';

// ───────────────────────── 뜻 ─────────────────────────

const TURN = '바깥 · 안지름을 한 번 깎고 돌아옴';
const FACE = '끝면을 한 번 깎고 돌아옴';
const PASS = '나사를 한 번 깎고 돌아옴';
const LATE = '뒤에 X · Z만 적은 줄마다 한 번 깎고 돌아옴';
const BOX = new Set([TURN, FACE, PASS, LATE]);
const ABS = '절대값으로 적음';
const INC = '증분으로 적음';
const FPM = '분당 이송';
const FPR = '회전당 이송';
const HIGH = '구멍마다 처음 높이로 나옴';
const LOW = '구멍마다 R 높이로 나옴';
const INCH = '인치';
const SET = '지금 자리를 적은 좌표로 봄';
const TOP = '주축의 최고 회전수';
const FINISH = '윤곽을 따라 다듬음';
const ROUGH = '윤곽을 Z로 층층이 거칠게 깎음';
const ROUGHX = '윤곽을 X로 층층이 거칠게 깎음';
const SAME = '윤곽과 같은 꼴을 되풀이해 깎음';
const PECK = '끝면을 Z로 쪼아 깎음';
const GROOVE = 'X로 쪼아 홈을 냄';
const THREAD = '나사를 여러 번에 깎음';
const LEAD = '나사를 깎는 이동(F가 리드)';
const LEADK = '나사를 깎는 이동(K가 리드)';
const DIA = '지름으로 적음';
const RAD = '반지름으로 적음';
const CSS = '주속 일정';
const RPM = '회전수 일정';
const ALSO = '(회전당 이송도 켬)';
const POLAR = '극좌표 보간';
const DRILL = '드릴';
const DEEP = '밖까지 나오며 쪼는 드릴';
const TAP = '탭';
const XZ = 'XZ 평면(켤 때의 상태)';
const LAST = '뒤에 적은 G0 · G1을 따름(이송 방식은 바뀌지 않음)';

/** Fanuc A · B · C · Haas · LinuxCNC · Mach3 · Sinumerik */
type Row = readonly [Cell, Cell, Cell, Cell, Cell, Cell, Cell];
/** 세 체계가 같은 것 */
const abc = (f: Cell, h: Cell, l: Cell, m: Cell, s: Cell): Row => [f, f, f, h, l, m, s];
/** 밀링의 줄(fanuc · haas · linuxcnc · mach3 · grbl · siemens) → 선반의 줄 */
const mill = (c: Cells): Row => abc(c[0], c[1], c[2], c[3], c[5]);
const cut = (what: string): string => `T${what}`;

/** 좌표 없이 적은 단순 사이클은 뒤의 줄을 깎는다(줄마다 고른다 — late) */
const T: Record<string, Row> = {
  90: [cut(TURN), `T${ABS}`, `T${ABS}`, `d${TURN}`, `L${ABS}`, undefined, `S${ABS}`],
  91: ['T-U W', `T${INC}`, `T${INC}`, 'd-U W', `L${INC}`, undefined, `S${INC}`],
  92: [cut(PASS), `T${SET}`, `T${SET}`, `d${PASS}`, 'L지금 자리를 적은 좌표로 봄(전원을 껐다 켜도 남음)', undefined, 'S-'],
  94: [cut(FACE), `T${FPM}`, `T${FPM}`, `d${FACE}`, `L${FPM}`, undefined, `S${FPM}`],
  95: ['T-G99', `T${FPR}`, `T${FPR}`, 'd-G99', `L${FPR}`, undefined, `S${FPR}`],
  98: [`T${FPM}`, `T${HIGH}`, `T${HIGH}`, `d${FPM}`, `L${HIGH}`, undefined, 'S-G94'],
  99: [`T${FPR}`, `T${LOW}`, `T${LOW}`, `d${FPR}`, `L${LOW}`, undefined, 'S-G95'],
  20: [`T${INCH}`, `T${INCH}`, cut(TURN), `d${INCH}`, `L${INCH}`, `d${INCH}`, 'S-G70'],
  21: ['Tmm', 'Tmm', cut(PASS), 'dmm', 'Lmm', 'dmm', 'S-G71'],
  24: ['T-G94', 'T-G79', cut(FACE), 'd-G94', 'L-', undefined, 'S-'],
  70: [`T${FINISH}`, `T${FINISH}`, `T${INCH}`, `d${FINISH}`, `L${FINISH}`, undefined, `S${INCH}`],
  71: [`T${ROUGH}`, `T${ROUGH}`, 'Tmm', `d${ROUGH}`, `L${ROUGH}`, undefined, 'Smm'],
  72: [`T${ROUGHX}`, `T${ROUGHX}`, `T${FINISH}`, `d${ROUGHX}`, `L${ROUGHX}`, undefined, 'S-CYCLE95'],
  73: [`T${SAME}`, `T${SAME}`, `T${ROUGH}`, `d${SAME}`, 'L조금씩 물러나며 쪼는 드릴', undefined, 'S-'],
  74: [`T${PECK}`, `T${PECK}`, `T${ROUGHX}`, `d${PECK}`, 'L왼나사 탭(이송을 주축에 맞추지 않음)', undefined, 'S적은 축을 기계 원점으로'],
  75: [`T${GROOVE}`, `T${GROOVE}`, `T${SAME}`, `d${GROOVE}`, 'L-', undefined, 'd기계의 정한 점으로'],
  76: [`T${THREAD}`, `T${THREAD}`, `T${PECK}`, `d${THREAD}`, `L${THREAD}`, undefined, 'S-CYCLE97'],
  77: ['T-G90', cut(TURN), `T${GROOVE}`, 'd-G90', 'L-', undefined, 'S-'],
  78: ['T-G92', cut(PASS), `T${THREAD}`, 'd-G92', 'L-G76', undefined, 'S-CYCLE97'],
  79: ['T-G94', cut(FACE), 'T-G24', 'd-G94', 'L-', undefined, 'S-'],
  32: [`T${LEAD}`, 'T-G33', 'T-G33', `d${LEAD}`, 'L-G33 K', undefined, 'S-G33 K'],
  33: ['T-G32', `T${LEAD}`, `T${LEAD}`, 'd-G32', `L${LEADK}`, undefined, `S${LEADK}`],
  34: abc('T나사를 깎는 이동(리드가 바뀜, K가 바뀌는 양)', undefined, 'L-', undefined, 'S나사를 깎는 이동(리드가 바뀜, F가 바뀌는 양)'),
  7: abc(undefined, 'd-', `L${DIA}`, undefined, 'S-DIAMON'),
  8: abc(undefined, 'd-', `L${RAD}`, undefined, 'S-DIAMOF'),
  43: abc('d-T0101', 'd-T0101', 'L길이 보정을 켬', undefined, 'S-D1'),
  49: abc('d-T0100', 'd-T0100', 'L길이 보정을 끔', undefined, 'S-D0'),
  40: abc('d=', 'd=', 'd=', 'd=', 'd='),
  80: abc('d고정 사이클을 끔', 'd고정 사이클을 끔', 'L고정 사이클을 끔', 'd고정 사이클을 끔', 'S-MCALL'),
  81: abc('d-G83', `d${DRILL}`, `L${DRILL}`, `d${DRILL}`, 'S-CYCLE81'),
  82: abc('d-G83 P', 'd바닥에서 쉬는 드릴', 'L바닥에서 쉬는 드릴', 'd바닥에서 쉬는 드릴', 'S-CYCLE82'),
  83: abc(`d${DEEP}`, `d${DEEP}`, `L${DEEP}`, `d${DEEP}`, 'S-CYCLE83'),
  84: abc(`d${TAP}`, `d${TAP}`, 'L탭(이송을 주축에 맞추지 않아 늘어나는 홀더가 있어야 함)', 'd탭(이송을 주축에 맞추지 않아 늘어나는 홀더가 있어야 함)', 'S-CYCLE84'),
  85: abc('d이송으로 나오는 보링', 'd이송으로 나오는 보링', 'L이송으로 나오는 보링', 'd이송으로 나오는 보링', 'S-CYCLE85'),
  86: abc('d-', 'd주축을 멈추고 급속으로 나오는 보링', 'L주축을 멈추고 급속으로 나오는 보링', 'd주축을 멈추고 급속으로 나오는 보링', 'S-CYCLE86'),
  87: abc('d옆면을 X로 뚫는 드릴', 'd손으로 빼는 보링', 'L-', undefined, 'S-CYCLE87'),
  88: abc('d옆면을 X로 내는 탭', 'd쉬고 손으로 빼는 보링', 'L-', undefined, 'S-CYCLE88'),
  89: abc('d옆면을 X로 뚫는 보링', 'd쉬고 이송으로 나오는 보링', 'L쉬고 이송으로 나오는 보링', 'd쉬고 이송으로 나오는 보링', 'S-CYCLE89'),
  12.1: abc(`d${POLAR}`, 'd-G112', 'L-', undefined, 'd-TRANSMIT'),
  13.1: abc('d극좌표 보간을 끔', 'd-G113', 'L-', undefined, 'd-TRAFOOF'),
  112: abc(`d${POLAR}`, `d${POLAR}`, 'L-', undefined, 'd-TRANSMIT'),
  113: abc('d극좌표 보간을 끔', 'd극좌표 보간을 끔', 'L-', undefined, 'd-TRAFOOF'),
  7.1: abc('d원통에 감음', 'd-G107', 'L-', undefined, 'd-TRACYL'),
  107: abc('d원통에 감음', 'd원통에 감음', 'L-', undefined, 'd-TRACYL'),
  68: abc('d마주 보는 공구대로 바꿈(X를 뒤집음)', undefined, 'L-', undefined, 'S-'),
  69: abc('d마주 보는 공구대를 끔', undefined, 'L-', undefined, 'S-'),
  50.2: abc('d다각형 깎기를 끔', undefined, 'L-', undefined, 'S-'),
  51.2: abc('d다각형 깎기', undefined, 'L-', undefined, 'S-'),
};
/** 밀링의 표를 그대로 쓰는 것: 축과 평면이 달라도 뜻이 같다. 나머지는 모름이다 */
const SHARED = new Set('0 1 2 3 5 5.1 5.2 5.3 9 17 18 19 28 28.1 30 30.1 31 33.1 38.2 38.3 38.4 38.5 52 53 54 55 56 57 58 59 54.1 154 59.1 59.2 59.3 61 61.1 64 65 66 66.1 67 90.1 91.1 92.1 93 153 500 700 710 601 602 641 642 643 644 645'.split(' '));
/** 뜻이 낱말에 달려 따로 보는 것 */
const APART = new Set(['4', '10', '41', '42', '50', '96', '97']);
/** 여러 번에 깎는 사이클과, 한 줄 · 두 줄 꼴이 갈리는 것 */
const MULTI = new Set([FINISH, ROUGH, ROUGHX, SAME, PECK, GROOVE, THREAD]);
/** 꼴의 보기 [두 줄, 한 줄]. A의 번호이고 C 체계면 둘을 더한다 */
const FORMS: Record<string, readonly [string, string]> = {
  [ROUGH]: ['G71 U R · G71 P Q U W F', 'G71 P Q U W D F'],
  [ROUGHX]: ['G72 W R · G72 P Q U W F', 'G72 P Q U W D F'],
  [SAME]: ['G73 U W R · G73 P Q U W F', 'G73 P Q I K U W D F'],
  [PECK]: ['G74 R · G74 X Z P Q F', 'G74 X Z I K D F'],
  [GROOVE]: ['G75 R · G75 X Z P Q F', 'G75 X Z I K D F'],
  [THREAD]: ['G76 P Q R · G76 X Z P Q F', 'G76 X Z K D A F'],
};
/** LinuxCNC의 윤곽은 O 서브루틴이다 */
const LINUX: Record<string, string> = { [FINISH]: 'O … SUB · G70 Q', [ROUGH]: 'O … SUB · G71 Q', [ROUGHX]: 'O … SUB · G72 Q', [THREAD]: 'G76 P Z I J K' };
type Form = 'two' | 'one' | 'linux';

/** 이동을 정하는 무리(Fanuc의 01번 무리)에 드는 코드. 단순 사이클의 번호는 체계마다 다르다 */
const MOTION = /^(?:[0-3]|3[2-4]|33\.1|2[014]|7[789]|9[024]|8\d|7[0-6])$/;
/** X · Z가 이동의 끝이 아닌 코드(휴지, 값 적기, 기준점, 좌표 설정, 매크로) */
const NOT_MOVED = /^(?:4|10|2[78]|28\.1|3[01]|30\.1|5[0-3]|6[56]|66\.1|92)$/;
const POS = ['X', 'Z', 'U', 'W', 'C', 'H'] as const;
/** 소수점 없는 수를 최소 단위로 읽을 수 있는 낱말 */
const LENGTHS = ['X', 'Y', 'Z', 'U', 'V', 'W', 'I', 'J', 'K', 'A', 'B', 'C', 'H', 'R'] as const;
const whole = (l: Line, c: string): boolean => {
  const v = l.w.get(c);
  return !!v && !v[1] && Number.isFinite(v[0]) && v[0] !== 0;
};
/** 밀링의 규칙 가운데 선반에서도 같은 것 */
const KEEP = new Set(['G28 · G30', 'G4 P1000', 'G4 P1.', 'G4 X', 'G4 F', 'G4', 'G10 L2', 'M98 P31001', 'M98 L', 'M98', 'M98 ↑ O', '#100', '#1000 ~', '#<name>', 'IF · WHILE · GOTO', 'O … SUB · CALL', 'O1000', 'O12345', '/N10', ',R · ,C', 'G2 · G3 R', '@ · ^', '$', 'L100', 'CYCLE · TRANS · R1=', 'G0 G1', 'X1. X2.']);
const SHARE = RULES.filter((r) => KEEP.has(r.code));

export function* latheCheck(count: number, line: (i: number) => string, was: LatheFrom, to: LatheCtl, set: PortSet, coarse: boolean): Generator<void, PortResult> {
  const from: Side = { ctl: was.ctl, sys: was.sys };
  const into: Side = { ctl: to, sys: set.sys ?? null };
  const sie = from.ctl === 'siemens';
  const rows = new Map<string, PortRow>();
  const asks = new Set<PortAsk>();
  /** 물으면 정해지는 것이 모름으로 남았다 */
  const pick = (r: Row, s: Side): Cell => {
    if (!family(s.ctl)) return r[COLS.indexOf(s.ctl as 'haas')];
    let c: Cell;
    if (s.sys) c = r[COLS.indexOf(s.sys)];
    else if (mean(r[0]) === mean(r[1]) && mean(r[1]) === mean(r[2])) c = r[0];
    if (s === into && family(to) && (mean(r[0]) !== mean(r[1]) || mean(r[1]) !== mean(r[2]))) asks.add('sys');
    return c && s.ctl === 'sieiso' ? `i${c.slice(1)}` : c;
  };
  /** 두 칸을 견주어 적는다(open = 물으면 정해지는 것). 달라졌으면 그 줄 */
  const say = (code: string, a: Cell, b: Cell, i: number, open?: PortAsk | null): PortRow | null => {
    const kind = judge(a, b);
    if (!kind) return null;
    const key = `${code}|${a}|${b}`;
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { code, from: a, to: b, kind, lines: [], ...(b === undefined && open ? { ask: open } : {}) }));
    if (r.lines[r.lines.length - 1] !== i) r.lines.push(i);
    return r;
  };
  const open = (r: Row): PortAsk | null => (family(to) && !into.sys && (r[0] || r[1] || r[2]) ? 'sys' : null);
  const put = (code: string, r: Row, i: number): PortRow | null => say(code, pick(r, from), pick(r, into), i, open(r));

  // 밀링의 규칙이 보는 상태(부르는 차례, 방언)
  const like = (c: LatheCtl): State['from'] => (c === 'sieiso' ? 'fanuc' : c);
  const st: State = { from: like(from.ctl), to: like(to), set, coarse, tool: -1, cycle: '', arc: false, flip: 0, turn: false, subs: new Map(), line: 0 };
  for (let i = 0; i < count; i++) {
    if (!(i % 4096)) yield;
    const m = /^\s*(?:N\d+\s*)?[O:]\s*(\d+)/i.exec(line(i));
    if (m && !st.subs.has(Number(m[1]))) st.subs.set(Number(m[1]), i);
  }

  let units = false;
  let rotary = false;
  let peck = false;
  /** 켤 때의 상태가 아직 그대로인가: 이송 방식, 평면 */
  let fresh = true;
  let flat = true;
  /** 회전당 이송을 켜 두었는가(Sinumerik의 G96이 바꾸는 것) */
  let perRev = true;
  /** X를 지름으로 읽는가: 두 쪽 */
  const dia: [boolean | null, boolean | null] = [from.ctl !== 'linuxcnc', to === 'linuxcnc' ? false : set.radius ? false : true];
  /** 모달로 이어지는 뜻이 다른 이동 */
  let carry: PortRow[] = [];
  /** 보내는 쪽에서 나사(G32 · G92 …)가 켜져 있는가: 뒤의 줄의 F도 리드다 */
  let threading = false;
  /** 켜 둔 것이 두 쪽에서 모두 이송 직선이 아닌 사이클인가(G1의 귀 낱말을 볼 때) */
  let motion = '0';
  /** 두 줄 꼴의 첫 줄을 적어 둔 사이클 */
  const first = new Set<string>();

  for (let i = 0; i < count; i++) {
    if (!(i % 1024)) yield;
    const [text, kind] = strip(line(i), sie);
    if (kind & 1) put('( )', mill(PAREN), i);
    if (kind & 2) put(';', mill(SEMI), i);
    if (/^\s*%\s*$/.test(text)) put('%', mill(ENDS), i);
    if (!text.trim() || /^\s*%/.test(text)) continue;
    const l = wordsOf(text.replace(/^(\s*\/?\s*):/, '$1O'), sie);
    st.line = i;
    const has = (...c: string[]): boolean => c.some((k) => l.w.has(k));
    const xz = has('X', 'Z', 'U', 'W');
    const call = args(l);
    /** 이 줄에서 U · W가 증분이 아니라 여유나 절입인가 */
    let spare = false;
    /** 이 줄의 F가 이송이 아니라 리드인가 */
    let lead = false;
    let moved: PortRow[] | null = null;
    /** 여러 번에 깎는 사이클의 줄이면 그것 */
    let work = '';

    // ── G ──
    l.g.forEach((g, k) => {
      const late = l.g.slice(k + 1).some((x) => /^(?:[0-3]|3[2-4])$/.test(x));
      if (/^(?:18|17|19)$/.test(g)) flat = false;
      if (APART.has(g)) return;
      let row = T[g] ?? (SHARED.has(g) && G[g] ? mill(G[g]!) : null);
      if (!row) {
        say(`G${g}`, undefined, to === 'linuxcnc' && !LISTED.linuxcnc!.has(g) ? 'L-' : undefined, i);
        return;
      }
      let code = `G${g}`;
      if (g === '92' && !xz) {
        // 좌표 없는 G92: B · C 체계의 최고 회전수
        code = has('S') ? 'G92 S' : code;
        row = has('S') ? [undefined, `T${TOP}`, `T${TOP}`, 'd-G50 S', 'L-G96 D', undefined, 'S-LIMS='] : [`d${LATE}`, undefined, undefined, `d${LATE}`, undefined, undefined, 'S-'];
      } else if (/^(?:9[024]|2[014]|7[789])$/.test(g)) {
        if (late && g === '90') {
          // 같은 줄의 뒤에 G0 · G1이 있으면 그것이 이긴다: A 체계의 G90은 하는 일이 없고, 절대값은 X · Z라는 낱말이 말한다
          if ([from, into].some((s) => pick(row!, s) === cut(TURN) || pick(row!, s) === `d${TURN}` || pick(row!, s) === `i${TURN}`)) return;
        } else if (late || !xz) row = row.map((c) => (c && BOX.has(c.slice(1)) ? `${c[0]}${late ? LAST : LATE}` : c)) as unknown as Row;
        else if (row.some((c) => c && BOX.has(c.slice(1)))) code = `G${g} X Z`;
      }
      let [a, b] = [pick(row, from), pick(row, into)];
      const role = a?.slice(1) ?? '';
      if (MULTI.has(role) && has('P', 'Q', 'U', 'W', 'R', 'X', 'Z', 'D', 'K', 'I')) {
        const form = formOf(role, l, from.ctl, first.has(role));
        work = role;
        spare = role === ROUGH || role === ROUGHX || role === SAME;
        lead = role === THREAD;
        code = `G${g} ${[...l.w.keys()].filter((c) => !'NOFSTM'.includes(c)).join(' ')}`;
        if (form === 'two' && !has('X', 'Z') && !(has('P') && has('Q') && spare)) first.add(role);
        if (to === 'fanuc' && role !== FINISH) asks.add('pair');
        b = formed(role, form, b, into);
      } else if (a && PASS === a.slice(1)) lead = true;
      // LinuxCNC의 G70 ~ G72는 O 서브루틴의 윤곽을 Q로 부르고, G76은 한 줄에 다 적는다: 다른 꼴이면 오류로 멈춘다
      if (to === 'linuxcnc' && b && LINUX[b.slice(1)]) b = `L-${LINUX[b.slice(1)]!}`;
      const row2 = say(code, a, b, i, open(row) ?? (work && family(to) && (set.pair ?? null) === null ? 'pair' : null));
      if (/^(?:32|33|34)$/.test(g)) lead = true;
      if (/^(?:20|21|70|71|700|710)$/.test(g) && [a, b].some((c) => c && /^.(?:인치|mm)/.test(c))) units = true;
      // 여러 번에 깎는 사이클(G70 ~ G76)은 모달이 아니다: 켜 둔 이동은 그대로 이어진다. 단순 사이클의 번호도 두 쪽 모두에서 사이클이 아니면(인치 · 절대값 · 최고 회전수) 이동을 바꾸지 않는다
      if (!MOTION.test(g) || work) return;
      const box = [a, b].some((c) => c && (BOX.has(c.slice(1)) || c.includes('나사를 깎는 이동'))) || (b === undefined && family(to) && row.slice(0, 3).some((c) => c && BOX.has(c.slice(1))));
      if (!box && /^(?:9[024]|2[014]|7\d)$/.test(g)) return;
      [motion, threading] = [g, lead];
      moved = /^[0-3]$/.test(g) ? [] : [...(moved ?? []), ...(box && !late && row2 ? [row2] : [])];
    });
    if (moved) carry = moved;
    else if (carry.length && xz && !work && !l.g.some((g) => NOT_MOVED.test(g))) for (const r of carry) if (r.lines[r.lines.length - 1] !== i) r.lines.push(i);
    if (threading && xz) lead = true;

    // ── 낱말에 달린 G ──
    if (l.g.includes('50')) {
      if (has('S')) put('G50 S', [`T${TOP}`, 'T-G92 S', 'T-G92 S', `d${TOP}`, 'L-G96 D', undefined, 'S-LIMS='], i);
      if (xz) put('G50 X Z', [`T${SET}`, 'T-G92', 'T-G92', undefined, 'L-G92', undefined, 'S-'], i);
      if (!has('S') && !xz) put('G50', [undefined, undefined, undefined, undefined, 'L-', undefined, 'S-'], i);
    }
    for (const [g, what] of [['96', CSS], ['97', RPM]] as const) if (l.g.includes(g)) put(`G${g}`, abc(`d${what}`, `d${what}`, `L${what}`, undefined, `S${what}${perRev ? '' : ALSO}`), i);
    if (l.g.includes('96') && has('D')) put('G96 D', abc('d-G50 S', 'd-G50 S', `L${TOP}`, undefined, 'S-LIMS='), i);
    if (l.g.includes('41') || l.g.includes('42')) put('G41 · G42', abc('d공구 보정 번호의 노즈 반지름과 방향', 'd공구 보정 번호의 노즈 반지름과 방향', 'L공구 표의 지름과 방향(D가 없으면 쥔 공구)', undefined, 'S쥔 날(D)의 반지름과 방향'), i);
    if (l.g.includes('10') && !has('L')) put('G10 P', abc('d공구 보정 값을 적음', undefined, 'L-G10 L1', undefined, 'S-$TC_DP3'), i);
    if (l.g.includes('10') && has('L') && val(l, 'L') !== 2) put(`G10 L${l.w.get('L')![2]}`, abc(undefined, undefined, undefined, undefined, 'S-$TC_DP3'), i);

    // ── 이송 방식과 평면: 켤 때의 상태 ──
    const mode = (s: Side): boolean | null => {
      for (const g of [...l.g].reverse()) {
        const c = T[g] && pick(T[g]!, s)?.slice(1);
        if (c === FPM || c === FPR) return c === FPR;
      }
      return null;
    };
    const m = mode(from);
    if (m !== null) [fresh, perRev] = [false, m];
    if (fresh && !lead && !call && has('F') && !l.g.includes('4')) say('F0.2', FEED(from.ctl), FEED(to), i);
    if (flat && (l.g.includes('2') || l.g.includes('3')) && has('K', 'R')) put('G2 · G3 K', abc(`d${XZ}`, `d${XZ}`, 'LXY 평면(켤 때의 상태)', undefined, `d${XZ}`), i);

    // ── 낱말 ──
    if (/\bG0*7(?![\d.])/.test(text)) dia[from.ctl === 'linuxcnc' ? 0 : 1] = from.ctl === 'linuxcnc' || to === 'linuxcnc' ? true : dia[1];
    if (/\bG0*8(?![\d.])/.test(text)) dia[from.ctl === 'linuxcnc' ? 0 : 1] = from.ctl === 'linuxcnc' || to === 'linuxcnc' ? false : dia[1];
    if (sie) for (const w of text.match(/\bDIAM(?:ON|OF|90|CYCOF)\b/g) ?? []) dia[0] = w === 'DIAMON' ? true : w === 'DIAM90' ? null : false;
    // 거친 깎기의 첫 줄(P · Q가 없음)의 U는 늘 반지름인 절입이다
    if (has('X', 'U') && !call && !l.g.includes('4') && !(spare && !has('X') && !has('P', 'Q'))) {
      if (to !== 'haas' && to !== 'linuxcnc') asks.add('radius');
      say('X', xCell(from.ctl, dia[0]), xCell(to, dia[1]), i);
    }
    if (has('U', 'W') && !spare && !call && !l.g.includes('4') && !l.g.includes('10')) put('U · W', [`T${INC}`, 'T-G91', 'T-G91', `q${INC}`, 'L-G91', undefined, 'S-IC( … )'], i);
    if (has('H') && !call && !work && !l.g.includes('43')) put('H', ['TC축을 증분으로 돌림', 'T-G91 C', 'T-G91 C', undefined, 'L-', undefined, undefined], i);
    if (has('E') && !call && !l.g.includes('76')) put('E', abc(undefined, 'WF와 같은 이송', 'L-F', undefined, undefined), i);
    const go = motion === '1' && !l.g.some((g) => MOTION.test(g) && g !== '1');
    if (go && !call && !l.g.includes('4') && !l.g.includes('10') && !l.g.includes('50')) {
      if (has('R')) put('G1 R', abc('d귀를 둥글림', 'd귀를 둥글림', 'L-', 'd-', 'S-RND='), i);
      if (has('I', 'K')) put('G1 I K', abc('d귀를 자름', 'd귀를 자름', 'L-', 'd-', 'S-CHR='), i);
      if (has('A') && !/,\s*A/.test(text)) put('G1 A', abc('d각으로 적은 직선', 'd각으로 적은 직선', 'L회전축', undefined, 'S-ANG='), i);
      if (has('C') && !/,\s*C/.test(text)) put('G1 C', abc('dC축이나 귀 자르기(설정)', undefined, 'L회전축', 'd회전축', 'd회전축'), i);
    }
    if (/^8[3-57-9]$/.test(motion) && !call && !work && has(...POS, 'R', 'Q', 'K')) {
      if (has('R')) put('G83 R', abc('d처음 높이에서 R 높이까지의 거리', 'dR 높이의 좌표', 'LR 높이의 좌표', undefined, 'S-'), i);
      if (has('K')) put('G83 K', abc('d되풀이 횟수', undefined, 'L-L', undefined, 'S-'), i);
      if (whole(l, 'Q')) put('G83 Q3000', abc(`F${TINY}`, `d${TINY}`, `L${PLAIN}`, undefined, 'S-CYCLE83'), i);
      if (whole(l, 'P')) put('G83 P500', abc(`d${MS}`, `d${MS}`, `L${SEC}`, undefined, 'S-CYCLE82'), i);
      peck ||= motion === '83' || has('Q');
    }
    const tool = l.w.get('T');
    if (tool) {
      const long = tool[2].replace(/^[-+]/, '').length > 2;
      if (long) put('T0101', abc('d앞은 공구, 끝 두 자리는 보정 번호', 'd앞은 공구, 끝 두 자리는 보정 번호', 'L글자 그대로 그 번호의 공구(M6이 있어야 바꿈)', undefined, 'S글자 그대로 그 번호의 공구(보정은 D)'), i);
      else put('T1', abc('d보정 번호로 읽음(공구 번호는 0)', undefined, 'L글자 그대로 그 번호의 공구(M6이 있어야 바꿈)', undefined, 'S글자 그대로 그 번호의 공구(보정은 D)'), i);
    }
    if (sie && has('D') && !l.g.includes('41') && !l.g.includes('42')) put('D1', abc('d-T0101', 'd-T0101', 'L-', undefined, 'S쥔 공구의 날(길이와 반지름)을 켬'), i);

    // ── 소수점 없는 수 ──
    const small = (c: LatheCtl, v: boolean | null): Cell => (c === 'fanuc' || c === 'sieiso' ? size(v, c === 'sieiso' ? 'i' : 'd') : c === 'haas' ? size(v, 'H') : `d${PLAIN}`);
    if (!call && LENGTHS.some((c) => whole(l, c) && !(c === 'K' && /^8\d$/.test(motion)) && !(c === 'R' && (l.g.includes('10') || (work === SAME && !has('P', 'Q')))) && !(c === 'A' && work === THREAD) && !((c === 'X' || c === 'U') && l.g.includes('4')))) {
      if (to === 'fanuc' || to === 'haas' || to === 'sieiso') asks.add('coarse');
      say('X100', small(from.ctl, coarse), small(to, set.coarse), i, 'coarse');
    }
    if (whole(l, 'F') && !lead && !call && !l.g.includes('4')) {
      const f = (c: LatheCtl, v: boolean | null): Cell => (c === 'haas' ? size(v, 'H') : `d${PLAIN}`);
      if (to === 'haas') asks.add('feed');
      say('F100', f(from.ctl, false), f(to, set.feed), i, 'feed');
    }
    // 같은 꼴의 되풀이(G73)의 D는 횟수다
    if (whole(l, 'D') && work && work !== SAME) say('G71 D2000', family(from.ctl) ? `q${TINY}` : small(from.ctl, coarse), family(to) ? `q${TINY}` : small(to, set.coarse), i, 'coarse');
    // 주인이 없는 P: 여러 주축 가운데 하나를 고르거나 도는 공구의 회전수다(기계마다 다름)
    if (has('P') && !call && !work && !l.g.some((g) => /^(?:4|10|5\.[123]|54\.1|154|59|3[04]|33\.1|64|7\d|8\d)$/.test(g)) && !/^8\d$/.test(motion) && !l.m.some((c) => /^(?:9[789]|198|19)$/.test(c))) say('S P', undefined, undefined, i);
    if (to === 'mach3' && l.g.includes('4') && val(l, 'P') !== 0 && has('P')) asks.add('milli');

    // ── M과 밀링에서 온 규칙 ──
    for (const c of l.m) if (c !== '98') put(`M${c}`, M[c] && !['6', '19', '29'].includes(c) ? mill(M[c]!) : c === '6' ? abc(undefined, undefined, 'd공구를 바꿈', 'd공구를 바꿈', 'd공구를 바꿈') : abc(undefined, undefined, undefined, undefined, undefined), i);
    if (l.m.length > 1) say('M3 M8', 'd한 블록에 여럿', to === 'haas' ? 'd한 블록에 하나만' : family(to) ? 'd설정에 따라 한 블록에 하나나 셋까지' : 'd한 블록에 여럿', i);
    st.cycle = /^8\d$/.test(motion) ? motion : '';
    st.arc = motion === '2' || motion === '3';
    for (const r of SHARE) if (r.on(l, st)) put(r.code, mill(typeof r.as === 'function' ? r.as(st, l) : r.as), i);
    if (l.odd && !(sie && SIE_WORD.test(l.text)) && !owords(l)) say('?', undefined, undefined, i);
    rotary ||= has('C', 'H');
  }

  /** 받는 쪽이 그 꼴을 받는가 */
  function formed(role: string, form: Form, b: Cell, s: Side): Cell {
    if (!b || b.slice(1) !== role) return b;
    if (role === FINISH) return form === 'linux' ? `${b[0]}-G70 P Q` : b;
    const [two, one] = FORMS[role]!;
    const up = (t: string): string => (family(s.ctl) && s.sys === 'C' ? t.replace(/G7(\d)/g, (_, d: string) => `G7${Number(d) + 2}`) : t);
    if (s.ctl === 'haas') return form === 'one' ? b : `q-${one}`;
    if (!family(s.ctl)) return b;
    if (form === 'linux') return `${b[0]}-${up(set.pair === false ? one : two)}`;
    // ISO 모드의 꼴은 두 줄이다(검색 요지). Fanuc은 기계마다 다르다(0i · 16 · 18 · 21 · 30i는 두 줄, 10 · 11 · 15는 한 줄 — 검색 요지)
    const pair = s.ctl === 'sieiso' ? true : set.pair;
    if (pair === null || pair === undefined) return undefined;
    return pair === (form === 'two') ? b : `q-${up(pair ? two : one)}`;
  }

  const rank = { other: 0, none: 1, maybe: 2 };
  const order: readonly PortAsk[] = ['sys', 'radius', 'pair', 'coarse', 'feed', 'milli'];
  return {
    rows: [...rows.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.lines[0]! - b.lines[0]!),
    asks: order.filter((k) => asks.has(k)),
    unitless: !units,
    rotary,
    peck,
  };
}

/** 켤 때의 이송 방식 */
const FEED = (c: LatheCtl): Cell => (c === 'linuxcnc' ? 'L분당 이송(켤 때의 상태)' : c === 'mach3' || c === 'siemens' ? undefined : `${c === 'sieiso' ? 'i' : 'd'}회전당 이송(켤 때의 상태)`);
const xCell = (c: LatheCtl, dia: boolean | null): Cell => (dia === null ? undefined : `${c === 'linuxcnc' ? 'L' : c === 'siemens' ? 'S' : 'd'}${dia ? DIA : RAD}`);

/** 적힌 꼴: 두 줄(첫 줄이거나 둘째 줄), 한 줄, LinuxCNC의 것 */
function formOf(role: string, l: Line, ctl: LatheCtl, begun: boolean): Form {
  if (ctl === 'linuxcnc') return 'linux';
  const has = (...c: string[]): boolean => c.some((k) => l.w.has(k));
  if (role === FINISH) return 'two';
  if (role === ROUGH || role === ROUGHX || role === SAME) return !has('P', 'Q') ? 'two' : has('D', 'I', 'K') || !begun ? 'one' : 'two';
  if (role === THREAD) return !has('X', 'Z', 'U', 'W') ? 'two' : has('K', 'D') ? 'one' : 'two';
  return has('I', 'K', 'D') ? 'one' : 'two';
}

/** 표에 적은 모든 뜻(사전을 보는 시험이 쓴다) */
export const latheMeanings = (): string[] => [
  ...new Set([
    ...Object.values(T).flatMap((r) => r.flatMap((c) => (c && c[1] !== '-' && c !== 'd=' ? [c.slice(1)] : []))),
    ...[LATE, LAST, TOP, SET, DIA, RAD, CSS, RPM, `${CSS}${ALSO}`, `${RPM}${ALSO}`, XZ, INC, 'XY 평면(켤 때의 상태)', '분당 이송(켤 때의 상태)', '회전당 이송(켤 때의 상태)'],
    ...['공구 보정 번호의 노즈 반지름과 방향', '공구 표의 지름과 방향(D가 없으면 쥔 공구)', '쥔 날(D)의 반지름과 방향', '공구 보정 값을 적음', 'C축을 증분으로 돌림', 'F와 같은 이송', '귀를 둥글림', '귀를 자름', '각으로 적은 직선', '회전축', 'C축이나 귀 자르기(설정)'],
    ...['처음 높이에서 R 높이까지의 거리', 'R 높이의 좌표', '되풀이 횟수', '앞은 공구, 끝 두 자리는 보정 번호', '글자 그대로 그 번호의 공구(M6이 있어야 바꿈)', '글자 그대로 그 번호의 공구(보정은 D)', '보정 번호로 읽음(공구 번호는 0)'],
  ]),
];
