/**
 * 586차: 저장한 결과 CSV(export-data.ts setCsv)에서 고친 짝만 되살린다. 기기에는 아무것도 남기지 않으므로(compare-set.ts Fixes) 다음 날 이어서 하려면 사용자가 저장한 표가 유일한 기록이다.
 *
 * - 고친 짝의 줄은 상태 칸의 낱말로 안다. 저장한 언어와 여는 언어가 달라도 되게 다섯 언어의 낱말을 모두 둔다(사전과 같은지 시험이 지킨다)
 * - 표 계산 프로그램으로 열었다가 다시 저장한 것도 읽는다: 구분자(`,` · `;` · 탭), 따옴표가 빠진 칸, UTF-16과 언어마다의 옛 부호화
 * - 이름은 그대로 같은 것, 없으면 대소문자·한글 꼴만 다른 것 하나. 없거나 여럿이면 얹지 않고 이름을 돌려준다(비슷한 이름을 짐작하지 않는다)
 */
import { nameKey } from '../pairing';
import { fromUtf16 } from '../text';

/** 상태 칸의 낱말: [직접 이은 짝, 직접 끊은 짝] */
export const MENDED = [
  ['직접 이은 짝', '직접 끊은 짝'],
  ['Matched by hand', 'Unmatched by hand'],
  ['Von Hand zugeordnet', 'Von Hand gelöst'],
  ['手動で対にしたもの', '手動で対を解除したもの'],
  ['手动配对', '手动解除配对'],
] as const;

/** 이은 이름의 사이(setCsv가 적는 것) */
export const PLUS = ' + ';
type Pair = [string, string];

/** 풀어 볼 글들: UTF-8로 맞으면 그것 하나, 아니면 표 계산 프로그램이 쓰는 옛 부호화 가운데 낱말이 보이는 것 모두 */
function decode(bytes: Uint8Array): string[] {
  const b = fromUtf16(bytes);
  const out: string[] = [];
  for (const e of ['utf-8', 'euc-kr', 'shift_jis', 'gb18030', 'windows-1252']) {
    try {
      const t = new TextDecoder(e, { fatal: true }).decode(b);
      if (MENDED.some((l) => l.some((w) => t.includes(w)))) out.push(t);
      if (e === 'utf-8') break;
    } catch {
      // 이 부호화의 글이 아니다
    }
  }
  return out;
}

/** 표의 줄을 차례로(따옴표 안의 구분자·줄 바꿈·겹따옴표) */
function* records(t: string, comma: string): Generator<string[]> {
  let row: string[] = [];
  let i = 0;
  while (i < t.length) {
    let cell = '';
    if (t[i] === '"') {
      let from = ++i;
      for (;;) {
        const e = t.indexOf('"', i);
        if (e < 0) {
          cell += t.slice(from);
          i = t.length;
          break;
        }
        i = e + 1;
        if (t[i] !== '"') {
          cell += t.slice(from, e);
          break;
        }
        cell += t.slice(from, i++);
        from = i;
      }
    }
    // 따옴표 뒤에 남은 글자까지 한 칸
    const from = i;
    while (i < t.length && t[i] !== comma && t[i] !== '\n' && t[i] !== '\r') i++;
    row.push(cell + t.slice(from, i));
    if (t[i] === comma) {
      i++;
      if (i < t.length) continue;
      row.push('');
    }
    yield row;
    row = [];
    if (t[i] === '\r') i++;
    if (t[i] === '\n') i++;
  }
}

/** 이름 → 열쇠. 열쇠는 경로이고, 같은 경로가 여럿이면(폴더를 모르는 파일 — `\0`이 붙은 열쇠) 어느 것인지 모르므로 null */
function finder(keys: readonly string[]): (name: string) => string | null {
  const [exact, loose] = [new Map<string, string | null>(), new Map<string, string | null>()];
  /** 이름 하나에 들 수 있는 ` + `의 수 */
  let most = 1;
  for (const k of keys) {
    const path = k.split('\0')[0]!;
    for (const [m, n] of [[exact, path], [loose, nameKey(path)]] as const) m.set(n, m.has(n) ? null : k);
    most = Math.max(most, path.split(PLUS).length);
  }
  const one = (name: string): string | null => (exact.has(name) ? exact.get(name)! : loose.get(nameKey(name)) ?? null);
  /** 이은 이름을 있는 파일들로 나누는 길이 하나뿐이면 그 열쇠들 */
  const split = (name: string): string | null => {
    const t = name.split(PLUS);
    const ways: { n: number; keys: string[] }[] = Array.from({ length: t.length + 1 }, () => ({ n: 0, keys: [] }));
    // 뒤에서부터: i부터 끝까지를 나누는 길의 수(둘이면 더 세지 않음)와 첫 이름의 자리
    const step = new Int32Array(t.length + 1);
    ways[t.length]!.n = 1;
    for (let i = t.length - 1; i >= 0; i--)
      for (let n = 1; n <= most && i + n <= t.length; n++) {
        if (!ways[i + n]!.n || one(t.slice(i, i + n).join(PLUS)) === null) continue;
        ways[i]!.n = Math.min(2, ways[i]!.n + ways[i + n]!.n);
        step[i] = n;
      }
    if (ways[0]!.n !== 1) return null;
    const out: string[] = [];
    for (let i = 0; i < t.length; i += step[i]!) out.push(one(t.slice(i, i + step[i]!).join(PLUS))!);
    return new Set(out).size < out.length ? null : out.join('\n');
  };
  return (name) => {
    // 수식으로 읽힐 이름 앞에 붙인 ' 를 뗀 것도. 둘 다 있으면 어느 것인지 모른다
    const got = new Set([name, ...(name.startsWith("'") ? [name.slice(1)] : [])].map(split).filter((k) => k !== null));
    return got.size === 1 ? [...got][0]! : null;
  };
}

interface Found {
  link: Pair[];
  cut: Pair[];
  left: Pair[];
}

function read(text: string, find: readonly ((name: string) => string | null)[]): Found | null {
  const word = new Map(MENDED.flatMap((l) => l.map((w, k) => [w as string, k])));
  let rows: { names: Pair; cut: boolean }[] = [];
  for (const comma of ',;\t') {
    rows = [];
    for (const [a = '', b = '', state = ''] of records(text, comma)) {
      const k = word.get(state.trim());
      if (k !== undefined && a && b) rows.push({ names: [a, b], cut: k === 1 });
    }
    if (rows.length) break;
  }
  if (!rows.length) return null;
  const on = (turn: 0 | 1): (Pair | null)[] =>
    rows.map(({ names }) => {
      const [a, b] = [find[turn]!(names[0]), find[1 - turn]!(names[1])];
      return a === null || b === null ? null : turn ? [b, a] : [a, b];
    });
  // 저장한 뒤 앞뒤를 바꿔 골랐을 수 있다(두 폴더를 함께 놓으면 앱이 앞뒤를 정한다): 더 많이 맞는 방향으로 읽는다. 이름이 같은 짝은 어느 방향으로든 맞으므로 하나라도 맞는지로는 알 수 없다
  const [same, swapped] = [on(0), on(1)];
  const hits = (l: readonly (Pair | null)[]): number => l.filter((k) => k).length;
  const got = hits(swapped) > hits(same) ? swapped : same;
  const pick = (cut: boolean): Pair[] => got.filter((k, i): k is Pair => k !== null && rows[i]!.cut === cut);
  const plain = (n: string): string => n.replace(/^'(?=\s*[=+\-@＝＋－＠])/, '');
  return { link: pick(false), cut: pick(true), left: rows.filter((_, i) => !got[i]).map(({ names: [a, b] }) => [plain(a), plain(b)]) };
}

/**
 * CSV에 적힌 고친 짝: 지금 고른 두 쪽의 열쇠(keys — compare-set.ts fileKeys)로 바꾼 것, 얹지 못한 짝의 이름. 고친 짝이 적혀 있지 않은 파일이면 null.
 * 부호화가 여럿으로 풀리면 이름이 가장 많이 맞는 것
 */
export function readFixes(bytes: Uint8Array, keys: readonly [readonly string[], readonly string[]]): Found | null {
  const find = keys.map(finder);
  return decode(bytes).reduce<Found | null>((best, t) => {
    const r = read(t, find);
    return r && (!best || r.left.length < best.left.length) ? r : best;
  }, null);
}
