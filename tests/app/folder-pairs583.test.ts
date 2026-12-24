// @vitest-environment jsdom
/**
 * 583차: 폴더째 견주기의 짝(src/app/compare-set.ts pairSides — src/pairing.ts). 무작위로 만든 작은 폴더 둘에서, 만들 때 적어 둔 짝과 앱이 지은 짝을 견준다.
 *
 * 폴더에 넣는 것(실제 작업 폴더에 흔한 것 — 하나라도 빠지면 마지막 단언이 실패한다):
 * - 프로그램: Fanuc·Siemens·Heidenhain·판재 MPR, 증분·고정 사이클·부프로그램·지름 보정·원점 옮김·변수, 비슷한 부품 묶음(같은 구멍 자리), 거의 빈 프로그램, 빈 파일, 사본
 * - 이름: 하위 폴더의 같은 이름, 같은 O번호, 확장자 없는 O번호, 한글(풀어쓴 꼴), 대소문자
 * - 바뀐 것: 그대로·이름·폴더·둘 다·지움·더함·같은 이름의 다른 부품·모두 한 폴더 아래로, 그리고 글의 고침(이송·머리 날짜와 O번호·줄 번호·줄 끝·수의 꼴·좌표 몇 줄)
 * - NC가 아닌 파일과 숨은 파일
 */
import { describe, expect, it } from 'vitest';
import { pairSides } from '../../src/app/compare-set';
import { pickedFolder } from '../../src/app/folder';
import { pairContents, pairMoved, sketchOf, wordsOf, type Sketch } from '../../src/pairing';

let seed = 583;
const roll = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (a: number, b: number): number => a + Math.floor(roll() * (b - a + 1));
const of = <T>(l: readonly T[]): T => l[int(0, l.length - 1)]!;
const at = (a: number, b: number): number => int(a * 100, b * 100) / 100;

type Kind = 'fanuc' | 'siemens' | 'heidenhain' | 'mpr';
const EXT: Record<Kind, string> = { fanuc: '.nc', siemens: '.mpf', heidenhain: '.h', mpr: '.mpr' };
/** 가공 하나하나(글의 줄 묶음). 좌표는 무작위라 두 부품이 우연히 겹치지 않는다 */
interface Part {
  kind: Kind;
  /** 같은 글에서 나온 파일들의 번호(사본은 같다) */
  id: number;
  o: number;
  calls: number[];
  ops: string[][];
}
const used = new Set<string>();
const use = <T extends string>(t: T): T => (used.add(t), t);
const xy = (): string => `X${at(-90, 200)} Y${at(-90, 200)}`;
const s2 = (v: number): string => `${v < 0 ? '' : '+'}${v}`;
const hxy = (): string => `X${s2(at(-90, 200))} Y${s2(at(-90, 200))}`;
const holes = (kind: Kind, n: number): string[] => Array.from({ length: n }, () => (kind === 'heidenhain' ? `L ${hxy()} R0 FMAX M99` : xy()));
function op(kind: Kind): string[] {
  if (kind === 'mpr') return [`<102 \\BohrVert\\\nXA="${at(5, 900)}"\nYA="${at(5, 400)}"\nTI="${int(5, 15)}"\nDU="5"`];
  if (kind === 'heidenhain')
    return use(of(['h 직선', 'h 증분', 'h 사이클', 'h 원호'] as const)) === 'h 사이클'
      ? ['CYCL DEF 200 DRILLING ~', '  Q200=+2 ~', `  Q201=-${at(3, 14)} ~`, '  Q206=+200 ~', '  Q202=+5 ~', '  Q203=+0 ~', '  Q204=+50', ...holes(kind, 3)]
      : [`L ${hxy()} R0 FMAX`, 'L Z+2 FMAX', `L Z-${at(1, 9)} F300`, `L ${hxy()} F500`, `L IX${s2(at(-20, 20))}`, `CC ${hxy()}`, `C ${hxy()} DR+`, 'L Z+50 R0 FMAX'];
  const line = [`G0 ${xy()}`, 'Z2', `G1 Z-${at(1, 9)} F300`, `G1 ${xy()} F500`, `X${at(0, 200)}`];
  const k = use(of(['직선', '증분', '사이클', '보정', '원점', '변수'] as const));
  if (k === '직선') return [...line, 'G0 Z50'];
  if (k === '증분') return [`G0 ${xy()}`, 'G91', 'G1 Z-5 F200', `X${at(-20, 20)} Y${at(-20, 20)}`, `Y${at(-20, 20)}`, 'G90', 'G0 Z50'];
  if (k === '사이클') return kind === 'siemens' ? [`MCALL CYCLE81(10,0,2,-${at(3, 14)})`, ...holes(kind, 3), 'MCALL'] : [`G81 ${xy()} Z-${at(3, 14)} R2 F200`, ...holes(kind, 3), 'G80'];
  if (k === '보정') return [`G0 ${xy()}`, `${of(['G41', 'G42'])} D1 G1 ${xy()} F400`, `X${at(0, 200)}`, `G40 G1 ${xy()}`, 'G0 Z50'];
  if (k === '원점') return [kind === 'siemens' ? `TRANS ${xy()}` : `G52 ${xy()}`, ...line, kind === 'siemens' ? 'TRANS' : 'G52 X0 Y0'];
  return kind === 'siemens' ? [`R1=${at(1, 90)}`, `G1 X=R1 Y${at(0, 200)} F300`, `G1 X=R1+${int(1, 90)} Y${at(0, 200)}`] : [`#101=${at(1, 90)}`, `G1 X#101 Y${at(0, 200)} F300`, `G1 X[#101+${int(1, 90)}] Y${at(0, 200)}`];
}
let ids = 0;
const part = (kind: Kind, n = int(5, 9), family: string[] = []): Part => ({ kind, id: ++ids, o: int(1, 9999), calls: [], ops: [...(family.length ? [family] : []), ...Array.from({ length: n }, () => op(kind))] });

/** 글로 적는다. 고침은 글의 꼴만 바꾸는 것(style)과 좌표를 바꾸는 것(ops)이 따로다 */
interface Style {
  date: string;
  numbered: number;
  crlf: boolean;
  feed: number;
  /** 좌표를 셋째 자리까지(X10 → X10.000) */
  long: boolean;
}
const PLAIN: Style = { date: '2026-01-05', numbered: 0, crlf: false, feed: 1, long: false };
function write(p: Part, st: Style): string {
  const h = p.kind === 'heidenhain';
  let l = p.ops.flat();
  if (p.kind === 'mpr') l = ['[H', 'VERSION="4.0 Alpha"', '_BSX=1000', '_BSY=500', '_BSZ=18', '<100 \\WerkStck\\', 'LA="1000"', 'BR="500"', 'DI="18"', ...l, '!'];
  else if (h) l = ['BLK FORM 0.1 Z X+0 Y+0 Z-20', 'BLK FORM 0.2 X+100 Y+100 Z+0', 'TOOL CALL 1 Z S5000', `; ${st.date}`, 'L X+0 Y+0 Z+50 R0 FMAX M3', ...l, ...p.calls.map((c) => `CALL PGM ${c}.H`), 'M30'];
  else if (p.kind === 'siemens') l = [`; ${st.date}`, 'G17 G90 G71 G54', 'T1 D1 M6', 'S5000 M3', 'G0 X0 Y0 Z50', ...l, ...p.calls.map((c) => `L${c}`), 'M30'];
  else l = [`(${st.date} CAM)`, 'G21 G17 G90 G54', 'T1 M6', 'S5000 M3', 'G0 X0 Y0 Z50', ...l, ...p.calls.map((c) => `M98 P${c}`), 'G28 G91 Z0', 'G90', 'M30'];
  if (p.kind !== 'mpr') {
    if (st.feed !== 1) l = l.map((t) => t.replace(/\bF(\d+)/, (_, f: string) => `F${Math.round(+f * st.feed)}`));
    if (st.long) l = l.map((t) => (/^[; (]|Q20|CYCLE81|=/.test(t) ? t : t.replace(/([XYZ][+-]?)(\d+(?:\.\d+)?)/g, (_, a: string, v: string) => a + (+v).toFixed(3))));
    if (h) l = [`BEGIN PGM ${p.o} MM`, ...l, `END PGM ${p.o} MM`].map((t, i) => (t.startsWith('  ') ? t : `${i} ${t}`));
    else if (st.numbered) l = l.map((t, i) => (t.startsWith('(') || t.startsWith(';') ? t : `N${(i + 1) * st.numbered} ${t}`));
    if (p.kind === 'siemens') l = [`%_N_P${p.o}_MPF`, ...l];
    if (p.kind === 'fanuc') l = ['%', `O${p.o}`, ...l, '%'];
  }
  return l.join(st.crlf ? '\r\n' : '\n');
}
/** 좌표 줄 몇 개를 바꾼다(가공 하나를 새것으로) */
const touched = (p: Part): Part => {
  const k = int(p.ops.length > 5 ? 1 : 0, p.ops.length - 1);
  return { ...p, ops: p.ops.map((o, i) => (i === k ? op(p.kind) : o)) };
};

interface Spot {
  path: string;
  part: Part;
  style: Style;
}
/** 한 폴더의 파일들(고른 차례는 무작위) */
const reads = new Map<File, number>();
function folder(top: string, spots: readonly Spot[], junk: readonly string[]): File[] {
  const make = (path: string, text: string): File => {
    const f = new File([text], path.split('/').pop()!);
    const bytes = new TextEncoder().encode(text);
    Object.defineProperty(f, 'webkitRelativePath', { value: `${top}/${path}` });
    Object.defineProperty(f, 'arrayBuffer', { value: async () => (reads.set(f, (reads.get(f) ?? 0) + 1), bytes.buffer) });
    return f;
  };
  const list = [...spots.map((s) => make(s.path, s.part.ops.length ? write(s.part, s.style) : '')), ...junk.map((p) => make(p, 'G1 X1 Y1'))];
  return list.map((f) => [roll(), f] as const).sort((a, b) => a[0] - b[0]).map(([, f]) => f);
}

const DIRS = ['', '', 'OP10/', 'OP20/', 'jobs/A/', 'jobs/B/'];
let named = 0;
/** 겹치지 않는 새 이름 */
function fresh(p: Part): string {
  const n = 1000 + ++named;
  if (p.kind === 'fanuc' && roll() < 0.3) return `${use('O')}${n}`;
  return `${of(['part', 'side', '부품', 'Deckel'])}${n}${EXT[p.kind]}`;
}
const baseOf = (path: string): string => path.split('/').pop()!;
const keyOf = (path: string): string => path.normalize('NFC').toLowerCase();

describe('583차 폴더째 견주기의 짝', () => {
  it('무작위 폴더 둘: 만들 때 적어 둔 짝과 같다(지어낸 짝 0, 놓친 짝 0)', async () => {
    const wrong: string[] = [];
    const unsureSeen: string[] = [];
    const seen = { files: 0, same: 0, moved: 0, exact: 0, near: 0, alone: 0, doubt: 0, other: 0, folders: 0 };
    for (let n = 0; n < 150; n++) {
      // ── 바꾸기 전 폴더
      const old: Spot[] = [];
      const add = (list: Spot[], path: string, p: Part): void => {
        if (!list.some((s) => keyOf(s.path) === keyOf(path))) list.push({ path, part: p, style: PLAIN });
      };
      const family = holes('fanuc', 6);
      for (let k = int(5, 11); k; k--) {
        const kind = of(['fanuc', 'fanuc', 'siemens', 'heidenhain', 'mpr'] as const);
        const p = kind === 'fanuc' && roll() < 0.4 ? (use('묶음'), part(kind, int(4, 6), ['G81 X0 Y0 Z-5 R2 F200', ...family, 'G80'])) : part(kind);
        if (roll() < 0.1) (use('같은 O번호'), (p.o = 1));
        add(old, of(DIRS) + (roll() < 0.2 ? `${use('main')}${EXT[kind]}` : fresh(p)), p);
      }
      if (roll() < 0.3) add(old, `OP10/${use('사본')}${n}.nc`, old.find((s) => s.part.kind === 'fanuc')?.part ?? part('fanuc'));
      if (roll() < 0.3) add(old, `${of(DIRS)}${use('작은 것')}${n}.nc`, { ...part('fanuc', 0), ops: [[`G1 ${xy()} F100`]] });
      if (roll() < 0.3) add(old, `${of(DIRS)}${use('빈 파일')}${n}.nc`, { ...part('fanuc', 0), ops: [] });
      if (roll() < 0.4) {
        // 여럿이 부르는 부프로그램
        const sub = part('fanuc', 3);
        add(old, `o${sub.o}${use('.nc 부프로그램')}`.replace(' 부프로그램', ''), sub);
        for (const s of old) if (s.part.kind === 'fanuc' && s.part !== sub && s.part.ops.length && roll() < 0.5) s.part = { ...s.part, calls: [sub.o] };
      }
      // ── 바뀐 뒤 폴더: 파일마다 한 가지를 하고, 어디서 왔는지 적어 둔다
      const now: (Spot & { from: Spot | null })[] = [];
      const taken = (path: string): boolean => [...old, ...now].some((s) => keyOf(s.path) === keyOf(path));
      const under = roll() < 0.08 ? `${use('모두 한 폴더 아래로')}/` : '';
      for (const s of old) {
        const act = under ? '그대로' : use(of(['그대로', '그대로', '그대로', '이름', '이름', '폴더', '둘 다', '지움'] as const));
        if (act === '지움') continue;
        const dir = s.path.slice(0, s.path.length - baseOf(s.path).length);
        const to = act === '그대로' ? s.path : (act === '이름' ? dir : `${of(['new/', 'OP30/', 'jobs/C/'])}`) + (act === '폴더' ? baseOf(s.path) : fresh(s.part));
        let path = under + to;
        if (act !== '그대로' && taken(path)) continue;
        if (act === '그대로' && !under) path = of([path, path, path.normalize('NFD'), path.toUpperCase()]);
        let style = PLAIN;
        let p = s.part;
        for (const e of [of(['없음', '머리', '번호', '줄 끝', '이송', '수의 꼴', '좌표'] as const), of(['없음', '머리', '좌표'] as const)]) {
          use(`고침 ${e}`);
          if (e === '머리') (style = { ...style, date: '2026-07-01' }), (p = { ...p, o: int(1, 9999) });
          if (e === '번호') style = { ...style, numbered: of([1, 5, 10]) };
          if (e === '줄 끝') style = { ...style, crlf: true };
          if (e === '이송') style = { ...style, feed: 1.25 };
          if (e === '수의 꼴') style = { ...style, long: true };
          if (e === '좌표' && p === s.part && p.ops.length) p = touched(p);
        }
        now.push({ path, part: p, style, from: s });
      }
      for (let k = int(0, 3); k; k--) {
        const p = part(of(['fanuc', 'siemens', 'heidenhain', 'mpr'] as const));
        const gone = old.find((s) => s.part.kind === p.kind && s.part.ops.length && !now.some((t) => t.from === s));
        const path = gone && roll() < 0.5 ? `zz/${baseOf(gone.path)}` : of(DIRS) + fresh(p);
        if (!taken(path) && !now.some((t) => baseOf(t.path) === baseOf(path))) (use(path.startsWith('zz/') ? '같은 이름의 다른 부품' : '더함'), now.push({ path, part: p, style: PLAIN, from: null }));
      }
      // ── 바라는 짝. 이름으로 정해지는 것 → 남은 것 가운데 하나씩인 이름 → 내용(어느 것인지 가릴 수 있을 때만)
      const want = new Map<string, string>();
      const free = (): [Spot[], typeof now] => [old.filter((s) => !want.has(s.path)), now.filter((s) => ![...want.values()].includes(s.path))];
      for (const s of old) {
        const t = now.find((q) => keyOf(q.path) === keyOf(s.path));
        if (t) want.set(s.path, t.path), seen.same++;
      }
      {
        // 옮긴 것: 뒷부분이 긴 것부터 하나씩인 것(가장 느린 셈 그대로)
        const [a, b] = free();
        const tail = (p: string, k: number): string | null => (p.split('/').length < k ? null : keyOf(p).split('/').slice(-k).join('/'));
        for (const s of a)
          for (let k = 5; k; k--) {
            const w = tail(s.path, k);
            const hit = w === null ? [] : b.filter((q) => tail(q.path, k) === w);
            if (!hit.length) continue;
            if (hit.length === 1 && a.filter((q) => tail(q.path, k) === w).length === 1) want.set(s.path, hit[0]!.path), seen.moved++;
            break;
          }
      }
      // 598차: 폴더의 파일이 모두 main이나 O 번호면 폴더 이름이 부품이다(P1/main.nc). 거기서 나간 파일은 이름이 같아도 어느 부품의 것인지 몰라, 짓지 않고 까닭을 적어도 된다
      const unsure = new Set<string>();
      const inFolder = (s: Spot): Spot[] => old.filter((q) => q !== s && s.path.includes('/') && q.path.slice(0, -baseOf(q.path).length) === s.path.slice(0, -baseOf(s.path).length));
      const bare = (s: Spot): boolean => /^(?:main\.|O\d+$)/i.test(baseOf(s.path));
      for (const s of old) if (/^jobs/.test(s.path) && bare(s) && inFolder(s).every(bare)) unsure.add(s.path);
      // 좌표 줄이 몇 개뿐인 것을 고쳤으면 짝지어도 되고 두어도 된다(짝짓는다면 온 곳과)
      const may = new Map<string, string>();
      for (const exact of [true, false]) {
        const [a, b] = free();
        // 같은 글에서 나온 파일이 남은 것에 또 있으면 어느 것인지 모른다(글까지 같은 것이 하나면 그것)
        const twin = (l: readonly Spot[], p: Part): number => l.filter((q) => q.part.id === p.id && (!exact || String(q.part.calls) === String(p.calls))).length;
        for (const t of b) {
          const s = t.from;
          if (!s || !a.includes(s) || !s.part.ops.length) continue;
          if (exact !== (t.part.ops === s.part.ops && t.style.feed === 1 && !t.style.long)) continue;
          if (twin(a, s.part) > 1 || twin(b, s.part) > 1) seen.doubt++;
          else if (exact) want.set(s.path, t.path), seen.exact++;
          else if (s.part.ops.length > 3) want.set(s.path, t.path), seen.near++;
          else may.set(s.path, t.path);
        }
      }
      // ── 앱
      const junk = ['notes.pdf', 'OP10/part.dxf', '.DS_Store', 'OP10/._main.nc', '.git/O1', 'setup.txt', 'Thumbs.db'];
      const [before, after] = [pickedFolder(folder(`v${n}`, old, junk)), pickedFolder(folder(`v${n} neu`, now, junk.slice(2)))];
      reads.clear();
      const got = (await pairSides(before, after, true, () => true))!;
      expect([before.folder, before.files.length, before.other, after.files.length, after.other]).toEqual([[`v${n}`], old.length, 3, now.length, 1]);
      // 파일마다 한 번, 나눈 것과 합친 것의 후보만 한 번 더(585차)
      expect([reads.size, [...reads.values()].filter((k) => k > 2)]).toEqual([old.length + now.length, []]);
      const has = new Map(got.pairs.map(([i, j]) => [before.files[i]!.path!, after.files[j]!.path!]));
      for (const s of old) if (!has.has(s.path) && want.has(s.path) && unsure.has(s.path)) unsureSeen.push(`${n}: ${s.path} → ${want.get(s.path)}`);
      else if (has.get(s.path) !== want.get(s.path) && (!has.has(s.path) || has.get(s.path) !== may.get(s.path))) wrong.push(`${n}: ${s.path} → ${has.get(s.path)} (바람 ${want.get(s.path)}) ${got.renamed.find((r) => r.a.path === s.path)?.text ?? ''}`);
      // 짝과 짝이 없는 것을 더하면 모든 파일이고, 이름이나 폴더가 바뀐 짝은 모두 적는다
      expect([got.pairs.length + got.a.length, got.pairs.length + got.b.length]).toEqual([old.length, now.length]);
      const told = [got.renamed.length, [...has].filter(([a, b]) => keyOf(a) !== keyOf(b)).length];
      if (told[0] !== told[1]) wrong.push(`${n}: 적은 수 ${told.join(' ≠ ')}`);
      // 같은 이름의 다른 부품과 짝지은 것은 그렇게 적는다
      for (const r of got.renamed) {
        const [s, t] = [old.find((q) => q.path === r.a.path)!, now.find((q) => q.path === r.b.path)!];
        if (s.part.ops.length < 4 || t.part.ops.length < 4) continue;
        const other = s.part.id !== t.part.id;
        if (other) seen.other++;
        if (r.text.startsWith('이름만 같음') !== other) wrong.push(`${n}: ${s.path} → ${t.path} ${r.text}`);
      }
      seen.files += old.length + now.length;
      seen.alone += got.a.length + got.b.length;
      seen.folders++;
    }
    expect(wrong).toEqual([]);
    expect(unsureSeen).toEqual(['3: jobs/A/main.mpr → zz/main.mpr', '3: jobs/A/main.nc → zz/main.nc', '43: jobs/A/main.h → zz/main.h', '77: jobs/A/main.nc → zz/main.nc', '144: jobs/A/O2576 → new/O2581']);
    // 견준 수와, 자료에 든 것
    // (589차: 좌표 줄 몇 개뿐인 것을 고친 짝 둘을 더 찾는다 — 두어도 되는 것이라 411에서 넷이 준다)
    // (598차: 짓지 않은 다섯의 두 쪽만큼 alone이 늘고, 이름만 같던 넷이 준다)
    expect(seen).toEqual({ files: 2911, same: 475, moved: 349, exact: 170, near: 245, alone: 417, doubt: 17, other: 24, folders: 150 });
    expect([...used].sort().join(' · ')).toBe(
      '.nc 부프로그램 · O · h 사이클 · h 원호 · h 증분 · h 직선 · main · 같은 O번호 · 같은 이름의 다른 부품 · 고침 머리 · 고침 번호 · 고침 수의 꼴 · 고침 없음 · 고침 이송 · 고침 좌표 · 고침 줄 끝 · 그대로 · 더함 · 둘 다 · 모두 한 폴더 아래로 · 묶음 · 변수 · 보정 · 빈 파일 · 사본 · 사이클 · 원점 · 이름 · 작은 것 · 증분 · 지움 · 직선 · 폴더',
    );
  });

  // 손으로 답을 아는 것들
  const file = (path: string, text: string): File => {
    const f = new File([text], path.split('/').pop()!);
    Object.defineProperty(f, 'webkitRelativePath', { value: `top/${path}` });
    Object.defineProperty(f, 'arrayBuffer', { value: async () => new TextEncoder().encode(text).buffer });
    return f;
  };
  /** 짝(이름이나 폴더가 바뀐 것은 까닭까지)과 한쪽에만 있는 것 */
  async function pair(a: Record<string, string>, b: Record<string, string>): Promise<{ pairs: string[]; told: string[]; only: [string[], string[]] }> {
    const [x, y] = [a, b].map((l) => pickedFolder(Object.entries(l).map(([p, t]) => file(p, t)))) as [ReturnType<typeof pickedFolder>, ReturnType<typeof pickedFolder>];
    const r = (await pairSides(x, y, false, () => true))!;
    return {
      pairs: r.pairs.map(([i, j]) => `${x.files[i]!.path} = ${y.files[j]!.path}`),
      told: r.renamed.map((q) => `${q.a.path}: ${q.text}`),
      only: [r.a.map((i) => x.files[i]!.path!), r.b.map((j) => y.files[j]!.path!)],
    };
  }
  /** 구멍 n개(k마다 다른 자리) */
  const drill = (k: number, n = 10, z = 5): string => `%\nO${k}\n(PART ${k})\nG90 G54\nT1 M6\nS900 M3\nG81 X0 Y0 Z-${z} R2 F100\n${Array.from({ length: n }, (_, i) => `X${k * 100 + i} Y${i * 3}`).join('\n')}\nG80\nM30\n%\n`;

  it('이름은 같고 폴더만 다른 것: 하나씩이면 옮긴 것, 여럿이면 폴더 이름이 이어지는 것이나 내용으로, 그래도 모르면 짝짓지 않는다', async () => {
    expect(await pair({ 'A/main.nc': drill(1), 'B/main.nc': drill(2), 'x.nc': drill(3) }, { 'A/main.nc': drill(1), 'old/B/main.nc': drill(2), 'C/x.nc': drill(9) })).toEqual({
      pairs: ['A/main.nc = A/main.nc', 'B/main.nc = old/B/main.nc', 'x.nc = C/x.nc'],
      told: ['B/main.nc: 폴더가 바뀜', 'x.nc: 이름만 같음(같은 좌표 줄이 거의 없음)'],
      only: [[], []],
    });
    // 두 폴더의 이름이 다 바뀌었다: 내용이 같은 것, 구멍 하나를 옮긴 것, 다른 부품.
    // 몫: 같은 구멍 아홉 + X0 Y0 줄 = 10, 한쪽에라도 있는 것은 구멍 둘이 더 많은 12 → 83%(세 파일에 다 있는 X0 Y0도 한 부품 안에서는 하나로 센다 — 589차. 전에는 1/3로 세어 28/34)
    expect(await pair({ 'A/main.nc': drill(1), 'B/main.nc': drill(2), 'C/main.nc': drill(3) }, { 'P/main.nc': drill(2).replace('X203 ', 'X203.5 '), 'Q/main.nc': drill(1), 'R/main.nc': drill(4) })).toEqual({
      pairs: ['A/main.nc = Q/main.nc', 'B/main.nc = P/main.nc'],
      told: ['A/main.nc: 폴더가 바뀜 — 내용이 같음', 'B/main.nc: 폴더가 바뀜 — 좌표 줄 83% 같음'],
      only: [['C/main.nc'], ['R/main.nc']],
    });
    expect(pairMoved([['a/x/m.nc', 'b/x/m.nc', 'k.nc'], ['c/x/m.nc', 'd/K.NC']], [0, 1, 2], [0, 1])).toEqual([[2, 1]]);
  });

  it('이름이 다른 것: 머리·번호·줄 끝·수의 꼴만 다르면 같은 내용, 이송만 다르면 좌표 줄 100%, 구멍 절반이 다르거나 사본이 둘이면 짝짓지 않는다', async () => {
    const post = drill(1).replace('O1\n(PART 1)', 'O77\n(PART 1 / 2026-07-01)').split('\n').map((l, i) => (/^[GTSXM]/.test(l) ? `N${i * 5} ${l}` : l)).join('\r\n');
    const told = async (t: string, more: Record<string, string> = {}): Promise<string[]> => (await pair({ 'a.nc': drill(1), ...more }, { 'b.nc': t })).told;
    expect(await told(post)).toEqual(['a.nc: 이름이 바뀜 — 내용이 같음']);
    expect(await told(drill(1).replace('F100', 'F140'))).toEqual(['a.nc: 이름이 바뀜 — 좌표 줄 100% 같음']);
    expect(await told(drill(1).replace(/X(\d+) Y(\d+)/g, 'X$1.000 Y$2.'))).toEqual(['a.nc: 이름이 바뀜 — 좌표 줄 100% 같음']);
    expect(await told(drill(1, 4) + drill(5, 8))).toEqual([]);
    expect(await told(drill(1), { 'copy.nc': drill(1) })).toEqual([]);
    // 사본이라도 머리가 아닌 글이 다르면 가린다
    expect(await told(drill(1), { 'copy.nc': drill(1, 10, 6) })).toEqual(['a.nc: 이름이 바뀜 — 내용이 같음']);
    // 프로그램과 판, 좌표 줄이 셋보다 적은 것
    expect(await told('<102 \\BohrVert\\\nXA="1"\n')).toEqual([]);
    expect((await pair({ 'a.nc': 'G0 X1 Y2\nG1 X5 F1\n' }, { 'b.nc': 'G0 X1 Y2\nG1 X5 F2\n' })).only).toEqual([['a.nc'], ['b.nc']]);
  });

  it('좌표 낱말: 앞이 글자인 것(MAX1 · CYCLE83 · IX+5)은 낱말이 아니고, 건너뛴 자리 안의 낱말은 읽는다', () => {
    const words = (t: string): string[] => wordsOf(t).map((m) => m[0]);
    expect(['G1 X10. Y-5.5 F200', 'CYCLE83(10, 0)', 'IX+5 Y3', 'AXQ5 X1', 'X = R1 Y [#1+5]', 'DR-5 Z.5', 'X- 3'].map(words)).toEqual([['X10.', 'Y-5.5'], [], ['Y3'], ['X1'], ['X = R1', 'Y [#1+5]'], ['Z.5'], ['X- 3']]);
    // 글자를 섞은 줄 모두에서 뒤돌아보기로 쓴 꼴과 같다(소스에는 쓸 수 없다 — nofeature292)
    const back = /(?<![A-Z_])([XYZUVWABCIJKRPQ]) ?=? ?(?:([+-]?) ?(\d+\.?\d*|\.\d+)|([+-]? ?[#[QR][^ ]*))/g;
    const bits = ['X', 'AR', '_', ' ', '=', '-', '1.5', '#1', 'Q'];
    const lines = bits.flatMap((a) => bits.flatMap((b) => bits.flatMap((c) => bits.map((d) => a + b + c + d))));
    const flat = (l: Iterable<RegExpMatchArray>): string => JSON.stringify([...l].map((m) => [m.index, ...m]));
    expect(lines.filter((t) => flat(wordsOf(t)) !== flat(t.matchAll(back)))).toEqual([]);
  });

  it('짝이 없는 파일이 많아도 견주는 짝은 파일 수에 비례한다', () => {
    // 모든 파일에 같은 구멍 자리 스물, 저마다의 구멍 스물. 손자국을 들여다본 횟수를 센다
    const looks = (n: number): [number, number] => {
      let count = 0;
      const make = (k: number, from: number): Sketch => {
        const g = sketchOf('a.nc', new TextEncoder().encode(drill(0, 20) + drill(k, 20 - from)));
        let r = g.next();
        while (!r.done) r = g.next();
        const s = r.value;
        return { ...s, get lines() {
          count++;
          return s.lines;
        } };
      };
      const sides = [0, 1].map((from) => Array.from({ length: n }, (_, i) => make(i + 1, from))) as [Sketch[], Sketch[]];
      const all = sides[0].map((_, i) => i);
      const pairs = pairContents(sides, all, all);
      return [pairs.filter(([i, j]) => i === j).length, count];
    };
    const [[p, x], [q, y]] = [looks(20), looks(40)];
    expect([p, q]).toEqual([20, 40]);
    expect(y / x).toBeLessThan(2.05);
  });
});
