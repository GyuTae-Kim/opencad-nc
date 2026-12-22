import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import '../src/siemens';

const has = (w: string[], s: string): boolean => w.some((x) => x.includes(s));
const G = (body: string, opts = {}) => parseGcode(`G21 G17 G90 G54\n${body}`, { initialPosition: [0, 0, 100], ...opts });

describe('안전 확인 경고', () => {
  it('H 번호가 공구 번호와 다르면(줄 번호와 함께), 끌 수 있음', () => {
    const body = `T1 M6\nS1000 M3\nG0 X0 Y0\nG43 H1 Z50\nG1 Z-1 F100\nT2 M6\nG0 X10 Y0\nG43 H1 Z50\nG1 Z-1 F100`;
    const p = G(body);
    expect(p.warnings.filter((w) => w.includes('공구 길이 보정이 H'))).toEqual(['9번 줄: T2인데 공구 길이 보정이 H1 — 번호가 맞는지 확인하십시오']);
    expect(has(G(body, { checkToolNumbers: false }).warnings, '공구 길이 보정이 H')).toBe(false);
    // 같은 블록의 T·M6·G43 H는 교환 뒤에 본다
    expect(has(G(`T3 M6 G43 H3 Z50\nS1000 M3\nG1 Z-1 F100`).warnings, '공구 길이 보정')).toBe(false);
  });

  it('D 번호가 공구 번호와 다르면', () => {
    const p = G(`T1 M6\nS1000 M3\nG43 H1 Z5\nG1 Z-1 F100\nG41 D5 X10 Y0\nX20\nG40 X30`);
    expect(has(p.warnings, 'T1인데 반경 보정이 D5')).toBe(true);
  });

  it('공구 교환 뒤 G43 없이 절삭(프로그램이 G43을 쓸 때만)', () => {
    const p = G(`T1 M6\nS1000 M3\nG43 H1 Z5\nG1 Z-1 F100\nT2 M6\nG0 X10\nZ5\nG1 Z-1 F100`);
    expect(p.warnings.filter((w) => w.includes('공구 길이 보정(G43 H) 없이'))).toEqual(['9번 줄: T2: 공구 교환 뒤 공구 길이 보정(G43 H) 없이 절삭']);
    expect(has(G(`T1 M6\nS1000 M3\nG0 Z5\nG1 Z-1 F100\nT2 M6\nG1 Z-2`).warnings, '없이 절삭')).toBe(false);
  });

  it('주축이 멈춘 채 절삭(M5·S0) — 주축을 쓰는 프로그램에서만', () => {
    const p = G(`T1 M6\nS1000 M3\nG43 H1 Z5\nG1 Z-1 F100\nM5\nG1 X10`);
    expect(p.warnings.filter((w) => w.includes('주축이 멈춘 채'))).toEqual(['7번 줄: T1: 주축이 멈춘 채(M5·M6·S0) 절삭 이동']);
    expect(has(G(`G1 Z-1 F100\nX10`).warnings, '주축')).toBe(false);
  });

  it('544차: 주축을 켜기 전 공중 접근 이송(G01 G43 Z50. — 그 공구가 주축을 켜고 한 이송보다 위)은 세지 않고, 그 아래·같은 높이의 절삭은 그 줄에서 알림', () => {
    // 실제 CAM 출력 꼴: 공구 교환 → G01 F3000 G43 Z50. H2(주축 멈춤) → S… M03 → Z6. → 절삭. 전에는 Z50 줄에 「주축이 멈춘 채 절삭 이동」
    const air = (rest: string) => parseGcode(`O1\nG21 G90 G17\nG91 G30 Z0\nT2 M6\nG90 G0 G54 X0 Y0\nG1 F3000 G43 Z50. H2\n${rest}`);
    const spin = (p: { warnings: string[] }): string[] => p.warnings.filter((w) => w.includes('주축이 멈춘 채'));
    expect(spin(air(`S1000 M3\nZ6.\nG1 Z-1 F500\nX20\nG0 Z50\nM5\nG91 G28 Z0\nM30`))).toEqual([]);
    // 공중 접근 뒤 주축을 켜기 전에 절삭 깊이로 내린 이송(같은 높이 Z-1에서 깎음) · 주축을 멈춘 뒤의 절삭은 그 줄에서
    expect(spin(air(`G1 Z-1\nS1000 M3\nX20\nG0 Z50\nM30`))).toEqual(['7번 줄: T2: 주축이 멈춘 채(M5·M6·S0) 절삭 이동']);
    expect(spin(air(`S1000 M3\nZ6.\nG1 Z-1 F500\nX20\nM5\nX40\nG0 Z50\nM30`))).toEqual(['12번 줄: T2: 주축이 멈춘 채(M5·M6·S0) 절삭 이동']);
    // 그 공구가 주축을 켜고 이송한 적이 없으면 비교할 높이가 없어 전처럼 첫 이송에서(다른 공구가 주축을 켬)
    const t2 = parseGcode(`G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\nX10\nM5\nG0 Z100\nT2 M6\nG1 F3000 G43 Z50. H2\nG1 Z-1\nX20\nM30`);
    expect(spin(t2)).toEqual(['10번 줄: T2: 주축이 멈춘 채(M5·M6·S0) 절삭 이동']);
  });

  it('급속이 가장 깊은 절삭보다 아래로', () => {
    const p = G(`S1000 M3\nG0 X0 Y0 Z5\nG1 Z-2 F100\nX10\nG0 Z-6\nG0 Z20`);
    expect(p.warnings.filter((w) => w.includes('급속 이동이 가장 깊은 절삭'))).toEqual(['6번 줄: 급속 이동이 가장 깊은 절삭(Z-2)보다 아래로 내려감']);
    expect(has(G(`S1000 M3\nG0 X0 Y0 Z5\nG1 Z-2 F100\nG0 Z5\nX20`).warnings, '급속 이동이')).toBe(false);
  });

  it('Heidenhain: 공작물(BLK FORM) 윗면보다 낮은 급속 수평 이동', () => {
    const p = parseHeidenhain(`0 BEGIN PGM T MM
1 BLK FORM 0.1 Z X+0 Y+0 Z-20
2 BLK FORM 0.2 X+100 Y+100 Z+0
3 TOOL CALL 1 Z S1000
4 L X+10 Y+10 Z+5 R0 FMAX M3
5 L Z-5 F100
6 L Z-2 FMAX
7 L X+50 FMAX
8 L Z+50 FMAX
9 END PGM T MM`);
    expect(has(p.warnings, '공작물 윗면(Z0)보다 낮은 높이에서 급속 수평 이동')).toBe(true);
  });
});

describe('563차: 답을 아는 작은 프로그램으로 견준 안전 경고(빠진 경고·헛경고)', () => {
  const of = (p: { warnings: string[] }, s: string): string[] => p.warnings.filter((w) => w.includes(s));
  type D = 'fanuc' | 'haas' | 'linuxcnc' | 'siemens' | 'iso' | 'mach3' | 'grbl';
  const run = (dialect: D, body: string) => parseGcode(body, { dialect, initialPosition: [0, 0, 100] });
  const STOP = '주축이 멈춘 채';
  const head = 'G21 G90 G17 G54\nT1 M6\nS1000 M3\nG0 X0 Y0\nG43 H1 Z20.\nG1 Z-1. F100\nX10.\nG0 Z20.\n';

  it('공구 교환(M6)이 주축을 세운 뒤 M3 없이 깎으면 그 줄에서(고치기 전 앞 공구의 M3가 이어진다고 보아 알림 없음)', () => {
    const cut = 'G0 X5.\nG43 H2 Z20.\nG1 Z-1. F100\n';
    for (const d of ['fanuc', 'haas', 'linuxcnc'] as const) expect([d, of(run(d, `${head}T2 M6\n${cut}M30`), STOP)]).toEqual([d, ['12번 줄: T2: 주축이 멈춘 채(M5·M6·S0) 절삭 이동']]);
    // 교환 뒤·같은 블록의 M3, 같은 공구의 M6(바꾸지 않음), T만 있는 줄(교환인지 모름)은 알리지 않음
    for (const t of ['T2 M6\nM3', 'T2 M6 S900 M3', 'T1 M6', 'T2']) expect([t, of(run('fanuc', `${head}${t}\n${cut.replace('H2', 'H1')}M30`), STOP)]).toEqual([t, []]);
    // 교환 뒤의 이동 상태도 회전수 0
    const p = run('fanuc', `${head}T2 M6\n${cut}M30`);
    expect(p.moves.spindle[p.moves.count - 1]).toBe(0);
  });

  it('제어기가 주축을 돌리는 강성 탭과 멈춘 채 하는 프로브는 알리지 않고, M3가 있어야 하는 LinuxCNC 탭은 알림(고치기 전 강성 탭·프로브에도 「주축이 멈춘 채」)', () => {
    const h = `${head}M5\nT3 M6\nG0 X5. Y5.\nG43 H3 Z20.\n`;
    const tap = 'G99 G84 Z-10. R2. F500.\nG80\nG0 Z20.\nM30';
    expect(of(run('fanuc', `${h}M29 S500\n${tap}`), STOP)).toEqual([]);
    expect(of(run('haas', `${h}S500\n${tap}`), STOP)).toEqual([]);
    expect(of(run('linuxcnc', `${h}S500 F500\n${tap}`), STOP)).toHaveLength(1);
    expect(of(run('linuxcnc', `${h}S500\nG33.1 Z-10 K1\nM2`), STOP)).toHaveLength(1);
    expect(of(run('fanuc', `${h}G31 Z-5. F50\nG0 Z20.\nM30`), STOP)).toEqual([]);
    expect(of(run('linuxcnc', `${h}G38.2 Z-5. F50\nG1 Z-4.\nM2`), STOP)).toEqual([]);
    // 탭 전에 주축을 멈춘 채 이송으로 내려오는 공중 접근(544차 꼴)도 알리지 않는다
    expect(of(run('fanuc', `${head}M5\nT3 M6\nG0 X5. Y5.\nG1 F3000 G43 H3 Z20.\nM29 S500\n${tap}`), STOP)).toEqual([]);
    // 탭 뒤의 이송은 다시 본다
    expect(of(run('fanuc', `${h}M29 S500\nG99 G84 Z-10. R2. F500.\nG80\nG1 X20. F100\nM30`), STOP)).toHaveLength(1);
    const s = 'G71 G90 G17 G54\nT1 D1 M6\nS1000 M3\nG0 X0 Y0 Z20\nG1 Z-1 F100\nG0 Z20\nM5\nT3 D1 M6\nG0 X5 Y5 Z2\n';
    for (const [c, n] of [['CYCLE84(10,0,2,-10,,0,5,,1.25,90,300,500)', 0], ['SPOS=0\nG331 Z-10 K1.25 S500\nG332 Z2 K1.25', 0], ['G1 Z-1 F100', 1]] as const) expect([c, of(run('siemens', `${s}${c}\nM30`), STOP).length]).toEqual([c, n]);
    const heid = (cyc: string): string =>
      `BEGIN PGM T MM\nBLK FORM 0.1 Z X+0 Y+0 Z-20\nBLK FORM 0.2 X+100 Y+100 Z+0\nTOOL CALL 1 Z S1000\nL X+20 Y+20 Z+50 R0 FMAX M3\nL Z-1 F100\nL Z+50 R0 FMAX M5\nTOOL CALL 3 Z S500\n${cyc}\nL X+50 Y+50 R0 FMAX M99\nEND PGM T MM`;
    const p = parseHeidenhain(heid('CYCL DEF 207 GEW.-BOHREN GS ~\nQ200=2 ~\nQ201=-10 ~\nQ239=+1.25 ~\nQ203=+0 ~\nQ204=50'));
    expect([p.holes.count, of(p, STOP)]).toEqual([1, []]);
  });

  it('G49로 공구 길이 보정을 끈 뒤 같은 공구로 깎으면(고치기 전 교환 뒤 한 번 켰으면 끝까지 알림 없음)', () => {
    const OFF = '공구 길이 보정을 끈(G49)';
    expect(of(run('fanuc', `${head}G49\nG1 Z-1. F100\nX0\nM30`), OFF)).toEqual(['10번 줄: T1: 공구 길이 보정을 끈(G49) 뒤 다시 켜지 않고 절삭']);
    expect(of(run('fanuc', `${head}G49\nG43 H1 Z20.\nG1 Z-1. F100\nM30`), OFF)).toEqual([]);
    expect(of(run('fanuc', `${head}G49\nG0 Z50.\nM30`), OFF)).toEqual([]);
    expect(of(run('fanuc', 'G21 G90 G49\nT1 M6\nS1000 M3\nG0 Z5.\nG1 Z-1. F100\nM30'), OFF)).toEqual([]);
  });

  it('H0(보정값 0)으로 길이 보정을 푼 채 깎으면 — 0 아닌 H를 쓰는 글에서만, LinuxCNC의 H0은 주축 공구의 값이라 빼고(566차 — 고치기 전 알림 없음)', () => {
    const H0 = '보정이 H0(보정값 0)인 채 절삭';
    const w = (d: D, body: string): string[] => of(run(d, `${head}${body}\nM30`), H0);
    expect(w('fanuc', 'G43 H0 Z20.\nG1 Z-1. F100\nX0')).toEqual(['10번 줄: T1: 공구 길이 보정이 H0(보정값 0)인 채 절삭']);
    // 혼자 적은 H0도 푼다. 다시 켜거나 급속만이면 알리지 않음
    expect(w('haas', 'G0 Z20. H0\nG1 Z-1. F100')).toHaveLength(1);
    expect(w('fanuc', 'G43 H0 Z20.\nG43 H1 Z20.\nG1 Z-1. F100')).toEqual([]);
    expect(w('fanuc', 'G43 H0 Z20.\nG0 Z50.')).toEqual([]);
    expect(w('linuxcnc', 'G43 H0 Z20.\nG1 Z-1. F100')).toEqual([]);
    // H0만 쓰는 글
    expect(of(run('fanuc', 'G21 G90 G17\nT1 M6\nS1000 M3\nG43 H0 Z20.\nG1 Z-1. F100\nM30'), H0)).toEqual([]);
    // 전에 알리던 진짜는 그대로: H0 뒤 공구를 바꾸고 G43 없이, H0 뒤 G49
    expect(of(run('fanuc', `${head}G43 H0 Z20.\nT2 M6\nM3\nG1 Z-1. F100\nM30`), '공구 길이 보정(G43 H) 없이')).toHaveLength(1);
    expect(of(run('fanuc', `${head}G43 H0 Z20.\nG49\nG1 Z-1. F100\nM30`), '공구 길이 보정을 끈(G49)')).toHaveLength(1);
  });

  it('G93(역시간)에서 F가 없는 이동은 그 줄마다 — Siemens는 F가 이어져 보지 않음(고치기 전 앞 F로 말없이 셈)', () => {
    const p = run('linuxcnc', 'G21 G90 G17\nS1000 M3\nG0 X0 Y0 Z5\nG93 G1 X10 F2\nX20\nX30 F4\nG0 X40\nG94 G1 X50 F100\nX60\nM2');
    expect(of(p, 'G93(역시간')).toEqual(['5번 줄: G93(역시간 이송)에서 F가 없는 이동 — 앞 F로 셈(LinuxCNC는 오류)']);
    expect(of(run('siemens', 'G71 G90 G17\nS1000 M3\nG0 X0 Y0 Z5\nG93 G1 X10 F2\nX20\nM30'), 'G93')).toEqual([]);
  });

  it('반경 보정을 원호로 켜거나 끄면 Fanuc 계열만 알림(고치기 전 보정 경로를 켜야만)', () => {
    const w = (d: D, body: string): string[] => of(run(d, `G21 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\n${body}\nM30`), 'Fanuc은 직선');
    const on = 'G41 D1 G2 X10 Y10 I10 J0\nG1 X20\nG40 X30';
    const off = 'G41 D1 G1 X10\nX20\nG40 G2 X30 Y-10 I0 J-10';
    expect(w('fanuc', on)).toEqual(['6번 줄: 반경 보정을 켜는(G41·G42) 이동이 원호 — Fanuc은 직선(G0·G1)이 아니면 알람']);
    expect(w('haas', off)).toEqual(['8번 줄: 반경 보정을 끄는(G40) 이동이 원호 — Fanuc은 직선(G0·G1)이 아니면 알람']);
    expect([w('linuxcnc', on), w('fanuc', 'G41 D1\nG1 X10\nG2 X20 I5\nG1 X30\nG40\nG1 Y20')]).toEqual([[], []]);
  });

  it('564차: Siemens도 반경 보정을 원호로 켜거나 끄면 알림(고치기 전 없음) — 직선으로 켜고 끄면 가운데 원호·접근 명령(G247)은 알리지 않음', () => {
    const w = (body: string): string[] => of(run('siemens', `G71 G90 G17\nT1 M6\nS1000 M3\nG0 X0 Y0 Z5\nG1 Z-1 F100\n${body}\nM30`), 'Siemens는 직선');
    const on = '6번 줄: 반경 보정을 켜는(G41·G42) 이동이 원호 — Siemens는 직선(G0·G1)이 아니면 알람';
    expect(w('G41 D1 G2 X10 Y10 I10 J0\nG1 X20\nG40 X30')).toEqual([on]);
    expect(w('G42 D1 G3 X10 Y10 CR=10\nG1 X20\nG40 X30')).toEqual([on]);
    expect(w('G41 D1 G1 X10\nX20\nG40 G2 X30 Y-10 I0 J-10')).toEqual(['8번 줄: 반경 보정을 끄는(G40) 이동이 원호 — Siemens는 직선(G0·G1)이 아니면 알람']);
    expect(w('G41 D1 G1 X10\nG2 X20 I5 J0\nG1 X30\nG40 X40')).toEqual([]);
    expect(w('G41 D1 G247 DISR=5 DISCL=2 X20 Y10 F100\nG1 X30\nG40 X40')).toEqual([]);
  });

  it('GRBL로 읽는 글의 GRBL 1.1 표에 없는 코드(고치기 전 말없이 그림) — 다른 방언·grblHAL·보내는 프로그램이 받는 M6은 알리지 않음', () => {
    const body = 'G21 G90 G17 G94 G54 G40 G49\nT1 M6\nM3 S1000\nG43 H1 G0 Z5\nG99 G81 X5 Y5 Z-3 R1 F100\nG80\nG0 Z5\nM5\nM30';
    expect(of(run('grbl', `(GRBL)\n${body}`), 'GRBL 1.1')).toEqual(['5번 줄: GRBL 1.1이 받지 않는 G43', '6번 줄: GRBL 1.1이 받지 않는 G81', '6번 줄: GRBL 1.1이 받지 않는 G99']);
    expect([of(run('grbl', `(grblHAL)\n${body}`), 'GRBL 1.1'), of(run('linuxcnc', body), 'GRBL 1.1')]).toEqual([[], []]);
    // 받는 코드만 든 글
    expect(of(run('grbl', '(GRBL)\nG21 G90 G17 G94 G54 G40 G49 G61\nM3 S1000\nG0 X0 Y0\nG43.1 Z0\nG1 Z-1 F100\nG91.1 G2 X10 I5\nG38.2 Z-5 F20\nG4 P1\nG53 G0 Z0\nG28\nG92 X0\nG92.1\nM8\nM9\nM5\nM2'), 'GRBL 1.1')).toEqual([]);
  });

  it('Heidenhain: 공작물 옆에서 윗면보다 낮게 가는 급속은 알리지 않고, 공작물 위를 지나면 알림(고치기 전 높이만 봄)', () => {
    const w = (rapid: string, from: string): string[] =>
      of(parseHeidenhain(`0 BEGIN PGM T MM\n1 BLK FORM 0.1 Z X+0 Y+0 Z-20\n2 BLK FORM 0.2 X+100 Y+100 Z+0\n3 TOOL CALL 1 Z S1000\n4 ${from}\n5 L Z-5 R0 FMAX\n6 ${rapid}\n7 L Z+50 FMAX\n8 L X+50 Y+50 R0 FMAX\n9 L Z-6 R0 F100\n10 L Z+50 FMAX\n11 END PGM T MM`), '낮은 높이에서 급속 수평');
    expect(w('L Y+80 R0 FMAX', 'L X-20 Y+0 Z+50 R0 FMAX M3')).toEqual([]);
    expect(w('L X-20 Y-20 R0 FMAX', 'L X+120 Y-20 Z+50 R0 FMAX M3')).toEqual([]);
    expect(w('L X+120 R0 FMAX', 'L X-20 Y+50 Z+50 R0 FMAX M3')).toEqual(['7번 줄: 공작물 윗면(Z0)보다 낮은 높이에서 급속 수평 이동']);
    // 모서리를 비껴 가는 대각선
    expect(w('L X+10 Y-20 R0 FMAX', 'L X-20 Y+10 Z+50 R0 FMAX M3')).toHaveLength(0);
    expect(w('L X+20 Y-10 R0 FMAX', 'L X-10 Y+20 Z+50 R0 FMAX M3')).toHaveLength(1);
  });
});
