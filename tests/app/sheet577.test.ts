// @vitest-environment jsdom
/**
 * 577차: 작업 시트 인쇄(app/sheet.ts). 답은 손으로 적은 작은 파일의 값이고, 파일에 없는 값은 빈칸이어야 한다.
 * 종이 모양(쪽 나눔·머리 줄 반복)은 jsdom이 셈하지 않아 화면으로 보았다 — 여기서는 칸의 글과, 단추로 부른 인쇄에서만 시트를 찍는지를 본다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ framed: false }));
vi.mock('opencad-site-kit/embed/app', async (importOriginal) => ({ ...(await importOriginal<object>()), isFramed: () => env.framed }));

import type { NcDoc } from '../../src/app/doc';
import { setLengthUnits } from '../../src/app/format';
import type { InfoPanel } from '../../src/app/panel-info';
import { parseForView } from '../../src/app/payload';
import { buildSheet, opRows, printSheet, programId, usedValues } from '../../src/app/sheet';
import { makeSource } from '../../src/text';

const doc = (name: string, text: string, opts = {}): NcDoc => ({ name, job: null, ...parseForView(name, new TextEncoder().encode(text), opts) }) as unknown as NcDoc;
const cells = (el: Element): string[][] => [...el.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent!));
const facts = (el: Element): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  for (const dt of el.querySelectorAll('dt')) (out[dt.textContent!] ??= []).push(dt.nextElementSibling!.textContent!);
  return out;
};

const KDT = `<KDTPanelFormat>
 <PANEL><PanelLength>600</PanelLength><PanelWidth>400</PanelWidth><PanelThickness>18</PanelThickness><PanelMaterial>MDF</PanelMaterial><Params/></PANEL>
 <CAD><TypeNo>6</TypeNo><TypeName>Rect</TypeName><X1>300</X1><Y1>100</Y1><Length>60</Length><Width>40</Width><Radius>4</Radius><Depth>5</Depth><Enable>1</Enable></CAD>
 <CAD><TypeNo>3</TypeNo><TypeName>Vertical Line</TypeName><BeginX>10</BeginX><BeginY>380</BeginY><EndX>590</EndX><EndY>380</EndY><Width>4</Width><Depth>8</Depth><UseSaw>1</UseSaw><Enable>1</Enable></CAD>
</KDTPanelFormat>`;

const MILL = `%
O1234 (BRACKET)
G21 G90 G17
G54
T1 M6 (T1 D=10. FLAT END MILL)
G43 H1 Z50.
S1000 M3
G0 X0 Y0
G1 Z-2. F100
G41 D11 X100. F500
Y30.
G40 X0
G0 Z50.
T2 M6
S800 M4
G95 G1 X10. F0.1
G94
G55 G0 X0 Y0
M30
`;

beforeEach(() => {
  setLengthUnits('mm');
  env.framed = false;
});
afterEach(() => {
  window.dispatchEvent(new Event('beforeprint'));
  window.dispatchEvent(new Event('beforeprint'));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('577차 작업 시트의 값', () => {
  it('프로그램 번호·단위·좌표계·절삭 범위와 공구마다 지름·H·D·회전수·이송·Z 최저·시간. 파일에 없는 값은 빈칸', () => {
    const s = buildSheet(doc('a.nc', MILL), null);
    expect(s.querySelector('h1')!.textContent).toBe('a.nc');
    const f = facts(s);
    expect([f['프로그램 번호'], f['단위'], f['작업 좌표계'], f['절삭 범위'], f['소재'], f['최소 / 최대']]).toEqual([['O1234 (BRACKET)'], ['mm'], ['G54, G55'], ['100 × 30 × 52 mm'], [''], ['0, 0, -2 / 100, 30, 50', '']]);
    // 빈칸은 손으로 적을 줄이 그어지게 칸 자체가 비어 있다(sheet.css dd:empty)
    expect([...s.querySelectorAll('dd')].filter((d) => !d.childNodes.length)).toHaveLength(2);
    const [a, b] = cells(s);
    expect(a!.slice(0, 8)).toEqual(['T1', 'FLAT END MILL', '10', '1', '11', '1,000', '100 – 500', '-2']);
    // T2: 이름·지름·D가 글에 없다. H1은 켜진 채. M4와 G95 회전당 이송은 그렇게 적는다
    expect(b!.slice(0, 8)).toEqual(['T2', '', '', '1', '', '800 M4', '0.1 (G95)', '50']);
    expect(s.querySelector('img')).toBeNull();
    expect(s.querySelector('.sheet-note')!.textContent).toBe('시간은 프로그램의 이송과 급속 속도 10,000 mm/분으로 셈한 어림값입니다. 빈칸은 파일에 없는 값입니다.');
  });

  it('G54를 적지 않은 글은 좌표계도 빈칸이고(제어기 기본값), G54.1은 G54가 아니다', () => {
    const wcs = (text: string): string => facts(buildSheet(doc('a.nc', text), null))['작업 좌표계']![0]!;
    expect(wcs('G21 G90\nG0 X1. Y1.\nX2.\nM30\n')).toBe('');
    expect(wcs('G21 G90\ng54 g0 x1. y1.\nx2.\nM30\n')).toBe('G54');
    expect(wcs('G21 G90\nG54.1 P3 G0 X1. Y1.\nX2.\nM30\n')).toBe('G54.1 P3');
  });

  it('주속 일정(G96)의 회전수는 X마다 달라 수 대신 G96, 역시간 이송은 G93', () => {
    const d = doc('t.nc', 'G21 G18\nT0101\nG50 S2000\nG96 S200 M3\nG0 X50. Z2.\nG1 X40. Z-10. F0.2\nX20.\nM30\n', { lathe: true });
    expect(cells(buildSheet(d, null))[0]![5]).toBe('G96');
    const v = usedValues(doc('i.nc', 'G21 G90 T1 M6\nS500 M3\nG93 G1 X10. F2.\nX20. F4.\nG94\nM30\n').nc!);
    expect([...v.tools.values()].flatMap((t) => [...t.feed.keys()])).toEqual([32]);
  });

  it('Heidenhain: BEGIN PGM 이름과 BLK FORM 소재, 작업 좌표계는 빈칸(G54 꼴을 쓰지 않는다)', () => {
    const f = facts(buildSheet(doc('p.h', '0 BEGIN PGM PLATE MM\n1 BLK FORM 0.1 Z X+0 Y+0 Z-20\n2 BLK FORM 0.2 X+100 Y+80 Z+0\n3 TOOL CALL 5 Z S3000\n4 L X+10 Y+10 Z+5 R0 FMAX M3\n5 L Z-5 F200\n6 END PGM PLATE MM\n'), null));
    expect([f['프로그램 번호'], f['작업 좌표계'], f['소재'], f['최소 / 최대']![1]]).toEqual([['PLATE'], [''], ['100 × 80 × 20 mm'], '0, 0, -20 / 100, 80, 0']);
  });

  it('프로그램 번호: O 번호·이름, 콜론, Siemens 머리. LinuxCNC의 흐름 낱말과 이동 뒤의 부프로그램 번호는 아니다', () => {
    const id = (t: string, before = 99): string => programId(makeSource(t), before);
    expect([id('%\nO0007(A)\nG0 X1'), id(':12\n'), id('O<PART-1>\n'), id('%_N_WELLE_MPF\n;$PATH=/_N_WKS_DIR\n'), id('N10 O55\n'), id('%PLATE G71 *\n')]).toEqual(['O0007(A)', ':12', 'O<PART-1>', 'WELLE', 'N10 O55', 'PLATE']);
    expect([id('o100 sub\no<x> call\nG0 X1\n'), id('G21\nG0 X1\nM30\nO1001\n', 1), id('')]).toEqual(['', '', '']);
  });

  it('판재: 켜진 가공을 종류·면·지름·깊이·공구로 묶어 수를 세고, 꺼진 가공은 수만', () => {
    const drill = (x: number, more = ''): string => `<102 \\BohrVert\\\nXA="${x}"\nYA="60"\nTI="10"\nDU="5"\n${more}`;
    const d = doc('p.mpr', `[H\nVERSION="4.0"\n[001\nL="600"\n<100 \\WerkStck\\\nLA="L"\nBR="400"\nDI="18"\n${drill(50, 'AN="4"\nAB="32"\n')}${drill(400)}${drill(450, 'TNO="7"\n')}${drill(500, 'EN="0"\n')}<112 \\Tasche\\\nXA="300"\nYA="200"\nLA="80"\nBR="40"\nTI="6"\n<103 \\BohrHoriz\\\nXA="0"\nYA="60"\nZA="9"\nTI="28"\nDU="8"\nBM="XP"\n!\n`);
    expect(opRows(d).map((r) => r.count)).toEqual([5, 1, 1, 1]);
    const s = buildSheet(d, null);
    expect(cells(s)).toEqual([
      ['수직 구멍', '윗면', '5', '5', '', '10', ''],
      ['수직 구멍', '윗면', '1', '5', '', '10', 'T7'],
      ['포켓', '윗면', '1', '', '80 × 40', '6', ''],
      ['수평 구멍', '왼쪽면', '1', '8', '', '28', ''],
    ]);
    const f = facts(s);
    expect([f['크기(L × W × T)'], f['꺼진 가공'], f['프로그램 번호']]).toEqual([['600 × 400 × 18 mm'], ['1'], undefined]);
    expect(s.querySelector('.sheet-note')!.textContent).toBe('빈칸은 파일에 없는 값입니다.');
  });

  it('578차: 크기가 다른 포켓·홈은 줄을 나누고, 판 재료는 머리의 글 그대로(없으면 빈칸). PGI·XML의 홈 폭과 포켓 크기도', () => {
    const pocket = (x: number, w: number): string => `<112 \\Tasche\\\nXA="${x}"\nYA="200"\nLA="${w}"\nBR="40"\nTI="6"\n`;
    const m = doc('p.mpr', `[H\nVERSION="4.0"\nMATERIAL=" Eiche 19 "\n[001\nL="600"\n<100 \\WerkStck\\\nLA="L"\nBR="400"\nDI="18"\n${pocket(100, 80)}${pocket(300, 80)}${pocket(500, 60)}<109 \\Nuten\\\nXA="50"\nYA="100"\nXE="250"\nYE="100"\nNB="4"\nTI="8"\n!\n`);
    expect(opRows(m).map((r) => [r.kind, r.size, r.count])).toEqual([['pocket', '80 × 40', 2], ['pocket', '60 × 40', 1], ['groove', '폭 4', 1]]);
    expect(facts(buildSheet(m, null))['재료']).toEqual(['Eiche 19']);
    const x = doc('p.xml', KDT);
    expect(opRows(x).map((r) => [r.kind, r.size, r.depth])).toEqual([['pocket', '60 × 40', 5], ['groove', '폭 4', 8]]);
    expect(facts(buildSheet(x, null))['재료']).toEqual(['MDF']);
  });

  it('경고는 모두의 수와 처음 다섯 줄, 나머지는 몇 개 더인지', () => {
    const s = buildSheet(doc('w.nc', `G21 G90\n${Array.from({ length: 7 }, (_, i) => `M98 P${i + 1}\n`).join('')}G0 X1.\nM30\n`), null);
    const li = [...s.querySelectorAll('li')].map((x) => x.textContent!);
    expect([...s.querySelectorAll('h2')].at(-1)!.textContent).toBe('해석 경고 7개');
    expect(li).toHaveLength(6);
    expect(li[0]).toMatch(/^2번 줄 · M98 P1: /);
    expect(li[5]).toBe('… 2개 더');
  });
});

describe('577차 작업 시트 인쇄', () => {
  function panel(d: NcDoc, blob: () => Promise<Blob> = async () => new Blob(['x'])): { p: InfoPanel; log: string[] } {
    const log: string[] = [];
    const viewer = {
      canvas: { width: 800 },
      setTheme: (t: string) => void log.push(t),
      toBlob: (o: { scale: number; transparent: boolean }) => (log.push(`그림 ×${o.scale} ${o.transparent}`), blob()),
    };
    return { p: { doc: d, host: { viewer } } as unknown as InfoPanel, log };
  }
  const sheet = (): Element | null => document.querySelector('body > .sheet');
  let printed: (boolean | string)[] = [];
  beforeEach(() => {
    printed = [];
    document.documentElement.dataset.theme = 'dark';
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:a.test/1', revokeObjectURL: () => {} }));
    // jsdom에는 그림 풀기가 없다
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: async () => {} });
    vi.spyOn(window, 'print').mockImplementation(() => {
      window.dispatchEvent(new Event('beforeprint'));
      printed.push(!!sheet(), document.body.className);
    });
  });
  afterEach(() => {
    delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
    delete document.documentElement.dataset.theme;
  });

  it('밝은 테마로 그림을 뜬 뒤 화면 테마로 되돌리고, 시트를 넣어 찍는다. 그 뒤 브라우저 인쇄(Ctrl+P)는 시트를 걷고 화면을 찍는다', async () => {
    const d = doc('a.nc', MILL);
    const { p, log } = panel(d);
    // 두 번 눌러도 인쇄 창은 하나
    await Promise.all([printSheet(p, d), printSheet(p, d)]);
    expect([log, printed]).toEqual([['light', '그림 ×2 true', 'dark'], [true, 'has-sheet']]);
    expect(sheet()!.querySelector('img')!.getAttribute('src')).toBe('blob:a.test/1');
    window.dispatchEvent(new Event('beforeprint'));
    expect([sheet(), document.body.className]).toEqual([null, '']);
  });

  it('그림을 그리지 못하면(그래픽 문맥을 잃음) 그림 없이 찍고, 그 사이 다른 문서를 열었으면 찍지 않는다', async () => {
    const d = doc('a.nc', MILL);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { p, log } = panel(d, () => Promise.reject(new Error('lost')));
    await printSheet(p, d);
    expect([printed[0], sheet()!.querySelector('img'), log.at(-1)]).toEqual([true, null, 'dark']);
    printed = [];
    await printSheet({ ...panel(d).p, doc: null } as unknown as InfoPanel, d);
    expect(printed).toEqual([]);
  });

  it('다른 웹페이지에 넣은 화면에서 인쇄가 막히면(beforeprint 없음) 까닭을 알리고 시트를 걷는다', async () => {
    env.framed = true;
    vi.mocked(window.print).mockImplementation(() => {});
    const d = doc('a.nc', MILL);
    await printSheet(panel(d).p, d);
    expect(sheet()).not.toBeNull();
    await vi.waitFor(() => expect(document.querySelector('.toast')?.textContent).toMatch(/^인쇄 창이 열리지 않았습니다\./), { timeout: 5000 });
    expect(sheet()).toBeNull();
  });
});
