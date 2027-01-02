/**
 * 633차: Sinumerik 선반 프로그램을 한 파일로 잇기(src/join-lathe-words.ts). 답은 모두 손으로 적었다: 합친 글의 그 자리와, 짓지 않으면 「프로그램:줄 까닭」이다.
 * 지은 것은 모두 다시 읽어 이동과 깎은 모양까지 견주고, 이어서 한 번 더 돌려 본 것이다. 무작위 묶음을 따로 짠 해석기로 견준 것은 README 633차 문단에 있다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { rerunWhy } from '../src/join';
import type { TurnAsk, TurnPart, TurnWay } from '../src/join-lathe';
import { aloneWords, checkTurnWords, makeTurnWords, zeroOf } from '../src/join-lathe-words';
import { turnComp, turnPoints, turnStock, turnToolRows } from '../src/sim/turn-setup';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const enc = new TextEncoder();
const read = (t: string | Uint8Array, again = false) => parseForView('a.mpf', typeof t === 'string' ? enc.encode(t) : t.slice(), { dialect: 'siemens', lathe: true, steps: true, again } as never).nc!;
interface In {
  text: string;
  way?: TurnWay;
  wcs?: string;
  pitch?: number;
  copies?: number;
}
/** 지은 줄들과 조심할 말을 「 | 」로 이은 글. 짓지 않으면 까닭 */
function join(list: (string | In)[], order: TurnAsk['order'] = 'part', same: [string, string][] = [], spoil: (t: string) => string = (t) => t): string {
  const parts: TurnPart[] = [];
  const picked = new Map(same);
  list.forEach((x, file) => {
    const { text, way = 'bar', wcs = null, pitch, copies = 1 } = typeof x === 'string' ? { text: x } : x;
    const doc = read(text);
    const line = (i: number): string => sourceLine(doc.source, i);
    const rows = turnToolRows(doc, line, doc.source.lineCount, {});
    const one = { doc: doc as never, bytes: enc.encode(text), file, tools: rows, stock: turnStock(doc, rows, zeroOf(doc as never)), comp: turnComp(doc, rows, 0.0005, line), cut: turnPoints(doc, rows), wide: 0.5 };
    const got = run(aloneWords({ ...one, way, pitch: 0, wcs }));
    const alone = 'text' in got ? null : got;
    for (let c = 0; c < copies; c++) {
      const cut = parts.at(-1)?.alone?.parted;
      parts.push({ ...one, alone, way: c ? 'bar' : way, wcs, pitch: pitch ?? (cut && alone ? alone.front - cut[0] : 0) + 0.5 });
    }
  });
  const r = run(makeTurnWords(parts, { order, same: picked }));
  if (!r.ok) return `${r.whys[0]!.part + 1}:${r.whys[0]!.line + 1} ${r.whys[0]!.text}`;
  const text = spoil(new TextDecoder().decode(r.made.bytes));
  const now = read(text, true);
  const said = run(checkTurnWords(parts, now as never, r.made));
  if ('text' in said) return `다름 ${said.what} ${said.part + 1}:${said.line + 1}`;
  const rerun = rerunWhy(now, r.made);
  return rerun ? `다시 돌리기 ${rerun.what}` : [...text.trimEnd().split('\n'), '', ...r.made.notes.map((x) => x.text)].join(' | ');
}
const prog = (body: string, head = 'G54 G18 G90 G95 DIAMON', end = 'M30'): string => `%_N_P_MPF\n${head}\n${body}\n${end}\n`;
const turn = (o: { t?: string; s?: string; first?: string; z?: number; home?: string } = {}): string => `${o.t ?? 'T1 D1'} ; OD R0.8\n${o.s ?? 'G97 S900 M4'}\n${o.first ?? 'G0 X50 Z2'}\nG1 Z-${o.z ?? 12} F0.2\nX56\n${o.home ?? 'G0 X120 Z60'}`;
const PART = 'T8 D1 ; PARTING W=3\nG97 S700 M4\nG0 X58 Z-23\nG1 X-1 F0.08\nG0 X58\nG0 X120 Z60';
const A = prog(`${turn()}\n${PART}`);
const SAME: [string, string][] = [['1:1', '0:1'], ['1:8', '0:8']];
/** 답에 없는 조각들 */
const lacks = (rows: [string, string, ...(string | RegExp)[]][]): string[] => rows.flatMap(([name, got, ...want]) => want.filter((w) => (typeof w === 'string' ? !got.includes(w) : !w.test(got))).map((w) => `${name}: ${w} 없음 — ${got.slice(0, 600)}`));

describe('놓기: TRANS로 옮긴다', () => {
  it('원점을 TRANS로 옮기고, 스스로 적은 TRANS와 끄기에 더하고, ATRANS는 그대로 두고, 파일의 처음에서 끈다', () => {
    expect(lacks([
      ['둘', join([A, A], 'part', SAME), '%_N_P_MPF | TRANS | G54 G18', 'G0 X120 Z60 | ; PROGRAM 2 T1 | TRANS Z-23.5 | G54 G18 G90 G95 DIAMON | T1 D1', '원점은 TRANS로 옮겼습니다: 2 TRANS Z-23.5.'],
      ['끄기', join([A, prog(`TRANS\n${turn()}\n${PART}`)], 'part', SAME), '| TRANS | G54', 'DIAMON | TRANS Z-23.5 | T1'],
      ['제 TRANS', join([A, { text: prog(`TRANS Z5\nATRANS Z=3\n${turn()}\n${PART}\nTRANS`), pitch: 31.5 }], 'part', SAME), 'TRANS Z-26.5 | ATRANS Z=3 | T1', 'Z60 | TRANS Z-31.5 | M30'],
      ['고른 좌표계', join([A, { text: A, wcs: 'G55' }], 'part', SAME), '; PROGRAM 2 T1 | G55 G18 G90'],
      ['다시 물림', join([A, { text: A, way: 'stop' }], 'part', SAME), 'M5 | M0 | G55 G18'],
      ['같은 파일 둘', join([{ text: `${prog(`T1 D1 ; OD R0.8\nG96 S200 LIMS=2000 M4\nG0 X58 Z2\nCYCLE95("KONT",2,0.1,0.2,,0.25,0.15,0.1,9)\nG0 X120 Z60\n${PART}`)}%_N_KONT_SPF\nG1 X30 Z0\nZ-8\nX44\nZ-20\nX56\nM17\n`, copies: 2 }], 'part', SAME), /^(?!.*KONT_2).*TRANS Z-23\.5.*M30 \| %_N_KONT_SPF/],
    ])).toEqual([]);
  });
  it('놓을 수 없는 것은 그 줄과 까닭을 말한다', () => {
    expect(lacks([
      ['돌린 틀', join([A, prog(`MIRROR Z0\n${turn()}\nMIRROR`)]), '2:3 MIRROR(으)로 좌표계를 바꿉니다.'],
      ['끊는 날', join([A, { text: A, pitch: 20 }], 'part', SAME), '3 mm 더 안쪽까지 깎습니다'],
      ['변수로 적은 TRANS', join([A, prog(`R1=5\nTRANS Z=R1\n${turn()}`)], 'part', SAME), '2:4 '],
      ['X를 적지 않음', join([prog(turn({ home: 'G0 SUPA X200 Z150 D0' })), prog(turn({ first: 'G0 Z2' }))], 'part', SAME.slice(0, 1)), 'X의 자리'],
    ])).toEqual([]);
  });
});

describe('이음: 앞 프로그램이 남긴 것', () => {
  it('앞 프로그램이 식으로 고른 주도 주축도 되돌리고, 그 줄이 빠진 글은 내지 않는다(650차): 뒤 프로그램의 S와 M4가 다른 주축을 돌린다', () => {
    const two = (head: string, spoil?: (t: string) => string): string => join([prog(`${head}\n${turn()}`), prog(turn())], 'part', SAME.slice(0, 1), spoil);
    const seam = (t: string): string => t.replace(/(; PROGRAM 2[^\n]*\n(?:[^\n]*\n)*?)SETMS\n/, '$1STOPRE\n');
    expect([two('SETMS(3)').includes('; PROGRAM 2 T1 | TRANS Z-0.5 | SETMS | G54'), two('R1=3\nSETMS(R1)').includes('| SETMS | G54'), two('SETMS(2+1)').includes('| SETMS | G54'), two('SETMS(1)').includes('| SETMS | G54'), two('SETMS(3)', seam), two('SETMS(2+1)', seam)]).toEqual([true, true, true, true, '다름 주도 주축 2:2', '다름 주도 주축 2:2']);
  });
  it('662차: SETMS 앞에 적은 LIMS는 그때의 주축의 것이다. 나눠 적을 때 번호를 붙여, 다시 돌려도 새 주도 주축이 그 한도를 얻지 않는다', () => {
    const groove = (s: string): string => `T1 D1 ; GROOVE W=3\n${s} M4\nG0 X56 Z-10\nG1 X40 F0.2\nG0 X56\nG0 X120 Z60\n${PART}`;
    const two = (head: string): string => join([prog(`LIMS=1500\n${groove('G96 S200')}`), { text: prog(`${head}\n${groove('G96 S120')}`), pitch: 76.25 }], 'tool', SAME);
    expect(lacks([
      ['앞의 것', two('LIMS=2000\nSETMS(3)'), '; PROGRAM 2 T8 | TRANS Z-76.25 | SETMS(3) | LIMS[1]=2000'],
      ['뒤의 것', two('SETMS(3)\nLIMS=2000'), '| SETMS(3) | LIMS=2000'],
      ['같은 주축', two('LIMS=2000\nSETMS(1)'), '; PROGRAM 2 T8 | TRANS Z-76.25 | SETMS(1) | LIMS=2000'],
    ])).toEqual([]);
  });
  it('지름 · 주속 · 이송 방식 · 평면 · 주축 · 한도를 되돌리고, 되돌릴 수 없는 한도는 말한다', () => {
    const css = turn({ s: 'G96 S200 M4' });
    expect(lacks([
      ['DIAMOF', join([prog(turn({ first: 'G0 X25 Z2', home: 'G0 X60 Z60' }).replace('X56', 'X28'), 'G54 G18 G90 G95 DIAMOF'), prog(turn(), 'G54 G18 G90 G95')], 'part', SAME.slice(0, 1)), '; PROGRAM 2 T1 | DIAMON | TRANS', '앱이 읽은 대로 DIAMON을(를)'],
      ['주속', join([prog(css), prog(turn({ s: 'S1000 M4' }), 'G54 G18 G90 DIAMON')], 'part', SAME.slice(0, 1)), '| G97 | G54 G18 G90 DIAMON'],
      ['분당', join([prog(`${turn()}\nG94 F300`), prog(turn({ s: 'S1000 M4' }), 'G54 G18 G90 DIAMON')], 'part', SAME.slice(0, 1)), '| G95 | G54'],
      ['평면', join([prog(`${turn()}\nG17`), prog(turn(), 'G54 G90 G95 DIAMON')], 'part', SAME.slice(0, 1)), '; PROGRAM 2 T1 | G18 | TRANS'],
      ['주축', join([prog(`SETMS(3)\n${turn()}`), prog(turn())], 'part', SAME.slice(0, 1)), '| SETMS | G54'],
      ['LIMS', join([prog(css, 'G54 G18 G90 G95 DIAMON LIMS=2500'), prog(css)], 'part', SAME.slice(0, 1)), '앞 프로그램의 최고 회전수 LIMS=2500'],
      ['G26만 적은 프로그램', join([prog(css, 'G54 G18 G90 G95 DIAMON LIMS=1500'), prog(css, 'G54 G18 G90 G95 DIAMON\nG26 S2500')], 'part', SAME.slice(0, 1)), '; PROGRAM 2 T1 | TRANS Z-0.5 | LIMS=2500 | G54'],
      ['다시 돌릴 때 남는 LIMS', join([prog(css), prog(css, 'G54 G18 G90 G95 DIAMON\nG26 S3000'), prog(css, 'G54 G18 G90 G95 DIAMON LIMS=1500')], 'part', [['1:1', '0:1'], ['2:1', '0:1']]), 'TRANS Z-0.5 | LIMS=3000 | G54', '뒤 프로그램의 최고 회전수 LIMS=1500이(가) 파일을 다시 돌릴 때 이 프로그램에도'],
      ['G26이 남음', join([prog(turn(), 'G54 G18 G90 G95 DIAMON\nG26 S800'.replace('800', '1000')), prog(turn({ s: 'G97 S1400 M4' }))], 'part', SAME.slice(0, 1)), 'G26 S1000이(가) 남아'],
    ])).toEqual([]);
  });
  it('겹치는 공구 번호와 윤곽 · 부프로그램 · 줄 번호의 이름을 옮기고, 표지 사이의 윤곽은 부프로그램보다 앞에 둔다', () => {
    const cyc = (npp: string): string => `T1 D1 ; OD R0.8\nG96 S200 LIMS=2000 M4\nG0 X58 Z2\nCYCLE95("${npp}",2,0.1,0.2,,0.25,0.15,0.1,9)\nG0 X120 Z60\n${PART}`;
    const c = (z: number): string => `G1 X30 Z0\nZ-${z}\nX44\nZ-20\nX56`;
    expect(lacks([
      ['번호', join([A, prog(`${turn({ t: 'T1 D2' })}\n${PART}`)], 'part', SAME.slice(1)), 'T2 D2 ; OD', '꽂고 보정을 넣으십시오: T2'],
      ['이름', join([prog(turn({ t: 'T="ROUGH 80" D1' })), prog(turn({ t: 'T="ROUGH 80" D1', z: 20 }))]), '이름이 같으면 한 공구입니다'],
      ['윤곽', join([`${prog(cyc('KONT'))}%_N_KONT_SPF\n${c(8)}\nM17\n`, `${prog(cyc('KA:KE'))}KA:\n${c(14)}\nKE:\n`], 'part', SAME), 'M30 | KA: | G1 X30 Z0 | Z-14', 'KE: | %_N_KONT_SPF'],
      ['겹친 윤곽', join([`${prog(cyc('KONT'))}%_N_KONT_SPF\n${c(8)}\nM17\n`, `${prog(cyc('KONT'))}%_N_KONT_SPF\n${c(14)}\nM17\n`], 'part', SAME), 'CYCLE95("KONT_2"', '%_N_KONT_2_SPF | G1 X30 Z0 | Z-14'],
      ['GOTOF', join([prog(`GOTOF N100\nN100 ${turn()}`), prog(`GOTOF N100\nN100 ${turn()}`)], 'part', SAME.slice(0, 1)), /GOTOF N1001 \| N1001 T1.*GOTOF N1002 \| N1002 T1/],
    ])).toEqual([]);
  });
  it('공구마다 모으고, 모으지 못하는 까닭을 말한다', () => {
    const g = 'T1 D1 ; GROOVE W=3\nG97 S700 M4\nG0 X58 Z-5\nG1 X40 F0.1\nG0 X58\nG0 X120 Z60\nT2 D1 ; GROOVE W=2\nG97 S800 M4\nG0 X58 Z-10\nG1 X44 F0.1\nG0 X58\nG0 X120 Z60';
    expect(lacks([
      ['모음', join([prog(g), { text: prog(g), pitch: 20 }], 'tool', [['1:1', '0:1'], ['1:2', '0:2']]), /; PROGRAM 2 T1 \| TRANS Z-20 \| G54.*T2 D1.*; PROGRAM 1 T2 \| TRANS \| T2/],
      ['모르는 M', join([A, prog(`M68\n${turn()}`)], 'tool', SAME), '2:3 기계마다 뜻이 다른 M 코드(M68)'],
      ['그리지 않는 사이클', join([prog(`${turn()}\nCYCLE952("K1",,"",2101311,0.2)`), A], 'tool', SAME.slice(0, 1)), '1:9 앱이 그리지 않는 사이클(CYCLE952)'],
      ['이어 붙이기만', join([prog(`${turn()}\nCYCLE952("K1",,"",2101311,0.2)`), A], 'part', SAME.slice(0, 1)), '그 사이클의 움직임과 깎은 모양은 견주지 못했습니다'],
      ['회전축', join([A, prog(`${turn()}\nTRANSMIT`)]), '2:9 TRANSMIT(으)로 회전축을 씁니다'],
    ])).toEqual([]);
  });
});

it('지은 글이 달라지면 잡는다: 원점 · 공구 · 상태 · 좌표 · 빠진 줄 · 윤곽', () => {
  const all: [string, (t: string) => string][] = [
    ['원점', (t) => t.replace('TRANS Z-23.5', 'TRANS Z-23')],
    ['끄는 줄', (t) => t.replace('MPF\nTRANS\n', 'MPF\nTRANS Z1\n')],
    ['공구', (t) => t.replace(/T8 D1(?![\s\S]*T8 D1)/, 'T7 D1')],
    ['날 번호', (t) => t.replace(/T8 D1(?![\s\S]*T8 D1)/, 'T8 D2')],
    ['지름', (t) => t.replace(/DIAMON(?![\s\S]*DIAMON)/, 'DIAMOF')],
    ['회전수', (t) => t.replace(/S900(?![\s\S]*S900)/, 'S901')],
    ['좌표', (t) => t.replace(/Z-12(?![\s\S]*Z-12)/, 'Z-12.01')],
  ];
  const missed = all.flatMap(([name, f]) => {
    let same = true;
    const got = join([A, A], 'part', SAME, (t) => {
      same = f(t) === t;
      return f(t);
    });
    return same || !/^(?:다름|다시 돌리기)/.test(got) ? [name] : [];
  });
  expect(missed).toEqual([]);
  // 638차: 다시 물리는 이음의 멈춤은 꼭 한 번
  const halt = (f: (t: string) => string): string => /^다름 \S+|^%/.exec(join([A, { text: A, way: 'stop' }], 'part', SAME, f))?.[0] ?? '';
  expect([halt((t) => t), halt((t) => t.replace('\nM5\nM0\n', '\nM0\nM0\n')), halt((t) => t.replace('\nM0\n', '\n;M0\n'))]).toEqual(['%', '다름 멈춤', '다름 멈춤']);
});

it('해석기: 공구를 바꾸면 앞 공구를 물리며 적은 D0이 남지 않고, TRANS 안의 홈 사이클도 두 귀의 구간을 적는다', () => {
  const groove = (more: string, t = 'T2'): string => prog(`${turn({ home: 'G0 SUPA X200 Z150 D0' })}\n${t} ; GROOVE W=3\n${more}\nG97 S600 M4\nG0 X60 Z-5 F0.1\nCYCLE93(50,-5,8,5,0,0,0,0,0,0,0,0.1,0.1,2,0,5)\nG0 X120 Z60`);
  const [plain, slid, zero] = [read(groove('')), read(groove('TRANS Z-20')), read(groove('', 'T2 D0'))];
  expect([plain.warnItems.some((w) => /D0/.test(w.text)), zero.warnItems.some((w) => /D0/.test(w.text))]).toEqual([false, true]);
  const spans = (n: typeof plain): number[][] => Array.from({ length: n.grooves!.length / 6 }, (_, k) => n.grooves!.slice(k * 6, k * 6 + 6));
  expect(spans(slid)).toEqual(spans(plain).map((x) => x.map((v, i) => (i === 3 || i === 4 ? v - 20 : v))));
});

it('봉의 어림: CYCLE95가 층의 끝에서 바깥 · 앞으로 비키는 이송은 봉의 겉이 아니다', () => {
  // 윤곽은 X52에서 끝나고 공구는 X54로 다가간다. 비키는 길(_VRT 1 mm)의 끝 X54.4를 겉으로 보면 다가가는 급속이 소재를 지난다
  const doc = read(`${prog(`T1 D1 ; OD R0.8\nG96 S200 M4\nG0 X54 Z2\nCYCLE95("KONT",2,0.1,0.2,,0.25,0.15,0.1,9)\nG0 X120 Z60\n${PART.replace(/X58/g, 'X54')}`)}%_N_KONT_SPF\nG1 X30 Z0\nZ-16\nX52\nM17\n`);
  expect(turnStock(doc, turnToolRows(doc, (i) => sourceLine(doc.source, i), doc.source.lineCount, {}))!.outer).toBe(26);
});

it('해석기: 기준점으로 보내는 줄에 적은 M30과 M5를 듣고, LIMS는 그때의 주도 주축에만 걸린다', () => {
  const lines = (n: ReturnType<typeof read>): number[] => [...new Set(Array.from({ length: n.moves.count }, (_, i) => n.moves.line[i]! + 1))];
  // 9번 줄의 M30 뒤에 둔 윤곽의 줄은 움직이지 않는다
  expect(lines(read(`${prog(turn({ home: 'G0 X120' }), undefined, 'G75 X1=0 Z1=0 M30')}KA:\nG1 X30 Z0\nZ-8\nKE:\n`))).toEqual([6, 7, 8, 9]);
  const caps = (head: string): number[] => read(prog(turn({ s: 'G96 S200 M4' }), `G54 G18 G90 G95 DIAMON\n${head}`)).css!.filter((_, i) => i % 3 === 2 && i > 0);
  expect([caps('LIMS=2000').at(-1), caps('LIMS=2000\nSETMS(3)').at(-1), caps('SETMS(3)\nLIMS[1]=2000').at(-1), caps('SETMS(3)\nLIMS[1]=2000\nLIMS=900\nSETMS').at(-1)]).toEqual([2000, 0, 0, 2000]);
});

it('붙박이 단추 줄은 표의 붙박이 머리줄보다 위에 그린다', () => {
  // jsdom은 겹침을 셈하지 않으므로 두 규칙의 값을 견준다. 같거나 낮으면 표가 지나갈 때 머리줄이 저장 단추를 덮는다
  const layer = (file: string, rule: RegExp): number => Number(/z-index:\s*(\d+)/.exec(rule.exec(readFileSync(new URL(`../src/app/${file}`, import.meta.url), 'utf8'))?.[1] ?? '')?.[1] ?? 0);
  const [head, foot] = [layer('styles.css', /\ntable\.grid th \{([^}]*)\}/), layer('edit.css', /\.ud-actions \{([^}]*position: sticky[^}]*)\}/)];
  expect([head > 0, foot > head]).toEqual([true, true]);
});
