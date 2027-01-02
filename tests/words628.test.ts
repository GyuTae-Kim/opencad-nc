/**
 * 628차: Sinumerik과 Heidenhain의 펼치기(src/unfold-words.ts)와 합치기(src/join-words.ts), 배율 · 극좌표 · 보정 원호를 푸는 펼치기(src/unfold.ts), 구간 되풀이의 끝(src/siemens.ts). 답은 모두 손으로 적었다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import type { NcPayload } from '../src/app/protocol';
import { joinNotice, makeJoined, rerunWhy, tookOver, type JoinAsk } from '../src/join';
import { checkWords, makeJoinedWords } from '../src/join-words';
import { checkPlaced } from '../src/place';
import { chained, hasOf, makeFlat, makeFrames, sameUnfolded, type UnfoldAsk } from '../src/unfold';
import { makeFlatWords } from '../src/unfold-words';
import { heiLine, qRefs, sieLine } from '../src/words';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const enc = (t: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(t);
const dec = new TextDecoder();
type Kind = 'h' | 'mpf' | 'nc';
const read = (t: string | Uint8Array, kind: Kind, again = false): NcPayload => parseForView(`a.${kind}`, typeof t === 'string' ? enc(t) : t.slice(), { ...(kind === 'h' ? {} : { dialect: kind === 'nc' ? 'fanuc' : 'siemens' }), lathe: false, steps: true, again }).nc!;
const ALL: UnfoldAsk = { subs: true, macros: true, cycles: true, arcs: 0, frames: true };

/** 펼친 글, 짓지 않으면 까닭. 다시 읽어 견준 것이 다르면 던진다 */
function unfold(text: string, kind: Kind, more: Partial<UnfoldAsk> = {}, spoil: ((t: string) => string) | null = null): string {
  const ask = { ...ALL, ...more };
  const first = read(text, kind);
  const has = run(hasOf(first as never));
  const r = run((kind === 'nc' ? makeFlat : makeFlatWords)(first as never, enc(text), ask));
  if (!r.ok) return r.whys[0]!.text;
  let made = r.made;
  let now = read(made.bytes, kind);
  if (kind === 'nc' && has.frames) {
    const q = run(makeFrames(now as never, made.bytes));
    if (!q.ok) return q.whys[0]!.text;
    made = chained(made, q.made);
    now = read(made.bytes, kind);
  }
  if (spoil) now = read(spoil(dec.decode(made.bytes)), kind);
  const said = run(sameUnfolded(first as never, now as never, made, ask));
  if ('text' in said) throw new Error(`${said.what} ${said.line + 1} ${said.more ?? ''}`);
  return dec.decode(made.bytes);
}
const S = 'G17 G90 G54 G71\nT1 M6\nS1000 M3\nG0 X0 Y0\nZ20 F80\n';
const hei = (...l: string[]): string => ['BEGIN PGM T MM', 'TOOL CALL 1 Z S1000 F500', 'L X+0 Y+0 R0 FMAX M3', 'L Z+20 R0 FMAX', ...l, 'END PGM T MM'].map((t, i) => `${i} ${t}\n`).join('');

describe('낱말 나누기', () => {
  it('값과 이름이 어디부터 어디까지인지 가린다', () => {
    const l = sieLine('/N10 LAB: G1X=R1*(2+R2) Y=AC(5) T="A;B" CYCLE81(1,,2) M3 ;끝');
    expect(l.tokens.map((x) => `${x.as}:${x.c}`)).toEqual(['label:LAB', 'word:G', 'set:X', 'set:Y', 'set:T', 'call:CYCLE81', 'word:M']);
    expect([l.number, l.skip, l.odd, l.note]).toEqual([10, true, null, 57]);
    const h = heiLine('/12 L X+Q1 FQ2 "a b" ; 주석');
    expect(h.words.map((x) => x.t)).toEqual(['L', 'X+Q1', 'FQ2', '"a b"']);
    expect(qRefs('CYCL DEF 200 Q201=-Q5 Q206=+80 ;Q9').map((x) => x.sign + x.name)).toEqual(['-Q5']);
  });
});

describe('Sinumerik 펼치기', () => {
  it('되풀이 · 부르기 · 셈과 갈래를 돈 차례대로 적는다', () => {
    expect(unfold(`${S}R1=2\nL10 P2\nLAB: G91 X=R1/3\nG90\nREPEAT LAB P=2\nIF R1>5 GOTOF OUT\nY=R1*2.5\nOUT: Z5\nM30\n%_N_L10_SPF\nG1 X=R1 F=R1*50\nG0 Y=IC(3)\nM17\n`, 'mpf')).toBe(
      `${S}; L10\n${'G1 X=2 F=100\nG0 Y=IC(3)\n'.repeat(2)}G91 X=0.6667\nG90\n; REPEAT LAB P=2\n${'G91 X=0.6667\nG90\n'.repeat(2)}Y=5\nZ5\nM30\n`,
    );
  });
  it('MCALL 사이클과 구멍 무늬는 구멍마다 풀고, 탭은 그대로 둔다', () => {
    expect(unfold(`${S}MCALL CYCLE82(10,0,2,-5,,0.5)\nX10 Y0\nHOLES2(0,0,10,90,90,2)\nMCALL\nX30\nMCALL CYCLE84(10,0,2,-5,,0.5,3,,1,0,500,500)\nX40\nMCALL\nM30\n`, 'mpf')).toBe(
      `${S}X10 Y0\n${['G0 ', 'G0 X0 Y10\n', 'X-10 Y0\n'].map((p) => `${p}Z2\nG1 Z-5\nG4 F0.5\nG0 Z10\n`).join('')}X30\nMCALL CYCLE84(10,0,2,-5,,0.5,3,,1,0,500,500)\nX40\nMCALL\nM30\n`,
    );
  });
  it('옮기기 · 돌리기 · 거울 · 극좌표는 그것을 거친 좌표로 적는다', () => {
    expect(unfold(`${S}TRANS X10 Y5\nAROT RPL=90\nX10 Y0\nG2 X20 Y0 I5 J0\nMIRROR X0\nG0 X10\nG1 G41 D1 X20\nG3 X30 Y35 I0 J10\nG40 G1 X40\nTRANS\nG111 X0 Y0\nG0 AP=90 RP=7\nM30\n`, 'mpf')).toBe(
      `${S}X10 Y15\nG2 X10 Y25 I=AC(10) J=AC(20)\nG0 X-10\nG1 G42 D1 X-20\nG2 X-30 Y35 I=AC(-20) J=AC(35)\nG40 G1 X-40\nG0 X0 Y7\nM30\n`,
    );
  });
  it('정할 수 없는 줄은 까닭을 말하고 짓지 않는다', () => {
    expect(unfold(`${S}X=R5\nM30\n`, 'mpf')).toMatch(/^값을 넣지 않은 변수 R5/);
    expect(unfold(`${S}TRANS X10\nPOCKET3(10,0,2,-5,20,20,3,0,0,0,3,0,0,200,100,2,11)\nTRANS\nX5\nM30\n`, 'mpf')).toMatch(/자리를 스스로 들고 있는/);
    expect(unfold(`${S}R1=1\nX=R1\nM30\n`, 'mpf', { macros: false })).toMatch(/「변수와 셈과 갈래」/);
  });
});

describe('Heidenhain 펼치기', () => {
  it('표지 되풀이 · 부르기 · Q의 셈을 풀고 블록 번호를 다시 매긴다', () => {
    expect(unfold(hei('Q1 = 4', 'LBL 1', 'L IX+Q1 F100', 'CALL LBL 1 REP 2', 'CALL LBL 5', 'FN 11: IF +Q1 GT +3 GOTO LBL 7', 'L X+99', 'LBL 7', 'L Z-Q1 FQ1', 'M30', 'LBL 5', 'L Y+Q1 RL', 'L Y+20 R0', 'LBL 0'), 'h')).toBe(
      hei('L IX+4 F100', '; CALL LBL 1 REP 2', 'L IX+4 F100', 'L IX+4 F100', '; CALL LBL 5', 'L Y+4 RL', 'L Y+20 R0', 'L Z-4 F4', 'M30'),
    );
  });
  it('662차: 돌린 좌표의 CP IPA는 반올림한 극과 시작점에서 끝나는 만큼만 봐주고 짓는다. 그보다 어긋난 글은 그대로 잡는다', () => {
    const text = hei('CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X-28.6', 'CYCL DEF 7.2 Y+18.2', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+30', 'L X-13.3 Y+11.1 R0 FMAX', 'CC X+5.9 Y-17.9', 'LP PR+8.5 PA+0 F150', 'CP IPA+200 DR+ F250', 'L X+7.4 Y+6.7 R0 FMAX', 'M30');
    // 극의 참값은 X−14.54045 Y+5.648145: 둘 다 소수 넷째 자리에서 반 자리씩 어긋난다
    expect(unfold(text, 'h')).toContain('CC X-14.5405 Y+5.6481');
    expect(unfold(text, 'h')).toContain('CP IPA+200 DR+ F250');
    for (const [a, b] of [['IPA+200', 'IPA+200.01'], ['X-14.5405', 'X-14.5395'], ['L X-7.1792', 'L X-7.1782']] as const) expect(() => unfold(text, 'h', {}, (t) => t.replace(a, b))).toThrow();
  });
  it('사이클의 이송은 뒤의 이동으로 새지 않고, 틀과 극좌표는 거친 좌표로 적는다', () => {
    const def = 'CYCL DEF 200 DRILLING Q200=+2 Q201=-5 Q206=+80 Q202=+5 Q210=+0 Q203=+0 Q204=+10 Q211=+0.5';
    expect(unfold(hei(def, 'L X+10 R0 FMAX M99', 'L Y+3', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+10', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT+90', 'L X+5 Y+0', 'CC X+0 Y+0', 'LP PR+5 PA+90', 'CP IPA+360 IZ-1 DR+', 'M30'), 'h')).toBe(
      hei('L X+10 R0 FMAX', 'L Z+2 R0 FMAX', 'L Z-5 R0 F80', 'CYCL DEF 9.0 DWELL TIME', 'CYCL DEF 9.1 DWELL 0.5', 'L Z+10 R0 FMAX', 'L F500', 'L Y+3', 'L X+10 Y+5', 'CC X+10 Y+0', 'L X+5 Y+0', 'CP IPA+360 Z+9 DR+', 'M30'),
    );
  });
});

describe('배율 · 극좌표 · 보정 원호(G-code)', () => {
  const H = 'G21 G90 G54\n(T1 D10 END MILL)\nT1 M6\nG43 H1 Z50. M3 S1000\n';
  it('짧은 현의 CR은 끝점의 반올림으로 중심이 옮겨 가도 같은 길이다(633차)', () => {
    // 현 0.22, 반지름 12.5: 끝점이 0.00005 어긋나면 중심은 0.0023 어긋난다. 원호의 가운데는 그대로다
    const t = unfold(hei('CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+23.7', 'CYCL DEF 7.2 Y+23.7', 'CYCL DEF 8.0 MIRROR IMAGE', 'CYCL DEF 8.1 X', 'CYCL DEF 10.0 ROTATION', 'CYCL DEF 10.1 ROT-17.5', 'CYCL DEF 11.0 SCALING FACTOR', 'CYCL DEF 11.1 SCL 2', 'L X+29.55 Y-8.3 R0 FMAX', 'CR X+29.549 Y-8.409 R+6.25 DR- F550', 'L X+0 Y+0'), 'h', { frames: true });
    expect(t).toContain('CR X-27.6055 Y-10.1107 R+12.5 DR+ F550');
  });

  it('극좌표로 되풀이한 구멍은 자리마다 한 줄로, 배율은 중심에서 늘인 좌표로 적는다', () => {
    expect(unfold(`${H}G0 X0 Y0 Z5.\nG16\nG99 G81 X10. Y0 Z-5. R2. F80\nG91 Y90. K3\nG90 G15 G80\nG51 X0 Y0 Z0 P2.\nG0 X5. Y1.\nG1 Z-1. F100\nG2 X9. Y5. R4.\nG50\nG0 Z50.\nM30\n`, 'nc', { cycles: false })).toBe(
      `${H}G0 X0 Y0 Z5.\nG99 G81 X10. Y0. Z-5. R2. F80\nG91 X-10. Y10.\nX-10. Y-10.\nX10. Y-10.\nG90 G80\nG0 X10. Y2.\nG1 Z-2. F100\nG2 X18. Y10. R8.\nG0 Z50.\nM30\n`,
    );
  });
  it('보정을 켠 원호는 공구가 모든 귀에 들 때만 선분으로 나눈다', () => {
    const part = (r: number): string => `${H}G0 X0 Y-20. Z5.\nG1 Z-1. F100\nG41 D1 Y0\nX30.\nG3 X${30 + r}. Y${r}. I0 J${r}.\nG1 Y40.\nG40 X90.\nM30\n`;
    // 공구 반지름 5가 반지름 20의 안쪽을 돈다: 든다. 반지름 3의 안쪽에는 들지 않는다
    expect(unfold(part(20), 'nc', { arcs: 0.5 })).toContain('G1 X37.654 Y1.522\nX44.142 Y5.858\nX48.478 Y12.346\nX50. Y20.\nG1 Y40.');
    expect(unfold(part(3), 'nc', { arcs: 0.5 })).toMatch(/공구가 원호의 안쪽을 돕니다/);
    expect(unfold(part(20).replace('(T1 D10 END MILL)\n', ''), 'nc', { arcs: 0.5 })).toMatch(/공구의 반지름을 모릅니다/);
    // 오른쪽 보정이면 같은 원호의 바깥쪽이다: 반지름과 상관없이 된다
    expect(unfold(part(3).replace('G41', 'G42'), 'nc', { arcs: 0.5 })).toContain('G42 D1 Y0\nX30.\nG1 X');
  });
});

/** 합친 글, 짓지 않으면 까닭들. 다시 읽어 견준 것이 다르면 던진다 */
function join(kind: Kind, texts: string[], ask: Partial<JoinAsk> = {}): { text: string; said: string; notes: string[]; swaps: [number, number] } {
  const docs = texts.map((t) => read(t, kind));
  const r = run(makeJoinedWords(docs.map((doc, k) => ({ doc: doc as never, bytes: enc(texts[k]!), box: null })), { order: 'tool', wcs: texts.map((_, k) => (k ? (kind === 'h' ? `PRESET ${k + 1}` : `G${54 + k}`) : null)), same: new Map(), ...ask }));
  if (!r.ok) return { text: '', said: r.whys.map((w) => w.text).join(' | '), notes: [], swaps: [0, 0] };
  const now = read(r.made.bytes, kind, true);
  // 630차: 되풀이해 돌려도 첫 부품이 처음과 같다
  expect(rerunWhy(now, r.made)).toBeNull();
  const said = run(checkWords(now as never, r.made));
  if ('text' in said) throw new Error(`${said.what} ${said.line + 1} ${said.more ?? ''}`);
  return { text: dec.decode(r.made.bytes), said: '', notes: r.made.notes.map((n) => n.text), swaps: r.made.swaps };
}
describe('Sinumerik 합치기', () => {
  const part = (...l: string[]): string => ['%_N_P_MPF', 'G17 G90 G54 G71', ...l].join('\n') + '\n';
  const tool = (t: number, n: number, x: number): string[] => [`T${t} ;T${t} D${n}`, 'M6', 'S1000 M3', `G0 X${x} Y0`, 'Z50 D1', 'Z2', `G1 Z-1 F${100 + n}`, `X${x + 5}`, 'G0 Z50', 'SUPA G0 Z500 D0'];
  const a = part(...tool(1, 10, 0), ...tool(2, 5, 10), 'M30');
  const b = part(...tool(1, 5, 20), ...tool(2, 10, 30), 'L10', 'M30', '%_N_L10_SPF', 'G4 F1', 'M17');
  it('겹치는 공구를 옮기고, 같은 공구를 모으고, 이음마다 올리고 상태와 좌표계를 되살린다', () => {
    const r = join('mpf', [a, b], { same: new Map([['1:1', '0:2'], ['1:2', '0:1']]) });
    expect(r.said).toBe('');
    expect(r.swaps).toEqual([4, 3]);
    expect(join('mpf', [a, b], { order: 'part' }).swaps).toEqual([4, 4]);
    const cut = r.text.split('\n').filter((t) => /^(?:G1 |T\d|G5[45]|; PROGRAM|SUPA|M30|%|L10|M17)/.test(t));
    expect(cut).toEqual(['%_N_P_MPF', 'T1 ;T1 D10', 'G1 Z-1 F110', 'SUPA G0 Z500 D0', 'T2 ;T2 D5', 'G1 Z-1 F105', 'SUPA G0 Z500 D0', '; PROGRAM 2 T2', 'G55', 'T2 ;T2 D5', 'G1 Z-1 F105', 'SUPA G0 Z500 D0', 'T1 ;T1 D10', 'G1 Z-1 F110', 'SUPA G0 Z500 D0', 'L10', 'M30', '%_N_L10_SPF', 'M17']);
  });
  it('겹치는 표지와 부프로그램 이름을 옮기고, 켜 둔 모달 사이클과 틀을 올리기 앞뒤에서 끈다', () => {
    const p = (x: number, end: string): string => part(...tool(1, 10, x), 'L10', 'REPEAT LAB P=1'.replace('REPEAT', 'LAB: G4 F0.1\nREPEAT'), end, 'M30', '%_N_L10_SPF', `G4 F${x + 1}`, 'M17');
    const r = join('mpf', [p(0, 'TRANS X5'), p(20, 'MCALL CYCLE81(10,0,2,-5)'), p(40, 'M9')], { order: 'part' });
    expect(r.text).toContain('REPEAT LAB P=1\nTRANS X5\n; PROGRAM 2 T2\nG90 G40\nSUPA G0 Z500 D0\nM9\nM5\nTRANS\nG17 G94\nG55\n');
    expect(r.text).toContain('REPEAT LAB_2 P=1\nMCALL CYCLE81(10,0,2,-5)\n; PROGRAM 3 T3\nMCALL\nG90 G40\nSUPA G0 Z500 D0\n');
    expect(r.text).toContain('M30\n%_N_L10_SPF\nG4 F1\nM17\n%_N_L1001_SPF\nG4 F21\nM17\n%_N_L1002_SPF\nG4 F41\nM17\n');
  });
  it('표지 사이에 둔 윤곽은 앞 프로그램의 부프로그램 뒤로 밀리지 않는다(633차)', () => {
    const c = part(...tool(1, 5, 20), 'CYCLE72("KA:KE",10,0,2,-4,4,0,0,200,100,11,41,1,8,200,1,8)', 'SUPA G0 Z500 D0', 'M30', 'KA:', 'G1 X20 Y20', 'X40', 'Y40', 'KE:');
    const r = join('mpf', [b, c], { order: 'part' });
    expect([r.said, /M30\nKA:\nG1 X20 Y20\nX40\nY40\nKE:\n%_N_L10_SPF/.test(r.text)]).toEqual(['', true]);
  });
  it('함께 쓰는 변수와 모르는 것은 까닭을 말하고 짓지 않는다', () => {
    const v = (l: string): string => part(...tool(1, 10, 0), l, ...tool(2, 5, 9), 'M30');
    expect(join('mpf', [v('R1=5'), v('R1=6')]).said).toMatch(/변수나 식.*「부품마다 끝까지」/);
    expect(join('mpf', [v('R1=5'), v('R1=6')], { order: 'part' }).said).toBe('');
    expect(join('mpf', [v('R1=5'), v('G0 X=R1')], { order: 'part' }).said).toMatch(/변수 R1에 값을 넣기 앞에 읽는데/);
    expect(join('mpf', [v('G0 X=R1'), v('R1=5')], { order: 'part' }).said).toMatch(/변수 R1에 값을 넣기 앞에 읽는데, 뒤 프로그램이/);
    expect(join('mpf', [a, part('DEF REAL W', ...tool(1, 10, 0), 'M30')]).said).toMatch(/DEF/);
    expect(join('mpf', [a.replace(/SUPA G0 Z500 D0\n/g, ''), a.replace(/SUPA G0 Z500 D0\n/g, '')]).said).toMatch(/올리는 줄/);
    expect(join('mpf', [a, a.replace('G54', '')]).said).toMatch(/작업 좌표계를 부르는 줄/);
    expect(join('mpf', [a, part(...tool(1, 10, 0), 'G0 A90', 'M30')]).said).toMatch(/회전축이나 기울인 평면/);
    expect(join('mpf', [a, part('$P_UIFR[1,X,TR]=5', ...tool(1, 10, 0), 'M30')]).said).toMatch(/기계의 표/);
  });
});
describe('Heidenhain 합치기', () => {
  const part = (p: string, dr: string, ...l: string[]): string => [`BEGIN PGM ${p} MM`, 'BLK FORM 0.1 Z X+0 Y+0 Z-9', 'BLK FORM 0.2 X+9 Y+9 Z+0', 'CYCL DEF 247 DATUM SETTING ~', 'Q339=+1 ;DATUM', `TOOL CALL 5 Z S900 ${dr}`, 'L X+1 Y+1 R0 FMAX M3', 'L Z+2 R0 FMAX', 'CALL LBL 1', ...l, 'L Z-1 R0 FMAX M91', 'L Z-1 R0 FMAX M91 M30', 'LBL 1', 'L Z-1 F100', 'L Z+2 FMAX', 'LBL 0', `END PGM ${p} MM`].join('\n') + '\n';
  it('소재와 머리는 하나만 남기고, 표지 · 프리셋을 옮기고, TOOL CALL은 DR과 함께 남긴다', () => {
    const r = join('h', [part('A', 'DR+0.1', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+5'), part('B', 'DR-0.2')], { same: new Map([['1:5', '0:5']]) });
    expect(r.said).toBe('');
    expect(r.swaps).toEqual([2, 1]);
    // 회전수만 바꾸려고 같은 공구를 다시 부르는 것은 교환이 아니다
    expect(join('h', [part('A', '', 'TOOL CALL 5 Z S500'), part('B', '')], { order: 'part' }).swaps).toEqual([2, 2]);
    expect(r.text).toBe(
      `BEGIN PGM A MM\nBLK FORM 0.1 Z X+0 Y+0 Z-9\nBLK FORM 0.2 X+9 Y+9 Z+0\nCYCL DEF 7.0 DATUM SHIFT\nCYCL DEF 7.1 X+0\nCYCL DEF 7.2 Y+0\nCYCL DEF 7.3 Z+0\nCYCL DEF 247 DATUM SETTING ~\nQ339=+1 ;DATUM\nTOOL CALL 5 Z S900 DR+0.1\nL X+1 Y+1 R0 FMAX M3\nL Z+2 R0 FMAX\nCALL LBL 1\nCYCL DEF 7.0 DATUM SHIFT\nCYCL DEF 7.1 X+5\nL Z-1 R0 FMAX M91\nL Z-1 R0 FMAX M91\n; PROGRAM 2 T5\nL M9\nL M5\nCYCL DEF 7.0 DATUM SHIFT\nCYCL DEF 7.1 X+0\nCYCL DEF 7.2 Y+0\nCYCL DEF 7.3 Z+0\nCYCL DEF 247 DATUM SETTING ~\nQ339=+2 ;DATUM NUMBER\nCYCL DEF 247 DATUM SETTING ~\nQ339=+2 ;DATUM\nTOOL CALL 5 Z S900 DR-0.2\nL X+1 Y+1 R0 FMAX M3\nL Z+2 R0 FMAX\nCALL LBL 1001\nL Z-1 R0 FMAX M91\nL Z-1 R0 FMAX M91\nM30\nLBL 1\nL Z-1 F100\nL Z+2 FMAX\nLBL 0\nLBL 1001\nL Z-1 F100\nL Z+2 FMAX\nLBL 0\nEND PGM A MM\n`,
    );
  });
  it('지은 글에서 줄이 하나 빠지면, 해석기가 정한 값이 같아 이동이 그대로여도 스스로 견주기가 잡는다', () => {
    const text = part('A', '', 'CYCL DEF 200 X ~', 'Q200=+2 ~', 'Q201=-5 ~', 'Q206=+80 ~', 'Q202=+5 ~', 'Q210=+0 ~', 'Q203=+0 ~', 'Q204=+10 ~', 'Q211=+0', 'L X+3 R0 FMAX M99');
    const parts = [text, text].map((t) => ({ doc: read(t, 'h') as never, bytes: enc(t), box: null }));
    const r = run(makeJoinedWords(parts, { order: 'part', wcs: [null, 'PRESET 2'], same: new Map() }));
    if (!r.ok) throw new Error(r.whys[0]!.text);
    const lines = dec.decode(r.made.bytes).split('\n');
    const check = (l: string[], source: Int32Array): unknown => run(checkWords(read(l.join('\n'), 'h') as never, { ...r.made, source }));
    expect(check(lines, r.made.source)).toMatchObject({ moves: expect.any(Number) });
    const at = lines.lastIndexOf('Q200=+2 ~');
    expect(check(lines.filter((_, i) => i !== at), r.made.source.filter((_, i) => i !== at))).toMatchObject({ what: '줄' });
  });
  it('프리셋을 부르지 않는 프로그램은 부르는 프로그램과 합치지 않는다. 맨 앞이어도(630차): 다시 돌리면 뒤에서 켠 프리셋이 남아 있다', () => {
    const none = part('A', '').replace(/CYCL DEF 247.*\n.*\n/, '');
    expect(join('h', [none, part('B', '')], { order: 'part' }).said).toMatch(/^프리셋을 부르는 줄\(CYCL DEF 247\) 앞에서 움직입니다/);
    expect(join('h', [none, none], { order: 'part', wcs: [null, null] }).said).toBe('');
    expect(join('h', [part('A', ''), none], { order: 'part', wcs: [null, null] }).said).toMatch(/프리셋을 부르는 줄/);
  });
});

it('inch 프로그램은 넷째 자리까지 inch로 적는다', () => {
  expect(unfold('G17 G90 G54 G70\nT1 M6\nS1000 M3\nG0 X0 Y0\nZ1 F8\nTRANS X0.5\nG1 X1.0625\nM30\n', 'mpf')).toContain('\nG1 X1.5625\n');
  expect(unfold(hei('Q1 = 0.0625', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+0.5', 'L X+Q1 F8').replace(/ MM/g, ' INCH'), 'h')).toContain(' L X+0.5625 F8');
});
it('되풀이하는 구간이 부프로그램을 부르는 줄에서 끝나도 적은 만큼만 돈다', () => {
  const nc = read(`${S}LAB: G91 X1\nL10\nREPEAT LAB P=2\nG90 Z5\nM30\n%_N_L10_SPF\nY1\nM17\n`, 'mpf');
  const { points, count } = nc.moves;
  expect([...points.slice(count * 3, count * 3 + 3)]).toEqual([3, 3, 5]);
});
it('629차: 앞 공구가 멈춘 자리를 이어받는 프로그램은 어느 축을 어느 줄에서 이어받는지 말한다(세 갈래). 630차: 우연히 같은 자리여도', () => {
  const part: Record<Kind, (...l: string[]) => string> = {
    nc: (...l) => ['O1', 'G21 G17 G90 G54', 'T1 M6', 'S900 M3', ...l, 'G91 G28 Z0.', 'G90', 'M30', ''].join('\n'),
    mpf: (...l) => ['G17 G90 G54 G71', 'T1', 'M6', 'S900 M3', ...l, 'SUPA G0 Z500 D0', 'M30', ''].join('\n'),
    h: (...l) => ['BEGIN PGM A MM', 'CYCL DEF 247 ~', 'Q339=+1', 'TOOL CALL 1 Z S900', ...l, 'L Z-1 R0 FMAX M91', 'M30', 'END PGM A MM', ''].join('\n'),
  };
  /** 뒤에 온 프로그램이 거절된 까닭 「줄: 글」. 합쳐지면 빈 글 */
  const why = (kind: Kind, ok: string[], ...l: string[]): string => {
    const texts = [part[kind](...ok), part[kind](...l)];
    const docs = texts.map((t) => read(t, kind));
    const r = run((kind === 'nc' ? makeJoined : makeJoinedWords)(docs.map((doc, k) => ({ doc: doc as never, bytes: enc(texts[k]!), box: null })), { order: 'part', wcs: [null, kind === 'h' ? 'PRESET 2' : 'G55'], same: new Map() }));
    if (!r.ok) return `${r.whys[0]!.line + 1}: ${r.whys[0]!.text.slice(0, 28)}`;
    const now = read(r.made.bytes, kind) as never;
    const said = run(kind === 'nc' ? checkPlaced(docs[0]! as never, now, r.made, joinNotice) : checkWords(now, r.made));
    const t = 'text' in said && tookOver(r.made, said);
    return t ? `${t.line + 1}: ${t.text.slice(0, 28)}` : 'text' in said ? said.what : '';
  };
  const N = ['G0 X7. Y3.', 'G43 H1 Z5.', 'G1 Z-1. F90'];
  const S2 = ['G0 X7 Y3', 'Z5', 'G1 Z-1 F90'];
  const H = ['L X+7 Y+3 R0 FMAX M3', 'L Z+5 R0 FMAX', 'L Z-1 F90'];
  expect([
    why('nc', N, ...N),
    why('nc', N, N[0]!, 'G91 G43 H1 Z-95.', 'G1 Z-3. F90', 'G90'),
    why('nc', N, 'G43 H1 Z5.', 'G1 Z-1. F90', 'X9.'),
    why('mpf', S2, ...S2),
    why('mpf', S2, S2[0]!, 'Z=IC(-95)', 'G1 Z=IC(-3) F90'),
    why('mpf', S2, 'G0 X=AC(4) Z5', 'G1 Z-1 F90', 'X9'),
    why('h', H, ...H),
    why('h', H, 'L IX+4 Y+0 R0 FMAX M3', ...H.slice(1), 'L X+9'),
    // 630차: 앞 프로그램이 우연히 같은 자리(X0 Y0)에서 끝나 견주기로는 드러나지 않는 것
    why('mpf', ['G0 X0 Y0', ...S2.slice(1)], 'G0 Z5', 'G1 Z-1 F90'),
    why('h', ['L X+0 Y+0 R0 FMAX M3', ...H.slice(1)], 'L Z+5 R0 FMAX M3', 'L Z-1 F90'),
  ]).toEqual(['', ['6', 'Z 값이 증분'], ['6', 'X · Y의 자리'], '', ['6', 'Z 값이 증분'], ['6', 'Y의 자리'], '', ['5', 'X 값이 증분'], ['6', 'X · Y의 자리'], ['6', 'X · Y의 자리']].map((x) => (x ? expect.stringMatching(new RegExp(`^${x[0]}: 공구를 부른 뒤 (?:처음 적은 )?${x[1]}`)) : '')));
});
it('629차: 건너뛰는 줄(/)이 여러 줄로 풀리면 짓지 않는다. 한 줄로 남으면 표시를 지킨다', () => {
  const H = 'G21 G90 G54\nT1 M6\nG43 H1 Z50. M3 S1000 M8\nG0 X0. Y0. Z5.\n';
  expect(unfold(`${H}/G98 G81 X10. Y0. Z-5. R2. F100.\nG80\nM30\n`, 'nc')).toMatch(/^건너뛰기 표시/);
  expect(unfold(`${H}G1 X10. F90\n/G2 X20. Y0. I5.\nM30\n`, 'nc', { arcs: 1 })).toMatch(/^건너뛰기 표시/);
  expect(unfold(`${H}#1=5.\n/G0 X#1\nM30\n`, 'nc')).toBe(`${H}/G0 X5.\nM30\n`);
  expect(unfold(`${S}/MCALL CYCLE81(10,0,2,-5)\nX10 Y0\nMCALL\nM30\n`, 'mpf')).toMatch(/^건너뛰기 표시/);
  expect(unfold(hei('CYCL DEF 200 X Q200=+2 Q201=-5 Q206=+80 Q202=+5 Q210=+0 Q203=+0 Q204=+10 Q211=+0', '/L X+10 R0 FMAX M99').replace('5 /L', '/5 L'), 'h')).toMatch(/^건너뛰기 표시/);
  // 사이클 줄에 함께 적은 M9는 그 구멍을 뚫고 난 뒤에 온다(전에는 다르다며 짓지 않았다)
  expect(unfold(`${H}G98 G81 X10. Y0. Z-5. R2. F100.\nX20. M9\nG80\nM30\n`, 'nc')).toContain('G0 X20. Y0.\nZ2.\nG1 Z-5.\nG0 Z5.\nM9\nG80');
});

it('630차: 첫 프로그램이 적지 않고 기대는 것을 파일의 처음에 적는다(DEF 줄 뒤, BLK FORM 뒤)', () => {
  const sie = (head: string, body = ''): string => `${head}\nT1\nM6\nS900 M3\nG0 X0 Y0\nZ20\n${body}G1 Z-1 F90\nX9\nSUPA G0 Z500 D0\nM30\n`;
  const top = (kind: Kind, a: string, b: string): string => {
    const r = join(kind, [a, b], { order: 'part' });
    return r.said || r.text.slice(0, r.text.indexOf('\nT1')).replace(/\n/g, ' | ').slice(0, 90);
  };
  const full = sie('G17 G90 G54 G71 G94');
  expect([
    top('mpf', full, full), top('mpf', sie('G17'), full).slice(0, 13), top('mpf', sie('DEF REAL A1\nG17\nG54'), full), top('mpf', full, sie('G17 G90 G54 G71', 'TRANS X5\nX3\nTRANS\n')),
    top('mpf', full, sie('G17 G90 G54 G71', 'G91 G1 X1 F50\nG90\n')), top('mpf', sie('G17 G54 G71'), sie('G17 G90 G54 G71', 'G91 G1 X1 F50\nG90\n')),
    top('mpf', full, sie('G17 G90 G54 G71', 'F60\nMCALL CYCLE81(10,0,2,-5)\nX5 Y5\nMCALL\n')), top('mpf', sie('G17 G90 G71', 'G54\nX1\n'), full),
  ]).toEqual(['G17 G90 G54 G71 G94', '작업 좌표계를 부르는 줄', 'DEF REAL A1 | G71 | G17 | G54', 'TRANS | G17 G90 G54 G71 G94', 'G17 G90 G54 G71 G94', 'G90 | G17 G54 G71', 'MCALL | G17 G90 G54 G71 G94', 'G54 | G17 G90 G71']);
});

it('634차: 온 원에 가까운 원호를 반지름으로 적었으면, 반올림할 값이 있을 때 가운데를 적는다(전에는 다르다며 짓지 않았다)', () => {
  // 가운데는 두 끝 (31 ÷ 3, 0) · (10.5, 0.2)와 반지름 10에서 손으로 셈한 것: (2.7351, 6.5013)
  const near = (text: string, re: RegExp, add: readonly number[] = [0, 0]): string => {
    const m = re.exec(text);
    return m && Math.hypot(Number(m[1]) + add[0]! - 2.7351, Number(m[2]) + add[1]! - 6.5013) < 2e-3 ? '같음' : text;
  };
  expect(near(unfold('G21 G90 G17 G94 G54\nT1 M6\nS1000 M3\n#1=31/3\nG0 X[#1] Y0.\nZ1.\nG1 Z-1. F100.\nG2 X10.5 Y0.2 R-10.\nG0 Z5.\nM30\n', 'nc'), /G2 X10\.5 Y0\.2 I(-?[\d.]+) J(-?[\d.]+)/, [10.333, 0])).toBe('같음');
  expect(near(unfold(`${S}R1=31/3\nX=R1\nG1 Z-1\nG2 X10.5 Y0.2 CR=-10\nG0 Z5\nM30\n`, 'mpf'), /G2 X10\.5 Y0\.2 I=AC\(([\d.]+)\) J=AC\(([\d.]+)\)/)).toBe('같음');
  // 뒤에서 앞의 극을 쓰면 되돌린다
  const h = unfold(hei('Q1 = 31 / 3', 'CC X+1 Y+2', 'L X+Q1 R0 FMAX', 'L Z-1 F100', 'CR X+10.5 Y+0.2 R-10 DR- F200', 'L X+20 Y+2', 'C X+1 Y+21 DR+', 'M30'), 'h');
  expect(near(h, /CC X\+([\d.]+) Y\+([\d.]+)\n\d+ C X\+10\.5 Y\+0\.2 DR- F200\n\d+ CC X\+1 Y\+2\n/)).toBe('같음');
  // 딱 떨어지는 값과 틈이 넓은 원호는 처음 글 그대로다
  expect(unfold(`${S}R1=10\nX=R1\nG1 Z-1\nG2 X10.5 Y0.2 CR=-10\nG2 X=R1+15 Y0.2 CR=-8\nM30\n`, 'mpf')).toMatch(/Y0\.2 CR=-10\nG2 X=25 Y0\.2 CR=-8\n/);
});

it('634차: 사이클을 남기고 부르기만 풀어도 사이클이 부르는 윤곽은 끝난 뒤에 붙는다', () => {
  const mill = `${S}R1=5\nZ=R1 F100\nCYCLE72("KONT",5,0,2,-4,4,0,0,200,100,11,41,2,5,200)\nM30\n%_N_KONT_SPF\nG1 X10 Y10\nX50\nY40\nM17\n`;
  expect(unfold(mill, 'mpf', { frames: false })).toMatch(/M30\n%_N_KONT_SPF\nG1 X10 Y10\nX50\nY40\nM17\n$/);
  expect(unfold(mill.replace('X50\n', 'X=R1*10\n'), 'mpf', { frames: false })).toMatch(/^사이클이 부르는 윤곽이 변수를 씁니다/);
});
