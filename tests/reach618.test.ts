/**
 * 618차: 기계의 움직이는 범위(src/reach.ts) — 기계 좌표는 프로그램에서 손으로 셈했다(원점 G54 = -500 · -250 · -450, H1 = 100).
 * 무작위 프로그램과 무작위 기계로 견준 것은 README 618차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { reachRanges, type ReachResult, type ReachSetup } from '../src/reach';

const BASE: ReachSetup = { min: [-1000, -500, -500], max: [0, 0, 0], home: [null, null, null], origins: { G54: [-500, -250, -450], G55: [-200, -250, -450], PRESET: [-500, -250, -450], 'PRESET 2': [-200, -250, -450] }, lengths: { H1: [null, null, 100], H2: [null, null, 380], T1: [null, null, 100], T2: [null, null, 380] } };
const look = (text: string, o: object = { dialect: 'fanuc' }, setup: Partial<ReachSetup> = {}, name = 'a.nc'): ReachResult => parseForView(name, new TextEncoder().encode(text), { ...o, reach: { ...BASE, ...setup } }).reach!;
const round = (v: number): number => Math.round(v * 100) / 100;
/** 넘는 줄 「줄 축쪽 넘은 값」과 축마다 가는 데 */
const says = (r: ReachResult): [string, string] => [r.overs.map((v) => `${v.line + 1} ${'XYZ'[v.axis]}${'-+'[v.side]} ${round(v.by)}`).join(', '), r.ends.map((e) => (e ? `${round(e[0].at)}~${round(e[1].at)}` : '모름')).join(' ')];
const H = 'G21 G90 G54\nT1 M6\nG43 H1 Z50.\n';

describe('기계 좌표로 바꾼 자리와 넘는 줄', () => {
  it('원점 · 길이 · 원호의 가운데 · 사이클 · 증분 · 변환을 모두 지난 뒤의 자리로 본다', () => {
    const bad: string[] = [];
    for (const [name, text, overs, ends, o, setup, file] of [
      ['고정구를 끝에 놓음. 밖에 머무는 줄은 세지 않음', `${H}G0 X-520. Y0.\nY10.\nX10.`, '4 X- 20', '-1020~-490 -250~-240 -300~-300'],
      ['긴 공구의 안전 높이', 'G21 G90 G54\nT2 M6\nG43 H2 Z100.\nX0. Y0.\nG1 Z-5. F100.', '3 Z+ 30', '-500~-500 -250~-250 -75~30'],
      ['기준점(자리를 모름)에 다녀와 같은 높이로 다시 넘음(633차)', 'G21 G90 G54\nT2 M6\nG43 H2 Z100.\nG91 G28 Z0.\nG90\nG0 Z100.', '3 Z+ 30, 6 Z+ 30', '모름 모름 30~30'],
      ['원호의 가운데만 밖', `${H}G0 X490. Y0.\nG3 X490. Y40. I0. J20. F100.`, '5 X+ 10', '-10~10 -250~-210 -300~-300'],
      ['G98이 기계 원점 높이로 돌아감', 'G21 G90 G54\nG53 G0 Z0.\nT1 M6\nG0 X0. Y0.\nG43 H1\nG98 G81 X10. Y260. Z-10. R2. F100.\nG80\nX20.', '6 Y+ 10', '-500~-480 -250~10 -360~0'],
      ['증분 부프로그램', `${H}G0 X300. Y0.\nM98 P100 L3\nM30\nO100\nG91 G0 X80.\nG90\nM99`, '8 X+ 40', '-200~40 -250~-250 -300~-300'],
      ['둘째 바이스에서만. 적지 않은 축은 앞 원점의 자리', `${H}G0 X100. Y0.\nG55\nX210.`, '6 X+ 10', '-400~10 -250~-250 -300~-300'],
      ['회전 · G52 · 거울', `${H}G68 X0. Y0. R90.\nG0 X260. Y0.\nG69\nG52 X400.\nX110. Y0.\nG52 X0.\nG51.1 X0.\nX510.`, '5 Y+ 10, 8 X+ 10, 11 X- 10', '-1010~10 -250~10 -300~-300'],
      ['절대값 G28은 작업 원점을 지남', `${H}G0 X0. Y0.\nG28 Z0.`, '', '-500~-500 -250~-250 -350~0', undefined, { home: [null, null, 0] }],
      ['글이 적은 원점과 길이', 'G21 G90\nG10 L2 P1 X-100. Y-100. Z-300.\nG10 L10 P1 R200.\nG54\nT1 M6\nG43 H1 Z150.\nG0 X110. Y0.', '6 Z+ 50, 7 X+ 10', '10~10 -100~-100 50~50'],
      ['공구를 바꾸고 G43 앞의 이동은 앞 높이 그대로', `${H}G0 X0. Y0.\nG53 G0 Z0.\nT2 M6\nX50.\nG43 H2 Z20.`, '', '-500~-450 -250~-250 -300~0'],
      ['인치 프로그램. 범위는 mm', 'G20 G90 G54\nT1 M6\nG43 H1 Z2.\nG0 X20. Y0.', '4 X+ 8', '8~8 -250~-250 -299.2~-299.2'],
      ['LinuxCNC의 G92와 L20', 'G21 G90 G54\nG53 G0 X-300 Y-100 Z-50\nG10 L20 P1 X0 Y0\nG0 X310 Y10', '4 X+ 10', '-300~10 -100~-90 -50~-50', { dialect: 'linuxcnc' }],
      ['Sinumerik: SUPA에 D0이 없으면 길이가 남음', 'G71 G90 G17 G54\nT1 D1 M6\nG0 X0 Y0 Z50\nSUPA G0 Z0\nSUPA G0 Z0 D0\nM30', '4 Z+ 100', '-500~-500 -250~-250 -300~100', { dialect: 'siemens' }, {}, 'a.mpf'],
      ['Heidenhain: TOOL CALL의 길이 · 프리셋 · M91', 'BEGIN PGM A MM\nTOOL CALL 2 Z S1000\nL X+0 Y+0 Z+100 R0 FMAX M3\nCYCL DEF 247 DATUM SETTING ~\n Q339=+2 ;DATUM NUMBER\nL X+210 R0 FMAX\nL Z+0 R0 FMAX M91\nEND PGM A MM', '3 Z+ 30, 6 X+ 10', '-500~10 -250~-250 0~30', {}, {}, 'a.h'],
      ['선반: X는 지름', 'G21 G97 S500 M3\nT0101\nG0 X210. Z2.\nG1 Z-30. F0.2', '3 X+ 10', '10~10 모름 -430~-398', { dialect: 'fanuc', lathe: true }, { min: [-300, null, -600], origins: { G54: [-240, null, -400] }, lengths: { T1: [40, null, 0] } }],
    ] as [string, string, string, string, object?, Partial<ReachSetup>?, string?][]) {
      const got = says(look(text, o, setup, file));
      if (got[0] !== overs || got[1] !== ends) bad.push(`${name}: ${got.join(' | ')}`);
    }
    expect(bad).toEqual([]);
  });

  it('넣지 않은 값이나 볼 수 없는 자리는 모름이고, 그 축을 절대값으로 다시 적으면 본다', () => {
    const r = look(`${H}G0 X0. Y0.\nG56\nX900.\nG91 X5.\nG90 G54 X10.`);
    expect([says(r), r.unknown]).toEqual([['', '-500~-490 -250~-250 -300~-300'], [2, 0, 0]]);
    // 기울인 평면 안의 X900은 어디인지 모른다. 나온 뒤 X는 다시 적은 X10부터 안다
    const tilt = look(`${H}G0 X0. Y0.\nG68.2 X0. Y0. Z0. I0. J30. K0.\nG53.1\nG0 X900. Y0. Z50.\nG69\nG0 X10.`);
    expect([says(tilt), tilt.blind, tilt.blindLine]).toEqual([['', '-500~-490 -250~-250 -300~-300'], 1, 6]);
  });

  it('매크로가 자리를 읽어 되풀이해도 두 번 읽은 것이 맞는다', () => {
    const r = look(`${H}G0 X0. Y0.\nWHILE [#5041 LT 520.] DO1\nG91 G0 X100.\nG90\nEND1\nM30`);
    expect([r.odd, says(r)[0]]).toEqual([false, '6 X+ 100']);
  });

  it('묻는 이름은 자리를 정하는 데 쓰인 원점과 길이뿐이다. 글이 값을 적은 원점과 고르기만 한 것은 묻지 않는다', () => {
    const r = look('G21 G90 G17\nG10 L2 P1 X-100. Y-100. Z-300.\nG54\nG0 X0. Y0.\nG57\nG55\nT1 M6\nG43 H1 Z50.\nM30');
    expect([r.origins, r.lengths]).toEqual([['G55'], ['H1']]);
  });
});

describe('반경 보정을 켠 이동(619차)', () => {
  const S = `G21 G90 G17 G54\n(T1 D=10.)\nT1 M6\nG43 H1 Z50.\nG0 X0. Y0.\n`;
  it('공구의 반지름만큼 옮긴 길로 본다: 모서리와 원호의 바깥, 거울, 안쪽, 선반의 노즈', () => {
    const bad: string[] = [];
    const lathe = { min: [-300, null, -430.1], origins: { G54: [-240, null, -400] }, lengths: { T1: [0, null, 0] } } as Partial<ReachSetup>;
    for (const [name, text, overs, ends, o, setup] of [
      ['네모의 바깥', `${S}G42 D1 G1 X100. Y0. F100.\nX497.\nY50.\nG40 G0 X100.`, '7 X+ 2', '-500~2 -255~-200 -300~-300'],
      ['같은 네모의 안쪽', `${S}G41 D1 G1 X100. Y0. F100.\nX503.\nY50.\nG40 G0 X100.`, '', '-500~-2 -250~-200 -300~-300'],
      ['바깥 원호 20 → 25', `${S}G0 X480. Y-40.\nG42 D1 G1 X480. Y-20. F100.\nG3 X480. Y20. I0. J20.\nG1 X400.\nG40 G0 Y60.`, '8 X+ 5', '-500~5 -290~-190 -300~-300'],
      ['거울 아래', `${S}G51.1 X0.\nG42 D1 G1 X100. Y0. F100.\nX497.\nY50.\nG40 G0 X100.`, '8 X- 2', '-1002~-500 -255~-200 -300~-300'],
      ['선반의 테이퍼 끝에서 Z가 0.234 더', 'G21 G97 S500 M3\nT0101\nG0 X50. Z5.\nG42 G1 X40. Z0. F0.2\nZ-20.\nX60. Z-30.\nG40 G0 X80.', '6 Z- 0.13', '-200~-160 모름 -430.23~-395', { dialect: 'fanuc', lathe: true, machine: { latheToolsMm: { 1: { radiusMm: 0.8, orientation: 4 } } } }, lathe],
    ] as [string, string, string, string, object?, Partial<ReachSetup>?][]) {
      const got = says(look(text, o, setup));
      if (got[0] !== overs || got[1] !== ends) bad.push(`${name}: ${got.join(' | ')}`);
    }
    expect(bad).toEqual([]);
  });

  it('원점의 범위도 옮긴 길에서 셈하고, 반지름을 모르면 적힌 자리로 보되 더 갈 수 있다고 표시한다', () => {
    const cut = 'G42 D1 G1 X100. Y0. F100.\nX400.\nY50.\nG40 G0 X100.';
    const r = look(`${S}${cut}`);
    expect([r.comp.map((c) => c.radius), r.loose, reachRanges(BASE, r, 'origin')[0]!.hi]).toEqual([[5], 0, -405]);
    const lost = look(`G21 G90 G17 G54\nT1 M6\nG43 H1 Z50.\nG0 X0. Y0.\n${cut}`);
    expect([lost.comp, lost.loose, lost.looseLine + 1, lost.ends[0]!.map((e) => [e.at, e.loose]), reachRanges(BASE, lost, 'origin')[0]!.hi]).toEqual([[], 3, 5, [[-500, undefined], [-100, true]], -400]);
  });
});

describe('기계에 넣은 반경 보정 값(620차)', () => {
  const S = 'G21 G90 G17 G54\n(T1 D=10.)\nT1 M6\nG43 H1 Z50.\nG0 X0. Y0.\n';
  const CUT = 'G42 D1 G1 X100. Y0. F100.\nX497.\nY50.\nG40 G0 X100.';
  it('넣은 값이 주석의 지름보다 앞서고, 컨트롤러마다 그 값이 든 칸의 이름으로 묻는다. 프로그램이 스스로 적은 번호는 묻지 않는다', () => {
    const bad: string[] = [];
    for (const [name, text, radii, want, o, file] of [
      ['넣지 않음', S + CUT, {}, '2 D1 5', undefined],
      ['넣은 값', S + CUT, { D1: 6 }, '3 D1 6', undefined],
      ['중심의 길로 낸 프로그램', S + CUT, { D1: 0 }, '-3 D1 ', undefined],
      ['마모 값', S + CUT, { D1: -0.05 }, '-3.05 D1 -0.05', undefined],
      ['G10으로 적은 번호', `G10 L12 P1 R4.\n${S}${CUT}`, { D1: 6 }, '1  4', undefined],
      ['인치 프로그램', 'G20 G90 G17 G54\nT1 M6\nG43 H1 Z2.\nG0 X0. Y0.\nG42 D1 G1 X4. Y0. F10.\nX19.\nY2.\nG40 G0 X4.', { D1: 5.08 }, '-12.32 D1 0.2', undefined],
      ['LinuxCNC는 공구', S + CUT.replace(' D1', ''), { T1: 6 }, '3 T1 6', { dialect: 'linuxcnc' }],
      ['Sinumerik은 공구와 날', 'G71 G90 G17 G54\nT1 D2 M6\nG0 X0 Y0 Z50\nG42 G1 X100 Y0 F100\nX497\nY50\nG40 G0 X100\nM30', { 'T1 D2': 6 }, '3 T1 D2 6', { dialect: 'siemens' }, 'a.mpf'],
      ['Heidenhain은 DR을 더함', 'BEGIN PGM A MM\nTOOL CALL 1 Z S1000 DR+0.5\nL X+0 Y+0 Z+50 R0 FMAX M3\nL X+100 Y+0 RR F100\nL X+497\nL Y+50\nL X+100 R0 FMAX\nEND PGM A MM', { T1: 6 }, '3.5 T1 6.5', {}, 'a.h'],
      ['Haas의 원형 포켓', 'G21 G90 G17 G54\nT1 M6\nG43 H1 Z50.\nG0 X480. Y0.\nG13 I30. D1 F100. Z-1.', { D1: 6 }, '4 D1 ', { dialect: 'haas' }],
    ] as [string, string, Record<string, number>, string, object?, string?][]) {
      const r = look(text, o, { radii: Object.fromEntries(Object.entries(radii).map(([k, v]) => [k, [null, null, v]])) }, file);
      const got = `${Number(r.ends[0]![1].at.toFixed(3))} ${r.radii.join()} ${r.comp.map((c) => c.radius).join()}`;
      if (got !== want) bad.push(`${name}: ${got}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('어디에 두면 다 들어가는가', () => {
  const text = `${H}G0 X-100. Y0.\nX300. Y50.\nG1 Z-30. F100.\nG53 G0 Z0.`;
  it('원점과 공구 길이의 범위. 그 끝에 두면 넘지 않고 1 mm 밖이면 넘는다', () => {
    const r = look(text);
    const rows = [...reachRanges(BASE, r, 'origin'), ...reachRanges(BASE, r, 'length')];
    expect(rows.map((x) => [x.name, 'XYZ'[x.axis], x.lo, x.hi, x.loLine + 1, x.hiLine + 1])).toEqual([
      ['G54', 'X', -900, -300, 4, 5],
      ['G54', 'Y', -500, -50, 4, 5],
      ['G54', 'Z', -570, -150, 6, 3],
      ['H1', 'Z', -20, 400, 6, 3],
    ]);
    const at = (x: number): number => look(text, undefined, { origins: { G54: [x, -250, -450] } }).overs.length;
    expect([at(-900), at(-300), at(-901), at(-299)]).toEqual([0, 0, 1, 1]);
    // 기계 좌표로 적은 G53 Z0은 여유에 넣지 않는다
    expect(r.near[2]!.map((v) => v && [v.room, v.line + 1])).toEqual([[120, 6], [300, 3]]);
  });

  it('길이를 모르면 그것만 빼고 셈하고, 프로그램이 기계보다 크면 얼마나 모자라는지 남긴다', () => {
    const setup: Partial<ReachSetup> = { lengths: {}, max: [-650, 0, 0] };
    const [x, , z] = reachRanges({ ...BASE, ...setup }, look(text, undefined, setup), 'origin');
    expect([x!.lo - x!.hi, z!.without, z!.lo]).toEqual([50, ['H1'], -Infinity]);
  });
});
