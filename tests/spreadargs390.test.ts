// 파일이 크기를 정하는 배열의 펼침 인자(390차 — 리드가 정한 첫 후보, STEP 395차 꼴).
// `out.push(...list)`·`Math.max(...arr)`·`Math.min(...arr)`·`words.splice(0, n, ...keep)`는 원소마다 인자 하나라, 원소 수가 엔진 한도
// (Safari 65,536 · V8 약 12만~25만 — 호출 쌓기 크기)를 넘으면 RangeError로 해석·그리기가 멈춘다. 프로그램 글(MPR·Sinumerik MIN/MAX 인자)·
// 판 외곽선 변·MPR 윤곽 점·붙잡기 표의 호처럼 파일이 크기를 정하는 배열은 src/arrays.ts 도우미(minOf·maxOf·pushAll)로 돌렸다.
// 재현은 합성 입력만(문자열·작은 배열을 시험 안에서 만들어 함수 단위로): V8 한도는 25만 원소로, Safari 한도는 시험 안에서만 거는 흉내(인자 65,536개를
// 넘으면 RangeError — 끝나면 되돌림)로. 판 외곽선(PGI)·MPR 띠처럼 해석 전체를 지나는 길은 한도를 낮춘 흉내(512)로 작은 입력에서 같은 길을 본다.
// 맨 끝 정적 셈: src에 남은 펼침 인자 자리가 모두 고정 길이(점 셋·넷 등) 허용 목록 안인지 — 새 자리는 이 목록에서 판단을 받는다.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { panelWalls } from '../src/app/refine';
import { panelArcs } from '../src/app/tangent';
import { maxOf, minOf, pushAll } from '../src/arrays';
import { evalMprExpr } from '../src/expr';
import { moveEnd } from '../src/model';
import { parseMpr } from '../src/mpr';
import type { PanelSnapTable } from '../src/scene';
import { parseSiemens } from '../src/siemens';
import { makeSource } from '../src/text';
import { parsePgi } from '../src/wangs';

const SAFARI = 65_536;
const N_SAFARI = 70_000;
const N_V8 = 250_000;
const LOW = 512;

type AnyFn = (...a: unknown[]) => unknown;
const slot = (o: object): Record<string, AnyFn> => o as unknown as Record<string, AnyFn>;

/** run 동안만 인자 수 한도를 흉내 낸다(Math.max·min, String.fromCharCode, 배열 push·unshift·splice) — 끝나면 되돌림 */
function withArgLimit<T>(limit: number, run: () => T): T {
  const targets: [object, string][] = [
    [Math, 'max'],
    [Math, 'min'],
    [String, 'fromCharCode'],
    [Array.prototype, 'push'],
    [Array.prototype, 'unshift'],
    [Array.prototype, 'splice'],
  ];
  const saved = targets.map(([o, k]) => slot(o)[k]!);
  targets.forEach(([o, k], i) => {
    const f = saved[i]!;
    slot(o)[k] = function (this: unknown, ...a: unknown[]): unknown {
      if (a.length > limit) throw new RangeError(`인자 ${a.length}개 — 한도 ${limit} 흉내`);
      return Reflect.apply(f, this, a);
    };
  });
  try {
    return run();
  } finally {
    targets.forEach(([o, k], i) => {
      slot(o)[k] = saved[i]!;
    });
  }
}

/** -3 … 3을 돌아가며 n개(가장 작은 값 -3, 가장 큰 값 3) */
const cycle = (n: number): number[] => Array.from({ length: n }, (_, i) => (i % 7) - 3);

describe('도우미 — Math.max·min·push와 같은 값, 인자 한도 없음', () => {
  it('빈 배열·NaN·±0·무한도 Math.max/min과 같다', () => {
    const samples: number[][] = [[], [1], [3, -1, 2], [NaN, 1], [1, NaN], [0, -0], [-0, 0], [Infinity, -Infinity], [-5, -5]];
    for (const s of samples) {
      expect(Object.is(maxOf(s), Math.max(...s))).toBe(true);
      expect(Object.is(minOf(s), Math.min(...s))).toBe(true);
    }
    expect(maxOf(new Float64Array([2, 9, 4]))).toBe(9);
    const out = [1];
    expect(pushAll(out, [2, 3])).toBe(out);
    expect(out).toEqual([1, 2, 3]);
  });

  it('25만 원소(V8 한도 넘음)와 Safari 흉내 7만 원소도 멈추지 않는다', () => {
    const big = cycle(N_V8);
    expect([minOf(big), maxOf(big), pushAll([], big).length]).toEqual([-3, 3, N_V8]);
    const mid = cycle(N_SAFARI);
    expect(withArgLimit(SAFARI, () => [minOf(mid), maxOf(mid), pushAll([0], mid).length])).toEqual([-3, 3, N_SAFARI + 1]);
  });
});

describe('프로그램 글이 정하는 MIN/MAX 인자 수', () => {
  it('MPR 식 MIN·MAX(expr.ts) — 인자 25만 개(V8)·7만 개(Safari 흉내)', () => {
    const env = { get: (): number | undefined => undefined };
    const big = cycle(N_V8).join(',');
    expect([evalMprExpr(`MIN(${big})`, env), evalMprExpr(`MAX(${big})`, env)]).toEqual([-3, 3]);
    const mid = cycle(N_SAFARI).join(',');
    expect(withArgLimit(SAFARI, () => [evalMprExpr(`MIN(${mid})`, env), evalMprExpr(`MAX(${mid})`, env)])).toEqual([-3, 3]);
  });

  it('Sinumerik R 변수 MIN·MAX(siemens.ts) — 인자 7만 개, Safari 흉내 안팎 같은 이동', () => {
    const list = cycle(N_SAFARI).join(',');
    const text = `G71\nR1=MIN(${list})\nR2=MAX(${list})\nG1 X=R1 Y=R2 F100\nM30\n`;
    const run = (): [number[], string[]] => {
      const p = parseSiemens(makeSource(text), { initialPosition: [0, 0, 50] });
      return [Array.from(moveEnd(p.moves, p.moves.count - 1)), p.warnings];
    };
    const plain = run();
    expect(plain).toEqual([[-3, 3, 50], []]);
    expect(withArgLimit(SAFARI, run)).toEqual(plain);
  });
});

describe('해석 전체를 지나는 길 — 한도를 낮춘 흉내(512)로 작은 입력', () => {
  it('PGI 판 외곽선 축 평행 변이 많은 판의 옆면 구멍(wangs.ts) — 처음 만나는 벽', () => {
    // 위에서 아래로 따낸 홈 600개(x 0.5 · 1 · … · 300, 폭 0.25) — 오른쪽면 구멍(y 200)이 지나는 +x 벽이 601개
    const v: [number, number][] = [[0, 400]];
    for (let k = 1; k <= 600; k++) v.push([k * 0.5, 400], [k * 0.5, 100], [k * 0.5 + 0.25, 100], [k * 0.5 + 0.25, 400]);
    v.push([600, 400], [600, 0], [0, 0], [0, 400]);
    const ol = v.map(([x, y]) => `   <outline x="${x}" y="${y}" bulge="0" banding="0"/>`).join('\n');
    const pgi = `<?xml version="1.0" encoding="utf-8"?>
<pgi>
 <panel length="600" width="400" thickness="18" name="slots" quantity="1">
  <outlines>
${ol}
  </outlines>
  <hole x="550" y="200" z="9" diameter="8" depth="25" direction="x-" enable="1" order="1"/>
 </panel>
</pgi>
`;
    const run = (): string[] => parsePgi(pgi, { name: 'slots.pgi' }).warnings;
    const plain = run();
    expect(plain.some((w) => w.includes('옆면 구멍 좌표(x 550)가 면 위에 있지 않음 — x 600 면에서 뚫는 것으로 그림'))).toBe(true);
    expect(withArgLimit(LOW, run)).toEqual(plain);
  });

  it('MPR 판 없는 열린 윤곽의 띠(mpr.ts) — 윤곽 점 601개', () => {
    const els = Array.from({ length: 600 }, (_, i) => `$E${i + 1}\nKL\nX=${i + 1}\nY=${(i + 1) % 2 ? 5 : 0}\n`).join('\n');
    const mpr = `[H\nVERSION="4.0 Alpha"\n\n]1\n$E0\nKP\nX=0\nY=0\nZ=0\n\n${els}\n<188 \\Easyedge\\\nEA="1:0"\nEE="1:600"\nDK="2"\n\n!\n`;
    const run = (): [unknown, string[]] => {
      const p = parseMpr(mpr);
      const op = p.operations.find((o) => o.kind === 'edge') as { side?: number } | undefined;
      return [op?.side, p.warnings];
    };
    const plain = run();
    expect([1, -1]).toContain(plain[0]);
    expect(withArgLimit(LOW, run)).toEqual(plain);
  });
});

describe('붙잡기 표의 호 수(앱 측정 — tangent.ts·refine.ts)', () => {
  /** 반지름 10 사분원 n개(9개씩: 시작 xyz, 끝 xyz, 중심 x·y, 중심각) — 높이는 zOf */
  const quarters = (n: number, zOf: (k: number) => number): Float64Array => {
    const el = new Float64Array(n * 9);
    for (let k = 0; k < n; k++) {
      const z = zOf(k);
      el.set([10, 0, z, 0, 10, z, 0, 0, Math.PI / 2], k * 9);
    }
    return el;
  };
  const table = (paths: Map<string, Float64Array>, outlines?: Map<string, Float64Array>): PanelSnapTable =>
    ({ centers: new Float64Array(0), centerIds: [], paths, outlines }) as unknown as PanelSnapTable;

  it('윤곽 가공 길 하나에 호 7만 개 — panelArcs(Safari 흉내)', () => {
    const el = quarters(N_SAFARI, () => 0);
    expect(withArgLimit(SAFARI, () => panelArcs(table(new Map([['mpr-op-0#0', el]]))).length)).toBe(N_SAFARI);
  });

  it('같은 원 높이 7만 개 — panelWalls 벽 하나(Safari 흉내)', () => {
    const el = quarters(N_SAFARI, (k) => k / 1000);
    const walls = withArgLimit(SAFARI, () => panelWalls(table(new Map(), new Map([['m', el]])), 'm'));
    expect(walls.map((w) => [w.lo, w.hi, w.r])).toEqual([[0, (N_SAFARI - 1) / 1000, 10]]);
  });
});

// ── 정적 셈: 파일 크기 배열의 펼침 인자 0 ──
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const CALLEE = /(?:\.(?:push|unshift|splice|apply)|Math\.(?:max|min|hypot)|String\.fromCharCode|String\.fromCodePoint)\(/g;

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? tsFiles(join(dir, d.name)) : d.name.endsWith('.ts') ? [join(dir, d.name)] : [],
  );
}

/** 주석을 같은 길이 빈칸으로(줄 차례 그대로) */
function stripComments(text: string): string {
  const blank = (s: string): string => s.replace(/[^\n]/g, ' ');
  return text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[\s;{}])(\/\/[^\n]*)/g, (_, a: string, b: string) => a + blank(b));
}

/** 감시하는 부르기의 괄호 바로 안(중첩 0)에 펼침이 있는 줄 — `파일: 줄 글` */
function spreadSites(): string[] {
  const out = new Set<string>();
  for (const file of tsFiles(SRC)) {
    const raw = readFileSync(file, 'utf8');
    const text = stripComments(raw);
    const lines = raw.split('\n');
    const rel = relative(SRC, file).split('\\').join('/');
    for (const m of text.matchAll(CALLEE)) {
      let depth = 0;
      for (let i = m.index + m[0].length; i < text.length; i++) {
        const ch = text[i]!;
        if (ch === "'" || ch === '"' || ch === '`') {
          for (i++; i < text.length && text[i] !== ch; i++) if (text[i] === '\\') i++;
          continue;
        }
        if (ch === '(' || ch === '[' || ch === '{') depth++;
        else if (ch === ')' || ch === ']' || ch === '}') {
          if (depth === 0) break;
          depth--;
        } else if (depth === 0 && text.startsWith('...', i)) {
          const ln = text.slice(0, m.index).split('\n').length - 1;
          out.add(`${rel}: ${lines[ln]!.trim()}`);
          break;
        }
      }
    }
  }
  return [...out].sort();
}

/** 남겨 둔 펼침 자리 — 모두 고정 길이(파일이 크기를 정하지 않음). [파일, 줄 조각, 까닭] */
const FIXED: [string, string, string][] = [
  ['app/doc-late.ts', 'Math.hypot(...c.map((v, a) => m.points[t.move[b]!', '축 셋(나눈 원호의 반지름 — 574차)'],
  ['app/compare-frame.ts', 'Math.max(...all.max.map((m, a) =>', '축 셋(575차, 591차에 옮김)'],
  ['app/shape-setup.ts', 'Math.max(...all.min.map((v, a) =>', '축 셋(목표 모양이 소재 밖으로 나간 거리 — 591차)'],
  ['app/shape-ui.ts', 'out.push(...this.method(', '문단 셋 이하(견준 방법 — 591차)'],
  ['sim/target.ts', 'String.fromCharCode(...new Uint8Array(data, 0, 80))', 'STL 머리글 80바이트(591차)'],
  ['sim/target.ts', 'String.fromCharCode(...b.subarray(s, Math.min(i, s + 64)))', '글 STL의 수 하나, 64글자까지(591차)'],
  ['sim/sides.ts', 'ask.push(...along(a, u, v, w));', '점 하나의 좌표 셋(옆에서 깎는 물림이 든 부품 — 599차)'],
  ['sim/sides.ts', 'ask.push(...along(a, u, v, x + t));', '점 하나의 좌표 셋(599차)'],
  ['sim/sides.ts', 'fine.push(...along(a,', '점 하나의 좌표 셋(599차)'],
  ['sim/sides.ts', 'ask.push(...along(a, q.u[k]!, q.v[k]!, q.lo[k]!', '점 하나의 좌표 셋(599차)'],
  ['sim/sides.ts', '(ask.push(...along(a, q.u[k]!, q.v[k]!, w[k]!))', '점 하나의 좌표 셋(599차)'],
  ['app/compare-ui.ts', 'parts.push(...valueParts(', '값 여섯 이하(작업 좌표계·이송·회전수·보정·길이 번호·냉각 — 575차)'],
  ['compare.ts', 'Math.hypot(...[0, 1, 2].map((a) => u.ends[', '축 셋(기울인 평면에서 옆으로 간 거리 — 587차)'],
  ['app/compare-ui.ts', "'그리지 않거나 어림한 줄 가운데 한쪽에만 있는 줄:'), ...[this.lineList(0, a), this.lineList(1, b)]", '목록 둘 이하(두 프로그램 — 576차)'],
  ['app/compare-panel.ts', "어림해 읽은 줄 가운데 한쪽에만 있는 줄:'), ...[this.lineList(0, lines[0]), this.lineList(1, lines[1])]", '목록 둘 이하(두 파일 — 577차)'],
  ['panel-compare.ts', '{ length: Math.hypot(...u) * k', '축 셋(홈의 방향 — 577차)'],
  ['panel-compare.ts', 'Math.hypot(...f.at.map((v, x) => v - list[1][j]!.at[x]!))', '축 셋(면 안 자리 — 577차)'],
  ['panel-compare.ts', 'if (Math.hypot(...t) <= MOVE_NEAR + tol)', '축 셋(옮긴 만큼 — 577차)'],
  ['panel-compare.ts', 'if (Math.hypot(...t) > tol + f.slack + g.slack) move = t;', '축 셋(옮긴 만큼 — 577차)'],
  ['app/tangent.ts', 'const l = Math.hypot(...u);', '축 셋(나눈 원호의 반지름 — 575차)'],
  ['app/snap.ts', 'const grow = (1 + Math.hypot(...e.map(', '축 셋(나눈 원호의 끝 반지름 비 — 574차)'],
  ['app/refine.ts', 'if (Math.max(...ds) - Math.min(...ds)', '[lo, 가운데, hi] 셋'],
  ['emitter.ts', 'Math.min(...mags)', '축 셋 이하'],
  ['heidenhain.ts', 'Math.hypot(...q)', '축 셋(PLANE 방향 — 572차)'],
  ['gcode.ts', 'String.fromCharCode(...b.subarray(n0, Math.min(i, n0 + 64)))', '수 글자 64 이하'],
  ['gcode.ts', 'els.push(...arc)', 'pocketArc — 원호 조각 둘 이하'],
  ['gcode.ts', 'out.push(...slAt(e, k / n))', '점 하나 [u, v]'],
  ['mesh.ts', 'this.edges.push(...c[E[i]!]!, ...c[E[i + 1]!]!)', '상자 꼭짓점 둘'],
  ['mesh.ts', 'this.pos.push(...p0, ...p1)', '점 둘'],
  ['mesh.ts', 'this.nrm.push(...n, ...n)', '법선 둘'],
  ['mesh.ts', 'this.pos.push(...ring(c, k))', '고리 점 하나'],
  ['mesh.ts', 'this.edges.push(...ring(c, k), ...ring(c, k + 1))', '고리 점 둘'],
  ['mesh.ts', 'this.edges.push(...pts[i]!, ...pts[j]!, ...low[i]!, ...low[j]!)', '점 넷'],
  ['mesh.ts', 'this.edges.push(...pts[i]!, ...low[i]!)', '점 둘'],
  ['mpr.ts', 'outline.push(...at(cu + r * Math.cos(t), cv + r * Math.sin(t)), top)', '점 하나'],
  ['mpr.ts', 'elements.push(a[0], a[1], top, b[0], b[1], top, ...at(cu, cv), Math.PI / 2)', '중심 하나'],
  ['scene.ts', 'Math.max(...b.min.map(Math.abs), ...b.max.map(Math.abs))', '상자 두 꼭짓점'],
  ['siemens.ts', 'Math.max(1, ...raw.map(', '사슬 점 넷(CYCLE97 꼴)'],
  ['sim/runner.ts', 'transfer.push(t.positions.buffer, t.colors.buffer, ...(t.normals', '조각 하나의 버퍼 넷 이하'],
  ['sl.ts', 'nb.push(...nbb)', '상자 넷'],
  ['sl.ts', 'ring.push(...ringBound(src, idx, a, b, A, Bp, big))', 'RING_N(11)개'],
  ['text.ts', 'String.fromCharCode(...b.subarray(s, e))', '`e - s < 256` 갈래 안 — 256 글자 밑'],
  ['wangs.ts', 'elements.push(...fromPlane(face, s[0], s[1], n)', '점 둘(fromPlane)과 중심·중심각'],
];

describe('정적 셈 — 파일 크기 배열의 펼침 인자 0', () => {
  it('src의 펼침 인자 자리가 모두 고정 길이 허용 목록 안이고, 목록의 자리는 모두 아직 있다', () => {
    const sites = spreadSites();
    const known = (s: string): boolean => FIXED.some(([f, frag]) => s.startsWith(`${f}: `) && s.includes(frag));
    expect(sites.filter((s) => !known(s))).toEqual([]);
    const missing = FIXED.filter(([f, frag]) => !sites.some((s) => s.startsWith(`${f}: `) && s.includes(frag))).map(([f, frag]) => `${f}: ${frag}`);
    expect(missing).toEqual([]);
    expect(sites.length).toBe(FIXED.length);
  });
});
