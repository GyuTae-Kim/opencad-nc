// 한 블록 꼴 선반 G76(351차) — Haas 선반·Fanuc 10/11 테이프 꼴 「G76 X Z K D F A P I」: K = 나사 높이(반지름), D = 첫 절입,
// A = 공구 끝 각(0~120), P = 절입 방식(P1 한 날·같은 넓이 · P2 두 날·같은 넓이 · P3 한 날·같은 깊이 · P4 두 날·같은 깊이 — Haas G 코드 설명),
// I = 테이퍼(두 블록 꼴 R과 같은 꼴). 350차까지는 좌표 블록의 K·D를 읽지 않아(두 블록 꼴 P·Q만) 끝 X 패스 하나로 그렸다.
// 패스 시작 Z는 LinuxCNC Q와 같은 기준(나사 높이 패스가 시작 Z, 얕은 패스는 (K − 깊이) × tan(A/2)만큼 시작 쪽으로 — 정한 것). 합성 프로그램으로만 시험한다
import { describe, expect, it } from 'vitest';
import { languages, translate } from '../site/i18n.mjs';
import { parseGcode } from '../src/gcode';
import { MOVE_FEED, MOVE_RAPID, moveEnd, type NcDialect, type NcProgram } from '../src/model';

const run = (g76: string, dialect: NcDialect = 'haas'): NcProgram =>
  parseGcode(`G21 G18\nG0 X30 Z5\n${g76}\nM30`, { dialect, lathe: true, initialPosition: [50, 0, 50] });
const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
/** G76 줄(3번 줄, 0부터 2)의 이동: [종류, X(반지름), Z] */
const thread = (p: NcProgram): [number, number, number][] => {
  const out: [number, number, number][] = [];
  for (let i = 0; i < p.moves.count; i++) {
    if (p.moves.line[i] !== 2) continue;
    const e = moveEnd(p.moves, i);
    out.push([p.moves.kind[i]!, r3(e[0]), r3(e[2])]);
  }
  return out;
};
const feeds = (p: NcProgram): number[] => thread(p).filter((m) => m[0] === F).map((m) => m[1]);
const warns = (p: NcProgram): string[] => p.warnings.map((w) => w.replace(/^\d+번 줄: /, '')).filter((w) => w.startsWith('G76'));
const R = MOVE_RAPID;
const F = MOVE_FEED;
// 지름 X30 → 반지름 15, 끝 X26 → 13(골), K1 → 산 14, 첫 절입 0.3
const BASE = 'G76 X26. Z-20. K1. D.3 F1.5';
const t30 = Math.tan(Math.PI / 6);
/** P1·P2: n번째 깊이 D·√n(같은 넓이) — K에서 멈춤 */
const AREA = Array.from({ length: 12 }, (_, i) => r3(13 + 1 - Math.min(1, 0.3 * Math.sqrt(i + 1))));
const A_OFF = 'G76: A(공구 끝 각)는 0~120 — 패스를 옮기지 않음';
const P_OFF = 'G76: P(절입 방식)는 1~4 — P1로 그림';

describe('한 블록 꼴 G76(Haas·Fanuc 10/11 테이프 꼴)', () => {
  it('K·D를 읽어 D·√n 깊이로 여러 번 — 끝 X 패스 하나가 아니다(A 없음 = 곧게 들어감)', () => {
    const p = run(BASE);
    expect(feeds(p)).toEqual(AREA);
    expect(thread(p).slice(0, 4)).toEqual([
      [R, 13.7, 5],
      [F, 13.7, -20],
      [R, 15, -20],
      [R, 15, 5],
    ]);
    expect(thread(p).slice(-4)).toEqual([
      [R, 13, 5],
      [F, 13, -20],
      [R, 15, -20],
      [R, 15, 5],
    ]);
    expect(warns(p)).toEqual([]);
  });

  it('A = 공구 끝 각: 한 날(P1·없음)은 얕은 패스를 (K − 깊이) × tan(A/2)만큼 시작 쪽으로 — 나사 높이 패스가 시작 Z', () => {
    const p = run(`${BASE} A60`);
    const m = thread(p);
    const z1 = r3(5 + 0.7 * t30);
    expect(m.slice(0, 5)).toEqual([
      [R, 15, z1],
      [R, 13.7, z1],
      [F, 13.7, -20],
      [R, 15, -20],
      [R, 15, 5],
    ]);
    // 둘째 패스도 같은 쪽(깊이 0.3·√2)
    expect(m[5]).toEqual([R, 15, r3(5 + (1 - 0.3 * Math.SQRT2) * t30)]);
    expect(m.slice(-4)).toEqual([
      [R, 13, 5],
      [F, 13, -20],
      [R, 15, -20],
      [R, 15, 5],
    ]);
    expect(feeds(p)).toEqual(AREA);
    expect(thread(run(`${BASE} A60 P1`))).toEqual(m);
    expect(warns(p)).toEqual([]);
  });

  it('P2 = 두 날·같은 넓이: 깊이는 P1과 같고 옮기는 쪽을 패스마다 번갈아', () => {
    const p = run(`${BASE} A60 P2`);
    const m = thread(p);
    expect(feeds(p)).toEqual(AREA);
    expect(m[0]).toEqual([R, 15, r3(5 + 0.7 * t30)]);
    expect(m[5]).toEqual([R, 15, r3(5 - (1 - 0.3 * Math.SQRT2) * t30)]);
    expect(m[10]).toEqual([R, 15, r3(5 + (1 - 0.3 * Math.sqrt(3)) * t30)]);
  });

  it('P3·P4 = 같은 깊이: 패스마다 D씩(K에서 멈춤), P4는 번갈아', () => {
    const p3 = run(`${BASE} A60 P3`);
    expect(feeds(p3)).toEqual([13.7, 13.4, 13.1, 13]);
    expect(thread(p3)[5]).toEqual([R, 15, r3(5 + 0.4 * t30)]);
    const p4 = run(`${BASE} A60 P4`);
    expect(feeds(p4)).toEqual([13.7, 13.4, 13.1, 13]);
    expect(thread(p4)[5]).toEqual([R, 15, r3(5 - 0.4 * t30)]);
    expect(thread(p4)[10]).toEqual([R, 15, r3(5 + 0.1 * t30)]);
  });

  it('I = 테이퍼(시작 반지름 − 끝 반지름, 두 블록 꼴 R과 같은 꼴), Fanuc 방언으로 읽어도 같은 길', () => {
    expect(thread(run(`${BASE} I-.5`)).slice(0, 2)).toEqual([
      [R, 13.2, 5],
      [F, 13.7, -20],
    ]);
    expect(thread(run(`${BASE} A60 P2`, 'fanuc'))).toEqual(thread(run(`${BASE} A60 P2`)));
  });

  it('A가 0~120 밖이면 옮기지 않고, P가 1~4가 아니면 P1로 — 그 줄에 경고', () => {
    const a = run(`${BASE} A130`);
    expect(thread(a)).toEqual(thread(run(BASE)));
    expect(warns(a)).toEqual([A_OFF]);
    const pp = run(`${BASE} A60 P5`);
    expect(thread(pp)).toEqual(thread(run(`${BASE} A60`)));
    expect(warns(pp)).toEqual([P_OFF]);
  });

  it('두 블록 꼴(첫 블록 P·Q·R, 둘째 블록 P·Q)은 그대로 — K·D가 없으면 한 블록 꼴로 보지 않는다', () => {
    const two = run('G76 P010060 Q100 R0.05\nG76 X26 Z-20 P1000 Q300 F1.5');
    // 첫 블록(3번 줄)은 이동 없음, 둘째 블록(4번 줄)이 D·√n 패스
    expect(thread(two)).toEqual([]);
    const f: number[] = [];
    for (let i = 0; i < two.moves.count; i++) if (two.moves.line[i] === 3 && two.moves.kind[i] === F) f.push(r3(moveEnd(two.moves, i)[0]));
    // 566차: 거친 절입은 K − 여유(1 − 0.05)까지이고 절입의 하한이 Q100(0.1)이다 — 0.3·0.424 뒤로는 0.1씩, 그 뒤 나사 높이에서 다듬질 한 번
    expect(f).toEqual([13.7, 13.576, 13.476, 13.376, 13.276, 13.176, 13.076, 13.05, 13]);
  });

  it('새 경고가 네 언어에서 한국어 없이 옮겨진다', () => {
    for (const t of [A_OFF, P_OFF]) for (const { code } of languages.filter((l: { code: string }) => l.code !== 'ko')) expect(translate(t, code), `${code}: ${t}`).not.toMatch(/[가-힣]/);
    expect(translate(A_OFF, 'en')).toBe('G76: A (tool tip angle) must be 0 to 120 — passes are not shifted');
    expect(translate(P_OFF, 'en')).toBe('G76: P (infeed method) must be 1 to 4 — drawn as P1');
  });
});
