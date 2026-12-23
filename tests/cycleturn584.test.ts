/**
 * 584차 고정 사이클 가운데 회전축만 적은 블록(`B90.`)의 구멍 — 회전축을 감지 않는 보통의 화면.
 * 답은 앱 코드를 보지 않고 정한 것이다: (1) 손으로 센 구멍 수, (2) 같은 자리를 함께 적은 줄(`X10. B90.`)과 같은 이동, (3) 줄을 읽어 구멍·각·절삭 시간을 세는 작은 상태 모형.
 */
import { describe, expect, it } from 'vitest';
import { parseGcode } from '../src/gcode';
import { parseHeidenhain } from '../src/heidenhain';
import { MOVE_RAPID, type NcProgram } from '../src/model';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
type Opt = Record<string, unknown> & { sub?: string };
const HOME = { turns: true, initialPosition: [0, 0, 20] };
const G = (d: string, b: string, { sub = '', ...o }: Opt = {}): NcProgram =>
  parseGcode(`${d === 'fanuc' ? '%\nO1\n' : ''}G21 G90 G17 G94\nM3 S1000\nG0 X0 Y0 Z20.\n${b}\nM30${sub}`, { dialect: d as never, ...HOME, ...o } as never);
const T = (b: string, o: Opt = {}): NcProgram => parseGcode(`%\nO1\nG21 G18 G99\nM3 S1000\nG0 X50. Z10.\n${b}\nM30`, { dialect: 'fanuc', lathe: true, turns: true, initialPosition: [25, 0, 10], ...o } as never);
const S = (b: string, o: Opt = {}): NcProgram => parseSiemens(makeSource(`G71 G90 G17 G94\nM3 S1000 F100\nG0 X0 Y0 Z20\n${b}\nM30`), { ...HOME, ...o } as never);
const H = (b: string): NcProgram => parseHeidenhain(makeSource(`0 BEGIN PGM A MM\n1 TOOL CALL 1 Z S1000 F100\n2 L X+0 Y+0 Z+20 R0 FMAX M3\n${b}\n99 END PGM A MM`), HOME as never);

/** 이동마다의 면(적은 것이 없으면 모두 0) */
function faceOf(p: NcProgram, i: number): number[] | null {
  if (!p.faces) return [0, 0, 0];
  let k = 0;
  while (k + 1 < p.faces.move.length && p.faces.move[k + 1]! <= i) k++;
  const id = p.faces.face[k]!;
  return id < 0 ? null : id === 0 ? [0, 0, 0] : [...(p.faces.list[id]!.turn ?? [NaN])];
}
/** 구멍마다 바닥 자리와 그때의 A·B·C */
const holes = (p: NcProgram): (number | null)[][] => Array.from({ length: p.holes.count }, (_, i) => [...[0, 1, 2].map((a) => r3(p.holes.bottom[i * 3 + a]!)), ...(faceOf(p, p.holes.move[i]!) ?? [null])]);
const turnsB = (p: NcProgram): (number | null)[] => holes(p).map((h) => (h.length < 6 ? null : h[4]!));
const DEF = 'G81 X10. Y0 Z-5. R2. F100.\n';

describe('584차 회전축만 적은 블록의 구멍 — 손셈', () => {
  it('돌린 뒤 그 자리에 하나 더 뚫고, 그 구멍은 돌린 면의 것이다. LinuxCNC·Mach3은 사이클 중 회전축을 받지 않아 전과 같다', () => {
    for (const d of ['fanuc', 'haas', 'iso']) expect([d, holes(G(d, `${DEF}B90.\nB180.\nG80`))]).toEqual([d, [[10, 0, -5, 0, 0, 0], [10, 0, -5, 0, 90, 0], [10, 0, -5, 0, 180, 0]]]);
    for (const d of ['linuxcnc', 'mach3']) expect([d, G(d, `${DEF}B90.\nB180.\nG80`).holes.count]).toEqual([d, 1]);
    // 돌고 나서 R점으로 내려가는 급속도 돌린 면의 이동이다: 자리 잡기(길이 0) · R점까지 · 절삭 · 빼기
    const p = G('fanuc', `${DEF}B90.\nG80`);
    const at = Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.line[i] === 6);
    expect(at.map((i) => [p.moves.kind[i] === MOVE_RAPID, faceOf(p, i)])).toEqual([[true, [0, 90, 0]], [false, [0, 90, 0]], [true, [0, 90, 0]]]);
    // R 2에서 -5까지 7 mm를 F100으로 두 번
    expect(r3(p.stats.feedTime)).toBe(8.4);
  });

  it('뚫지 않는 것: 되풀이 0, 사이클을 끄거나 G0으로 바꾼 뒤, 축이 아닌 낱말만 적은 줄, 기준점·원점·매크로 인수의 B', () => {
    const n = (b: string, o?: Opt, d = 'fanuc'): number => G(d, b, o).holes.count;
    expect([n(`${DEF}B90. K0\nG80`), n(`${DEF}B90. L0\nG80`, {}, 'haas'), n(`${DEF}G80 B90.`), n(`${DEF}G80\nB90.`), n(`${DEF}G0 B90.`), n(`${DEF}G0 G53 B0\nG80`)]).toEqual([1, 1, 1, 1, 1, 1]);
    expect(n(`${DEF}F200.\nM8\nG4 P500\nN100\nG98\nG54\nT2\nG80`)).toBe(1);
    expect([n(`${DEF}G91 G28 B0\nG90 G80`), n(`${DEF}G92 B0\nG80`), n(`${DEF}G65 P9010 B90.\nG80`, { sub: '\nO9010\nM99' })]).toEqual([1, 1, 1]);
  });

  it('뚫는 것: 지금 각과 같은 값, F나 M을 함께 적은 줄, 정의를 K0으로 적은 뒤, 부프로그램 안, 부르는 줄, 변수와 되풀이', () => {
    const b = (body: string, o?: Opt, d = 'fanuc'): (number | null)[] => turnsB(G(d, body, o));
    expect(b(`${DEF}B0.\nG80`)).toEqual([0, 0]);
    expect(b(`${DEF}B90. F200.\nB180. M8\nG80`)).toEqual([0, 90, 180]);
    expect(b('G81 X10. Y0 Z-5. R2. F100. K0\nB0.\nB90.\nG80')).toEqual([0, 90]);
    expect(b(`${DEF}M98 P2\nG80`, { sub: '\nO2\nB90.\nB180.\nM99' })).toEqual([0, 90, 180]);
    expect(holes(G('fanuc', `${DEF}B90. M98 P2\nG80`, { sub: '\nO2\nX20.\nM99' }))).toEqual([[10, 0, -5, 0, 0, 0], [10, 0, -5, 0, 90, 0], [20, 0, -5, 0, 90, 0]]);
    expect(b(`${DEF}#1=90.\nWHILE[#1LT360.]DO1\nB#1\n#1=#1+90.\nEND1\nG80`)).toEqual([0, 90, 180, 270]);
  });

  it('G91의 되풀이는 뚫을 때마다 더 돈다: B30. K11은 30도부터 330도까지, 각의 기록도 330도에서 끝난다', () => {
    const want = Array.from({ length: 12 }, (_, i) => i * 30);
    for (const [d, w] of [['fanuc', 'K11'], ['haas', 'L11']] as const) {
      const p = G(d, `${DEF}G91 B30. ${w}\nG90 G80`);
      expect([d, turnsB(p), p.turns!.at(-3)]).toEqual([d, want, 330]);
    }
    // G90이면 같은 각에 되풀이한다
    expect(turnsB(G('fanuc', `${DEF}B30. K3\nG80`))).toEqual([0, 30, 30, 30]);
  });

  it('사이클마다 같은 자리를 함께 적은 줄과 이동·시간·구멍이 같다', () => {
    const same = (a: NcProgram, b: NcProgram): void => {
      const f = (p: NcProgram): unknown => [Array.from(p.moves.points.subarray(0, p.moves.count * 3 + 3), r3), Array.from(p.moves.time.subarray(0, p.moves.count), r3), holes(p), p.stats];
      expect(f(a)).toEqual(f(b));
      expect(a.holes.count).toBe(2);
    };
    for (const g of ['G73 Q3.', 'G74', 'G76 Q0.5', 'G81', 'G82 P1000', 'G83 Q3.', 'G84', 'G85', 'G86', 'G87 Q0.5', 'G88', 'G89 P1000']) {
      const [code, w = ''] = g.split(' ');
      const f = (l: string): NcProgram => G('fanuc', `${code} X10. Y0 Z-5. R2. ${w} F100.\n${l}\nG80`);
      same(f('B90.'), f('X10. B90.'));
    }
    same(S('MCALL CYCLE81(10,0,2,-5)\nG0 X10\nB90\nMCALL'), S('MCALL CYCLE81(10,0,2,-5)\nG0 X10\nX10 B90\nMCALL'));
  });

  it('회전축만 돌린 블록도 G66 매크로를 부른다', () => {
    const p = G('fanuc', 'G66 P9010\nX10.\nM8\nB90.\nG67\nB180.', { sub: '\nO9010\nG91 G1 Z-1. F100.\nG0 Z1.\nG90\nM99' });
    const cut = Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.kind[i] !== MOVE_RAPID);
    expect(cut.map((i) => faceOf(p, i)![1])).toEqual([0, 90]);
  });

  it('선반의 C축: 앞면 G83과 옆면 G87 — 자리를 다시 적지 않은 C90.도 구멍', () => {
    for (const g of ['G83 X40. Z-20. R2. Q5000 F0.1', 'G87 Z-15. X20. R-2. Q5000 F0.1']) {
      const p = T(`G0 C0\n${g}\nC90.\nC180.\nC270.\nG80`);
      // 선반은 면을 나누지 않아 각은 회전 기록으로 본다: 구멍의 첫 이동 앞에서 마지막으로 돈 각
      const at = Array.from({ length: p.holes.count }, (_, i) => {
        let c = NaN;
        for (let k = 0; k < p.turns!.length; k += 5) if (p.turns![k]! <= p.holes.move[i]!) c = p.turns![k + 3]!;
        return c;
      });
      expect([g, at]).toEqual([g, [0, 90, 180, 270]]);
    }
  });

  it('Siemens MCALL은 회전축만 적은 블록마다(=·DC·IC), Heidenhain M99·M89·CYCL CALL POS는 전부터 그랬다', () => {
    expect(turnsB(S('MCALL CYCLE81(10,0,2,-5)\nG0 X10\nB90\nB=DC(180)\nB=IC(90)\nG4 F1\nMCALL\nB0'))).toEqual([0, 90, 180, 270]);
    const c = '3 CYCL DEF 200 Q200=2 Q201=-5 Q206=100 Q202=5 Q210=0 Q203=0 Q204=20 Q211=0\n';
    const p = H(`${c}4 L X+10 Y+0 FMAX M99\n5 L B+90 FMAX M99\n6 L B+180 FMAX`);
    expect(turnsB(p)).toEqual([0, 90]);
    // 안전 거리로 내려가는 급속부터 돌린 면의 이동이다
    const at = Array.from({ length: p.moves.count }, (_, i) => i).filter((i) => p.moves.line[i] === 5);
    expect([p.moves.kind[at[0]!], new Set(at.map((i) => String(faceOf(p, i))))]).toEqual([MOVE_RAPID, new Set(['0,90,0'])]);
    expect(turnsB(H(`${c}4 L X+10 Y+0 FMAX M89\n5 L B+90 FMAX\n6 L IB+90 FMAX M99\n7 L B+270 FMAX`))).toEqual([0, 90, 180]);
  });
});

describe('584차 회전축만 적은 블록의 구멍 — 상태 모형과 무작위', () => {
  /** 난수(시드) */
  function rng(seed: number): { int: (a: number, b: number) => number; of: <V>(l: readonly V[]) => V; yes: (p: number) => boolean } {
    let s = seed >>> 0;
    const r = (): number => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
    return { int, of: (l) => l[int(0, l.length - 1)]!, yes: (p) => r() < p };
  }
  const whole = (v: number): number => ((v % 360) + 360) % 360;

  it('줄을 읽어 센 구멍의 수·자리·각·절삭 시간과 같다. 회전축을 감아도 같은 줄에 같은 수', () => {
    const seen = { holes: 0, only: 0, zero: 0, many: 0, sub: 0, inc: 0, off: 0, idle: 0, linux: 0, same: 0, text: 0, timed: 0 };
    for (let seed = 1; seed <= 400; seed++) {
      const g = rng(seed * 7919);
      const d = g.of(['fanuc', 'fanuc', 'haas', 'iso', 'linuxcnc'] as const);
      const never = d === 'linuxcnc';
      const L = d === 'fanuc' ? 'K' : 'L';
      const main: string[] = [];
      const sub: string[] = [];
      const want: number[][] = [];
      let [x, y, z, r, f, live, abs, sec, plain] = [0, 0, 0, 0, 100, false, true, 0, true];
      const ang = [0, 0, 0];
      /** 한 줄의 자리 낱말을 적고 상태를 옮긴다. drill이면 되풀이마다 옮긴 뒤 뚫는다 */
      const step = (to: string[], head: string, kinds: { xy: boolean; turn: boolean }, tail: string): void => {
        const words: string[] = [];
        const [dx, dy] = [g.int(-4, 4), g.int(-4, 4)];
        const which = g.int(1, 3);
        if (kinds.xy && which & 1) words.push(`X${dx}.`);
        if (kinds.xy && which & 2) words.push(`Y${dy}.`);
        const ax = g.int(0, 2);
        const da = g.yes(0.15) && abs ? ang[ax]! : g.of([-90, 30, 45, 90, 120, 180, 270, 360]);
        if (kinds.turn) words.push(`${'ABC'[ax]}${da}.`);
        if (kinds.turn && abs && whole(da) === whole(ang[ax]!)) seen.same++;
        const only = kinds.turn && !kinds.xy;
        const rep = live && !never && g.yes(0.25) ? g.of([0, 2, 3]) : 1;
        if (rep !== 1) words.push(`${L}${rep}`);
        const speed = g.yes(0.15) ? g.of([50, 100, 200]) : 0;
        if (speed) {
          words.push(`F${speed}.`);
          f = speed;
        }
        to.push([head, ...words, tail].filter(Boolean).join(' '));
        const go = (): void => {
          if (kinds.xy && which & 1) x = abs ? dx : x + dx;
          if (kinds.xy && which & 2) y = abs ? dy : y + dy;
          if (kinds.turn) ang[ax] = abs ? da : ang[ax]! + da;
        };
        if (!live || (only && never)) {
          if (live) seen.linux++;
          go();
          return;
        }
        if (only) seen.only++;
        if (rep === 0) {
          seen.zero++;
          go();
          return;
        }
        if (rep > 1) seen.many++;
        if (!abs && kinds.turn) seen.inc++;
        for (let k = 0; k < rep; k++) {
          go();
          want.push([x, y, z, ...ang.map(whole)]);
          sec += ((r - z) / f) * 60;
        }
      };
      const lines = g.int(6, 14);
      for (let k = 0; k < lines; k++) {
        const c = g.int(0, 11);
        if (!live && c < 7) {
          // 정의: 절대값으로 적는다
          abs = true;
          live = true;
          [z, r, f] = [-g.int(1, 8), g.int(1, 3), g.of([50, 100, 200])];
          const [px, py] = [g.int(-9, 9), g.int(-9, 9)];
          const code = g.of(['G81', 'G81', 'G81', 'G83', 'G85']);
          if (code !== 'G81') plain = false;
          const none = !never && g.yes(0.15);
          main.push(`G90 ${g.of(['G98', 'G99'])} ${code} X${px}. Y${py}. Z${z}. R${r}. ${code === 'G83' ? 'Q3. ' : ''}F${f}.${none ? ` ${L}0` : ''}`);
          [x, y] = [px, py];
          if (!none) {
            want.push([x, y, z, ...ang.map(whole)]);
            sec += ((r - z) / f) * 60;
          }
        } else if (c < 5) step(main, '', { xy: false, turn: true }, g.of(['', '', 'M8', '(B45.)']));
        else if (c === 5) step(main, '', { xy: true, turn: true }, '');
        else if (c === 6) step(main, '', { xy: true, turn: false }, '');
        else if (c === 7) {
          main.push(g.of(['F100.', 'M9', 'S900', 'G4 P500', 'N100', '(B90.)']));
          if (main.at(-1) === 'F100.') f = 100;
          seen.idle++;
        } else if (c === 8) {
          // LinuxCNC는 적지 않은 Z·R도 그 블록의 G90/G91로 다시 읽어(521차) 이 모형의 높이와 다르므로 절대값만
          abs = never || !abs;
          main.push(abs ? 'G90' : 'G91');
        } else if (c === 9) {
          live = false;
          main.push('G80');
          step(main, g.of(['', 'G0']), { xy: g.yes(0.5), turn: true }, '');
          seen.off++;
        } else if (c === 10 && !sub.length && !never) {
          main.push('M98 P2');
          const n = g.int(1, 3);
          for (let j = 0; j < n; j++) step(sub, '', { xy: g.yes(0.3), turn: true }, '');
          seen.sub++;
        } else {
          abs = never || !abs;
          step(main, abs ? 'G90' : 'G91', { xy: false, turn: true }, '');
        }
      }
      let text = `${d === 'fanuc' ? '%\nO1\n' : ''}G21 G90 G17 G94\nM3 S1000\nG0 X0 Y0 Z20.\n${main.join('\n')}\nG80\nM30\n${sub.length ? `O2\n${sub.join('\n')}\nM99\n` : ''}`;
      const style = g.int(0, 4);
      if (style === 1) text = text.toLowerCase();
      if (style === 2) text = text.replace(/ (?=[A-Z])/g, '');
      if (style === 3) text = text.replace(/ /g, '\t').replace(/\n/g, '\r\n');
      if (style) seen.text++;
      const read = (o: Opt): NcProgram => parseGcode(text, { dialect: d as never, ...HOME, ...o } as never);
      const p = read({});
      expect(holes(p), `${seed}\n${text}`).toEqual(want.map((h) => h.map((v) => v + 0)));
      if (plain) {
        expect(p.stats.feedTime, `${seed}\n${text}`).toBeCloseTo(sec, 3);
        seen.timed++;
      }
      const w = read({ rotary: true });
      expect(Array.from(w.holes.line.subarray(0, w.holes.count)), `${seed}\n${text}`).toEqual(Array.from(p.holes.line.subarray(0, p.holes.count)));
      seen.holes += want.length;
    }
    for (const [k, v] of Object.entries(seen)) expect([k, v > (k === 'holes' ? 1500 : 40)]).toEqual([k, true]);
  });
});
