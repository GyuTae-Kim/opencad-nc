/**
 * 643차: 돌리기 전 확인의 순수 셈(src/app/check-doc.ts) — 답의 꼴, 끝까지 읽지 못한 글, 사람이 확인할 것. 상자와 갈래마다의 답은 tests/app/check643.test.ts가 본다.
 */
import { describe, expect, it } from 'vitest';
import { lineOf, stopsOf, toolAsks, unreadGaps, withUnread } from '../src/app/check-doc';
import { parseForView } from '../src/app/payload';
import { usesOf } from '../src/kit';

const nc = (text: string, name = 'a.nc') => parseForView(name, new TextEncoder().encode(text)).nc!;

describe('답은 넷이다', () => {
  const at = (looked: boolean, count: number, gaps: number, there = true): string => lineOf('reach', { there, looked, count, seen: [['값']], gaps: Array.from({ length: gaps }, () => ['없음']) }).state;
  it('보지 못한 것이 하나라도 있으면 「걸린 것 없음」이 아니다', () => {
    // 보지 않은 줄에는 본 것을 적지 않는다(「놓은 고정구 0개에 닿는지 봤습니다」)
    expect(lineOf('fixture', { looked: false, count: 0, seen: [['값']], gaps: [['없음']] }).seen).toEqual([]);
    expect([at(true, 0, 0), at(true, 0, 1), at(false, 0, 1), at(false, 0, 0), at(true, 2, 1), at(true, 0, 0, false)]).toEqual(['clear', 'part', 'blind', 'blind', 'hit', 'none']);
  });
  it('이동 한도에서 멈췄거나 부프로그램을 찾지 못했으면 모든 갈래가 그만큼 모른다', () => {
    const gaps = unreadGaps({ notices: [{ kind: 'cut', cut: { moves: 5, line: 6, lines: 9 } }, { kind: 'missing-program', programs: ['O9'] }, { kind: 'lathe-auto' }] });
    expect(gaps.map((g) => String(g[0]).slice(0, 20))).toEqual(['줄 7에서 이동의 수가 한도에 닿아 ', '찾지 못한 부프로그램이 있습니다. 거']);
    const line = (looked: boolean, there = true) => withUnread(lineOf('holes', { there, looked, count: 0, seen: [], gaps: [] }), gaps);
    // 「이 프로그램에는 없음」도 모른다: 부프로그램에 있을 수 있다
    expect([line(true).state, line(true, false).state, withUnread(lineOf('warn', { looked: true, count: 0, seen: [], gaps: [] }), gaps).state]).toEqual(['part', 'blind', 'clear']);
  });
});

describe('사람이 확인할 것', () => {
  const TEXT = '%\nO1\nG21 G90 G17\nT1 M6\nG54 G0 X-20. Y15.\nG43 H1 Z50. (Z1)\nG0 Z-4.\nG1 X50. F300\nG0 Z50.\nM01\nT2 M6\nG0 X20. Y45.\nG43 H12 Z30.\nG1 Z-3. D7\n/G1 X25.\nM0\nG0 Z40.\nT3 M6\nG0 X0. Y0.\nG43 H3 Z5.\nG1 Z-1.\nM30\n%\n';
  it('공구마다 제 길이 보정 번호와 처음 가는 높이를 뽑는다', () => {
    const p = nc(TEXT);
    // 첫 자리(Z50)는 어디서 왔는지 몰라 이동이 아니다: 그것을 적은 줄(6번째)까지 찾는다
    expect(toolAsks(p).map((t) => [t.tool, t.h.map((x) => [x.n, x.line + 1]), t.first!.at[2], t.first!.line + 1])).toEqual([[1, [[1, 6]], 50, 6], [2, [[12, 13]], 30, 13], [3, [[3, 20]], 5, 20]]);
    // 앞 공구가 물러난 높이와 같은 높이를 적으면 이동이 되지 않지만, 처음 가는 높이는 그 줄의 것이다(다음의 R점이 아니다)
    const same = toolAsks(nc(TEXT.replace('G43 H12 Z30.\nG1 Z-3. D7', 'G43 H12 Z50.\nG98 G81 Z-3. R2. F90.')))[1]!;
    expect([same.first!.at[2], same.first!.line + 1, same.h.map((x) => x.n)]).toEqual([50, 13, [12]]);
    // 한 줄로 내려가면 그 줄의 끝이다
    expect(toolAsks(nc(TEXT.replace('G0 X20. Y45.\nG43 H12 Z30.', 'G0 G43 H12 X20. Y45. Z30.')))[1]!.first).toMatchObject({ at: [20, 45, 30], line: 11 });
    // T2로 바꾼 뒤 G43 H12 앞에서 옆으로만 간 급속에는 아직 H1이 켜져 있다. 준비표도 T2의 번호로 세지 않는다(작업 시트는 tests/app/check643.test.ts)
    expect(usesOf(p).map((u) => u.h)).toEqual([[1], [12], [3]]);
    // 앞 공구의 번호로 깎으면 그 번호가 이 공구의 것이다
    expect(toolAsks(nc(TEXT.replace('G43 H12 Z30.', 'Z30.')))[1]!.h.map((x) => x.n)).toEqual([1]);
  });
  it('옵션 스톱과 멈춤과 건너뛸 수 있는 줄. Heidenhain은 줄 번호 뒤의 /도', () => {
    expect(stopsOf(nc(TEXT))).toEqual({ stop: [15], optional: [9], skip: [14] });
    const h = nc('0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S1000\n2 L X+0 Y+0 Z+5 R0 FMAX M3\n3 /L Z-1 F100\n4 STOP\n5 L X+9 M1\n6 L Z+50 FMAX M30\n7 END PGM A MM\n', 'a.h');
    expect(stopsOf(h)).toEqual({ stop: [4], optional: [5], skip: [3] });
  });
});
