/**
 * 598차: 폴더와 파일의 이름이 어느 부품의 어느 공정이라고 말하는가(짝짓기 — pairing.ts · app/compare-set.ts).
 *
 * 이름을 낱말로 갈라 판 번호(RevB · v2 · _최종 · (2) · 날짜 · P1A의 A)와 기계(Weeke · VMC1 · 2호기)와 공정(OP10 · SIDE A · 2차 · ROUGH)을 떼고 남은 것이 부품이다.
 * - 둘 다로 볼 수 있는 말(101 · Top · Bore · R10 · 두산 · A-101의 A)은 한쪽에 나머지는 같고 그 말만 다른 파일이 둘 넘게 있을 때만 부품의 말이다(prove · settle)
 * - 부품의 폴더: 그 안의 파일 열에 일곱 넘게가 공정뿐인 이름이거나, 여러 폴더에 되풀이되거나(main.nc), 폴더의 이름을 품은(P1/P1-OP10.nc) 폴더. 그런 폴더와 꼴이 같은 폴더(P1 · P2 → P3)도.
 *   아니면 여러 부품을 모아 둔 폴더로 보고 파일 이름만 읽는다(그때 여러 폴더에 되풀이되는 이름은 아무것도 말하지 않는다)
 * - 기계의 폴더: 목록(MAKER · MACHINE)에 있는 이름이거나, 여러 부품에 걸친 폴더(crossing — 북쪽/P1 · 북쪽/P2)
 * - 두 폴더의 부품 맞추기: 적힌 그대로 → 판 번호를 떼고 → 판 번호인지 부품 번호인지 모르는 한 글자(P1A · B_P1)까지 떼고. 뗀 이름이 한쪽에서 둘 이상이면(P1과 P1A가 다 부품) 그 이름으로는 맞추지 않는다
 *
 * 이름만으로 짝을 정하지 않는다. 짝짓기는 이것을 내용(좌표 줄)과 견줘, 둘이 어긋나면 고르지 않는다. 이름의 수에 비례한다
 */

/** 이름 열쇠: 대소문자와 유니코드 꼴(맥에서 온 풀어쓴 한글)을 맞춘다 */
export const nameKey = (n: string): string => n.normalize('NFC').toLowerCase();

type Both<T> = readonly [readonly T[], readonly T[]];

/** 낱말의 갈래. 아는 판 번호(rev)와, 판 번호인지 부품 번호의 일부인지 모르는 한 글자(maybe) */
type Sort = 'part' | 'step' | 'machine' | 'rev' | 'maybe';
/** 생김새만으로는 부품의 이름일 수도 있는 말: 수(101 · 1) · 면(Top · Left · A) · 가공(Bore · Pocket) · 판(V10 · R10) · 만든 곳(두산-1234). 부품인지는 짜임으로 정한다(settle) */
type Soft = 'number' | 'side' | 'work' | 'rev' | 'maker';
type Word = readonly [text: string, sort: Sort, soft?: Soft];

const DATE = /^20\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;
/** 판을 말하는 낱말 하나 */
const REV =
  /^(?:(?:REV|REVISION|VER|VERSION|INDEX|IDX|ISSUE)(?:[A-Z]|\d{1,3})|\d{1,2}판|(?:개정|수정|변경)\d{0,3}[A-Z]?|[최진짜]*최종[본판]?\d{0,2}|최신|기존|원본|이전|신규|사본|복사본|(?:FINAL|NEW|OLD)\d{0,2}|LATEST|ORIGINAL|BACKUP|BAK|COPY|KOPIE|NEU|最終|最新|新|旧|修正|コピー|副本)$/;
/** 뒤의 한 글자나 수까지가 판 번호인 낱말(Rev B · Index 2) */
const REV_HEAD = /^(?:REV|REVISION|VER|VERSION|INDEX|IDX|ISSUE|개정)$/;
const REV_TAIL = /^(?:[A-Z]|\d{1,3})$/;
const SOFT_REV = /^[VR]\d{1,2}$/;
/** 판의 차례로 흔히 쓰는 글자(L · R은 왼쪽 · 오른쪽이라 뺀다) */
const LETTER = /^[A-HJK]$/;
/** 공정이나 면을 말하는 낱말 하나 */
const STEP =
  /^(?:(?:OP|SETUP|STEP|SIDE|FACE|공정)\d{0,3}|\d{1,2}(?:차|공정|면|工程|工序|序)|[상하좌우앞뒷윗옆]면|아랫면|[正反表裏背]面|ROUGH(?:ING)?|FINISH(?:ING)?|DRILL(?:ING)?|CHAMFER|DEBURR|황삭|중삭|정삭|드릴|면취|ALL|MAIN|전체|합본)$/;
/** 공정의 말로 쓰지만 부품의 이름으로도 쓰는 낱말 */
const SOFT_STEP: readonly (readonly [Soft, RegExp])[] = [
  ['number', /^\d{1,3}$/],
  ['side', /^(?:TOP|BOTTOM|FRONT|BACK|REAR|LEFT|RIGHT)$/],
  ['work', /^(?:BOR(?:E|ING)|TAP(?:PING)?|MILL(?:ING)?|CONTOUR|POCKET|PROFILE|SLOT|CENTER|탭|보링|외곽|포켓)$/],
];
/** 뒤의 한 글자까지가 면이나 공정인 낱말(SIDE A) */
const STEP_HEAD = /^(?:OP|SETUP|STEP|SIDE|FACE|공정)$/;
/** 기계를 만드는 곳과 기계의 갈래(스스로 정한 목록). 폴더 이름에 이것이 있으면 그 폴더가 통째로 기계다 */
const MAKER =
  /^(?:WEEKE|HOMAG|BIESSE|SCM|MORBIDELLI|BUSELLATO|HOLZHER|FELDER|FORMAT4|MASTERWOOD|VITAP|KDT|NANXING|EXCITECH|ANDERSON|HAAS|DMG|DMU|MAZAK|OKUMA|DOOSAN|HWACHEON|HYUNDAI|WIA|MAKINO|BROTHER|HURCO|HERMLE|ROBODRILL|MATSUURA|CHIRON|MIKRON|KITAMURA|두산|화천|현대위아)$/;
const MACHINE = /^(?:VMC|HMC|MCT|CNC|MC|기계|장비|MACHINE|MASCHINE|ROUTER|라우터)\d{0,2}$|^\d{1,2}(?:호기|号機|号机)$/;
const MACHINE_HEAD = /^(?:VMC|HMC|MCT|CNC|MC|기계|장비|MACHINE|MASCHINE|ROUTER)$/;

/** O 번호 */
const NUMBER = /^O\d+$/;

/** 이름 한 조각(폴더 하나나 확장자를 뺀 파일 이름)을 낱말로 */
function wordsIn(piece: string, folder: boolean): Word[] {
  const t = piece
    .normalize('NFC')
    .toUpperCase()
    // 이은 날짜(2026-12-15)와 복사 번호((2)), 붙여 쓴 「최종」은 한 낱말이다
    .replace(/(20\d\d)[-_.](\d\d)[-_.](\d\d)/g, '$1$2$3')
    .replace(/\((\d{1,2})\)/g, ' COPY ')
    .replace(/([^\s_최진짜.-])(최종)/g, '$1 $2');
  const raw = t.split(/[-_ .+,()[\]#]+/).filter((w) => w);
  if (folder && raw.some((w) => MAKER.test(w))) return [[raw.join(' '), 'machine']];
  const out: Word[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i]!;
    const next = raw[i + 1] ?? '';
    const soft = SOFT_STEP.find(([, re]) => re.test(w))?.[0];
    if (REV_HEAD.test(w) && REV_TAIL.test(next)) out.push([w + next, 'rev']), i++;
    // 날짜에 수가 이어지면(20261215-1 · 20261215-1A) 판 번호가 아니라 차례 번호일 수도 있다
    else if (DATE.test(w) && /^\d{1,3}[A-HJK]?$/.test(next)) out.push([w, 'rev', 'rev']);
    else if (REV.test(w) || DATE.test(w)) out.push([w, 'rev']);
    else if (SOFT_REV.test(w)) out.push([w, 'rev', 'rev']);
    else if (STEP_HEAD.test(w) && /^(?:\d{1,3}|[A-H])$/.test(next)) out.push([w + next, 'step']), i++;
    else if (MACHINE_HEAD.test(w) && /^\d{1,2}$/.test(next)) out.push([w + next, 'machine']), i++;
    else if (MAKER.test(w)) out.push([w, 'machine', 'maker']);
    else if (MACHINE.test(w)) out.push([w, 'machine']);
    else if (STEP.test(w)) out.push([w, 'step']);
    else if (soft) out.push([w, 'step', soft]);
    else if (LETTER.test(w)) out.push([w, 'maybe', 'side']);
    else {
      // 붙여 쓴 한 글자: P1A · OP10B · 1차B
      const [, head, letter] = /^(.*[\d차면])([A-HJK])$/.exec(w) ?? [];
      if (head) out.push(/^\d{1,3}$/.test(head) ? [head, 'step', 'number'] : [head, STEP.test(head) ? 'step' : 'part'], [letter!, 'maybe']);
      else out.push([w, 'part']);
    }
  }
  return out;
}

/** 낱말들의 글: 0 적힌 그대로, 1 판 번호를 떼고, 2 모르는 한 글자까지 떼고. 기계는 늘 뺀다 */
type Levels = readonly [string, string, string];
function levels(words: readonly Word[]): Levels {
  const of = (drop: readonly Sort[]): string =>
    words
      .filter(([, s]) => s !== 'machine' && !drop.includes(s))
      .map(([w]) => w)
      .join(' ');
  return [of([]), of(['rev']), of(['rev', 'maybe'])];
}
/** 부품의 이름은 떼고 남는 것이 없으면 떼지 않는다(A · B가 부품인 폴더) */
const partLevels = (words: readonly Word[]): Levels => {
  const [all, plain, bare] = levels(words);
  return [all, plain || all, bare || plain || all];
};

const RANK: Record<Soft, number> = { number: 2, side: 2, work: 1, rev: 0, maker: 0 };

/** 이름마다 저쪽의 어느 이름인가. 적힌 그대로 같은 것부터, 뗀 이름은 두 쪽에 하나씩일 때만 */
function matched(names: Both<Levels>): [Map<string, string>, Map<string, string>] {
  const out = [new Map<string, string>(), new Map<string, string>()] as [Map<string, string>, Map<string, string>];
  for (const level of [0, 1, 2]) {
    const at = names.map((l) => {
      const m = new Map<string, string | null>();
      for (const n of l) if (n[0]) m.set(n[level]!, m.has(n[level]!) && m.get(n[level]!) !== n[0] ? null : n[0]);
      return m;
    });
    for (const [k, a] of at[0]!) {
      const b = at[1]!.get(k);
      if (!a || !b || out[0].has(a) || out[1].has(b)) continue;
      out[0].set(a, b);
      out[1].set(b, a);
    }
  }
  return out;
}

/** 이름이 말하는 것 */
export interface Told {
  /** 그 파일의 부품(두 쪽에서 같은 부품이면 같은 글, 모르면 '') */
  part(side: 0 | 1, i: number): string;
  /** 그 파일의 부품이 두 쪽에 다 있는가 */
  both(side: 0 | 1, i: number): boolean;
  /** 부품과 공정이 모두 맞는 저쪽 파일의 차례 번호(없거나 여럿이면 -1) */
  mate(side: 0 | 1, i: number): number;
  /** 파일 이름에 부품을 가릴 말이 없는가(OP10.nc · 여러 폴더의 main.nc) — 이름이 같아도 같은 파일이라는 뜻이 아니다 */
  plain(side: 0 | 1, i: number): boolean;
  /** 공정의 말이 없이 첫 낱말만 부품으로 본 이름인가(DOOR-L · DOOR-R) — 나머지 말도 부품일 수 있다 */
  loose(side: 0 | 1, i: number): boolean;
  /** 부품이라고 보지 않은 폴더의 이름(파일 이름이 저마다 다른 말을 하는 폴더, 없으면 '') */
  folder(side: 0 | 1, i: number): string;
}

const has = (words: readonly Word[], sort: Sort): boolean => words.some(([, s]) => s === sort);
const parts = (words: readonly Word[]): string[] => words.filter(([, s]) => s === 'part').map(([w]) => w);
/** 부품일 수 있는 폴더인가 */
const speaks = (d: readonly Word[]): boolean => has(d, 'part') || (has(d, 'maybe') && !has(d, 'step'));

interface Piece {
  dirs: (readonly Word[])[];
  file: readonly Word[];
}

/** 경로 하나의 조각마다(폴더들과 맨 끝의 파일 이름) 낱말 */
type Row = (readonly Word[])[];
/** 공정이라고밖에 볼 수 없는 말(OP10 · 1차) */
const firm = ([, s, soft]: Word): boolean => s === 'step' && !soft;
const real = ([w, s]: Word): boolean => s === 'part' && !NUMBER.test(w);
/** 부품이라고 정한 말(표시는 남긴다) */
const asPart = ([w, , soft]: Word): Word => [w, 'part', soft];
/** 부품을 말하는 조각인가. 한 글자뿐인 폴더(A/OP10.nc)는 부품이지만 V10_B의 B는 아니다 */
const tells = (p: readonly Word[], folder: boolean): boolean => p.some(real) || (folder && has(p, 'maybe') && !p.some(([, s, soft]) => s === 'step' || soft === 'rev'));
const text = (words: readonly Word[]): string => words.map(([w]) => w).join(' ');
/** 수를 가린 꼴(R10과 R12가 같은 꼴) */
const shape = (t: string): string => t.replace(/\d/g, '#');

/** 경로 하나에서 어떤 말이 부품의 이름인지 묻는 것: 그 말의 글(value)과 나머지(rest), 그렇다고 하면 그 경로가 어떻게 되는가(then). 같은 갈래(kind)는 함께 정한다 */
interface Guess {
  value: string;
  rest: string;
  kind: string;
  then: Row;
}
type Hit = (w: Word, p: readonly Word[]) => boolean;
/** 떨어져 적힌 한 글자(A-101 · P1_B) */
const lone = ([, s, soft]: Word): boolean => s === 'maybe' && !!soft;
/** 고른 말(hit)을 뺀 나머지. 판 번호와 기계는 보지 않고, 판 번호일 수도 있는 말(한 글자 · R10 · 차례 번호가 이어진 날짜)은 seen이 그렇다고 하는 것만 본다 */
const others = (r: Row, hit: Hit, seen: (w: Word) => boolean = () => false): string =>
  r.map((p) => text(p.filter((w) => !hit(w, p) && w[1] !== 'machine' && (w[1] === 'maybe' || (w[1] === 'rev' && w[2]) ? seen(w) : w[1] !== 'rev')))).join('/');
const turned = (r: Row, hit: Hit): Row => r.map((p) => p.map((w) => (w[2] && hit(w, p) ? asPart(w) : w)));

/**
 * 묻는 말이 부품의 이름인가: 한쪽에서 **나머지는 같고 그 말만 다른** 파일이 둘 넘게 있으면 그 말이 부품을 가른다(101/OP10 · 102/OP10). 한쪽에서라도 그러면 그 갈래는 두 쪽 모두에서 부품이다
 * (다른 쪽에는 부품이 하나만 남았을 수 있다). 고친 경로가 있으면 true. yes = 이미 부품이라고 정한 갈래(이어서 물을 때)
 */
function prove(rows: readonly Row[][], guess: (row: Row, s: number, i: number) => Guess | null, yes = new Set<string>()): boolean {
  const all = rows.map((l, s) => l.map((r, i) => guess(r, s, i)));
  for (const l of all) {
    const seen = new Map<string, { values: Set<string>; kinds: Set<string> }>();
    for (const g of l) {
      if (!g) continue;
      const at = seen.get(g.rest) ?? { values: new Set(), kinds: new Set() };
      seen.set(g.rest, at);
      at.values.add(g.value);
      at.kinds.add(g.kind);
    }
    for (const { values, kinds } of seen.values()) if (values.size > 1) for (const k of kinds) yes.add(k);
  }
  let turned = false;
  all.forEach((l, s) =>
    l.forEach((g, i) => {
      if (!g || !yes.has(g.kind)) return;
      rows[s]![i] = g.then;
      turned = true;
    }),
  );
  return turned;
}

/**
 * 598차 검토. 부품의 말 = 공정·판 번호·기계라고밖에 볼 수 없는 말을 뺀 나머지. 둘 다로 볼 수 있는 말(Soft)은 **한쪽에 나머지는 같고 그 말만 다른 파일이 둘 넘게 있을 때만** 부품의 말이다(prove).
 * 되풀이되지 않으면(Top.nc · Bottom.nc, 공정이 서로 다른 두 면) 부품을 모르는 것으로 둔다. 어느 말을 물어보는가:
 *
 * 1. 만든 곳의 이름이 든 폴더(두산-1234 · 두산-1235 · 화천-1234)가 통째로 기계인지
 * 2. 부품의 말이 하나도 없는 경로(101/OP10.nc · Top-OP10.nc · 1차/Top.nc)에서 부품일 만한 조각 하나(guessIn)
 * 3. 파일 이름에서 부품의 말과 함께 있는 수(DOOR-1-OP10 · DOOR-2-OP10)와 면·가공(Back Panel-OP10 · Front Panel-OP10)
 * 4. 부품의 말과 함께 있어 떼려는 말: 판 번호 같은 말(Ring-R10 · Ring-R12)과 만든 곳(두산-1234 · 화천-1234), 그 다음에 떨어져 적힌 한 글자(A-101 · B-101).
 *    떼면 이름이 겹치니 뗄 말이 아니다. 겹치지 않는 것(Ring-R10_RevB · A_P1)은 그대로 뗀다
 */
function settle(sides: readonly (readonly string[][])[]): Row[][] {
  const rows = sides.map((l) => l.map((p): Row => p.map((d, k) => wordsIn(k === p.length - 1 ? d.replace(/\.[^.]*$/, '') : d, k < p.length - 1))));
  /** 그 쪽의 파일이 모두 든 위 폴더의 수. 그 이름이 저쪽에서 몇몇 파일에만 있으면(P1뿐인 폴더와 P1 · P2가 든 폴더) 부품을 말한다 */
  const depth = sides.map((l) => {
    let n = 0;
    while (l.length && l.every((p) => p.length > n + 1 && nameKey(p[n]!) === nameKey(l[0]![n]!))) n++;
    return n;
  });
  const loud = rows.map((l, s) => new Set(l.flatMap((r) => r.slice(depth[s]).flatMap(parts))));
  rows.forEach((l, s) => {
    const at = l[0]?.slice(0, depth[s]).findIndex((p) => p.some(real) && parts(p).every((w) => loud[1 - s]!.has(w))) ?? -1;
    if (at >= 0) depth[s] = at;
  });
  const hasStep = (r: Row): boolean => r.some((p) => p.some((w) => firm(w) || NUMBER.test(w[0])));

  // 만든 곳의 이름이 든 폴더는 안쪽 것부터(Haas VF2/두산-1234). 부품의 이름이면 그 폴더의 말을 하나씩 갈라 만든 곳의 이름만 기계로 둔다
  /** 아직 통째로 기계인 폴더(k)에 만든 곳의 이름과 함께 있는 말. 만든 곳의 이름뿐이면(Weeke) 틀림없는 기계다 */
  const open = (r: Row, s: number, i: number, k: number): readonly Word[] => {
    const all = r[k]!.length === 1 && r[k]![0]![1] === 'machine' ? wordsIn(sides[s]![i]![k]!, false).filter(([, t]) => t !== 'rev') : [];
    return all.some(([, t]) => t !== 'machine') ? all : [];
  };
  const deep = rows.flat().reduce((m, r) => Math.max(m, r.length), 0);
  // 저쪽에서는 다른 깊이에 있을 수 있다(두산-1234/WEEKE BHX050 · 두산-1234): 정한 갈래를 들고, 더 고칠 것이 없을 때까지
  const customers = new Set<string>();
  const ask = (up: number): boolean =>
    prove(
      rows,
      (r, s, i) => {
        const k = r.length - up;
        const all = k < 0 || !hasStep(r) ? [] : open(r, s, i, k);
        const words = all.filter(([, t]) => t !== 'machine');
        const set = new Set(words.map(([w]) => w));
        // 다른 조각이 부품을 따로 말하면 이 폴더는 기계다
        if (!words.length || r.some((p, q) => q >= depth[s]! && q !== k && tells(p, q < r.length - 1) && !(p.some(real) && p.filter(real).every(([w]) => set.has(w))))) return null;
        // 나머지에는 아직 정하지 않은 다른 폴더도 넣는다
        const rest = [others(r, ([w]) => set.has(w), () => true), ...r.slice(0, -1).map((_, q) => (q === k ? '' : text(open(r, s, i, q))))].join('\n');
        return { value: text(all), rest, kind: shape(text(words.filter(([, t]) => t !== 'maybe'))), then: r.map((p, q) => (q === k ? wordsIn(sides[s]![i]![k]!, false) : p)) };
      },
      customers,
    );
  for (let more = true; more; ) {
    more = false;
    for (let up = 2; up <= deep; up++) if (ask(up)) more = true;
  }

  // 판 번호 같은 말과 함께 있는 한 글자(A-R1 · B-R1)를 먼저, 글자가 가르지 않으면(V10_A · V12_A) 그 말을 묻는다
  prove(rows, (r, s) => guessIn(r, depth[s]!, true));
  prove(rows, (r, s) => guessIn(r, depth[s]!, false));

  prove(rows, (r) => {
    const p = r[r.length - 1]!;
    const [first, end] = [p.findIndex(real), p.findIndex(firm)];
    if (first < 0 || !hasStep(r)) return null;
    // 앞의 수(01_P1)는 차례 번호로 둔다
    const words = p.filter(([, t, soft], q) => t === 'step' && soft && (end < 0 || q < end) && (soft !== 'number' || q > first));
    const hit: Hit = ([w]) => words.some(([t]) => t === w);
    return words.length ? { value: text(words), rest: others(r, hit), kind: '', then: turned(r, hit) } : null;
  });

  /** 그런 말(is)을 앞의 것부터 하나씩 묻는다. 하나를 정하면 그 자리에 온 다음 것(Ring-R10-R2의 R2)을 묻는다 */
  const each = (is: (w: Word) => boolean, guess: (r: Row, w: Word, p: readonly Word[], n: number) => Guess | null): void => {
    for (let n = 0, left = true; left; ) {
      left = false;
      const found = prove(rows, (r) => {
        const p = r.find((l) => l.filter(is).length > n);
        if (p) left = true;
        return p ? guess(r, p.filter(is)[n]!, p, n) : null;
      });
      if (!found) n++;
    }
  };
  each(
    ([, t, soft]) => !!soft && (t === 'rev' || t === 'machine'),
    (r, [w], p) => {
      // 부품의 말이 없으면(Top-R10.nc · 20261215-2.nc) 함께 있는 부품일 만한 말까지 부품이다
      const named = p.filter(real);
      const beside = named.length ? [] : p.filter(([, t, soft]) => soft && t === 'step');
      const name = text(named.length ? named : beside);
      // 두 자리(R10)는 꼴로 함께 정한다. 한 자리(R5 · v2)는 판 번호가 흔하므로 같은 부품의 말과 함께이고 떨어진 한 글자까지 같을 때만(A-102-R1 · B-102-R2는 아니다)
      const small = w.length <= 2;
      return name ? { value: w, rest: others(r, ([t]) => t === w, (t) => t[1] === 'maybe' && (small || !lone(t))), kind: `${small ? name : ''}\n${shape(w)}`, then: turned(r, ([t]) => t === w || beside.some(([b]) => b === t)) } : null;
    },
  );
  each(lone, (r, [w], p, n) => {
    const hit: Hit = (t, l) => l.filter(lone)[n] === t;
    const name = text(p.filter(real));
    return name ? { value: w, rest: others(r, hit, ([, t]) => t === 'maybe'), kind: `${name}\n${w}`, then: turned(r, hit) } : null;
  });
  return rows;
}
/**
 * 부품의 말이 없는 경로에서 부품일 만한 조각의 말: 수 · 면 > 가공 > 판, 같으면 위 폴더. 파일이 모두 든 위 폴더(depth개)는 다른 데 없을 때만 본다.
 * letter = 판 번호 같은 말과 함께 있는 한 글자(A-R1의 A)만 묻는다
 */
function guessIn(row: Row, depth: number, letter: boolean): Guess | null {
  for (let c = Math.min(depth, row.length - 1); c >= 0; c--) {
    if (row.some((p, k) => k >= c && tells(p, k < row.length - 1))) return null;
    let best: Guess | null = null;
    let found = false;
    let top = -1;
    row.forEach((p, k) => {
      const end = p.findIndex(firm);
      if (k < c || (end >= 0 && k < row.length - 1)) return;
      const soft = p.filter((w, n) => w[2] && w[1] !== 'machine' && (end < 0 || n < end));
      // 한 글자(A-101의 A)는 판 번호일 수도 있어 다른 말이 있으면 그대로 두고, 판 번호 같은 말(Top-R10)은 따로 본다
      const sure = soft.filter(([, t]) => t !== 'maybe');
      const beside = sure.length > 0 && sure.length < soft.length && sure.every(([, t]) => t === 'rev');
      if (letter && !beside) return;
      const words = letter ? soft.filter(([, t]) => t === 'maybe') : sure.length ? sure : soft;
      const rank = words.reduce((m, [, , t]) => Math.max(m, RANK[t!]), -1);
      if (rank <= top) return;
      top = rank;
      const main = words.filter(([, , t]) => RANK[t!] > 0 || !rank);
      const hit: Hit = ([w]) => main.some(([t]) => t === w);
      // 공정의 말이 따로 남아야 한다
      const rested = row.some((l) => l.some((w) => (w[1] === 'step' || NUMBER.test(w[0])) && !hit(w, l)));
      // 수와 면은 함께 있는 한 글자까지가 이름이다(A-101 · B-101). 판 번호 같은 말은 그 말만 다를 때만
      const value = text(p.filter((w) => main.includes(w) || (rank && w[1] === 'maybe')));
      best = rested ? { value, rest: others(row, hit, ([, t]) => (letter ? t === 'rev' : !rank && t === 'maybe')), kind: rank ? '' : 'rev', then: turned(row, hit) } : null;
      found = true;
    });
    if (found) return best;
  }
  return null;
}

/**
 * 목록에 없는 기계·사람·납품처의 폴더를 짜임으로 찾아 기계로 친다: 여러 부품에 걸쳐 있고(북쪽/P1 · 북쪽/P2), 그 부품이 그 폴더 밖에도 있으며(남쪽/P1이나 저쪽의 P1), 빼도 파일이 겹치지 않는 폴더.
 * 걸친 부품이 많은 것부터 하나씩 뺀다. 폴더 조각의 수에 비례한다
 */
function crossing(sides: readonly (readonly Piece[])[]): void {
  const id = (d: readonly Word[]): string => d.map(([w]) => w).join(' ');
  const all = sides.flat();
  /** 그 폴더 조각(k)을 뺀 부품의 말. O 번호는 공정일 수 있어 세지 않는다 */
  const rest = (f: Piece, k: number): string => [...new Set([...f.dirs.flatMap((d, q) => (q !== k && speaks(d) ? parts(d) : [])), ...parts(f.file)])].filter((w) => !NUMBER.test(w)).sort().join(' ');
  const path = (f: Piece, not = ''): string => [...f.dirs.filter((d) => !has(d, 'machine') && id(d) !== not).map(id), id(f.file)].join('/');
  const over = new Map<string, { rests: Set<string>; files: Piece[] }>();
  const under = new Map<string, Set<string>>();
  for (const f of all) {
    const put = (t: string, d: string): void => void under.set(t, (under.get(t) ?? new Set()).add(d));
    put(rest(f, -1), '');
    f.dirs.forEach((d, k) => {
      if (!speaks(d)) return;
      const o = over.get(id(d)) ?? { rests: new Set<string>(), files: [] };
      over.set(id(d), o);
      o.rests.add(rest(f, k));
      o.files.push(f);
      put(rest(f, k), id(d));
    });
  }
  const list = [...over].filter(([, { rests }]) => rests.size > 1 && !rests.has('') && [...rests].some((t) => under.get(t)!.size > 1)).sort((a, b) => b[1].rests.size - a[1].rests.size || (a[0] < b[0] ? -1 : 1));
  const taken = sides.map((l) => {
    const m = new Map<string, number>();
    for (const f of l) m.set(path(f), (m.get(path(f)) ?? 0) + 1);
    return m;
  });
  for (const [name, { files }] of list) {
    // 앞에서 뺀 것 때문에 부품의 말이 남지 않게 되었으면 그것이 부품이다
    if (files.some((f) => !rest(f, f.dirs.map(id).indexOf(name)))) continue;
    const mine = new Set(files);
    const next = sides.map((l) => l.filter((f) => mine.has(f)).map((f) => path(f, name)));
    if (next.some((l, s) => new Set(l).size < l.length || l.some((t) => taken[s]!.has(t)))) continue;
    for (const f of files) f.dirs = f.dirs.map((d): readonly Word[] => (id(d) === name ? [[name, 'machine']] : d));
    next.forEach((l, s) => l.forEach((t) => taken[s]!.set(t, 1)));
  }
}

/** 두 폴더의 상대 경로로(맨 위 폴더 이름은 뺀 것) */
export function namesOf(paths: Both<string>): Told {
  const split0 = paths.map((l) => l.map((p) => p.split('/')));
  const rows = settle(split0);
  const pieces = paths.map((_, s) => {
    const all = split0[s]!;
    // 그 쪽의 모든 파일이 든 위 폴더는 아무것도 가리지 않는다. 그 아래에 부품의 말이 하나도 없으면(좌측판/OP10.nc뿐인 폴더) 그것이 부품이다
    const spoken = rows[s]!.map((r) => r.map((p) => has(p, 'part')));
    let common = 0;
    while (all.length && all.every((p) => p.length > common + 1 && nameKey(p[common]!) === nameKey(all[0]![common]!)) && spoken.some((l) => l.lastIndexOf(true) > common)) common++;
    return rows[s]!.map((r): Piece => {
      const folders = r.slice(common, -1);
      const words = r[r.length - 1]!;
      // 부품의 말이 따로 있으면 O 번호는 공정이다(P1-O1001.nc · P1/O1001/main.nc)
      const names = (l: readonly Word[]): boolean => l.some(([w, k]) => k === 'part' && !NUMBER.test(w));
      const sorted = (l: readonly Word[], named: boolean): Word[] => l.map((w) => (named && w[1] === 'part' && NUMBER.test(w[0]) ? [w[0], 'step'] : w));
      const file = sorted(words, names(words));
      return { dirs: folders.map((d) => sorted(d, names([...folders.flat(), ...words]))), file };
    });
  });
  crossing(pieces);
  const split = pieces.map((l) =>
    l.map(({ dirs, file }) => ({
      /** 부품일 수 있는 폴더의 낱말 */
      dir: dirs.filter(speaks).flat(),
      /** 공정의 폴더 */
      steps: dirs.filter((d) => has(d, 'step') && !has(d, 'part')).flat(),
      machine: [...dirs.flat(), ...file].filter(([, s]) => s === 'machine').map(([w]) => w).join(' '),
      file,
    })),
  );
  const key = (words: readonly Word[]): string => partLevels(words)[1];
  // 파일 이름의 말이 여러 폴더에 되풀이되는가
  const places = split.map((l) => {
    const m = new Map<string, Set<string>>();
    for (const f of l) {
      const k = key(f.file);
      m.set(k, (m.get(k) ?? new Set()).add(key(f.dir)));
    }
    return m;
  });
  const isPlain = split.map((l) =>
    l.map((f) => {
      const own = parts(f.file);
      const dir = new Set(parts(f.dir));
      return own.every((w) => dir.has(w) || (f.dir.length > 0 && /^\d+$/.test(w))) || places.some((m) => (m.get(key(f.file))?.size ?? 0) > 1);
    }),
  );
  // 부품의 폴더(그 안의 파일이 거의 다 그럴 때)와, 그것과 꼴이 같은 폴더(수만 다른 이름)
  const shape = (words: readonly Word[]): string => partLevels(words)[2].replace(/\d+/g, '#');
  const folders = new Map<string, [plain: number, all: number]>();
  split.forEach((l, s) =>
    l.forEach((f, i) => {
      if (!f.dir.length) return;
      const c = folders.get(key(f.dir)) ?? [0, 0];
      folders.set(key(f.dir), [c[0] + (isPlain[s]![i] || parts(f.file).every((w) => NUMBER.test(w)) ? 1 : 0), c[1] + 1]);
    }),
  );
  const homes = new Set([...folders].filter(([, [plain, all]]) => plain >= all * 0.7).map(([k]) => k));
  const shapes = new Set(split.flatMap((l) => l.flatMap((f) => (homes.has(key(f.dir)) ? [shape(f.dir)] : []))).filter((t) => t.includes('#')));
  // 폴더가 말하지 않으면 파일 이름에서. 공정의 말이 없는 이름은 첫 낱말이 여러 파일에 나오면 그것만 부품이다(P1-x · P1-y)
  const firsts = split.map((l) => {
    const m = new Map<string, number>();
    for (const f of l) {
      const w = parts(f.file)[0];
      if (w) m.set(w, (m.get(w) ?? 0) + 1);
    }
    return m;
  });
  // 같은 공정의 폴더에 첫 낱말은 같고 나머지만 다른 이름이 있으면(1차/JOB7_4711 · 1차/JOB7_4712) 나머지도 부품의 말이다. 면마다 나눈 것(SIDE A/P1-x · SIDE B/P1-y)은 아니다
  const jobs = new Set<string>();
  for (const l of split) {
    const m = new Map<string, string>();
    for (const f of l) {
      const own = parts(f.file);
      const k = `${key(f.steps)}\n${own[0] ?? ''}`;
      if (f.steps.length && own.length && (m.get(k) ?? own.join(' ')) !== own.join(' ')) jobs.add(own[0]!);
      m.set(k, own.join(' '));
    }
  }
  const found = split.map((l, s) =>
    l.map((f, i) => {
      const inDir = f.dir.length > 0 && (homes.has(key(f.dir)) || shapes.has(shape(f.dir)));
      const own = f.file.filter(([, k]) => k !== 'step' && k !== 'rev');
      const first = parts(f.file)[0] ?? '';
      const loose = !has(f.file, 'step') && !(f.steps.length && jobs.has(first)) && !f.file.some(([, k, soft]) => k === 'part' && soft) && parts(f.file).length > 1 && firsts.some((m) => (m.get(first) ?? 0) > 1);
      // 부품의 폴더가 아니면 파일 이름만 본다(폴더째 옮겨도 같은 부품). 여러 폴더에 되풀이되는 이름은 아무것도 말하지 않는다
      const part: Word[] = inDir ? f.dir : isPlain[s]![i] ? [] : loose ? own.filter(([w, k]) => k !== 'part' || w === first) : own;
      const mine = new Set(parts(part));
      const rest = f.file.filter(([w, k]) => k !== 'machine' && !(k === 'part' && mine.has(w)) && (inDir || k !== 'maybe'));
      return { part: partLevels(part), step: levels([...f.steps, ...rest]), machine: f.machine, plain: isPlain[s]![i]! || (inDir && parts(f.file).every((w) => NUMBER.test(w))), loose: !inDir && loose, folder: inDir ? '' : key(f.dir) };
    }),
  );
  const pair = matched([found[0]!.map((f) => f.part), found[1]!.map((f) => f.part)]);
  /** 두 쪽에서 같은 부품이면 같은 글 */
  const partOf = (s: 0 | 1, t: string): string => (s ? (pair[1].get(t) ?? (t && `\t${t}`)) : t);
  // 부품 안에서 공정이 맞는 파일: 기계까지 맞는 것부터, 뗀 이름은 하나씩일 때만
  const mates = [new Map<number, number>(), new Map<number, number>()] as const;
  for (const level of [0, 1, 2])
    for (const withMachine of [true, false]) {
      const at = ([0, 1] as const).map((s) => {
        const m = new Map<string, number>();
        found[s]!.forEach((f, i) => {
          if (!f.part[0] || !pair[s].has(f.part[0])) return;
          const k = `${partOf(s, f.part[0])}\n${f.step[level]}\n${withMachine ? f.machine : ''}`;
          m.set(k, m.has(k) ? -1 : i);
        });
        return m;
      });
      for (const [k, i] of at[0]!) {
        const j = at[1]!.get(k) ?? -1;
        if (i < 0 || j < 0 || mates[0].has(i) || mates[1].has(j)) continue;
        mates[0].set(i, j);
        mates[1].set(j, i);
      }
    }
  // 598차 검토: 부품을 정하지 못했거나 저쪽에 없는 이름은 경로의 말이 모두 같을 때(판 번호와 기계를 뺀 것 — Top.nc와 Top_RevB.nc, P1/Top-OP10과 P1-Top-OP10). 두 쪽에 하나씩일 때만
  const whole = rows.map((l, s) =>
    l.map((_, i): Levels => {
      const words = [...pieces[s]![i]!.dirs.flat(), ...pieces[s]![i]!.file];
      // 틀림없는 공정뿐인 이름(OP10.nc)은 어느 부품의 것인지 말하지 않는다
      return words.some((w) => (w[2] && w[1] !== 'machine') || w[1] === 'part') ? (levels(words).map((t) => [...new Set(t.split(' '))].sort().join(' ')) as unknown as Levels) : ['', '', ''];
    }),
  );
  for (const level of [0, 1, 2]) {
    const at = whole.map((l) => {
      const m = new Map<string, number>();
      l.forEach((t, i) => t[level] && m.set(t[level]!, m.has(t[level]!) ? -1 : i));
      return m;
    });
    for (const [k, i] of at[0]!) {
      const j = at[1]!.get(k) ?? -1;
      if (i < 0 || j < 0 || mates[0].has(i) || mates[1].has(j) || pair[0].has(found[0]![i]!.part[0]) || pair[1].has(found[1]![j]!.part[0])) continue;
      mates[0].set(i, j);
      mates[1].set(j, i);
    }
  }
  return {
    part: (s, i) => partOf(s, found[s]![i]!.part[0]),
    both: (s, i) => pair[s].has(found[s]![i]!.part[0]),
    mate: (s, i) => mates[s].get(i) ?? -1,
    plain: (s, i) => found[s]![i]!.plain,
    loose: (s, i) => found[s]![i]!.loose,
    folder: (s, i) => found[s]![i]!.folder,
  };
}

/** 부품 번호처럼 적힌 글 하나(머리글의 PART NO)끼리: 저마다의 번호를 두 쪽에서 같은 부품이면 같은 글로 */
export function numbersOf(numbers: Both<string>): (side: 0 | 1, t: string) => string {
  const of = (t: string): Levels => partLevels(wordsIn(t, false));
  const pair = matched([numbers[0].map(of), numbers[1].map(of)]);
  return (s, t) => {
    const k = of(t)[0];
    return s ? (pair[1].get(k) ?? `\t${k}`) : k;
  };
}

/** 적힌 글(t)에 그 파일의 이름에서 온 말이 있는가: 이름과 따로 적힌 것이 아니라 근거를 더하지 않는다 */
export const fromName = (t: string, path: string): boolean => {
  const p = nameKey(path);
  return nameKey(t)
    .split(/[^\p{L}\p{N}]+/u)
    .some((w) => w.length > 1 && p.includes(w));
};
