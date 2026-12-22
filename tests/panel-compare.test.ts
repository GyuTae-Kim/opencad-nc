import { describe, expect, it } from 'vitest';
import { parseKdtXml, parseMpr, parsePgi, type MprPart } from '../src/index';
import { ADDED, CHANGED, GONE, comparePanels, dimsOf, featureLines, panelFeatures, samePanelFamily, type PanelCompare } from '../src/panel-compare';

// 577차: 판재 가공 파일끼리 견주기 — 답을 손으로 아는 작은 짝

const run = <T>(g: Generator<void, T>): T => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const of = (a: MprPart, b: MprPart): PanelCompare => run(comparePanels(a, b));

const V = (x: number, y: number, o: Record<string, string | number> = {}): string => macro('102 \\BohrVert\\', { XA: x, YA: y, TI: 10, DU: 5, ...o });
const macro = (head: string, o: Record<string, string | number>): string => `<${head}\n${Object.entries(o).map(([k, v]) => `${k}="${v}"`).join('\n')}\n`;
const mpr = (ops: string[], o: { size?: [number, number, number]; vars?: string; contours?: string; head?: string } = {}): MprPart => {
  const [L, B, D] = o.size ?? [600, 400, 18];
  return parseMpr(`[H\nVERSION="4.0 Alpha"\n${o.head ?? ''}\n[001\n${o.vars ?? ''}\n${o.contours ?? ''}\n${macro('100 \\WerkStck\\', { LA: L, BR: B, DI: D })}\n${ops.join('\n')}\n!\n`);
};
/** 짧은 글: 꼴·종류·면·수·옮김·바뀐 값 */
const say = (c: PanelCompare): string[] =>
  c.places.map((p) => {
    const f = (p.a.length ? c.a[p.a[0]!] : c.b[p.b[0]!])!;
    const r = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1000) / 1000 + 0 : v);
    return [
      ['빠짐', '더해짐', '바뀜'][p.type],
      `${p.kind}/${p.face}`,
      `Ø${r(f.size.diameter ?? 0)}`,
      `${Math.max(p.a.length, p.b.length)}개`,
      ...(p.move ? [`옮김 ${p.move.map(r).join(',')}`] : []),
      ...p.changes.map((x) => `${x.name}${x.key ? `:${x.key}` : ''}${x.from === undefined && x.to === undefined ? '' : ` ${r(x.from)}${x.fromThrough ? '!' : ''}→${r(x.to)}${x.toThrough ? '!' : ''}`}`),
    ].join(' ');
  });
const clean = (c: PanelCompare): void => {
  expect(say(c)).toEqual([]);
  expect([c.removed, c.added, c.changed, c.order, c.rows, c.lines, c.notes, c.keys]).toEqual([0, 0, 0, [], [], [[], []], [[], []], [[], []]]);
};

const RECT = ']1\n$E0\nKP\nX=100\nY=100\nZ=0\n$E1\nKL\nX=300\nY=100\n$E2\nKL\nX=300\nY=200\n$E3\nKL\nX=100\nY=200\n$E4\nKL\nX=100\nY=100\n';
const route = (o: Record<string, string | number> = {}): string => macro('105 \\Konturfraesen\\', { EA: '1:0', EE: '1:4', RK: 'WRKL', TNO: 101, ZA: 8, F_: 5, ...o });

describe('판재 견주기 — 같은 파일', () => {
  it('제 자신과 견주면 차이가 없다(구멍·홈·포켓·윤곽·띠·모르는 가공·한 점 윤곽)', () => {
    const p = mpr(
      [
        V(50, 50, { AN: 5, AB: 32 }),
        V(50, 50),
        macro('103 \\BohrHoriz\\', { XA: 600, YA: 40, ZA: 9, TI: 30, DU: 8, BM: 'XM' }),
        macro('109 \\Nuten\\', { XA: 20, YA: 380, XE: 580, YE: 380, NB: 4, TI: 7 }),
        macro('112 \\Tasche\\', { XA: 300, YA: 200, LA: 80, BR: 40, RD: 5, WI: 30, TI: 6 }),
        macro('181 \\FreiFormTasche\\', { EA: '1:0', TI: 5 }),
        route(),
        route({ EA: '1:2', EE: '1:2' }),
        macro('188 \\Easyedge\\', { EA: '1:0', EE: '1:1', DK: 1 }),
        macro('130 \\Mystery\\', { XA: 5, YA: 6, Q: 7 }),
      ],
      { contours: RECT },
    );
    const c = of(p, p);
    clean(c);
    expect(c.same).toBe(5 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1);
  });

  it('적힌 차례만 바뀐 구멍은 같고, 차례가 바뀐 것은 따로 센다', () => {
    const c = of(mpr([V(50, 50), V(90, 60), V(200, 70, { DU: 8 })]), mpr([V(200, 70, { DU: 8 }), V(50, 50), V(90, 60)]));
    expect(say(c)).toEqual([]);
    expect(c.same).toBe(3);
    expect(c.order).toHaveLength(1);
    // 꺼진 가공의 차례는 세지 않는다
    expect(of(mpr([V(50, 50), V(90, 60, { EN: 0 })]), mpr([V(90, 60, { EN: 0 }), V(50, 50)])).order).toEqual([]);
  });

  it('구멍 줄 하나 = 낱개(가운데 맞춤·거꾸로 적은 줄도), 변수 = 셈한 값', () => {
    const row = mpr([V(50, 50, { AN: 4, AB: 32 })]);
    clean(of(row, mpr([V(50, 50), V(82, 50), V(114, 50), V(146, 50)])));
    clean(of(row, mpr([V(98, 50, { AN: 4, AB: 32, MI: 1 })])));
    clean(of(row, mpr([V(146, 50, { AN: 4, AB: 32, WI: 180 })])));
    // 낱개를 뒤섞어 적어도 한 줄 안의 차례는 기계의 것
    clean(of(row, mpr([V(146, 50), V(50, 50), V(114, 50), V(82, 50)])));
    clean(of(mpr([macro('102 \\BohrVert\\', { XA: 'L/2', YA: 'A+10', TI: 'T-8', DU: 'IF L>500 THEN 5 ELSE 8', F_: 'V' })], { vars: 'L="600"\nA="40"\nT="18"\nV="2.5"' }), mpr([V(300, 50, { F_: '2.50' })])));
  });

  it('셋째~다섯째 자리로 반올림한 좌표는 같다: 구멍 줄 간격에 쌓인 반올림, 돌린 포켓, R로 적은 반원', () => {
    // 간격 33.33333을 33.333으로: 30번째 구멍은 0.0097 mm 어긋난다 — 옆 구멍과 바뀌지 않는다
    clean(of(mpr([V(10, 50, { AN: 18, AB: 33.33333 })]), mpr([V(10, 50, { AN: 18, AB: 33.333 })])));
    clean(of(mpr([V(33.33333, 66.66667)]), mpr([V(33.333, 66.667)])));
    const pocket = (x: number, wi: number): string => macro('112 \\Tasche\\', { XA: x, YA: 200, LA: 80.0004, BR: 40, RD: 5, WI: wi, TI: 6 });
    clean(of(mpr([pocket(300.0004, 30.0004)]), mpr([pocket(300, 30)])));
    const half = (y: number): string => `]1\n$E0\nKP\nX=100\nY=100\n$E1\nKA\nX=100\nY=${y}\nDS=1\nR=50\n`;
    const cut = route({ EE: '1:1' });
    clean(of(mpr([cut], { contours: half(200) }), mpr([cut], { contours: half(199.999) })));
    // 진짜 다른 반지름은 다르다
    expect(say(of(mpr([cut], { contours: half(200) }), mpr([cut], { contours: half(200).replace('R=50', 'R=60') })))).toEqual(['바뀜 contour/top Ø0 1개 shape']);
  });

  it('인치 판도 mm로 견준다: 셋째 자리 반올림은 같고 0.001 in은 다르다', () => {
    const inch = (x: number): MprPart => mpr([V(x, 2, { TI: 0.5, DU: 0.25 })], { size: [24, 16, 0.75], head: 'INCH="1"' });
    clean(of(inch(1.23456), inch(1.235)));
    expect(say(of(inch(1.235), inch(1.236)))).toEqual(['바뀜 drillV/top Ø6.35 1개 옮김 0.025,0,0']);
  });

  it('같은 포켓을 다르게 적은 것: 80 × 40 @0 = 40 × 80 @90 = @180, 닫힌 윤곽 포켓 = 사각 포켓', () => {
    const p = (la: number, br: number, wi: number): MprPart => mpr([macro('112 \\Tasche\\', { XA: 200, YA: 150, LA: la, BR: br, WI: wi, TI: 5 })], { contours: RECT });
    clean(of(p(200, 100, 0), p(100, 200, 90)));
    clean(of(p(200, 100, 0), p(200, 100, 180)));
    expect(say(of(p(200, 100, 0), mpr([macro('181 \\FreiFormTasche\\', { EA: '1:0', TI: 5 })], { contours: RECT })))).toEqual([]);
  });
});

describe('판재 견주기 — 다른 것', () => {
  const holes = [V(50, 50, { AN: 5, AB: 32 }), V(300, 300, { DU: 8, TI: 13, TNO: 142 })];

  it('깊이·지름·공구·켜고 끔·그 밖의 파일 값: 같은 차이는 한 곳으로 묶는다', () => {
    expect(say(of(mpr(holes), mpr([V(50, 50, { AN: 5, AB: 32, TI: 12 }), holes[1]!])))).toEqual(['바뀜 drillV/top Ø5 5개 depth 10→12']);
    expect(say(of(mpr(holes), mpr([holes[0]!, V(300, 300, { DU: 10, TI: 13, TNO: 142 })])))).toEqual(['바뀜 drillV/top Ø8 1개 diameter 8→10']);
    expect(say(of(mpr(holes), mpr([holes[0]!, V(300, 300, { DU: 8, TI: 13, TNO: 143, EN: 0 })])))).toEqual(['바뀜 drillV/top Ø8 1개 tool T142→T143 on true→false']);
    expect(say(of(mpr([V(50, 50, { F_: 2, BM: 'LS' })]), mpr([V(50, 50, { F_: '3.0', BM: 'SS' })])))).toEqual(['바뀜 drillV/top Ø5 1개 file:F_ 2→3 file:BM LS→SS']);
    // 한쪽에만 적은 값은 뜻을 몰라 「견주지 못한 부분」에
    const c = of(mpr([V(50, 50, { HP: 1 })]), mpr([V(50, 50)]));
    expect([say(c), c.keys]).toEqual([[], [['HP'], []]]);
  });

  it('더해진 구멍과 빠진 구멍: 줄에서 하나를 빼거나 더하면 그 하나만', () => {
    expect(say(of(mpr([V(50, 50, { AN: 5 })]), mpr([V(50, 50, { AN: 6 })])))).toEqual(['더해짐 drillV/top Ø5 1개']);
    // 줄을 한 칸(32 mm) 민 것: 겹치는 넷은 같고 처음 하나가 빠지고 끝에 하나가 더해진다(160 mm 떨어져 옮김으로 보지 않는다)
    expect(say(of(mpr([V(50, 50, { AN: 5 })]), mpr([V(82, 50, { AN: 5 })])))).toEqual(['빠짐 drillV/top Ø5 1개', '더해짐 drillV/top Ø5 1개']);
  });

  it('옮김: 32 mm 한 칸은 옮김, 50 mm를 넘으면 빠짐과 더해짐(그 치수가 하나뿐이면 옮김)', () => {
    const at = (x: number): MprPart => mpr([V(100, 100), V(300, 200), V(x, 300)]);
    expect(say(of(at(100), at(132)))).toEqual(['바뀜 drillV/top Ø5 1개 옮김 32,0,0']);
    expect(say(of(at(100), at(164)))).toEqual(['빠짐 drillV/top Ø5 1개', '더해짐 drillV/top Ø5 1개']);
    expect(say(of(mpr([V(100, 100)]), mpr([V(500, 300)])))).toEqual(['바뀜 drillV/top Ø5 1개 옮김 400,200,0']);
  });

  it('구멍 줄을 20 mm 옮겨도 12 mm 옆 구멍과 짝이 뒤바뀌지 않고, 한꺼번에 200 mm 옮긴 줄은 옮김 하나다', () => {
    const rows = (x: number): MprPart => mpr([V(50 + x, 50, { AN: 6 }), V(50 + x, 82, { AN: 6 }), V(400, 300)]);
    expect(say(of(rows(0), rows(20)))).toEqual(['바뀜 drillV/top Ø5 12개 옮김 20,0,0']);
    expect(say(of(rows(0), rows(200.5)))).toEqual(['바뀜 drillV/top Ø5 12개 옮김 200.5,0,0']);
    // 옮기면서 하나를 뺀 줄
    expect(say(of(mpr([V(50, 50, { AN: 6 })]), mpr([V(60, 50, { AN: 5 })])))).toEqual(['바뀜 drillV/top Ø5 5개 옮김 10,0,0', '빠짐 drillV/top Ø5 1개']);
    // 옮기고 깊이도 바꾼 것
    expect(say(of(mpr([V(50, 50, { AN: 3 })]), mpr([V(60, 50, { AN: 3, TI: 12 })])))).toEqual(['바뀜 drillV/top Ø5 3개 옮김 10,0,0 depth 10→12']);
  });

  it('판 치수가 바뀐 것: 판 줄에 한 번, 오른쪽면 구멍은 그대로, 오른쪽에서 잰 구멍은 늘어난 만큼 옮김, 관통은 관통 그대로', () => {
    const p = (L: number, D: number): MprPart =>
      mpr([V(50, 50), V(L - 50, 50), V(L - 50, 90), V(L / 2, 200), V(100, 300, { TI: D }), macro('103 \\BohrHoriz\\', { XA: L, YA: 40, ZA: D / 2, TI: 30, DU: 8, BM: 'XM' })], { size: [L, 400, D] });
    const c = of(p(600, 18), p(700, 19));
    expect(c.rows).toEqual([
      { name: 'length', from: 600, to: 700 },
      { name: 'thickness', from: 18, to: 19 },
    ]);
    expect(say(c)).toEqual(['바뀜 drillV/top Ø5 2개 옮김 100,0,0', '바뀜 drillV/top Ø5 1개 옮김 50,0,0', '바뀜 drillH/right Ø8 1개 옮김 0,0.5,0']);
    // 두께만 바꾸면 깊이 18이 더는 관통이 아니다
    expect(say(of(mpr([V(50, 50, { TI: 18 })]), mpr([V(50, 50, { TI: 18 })], { size: [600, 400, 19] })))).toEqual(['바뀜 drillV/top Ø5 1개 depth 18!→18']);
  });

  it('홈: 폭·길이·가는 쪽, 포켓: 크기·모서리·자리', () => {
    const slot = (o: Record<string, number> = {}): MprPart => mpr([macro('109 \\Nuten\\', { XA: 20, YA: 380, XE: 580, YE: 380, NB: 4, TI: 7, ...o })]);
    expect(say(of(slot(), slot({ NB: 5 })))).toEqual(['바뀜 groove/top Ø0 1개 width 4→5']);
    expect(say(of(slot(), slot({ XE: 560 })))).toEqual(['바뀜 groove/top Ø0 1개 length 560→540']);
    expect(say(of(slot(), slot({ XA: 580, XE: 20 })))).toEqual(['바뀜 groove/top Ø0 1개 dir']);
    expect(say(of(slot(), slot({ YA: 370, YE: 370 })))).toEqual(['바뀜 groove/top Ø0 1개 옮김 0,-10,0']);
    const pocket = (o: Record<string, number> = {}): MprPart => mpr([macro('112 \\Tasche\\', { XA: 300, YA: 200, LA: 80, BR: 40, RD: 5, TI: 6, ...o })]);
    expect(say(of(pocket(), pocket({ LA: 90 })))).toEqual(['바뀜 pocket/top Ø0 1개 length 80→90']);
    expect(say(of(pocket(), pocket({ RD: 4 })))).toEqual(['바뀜 pocket/top Ø0 1개 radius 5→4']);
    expect(say(of(pocket(), pocket({ XA: 310, TI: 8 })))).toEqual(['바뀜 pocket/top Ø0 1개 옮김 10,0,0 depth 6→8']);
    expect(say(of(pocket(), pocket({ XA: 310, LA: 88 })))).toEqual(['바뀜 pocket/top Ø0 1개 옮김 10,0,0 length 80→88']);
  });

  it('윤곽: 깊이(판 아랫면에서 잰 ZA)·보정 쪽·거꾸로·닫힌 경로의 시작점·꼭짓점', () => {
    const p = (o: Record<string, string | number> = {}, contours = RECT): MprPart => mpr([route(o)], { contours });
    expect(say(of(p(), p({ ZA: 0 })))).toEqual(['바뀜 contour/top Ø0 1개 depth 10→18!']);
    expect(say(of(p(), p({ RK: 'WRKR', F_: 6 })))).toEqual(['바뀜 contour/top Ø0 1개 comp left→right file:F_ 5→6']);
    expect(say(of(p(), p({ EA: '1:4', EE: '1:0' })))).toEqual(['바뀜 contour/top Ø0 1개 dir']);
    const turned = ']1\n$E0\nKP\nX=300\nY=200\n$E1\nKL\nX=100\nY=200\n$E2\nKL\nX=100\nY=100\n$E3\nKL\nX=300\nY=100\n$E4\nKL\nX=300\nY=200\n';
    expect(say(of(p(), p({}, turned)))).toEqual(['바뀜 contour/top Ø0 1개 start']);
    // 한 변을 두 토막으로 적은 것은 같은 길
    const split = RECT.replace('$E1\nKL\nX=300\nY=100\n', '$E1\nKL\nX=180\nY=100\n$E9\nKL\nX=300\nY=100\n');
    expect(say(of(p(), p({}, split)))).toEqual([]);
    expect(say(of(p(), p({}, RECT.replaceAll('X=300', 'X=310'))))).toEqual(['바뀜 contour/top Ø0 1개 shape']);
    // 같은 윤곽을 깊이만 달리 여러 번 도는 가공
    const passes = (last: number): MprPart => mpr([12, 6, last].map((z) => route({ ZA: z })), { contours: RECT });
    expect(say(of(passes(0), passes(-1)))).toEqual(['바뀜 contour/top Ø0 1개 depth 18!→19!']);
  });

  it('풀지 못한 식·모르는 가공이 한쪽에만 있으면 그 줄을 적고, 양쪽에 같으면 적지 않는다', () => {
    const plain = mpr([V(0, 50)]);
    const lost = mpr([V(0, 50, { XA: 'QQ*2' })]);
    const c = of(plain, lost);
    expect(say(c)).toEqual([]);
    expect(c.lines).toEqual([[], [lost.operations[0]!.line]]);
    expect(of(lost, lost).lines).toEqual([[], []]);
    const odd = (q: string): MprPart => mpr([V(0, 50), macro('130 \\Mystery\\', { XA: 5, YA: 6, Q: q })], { vars: 'A="7"' });
    expect(of(odd('7'), odd('A')).lines).toEqual([[], []]);
    const d = of(odd('7'), odd('8'));
    expect([say(d), d.lines[0]!.length, d.lines[1]!.length]).toEqual([[], 1, 1]);
    // 줄이 없는 알림과 읽지 않는 좌표계 표
    expect(of(plain, parseMpr(plain.lines.join('\n').replace(/\n!$/, ''))).notes).toEqual([[], ['파일 끝 표시(!)가 없음']]);
    const table = (x: number): MprPart => parseMpr(plain.lines.join('\n').replace('[001', `[K\n<00 \\Koordinatensystem\\\nNR="01"\nXP="${x}"\n[001`));
    clean(of(table(0), table(0)));
    expect(of(table(0), table(5)).lines.map((x) => x.length)).toEqual([1, 1]);
  });

  it('판 이름·재료·WerkStck 나머지 값', () => {
    const p = (m: string, fnx: number): MprPart => parseMpr(mpr([V(5, 5)], { head: `MATERIAL="${m}"\nARTICLE="A-1"` }).lines.join('\n').replace('DI="18"', `DI="18"\nFNX="${fnx}"`));
    expect(of(p('Eiche', 5), p('Buche', 7)).rows).toEqual([
      { name: 'material', from: 'Eiche', to: 'Buche' },
      { name: 'file', key: 'FNX', from: '5', to: '7' },
    ]);
  });
});

describe('판재 견주기 — PGI와 XML', () => {
  const pgi = (body: string, panel = 'length="600" width="400" thickness="18"'): MprPart => parsePgi(`<pgi><panel ${panel}>\n${body}\n</panel></pgi>`);
  const xml = (body: string): MprPart => parseKdtXml(`<KDTPanelFormat><PANEL><PanelLength>600</PanelLength><PanelWidth>400</PanelWidth><PanelThickness>18</PanelThickness></PANEL>\n${body}\n</KDTPanelFormat>`);
  const cad = (no: number, o: Record<string, string | number>): string => `<CAD><TypeNo>${no}</TypeNo><TypeName>t</TypeName>${Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</CAD>`;

  it('같은 가공을 PGI와 XML로 적은 것은 같다', () => {
    const c = of(
      pgi(
        [
          '<hole x="32" y="50" z="0" diameter="5" depth="13" direction="z-" no="3" xi="32" yi="0" zi="0"/>',
          '<hole x="600" y="200" z="9" diameter="8" depth="30" direction="x-"/>',
          '<line startX="20" startY="380" startZ="0" endX="480" endY="380" endZ="0" width="4" depth="7" direction="z+" isSaw="1"/>',
          '<pocket length="80" width="40" depth="10" direction="z-" cornerRadius="4" angle="0" centerX="340" centerY="120" centerZ="0"/>',
          '<circle centerX="100" centerY="200" centerZ="0" radius="17.5" width="35" toolName="T35" depth="13" direction="z-" empty="1"/>',
        ].join('\n'),
      ),
      xml(
        [
          cad(5, { ToolName: 'T35', CenterX: 100, CenterY: 200, Radius: 17.5, Empty: 1, Width: 35, Depth: 13 }),
          ...[32, 64, 96].map((x) => cad(1, { X1: x, Y1: 50, Depth: 13, Diameter: 5 })),
          cad(2, { X1: 600, Y1: 200, Z1: 9, Quadrant: 1, Depth: 30, Diameter: 8 }),
          cad(13, { BeginX: 20, BeginY: 380, EndX: 480, EndY: 380, Width: 4, Depth: 7, UseSaw: 1 }),
          cad(6, { X1: 300, Y1: 100, Length: 80, Width: 40, Radius: 4, Depth: 10 }),
        ].join('\n'),
      ),
    );
    expect(say(c)).toEqual([]);
    expect([c.same, c.rows, c.lines, c.order.length]).toEqual([7, [], [[], []], 1]);
  });

  it('옆면 포켓의 호(앞면)와 들머리 값, 외곽선·엣지, 이름', () => {
    const side = (r: number): MprPart => pgi(`<pocket length="60" width="8" depth="6" direction="y+" cornerRadius="${r}" angle="0" centerX="150" centerY="0" centerZ="9" entryL="${r}"/>`);
    clean(of(side(3), side(3)));
    expect(say(of(side(3), side(2)))).toEqual(['바뀜 pocket/front Ø0 1개 radius 3→2 file:entryL 3→2']);
    const rim = (x: number, band: number): MprPart =>
      pgi(`<outlines>${[[0, 0], [600, 0], [600, 400], [x, 400], [0, 300]].map(([p, q]) => `<outline x="${p}" y="${q}" bulge="0" banding="${band}"/>`).join('\n')}</outlines>`, `length="600" width="400" thickness="18" name="N${band}"`);
    expect(of(rim(100, 1), rim(100, 1)).rows).toEqual([]);
    expect(of(rim(100, 1), rim(120, 2)).rows.map((r) => r.name + (r.key ?? ''))).toEqual(['outline', 'banding', 'filename']);
  });

  it('MPR과 PGI·XML은 견주지 않는다(면을 뒤집어 적는 짝이 있어)', () => {
    expect([samePanelFamily('mpr', 'mpr'), samePanelFamily('pgi', 'xml'), samePanelFamily('mpr', 'xml'), samePanelFamily('pgi', 'mpr')]).toEqual([true, true, false, false]);
  });
});

it('가공의 3D 선: 구멍은 들어가는 원과 축, 홈은 둘레, 윤곽은 깎는 깊이의 경로', () => {
  const p = mpr([V(50, 60, { TI: 10 }), macro('103 \\BohrHoriz\\', { XA: 600, YA: 40, ZA: 9, TI: 30, DU: 8, BM: 'XM' }), route()], { contours: RECT });
  const lines = run(panelFeatures(p)).list.map((f) => {
    const out: number[] = [];
    featureLines(f, dimsOf(p), 1, out);
    return out.map((v) => Math.round(v * 1000) / 1000 + 0);
  });
  expect(lines[0]!.slice(0, 3)).toEqual([52.5, 60, 18]);
  expect(lines[0]!.slice(-6)).toEqual([50, 60, 18, 50, 60, 8]);
  expect(lines[1]!.slice(-6)).toEqual([600, 40, 9, 570, 40, 9]);
  expect(lines[2]!.slice(0, 6)).toEqual([100, 100, 8, 300, 100, 8]);
  expect(lines[2]!.length).toBe(4 * 6);
  expect([GONE, ADDED, CHANGED]).toEqual([0, 1, 2]);
});
