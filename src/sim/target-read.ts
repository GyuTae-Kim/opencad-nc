/**
 * 595차: 목표 모양 파일 읽기 — STL(target.ts readStl) · 3MF(threemf.ts) · OBJ. 이름이 아니라 내용으로 가르고, 무엇이든 target.ts의 Stl 꼴(번호 → 꼭짓점 셋)로 준다.
 *
 * OBJ: 줄마다 낱말. 줄 끝의 `\`는 다음 줄로 잇고, `#`으로 시작하는 낱말부터는 주석이다.
 *
 * | 줄 | 읽는 법 |
 * |---|---|
 * | `v x y z` 뒤의 수(w나 색) | 앞의 셋만 |
 * | `f` · `fo`의 `v` · `v/vt` · `v//vn` · `v/vt/vn` | 꼭짓점 번호만. 1부터, 음수면 그 줄까지의 꼭짓점에서 거꾸로(-1 = 마지막) |
 * | 네모와 여러 각 면(오목한 것도) | 면의 평면에서 귀 자르기로 나눈다(mesh.ts earClip). 어느 꼭짓점부터 적었든 같은 삼각형이 되게 가장 작은 꼭짓점에서 시작한다 |
 * | `o`(물체) | 면이 든 물체가 둘 이상이면 부품으로 본다. `g`(묶음)는 한 덩어리의 면을 나눠 적는 데도 쓰여 부품으로 보지 않는다 |
 * | `surf` | 자유 곡면은 읽지 않고 수를 준다 |
 * | 그 밖(`vt` · `vn` · `s` · `usemtl` · `mtllib` · `l` · `p` …) | 모양과 상관없다 |
 *
 * 일의 크기: 파일 바이트 수 + 여러 각 면마다 각 수의 제곱쯤. 기억은 꼭짓점마다 24바이트, 면의 각마다 4바이트, 삼각형마다 12바이트(늘릴 때는 두 배).
 */
import { earClip } from '../mesh';
import { Grow, NOT_TARGET, readStl, type Stl, type TargetPart } from './target';
import { read3mf } from './threemf';

const NO_FACES = 'OBJ 파일에 면이 없습니다';
/** 없는 꼭짓점(읽지 못한 삼각형으로 센다) */
const LOST = 0xffffffff;

export async function readTarget(data: ArrayBuffer): Promise<Stl> {
  const b = new Uint8Array(data);
  // zip의 첫 항목이나, 항목이 하나도 없는 zip
  if (b[0] === 0x50 && b[1] === 0x4b && ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6))) return read3mf(b);
  try {
    return readStl(data);
  } catch (e) {
    const obj = (e as Error).message === NOT_TARGET && !b.subarray(0, 4096).includes(0) && readObj(b);
    if (obj) return obj;
    throw e;
  }
}

/** 부품 하나만 */
export function onlyPart(stl: Stl, k: number): Stl {
  const p = stl.file?.parts[k];
  return p ? { ...stl, count: p.count, at: (i, out) => stl.at(i + p.start, out) } : stl;
}

/** 꼭짓점도 면도 없으면 null */
function readObj(b: Uint8Array): Stl | null {
  const xyz = new Grow(new Float64Array(1536));
  /** 면마다 각의 수와 꼭짓점 번호들 */
  const faces = new Grow(new Uint32Array(4096));
  const names: { name: string; at: number }[] = [];
  let [curves, bad] = [0, 0];
  const n = b.length;
  /** 이 줄의 낱말마다 처음과 끝 */
  const at: number[] = [];
  let used = 0;
  const text = (k: number): string => {
    let t = '';
    for (let i = at[k * 2]!; i < at[k * 2 + 1]!; i++) t += String.fromCharCode(b[i]!);
    return t;
  };
  /** 꼭짓점 번호: 빗금 앞까지 */
  const corner = (k: number): number => {
    let [i, v] = [at[k * 2]!, 0];
    const e = at[k * 2 + 1]!;
    const back = b[i] === 45;
    if (back) i++;
    const s = i;
    for (; i < e && b[i] !== 47; i++) {
      const d = b[i]! - 48;
      if (d < 0 || d > 9) return LOST;
      v = v * 10 + d;
    }
    v = back ? xyz.n / 3 - v : v - 1;
    return i > s && v >= 0 && v < LOST && !(back && v * 3 >= xyz.n) ? v : LOST;
  };
  const isEnd = (i: number): boolean => b[i] === 10 || b[i] === 13 || i >= n;
  for (let i = 0; i < n; ) {
    used = 0;
    let note = false;
    for (;;) {
      while (i < n && b[i]! <= 32 && !isEnd(i)) i++;
      if (isEnd(i)) break;
      const s = i;
      while (i < n && b[i]! > 32) i++;
      let e = i;
      note ||= b[s] === 35;
      // 줄 끝의 \ (뒤의 빈칸은 봐준다)
      if (b[e - 1] === 92 && !note) {
        let j = i;
        while (j < n && b[j]! <= 32 && !isEnd(j)) j++;
        if (isEnd(j)) {
          e--;
          i = j + (b[j] === 13 && b[j + 1] === 10 ? 2 : 1);
        }
      }
      if (note || e === s) continue;
      at[used * 2] = s;
      at[used * 2 + 1] = e;
      used++;
    }
    i++;
    if (!used) continue;
    const [s, len] = [at[0]!, at[1]! - at[0]!];
    if (len === 1 && b[s] === 118) for (let k = 1; k < 4; k++) xyz.push(k < used ? Number(text(k)) : NaN);
    else if (b[s] === 102 && (len === 1 || (len === 2 && b[s + 1] === 111))) {
      if (used < 4) {
        bad++;
        continue;
      }
      faces.push(used - 1);
      for (let k = 1; k < used; k++) faces.push(corner(k));
    } else if (len === 1 && b[s] === 111) names.push({ name: new TextDecoder().decode(b.subarray(at[2] ?? 0, used > 1 ? at[used * 2 - 1]! : 0)), at: faces.n });
    else if (len === 4 && text(0) === 'surf') curves++;
  }
  if (!faces.n) {
    if (xyz.n || curves) throw new Error(NO_FACES);
    return null;
  }

  // 적힌 꼭짓점까지만: 없는 번호는 수가 아니게
  const p = xyz.a.subarray(0, xyz.n);
  const tri = new Grow(new Uint32Array(faces.n * 2));
  const parts: TargetPart[] = [];
  let o = 0;
  let from = 0;
  let name = '';
  const closePart = (): void => {
    if (tri.n / 3 > from) parts.push({ name, start: from, count: tri.n / 3 - from });
    from = tri.n / 3;
  };
  for (let f = 0; f < faces.n; f += faces.a[f]! + 1) {
    for (; o < names.length && names[o]!.at <= f; o++) {
      closePart();
      name = names[o]!.name;
    }
    const c = faces.a.subarray(f + 1, f + 1 + faces.a[f]!);
    if (c.length === 3) for (const v of c) tri.push(v);
    else bad += polygon(p, xyz.n, c, tri);
  }
  closePart();
  return {
    count: tri.n / 3,
    at: (i, out) => {
      // -0은 0으로(같은 꼭짓점은 같은 비트로). 없는 꼭짓점은 수가 아니다
      for (let k = 0; k < 9; k++) out[k] = p[tri.a[i * 3 + ((k / 3) | 0)]! * 3 + (k % 3)]! + 0;
    },
    text: true,
    cut: false,
    bad,
    own: null,
    file: { kind: 'obj', unit: null, parts: parts.length > 1 ? parts : [], lost: 0, spare: 0, curves, unread: [] },
  };
}

/** 여러 각 면을 삼각형으로. 돌려주는 것 = 나누지 못한 삼각형 수 */
function polygon(p: Float64Array, end: number, face: Uint32Array, out: Grow<Uint32Array>): number {
  const at = (v: number, a: number): number => p[v * 3 + a]!;
  if (face.some((v) => v * 3 >= end || !Number.isFinite(at(v, 0) + at(v, 1) + at(v, 2)))) return face.length - 2;
  const same = (u: number, v: number): boolean => u === v || (at(u, 0) === at(v, 0) && at(u, 1) === at(v, 1) && at(u, 2) === at(v, 2));
  let c = Array.from(face).filter((v, k, l) => !same(v, l[(k + 1) % l.length]!));
  if (c.length < 3) return 0;
  // 어디서부터 적었든 같게: 좌표가 가장 작은 꼭짓점부터
  const least = c.reduce((m, v, k) => {
    const d = at(v, 0) - at(c[m]!, 0) || at(v, 1) - at(c[m]!, 1) || at(v, 2) - at(c[m]!, 2);
    return d < 0 ? k : m;
  }, 0);
  c = [...c.slice(least), ...c.slice(0, least)];
  // 면의 법선에서 가장 큰 축을 버린다(기운 면도 일직선과 볼록함은 그대로다)
  const nor = [0, 1, 2].map((a) => {
    const [u, w] = [(a + 1) % 3, (a + 2) % 3];
    return c.reduce((s, v, k) => {
      const q = c[(k + 1) % c.length]!;
      return s + (at(v, u) - at(c[0]!, u)) * (at(q, w) - at(c[0]!, w)) - (at(q, u) - at(c[0]!, u)) * (at(v, w) - at(c[0]!, w));
    }, 0);
  });
  const drop = [2, 0, 1].reduce((m, a) => (Math.abs(nor[a]!) > Math.abs(nor[m]!) ? a : m), 2);
  if (!nor[drop]) return 0;
  const [u, w] = nor[drop]! > 0 ? [(drop + 1) % 3, (drop + 2) % 3] : [(drop + 2) % 3, (drop + 1) % 3];
  // 크기를 1쯤으로: 일직선으로 볼 만큼이 단위(m로 적은 작은 부품)에 달리지 않게
  const f = 2 ** -Math.ceil(Math.log2(c.reduce((m, v) => Math.max(m, Math.abs(at(v, u) - at(c[0]!, u)), Math.abs(at(v, w) - at(c[0]!, w))), 0)));
  const cut = earClip(c.map((v) => [(at(v, u) - at(c[0]!, u)) * f, (at(v, w) - at(c[0]!, w)) * f] as const));
  for (const k of cut) out.push(c[k]!);
  return c.length - 2 - cut.length / 3;
}
