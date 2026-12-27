/**
 * 630차: 선반 프로그램을 한 파일로 잇기(src/join-lathe.ts · src/sim/turn-line.ts). 답은 모두 손으로 적었다: 합친 글의 그 자리와, 짓지 않으면 「프로그램:줄 까닭」.
 * 지은 것은 모두 다시 읽어 이동과 깎은 모양까지 견준 것이다.
 */
import { describe, expect, it } from 'vitest';
import { parseForView } from '../src/app/payload';
import { aloneOf, checkTurned, makeTurnJoined, orderTurn, settle, type TurnAsk, type TurnDoc, type TurnJoined, type TurnPart, type TurnWay } from '../src/join-lathe';
import { rerunWhy } from '../src/join';
import { turnComp, turnStock, turnToolRows } from '../src/sim/turn-setup';
import { sourceLine } from '../src/text';

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const enc = new TextEncoder();
type Sys = 'A' | 'B' | 'C';
const read = (t: string | Uint8Array, sys: Sys, dialect: 'fanuc' | 'haas' = 'fanuc', again = false): TurnDoc & { tools: never } => parseForView('a.nc', typeof t === 'string' ? enc.encode(t) : t.slice(), { dialect, lathe: true, latheSystem: sys, steps: true, again }).nc! as never;
interface In {
  text: string;
  copies?: number;
  way?: TurnWay;
  wcs?: string;
  pitch?: number;
}
interface How {
  order?: TurnAsk['order'];
  same?: [string, string][];
  sys?: Sys;
  dialect?: 'haas';
}
function build(list: In[], { order = 'part', same = [], sys = 'A', dialect }: How): { parts: TurnPart[]; ask: TurnAsk } {
  const parts: TurnPart[] = [];
  const picked = new Map(same);
  list.forEach(({ text, copies = 1, way = 'bar', wcs = null, pitch }, file) => {
    const doc = settle(read(text, sys, dialect));
    const line = (i: number): string => sourceLine(doc.source, i);
    const rows = turnToolRows(doc as never, line, doc.source.lineCount, {});
    const one = { doc, bytes: enc.encode(text), file, tools: rows, stock: turnStock(doc as never, rows), comp: turnComp(doc as never, rows, 0.0005, line), wide: 0.5 };
    const got = run(aloneOf({ ...one, way, pitch: 0, wcs }));
    const alone = 'text' in got ? null : got;
    for (let c = 0; c < copies; c++) {
      const cut = parts.at(-1)?.alone?.parted;
      parts.push({ ...one, alone, way: c ? 'bar' : way, wcs, pitch: pitch ?? (cut && alone ? alone.front - cut[0] : 0) + 0.5 });
      if (c) for (const r of rows) picked.set(`${parts.length - 1}:${r.number}`, `${parts.length - 1 - c}:${r.number}`);
    }
  });
  return { parts, ask: { order, same: picked } };
}
/** 「공구 교환 앞→뒤 | 넣을 원점」, 새 글, 조심할 말. 짓지 않으면 까닭 */
function join(list: In[], how: How = {}): string {
  const { parts, ask } = build(list, how);
  const r = run(makeTurnJoined(parts, ask));
  if (!r.ok) return `${r.whys[0]!.part + 1}:${r.whys[0]!.line + 1} ${r.whys[0]!.text}`;
  const now = read(r.made.bytes, how.sys ?? 'A', how.dialect, true);
  const said = run(checkTurned(parts, now, r.made));
  if ('text' in said) return `다름 ${said.what} ${said.part + 1}:${said.line + 1} ${said.more ?? said.text}`;
  const rerun = rerunWhy(now as never, r.made);
  if (rerun) return `다시 돌리면 ${rerun.what} ${rerun.part + 1}:${rerun.line + 1}`;
  return `${r.made.swaps.join('→')} | ${r.made.offsets.map((x) => `${x.name} ${x.z}`).join(' ')}\n${new TextDecoder().decode(r.made.bytes)}${r.made.notes.map((x) => x.text).join('\n')}`;
}
const AWAY = 'G0 X100. Z50.\n';
const od = (t = 'T0101', x = 40): string => `(${t} - OD TURN)\n${t}\nG96 S180 M3\nG0 X52. Z2.\nG1 X${x}. F0.2\nZ-20.\nX52.\n${AWAY}`;
const groove = (z: number, t = 'T0505'): string => `(${t} - GROOVE W=3)\n${t}\nG97 S700 M3\nG0 X54. Z${z}.\nG1 X42. F0.08\nG0 X54.\n${AWAY}`;
const off = (t = 'T0303'): string => `(${t} - CUT OFF W=3)\n${t}\nG97 S800 M3\nG0 X54. Z-33.\nG1 X-1. F0.05\nG0 X54.\n${AWAY}`;
const prog = (o: number, ...l: string[]): string => `%\nO${o}\nG21 G40 G99\nG50 S2500\n${l.join('')}M30\n%\n`;
const PIN = prog(1, groove(-10), groove(-20, 'T0707'), off());
const CUT: [string, string][] = [['1:3', '0:3']];
const SUB = (x: number): string => prog(x, od().replace('G1 X40. F0.2\nZ-20.', 'M98 P100'), off()).replace(/%\n$/, `O100\nG1 X${x}0. F0.2\nZ-20.\nM99\n%\n`);
/** 어긋난 것만 모은다: [이름, 답, 든 글이나 꼴 …] */
const check = (rows: [string, string, ...(string | RegExp)[]][]): void => {
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.flatMap(([name, got, ...want]) => (want.every((w) => (typeof w === 'string' ? got.includes(w) : w.test(got))) ? [] : [`${name}: ${got}`]))).toEqual([]);
};

describe('차례와 자리', () => {
  it('홈은 모으고, 절단은 앞 부품부터, 앞면을 깎는 것은 앞 부품을 끊은 뒤에 온다', () => {
    const T = (s: string): string => s.match(/^(?:T\d{3}[1-9]|G5[4-9])$/gm)!.join(' ');
    const pins = join([{ text: PIN, copies: 3 }], { order: 'tool' });
    expect([pins.split('\n')[0], T(pins)]).toEqual(['9→3 | G55 -33.5 G56 -67', 'G54 T0505 G55 T0505 G56 T0505 T0707 G54 T0707 G55 T0707 G54 T0303 G55 T0303 G56 T0303']);
    check([
      ['앞면', join([{ text: prog(1, od(), off()), copies: 2 }], { order: 'tool' }), /^4→4 /],
      ['겹치는 황삭과 다듬질', join([{ text: prog(1, od('T0101', 44), od('T0202', 42)) }, { text: prog(2, od('T0101', 41), od('T0202', 40)), way: 'same' }], { order: 'tool', same: [['1:1', '0:1'], ['1:2', '0:2']] }), /^4→4 \| \n/],
      ['거리가 모자람', join([{ text: prog(1, od(), off()), copies: 2, pitch: 32 }]), /^2:0 앞 부품을 자르는 날이 이 부품의 앞면보다 1 mm/],
      ['다시 물림', join([{ text: prog(1, od()) }, { text: prog(2, od('T0101', 44)), way: 'stop' }], { same: [['1:1', '0:1']] }), 'G55 null', /M5\nM0\nG55\n/, '여기서 멈춥니다(M0)'],
    ]);
  });
  it('매인 것의 앞뒤를 지키며 교환이 가장 적은 차례를 찾고, 끝까지 따지지 못하면 그렇다고 한다', () => {
    // 0(T1) 1(T2) | 2(T1) 3(T2): 3은 1 뒤에, 2는 1 뒤에 와야 한다
    const need = [[], [0], [1], [2, 1]];
    expect(run(orderTurn([1, 2, 1, 2], [[], [0], [], [2]]))).toEqual({ list: [0, 2, 3, 1], exact: true });
    expect(run(orderTurn([1, 2, 1, 2], need))).toEqual({ list: [0, 1, 2, 3], exact: true });
    expect(run(orderTurn([1, 2, 1, 2], [[], [0], [], [2]], 0))).toEqual({ list: [0, 2, 3, 1], exact: false });
  });
});

describe('번호', () => {
  it('자리와 보정을 따로 옮기고, 보정 취소와 주석도 따라간다', () => {
    const with2 = (...l: string[]): string => join([{ text: prog(1, od(), off()) }, { text: prog(2, ...l, off()) }], { same: CUT });
    const both: [string, string][] = [['1:1', '0:1'], ...CUT];
    check([
      ['다른 공구가 같은 자리', with2(od('T0101', 30)), 'T0202\nG96 S180', '(T0202 - OD TURN)', '새 자리에 꽂고 보정을 넣으십시오: T02'],
      ['다른 공구의 같은 보정', with2(od('T0201')), 'T0202\nG96'],
      ['보정 취소', with2(od().replace(AWAY, `${AWAY}T0100\n`)), 'T0200\n'],
      ['같은 공구의 다른 보정', join([{ text: prog(1, od(), off()) }, { text: prog(2, od('T0111'), off()) }], { same: both }), 'T0111\n', '같은 보정 번호를 함께 씁니다(T0303)'],
      ['두 자리가 보정 하나를', join([{ text: prog(1, od(), off()) }, { text: prog(2, od(), groove(-10, 'T0501'), off()) }], { same: both }), /^2:\d+ 공구 둘이 보정 01번/],
      ['T1', join([{ text: prog(1, od('T1'), off()) }, { text: PIN }]), /^1:\d+ 공구를 T0101처럼/],
    ]);
  });
  it('윤곽을 가리키는 N과 부프로그램이 겹치면 새 번호로, 같은 파일의 부프로그램은 한 번만', () => {
    const rough = od().replace('G1 X40. F0.2\nZ-20.\nX52.', 'G71 U2. R1.\nG71 P100 Q110 U0.4 W0.1 F0.2\nN100 G0 X40.\nG1 Z-20.\nN110 X52.\nG70 P100 Q110');
    check([
      ['N', join([{ text: prog(1, rough, off()), copies: 2 }]), /G71 P1001 Q1002 [^]*N1001 G0 X40\.\nG1 Z-20\.\nN1002 X52\.\nG70 P1001 Q1002\n/],
      ['같은 파일', join([{ text: SUB(4), copies: 3 }]), /(?:M98 P100\n[^]*){3}M30\nO100\nG1 X40\. F0\.2\nZ-20\.\nM99\n%/],
      ['다른 파일', join([{ text: SUB(4) }, { text: SUB(3) }], { same: [['1:1', '0:1'], ...CUT] }), 'M98 P1001', 'O1001\nG1 X30.'],
      ['M30과 한 줄', join([{ text: prog(1, od(), off()).replace(`${AWAY}M30`, 'G28 U0 W0 M30'), copies: 2 }]), /G28 U0 W0\n\(PROGRAM 2 T0101\)\nG55\n/, /G28 U0 W0\nM30\n/],
    ]);
  });
});

describe('앞 프로그램이 남긴 것', () => {
  const after = (a: string, b: string, how: How = {}): string => join([{ text: a }, { text: b }], { same: CUT, ...how });
  it('다른 것만 다시 적고, 정할 수 없는 것은 말하거나 짓지 않는다', () => {
    const G1 = 'G1 X100. Z50.\n';
    check([
      ['한도가 남음', after(prog(1, od(), off()), PIN.replace('G50 S2500\n', '')), '최고 회전수 S2500이(가) 이 프로그램에도 남습니다'],
      ['한도 없이 가운데까지', after(prog(1, od('T0101', -1), off()).replace('G50 S2500\n', ''), PIN), 'G96)으로 가운데까지'],
      ['이송 방식', after(prog(1, od(), off()).replace('M30', 'G98\nM30'), PIN.replace(' G99', '')), /\nG99 G55\n/, '앱이 읽은 대로 G99을'],
      ['주속 일정', after(prog(1, off(), od()), prog(2, groove(-10).replace('G97 ', ''), off())), /G55\nG97\n/],
      ['G 없는 첫 이동', after(prog(1, od().replace(AWAY, G1), off().replace(AWAY, G1)), prog(2, groove(-10).replace('G0 X54.', 'X54.'), off())), /G55\nG0\n/],
      ['노즈 보정', after(prog(1, off(), od().replace('G1 X40.', 'G42 G1 X40.')), PIN), /^1:\d+ 노즈 보정/],
      ['이송 없음', after(PIN, prog(2, od().replace(' F0.2', ''), off())), /^2:\d+ 이송\(F\)/],
      ['회전수 없음', after(PIN, prog(2, od().replace('G96 S180', 'G97'), off())), /^2:\d+ 회전수\(S\)/],
      ['증분으로 시작', after(PIN, prog(2, od().replace('X52. Z2.', 'U-48. W-48.'), off())), /^2:\d+ .*처음 적은 U 값이 증분/],
      ['기준점에서 증분으로', after(PIN, prog(2, `G28 U0 W0\n${od().replace('X52. Z2.', 'X52. W-48.')}`, off())), /^2:\d+ 기준점\(G28\)에서 증분/],
      ['Z를 적지 않음', after(PIN, prog(2, od().replace('X52. Z2.', 'X52.'), off())), /^2:\d+ .*부른 뒤 Z의 자리/],
      ['소재 안에서 끝남', after(prog(1, od(), off().replace(AWAY, 'G0 X20. Z-10.\n')), PIN), /^1:\d+ 공구를 소재 밖으로/],
      ['척의 M 코드', after(prog(1, od(), 'M10\n', off()), PIN), '앞 프로그램이 쓴 M10을(를) 이 프로그램은 적지 않습니다'],
      ['척의 M 코드와 모으기', after(prog(1, od(), 'M10\n', off()), PIN, { order: 'tool' }), /^1:\d+ 기계마다 뜻이 다른 M 코드\(M10\)/],
      ['갈래와 모으기', after(prog(1, '#100=40.\n', od().replace('X40.', 'X#100'), off()), PIN, { order: 'tool' }), /^1:\d+ 변수로 갈라/],
      // 한 줄 꼴의 G71은 물러나는 거리를 적지 않아, 앞 프로그램이 두 줄 꼴로 적은 R을 쓴다
      ['사이클의 값', after(prog(1, od().replace('G1 X40. F0.2\nZ-20.\nX52.', 'G71 U2. R0.5\nG71 P10 Q20 U0.4 W0.1 F0.2\nN10 G0 X40.\nG1 Z-20.\nN20 X52.'), off()), prog(2, od('T0101', 36).replace('G1 X36. F0.2\nZ-20.\nX52.', 'G71 P30 Q40 U0.4 W0.1 D2. F0.2\nN30 G0 X36.\nG1 Z-20.\nN40 X52.'), off()), { dialect: 'haas', same: [['1:1', '0:1'], ...CUT] }), /^다름 이동 수 2:9 이 사이클은 물러나는 거리나/],
    ]);
  });
  it('300줄 뒤에서 처음 부르는 공구도 T0303으로 적은 주석에서 폭을 읽고, 물러나는 거리가 0인 G71의 날도 바깥을 향한다', () => {
    const { parts } = build([{ text: prog(1, od(), 'G0 X100.\n'.repeat(300), off()) }], {});
    expect([parts[0]!.tools.map((t) => [t.number, t.tool.kind, t.tool.size]), parts[0]!.alone]).toEqual([[[1, 'turn', 0], [3, 'groove', 3]], { front: 0, parted: [-33, -30], unknown: [] }]);
    const rough = `(T0101 - OD TURN)\nT0101\nG96 S130 M3\nG0 X52. Z2.\nG71 P10 Q20 U0.4 W0.1 D2. F0.12\nN10 G0 X22.\nG1 Z-6.\nX36. Z-13.\nN20 G1 X52.\nG70 P10 Q20\n${AWAY}`;
    // 이름이 없어도 같다: 깎은 겉을 따라 되돌아간 뒤에 X가 바뀌는 것은 물러남이 아니라 다음 층이다
    expect(['OD TURN', 'ROUGH'].map((t) => build([{ text: prog(1, rough.replace('OD TURN', t), off()) }], { dialect: 'haas' }).parts[0]!.tools[0]!.tool.tip)).toEqual([4, 4]);
  });
});

describe('원점과 체계', () => {
  const G50 = (o: number, z = 150): string => prog(o, od(), off()).replace('G50 S2500', `G50 X200. Z${z}. S2500`).replaceAll('X100. Z50.', 'X200. Z150.');
  const HOME = prog(1, `G28 U0 W0\nG50 X250. Z180.\n${od()}`, `G50 X240. Z170.\n${off()}`).replaceAll(AWAY, 'G28 U0 W0\n');
  const TEN = prog(1, 'G10 L2 P1 X0 Z-120.5\nG54\n', od(), off());
  const B = (code: string): string => prog(1, od(), off()).replace('G21 G40 G99\nG50 S2500', code);
  it('처음 프로그램이 쓰는 꼴로 옮긴다: G50은 지금 자리의 값을, 기준점과 G10은 적힌 값을 고친다', () => {
    check([
      ['시작한 자리', join([{ text: G50(1), copies: 3 }]), /\(PROGRAM 2 T0101\)\nG50 X200\. Z183\.5\n/, /\(PROGRAM 3 T0101\)\nG50 X200\. Z183\.5\n/, /G50 X200\. Z83\.\nG0 X200\. Z150\.\nM30/],
      ['값이 다름', join([{ text: G50(1) }, { text: G50(2, 160) }], { same: CUT }), /^2:4 원점을 잡는 G50/],
      ['기준점에서 공구마다', join([{ text: HOME, copies: 2 }]), 'G50 X250. Z213.5\n', 'G50 X240. Z203.5\n'],
      // 다음 공구의 G50을 앞 공구의 끝에 적은 것: 모으면 그 공구 앞에 다시 적어야 한다
      ['공구마다 모음', join([{ text: prog(1, `G28 U0 W0\nG50 X250. Z180.\n${groove(-10)}`, `G50 X240. Z170.\n${off()}`).replaceAll(AWAY, 'G28 U0 W0\n'), copies: 2 }], { order: 'tool' }), /^4→2 [^]*\(PROGRAM 1 T0303\)\nG50 X240\. Z170\.\n[^]*\(PROGRAM 2 T0303\)\nG50 X240\. Z203\.5\n/],
      ['Haas의 G50 X Z', join([{ text: G50(1), copies: 2 }], { dialect: 'haas' }), /^1:4 Haas에서 G50/],
      ['섞음', join([{ text: G50(1) }, { text: PIN }], { same: CUT }), /^2:0 처음 프로그램과 원점을 잡는 방법/],
      ['G10', join([{ text: TEN, copies: 2 }]), 'G10 L2 P2 X0 Z-154.0\nG55\n'],
      ['처음 것만 G10', join([{ text: TEN }, { text: PIN }], { same: CUT }), 'G10 L2 P2 X0. Z-154.\n'],
      ['보정을 적는 G10', join([{ text: TEN.replace('G10 L2 P1 X0 Z-120.5', 'G10 P1 X0 Z-0.1') }, { text: PIN }], { same: CUT }), /^1:5 이 G10은/],
      ['B 체계의 G92', join([{ text: B('G21 G40 G95 G90\nG92 X200. Z150. S2500').replaceAll('X100. Z50.', 'X200. Z150.'), copies: 2 }], { sys: 'B' }), 'G92 X200. Z183.5\n', '\nG92 S2500\n'],
      ['C 체계', join([{ text: B('G71 G40 G95 G90\nG92 S2500'), copies: 2 }], { sys: 'C' }), /^4→4 \| G55 -33\.5\n/],
      ['많으면 G54.1까지', join([{ text: PIN, copies: 7 }]), 'G54.1 P1\n'],
    ]);
  });
  it('망가뜨린 글은 견주기가 잡는다', () => {
    const { parts, ask } = build([{ text: TEN, copies: 2 }], {});
    const r = run(makeTurnJoined(parts, ask)) as { ok: true; made: TurnJoined };
    const text = new TextDecoder().decode(r.made.bytes);
    const at = text.indexOf('(PROGRAM 2');
    const spoil = (a: string, b: string): string => {
      const now = text.slice(0, at) + text.slice(at).replace(a, b);
      expect(now).not.toBe(text);
      const said = run(checkTurned(parts, read(now, 'A'), r.made));
      return 'text' in said ? said.what : '같음';
    };
    expect([spoil('T0101\nG96', 'T0102\nG96'), spoil('Z-154.0', 'Z-120.5'), spoil('\nG55\n', '\nG54\n'), spoil('X52. Z2.', 'X53. Z2.'), spoil('M3', 'M4'), spoil('F0.2', 'F0.3'), spoil('G50 S2500', 'G50 S2600'), spoil('Z-20.', 'Z-21.')]).toEqual(['공구', '원점', '원점', '출발점', '주축', '이송', '주축', '끝점']);
  });
  it('638차: 다시 물리는 이음의 M0은 꼭 한 번이다. 없거나 두 번이거나 다른 데 있으면 잡는다', () => {
    const { parts, ask } = build([{ text: prog(1, od()) }, { text: prog(2, od('T0101', 44)), way: 'stop' }], { same: [['1:1', '0:1']] });
    const r = run(makeTurnJoined(parts, ask)) as { ok: true; made: TurnJoined };
    const text = new TextDecoder().decode(r.made.bytes);
    const said = [text, text.replace('\nM5\nM0\n', '\nM0\nM0\n'), text.replace('\nM0\n', '\n(M0)\n')].map((t) => {
      const got = run(checkTurned(parts, read(t, 'A'), r.made));
      return 'text' in got ? got.what : '같음';
    });
    expect(said).toEqual(['같음', '멈춤', '멈춤']);
  });
});

it('630차: 첫 프로그램이 적지 않고 기대는 것(원점 · 이송 방식 · 주속 일정 · 단위)을 파일의 처음에 적고, 남는 한도와 M 코드를 말한다', () => {
  const same: How = { same: [['1:1', '0:1'], ...CUT] };
  const bare = (t: string, by = ''): string => t.replace('G21 G40 G99\nG50 S2500\n', by);
  /** 파일의 번호 줄 뒤에 더한 줄과, 처음 프로그램에 대고 한 말의 수 */
  const top = (a: string, b: string, how: How = same): string => {
    const got = join([{ text: a }, { text: b }], how).split('\n');
    const own = a.split('\n')[2]!;
    return got[0]!.includes('→') ? got.slice(3, got.indexOf(own)).join(' | ') : got[0]!;
  };
  const [a, b] = [prog(1, od(), off()), prog(2, od(), off())];
  expect([
    top(a, b), top(a.replace('G21 G40', 'G54 G21 G40'), b), top(bare(a, 'G50 S2500\n'), bare(b, 'G21 G98\nG50 S2500\n').replaceAll(/F0\.(\d+)/g, 'F9$1.')), top(bare(a, 'G40\n').replace('G97 S800 M3', 'S800 M3'), b, { ...same }),
    top(a.replace('G21 G40 G99', 'G21 G40'), b.replace('G21 G40 G99', 'G21 G94').replaceAll(/F0\.(\d+)/g, 'F9$1.'), { ...same, sys: 'B' }), top(prog(1, `G50 X100. Z50.\n${od()}`, off()), prog(2, `G50 X100. Z50.\n${od()}`, off())),
    top(prog(1, off().replace('G97 ', ''), od()), b),
  ]).toEqual(['G54', '', 'G21 | G99 | G54', 'G21 | G54', 'G95 | G54', '', 'G97 | G54']);
  check([
    ['한도', join([{ text: bare(a) }, { text: b }], same), '뒤 프로그램의 최고 회전수 S2500이(가) 파일을 다시 돌릴 때'],
    ['뜻이 다른 M', join([{ text: a }, { text: prog(2, `M12\n${od()}`, off()) }], same), '뒤 프로그램이 쓴 M12을(를) 처음 프로그램은 적지 않습니다'],
    ['사이클의 값', join([{ text: prog(1, od().replace('G1 X40. F0.2\nZ-20.\nX52.', 'G71 P30 Q40 U0.4 W0.1 D2. F0.2\nN30 G0 X40.\nG1 Z-20.\nN40 X52.'), off()) }, { text: prog(2, od().replace('G1 X40. F0.2\nZ-20.\nX52.', 'G71 U2. R0.5\nG71 P10 Q20 U0.4 W0.1 F0.2\nN10 G0 X40.\nG1 Z-20.\nN20 X52.'), off()) }], { ...same, dialect: 'haas' }), /^다시 돌리면 다시 돌리기 .* 1:9$/],
  ]);
});
