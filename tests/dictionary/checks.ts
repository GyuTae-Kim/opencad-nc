/**
 * G코드 사전(site/gcode/codes.json)에 실린 코드마다 해석기 확인 한 줄: 그 코드를 쓰는 짧은 프로그램(없으면 그 코드의 재생 예제)과
 * 해석 결과에서 보여야 할 것(SEEN 낱말 — data.test.ts가 푼다), 덧붙임에 적은 뷰어 알림(그 글 그대로 — 그 밖의 경고는 0이어야 한다).
 * SEEN 낱말(모두 성립해야 한다):
 *   rapid·feed·arc·drill(그 꼴 이동이 있음), cw·ccw(원호 방향), plane=N(그 평면의 원호), units=mm|inch, kind=gcode|heidenhain, dialect=…,
 *   dwell>=초, flag=비트(그 비트가 선 이동이 있음), flag!=비트@글(그 글이 든 첫 줄부터의 첫 이동에 그 비트가 없음), cycle=N(고정 사이클 N이 만든 이동),
 *   holes=N, pt=X,Y,Z(그 끝점의 이동 — Z 자리 *는 아무 높이), !pt=…(그 끝점이 없음), wcs=N, inc(증분 모달), spindle>0·spindle<0·spindle=S,
 *   spindle=0@글(그 줄부터의 첫 이동 주축 0), tools=N, tooldia=D, feedrate=F, after@글(그 줄 뒤 이동이 있음), none-after@글(그 줄 뒤 이동이 없음),
 *   stock(소재 범위), arcs>=N·feeds>=N(이송 직선 수)
 */

export interface DictionaryCheck {
  /** 확인 프로그램(없으면 사전 줄의 재생 예제) */
  program?: string;
  /** 해석 결과에서 보여야 할 것 */
  seen: string[];
  /** 덧붙임에 적은 뷰어 알림(경고 글 그대로) — 그 밖의 경고는 없어야 한다 */
  warns?: string[];
}

// ── ISO·Fanuc 계열 ──
const ISO_HEAD = ['%', 'O1000 (CHECK)', 'G21 G17 G90 G40 G49 G80', 'G54', 'T1 M06 (D10 END MILL)', 'S3000 M03', 'G00 X0. Y0. Z50.', 'G43 H01 Z10.'];
const ISO_END = ['G00 Z50.', 'M05', 'M30', '%'];
const iso = (...body: string[]): string => [...ISO_HEAD, ...body, ...ISO_END].join('\n') + '\n';
const isoBare = (...lines: string[]): string => ['%', 'O1000 (CHECK)', ...lines, '%'].join('\n') + '\n';

// ── Heidenhain 대화식(블록 번호는 차례로 붙인다 — 이어지는 줄 "  Q…"는 번호 없이) ──
function hh(...body: string[]): string {
  const lines = ['BEGIN PGM CHECK MM', 'BLK FORM 0.1 Z X+0 Y+0 Z-20', 'BLK FORM 0.2 X+100 Y+100 Z+0', 'TOOL DEF 1 L+0 R+5', 'TOOL CALL 1 Z S3000 F500', 'L Z+50 R0 FMAX M3', ...body, 'L Z+100 R0 FMAX M30', 'END PGM CHECK MM'];
  let n = 0;
  return lines.map((l) => (l.startsWith('  ') ? l : `${n++} ${l}`)).join('\n') + '\n';
}
const cyc = (head: string, ...qs: string[]): string[] => [`${head} ~`, ...qs.map((q, i) => `  ${q}${i < qs.length - 1 ? ' ~' : ''}`)];
const BORE = ['Q200=+2 ;SET-UP CLEARANCE', 'Q201=-15 ;DEPTH', 'Q206=+100 ;FEED RATE FOR PLNGNG', 'Q211=+0 ;DWELL TIME AT DEPTH', 'Q208=+250 ;RETRACTION FEED RATE', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE'];
const AT = 'L X+20 Y+20 R0 FMAX M99';

// ── Siemens Sinumerik(공구 줄의 ; D=10 주석이 공구 지름 — 포켓·홈 사이클이 쓴다) ──
const SIE_HEAD = ['; CHECK', 'N10 G90 G17 G54 G71 G94', 'N20 T="MILL_D10" D1 ; D=10', 'N30 M6', 'N40 S3000 M3 F500', 'N50 G0 X0 Y0 Z50'];
const sie = (...body: string[]): string => [...SIE_HEAD, ...body, 'N900 G0 Z50', 'N910 M5', 'N920 M30'].join('\n') + '\n';
const sieWith = (head: string, ...body: string[]): string => ['; CHECK', head, 'N20 T="MILL_D10" D1 ; D=10', 'N30 M6', 'N40 S3000 M3 F100', ...body, 'N900 M30'].join('\n') + '\n';

/** 기계 좌표 쪽 추정 알림(G28·G30·G53·SUPA — 덧붙임) */
const MACHINE = (code: string): string => `${code} 기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라 공구 축을 안전 높이(경로 맨 위 + 여유)로 그림`;
const SHIFT_Q = '보링 사이클 시프트 Q는 평면 첫 축 + 방향으로 봄(기계 매개변수에 따라 다름)';
const MANUAL = 'G88 사이클(바닥 휴지 뒤 수동 복귀)은 급속 복귀로 그림';

export const CHECKS: Record<string, DictionaryCheck> = {
  // 이동·보간
  G00: { seen: ['rapid'] },
  G01: { seen: ['feed', 'feedrate=600'] },
  G02: { seen: ['cw', 'plane=0'] },
  G03: { seen: ['ccw'] },
  G04: { seen: ['dwell>=3'] },
  // 평면
  G17: { seen: ['plane=0'] },
  G18: { seen: ['plane=1'] },
  G19: { seen: ['plane=2'] },
  // 단위
  G20: { seen: ['units=inch'] },
  G21: { program: iso('G01 Z-1. F100'), seen: ['units=mm'] },
  // 기준점·기계 좌표(덧붙임의 추정 알림)
  G28: { program: iso('G91 G28 Z0.', 'G90'), seen: ['flag=256'], warns: [MACHINE('G28')] },
  G30: { program: iso('G91 G30 Z0.', 'G90'), seen: ['flag=256'], warns: [MACHINE('G30')] },
  G53: { program: iso('G53 G00 Z0.'), seen: ['flag=8'], warns: [MACHINE('G53')] },
  // 좌표계
  G54: { program: isoBare('G21 G17 G90', 'G56', 'T1 M06', 'S3000 M03', 'G00 X0. Y0. Z10.', 'G01 Z-1. F100', 'G00 Z20.', 'M30'), seen: ['wcs=2'] },
  'G54.1': { program: isoBare('G21 G17 G90', 'G54.1 P1', 'T1 M06', 'S3000 M03', 'G00 X0. Y0. Z10.', 'G01 Z-1. F100', 'G00 Z20.', 'M30'), seen: ['wcs=6'] },
  G52: { seen: ['pt=50,0,*', 'pt=80,20,-2'] },
  G92: { program: iso('G92 X-20. Y0. Z10.', 'G00 X0.'), seen: ['pt=20,0,10'] },
  G10: { program: isoBare('G21 G17 G90', 'G10 L2 P2 X100. Y0. Z0.', 'G54', 'T1 M06', 'S3000 M03', 'G00 X0. Y0. Z10.', 'G55 G00 X0. Y0.', 'G01 Z-1. F100', 'G00 Z20.', 'M30'), seen: ['pt=100,0,-1'] },
  // 좌표 변환
  G68: { seen: ['pt=28.284,28.284,-2'] },
  G69: { program: iso('G68 X0. Y0. R90.', 'G69', 'G01 X20. Y0. F500'), seen: ['pt=20,0,10'] },
  G51: { seen: ['pt=50,50,*', 'pt=10,10,*'] },
  G50: { program: iso('G51 X0. Y0. P2.', 'G50', 'G01 X20. Y0. F500'), seen: ['pt=20,0,10'] },
  'G51.1': { seen: ['pt=-40,10,-2'] },
  'G50.1': { program: iso('G51.1 X0.', 'G50.1 X0.', 'G01 X20. Y0. F500'), seen: ['pt=20,0,10'] },
  G16: { seen: ['pt=20,34.641,*', 'holes=6'] },
  G15: { program: iso('G16', 'G01 X20. Y90. F500', 'G15', 'G01 X30. Y0.'), seen: ['pt=0,20,10', 'pt=30,0,10'] },
  // 공구 보정
  G40: { seen: ['flag!=1@G40 G01 X-20.'] },
  G41: { seen: ['flag=1'] },
  G42: { seen: ['flag=2'] },
  G43: { program: iso('G01 Z-1. F100'), seen: ['flag=4'] },
  G44: { program: isoBare('G21 G17 G90', 'T1 M06', 'S3000 M03', 'G00 X0. Y0.', 'G44 H01 Z5.', 'G01 Z-1. F100', 'G49 G00 Z50.', 'M30'), seen: ['flag=4'] },
  G49: { program: iso('G49 G00 Z100.'), seen: ['flag!=4@G49 G00'] },
  // 고정 사이클
  G73: { seen: ['cycle=73', 'holes=3'] },
  G74: { seen: ['cycle=74', 'spindle<0'] },
  G76: { program: iso('G98 G76 X10. Y10. Z-20. R2. Q0.2 P500 F100', 'G80'), seen: ['cycle=76', 'holes=1'], warns: [SHIFT_Q] },
  G80: { seen: ['flag!=16@G00 Z50. M09'] },
  G81: { seen: ['cycle=81', 'holes=6'] },
  G82: { seen: ['cycle=82', 'dwell>=1.4'] },
  G83: { seen: ['cycle=83', 'holes=2'] },
  G84: { seen: ['cycle=84', 'holes=3'] },
  G85: { seen: ['cycle=85', 'holes=2'] },
  G86: { seen: ['cycle=86', 'holes=2'] },
  G87: { program: iso('G98 G87 X10. Y10. Z-5. R-20. Q0.2 F100', 'G80'), seen: ['cycle=87', 'holes=1'], warns: [SHIFT_Q] },
  G88: { program: iso('G98 G88 X10. Y10. Z-15. R2. P500 F100', 'G80'), seen: ['cycle=88', 'holes=1'], warns: [MANUAL] },
  G89: { seen: ['cycle=89', 'dwell>=1.9'] },
  G98: { seen: ['pt=50,10,10'] },
  G99: { seen: ['pt=10,10,2'] },
  // 지령 방식·이송
  G90: { seen: ['pt=30,20,-2'] },
  G91: { seen: ['inc', 'pt=80,20,-2'] },
  'G90.1': { program: iso('G90.1', 'G01 X20. Y0. F500', 'G02 X0. Y0. I10. J0.', 'G91.1'), seen: ['arc', 'cw'] },
  'G91.1': { program: iso('G91.1', 'G01 X20. Y0. F500', 'G02 X0. Y0. I-10. J0.'), seen: ['arc', 'cw'] },
  G93: { program: iso('G93 G01 X10. F60.', 'G94'), seen: ['flag=32'] },
  G94: { program: iso('G94 G01 X10. F100'), seen: ['feedrate=100'] },
  G95: { program: iso('G95 G01 X10. F0.1', 'G94'), seen: ['flag=64'] },
  F: { program: iso('G01 Z-1. F150'), seen: ['feedrate=150'] },
  // 주축·공구·절삭유
  M03: { seen: ['spindle>0'] },
  M04: { seen: ['spindle<0'] },
  M05: { program: iso('G01 Z-1. F100', 'M05', 'G00 Z20.'), seen: ['spindle=0@G00 Z20.'] },
  S: { program: iso('S1200 M03', 'G01 Z-1. F100'), seen: ['spindle=1200'] },
  T: { seen: ['tools=2'] },
  M06: { seen: ['tools=2'] },
  M07: { program: iso('M07', 'G01 X10. F100', 'M09'), seen: ['flag=128'] },
  M08: { seen: ['flag=128'] },
  M09: { seen: ['flag!=128@G00 Z50. M09'] },
  // 프로그램 흐름
  M00: { program: iso('G01 Z-1. F100', 'M00', 'G01 X10.'), seen: ['after@M00'] },
  M01: { program: iso('G01 Z-1. F100', 'M01', 'G01 X10.'), seen: ['after@M01'] },
  M02: { program: [...ISO_HEAD, 'G01 Z-1. F100', 'M02', 'G01 X10.', '%'].join('\n') + '\n', seen: ['none-after@M02'] },
  M30: { program: [...ISO_HEAD, 'G01 Z-1. F100', 'M30', 'G01 X10.', '%'].join('\n') + '\n', seen: ['none-after@M30'] },
  M98: { seen: ['holes=6'] },
  M99: { seen: ['holes=6'] },
  M97: { program: isoBare('G21 G17 G90', 'T1 M06', 'S3000 M03', 'G00 X0. Y0. Z10.', 'M97 P100', 'G00 Z50.', 'M30', 'N100 G01 X10. F100', 'M99'), seen: ['pt=10,0,10'] },
  G65: { seen: ['pt=80,40,-3'] },

  // ── Heidenhain ──
  'hh-BEGIN-PGM': { seen: ['kind=heidenhain', 'units=mm'] },
  'hh-END-PGM': { seen: ['kind=heidenhain'] },
  'hh-BLK-FORM': { seen: ['stock'] },
  'hh-TOOL-DEF': { seen: ['tooldia=10'] },
  'hh-TOOL-CALL': { seen: ['spindle=3000', 'tools=1'] },
  'hh-L': { seen: ['feed'] },
  'hh-FMAX': { seen: ['rapid'] },
  'hh-CC': { seen: ['arc'] },
  'hh-C': { program: hh('CC X+50 Y+50', 'L X+70 Y+50 R0 FMAX', 'L Z-2 R0 F200', 'C X+30 Y+50 DR+ F500', 'L Z+50 R0 FMAX'), seen: ['ccw', 'pt=30,50,-2'] },
  'hh-CR': { program: hh('L X+70 Y+50 R0 FMAX', 'L Z-2 R0 F200', 'CR X+30 Y+50 R+20 DR- F500', 'L Z+50 R0 FMAX'), seen: ['cw', 'pt=30,50,-2'] },
  'hh-CT': { seen: ['arcs>=2'] },
  'hh-RND': { program: hh('L X+0 Y+0 R0 FMAX', 'L Z-2 R0 F200', 'L X+50 Y+0 R0 F500', 'RND R5', 'L X+50 Y+50', 'L Z+50 R0 FMAX'), seen: ['arcs>=1'] },
  'hh-CHF': { program: hh('L X+0 Y+0 R0 FMAX', 'L Z-2 R0 F200', 'L X+50 Y+0 R0 F500', 'CHF 5', 'L X+50 Y+50', 'L Z+50 R0 FMAX'), seen: ['pt=45,0,-2', 'pt=50,5,-2'] },
  'hh-LP': { seen: ['pt=70,50,-4'] },
  'hh-CP': { seen: ['arc'] },
  'hh-RL': { seen: ['flag=1'] },
  'hh-RR': { program: hh('L X-10 Y-10 R0 FMAX', 'L Z-2 R0 F200', 'L X+0 Y+0 RR F500', 'L Y+50', 'L X+50', 'L X-10 Y-10 R0', 'L Z+50 R0 FMAX'), seen: ['flag=2'] },
  'hh-R0': { seen: ['flag!=1@L Z+50 R0 FMAX'] },
  'hh-LBL': { seen: ['feeds>=4'] },
  'hh-CALL-LBL': { seen: ['pt=80,30,-2'] },
  'hh-Q': { program: hh('Q1 = 20', 'FN 1: Q2 = +Q1 + +5', 'L X+Q1 Y+Q2 R0 FMAX', 'L Z-2 R0 F200', 'L Z+50 R0 FMAX'), seen: ['pt=20,25,-2'] },
  'hh-200': { seen: ['holes=3', 'drill'] },
  'hh-201': { program: hh(...cyc('CYCL DEF 201 REAMING', ...BORE), AT), seen: ['holes=1'] },
  'hh-202': { program: hh(...cyc('CYCL DEF 202 BORING', ...BORE, 'Q214=+1 ;DISENGAGING DIRECTN', 'Q336=+0 ;ANGLE OF SPINDLE'), AT), seen: ['holes=1'] },
  'hh-203': {
    program: hh(...cyc('CYCL DEF 203 UNIVERSAL DRILLING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q201=-20 ;DEPTH', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q202=+5 ;PLUNGING DEPTH', 'Q210=+0 ;DWELL TIME AT TOP', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE', 'Q212=+0.5 ;DECREMENT', 'Q213=+3 ;BREAKS', 'Q205=+2 ;MIN. PLUNGING DEPTH', 'Q211=+0 ;DWELL TIME AT DEPTH', 'Q208=+500 ;RETRACTION FEED RATE', 'Q256=+0.2 ;DIST FOR CHIP BRKNG'), AT),
    seen: ['holes=1'],
  },
  'hh-205': {
    program: hh(...cyc('CYCL DEF 205 UNIVERSAL PECKING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q201=-30 ;DEPTH', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q202=+5 ;PLUNGING DEPTH', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE', 'Q212=+0.5 ;DECREMENT', 'Q205=+2 ;MIN. PLUNGING DEPTH', 'Q258=+0.5 ;UPPER ADV STOP DIST', 'Q259=+1 ;LOWER ADV STOP DIST', 'Q257=+5 ;DEPTH FOR CHIP BRKNG', 'Q256=+0.2 ;DIST FOR CHIP BRKNG', 'Q211=+0 ;DWELL TIME AT DEPTH', 'Q379=+0 ;STARTING POINT', 'Q253=+750 ;F PRE-POSITIONING'), AT),
    seen: ['holes=1'],
  },
  'hh-206': { program: hh(...cyc('CYCL DEF 206 TAPPING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q201=-15 ;DEPTH', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q211=+0 ;DWELL TIME AT DEPTH', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE'), AT), seen: ['holes=1'] },
  'hh-207': { program: hh(...cyc('CYCL DEF 207 RIGID TAPPING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q201=-15 ;DEPTH', 'Q239=+1.5 ;THREAD PITCH', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE'), AT), seen: ['holes=1'] },
  'hh-208': {
    program: hh(...cyc('CYCL DEF 208 BORE MILLING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q201=-10 ;DEPTH', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q334=+1 ;PLUNGING DEPTH', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE', 'Q335=+20 ;NOMINAL DIAMETER', 'Q342=+0 ;ROUGHING DIAMETER', 'Q351=+1 ;CLIMB OR UP-CUT'), 'L X+50 Y+50 R0 FMAX M99'),
    seen: ['arcs>=1'],
  },
  'hh-240': {
    program: hh(...cyc('CYCL DEF 240 CENTERING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q343=+1 ;SELECT DIA./DEPTH', 'Q201=-2 ;DEPTH', 'Q344=-6 ;DIAMETER', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q211=+0 ;DWELL TIME AT DEPTH', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE'), AT),
    seen: ['holes=1'],
  },
  'hh-251': { seen: ['feeds>=20'] },
  'hh-252': { seen: ['arcs>=4'] },
  'hh-253': {
    program: hh(...cyc('CYCL DEF 253 SLOT MILLING', 'Q215=+0 ;MACHINING OPERATION', 'Q218=+60 ;SLOT LENGTH', 'Q219=+12 ;SLOT WIDTH', 'Q368=+0 ;ALLOWANCE FOR SIDE', 'Q374=+0 ;ANGLE OF ROTATION', 'Q367=+0 ;SLOT POSITION', 'Q207=+500 ;FEED RATE FOR MILLING', 'Q351=+1 ;CLIMB OR UP-CUT', 'Q201=-6 ;DEPTH', 'Q202=+3 ;PLUNGING DEPTH', 'Q369=+0 ;ALLOWANCE FOR FLOOR', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q338=+0 ;INFEED FOR FINISHING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE', 'Q366=+1 ;PLUNGE', 'Q385=+500 ;FINISHING FEED RATE'), 'L X+50 Y+50 R0 FMAX M99'),
    seen: ['arcs>=1'],
  },
  'hh-256': {
    program: hh(...cyc('CYCL DEF 256 RECTANGULAR STUD', 'Q218=+60 ;FIRST SIDE LENGTH', 'Q424=+70 ;WORKPC. BLANK SIDE 1', 'Q219=+40 ;2ND SIDE LENGTH', 'Q425=+50 ;WORKPC. BLANK SIDE 2', 'Q220=+0 ;CORNER RADIUS', 'Q368=+0 ;ALLOWANCE FOR SIDE', 'Q224=+0 ;ANGLE OF ROTATION', 'Q367=+0 ;STUD POSITION', 'Q207=+500 ;FEED RATE FOR MILLING', 'Q351=+1 ;CLIMB OR UP-CUT', 'Q201=-6 ;DEPTH', 'Q202=+3 ;PLUNGING DEPTH', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q200=+2 ;SET-UP CLEARANCE', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE', 'Q370=+1 ;TOOL PATH OVERLAP', 'Q437=+0 ;APPROACH POSITION'), 'L X+50 Y+50 R0 FMAX M99'),
    seen: ['feeds>=4'],
  },
  'hh-257': {
    program: hh(...cyc('CYCL DEF 257 CIRCULAR STUD', 'Q223=+50 ;FINISHED PART DIA.', 'Q222=+60 ;WORKPIECE BLANK DIA.', 'Q368=+0 ;ALLOWANCE FOR SIDE', 'Q207=+500 ;FEED RATE FOR MILLING', 'Q351=+1 ;CLIMB OR UP-CUT', 'Q201=-6 ;DEPTH', 'Q202=+3 ;PLUNGING DEPTH', 'Q206=+150 ;FEED RATE FOR PLNGNG', 'Q200=+2 ;SET-UP CLEARANCE', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+20 ;2ND SET-UP CLEARANCE', 'Q370=+1 ;TOOL PATH OVERLAP', 'Q376=+0 ;STARTING ANGLE'), 'L X+50 Y+50 R0 FMAX M99'),
    seen: ['arcs>=1'],
  },
  'hh-232': {
    program: hh(...cyc('CYCL DEF 232 FACE MILLING', 'Q389=+0 ;STRATEGY', 'Q225=+0 ;STARTNG PNT 1ST AXIS', 'Q226=+0 ;STARTNG PNT 2ND AXIS', 'Q227=+2 ;STARTNG PNT 3RD AXIS', 'Q386=+0 ;END POINT 3RD AXIS', 'Q218=+100 ;FIRST SIDE LENGTH', 'Q219=+80 ;2ND SIDE LENGTH', 'Q202=+1 ;MAX. PLUNGING DEPTH', 'Q369=+0 ;ALLOWANCE FOR FLOOR', 'Q370=+1 ;MAX. OVERLAP', 'Q207=+500 ;FEED RATE FOR MILLING', 'Q385=+500 ;FINISHING FEED RATE', 'Q253=+750 ;F PRE-POSITIONING', 'Q200=+2 ;SET-UP CLEARANCE', 'Q357=+2 ;CLEARANCE TO SIDE', 'Q204=+50 ;2ND SET-UP CLEARANCE'), 'CYCL CALL'),
    seen: ['feeds>=10'],
  },
  'hh-262': {
    program: hh(...cyc('CYCL DEF 262 THREAD MILLING', 'Q335=+20 ;NOMINAL DIAMETER', 'Q239=+1.5 ;THREAD PITCH', 'Q201=-10 ;THREAD DEPTH', 'Q355=+0 ;THREADS PER STEP', 'Q253=+750 ;F PRE-POSITIONING', 'Q351=+1 ;CLIMB OR UP-CUT', 'Q200=+2 ;SET-UP CLEARANCE', 'Q203=+0 ;SURFACE COORDINATE', 'Q204=+50 ;2ND SET-UP CLEARANCE', 'Q207=+500 ;FEED RATE FOR MILLING', 'Q512=+0 ;FEED FOR APPROACH'), 'L X+50 Y+50 R0 FMAX M99'),
    seen: ['arcs>=1'],
  },
  'hh-7': { program: hh('CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+20', 'CYCL DEF 7.2 Y+10', 'L X+0 Y+0 R0 FMAX', 'L Z-2 R0 F200', 'L X+20 F500', 'L Z+50 R0 FMAX', 'CYCL DEF 7.0 DATUM SHIFT', 'CYCL DEF 7.1 X+0', 'CYCL DEF 7.2 Y+0'), seen: ['pt=40,10,-2'] },
  'hh-8': { program: hh('CYCL DEF 8.0 MIRRORING', 'CYCL DEF 8.1 X', 'L X+10 Y+10 R0 FMAX', 'L Z-2 R0 F200', 'L X+30 F500', 'L Z+50 R0 FMAX', 'CYCL DEF 8.0 MIRRORING', 'CYCL DEF 8.1'), seen: ['pt=-30,10,-2'] },
  'hh-10': { seen: ['pt=28.284,28.284,-2'] },
  'hh-11': { program: hh('CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 0.5', 'L X+10 Y+0 R0 FMAX', 'L Z-2 R0 F200', 'L X+40 F500', 'L Z+50 R0 FMAX', 'CYCL DEF 11.0 SCALING', 'CYCL DEF 11.1 SCL 1'), seen: ['pt=20,0,-1'] },
  'hh-CYCL-CALL': { seen: ['feeds>=20'] },
  'hh-M99': { seen: ['holes=3'] },
  'hh-PATTERN-DEF': { seen: ['holes=6'] },
  'hh-CYCL-CALL-PAT': { seen: ['holes=6'] },

  // ── Siemens ──
  'sie-CR': { seen: ['cw', 'dialect=siemens'] },
  'sie-AR': { program: sie('G0 X20 Y0 Z2', 'G1 Z-1 F200', 'G3 X0 Y20 AR=90 F500', 'G0 Z10'), seen: ['ccw', 'pt=0,20,-1'] },
  'sie-CIP': { seen: ['pt=80,0,-2'] },
  'sie-CT': { seen: ['arcs>=3'] },
  'sie-TURN': { program: sie('G0 X20 Y0 Z2', 'G1 Z0 F200', 'G3 X20 Y0 I-20 J0 Z-6 TURN=2 F500', 'G0 Z10'), seen: ['arc', 'pt=20,0,-6'] },
  'sie-RND': { seen: ['arcs>=1', 'pt=52,0,-2'] },
  'sie-CHF': { seen: ['pt=55.757,40,-2'] },
  'sie-CHR': { seen: ['pt=6,40,-2', 'pt=0,34,-2'] },
  'sie-AC': { seen: ['pt=60,0,-2'] },
  'sie-IC': { seen: ['pt=40,20,-2'] },
  'sie-G111': { program: sie('G111 X50 Y50', 'G0 RP=20 AP=0 Z2', 'G1 Z-1 F200', 'G1 RP=20 AP=90', 'G0 Z10'), seen: ['pt=50,70,-1'] },
  'sie-AP': { program: sie('G111 X50 Y50', 'G0 RP=20 AP=0 Z2', 'G1 Z-1 F200', 'G1 RP=20 AP=90', 'G0 Z10'), seen: ['pt=70,50,2', 'pt=50,70,-1'] },
  'sie-G70': { program: sieWith('N10 G90 G17 G70', 'N50 G0 X0 Y0 Z1', 'N60 G1 Z-0.05', 'N70 G1 X2', 'N80 G0 Z2'), seen: ['units=inch'] },
  'sie-G700': { program: sieWith('N10 G90 G17 G700', 'N50 G0 X0 Y0 Z1', 'N60 G1 Z-0.05', 'N70 G1 X2', 'N80 G0 Z2'), seen: ['units=inch'] },
  'sie-G54': { program: sieWith('N10 G90 G17 G55 G71', 'N50 G0 X0 Y0 Z10', 'N60 G1 Z-1', 'N70 G0 Z20'), seen: ['wcs=1'] },
  'sie-G505': { program: sieWith('N10 G90 G17 G505 G71', 'N50 G0 X0 Y0 Z10', 'N60 G1 Z-1', 'N70 G0 Z20'), seen: ['feed'] },
  'sie-G500': { program: sie('G500', 'G0 X10'), seen: ['rapid'], warns: ['G500(설정 원점 끄기)은 첫 작업 좌표계와 같은 원점으로 그림'] },
  'sie-SUPA': { program: sie('SUPA G0 Z0'), seen: ['flag=8'], warns: [MACHINE('G53')] },
  'sie-TRANS': { seen: ['pt=90,0,-2'] },
  'sie-ATRANS': { program: sie('TRANS X20', 'ATRANS Y10', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G1 X20 F500', 'TRANS'), seen: ['pt=40,10,-1'] },
  'sie-ROT': { program: sie('ROT RPL=90', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G1 X20 F500', 'ROT'), seen: ['pt=0,20,-1'] },
  'sie-AROT': { seen: ['pt=78.284,28.284,-2'] },
  'sie-SCALE': { program: sie('SCALE X2 Y2', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G1 X20 F500', 'SCALE'), seen: ['pt=40,0,-1'] },
  'sie-ASCALE': { program: sie('TRANS X10', 'ASCALE X2 Y2', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G1 X20 F500', 'TRANS'), seen: ['pt=50,0,-1'] },
  'sie-MIRROR': { seen: ['pt=-40,10,-2'] },
  'sie-AMIRROR': { program: sie('TRANS X10', 'AMIRROR X0', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G1 X20 F500', 'TRANS'), seen: ['pt=-10,0,-1'] },
  'sie-T': { seen: ['tools=1'] },
  'sie-D': { seen: ['tooldia=10'] },
  'sie-L': { seen: ['pt=60,30,-2'] },
  'sie-RET': { program: `${sie('SUB_A')}PROC SUB_A\nG0 X10 Y0 Z2\nG1 Z-1 F200\nG1 X30 F500\nG0 Z10\nRET\n`, seen: ['pt=30,0,-1'] },
  'sie-R': { program: sie('R1=20 R2=R1*2', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G1 X=R1 Y=R2 F500'), seen: ['pt=20,40,-1'] },
  'sie-DEF': { program: sie('DEF REAL LEN=25', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G1 X=LEN F500'), seen: ['pt=25,0,-1'] },
  'sie-GOTOF': {
    program: sie('R1=0', 'G0 X0 Y0 Z2', 'G1 Z-1 F200', 'MARK1:', 'R1=R1+10', 'G1 X=R1 F500', 'IF R1<30 GOTOB MARK1', 'IF R1>=30 GOTOF MARK2', 'G1 X100', 'MARK2:', 'G0 Z10'),
    seen: ['pt=30,0,-1', '!pt=100,0,-1'],
  },
  'sie-MCALL': { seen: ['holes=4'] },
  'sie-G4': { program: sie('G0 X0 Y0 Z2', 'G1 Z-1 F200', 'G4 F1.5', 'G0 Z10'), seen: ['dwell>=1.5'] },
  'sie-CYCLE81': { seen: ['holes=4'] },
  'sie-CYCLE82': { program: sie('G0 X10 Y10', 'CYCLE82(10, 0, 2, -5, , 1)'), seen: ['holes=1', 'dwell>=1'] },
  'sie-CYCLE83': { seen: ['holes=2'] },
  'sie-CYCLE84': { program: sie('G0 X10 Y10 Z10', 'CYCLE84(10, 0, 2, -15, , 0, 3, , 1.25, 0, 400, 400)'), seen: ['holes=1'] },
  'sie-CYCLE840': { program: sie('G0 X10 Y10 Z10', 'CYCLE840(10, 0, 2, -15, , 0, 4, 3, 0, , 1.25)'), seen: ['holes=1'] },
  'sie-CYCLE85': { program: sie('G0 X10 Y10', 'CYCLE85(10, 0, 2, -15, , 0, 300, 500)'), seen: ['holes=1'] },
  'sie-CYCLE86': { program: sie('G0 X10 Y10', 'CYCLE86(10, 0, 2, -15, , 0, 3, -1, -1, 1, 45)'), seen: ['holes=1'] },
  'sie-CYCLE87': { program: sie('G0 X10 Y10', 'CYCLE87(10, 0, 2, -15, , 3)'), seen: ['holes=1'] },
  'sie-CYCLE88': { program: sie('G0 X10 Y10', 'CYCLE88(10, 0, 2, -15, , 1, 3)'), seen: ['holes=1'], warns: [MANUAL] },
  'sie-CYCLE89': { program: sie('G0 X10 Y10', 'CYCLE89(10, 0, 2, -15, , 1)'), seen: ['holes=1'] },
  'sie-HOLES1': { seen: ['holes=4', 'pt=70,10,2'] },
  'sie-HOLES2': { seen: ['holes=6'] },
  'sie-POCKET3': { seen: ['feeds>=10'] },
  'sie-POCKET4': { seen: ['arcs>=4'] },
  'sie-SLOT1': { program: sie('SLOT1(10, 0, 2, -4, , 4, 30, 12, 50, 50, 20, 0, 90, 100, 300, 2, 2, 0, 0, 0)'), seen: ['feeds>=8'] },
  'sie-SLOT2': { program: sie('SLOT2(10, 0, 2, -4, , 3, 40, 12, 50, 50, 30, 0, 120, 100, 300, 2, 2, 0, 0, 0)'), seen: ['arcs>=6'] },
  'sie-LONGHOLE': { program: sie('LONGHOLE(10, 0, 2, -4, , 4, 30, 50, 50, 20, 0, 90, 100, 300, 2)'), seen: ['feeds>=8'] },
  'sie-CYCLE71': { program: sie('CYCLE71(10, 0, 2, -2, 0, 0, 60, 40, 0, 1, 8, 5, 0, 1000, 31, 2)'), seen: ['feeds>=10'] },
  'sie-CYCLE76': { program: sie('CYCLE76(10, 0, 2, -5, , 40, 30, 5, 50, 50, 0, 2, 0, 0, 500, 300, 0, 1, 40, 50)'), seen: ['arcs>=4'] },
  'sie-CYCLE77': { program: sie('CYCLE77(10, 0, 2, -5, , 30, 50, 50, 2, 0, 0, 500, 300, 0, 1, 40)'), seen: ['arcs>=4'] },
  'sie-CYCLE90': { program: sie('CYCLE90(10, 0, 2, -6, , 20, 17, 1.5, 300, 3, 1, 50, 50)'), seen: ['arcs>=4'] },
};
