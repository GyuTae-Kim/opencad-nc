/**
 * 410차 — 첫 이동 뒤 `G10 L2`·`L20`으로 지금 그림의 기준 작업 좌표계(처음 고른 G54 등, 고른 적이 없으면 지금 좌표계) 값을 바꾸면
 * 그림 좌표(`updateOff` — 지금 좌표계 값 − 기준 값 + G92 + G52)가 바뀐 몫을 옮기지 않아, 뒤 길이 경고 없이 옛 원점에 그려졌다(409차 셈 1).
 * 옮길지는 사용자 결정 거리라 그림은 그대로 두고 알림만 더한다.
 * - 알림: 첫 이동 뒤 기준 좌표계 값이 바뀔 때(L2·L20, LinuxCNC P0 = 지금 좌표계, 지금이 G55여도 기준 G54가 바뀌면).
 * - 알리지 않음: 첫 이동 전 G10(그림 시작 전에 값을 정함 — 옛 동작이 맞음)·기준이 아닌 좌표계·같은 값.
 * - 그림: 알린 G10 줄을 뺀 프로그램과 같음(옮기지 않음).
 */
import { describe, expect, it } from 'vitest';
import { translate } from '../site/i18n.mjs';
import { parseGcode, type GcodeOptions } from '../src/gcode';
import { moveEnd, type NcDialect } from '../src/model';

type D = 'fanuc' | 'linuxcnc';
type P = { moves: { points: ArrayLike<number>; count: number }; warnings?: string[]; warnItems?: { text: string }[] };
const MOVED = (w: string): string => `${w} 오프셋 값이 첫 이동 뒤에 바뀜 — 바뀐 몫만큼 옮기지 않고 그림`;
const PART = '첫 이동 뒤에 바뀜';

const strip = (w: string): string => w.replace(/^\d+번 줄: /, '');
const run = (d: D, body: string[]) => {
  const p = parseGcode(['G21 G17 G90', ...body, 'M30'].join('\n') + '\n', { dialect: d }) as unknown as P;
  return {
    pts: Array.from(p.moves.points, (v) => Math.round(v * 1e4) / 1e4 + 0),
    n: p.moves.count,
    warns: (p.warnings ?? (p.warnItems ?? []).map((w) => w.text)).map(strip),
  };
};

/** 알릴 것: [이름, 방언, 본문(끝에서 둘째 줄이 알릴 G10), 기준 좌표계 이름] */
const ALERT: [string, D, string[], string][] = [
  ['Fanuc G54 길 뒤 G10 L2 P1 Y5', 'fanuc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20'], 'G54'],
  ['좌표계를 고르지 않은 프로그램 — 지금 좌표계(G54)가 기준', 'fanuc', ['G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20'], 'G54'],
  ['LinuxCNC G10 L2 P0(지금 좌표계)', 'linuxcnc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P0 Y5', 'G1 X20'], 'G54'],
  ['LinuxCNC G10 L20 P1(지금 자리가 X0이 되게)', 'linuxcnc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L20 P1 X0', 'G1 X20'], 'G54'],
  [
    '지금이 G55여도 기준 G54 값이 바뀜',
    'fanuc',
    ['G10 L2 P2 X100', 'G54 G0 X0 Y0 Z5', 'G55 G0 X0 Y0', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20'],
    'G54',
  ],
  ['처음 고른 G55가 기준', 'fanuc', ['G55 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P2 Y5', 'G1 X20'], 'G55'],
];

/** 알리지 않을 것: 옛 동작이 맞음 */
const QUIET: [string, D, string[]][] = [
  ['첫 이동 전 G10 L2 P1(그림 시작 전에 값을 정함)', 'fanuc', ['G10 L2 P1 Y5', 'G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G1 X20']],
  ['첫 이동 전 LinuxCNC G10 L20', 'linuxcnc', ['G10 L20 P1 X5', 'G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G1 X20']],
  ['기준이 아닌 좌표계(G55) 값', 'fanuc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P2 Y5', 'G55 G1 X20']],
  ['기준 좌표계에 같은 값을 다시 줌', 'fanuc', ['G10 L2 P1 Y5', 'G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20']],
];

describe('410차 — 첫 이동 뒤 기준 작업 좌표계 값 바꿈은 알림(그림은 그대로)', () => {
  it.each(ALERT)('%s: 알림 하나, 그림은 그 G10 줄을 뺀 것과 같음', (_n, d, body, wcs) => {
    const got = run(d, body);
    expect(got.warns.filter((w) => w === MOVED(wcs))).toHaveLength(1);
    expect(got.warns.filter((w) => w.includes(PART))).toHaveLength(1);
    const plain = run(
      d,
      body.filter((_b, i) => i !== body.length - 2),
    );
    expect(got.n).toBe(plain.n);
    expect(got.pts).toEqual(plain.pts);
  });

  it.each(QUIET)('%s: 알리지 않음', (_n, d, body) => {
    const got = run(d, body);
    expect(got.n).toBeGreaterThan(0);
    expect(got.warns.filter((w) => w.includes(PART))).toEqual([]);
  });

  it('기준 좌표계 G10 뒤 길은 옛 원점(Y0)에 그대로 — 옮기지 않음', () => {
    const got = run('fanuc', ['G54 G0 X0 Y0 Z5', 'G1 X10 F100', 'G10 L2 P1 Y5', 'G1 X20']);
    expect(got.pts.slice(-3)).toEqual([20, 0, 5]);
  });
});

/**
 * 557차 — 작업 좌표계 원점을 일부 축만 적은 글: 적지 않은 축을 0으로 지어내지 않는다(LinuxCNC 설명서 G10 L2 「Axis words not used will not be changed.」 — 값은 그대로라 우리는 모름).
 * 전에는 `G10 L2 P1 X-300` 뒤 `G53 G0 Z0`이 작업물 Z0까지 급속으로 내려 그려지고 알림이 없었고, G55에 X만 적으면 Y·Z도 G54 값만큼 옮겨졌다.
 * 원점을 적는 다른 길(증분 G91 G10·LinuxCNC L20·Fanuc L20 = G54.1 P·매크로 변수 #5221~·Okuma VZOF·밖 원점 P0)도 같은 길이다
 */
describe('557차 — 원점을 모르는 축은 0으로 지어내지 않고, 아는 축만 그 자리로', () => {
  const part = (g: string): string[] => [`${g} G0 X0 Y0 Z5`, 'G1 Z-1 F100', 'X10', 'G0 Z5'];
  const go = (d: string, body: string[], o: GcodeOptions = {}) => {
    const p = parseGcode(['G21 G17 G90', ...body, 'M30'].join('\n') + '\n', { dialect: d as NcDialect, initialPosition: [0, 0, 50], ...o });
    const ends = Array.from({ length: p.moves.count }, (_, i) => Array.from(moveEnd(p.moves, i), (v) => Math.round(v * 1e3) / 1e3 + 0));
    return { ends, last: ends[ends.length - 1], warns: p.warnings.map((w) => strip(w).replace(/ \(모두 \d+번\)$/, '')) };
  };
  const EST = 'G53 기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라 공구 축을 안전 높이(경로 맨 위 + 여유)로 그림';
  const stay = (a: string): string => `G53 ${a} 기계 위치를 몰라 그 축은 제자리에 둠`;
  const same = (g: string, a = ''): string => `${g}${a && ` ${a}`} 오프셋 값을 몰라 G54와(과) 같은 원점으로 그림`;
  const step = (g: string, a = ''): string => `${g}${a && ` ${a}`} 오프셋 값을 몰라 G54 원점에서 적은 증분만큼 옮겨 그림`;
  const zero = (g: string, a = ''): string => `G54${a && ` ${a}`} 오프셋 값을 몰라 0으로 보고 ${g}${a && ` ${a}`} 값만큼 옮겨 그림`;
  const ALL = 'G10 L2 P1 X-300. Y-200. Z-400.';
  const APP: GcodeOptions = { machine: { offsetMm: [-300, -200, -400] } };

  // 안전 높이 = 경로 맨 위(시작 50) + 25
  it.each<[string, string, string[], string, number[], string[], GcodeOptions?]>([
    ['적지 않음', 'fanuc', [], 'G53 G0 Z0', [10, 0, 75], [EST]],
    ['X만 → Z', 'fanuc', ['G10 L2 P1 X-300.'], 'G53 G0 Z0', [10, 0, 75], [EST]],
    ['모두 → Z', 'fanuc', [ALL], 'G53 G0 Z0', [10, 0, 400], []],
    ['X·Y만 → X·Y', 'fanuc', ['G10 L2 P1 X-300. Y-200.'], 'G53 G0 X-280. Y-190.', [20, 10, 5], []],
    ['X·Y만 → X·Y·Z(한 이동)', 'fanuc', ['G10 L2 P1 X-300. Y-200.'], 'G53 G0 X-280. Y-190. Z0', [20, 10, 75], [EST]],
    ['Z만 → X·Y·Z', 'fanuc', ['G10 L2 P1 Z-400.'], 'G53 G0 X0 Y0 Z0', [10, 0, 400], [stay('X·Y')]],
    ['X·Z만 → X·Y·Z', 'fanuc', ['G10 L2 P1 X-300. Z-400.'], 'G53 G0 X-280. Y0 Z0', [20, 0, 400], [stay('Y')]],
    ['Y·Z만 → X·Y', 'fanuc', ['G10 L2 P1 Y-200. Z-400.'], 'G53 G0 X0 Y-190.', [10, 10, 5], [stay('X')]],
    ['증분 G91(앞 값을 모름)', 'fanuc', ['G91 G10 L2 P1 Z-1.', 'G90'], 'G53 G0 Z0', [10, 0, 75], [EST]],
    ['증분 G91(앞 값을 앎)', 'fanuc', [ALL, 'G91 G10 L2 P1 Z-1.', 'G90'], 'G53 G0 Z0', [10, 0, 401], []],
    ['매크로 변수 #5223', 'fanuc', ['#5223=-400.'], 'G53 G0 Z0', [10, 0, 400], []],
    ['매크로 변수 증분(앞 값을 모름)', 'fanuc', ['#5223=#5223-1.'], 'G53 G0 Z0', [10, 0, 75], [EST]],
    ['G10 안의 식(앞 값을 모름)', 'fanuc', ['G10 L2 P1 Z[#5223-5.]'], 'G53 G0 Z0', [10, 0, 75], [EST]],
    ['G10 안의 식(그 축만 모름)', 'fanuc', ['G10 L2 P1 X-300. Y-200. Z[#5223-5.]'], 'G53 G0 X-280. Y-190. Z0', [20, 10, 75], [EST]],
    ['모르는 변수를 읽은 블록 뒤에 모두 적음', 'fanuc', ['#5223=#5223-1.', '#100=#5243', ALL], 'G53 G0 Z0', [10, 0, 400], []],
    ['밖 원점 P0는 G54 값을 덮지 않고 더함', 'fanuc', [ALL, 'G10 L2 P0 X0 Y0 Z-10.'], 'G53 G0 Z0', [10, 0, 410], []],
    ['밖 원점 #5203', 'haas', [ALL, '#5203=-10.'], 'G53 G0 Z0', [10, 0, 410], []],
    ['LinuxCNC L20(기준을 모름)', 'linuxcnc', ['G10 L20 P1 X0 Y0 Z0'], 'G53 G0 Z0', [10, 0, 75], [EST]],
    ['LinuxCNC 회전 R만', 'linuxcnc', ['G10 L2 P1 R0'], 'G53 G0 Z0', [10, 0, 75], [EST]],
    ['앱 설정이 있으면 그대로', 'fanuc', ['G10 L2 P1 X-300.'], 'G53 G0 Z0', [10, 0, 400], [], APP],
  ])('G53 — %s', (_n, d, head, g53, last, warns, o) => {
    const p = go(d, [...head, ...part('G54'), g53], o);
    expect([p.last, p.warns]).toEqual([last, warns]);
    expect(p.ends).toHaveLength(5);
    for (const w of warns) for (const l of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, l), l).not.toMatch(/[가-힣]/);
  });

  it('첫 이동이 G53이어도 아는 축은 그 자리에서, 모르는 Z는 안전 높이에서 시작한다', () => {
    const p = go('fanuc', ['G10 L2 P1 X-300. Y-200.', 'G53 G0 X-280. Y-190. Z0', 'G54 G0 Z5', 'G1 Z-1 F100'], { initialPosition: undefined });
    expect([p.ends.at(-1), p.warns]).toEqual([[20, 10, -1], [EST]]);
  });

  it('X·Y·Z가 없는 G53은 전과 같다: 선반 U·W는 원점을 모르면 그리지 않고, 회전축만이면 축을 옮기지 않는다', () => {
    const turn = (head: string[]) => go('fanuc', [...head, 'G0 X50. Z5.', 'G1 Z-10. F0.1', 'G53 G0 U-5. W-5.'], { lathe: true });
    expect([turn([]).ends, turn([]).warns]).toEqual([[[25, 0, 5], [25, 0, -10]], []]);
    // 원점을 알 때의 증분 이동은 옛 동작 그대로다(557차는 건드리지 않음)
    expect(turn(['G10 L2 P1 X-300. Z-400.']).last).toEqual([22.5, 0, -15]);
    const rot = go('fanuc', [...part('G54'), 'G53 G0 B0 C0']);
    expect([rot.ends.length, rot.last, rot.warns]).toEqual([4, [10, 0, 5], ['회전축(A·B·C)은 무시함']]);
  });

  it('Okuma VZOFX만 적은 글도 같다', () => {
    const p = go('fanuc', ['G15 H1', 'VZOFX=-300', 'G0 X0 Y0 Z5', 'G53 G0 Z0']);
    expect([p.last, p.warns.slice(1)]).toEqual([[0, 0, 75], [EST]]);
  });

  // 끝점 = X10·Z5를 그 좌표계에서
  it.each<[string, string, string[], string, number[], string[], GcodeOptions?]>([
    ['G55에 X만', 'fanuc', [ALL, 'G10 L2 P2 X-180.'], 'G55', [130, 0, 5], [same('G55', 'Y·Z')]],
    ['G54에 X만', 'fanuc', ['G10 L2 P1 X-300.', 'G10 L2 P2 X-180. Y-150. Z-390.'], 'G55', [130, -150, -385], [zero('G55', 'Y·Z')]],
    ['둘 다 X·Y만', 'fanuc', ['G10 L2 P1 X-300. Y-200.', 'G10 L2 P2 X-180. Y-150.'], 'G55', [130, 50, 5], [same('G55', 'Z')]],
    ['둘 다 모두', 'fanuc', [ALL, 'G10 L2 P2 X-180. Y-150. Z-390.'], 'G55', [130, 50, 15], []],
    ['앱 설정이 적지 않은 기준 축을 채움', 'fanuc', ['G10 L2 P1 X-300.', 'G10 L2 P2 X-180. Y-150. Z-390.'], 'G55', [130, 50, 15], [], APP],
    ['증분 G91(앞 값을 모름)', 'fanuc', [ALL, 'G91 G10 L2 P2 X5.', 'G90'], 'G55', [15, 0, 5], [same('G55', 'Y·Z'), step('G55', 'X')]],
    ['증분 G91(둘 다 모름 — 같은 몫은 지워짐)', 'fanuc', ['G91 G10 L2 P1 X5.', 'G10 L2 P2 X5. Y7. Z0', 'G90'], 'G55', [10, 7, 5], [step('G55')]],
    ['확장 원점 L2 P7', 'fanuc', [ALL, 'G10 L2 P7 X-180.'], 'G54.1 P1', [130, 0, 5], [same('G54.1 P1', 'Y·Z')]],
    ['확장 원점 L20 P1(Fanuc — G54를 바꾸지 않음)', 'fanuc', [ALL, 'G10 L20 P1 X-180. Y-150. Z-390.'], 'G54.1 P1', [130, 50, 15], []],
    ['확장 원점 L20 P2(Haas G154)', 'haas', [ALL, 'G10 L20 P2 X-180. Y-150. Z-390.'], 'G154 P2', [130, 50, 15], []],
    ['매크로 변수 #5221·#5241', 'fanuc', ['#5221=-300.', '#5222=-200.', '#5223=-400.', '#5241=-180.', '#5242=-150.', '#5243=#5223+10.'], 'G55', [130, 50, 15], []],
    ['매크로 변수 #7001 = G54.1 P1', 'fanuc', [ALL, '#7001=-180.', '#7002=-150.', '#7003=-390.'], 'G54.1 P1', [130, 50, 15], []],
    ['매크로 변수 증분(앞 값을 모름)', 'fanuc', ['#5241=#5241+120.'], 'G55', [130, 0, 5], [same('G55', 'Y·Z'), step('G55', 'X')]],
    ['G10 안의 식(모두 적은 G54에서 잼)', 'fanuc', [ALL, 'G10 L2 P2 X[#5221+120.] Y#5222 Z[#5223+10.]'], 'G55', [130, 0, 15], []],
    ['G10 안의 식(모르는 G54에서 잼)', 'fanuc', ['G10 L2 P2 X[#5221+120.] Y#5222 Z#5223'], 'G55', [130, 0, 5], [same('G55', 'Y·Z'), step('G55', 'X')]],
    ['G10 안의 식(그 축만 모름)', 'fanuc', [ALL, 'G10 L2 P2 X[#5241+120.] Y-150. Z-390.'], 'G55', [130, 50, 15], [step('G55', 'X')]],
    ['G10 안의 식(증분 G91, 앞 값을 앎)', 'fanuc', [ALL, 'G10 L2 P2 X-180. Y-150. Z-390.', 'G91 G10 L2 P2 X[#5261+5.]', 'G90'], 'G55', [135, 50, 15], [step('G55', 'X')]],
    ['G10 안의 식(확장 원점 L20)', 'fanuc', [ALL, 'G10 L20 P1 X[#7001+120.] Y-150. Z-390.'], 'G54.1 P1', [130, 50, 15], [step('G54.1 P1', 'X')]],
    ['G10 안의 식(LinuxCNC L20)', 'linuxcnc', [ALL, 'G10 L20 P2 X[#5241-5] Y0 Z50'], 'G55', [15, 0, 5], [step('G55', 'X')]],
    ['LinuxCNC G59.1 = #5341', 'linuxcnc', [ALL, '#5341=-180'], 'G59.1', [130, 0, 5], [same('G59.1', 'Y·Z')]],
  ])('다른 좌표계 — %s', (_n, d, head, g, last, warns, o) => {
    const p = go(d, [...head, ...part('G54'), ...part(g)], o);
    expect([p.last, p.warns]).toEqual([last, warns]);
    for (const w of warns) for (const l of ['en', 'de', 'ja', 'zh-CN']) expect(translate(w, l), l).not.toMatch(/[가-힣]/);
  });

  it('L20은 글이 G54.1·G154를 고르지 않으면(표지 없는 LinuxCNC 글) 전처럼 지금 위치가 값이 되게, 주석 속 G54.1은 세지 않는다', () => {
    const body = ['(NO G54.1 P1)', 'G54 G0 X10 Y0 Z5', 'G10 L20 P2 X0 Y0 Z5', 'G55 G0 X1'];
    for (const d of ['iso', 'fanuc', 'linuxcnc']) expect([d, go(d, body).last]).toEqual([d, [11, 0, 5]]);
  });

  it('첫 이동 뒤 밖 원점을 바꾸면 기준 좌표계처럼 알린다(LinuxCNC P0는 지금 좌표계)', () => {
    const at = (d: string, line: string): string[] => go(d, ['G54 G0 X0 Y0 Z5', line, 'G1 X10 F100']).warns;
    expect(at('fanuc', 'G10 L2 P0 X5.')).toEqual([MOVED('EXT')]);
    expect(at('haas', '#5201=5.')).toEqual([MOVED('EXT')]);
    expect(at('linuxcnc', 'G10 L2 P0 X5')).toEqual([MOVED('G54')]);
    expect(at('linuxcnc', '#5221=5')).toEqual([MOVED('G54')]);
  });

  it('선반은 Y를 세지 않고, Fanuc 계열 선반의 둘째 변수(#5222)는 Z다', () => {
    const turn = (head: string[]) => go('fanuc', ['G18', ...head, 'G54 G0 X40. Z5.', 'G55 G0 X40. Z5.'], { lathe: true });
    expect([turn(['G10 L2 P1 X0 Z-100.', 'G10 L2 P2 X0 Z-160.']).last, turn(['G10 L2 P1 X0 Z-100.', 'G10 L2 P2 X0 Z-160.']).warns]).toEqual([[20, 0, -55], []]);
    expect(turn(['#5221=0', '#5222=-100.', '#5241=0', '#5242=-160.'])).toEqual(turn(['G10 L2 P1 X0 Z-100.', 'G10 L2 P2 X0 Z-160.']));
    expect(turn(['G10 L2 P1 Z-100.', 'G10 L2 P2 Z-160.']).warns).toEqual([same('G55', 'X')]);
    // Z만 적은 글의 G53 X0 Z0: Z는 그 자리로, X는 안전 높이로(한 이동)
    const back = go('fanuc', ['G18', 'G10 L2 P1 Z-100.', 'G54 G0 X40. Z5.', 'G1 Z0 F100', 'G53 G0 X0 Z0'], { lathe: true });
    expect([back.ends.length, back.last![2], back.warns]).toEqual([3, 100, [EST]]);
    expect(back.last![0]).toBeGreaterThan(20);
  });
});
