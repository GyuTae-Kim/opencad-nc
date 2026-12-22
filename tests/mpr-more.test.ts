import { describe, expect, it } from 'vitest';
import { parseMpr, type MprDrillOp, type MprOtherOp } from '../src/mpr';
import { mprToScene } from '../src/scene';
import { panelSimSource } from '../src/sim/panel-source';

const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const head = `[H\nVERSION="4.0 Alpha"\nINCH="0"\n`;
const board = `<100 \\WerkStck\\\nLA="200"\nBR="100"\nDI="19"\n`;

describe('MPR 보완', () => {
  it('뒤에 정의된 변수를 쓰는 식도 풀고(안내 경고), 함수 인수 구분 ;', () => {
    const p = parseMpr(`${head}[001\nA="B*2"\nKM="a"\nB="5"\nKM="b"\nM="MAX(3;7)+IF(0;1;2)"\nKM="m"\n${board}!\n`);
    expect(p.variables.map((v) => [v.name, v.value])).toEqual([
      ['A', 10],
      ['B', 5],
      ['M', 9],
    ]);
    expect(p.warnings.some((w) => w.includes('뒤에 정의된 변수'))).toBe(true);
    expect(p.warnings.some((w) => w.includes('계산할 수 없음'))).toBe(false);
  });

  it('윤곽 KR(둥글리기)·KF(모따기): 앞뒤 직선 모서리를 자르고 호·직선을 넣는다', () => {
    const p = parseMpr(`${head}${board}]1
$E0
KP
X=0
Y=0
Z=19

$E1
KL
X=100
Y=0

$E2
KR
R=10

$E3
KL
X=100
Y=50

$E4
KF
R=5

$E5
KL
X=0
Y=50
!
`);
    const els = p.contours[0]!.elements;
    expect(els.map((e) => [e.type, e.index, r3(e.x), r3(e.y)])).toEqual([
      ['KP', 0, 0, 0],
      ['KL', 1, 90, 0],
      ['KR', 2, 100, 10],
      ['KL', 3, 100, 45],
      ['KF', 4, 95, 50],
      ['KL', 5, 0, 50],
    ]);
    const kr = els[2]!;
    expect([r3(kr.arc!.cx), r3(kr.arc!.cy), r3(kr.arc!.sweep)]).toEqual([90, 10, r3(Math.PI / 2)]);
    expect(kr.radius).toBe(10);
    expect(els[4]!.arc).toBeUndefined();
    expect(p.warnings.filter((w) => w.includes('KR') || w.includes('KF'))).toEqual([]);
  });

  it('크기 없음·변보다 큰 둥글리기는 모서리 그대로(경고 — 원호가 낀 모서리는 mpr-arc-corner.test.ts)', () => {
    const p = parseMpr(`${head}${board}]1
$E0
KP
X=0
Y=0

$E1
KL
X=10
Y=0

$E2
KR
R=50

$E3
KL
X=10
Y=10

$E4
KR

$E5
KA
X=20
Y=20
R=10
DS=1
!
`);
    expect(p.contours[0]!.elements.map((e) => e.type)).toEqual(['KP', 'KL', 'KL', 'KA']);
    expect(p.warnings.some((w) => w.includes('크기가 변보다 큼'))).toBe(true);
    expect(p.warnings.some((w) => w.includes('KR에 크기(R)가 없음'))).toBe(true);
  });

  it('모르는 매크로는 XA·YA 위치를 점으로(묶음 기타 가공(위치))', () => {
    const p = parseMpr(`${head}${board}<139 \\Komponente\\\nXA="50"\nYA="20"\n<140 \\Etwas\\\nIN="1"\n!\n`);
    const ops = p.operations.filter((o) => o.kind === 'other') as MprOtherOp[];
    expect(ops.map((o) => o.at)).toEqual([[50, 20, 19], undefined]);
    expect(p.warnings.some((w) => w.includes('위치(점)'))).toBe(true);
    const s = mprToScene(p);
    const pts = s.points!.find((x) => x.id === 'mpr-other-pos')!;
    expect(pts.group).toBe('기타 가공(위치)');
    expect(Array.from(pts.positions)).toEqual([50, 20, 19]);
    expect(Array.from(pts.pointIds!)).toEqual([0]);
  });

  it('값 "STANDARD"(이송·공구 기본값)는 식으로 계산하지 않고 경고 없이 기본값으로 읽는다', () => {
    const p = parseMpr(`${head}${board}]1
$E0
KP
X=0
Y=0
Z=19

$E1
KL
X=200
Y=0

<105 \\Konturfraesen\\
EA="1:0"
EE="1:1"
TI="5"
F_="STANDARD"
TNO="STANDARD"
S_="standard"

<102 \\BohrVert\\
XA="50"
YA="50"
TI="10"
DU="8"
TNO=" STANDARD "
!
`);
    expect(p.warnings.filter((w) => w.includes('계산할 수 없음'))).toEqual([]);
    const c = p.operations.find((o) => o.kind === 'contour')!;
    expect(c.tool).toBeUndefined();
    expect('feed' in c ? c.feed : undefined).toBeUndefined();
    // 수나 식은 그대로 계산
    const q = parseMpr(`${head}${board}<102 \\BohrVert\\\nXA="50"\nYA="50"\nTI="10"\nDU="8"\nTNO="3+2"\n!\n`);
    expect(q.operations[0]!.tool).toBe(5);
    // 모르는 이름은 여전히 경고
    const bad = parseMpr(`${head}${board}<102 \\BohrVert\\\nXA="50"\nYA="50"\nTI="10"\nDU="8"\nTNO="STANDARDX"\n!\n`);
    expect(bad.warnings.some((w) => w.includes('계산할 수 없음'))).toBe(true);
  });

  it('131 UfluBohr(아래쪽 드릴 장치): 위에서 본 (XA, YA)에서 아랫면(Z 0) 위로 TI만큼 수직 구멍', () => {
    const p = parseMpr(`${head}${board}<131 \\UfluBohr\\
XA="40"
YA="30"
TI="12"
DU="5"
AB="10"
WI="0"
F_="STANDARD"

<131 \\UfluBohr\\
XA="60"
YA="30"
TI="25"
DU="5"
AN="3"
AB="32"
WI="90"
!
`);
    expect(p.warnings).toEqual([]);
    const [a, b] = p.operations as import('../src/mpr').MprDrillOp[];
    expect(a!.kind).toBe('drillV');
    expect(a!.macro).toBe('UfluBohr');
    expect(a!.holes).toEqual([{ start: [40, 30, 0], dir: [0, 0, 1], depth: 12 }]);
    expect(a!.diameter).toBe(5);
    expect(a!.through).toBe(false);
    // 여러 구멍(AN·AB·WI)과 두께보다 깊은 TI(관통 — 두께까지)
    expect(b!.holes.map((h) => h.start.map(r3))).toEqual([
      [60, 30, 0],
      [60, 62, 0],
      [60, 94, 0],
    ]);
    expect(b!.holes[0]!.depth).toBe(19);
    expect(b!.through).toBe(true);
    expect(p.stats).toMatchObject({ drillOps: 2, holes: 4, other: 0 });
    // 장면: 수직 구멍 묶음의 원기둥이 Z 0~12(아랫면 쪽)에 있고 위치 점(지원하지 않는 가공)은 없다
    const s = mprToScene(p);
    const m = s.meshes.find((x) => x.id === 'mpr-op-0')!;
    let zMin = Infinity;
    let zMax = -Infinity;
    for (let i = 2; i < m.positions.length; i += 3) {
      zMin = Math.min(zMin, m.positions[i]!);
      zMax = Math.max(zMax, m.positions[i]!);
    }
    expect([r3(zMin), r3(zMax)]).toEqual([0, 12]);
    expect(m.group).toBe('수직 구멍');
    expect((s.points ?? []).some((q) => q.id === 'mpr-other-pos')).toBe(false);
  });

  // 540차: 실제 파일에는 같은 번호에 다른 이름(영어 이름 등)을 쓴 매크로가 있다(105 Router·Aussenkonturfraesen, 101 Comment,
  // 181 free form pocket, 100 Board Defination). 값 이름은 같은 번호의 독일어 이름과 같다. 이름이 표에 없으면 번호로 읽는다
  const square = (id: number, x0: number, z: number): string =>
    `]${id}\n$E0\nKP\nX=${x0}\nY=20\nZ=${z}\n\n$E1\nKL\nX=${x0 + 40}\nY=20\n\n$E2\nKL\nX=${x0 + 40}\nY=60\n\n$E3\nKL\nX=${x0}\nY=60\n\n$E4\nKL\nX=${x0}\nY=20\n\n`;
  const renamed = `${head}<100 \\Board Defination\\\nLA="200"\nBR="100"\nDI="19"\n${square(1, 20, 19)}${square(2, 120, 0)}<101 \\Comment\\
KM="side panel"

<105 \\Router\\
EA="1:0"
EE="1:4"
ZA="14"
RK="NOWRK"
TNO="600"
KAT="Contour Fraesen"

<105 \\Aussenkonturfraesen\\
EA="1:0"
EE="1:4"
ZA="@0"
RK="WRKL"
TNO="1"

<181 \\free form pocket\\
EA="2:0"
TI="-10"
F_="STANDARD"

<131 \\Drilling from below\\
XA="40"
YA="30"
TI="12"
DU="5"
!
`;

  it('540차: 이름이 다른 같은 번호 매크로(105 Router·Aussenkonturfraesen, 101 Comment, 181 free form pocket, 100 Board Defination)를 번호로 읽는다', () => {
    const p = parseMpr(renamed);
    expect(p.warnings.filter((w) => w.includes('지원하지 않는 매크로'))).toEqual([]);
    expect(p.workpiece).toMatchObject({ length: 200, width: 100, thickness: 19 });
    expect(p.operations.map((o) => [o.macroId, o.macro, o.kind])).toEqual([
      [101, 'Comment', 'comment'],
      [105, 'Router', 'contour'],
      [105, 'Aussenkonturfraesen', 'contour'],
      [181, 'free form pocket', 'pocket'],
      [131, 'Drilling from below', 'drillV'],
    ]);
    const [, router, outer, pocket, drill] = p.operations as [unknown, import('../src/mpr').MprContourOp, import('../src/mpr').MprContourOp, import('../src/mpr').MprBoxOp, import('../src/mpr').MprDrillOp];
    // Router: ZA 수 → 아랫면에서 14 높이(564차), 보정 없음 / Aussenkonturfraesen: ZA="@0" → 윤곽 Z 그대로, WRKL → 왼쪽 보정
    expect(router.path!.map((q) => [q.x, q.y, q.z])).toEqual([
      [20, 20, 14],
      [60, 20, 14],
      [60, 60, 14],
      [20, 60, 14],
      [20, 20, 14],
    ]);
    expect(router.comp).toBe('none');
    expect(router.tool).toBe(600);
    expect([outer.comp, outer.path!.every((q) => q.z === 19), outer.startElement, outer.endElement]).toEqual(['left', true, 0, 4]);
    // free form pocket: FreiFormTasche와 같이 TI가 음수면 아랫면에서 위로 |TI|
    expect(pocket.prism).toMatchObject({ dir: [0, 0, 1], depth: 10 });
    // 번호 131(이름이 UfluBohr가 아님)도 아랫면에서 위로
    expect(drill.holes).toEqual([{ start: [40, 30, 0], dir: [0, 0, 1], depth: 12 }]);
    expect(p.stats).toMatchObject({ contourOps: 2, pockets: 1, drillOps: 1, holes: 1, other: 0 });
    // 장면: 윤곽 가공 선 둘, 기타 가공(위치) 점 없음
    const s = mprToScene(p);
    expect(s.lines.filter((l) => l.group === '윤곽 가공').length).toBe(2);
    expect((s.points ?? []).some((q) => q.id === 'mpr-other-pos')).toBe(false);
  });

  it('540차 가드: 표에 있는 이름은 번호와 상관없이 이름대로, 모르는 번호는 전과 같이 지원하지 않음(113은 541차부터 아래쪽 윤곽)', () => {
    const p = parseMpr(`${head}${board}${square(1, 20, 19)}<102 \\UfluBohr\\\nXA="40"\nYA="30"\nTI="12"\nDU="5"\n<150 \\Router\\\nXA="10"\nYA="10"\n!\n`);
    expect(p.operations.map((o) => [o.macroId, o.kind])).toEqual([
      [102, 'drillV'],
      [150, 'other'],
    ]);
    // 이름 UfluBohr가 이긴다(번호 102여도 아랫면)
    expect((p.operations[0] as import('../src/mpr').MprDrillOp).holes[0]!.start).toEqual([40, 30, 0]);
    expect(p.warnings.filter((w) => w.includes('지원하지 않는 매크로')).map((w) => w.replace(/^\d+번 줄: /, ''))).toEqual([
      '지원하지 않는 매크로 <150 \\Router\\ — 목록과 위치(점)만 넣음',
    ]);
  });

  // 541차: 113(Unterflur-Fraesen·Router from below — 아래쪽 장치의 윤곽 가공). 실제 파일의 값 이름은 105와 같고(EA·EE·ZA·RK·TNO·MDA·MDE),
  // ZA는 판 두께 이하(두께와 같으면 관통) — UfluBohr의 TI처럼 아랫면(Z 0)에서 위로 잰 깊이. 전에는 「지원하지 않는 매크로 — 목록에만 넣음」으로 그리지 않았다
  it('541차: 113 아래쪽 윤곽(Unterflur-Fraesen·Router from below)을 아랫면에서 ZA 높이의 윤곽 가공으로 그리고 깎기에서는 아랫면 가공으로 뺀다', () => {
    const line = `]2\n$E0\nKP\nX=0\nY=80\nZ=0\n\n$E1\nKL\nX=200\nY=80\nZ=0\n\n`;
    const p = parseMpr(`${head}${board}${square(1, 20, 0)}${line}<113 \\Unterflur-Fraesen\\
EA="2:0"
EE="2:1"
MDA="SEN"
MDE="SEN_AB"
RK="NOWRK"
RI="1"
TNO="400"
S_="STANDARD"
F_="STANDARD"
ZA="7"

<113 \\Router from below\\
EA="1:0"
EE="1:4"
RK="WRKL"
TNO="800"
ZA="19"
KAT="Contour Fraesen"
MNM="Routing"

<113 \\Unterflur-Fraesen\\
EA="2:0"
EE="2:1"
ZA="@3"

<113 \\Konturfraesen\\
EA="2:0"
EE="2:1"
ZA="7"

<105 \\Router\\
EA="2:0"
EE="2:1"
ZA="7"
!
`);
    expect(p.warnings).toEqual([]);
    expect(p.operations.map((o) => [o.macroId, o.macro, o.kind, o.face])).toEqual([
      [113, 'Unterflur-Fraesen', 'contour', 'bottom'],
      [113, 'Router from below', 'contour', 'bottom'],
      [113, 'Unterflur-Fraesen', 'contour', 'bottom'],
      // 가드: 이름이 표에 있으면 번호 113이어도 이름대로(윗면에서 내려감 — 면 없음), 105도 같다(ZA는 둘 다 아랫면에서 잰 높이 — 564차)
      [113, 'Konturfraesen', 'contour', undefined],
      [105, 'Router', 'contour', undefined],
    ]);
    const [under, below, at, named, top] = p.operations as import('../src/mpr').MprContourOp[];
    // ZA 수 → 아랫면에서 그만큼 위(뒷판 홈 꼴 — 판 두께 19의 아래 7), 깊이 7
    expect(under!.path!.map((q) => [q.x, q.y, q.z])).toEqual([
      [0, 80, 7],
      [200, 80, 7],
    ]);
    expect([under!.depth, under!.tool, under!.comp, under!.contour, under!.startElement, under!.endElement]).toEqual([7, 400, 'none', 2, 0, 1]);
    // 두께와 같은 ZA = 관통(윗면 높이), WRKL → 왼쪽 보정, 닫힌 윤곽 끝까지
    expect([below!.path!.length, below!.path!.every((q) => q.z === 19), below!.depth, below!.comp, below!.tool, below!.label]).toEqual([5, true, 19, 'left', 800, 'Routing']);
    // "@d" → 윤곽 Z(0)에서 d 위
    expect([at!.path!.every((q) => q.z === 3), at!.depth]).toEqual([true, 3]);
    expect([named!.path!.every((q) => q.z === 7), named!.depth, top!.path!.every((q) => q.z === 7), top!.depth]).toEqual([true, 12, true, 12]);
    expect(p.stats).toMatchObject({ contourOps: 5, other: 0 });
    // 장면: 윤곽 가공 선 다섯(쓰지 않은 「윤곽」 선 없음), 아래쪽 윤곽의 깊이 표시는 아랫면(Z 0)에서 경로까지
    const s = mprToScene(p);
    const ops = s.lines.filter((l) => l.group === '윤곽 가공');
    expect(ops.length).toBe(5);
    expect(s.lines.some((l) => l.group === '윤곽')).toBe(false);
    const zs = (id: string): number[] => {
      const pos = s.lines.find((l) => l.id === id)!.positions;
      const out: number[] = [];
      for (let i = 2; i < pos.length; i += 3) out.push(r3(pos[i]!));
      return out;
    };
    // 경로 한 조각(7 → 7)과 깊이 표시(0 → 7)
    expect(zs('mpr-op-0')).toEqual([7, 7, 0, 7]);
    // 윗면 윤곽의 깊이 표시는 전과 같이 윗면(19)에서
    expect(zs('mpr-op-4')).toEqual([7, 7, 19, 7]);
    // 깎기: 아래쪽 윤곽 셋은 「아랫면 가공」으로 빼고 윗면 윤곽 둘만 깎는다
    const src = panelSimSource(p);
    expect(src.skipped.map((k) => [k.op, k.code])).toEqual([
      [0, 'bottom'],
      [1, 'bottom'],
      [2, 'bottom'],
    ]);
    expect(src.items.map((it) => it.op)).toEqual([3, 4]);
  });

  // 543차: 152 Grafischer Kommentar(그림 주석 — 값은 MPR 밖 그림 파일 NM·위치 XA·YA·크기 BR·HE·색 ROT·GRUEN·BLAU·선 굵기 WIDTH뿐)와 그것을 묶는
  // 121 Block(KAT="BlockMakro" — 뒤따르는 DP개)은 실제 파일 14개(그림 주석 37 · Block 9)에서 「지원하지 않는 매크로」 알림과 「지원하지 않는 가공 위치」 점,
  // 깎기 「지원하지 않음」 건너뜀이었다. Block의 옮김·배율 값은 9개 모두 바꾸지 않는 값(XP·YP·ZP·RX·RY·CS·OC 0, AX·AY 1)이었다
  const block = (vals: string): string => `<121 \\Block\\\n${vals}KAT="BlockMakro"\nMNM="graphic"\nNM=""\nDP="2"\nKO="00"\n\n`;
  const BLOCK_VALS: [string, string][] = [
    ['XP', '0'],
    ['YP', '0'],
    ['ZP', '0'],
    ['AX', '1'],
    ['AY', '1'],
    ['RX', '0'],
    ['RY', '0'],
    ['CS', '0'],
    ['OC', '0'],
  ];
  const vals = (over: Record<string, string> = {}): string => BLOCK_VALS.map(([k, v]) => `${k}="${over[k] ?? v}"\n`).join('');
  const graphic = (n: number, xa: string, ya: string): string =>
    `<152 \\Grafischer Kommentar\\\nNM="_s${n}.ply"\nLOCAL="0"\nMD="0"\nXA="${xa}"\nYA="${ya}"\nBR="17.45"\nHE="50"\nWI="0"\nROT="0"\nGRUEN="0"\nBLAU="255"\nSTYLE="0"\nWIDTH="1"\nKAT="Grafischer Kommentar"\nMNM="${n}"\nORI=""\nKO="00"\n\n`;

  it('543차: 152 Grafischer Kommentar와 옮김·배율 없는 121 Block은 가공이 아닌 주석 — 알림·「지원하지 않는 가공 위치」 점·깎기 건너뜀 없이 목록에만', () => {
    const p = parseMpr(`${head}${board}${block(vals())}${graphic(1, '91.275', '+20')}${graphic(2, '20+0', '100/2')}<102 \\BohrVert\\\nXA="40"\nYA="30"\nTI="12"\nDU="5"\n!\n`);
    expect(p.warnings).toEqual([]);
    expect(p.operations.map((o) => [o.macroId, o.macro, o.kind, o.label])).toEqual([
      [121, 'Block', 'comment', 'graphic'],
      [152, 'Grafischer Kommentar', 'comment', '1'],
      [152, 'Grafischer Kommentar', 'comment', '2'],
      [102, 'BohrVert', 'drillV', 'BohrVert'],
    ]);
    expect(p.stats).toMatchObject({ drillOps: 1, holes: 1, other: 0 });
    // 장면: 「지원하지 않는 가공 위치」 점 없음(구멍만), 깎기: 주석은 건너뜀 목록에 없음
    const s = mprToScene(p);
    expect((s.points ?? []).some((q) => q.id === 'mpr-other-pos')).toBe(false);
    const src = panelSimSource(p);
    expect([src.skipped, src.items.map((it) => it.op)]).toEqual([[], [3]]);
  });

  it('543차 가드: 옮김·배율·회전 값(XP·YP·ZP·AX·AY·RX·RY·CS·OC)이 바뀌지 않는 값이 아닌 121 Block은 전과 같이 「지원하지 않는 매크로 — 목록에만 넣음」(묶은 매크로에 적용하는 법을 모름)', () => {
    for (const [k, v] of [
      ['XP', '10'],
      ['YP', '-5'],
      ['ZP', '1'],
      ['AX', '2'],
      ['AY', '3'],
      ['RX', '90'],
      ['RY', '15'],
      ['CS', '1'],
      ['OC', '1'],
    ] as const) {
      const p = parseMpr(`${head}${board}${block(vals({ [k]: v }))}${graphic(1, '91.275', '+20')}!\n`);
      expect([k, p.operations.map((o) => [o.macroId, o.kind]), p.warnings.map((w) => w.replace(/^\d+번 줄: /, ''))]).toEqual([
        k,
        [
          [121, 'other'],
          [152, 'comment'],
        ],
        ['지원하지 않는 매크로 <121 \\Block\\ — 목록에만 넣음'],
      ]);
    }
    // 값이 빠진 Block도 바꾸지 않는 값(XP 등 0, AX·AY 1)으로 봄 — 식 값도 계산
    const p = parseMpr(`${head}${board}<121 \\Block\\\nXP="2-2"\nAX="3/3"\nDP="1"\n\n${graphic(1, '91.275', '+20')}!\n`);
    expect([p.operations.map((o) => o.kind), p.warnings]).toEqual([['comment', 'comment'], []]);
  });

  it('573차: 셈해 둔 값이 비어 있는(.R=0) 호 — .I·.J의 0을 중심으로 읽지 않고, 온 원의 중심은 시작점의 각(.WI)으로(실제 파일 꼴)', () => {
    const empty = '.X=0.000000\n.Y=0.000000\n.I=0.000000\n.J=0.000000\n.DS=0\n.R=0.000000\n.WI=4.712389\n.WO=4.712389\n';
    const arc = (from: string, to: string, ds: number, r: string, calc: string) => {
      const p = parseMpr(`${head}]1\n$E0\nKP\n${from}\nZ=0\n$E1\nKA\n${to}\nDS=${ds}\nR=${r}\n${calc}\n${board}!\n`);
      const e = p.contours[0]!.elements[1]!;
      return e.arc ? [e.arc.cx, e.arc.cy, (e.arc.sweep * 180) / Math.PI, e.radius!].map(r3) : p.warnings;
    };
    // 원점 모서리의 둥글리기: 중심 (20, 20)의 90도(전에는 (0, 0) 둘레 270도)
    expect(arc('X=20\nY=0', 'X=0\nY=20', 0, '20', empty)).toEqual([20, 20, -90, 20]);
    // 온 원: 중심 (100, 23) 반지름 17.5(전에는 (0, 0) 둘레 반지름 100)
    expect(arc('X=100\nY=23-17.5', 'X=100\nY=23-17.5', 1, '17.5', empty)).toEqual([100, 23, 360, 17.5]);
    // 셈해 둔 값이 있는 온 원은 그 중심(각 0도 값이다), 각도 중심도 모르면 전과 같이 알림
    expect(arc('X=40\nY=50', 'X=40\nY=50', 0, '17.5', '.I=22.5\n.J=50\n.R=17.5\n.WI=0\n.WO=0\n')).toEqual([22.5, 50, -360, 17.5]);
    expect(arc('X=40\nY=50', 'X=40\nY=50', 0, '17.5', '')).toEqual([expect.stringContaining('호 중심을 정할 수 없어')]);
    expect(arc('X=40\nY=50', 'X=40\nY=50', 0, '17.5', empty.replace(/4\.712389/g, '0.000000'))).toEqual([expect.stringContaining('호 중심을 정할 수 없어')]);
    // 가드: 셈해 둔 중심으로 큰 호를 고르던 것은 그대로
    expect(arc('X=20\nY=0', 'X=0\nY=20', 0, '20', '.I=0\n.J=0\n.R=20\n')).toEqual([0, 0, -270, 20]);
  });

  it('573차: 수평 구멍 줄의 가운데 맞춤(MI)은 수직 구멍과 같은 뜻, 판 크기 이름(_BSX)을 쓰는 변수 식도 풀림', () => {
    const rowOf = (bm: string, mi: string): number[][] => {
      const p = parseMpr(`${head}${board}<103 \\BohrHoriz\\\nXA="${bm === 'XP' ? 0 : 100}"\nYA="${bm === 'XP' ? 50 : 0}"\nZA="9"\nDU="8"\nTI="30"\nAN="3"\nAB="32"\nBM="${bm}"\n${mi}!\n`);
      return (p.operations[0] as MprDrillOp).holes.map((h) => h.start);
    };
    expect(rowOf('XP', 'MI="1"\n')).toEqual([[0, 18, 9], [0, 50, 9], [0, 82, 9]]);
    expect(rowOf('YP', 'MI="1"\n')).toEqual([[68, 0, 9], [100, 0, 9], [132, 0, 9]]);
    expect(rowOf('XP', 'MI="0"\n')).toEqual([[0, 50, 9], [0, 82, 9], [0, 114, 9]]);
    expect(rowOf('XP', '')).toEqual(rowOf('XP', 'MI="0"\n'));
    const v = parseMpr(`${head}[001\na="_BSX/2+b"\nKM=""\nb="_BSZ"\nKM=""\nc="nope+1"\nKM=""\n${board}!\n`);
    expect(v.variables.map((x) => x.value)).toEqual([119, 19, undefined]);
    expect(v.warnings).toEqual([expect.stringContaining('변수 c 식 "nope+1"')]);
  });
});
