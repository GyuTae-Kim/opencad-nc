/**
 * 631차: 선반의 원점(G50 X Z · U W), 이송으로 물러나는 프로그램의 소재, Sinumerik 선반의 공구 이름 · 주축 번호 · 깎은 모양 · 펼치기. 답은 모두 손셈이다.
 * 무작위 견줌(사이클의 표에서 따로 셈한 길과 펼친 글을 따로 짠 해석기로 읽은 것)은 README 631차 문단에 있다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { cutSpeeds } from '../src/sim/load';
import { TurnEngine } from '../src/sim/turn';
import { turnComp, turnFeeds, turnJobs, turnPoints, turnStock, turnToolRows, type TurnToolTable } from '../src/sim/turn-setup';
import { sourceLine } from '../src/text';
import { sameUnfolded, type UnfoldAsk } from '../src/unfold';
import { makeFlatWords } from '../src/unfold-words';

const enc = new TextEncoder();
const read = (t: string | Uint8Array, o: object = {}) => parseForView('a.nc', typeof t === 'string' ? enc.encode(t) : t.slice(), { lathe: true, ...o } as never).nc!;
const r2 = (v: number): number => Math.round((v + 1e-4) * 100) / 100 + 0;
/** 이동마다의 끝점(지름, Z). 맨 앞은 출발점 */
const way = (nc: ReturnType<typeof read>): string => Array.from({ length: nc.moves.count + 1 }, (_, i) => `${r2(nc.moves.points[i * 3]! * 2)},${r2(nc.moves.points[i * 3 + 2]!)}`).join(' ');
const said = (nc: ReturnType<typeof read>): string[] => nc.warnItems.map((w) => `${w.line + 1}:${w.text}`);

const H = 'G21 G40 G99\n';
const CUT = 'G97 S500 M3\nG0 X52. Z2.\nG1 X40. F0.2\nZ-10.\nX52.\n';
const PATH = '52,2 40,2 40,-10 52,-10';

describe('선반의 원점(G50 X Z)', () => {
  const fanuc = (t: string, o: object = {}): ReturnType<typeof read> => read(H + t, { dialect: 'fanuc', ...o });

  it('회전 중심은 늘 프로그램의 X0이다: 시작한 자리, 지름과 반지름, B 체계와 LinuxCNC의 G92', () => {
    const want = `200,150 ${PATH} 200,150`;
    expect(way(fanuc(`G50 X200. Z150. S1500\nT0101\n${CUT}G0 X200. Z150.\nM30\n`))).toBe(want);
    expect(way(fanuc('G50 X100. Z150.\nT0101\nG97 S500 M3\nG0 X26. Z2.\nG1 X20. F0.2\nZ-10.\nX26.\nG0 X100. Z150.\nM30\n', { latheDiameter: false }))).toBe(want);
    expect(way(fanuc(`G92 X200. Z150.\nT0101\nG95\n${CUT}G0 X200. Z150.\nM30\n`, { latheSystem: 'B' }))).toBe(want);
    expect(way(read('G21 G18 G7 G90 G95\nT1 M6\nG92 X200 Z150\nG97 S500 M3\nG0 X52 Z2\nG1 X40 F0.2\nZ-10\nX52\nG0 X200 Z150\nM2\n', { dialect: 'linuxcnc' }))).toBe(want);
  });

  it('공구마다 다시 적는 G50: 같은 값이면 그대로, X가 다르면 공구의 길이 차이라 Z0이 그대로다. 기준점(G28)에서 잡아도 같다', () => {
    expect(way(fanuc(`G50 X200. Z150.\nT0101\n${CUT}G0 X200. Z150.\nG50 X200. Z150.\nT0303\n${CUT}G0 X200. Z150.\nM30\n`))).toBe(`200,150 ${PATH} 200,150 ${PATH} 200,150`);
    const other = fanuc(`G50 X200. Z150.\nT0101\n${CUT}G0 X200. Z150.\nG50 X206. Z147.\nT0303\n${CUT}G0 X206. Z147.\nG50 X200. Z150.\nT0101\n${CUT}G0 X200. Z150.\nM30\n`);
    expect(way(other)).toBe(`200,150 ${PATH} 200,150 ${PATH} 206,147 ${PATH} 200,150`);
    expect(said(other)).toEqual(['10:지금 자리와 다른 X로 원점을 다시 잡은 것은 공구를 바꿔 잰 것으로 보고 Z0을 그대로 둠']);
    // 기준점은 어디인지 몰라 어림한 높이로 그린다: 깎는 이동만 본다
    const home = fanuc(`G28 U0 W0\nG50 X200. Z150.\nT0101\n${CUT}G28 U0 W0\nG50 X206. Z147.\nT0303\n${CUT}G28 U0 W0\nM30\n`);
    expect(way(home).split(' ').filter((p) => !p.startsWith('250,'))).toEqual(`200,150 ${PATH} ${PATH}`.split(' '));
  });

  it('다음 부품으로 Z만 옮긴다: 같은 X로 다시 잡거나(시작한 자리 · 기준점), G50 W33.으로 척 쪽 33', () => {
    const next = '52,-31 40,-31 40,-43 52,-43';
    expect(way(fanuc(`G50 X200. Z150.\nT0101\n${CUT}G0 X200. Z150.\nG50 X200. Z183.\n${CUT}G0 X200. Z183.\nM30\n`))).toBe(`200,150 ${PATH} 200,150 ${next} 200,150`);
    expect(way(fanuc(`G28 U0 W0\nG50 X200. Z150.\nT0101\n${CUT}G28 U0 W0\nG50 X200. Z183.\n${CUT}G28 U0 W0\nM30\n`))).toContain(next);
    // 두 공구가 저마다 잡는 두 부품: 둘째 부품은 두 공구 모두 33만큼 척 쪽이다
    const two = (z: number): string => `G50 X200. Z${150 + z}.\nT0101\n${CUT}G0 X200. Z${150 + z}.\nG50 X206. Z${147 + z}.\nT0303\n${CUT}G0 X206. Z${147 + z}.\n`;
    expect(way(fanuc(`${two(0)}${two(33)}M30\n`))).toBe(`200,150 ${PATH} 200,150 ${PATH} 206,147 ${next} 200,150 ${next} 206,147`);
    const w = fanuc(`T0101\n${CUT}G0 X200. Z150.\nG50 W33.\n${CUT}G0 X200. Z150.\nM30\n`);
    expect([way(w), said(w)]).toEqual([`${PATH} 200,150 ${next} 200,117`, ['9:원점을 잡는 블록의 U·W는 지금 좌표에 더한 값으로 다시 잡는 것으로 읽음']]);
    // 지름을 고치는 U는 회전 중심을 옮기지 않는다
    expect(way(fanuc(`T0101\n${CUT}G0 X200. Z150.\nG50 U-0.1\n${CUT}G0 X200. Z150.\nM30\n`))).toBe(`${PATH} 200,150 ${PATH} 200,150`);
  });

  it('이어서 다시 돌리면: 시작한 자리에서 잡는 것은 처음과 같고, 증분으로 옮긴 채 끝나면 다르다', () => {
    const twice = (t: string) => fanuc(t, { again: true }).again;
    expect(twice(`G28 U0 W0\nG50 X200. Z150.\nT0101\n${CUT}G28 U0 W0\nG50 X200. Z183.\n${CUT}G28 U0 W0\nM30\n`)).toBeNull();
    expect(twice(`T0101\n${CUT}G0 X200. Z150.\nG50 W33.\n${CUT}G0 X200. Z150.\nM30\n`)).toMatchObject({ what: '출발점' });
  });
});

function cut(text: string, user: TurnToolTable = {}, stock = { outer: 30, inner: 0, back: -100, front: 0 }) {
  const nc = read(text);
  const line = (i: number): string => sourceLine(nc.source, i);
  const rows = turnToolRows(nc, line, nc.source.lineCount, user);
  const m = nc.moves;
  const engine = new TurnEngine(
    { moves: { ...m, points: turnPoints(nc, rows), arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep }, speed: cutSpeeds(m, nc.arcs, nc.timeline), feed: turnFeeds(m), guess: false, jobs: turnJobs(nc, line).at, threads: Int32Array.from(nc.threads ?? []), tools: rows.map((r) => ({ number: r.number, tool: r.tool })), stock, comp: turnComp(nc, rows, 0.0005, line), tol: 0.01 },
    false,
  );
  engine.advance({ move: m.count, frac: 0 });
  /** 축의 z마다 [안 ~ 바깥 …] */
  const at = (...zs: number[]): string[] =>
    zs.map((z) => {
      const s = engine.solid.find(z);
      const t = (z - s.z0) / (s.z1 - s.z0);
      return Array.from({ length: s.iv.length / 2 }, (_, k) => r2(s.iv[k * 2]! + (s.iv[k * 2 + 1]! - s.iv[k * 2]!) * t)).join('~');
    });
  return { nc, rows, at, hits: engine.facts.hits.length, stock: turnStock(nc, rows) };
}

describe('소재의 어림', () => {
  it('이송으로 공구를 바꾸는 자리까지 물러나도 봉의 굵기와 앞면은 깎는 길에서 정한다. 넓은 턱을 깎는 이송은 그대로 겉이다', () => {
    const face = 'T0101\nG97 S500 M3\nG0 X52. Z0.\nG1 X-1. F0.2\nG0 X52. Z2.\n';
    const od = 'G0 X46. Z2.\nG1 Z-10. F0.2\nX52.\n';
    const next = 'T0303\nG0 X46. Z2.\nG1 Z-10. F0.1\nX52.\nG0 X200. Z150.\nM30\n';
    const of = (t: string): (number | undefined)[] => {
      const { stock: s } = cut(H + t);
      return [s!.outer * 2, s!.front];
    };
    for (const back of ['G0 X200. Z150.', 'G1 X200. Z150.', 'G1 X200.\nZ150.', 'G1 X100.\nX200. Z150.', 'G1 X200.\nG0 Z150.']) expect([back, ...of(`${face}${od}${back}\n${next}`)]).toEqual([back, 52, 1]);
    expect(of(`${face}G0 X42. Z2.\nG1 Z-10. F0.2\nX102.\nG0 X200. Z150.\nM30\n`)).toEqual([102, 1]);
    // 물러난 데 말고는 겉을 말해 주는 것이 없으면 거기까지, 다만 깎은 지름의 1.5배까지
    expect(of('T0101\nG97 S500 M3\nG0 X40. Z2.\nG1 Z-10. F0.2\nX52.\nM30\n')).toEqual([52, 0]);
    expect(of('T0101\nG97 S500 M3\nG0 X40. Z2.\nG1 Z-10. F0.2\nX200.\nM30\n')).toEqual([60, 0]);
  });

  it('632차: 이송으로 물러난 뒤 G28이나 급속으로 더 가도 같다. 한 공구가 X로만 나간 것은 넓은 턱과 가릴 수 없어 그대로 겉이다', () => {
    const face = 'T0101\nG97 S500 M3\nG0 X52. Z0.\nG1 X-1. F0.2\nG0 X52. Z2.\n';
    const cutTo = (z: number, x: number): string => `G0 X46. Z2.\nG1 Z${z}. F0.2\nX${x}.\n`;
    const home = 'G28 U0 W0\n';
    const of = (t: string): (number | undefined)[] => {
      const { stock: s } = cut(H + t + 'M30\n');
      return [s!.outer * 2, s!.front];
    };
    const next = `T0303\n${cutTo(-10, 52)}${home}`;
    for (const back of [`G1 X200. Z150.\n${home}`, `G1 X200.\nZ150.\n${home}`, 'G1 X200. Z150.\nG30 U0 W0\n', 'G1 X100. Z50.\nG0 X200. Z150.\n']) expect([back, ...of(face + cutTo(-10, 52) + back + next)]).toEqual([back, 52, 1]);
    // 두 공구가 다른 Z에서 같은 X로: 같은 겉에 닿는 턱은 한 Z에만 있다
    expect(of(`${face}${cutTo(-10, 200)}${home}T0303\n${cutTo(-8, 200)}${home}`)).toEqual([52, 1]);
    expect(of(`${face}${cutTo(-9, 102)}${home}T0303\n${cutTo(-9, 102)}${home}`)).toEqual([102, 1]);
    // 뒤에서 앞으로 굵어지는 비탈은 물러나는 길이 아니다
    expect(of(`T0101\nG97 S500 M3\nG0 X52. Z-20.\nG1 X40. F0.2\nX50. Z2.\nG0 X200. Z150.\n${home}`)[0]).toBe(52);
  });
});

const S = '%_N_A_MPF\nG18 G90 G54 G71 DIAMON\n';
const E = 'G0 X200 Z150\nM30\n';

describe('Sinumerik 선반의 깎기', () => {
  it('이름으로 부른 공구를 저마다 가르고, 주도 주축은 번호로 적은 것도 읽는다. WORKPIECE는 부프로그램이 아니다', () => {
    const { nc, rows } = cut(`${S}WORKPIECE(,,,"CYLINDER",0,1,-80,-60,55)\nT="ROUGHING_T80A" D1\nSETMS(1)\nG95 S1=1500 M1=3\nG0 X52 Z2\nG1 X40 F0.2\nT="PLUNGE_CUTTER_3 A" D1\nG0 X52 Z-20\nG1 X30\nG0 X52\nT101 D1\nS3=4000 M3=3\nG0 X45 Z5\nG1 Z0\nSETMS(3)\nG1 Z-2 F0.1\n${E}`);
    expect(said(nc)).toEqual(['3:소재를 적은 WORKPIECE의 값은 읽지 않음 — 소재는 깎는 길에서 어림함']);
    expect(rows.map((r) => [nc.tools.find((t) => t.number === r.number)!.name ?? r.number, r.tool.kind, r.tool.size])).toEqual([['ROUGHING_T80A', 'turn', 0], ['PLUNGE_CUTTER_3 A', 'groove', 3], [101, 'turn', 0]]);
    expect([...nc.moves.spindle].filter((v, i, l) => v !== l[i - 1])).toEqual([1500, 4000]);
  });

  it('CYCLE93의 두 벽은 날의 두 귀로 깎는다(홈이 날의 폭만큼 넓어지지 않는다). 바깥 · 앞면, 어느 쪽에서 시작하든', () => {
    const tool = 'T="PLUNGE_CUTTER_3 A" D1\nG97 S800 M3 F0.1\nG0 X70 Z5\n';
    for (const [z, vari] of [[-20, 5], [-30, 1]]) {
      const s = cut(`${S}${tool}CYCLE93(60,${z},10,10,0,0,0,0,0,0,0,0.1,0.1,3,1,${vari},1)\n${E}`);
      expect([s.at(-19.9, -20.1, -25, -29.9, -30.1), s.hits]).toEqual([['0~30', '0~25', '0~25', '0~25', '0~30'], 0]);
    }
    expect(cut(`${S}${tool}CYCLE93(60,-20,3,10,0,0,0,0,0,0,0,0,0,3,1,5,1)\n${E}`).at(-19.9, -20.1, -22.9, -23.1)).toEqual(['0~30', '0~25', '0~25', '0~30']);
    expect(cut(`${S}T1 D1\nG97 S800 M3 F0.1\nG0 X40 Z5\nCYCLE93(20,0,16,5,90,0,0,0,0,0,0,0,0,3,1,8,1)\n${E}`, { 1: { kind: 'face', size: 3 } }).at(-2, -5.1)).toEqual(['0~10~18~30', '0~30']);
  });

  it('CYCLE97 · CYCLE98의 산은 깎기 전의 지름으로 두고, 구멍 사이클은 나사가 아니다. CYCLE95의 다듬질은 노즈 보정을 켠다', () => {
    const shaft = 'T1 D1\nG96 S200 LIMS[1]=3000 M4\nG0 X48 Z2\nG1 Z-60 F0.2\nX62\nG0 Z5\nT2 D1\nG97 S800 M3\n';
    // 주축 번호를 적은 최고 회전수도 읽는다
    expect(read(`${S}${shaft}${E}`).css).toEqual([0, 200, 3000]);
    expect(cut(`${S}${shaft}CYCLE97(1.5,,0,-20,48,48,3,2,0.92,0.05,29,,4,1,3,1)\n${E}`).at(-10, -25)).toEqual(['0~24', '0~24']);
    expect(cut(`${S}${shaft}CYCLE98(0,48,-15,48,-30,48,-50,48,3,2,0.92,0,,,3,0,1.5,1.5,1.5,1,1)\n${E}`).at(-10, -40)).toEqual(['0~24', '0~24']);
    expect(cut(`${S}T="DRILL_10" D1\nG17 G97 S800 M3 F0.1\nG0 X0 Z5\nCYCLE83(5,0,2,-30,,-10,,5,,,1,0)\nG18\n${E}`).at(-10, -31)).toEqual(['5~30', '0~30']);
    const taper = cut(`${S}T1 D1\nG96 S200 LIMS=2500 M4\nG0 X70 Z5\nCYCLE95("K1:K2",4,0.1,0.2,,0.3,0.2,0.1,9,,,1)\n${E}K1:\nG1 X20 Z0\nZ-10\nX40 Z-30\nZ-40\nX60\nK2:\n`, { 1: { r: 0.8 } });
    expect([taper.at(-5, -20, -35), taper.hits]).toEqual([['0~10', '0~15', '0~20'], 0]);
  });
});

describe('Sinumerik 선반의 펼치기', () => {
  const ALL: UnfoldAsk = { subs: true, macros: true, cycles: true, arcs: 0, frames: false };
  const run = <T,>(g: Generator<unknown, T>): T => {
    for (;;) {
      const r = g.next();
      if (r.done) return r.value;
    }
  };
  const flat = (t: string, ask = ALL): { why?: string; text: string; notes: string } => {
    const o = { dialect: 'siemens', steps: true };
    const first = read(t, o);
    const r = run(makeFlatWords(first as never, enc.encode(t), ask));
    if (!r.ok) return { why: `${r.whys[0]!.line + 1}:${r.whys[0]!.text}`, text: '', notes: '' };
    expect(run(sameUnfolded(first as never, read(r.made.bytes, o) as never, r.made, ask))).toMatchObject({ moves: first.moves.count });
    return { text: new TextDecoder().decode(r.made.bytes).split('\n').join(' | '), notes: r.made.notes.map((n) => n.text).join(' ') };
  };
  const T = `${S}T1 D1\nG97 S800 M3 F0.3\nG0 X40 Z5\n`;

  it('634차: 사이클을 남긴 채 변수만 풀어도 윤곽이 따라온다: 이름으로 부른 것, 표지 사이의 것, 돌고 지난 것. 윤곽의 변수는 까닭을 말한다', () => {
    const only = { ...ALL, cycles: false };
    const K = 'G1 X20 Z0\nZ-10\nX30\nX38\n';
    const at = (npp: string): string => `R1=44\nG1 X=R1\nCYCLE95("${npp}",2,,,,0.2,0.2,0.1,1)\n`;
    const end = 'G0 X200 Z150\nM30\n';
    const P = K.trim().replace(/\n/g, ' | ');
    expect(flat(`${T}${at('KONT')}${end}%_N_KONT_SPF\n${K}M17\n`, only).text).toContain(`G1 X=44 | CYCLE95("KONT",2,,,,0.2,0.2,0.1,1) | G0 X200 Z150 | M30 | %_N_KONT_SPF | ${P} | M17`);
    expect(flat(`${T}${at('A1:A2')}${end}A1:\n${K}A2:\n`, only).text).toMatch(new RegExp(`M30 \\| A1: \\| ${P.replace(/\|/g, '\\|')} \\| A2:`));
    // 윤곽을 다듬는 길로도 돌았으면 표지가 빠지므로 뒤에 한 번 더 붙는다. N 번호로 가리킨 것은 그대로 남는다
    expect(flat(`${T}${at('A1:A2')}G0 X20 Z2\nA1:\n${K}A2:\n${end}`, only).text.split(P)).toHaveLength(3);
    expect(flat(`${T}${at('N10:N40')}G0 X20 Z2\nN10 G1 X20 Z0\nN20 Z-10\nN30 X30\nN40 X38\n${end}`, only).text).toMatch(/M30( \| )?$/);
    expect(flat(`${T}${at('KONT')}${end}%_N_KONT_SPF\n${K.replace('X30', 'X=R1-14')}M17\n`, only).why).toMatch(/윤곽이 변수를 씁니다/);
  });


  it('나사는 G33으로, 여러 줄 나사는 시작 각까지. 켜 둔 G91과 뒤의 줄이 기대는 F를 되돌린다', () => {
    const a = flat(`${T}G91\nCYCLE97(2,,0,-20,30,30,2,2,1,,,90,1,,1,2)\nG0 X2\nG90\n${E}`);
    expect(a.text).toContain('G91 | G90 G0 X32 Z2 | X28 | G33 Z-22 K2 SF=90 | G0 X32 | Z2 | X28 | G33 Z-22 K2 SF=270 | G0 X32 | Z2 | G91 | G0 X2');
    expect(a.notes).toContain('시작 각(SF)');
    const b = flat(`${T}CYCLE95("A1:A2",20,,,,0.25,0.2,0.1,9)\nG1 X45\n${E}A1:\nG1 X20 Z0\nZ-10\nG2 X30 Z-15 CR=5\nG1 X38\nA2:\n`);
    // 다듬질의 노즈 보정은 사이클이 켜고 끈다. 사이클 뒤의 G1은 앞의 F0.3으로 돈다
    expect(b.text).toMatch(/G1 G42 Z0 F0\.1 \| Z-10 \| G2 X30 Z-15 I5 \| G1 X38 \| G0 G40 X40 Z1 \| F0\.3 \| G1 X45/);
    expect(b.notes).toContain('노즈 보정(G41 · G42)');
  });

  it('632차: 날의 폭을 넣으면 CYCLE93을 날 하나로 적는다. 깎은 홈은 두 귀로 깎은 것과 같고, 뒤의 줄은 사이클이 끝난 자리에서 간다', () => {
    const width = (size: number, tip = 4): UnfoldAsk => ({ ...ALL, widths: new Map([[1, { size, tip, name: 'T1' }]]) });
    // Z-18 ~ Z-10, 지름 30 → 25(깊이 2.5). 뒤의 줄은 X만 적는다
    const text = `${T}CYCLE93(30,-10,8,5,0,0,0,0,0,0,0,0,0,3,1,5,1)\nG0 X50\n${E}`;
    const a = flat(text, width(3));
    // 귀가 척 쪽인 날: 두 벽에서 Z-13과 Z-18, 바닥은 한가운데(Z-14)까지. 다듬질이 끝난 자리가 사이클의 것과 같다
    expect(a.text).toMatch(/G1 X25 \| G4 F1 .*\| Z-13 \| G1 X30 \| X25 \| Z-17 \| G0 X32 \| Z-18 \| G1 X30 \| X25 \| Z-14 \| G0 X32 \| G0 X50/);
    // 귀가 앞면 쪽인 날은 Z-11에서 끝나므로 사이클이 끝난 자리로 돌아온다
    expect(flat(text, width(3, 3)).text).toMatch(/Z-15 \| G1 X30 \| X25 \| Z-11 \| G0 X32 \| Z-14 \| G0 X50/);
    const zs = [...a.text.matchAll(/Z(-1[\d.]+)/g)].map((m) => Number(m[1]));
    expect([Math.min(...zs), Math.max(...zs.filter((v) => v !== -10))]).toEqual([-18, -13]);
    expect(a.notes).toContain('CYCLE93은 두 날(D와 그다음 D) 대신 한 날로 적었습니다: T1 3.');
    const tool: TurnToolTable = { 1: { kind: 'groove', size: 3, tip: 4 } };
    const zone = [-9.9, -10.1, -14, -17.9, -18.1];
    const stock = { outer: 15, inner: 0, back: -100, front: 0 };
    expect([cut(a.text.split(' | ').join('\n'), tool, stock).at(...zone), cut(text, tool, stock).at(...zone)]).toEqual([['0~15', '0~12.5', '0~12.5', '0~12.5', '0~15'], ['0~15', '0~12.5', '0~12.5', '0~12.5', '0~15']]);
    // 앞면 홈과 비탈, 다른 쪽 귀
    expect(flat(`${T}CYCLE93(30,-10,8,5,0,10,10,0,0,0.5,0.5,0.1,0.1,2,0,5,1)\n${E}`, width(2.5, 3)).why).toBeUndefined();
    expect(flat(`${T}CYCLE93(30,-10,8,5,90,0,0,0,0,0,0,0,0,2,0,6,1)\n${E}`, width(2)).why).toBeUndefined();
    expect(flat(text, width(9)).why).toBe('6:넣은 날의 폭이 홈의 바닥이나 귀 사이보다 넓습니다.');
    expect(flat(text.replace('0,3,1,5', '0,0,1,5'), width(2)).why).toContain('자리와 자리 사이(6)가 넣은 날의 폭보다 넓어');
  });

  it('기계가 든 값으로 움직이는 사이클과 구멍 사이클은 그대로 두고 말하며, 앱이 다 그리지 못한 것은 까닭을 말하고 짓지 않는다', () => {
    const kept = flat(`${T}CYCLE93(30,-10,8,5,0,0,0,0,0,0,0,0,0,3,1,5,1)\nG17\nG0 X0 Z5\nCYCLE82(5,0,2,-20)\nG18\n${E}`);
    expect([kept.text.includes('CYCLE93(30,-10,'), kept.text.includes('CYCLE82(5,0,2,-20)'), kept.notes]).toEqual([true, true, '사이클 CYCLE93은(는) 그대로 두었습니다. 날의 폭이나 회전수처럼 기계가 든 값으로 움직여, 앱이 그린 길을 적으면 다르게 깎입니다. 구멍 사이클 CYCLE82은(는) 그대로 두었습니다.']);
    const shape = 'A1:\nG1 X20 Z0\nZ-10\nX38\nA2:\n';
    expect(flat(`${T}CYCLE95("A1:A2",2,,,,0.2,0.2,0.1,9,1,2)\n${E}${shape}`).why).toBe('6:CYCLE95: 칩 끊기(DT·DAM)는 그리지 않음');
    expect(flat(`${S}T1 D1\nG97 S800 M3\nCYCLE97(2,,0,-20,30,30,2,2,1,,,,1,,1)\n${E}`).why).toContain('앞에 X와 Z를 적은 적이 없습니다');
    expect(flat(`${T}CYCLE97(2,,0,-20,30,30,2,2,1,,,,1,,1)\n${E}`, { ...ALL, cycles: false }).text).toContain('CYCLE97(2,,0,-20');
  });
});
