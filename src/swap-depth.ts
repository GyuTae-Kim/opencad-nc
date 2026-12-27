/**
 * 641차: 공구를 바꾼 새 글에서 S와 F 말고 고치는 둘(순수 셈 — 글을 짓고 다시 읽는 것은 swap-feeds.ts).
 *
 * - **보정 값**: 프로그램이 스스로 적은 반지름(`G10 L12 P1 R5.` · `G10 L1 P1 R5.` · `G41.1 D10.` · `$TC_DP6[1,1]=5` · `TOOL DEF 1 R+5`)에 두 공구의 반지름 차이를 더한다. 기계에만 있는 값은 글에 고칠 데가 없다.
 *   마모(`G10 L13` · `$TC_DP15`)는 형상을 적지 않은 번호에서만 고친다.
 * - **드릴의 깊이**: 끝각이 다르면 온 지름의 깊이가 같게 구멍마다 가장 깊은 데만 옮긴다. 손으로 적은 쪼아 뚫기의 가운데 깊이와 물러나는 높이는 그대로다.
 *
 * 낱말 하나가 바닥과 바닥 아닌 데, 또는 두 공구에 함께 쓰이면 짓지 않는다(부르는 쪽이 SHARED로 말한다).
 *
 * 일의 양: 이동 수 + 줄 수.
 */
import { MOVE_RAPID, type NcCompRun, type NcDialect } from './model';
import { gsOf, readRow, stop } from './place';
import type { UnfoldDoc } from './unfold';
import { heiLine, sieLine } from './words';

/** 고칠 수 하나. by = 값이 1 커질 때 이 수가 바뀌는 만큼 */
export interface Spot {
  line: number;
  from: number;
  end: number;
  v: number | null;
  by: number;
}
type Kind = 'g' | 's' | 'h';
const EPS = 1e-6;

// ───────────────────────── 보정 값 ─────────────────────────

/** 프로그램이 적은 반지름을 쓰는 구간이면 그 칸의 이름. 직접 적은 지름(G41.1 D)이면 그 줄. 글에 없는 값이면 null */
export function slotIn(run: Pick<NcCompRun, 'source' | 'line'>): string | null {
  const g = /^G10 [DT](\d+) /.exec(run.source);
  if (g) return g[1]!;
  const s = /^\$TC_DP6.* T(\d+) D(\d+)$/.exec(run.source);
  if (s) return `${s[1]},${s[2]}`;
  const h = /^T(\d+) R(?: |$)/.exec(run.source);
  if (h) return h[1]!;
  return /^G4[12]\.1 D /.test(run.source) ? `line ${run.line}` : null;
}
/** 한 줄이 적은 반지름들: 칸과 그 수. wear = 마모 */
export function radiiIn(t: string, line: number, kind: Kind, dialect: NcDialect): { slot: string; wear: boolean; spot: Spot }[] {
  if (kind === 'h') {
    const { words } = heiLine(t);
    if (words[0]?.t !== 'TOOL' || words[1]?.t !== 'DEF') return [];
    const n = /^\d+$/.exec(words[2]?.t ?? '');
    const r = words.slice(3).find((w) => /^R[-+.\d]/.test(w.t));
    if (!n || !r) return [];
    const v = Number(r.t.slice(1).replace(',', '.'));
    return [{ slot: String(Number(n[0])), wear: false, spot: { line, from: r.at + 1, end: r.end, v: Number.isFinite(v) ? v : null, by: 1 } }];
  }
  if (kind === 's')
    return sieLine(t).tokens.flatMap((w) => {
      if (w.as !== 'set' || (w.c !== '$TC_DP6' && w.c !== '$TC_DP15')) return [];
      const at = /\[\s*(\d+)\s*,\s*(\d+)\s*\]/.exec(t.slice(w.at, w.from));
      return at ? [{ slot: `${Number(at[1])},${Number(at[2])}`, wear: w.c === '$TC_DP15', spot: { line, from: w.from, end: w.end, v: w.v, by: 1 } }] : [];
    });
  const row = readRow(t);
  const word = (c: string) => row.words.find((w) => w.c === c && !w.comma);
  const gs = gsOf(row);
  const [d, r, p, l] = [word('D'), word('R'), word('P'), word('L')?.v];
  if (d && gs.some((g) => g === 41.1 || g === 42.1)) return [{ slot: `line ${line}`, wear: false, spot: { line, from: d.from, end: d.end, v: d.v, by: 2 } }];
  const nist = dialect === 'linuxcnc' || dialect === 'mach3';
  if (!gs.includes(10) || !r || p?.v == null || !(nist ? l === 1 || l === 10 || l === 11 : l === 12 || l === 13)) return [];
  return [{ slot: String(p.v), wear: !nist && l === 13, spot: { line, from: r.from, end: r.end, v: r.v, by: 1 } }];
}

// ───────────────────────── 드릴의 깊이 ─────────────────────────

const SIDEWAYS = '이 드릴로 옆으로도 깎는 줄이 있습니다. 깊이를 고치지 않습니다.';
const CONE = '드릴 끝의 원뿔만 들어가는 얕은 구멍입니다. 온 지름의 깊이가 없어 같은 셈으로 고칠 수 없습니다.';

export interface Drop {
  /** 구멍을 이만큼 더 깊게(음수면 얕게) */
  by: number;
  /** 처음 드릴의 끝에서 온 지름까지의 높이 */
  tip: number;
  /** 소재 윗면(모르면 null) */
  top: number | null;
}
/** 구멍 하나를 뚫는 동안의 이동 [first, end): 그 자리에서 오르내리기만 한다 */
export interface Hole {
  first: number;
  end: number;
  /** 가장 깊은 데와, 깎는 이송이 시작하는 가장 높은 데 */
  low: number;
  high: number;
}
export function holesBy(m: UnfoldDoc['moves'], tool: number, est: number): Hole[] {
  const out: Hole[] = [];
  const p = m.points;
  const upright = (i: number): boolean => m.tool[i] === tool && !(m.flags[i]! & est) && Math.abs(p[i * 3 + 3]! - p[i * 3]!) < EPS && Math.abs(p[i * 3 + 4]! - p[i * 3 + 1]!) < EPS;
  for (let i = 0; i < m.count; i++) {
    if (!upright(i)) {
      if (m.tool[i] === tool && m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & est)) stop(SIDEWAYS, m.line[i]!);
      continue;
    }
    const h: Hole = { first: i, end: i, low: Infinity, high: -Infinity };
    for (; h.end < m.count && upright(h.end); h.end++) {
      if (m.kind[h.end] === MOVE_RAPID) continue;
      h.low = Math.min(h.low, p[h.end * 3 + 5]!);
      h.high = Math.max(h.high, p[h.end * 3 + 2]!);
    }
    if (h.low < Infinity) out.push(h);
    i = h.end - 1;
  }
  return out;
}
/** 온 지름까지 들어가지 않는 구멍이 있으면 멈춘다. 돌려주는 것은 온 지름으로 가장 얕게 들어가는 깊이(소재 윗면에서) */
export function wholeDepth(m: UnfoldDoc['moves'], holes: readonly Hole[], { tip, top, by }: Drop): number {
  let least = Infinity;
  for (const h of holes) {
    const deep = Math.min(top ?? Infinity, h.high) - h.low - tip;
    // 얕게 고친 뒤에도 구멍이 남아야 한다
    if (deep <= EPS || Math.min(top ?? Infinity, h.high) - h.low + by <= EPS) stop(CONE, m.line[h.first]!);
    least = Math.min(least, deep);
  }
  return least;
}

/** 사이클을 부르는 줄이 적은 깊이의 수들(Sinumerik CYCLE81 ~ 83의 DP · DPR, Heidenhain의 Q201). 그 줄이 사이클을 정하지 않으면 null */
export function cycleDepth(t: string, line: number, kind: Kind, follow: boolean): Spot[] | null {
  if (kind === 's') {
    const w = sieLine(t).tokens.find((x) => x.as === 'call' && /^CYCLE\d+$/.test(x.c));
    if (!w) return null;
    if (!/^CYCLE8[123]$/.test(w.c)) return [];
    const out: Spot[] = [];
    let at = w.from + 1;
    t.slice(at, w.end - 1).split(',').forEach((a, k) => {
      const from = at + (a.length - a.trimStart().length);
      if ((k === 3 || k === 4) && a.trim()) out.push({ line, from, end: from + a.trim().length, v: /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(a.trim()) ? Number(a) : null, by: k === 3 ? -1 : 1 });
      at += a.length + 1;
    });
    return out;
  }
  const { words } = heiLine(t, follow);
  if (!follow && !(words[0]?.t === 'CYCL' && words[1]?.t === 'DEF')) return null;
  const w = words.find((x) => x.t.startsWith('Q201='));
  if (!w) return null;
  const v = w.t.slice(5).replace(',', '.');
  return [{ line, from: w.at + 5, end: w.end, v: /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : null, by: -1 }];
}
/** 그 줄에서 공구의 높이를 적은 수(없으면 null) */
export function heightIn(t: string, line: number, kind: Kind): Spot | null {
  if (kind === 'h') {
    const { words } = heiLine(t);
    if (words[0]?.t !== 'L') return null;
    const w = words.find((x) => /^I?Z/.test(x.t));
    if (!w) return null;
    const lead = w.t[0] === 'I' ? 2 : 1;
    const v = w.t.slice(lead).replace(',', '.');
    return { line, from: w.at + lead, end: w.end, v: /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : null, by: -1 };
  }
  if (kind === 's') {
    const w = sieLine(t).tokens.find((x) => x.c === 'Z' && (x.as === 'word' || x.as === 'set'));
    return w ? { line, from: w.from, end: w.end, v: w.v, by: -1 } : null;
  }
  const row = readRow(t);
  if (gsOf(row).some((g) => g === 4 || g === 10 || g === 28 || g === 30 || g === 52 || g === 53 || g === 92)) return null;
  const w = row.words.find((x) => x.c === 'Z' && !x.comma);
  return w ? { line, from: w.from, end: w.end, v: w.v, by: -1 } : null;
}
