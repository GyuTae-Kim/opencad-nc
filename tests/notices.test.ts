import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseGcode } from '../src/gcode';
import { MOVE_DRILL, moveEnd, type NcProgram } from '../src/model';
import { parseForView } from '../src/app/payload';
import { createDoc } from '../src/app/doc';
// 216차: 판단 띠 글은 문서가 있을 때만 써 doc.ts(첫 화면)에서 코어와 함께 받는 notices.ts로 옮겼다
import { noticeViews } from '../src/app/notices';
import { plainText } from '../src/app/filetext';
import { moveLimit } from '../src/app/client';
import { chainNcFiles } from '../src/index';

const r3 = (v: number): number => Math.round(v * 10000) / 10000;
const ends = (p: NcProgram): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i < p.moves.count; i++) out.push(moveEnd(p.moves, i).map(r3));
  return out;
};
const enc = new TextEncoder();

const NODOT = `%
O9000 (FANUC NO DECIMAL)
G21 G90 G17
G0 X0 Y0 Z10000
G1 X12500 Y-3000 F100
G83 X20000 Y0 Z-10000 R2000 Q2000 F50
G80
M30
%`;

const LATHE = `%
O0001 (LATHE OD)
G21 G18 G99
G50 S3000
T0101
G96 S200 M3
G0 X52. Z2.
G71 U2. R0.5
G71 P10 Q20 U0.4 W0.1 F0.25
N10 G0 X20.
G1 Z-20. F0.1
X40. Z-30.
Z-50.
N20 X52.
G70 P10 Q20
M30
%`;

describe('소수점 없는 값 = 최소 입력 단위(Fanuc DPI = 0 꼴)', () => {
  it('켜면 X12500 = 12.5 mm, Q2000 = 2 mm 쪼기, 끄면 그대로 읽고 띠로 알린다', () => {
    const off = parseGcode(NODOT);
    expect(ends(off)[0]).toEqual([12500, -3000, 10000]);
    expect(off.notices).toEqual([{ kind: 'integer-units' }]);
    expect(off.warnings.some((w) => w.includes('소수점 없는 큰 좌표가 많음'))).toBe(true);
    const on = parseGcode(NODOT, { integerUnits: true });
    expect(ends(on)[0]).toEqual([12.5, -3, 10]);
    expect(on.notices).toBeUndefined();
    // G83 Q2000 = 2mm씩: R 2 → 0 → -2 … -10
    const drills: number[] = [];
    for (let i = 0; i < on.moves.count; i++) if (on.moves.kind[i] === MOVE_DRILL) drills.push(r3(moveEnd(on.moves, i)[2]));
    expect(drills).toEqual([0, -2, -4, -6, -8, -10]);
    // inch는 0.0001, A·B·C는 0.001도
    const inch = parseGcode('G20 G90 G1 X12500 F10', { integerUnits: true, initialPosition: [0, 0, 0] });
    expect(ends(inch)[0]![0]).toBeCloseTo(1.25);
  });

  it('켜도 반복 횟수 K(고정 사이클·M98)는 그대로, 식·변수가 있는 줄의 소수점 없는 수는 최소 단위로', () => {
    const holes = (p: NcProgram): number[][] => {
      const out: number[][] = [];
      for (let h = 0; h < p.holes.count; h++) out.push([0, 1, 2].map((k) => r3(p.holes.top[h * 3 + k]!)));
      return out;
    };
    // G91 G81 … K3: 구멍 세 개(예전에는 K가 0.003 → "정수가 아님 — 한 번"으로 둘이 빠졌다)
    const k3 = parseGcode('O1\nG21 G90 G17\nG0 X0 Y0 Z10000\nG91 G99 G81 X10000 Z-5000 R-8000 K3 F100\nG90 G80\nM30', { integerUnits: true });
    expect(holes(k3)).toEqual([
      [10, 0, 2],
      [20, 0, 2],
      [30, 0, 2],
    ]);
    expect(k3.warnings.some((w) => w.includes('정수가 아님'))).toBe(false);
    // Fanuc G83 K2는 반복 두 번(Haas 최소 절입으로 바뀌지 않는다)
    const g83 = parseGcode('O1\nG21 G90 G17\nG0 X0 Y0 Z10000\nG91 G83 X10000 Y0 Z-20000 R-8000 Q5000 K2 F100\nG90 G80\nM30', { integerUnits: true });
    expect(holes(g83)).toEqual([
      [10, 0, 2],
      [20, 0, 2],
    ]);
    expect(g83.warnings.some((w) => w.includes('Haas 쪼기'))).toBe(false);
    // M98 P K: 반복 세 번
    const sub = parseGcode('O1\nG21 G90 G17\nG0 X0 Y0 Z5000\nM98 P100 K3\nM30\nO100\nG91 G1 X10000 F100\nG90\nM99', { integerUnits: true });
    expect(ends(sub).slice(-1)).toEqual([[30, 0, 5]]);
    // 느린 길(변수·식이 있는 줄): 소수점 없는 X20000은 20 mm, 변수 값은 그대로
    const slow = parseGcode('O1\nG21 G90 G17\n#1=5.\n#2=7000\nG0 X0 Y0 Z10000\nG1 X20000 Y#1 F100\nG1 X30000 Y0\nG1 X[#2] Y[2000]\nM30', { integerUnits: true });
    expect(ends(slow)).toEqual([
      [20, 5, 10],
      [30, 0, 10],
      [7000, 2000, 10],
    ]);
  });

  it('소수점을 쓴 프로그램·0·작은 정수만 있는 프로그램은 알리지 않는다', () => {
    expect(parseGcode('G21 G90\nG0 X0 Y0 Z10\nG1 X125. Y-30. F100\nX150.5\nY200.').notices).toBeUndefined();
    expect(parseGcode('G21 G90\nG0 X0 Y0 Z10\nG1 X5 Y5 F100\nX10 Y0\nX0').notices).toBeUndefined();
  });
});

describe('선반 자동 판별 띠', () => {
  it("lathe: 'auto'면 선반으로 읽고 'lathe-auto'를 단다, 고르지 않으면(라이브러리 기본) 예전처럼 경고만", () => {
    const auto = parseGcode(LATHE, { lathe: 'auto' });
    expect(auto.lathe).toBe(true);
    expect(auto.notices).toEqual([{ kind: 'lathe-auto' }]);
    expect(auto.stats.time).toBeLessThan(120);
    const plain = parseGcode(LATHE);
    expect(plain.lathe).toBeUndefined();
    expect(plain.warnings.some((w) => w.includes('선반 프로그램으로 보임'))).toBe(true);
  });

  it('화면: 기본은 자동 판별(선반 띠 + 밀링으로 읽기), 밀링으로 고르면 띠가 없다', () => {
    const res = parseForView('od.nc', enc.encode(LATHE));
    const d = createDoc('od.nc', 1, res);
    expect(res.nc!.notices).toEqual([{ kind: 'lathe-auto' }]);
    const v = noticeViews(d);
    expect(v.map((n) => n.key)).toEqual(['lathe-auto']);
    expect(v[0]!.action!.opts).toEqual({ lathe: false });
    const mill = parseForView('od.nc', enc.encode(LATHE), { lathe: false });
    expect(mill.nc!.notices).toEqual([]);
    d.dismissedNotices.add('lathe-auto');
    expect(noticeViews(d)).toEqual([]);
  });

  it('643차: 컨트롤러의 이름이 없는 CAM 파일은 어느 기계의 것인지 묻고, 고르면 그 컨트롤러로 다시 읽는다', () => {
    const d = createDoc('c.nc', 1, parseForView('c.nc', enc.encode('G90 G94 G17 G91.1\nG21\nG0 X0 Y0 Z5.\nG4 P2\nG1 Z-1. F100\nM30\n')), { units: 'mm' });
    expect(noticeViews(d).map((n) => [n.key, n.picks])).toEqual([['dialect-maybe', [['LinuxCNC', { units: 'mm', dialect: 'linuxcnc' }], ['Mach3/Mach4', { units: 'mm', dialect: 'mach3' }]]]]);
  });

  it("568차: 문턱 바로 밑인 글(T0101 + 드릴 사이클)은 밀링 그대로 읽고 'lathe-maybe' 띠로 「선반으로 읽기」를 준다 — 전에는 아무 말이 없었다", () => {
    const drill = 'O1\nG21\nT0101\nS800 M3\nG0 X0 Z5.\nG83 Z-20. R2. Q5. F0.1\nG80\nG0 Z50.\nM30';
    const d = createDoc('d.nc', 1, parseForView('d.nc', enc.encode(drill)));
    expect(d.nc!.lathe).toBeFalsy();
    const v = noticeViews(d);
    expect(v.map((n) => [n.key, n.action?.label, n.action?.opts])).toEqual([['lathe-maybe', '선반으로 읽기', { lathe: true }]]);
    expect(parseForView('d.nc', enc.encode(drill), { lathe: true }).nc!.notices).toEqual([]);
    expect(parseForView('d.nc', enc.encode(drill), { lathe: false }).nc!.notices).toEqual([]);
    // 밀링이라 말하는 글에는 뜨지 않는다: 공구 교환 M6·길이 보정·G17·Y 낱말(붙여 쓴 X10Y5도), T 네 자리가 없는 드릴
    for (const [a, b] of [
      ['T0101', 'T0101 M6'],
      ['S800 M3', 'G43 H1 S800 M3'],
      ['G21', 'G21 G17'],
      ['X0 Z5.', 'X0 Y5. Z5.'],
      ['X0 Z5.', 'X10Y5Z5.'],
      ['T0101', 'T1'],
    ] as const)
      expect(parseForView('d.nc', enc.encode(drill.replace(a, b))).nc!.notices, b).toEqual([]);
    expect(parseGcode(LATHE, { lathe: 'auto' }).notices).toEqual([{ kind: 'lathe-auto' }]);
    expect(parseGcode(drill).notices).toBeUndefined();
  });

  it('화면: 소수점 없는 좌표 띠는 최소 단위로 다시 읽기, Siemens는 판별 띠', () => {
    const d = createDoc('a.nc', 1, parseForView('a.nc', enc.encode(NODOT)));
    expect(noticeViews(d).map((n) => [n.key, n.action?.opts])).toEqual([['integer-units', { integerUnits: true }]]);
    const s = createDoc('s.mpf', 1, parseForView('s.mpf', enc.encode('N10 G71 G90 G0 X0 Y0 Z5\nN20 G1 X=IC(10) F100\nN30 M30')));
    expect(noticeViews(s).map((n) => [n.key, n.action?.tab])).toEqual([['dialect-siemens', 'info']]);
  });

  it('623차: Haas의 다섯 자리 M98 P는 앞자리를 되풀이로 읽고 묻는다. 고른 뜻으로 읽고, 다른 방언과 L이 있는 줄에는 묻지 않는다', () => {
    const text = (call: string): string => `O1 (HAAS)\nG21 G90\nT1 M6\nG0 X0 Y0 Z2.\n${call}\nM30\nO1001\nG91 G1 X10. F100\nG90\nM99\nO41002\nG91 G1 Y5. F100\nG90\nM99`;
    const read = (call: string, haasCalls?: string, dialect: 'haas' | 'fanuc' | 'linuxcnc' = 'haas'): [end: number[], asks: unknown[]] => {
      const p = parseGcode(text(call), { dialect, ...(haasCalls ? { machine: { haasCalls } } : {}) });
      return [moveEnd(p.moves, p.moves.count - 1).map(r3), (p.notices ?? []).filter((n) => n.kind === 'haas-calls').map(({ kind: _, ...n }) => n)];
    };
    expect(read('M98 P31001')).toEqual([[30, 0, 2], [{ call: 31001, whole: false, asked: false }]]);
    expect(read('M98 P31001', 'front')).toEqual([[30, 0, 2], [{ call: 31001, whole: false, asked: true }]]);
    // P 전체면 O31001은 이 글에 없다
    expect(read('M98 P31001', 'whole')).toEqual([[0, 0, 2], [{ call: 31001, whole: true, asked: true }]]);
    expect(parseGcode(text('M98 P31001'), { dialect: 'haas', machine: { haasCalls: 'whole' } }).notices).toContainEqual({ kind: 'missing-program', programs: ['O31001'] });
    // 그 번호가 글에 있거나, 되풀이를 L로 적었거나, Fanuc이면 물을 것이 없다
    expect(read('M98 P41002')).toEqual([[0, 5, 2], []]);
    expect(read('M98 P1001 L2')).toEqual([[20, 0, 2], []]);
    expect(read('M98 P31001', 'whole', 'fanuc')).toEqual([[30, 0, 2], []]);
    // 624차: LinuxCNC는 되풀이를 L로만 적는다. 고른 뜻과 상관없이 P 전체가 번호다
    expect(read('M98 P31001', 'front', 'linuxcnc')).toEqual([[0, 0, 2], []]);
    expect(read('M98 P1001 L2', undefined, 'linuxcnc')).toEqual([[20, 0, 2], []]);
    const d = createDoc('h.nc', 1, parseForView('h.nc', enc.encode(text('M98 P31001')), { dialect: 'haas' }));
    expect(noticeViews(d).map((n) => [n.key, n.picks])).toEqual([['haas-calls', [['O31001 한 번', 'whole'], ['O1001 3번', 'front']]]]);
    const chosen = createDoc('h.nc', 1, parseForView('h.nc', enc.encode(text('M98 P31001')), { dialect: 'haas', machine: { haasCalls: 'front' } }));
    expect(noticeViews(chosen)).toEqual([]);
  });

  it('644차: Mach3인지 Mach4인지 모르는 휴지는 묻고, 고르면 그렇게 다시 읽을 값을 준다', () => {
    const doc = (o: { machMilli?: boolean } = {}) => createDoc('m.nc', 1, parseForView('m.nc', enc.encode('(mach3_mach4_post)\nG21 G90\nG0 X0 Y0 Z5\nG4 P2\nG1 X10 F100\nM30\n'), o), o);
    expect(noticeViews(doc()).map((n) => [n.key, n.picks])).toEqual([['mach-dwell', [['Mach3(초)', { machMilli: false }], ['Mach4(1/1000초)', { machMilli: true }]]]]);
    expect(noticeViews(doc({ machMilli: true }))).toEqual([]);
  });

  it('화면: Haas로 판별하면 띠로 알린다(방언 바꾸기), 방언을 고르면 띠가 없다', () => {
    const text = '%\nO1000 (HAAS VF2)\nG20 G90 G0 X0 Y0 Z1.\nG83 Z-0.5 Q0.1 K0.05 R0.1 F5.\nG80\nM30\n%';
    const d = createDoc('h.nc', 1, parseForView('h.nc', enc.encode(text)));
    const v = noticeViews(d);
    expect(v.map((n) => [n.key, n.action?.tab])).toEqual([['dialect-haas', 'info']]);
    expect(plainText(v[0]!.text)).toContain('G73·G83의 K는 최소 절입');
    expect(parseGcode(text, { dialect: 'haas' }).notices).toBeUndefined();
    expect(parseGcode(text).notices).toEqual([{ kind: 'dialect', dialect: 'haas' }]);
  });
});

describe('638차: 이동 한도에서 멈추면 어디까지 읽었는지 띠로 알린다', () => {
  afterEach(() => vi.unstubAllGlobals());
  const cut = (name: string, bytes: Uint8Array, o: { maxMoves?: number; full?: boolean } = { maxMoves: 3 }): [string, string | undefined, unknown] | null => {
    const v = noticeViews(createDoc(name, 0, parseForView(name, bytes, o), o)).find((n) => n.key === 'cut');
    return v ? [plainText(v.text), v.action?.label, v.action?.opts] : null;
  };
  const G = 'G21 G90\nG0 X0 Y0 Z5\nG1 Z0 F100\nX10\nY10\nX0\nY0\nM30\n';
  const said = (n: number, all: number, at: number): string => `이동이 많아 ${n}개까지만 읽었습니다. 모두 ${all}줄 가운데 ${at}번째 줄에서 멈췄고, 그 뒤의 길과 시간은 들어 있지 않습니다.`;
  it('G-code · Heidenhain · 차례로 이은 글(한도는 이은 것 모두에). 끝까지 읽은 글에는 단추가 없다', () => {
    const H = 'BEGIN PGM A MM\nTOOL CALL 1 Z S2000\nL X+0 Y+0 Z+5 R0 FMAX M3\nL Z-1 F200\nL X+10\nL Y+10\nL X+0\nEND PGM A MM\n';
    const more = { maxMoves: 3, full: true };
    expect(cut('a.nc', enc.encode(G))).toEqual([said(3, 8, 5), '끝까지 읽기', more]);
    expect(cut('a.nc', enc.encode(G), more)).toEqual([said(3, 8, 5), undefined, undefined]);
    expect(cut('a.nc', enc.encode(G), {})).toBeNull();
    expect(cut('a.h', enc.encode(H))?.[0]).toMatch(/^이동이 많아 3개까지만 읽었습니다\. 모두 8줄 가운데 6번째 줄/);
    const two = chainNcFiles([[{ name: 'a.nc', bytes: enc.encode(G) }], [{ name: 'b.nc', bytes: enc.encode(G) }]]);
    const both = parseForView('a.nc', two, { maxMoves: 7 });
    expect([both.nc!.moves.count, both.nc!.notices.find((n) => n.kind === 'cut')?.cut?.moves]).toEqual([7, 7]);
  });
  it('기기의 메모리가 4 GB 이하이거나, 메모리를 모르는 손가락 기기면 200만, 그 밖은 400만', () => {
    const at = (mem: number | undefined, coarse: boolean): number => {
      vi.stubGlobal('navigator', { deviceMemory: mem });
      vi.stubGlobal('window', { matchMedia: () => ({ matches: coarse }) });
      return moveLimit();
    };
    expect([at(8, false), at(8, true), at(4, false), at(undefined, true), at(undefined, false)]).toEqual([4_000_000, 4_000_000, 2_000_000, 2_000_000, 4_000_000]);
  });
});
