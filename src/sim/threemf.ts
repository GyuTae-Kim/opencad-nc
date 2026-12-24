/**
 * 595차: 목표 모양으로 쓰는 3MF 읽기(순수 셈 — 워커와 시험이 쓴다). zip 꾸러미에서 `_rels/.rels`가 가리키는 모델을 풀어 삼각형으로 준다.
 *
 * zip: 끝의 목록(central directory)만 믿는다 — 크기를 데이터 뒤에 적은 항목(data descriptor)도 목록에는 크기가 있다. 저장만 한 것(0)과 deflate(8)만 풀고(3MF Core 명세가 허락하는 둘),
 * 푼 크기와 CRC-32가 목록과 다르면 망가진 파일이다. zip64의 크기와 자리도 읽는다.
 * 모델: 요소마다 객체를 만들지 않고 바이트를 한 번 훑는다(꼭짓점과 삼각형이 요소의 거의 모두다). 뿌리와 앞말(prefix)이 같은 요소만 이 명세의 것이다 — 확장의 요소에도 vertex · triangle이라는 이름이 있다.
 *
 * | 꼴 | 하는 일 |
 * |---|---|
 * | build의 item이 여럿 | 모두 파일에 놓인 자리 그대로 하나의 목표로. 부품마다의 구간(parts)을 주어 하나만 고를 수 있다 |
 * | item 하나가 구성 요소만 여럿인 물체 | 구성 요소를 부품으로 본다(내려가며) |
 * | 구성 요소의 변환 | 구성 요소의 것을 먼저, 바깥 것을 나중에. 행 벡터에 곱하는 꼴이라 이동이 마지막 행이다 |
 * | 뒤집는 변환(행렬식 < 0) | 삼각형의 두 꼭짓점을 바꿔 바깥 방향을 지킨다 |
 * | support · solidsupport · other | 부품이 아니라 뺀다(수를 준다) |
 * | build에 없는 물체 | 쓰지 않는다 |
 * | 다른 모델 파일에 든 물체(production 확장의 path) | 그 파일을 읽는다. 단위가 다르면 뿌리의 단위로 바꾼다 |
 * | 없는 물체를 가리킴 · 저를 품음 · 변환이 수 열둘이 아님 · 그물도 구성 요소도 없음 | 빼고 수를 준다(lost) |
 * | 모양을 바꾸는 확장이 꼭 필요하다고 적힘 | 이름을 준다(unread) — 그 모양은 빠졌다 |
 *
 * 일의 크기: 푼 바이트 수 + 놓인 물체 수. 기억은 푼 모델 글, 꼭짓점마다 24바이트, 삼각형마다 12바이트, 놓인 물체마다 96바이트(같은 물체를 여러 번 놓아도 삼각형은 한 벌).
 */
import { composeAffine, type Affine } from '../affine';
import { decodeXmlEntities } from '../xml';
import { Grow, type Stl, type TargetPart, type TargetUnit } from './target';

const CUT = '3MF 파일이 끝맺지 않았습니다. 다시 저장하거나 다시 받으십시오';
const BROKEN = '3MF 파일 안의 모델이 망가졌습니다. 다시 저장하십시오';
const LOCKED = '3MF 파일이 암호로 잠겨 있습니다. 암호 없이 저장한 파일을 고르십시오';
const NO_MODEL = '압축 파일 안에 3MF 모델이 없습니다';
const PACKED = '3MF 파일이 이 앱에서 풀 수 없는 방식으로 압축돼 있습니다';
const NO_INFLATE = '이 브라우저는 압축한 3MF를 풀 수 없습니다. STL로 저장하거나 브라우저를 최신판으로 올리십시오';
const EMPTY = '3MF 파일에 놓인 부품이 없습니다';
const OTHER = '3MF 파일의 모양이 이 앱이 읽지 않는 확장으로만 적혀 있습니다. STL로 저장한 파일을 고르십시오';

// ───────────────────────── zip ─────────────────────────

interface Entry {
  flags: number;
  method: number;
  crc: number;
  /** 압축한 크기와 푼 크기, 머리의 자리 */
  size: number;
  full: number;
  at: number;
}

/** 꾸러미의 이름은 대소문자를 가리지 않는다 */
const partKey = (name: string): string => name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();

function zipList(b: Uint8Array): Map<string, Entry> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u64 = (o: number): number => v.getUint32(o, true) + v.getUint32(o + 4, true) * 2 ** 32;
  let end = b.length - 22;
  const least = Math.max(0, end - 0xffff);
  while (end >= least && !(v.getUint32(end, true) === 0x06054b50 && end + 22 + v.getUint16(end + 20, true) <= b.length)) end--;
  if (end < least) throw new Error(CUT);
  let count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if ((count === 0xffff || at === 0xffffffff) && end >= 20 && v.getUint32(end - 20, true) === 0x07064b50) {
    const far = u64(end - 12);
    if (far + 56 > b.length || v.getUint32(far, true) !== 0x06064b50) throw new Error(CUT);
    count = u64(far + 32);
    at = u64(far + 48);
  }
  const out = new Map<string, Entry>();
  const text = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (at + 46 > end || v.getUint32(at, true) !== 0x02014b50) throw new Error(CUT);
    const [name, extra, note] = [v.getUint16(at + 28, true), v.getUint16(at + 30, true), v.getUint16(at + 32, true)];
    const e: Entry = { flags: v.getUint16(at + 8, true), method: v.getUint16(at + 10, true), crc: v.getUint32(at + 16, true), size: v.getUint32(at + 20, true), full: v.getUint32(at + 24, true), at: v.getUint32(at + 42, true) };
    const x0 = at + 46 + name;
    if (x0 + extra + note > end) throw new Error(CUT);
    for (let x = x0; x + 4 <= x0 + extra; x += 4 + v.getUint16(x + 2, true)) {
      if (v.getUint16(x, true) !== 1) continue;
      // 목록의 칸이 꽉 찬 값만 차례로 적혀 있다
      let o = x + 4;
      for (const f of ['full', 'size', 'at'] as const) if (e[f] === 0xffffffff && o + 8 <= x0 + extra) [e[f], o] = [u64(o), o + 8];
    }
    const id = partKey(text.decode(b.subarray(at + 46, x0)));
    if (!out.has(id)) out.set(id, e);
    at = x0 + extra + note;
  }
  return out;
}

let table: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });
  let c = -1;
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** 항목 하나를 푼다 */
async function unpack(b: Uint8Array, e: Entry): Promise<Uint8Array> {
  if (e.flags & 1 || e.method === 99) throw new Error(LOCKED);
  if (e.method !== 0 && e.method !== 8) throw new Error(PACKED);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (e.at + 30 > b.length || v.getUint32(e.at, true) !== 0x04034b50) throw new Error(CUT);
  let p = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
  const end = p + e.size;
  if (end > b.length) throw new Error(CUT);
  // deflate는 1,032배까지만 줄인다. 그보다 크게 적었으면 기억부터 잡지 않는다
  if (e.method ? e.full > e.size * 1032 : e.full !== e.size) throw new Error(BROKEN);
  let out: Uint8Array;
  if (!e.method) out = b.subarray(p, end);
  else {
    if (typeof DecompressionStream === 'undefined') throw new Error(NO_INFLATE);
    let inflate: DecompressionStream;
    try {
      inflate = new DecompressionStream('deflate-raw');
    } catch {
      throw new Error(NO_INFLATE);
    }
    out = new Uint8Array(e.full);
    // 조금씩 넣는다: 한꺼번에 넣으면 푼 것이 모두 줄에 쌓여 기억을 두 벌 쓴다
    const src = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull: (c) => {
        if (p >= end) return c.close();
        c.enqueue(b.slice(p, (p = Math.min(end, p + 65536))));
      },
    });
    const from = src.pipeThrough(inflate).getReader();
    let n = 0;
    for (;;) {
      const r = await from.read().catch(() => null);
      if (!r || (r.done ? n !== e.full : n + r.value.length > e.full)) {
        void from.cancel().catch(() => {});
        throw new Error(BROKEN);
      }
      if (r.done) break;
      out.set(r.value, n);
      n += r.value.length;
    }
  }
  if (crc32(out) !== e.crc) throw new Error(BROKEN);
  // 명세는 UTF-8이지만 앞머리에 UTF-16이라 적힌 것은 바꿔 읽는다
  const wide = out[0] === 0xff && out[1] === 0xfe ? 'utf-16le' : out[0] === 0xfe && out[1] === 0xff ? 'utf-16be' : null;
  return wide ? new TextEncoder().encode(new TextDecoder(wide).decode(out)) : out;
}

// ───────────────────────── XML ─────────────────────────

/** 바이트를 훑어 태그마다 부른다. attr = 그 태그의 속성(앞말이 있으면 앞말까지 적은 이름, 없으면 null). 끝까지 맞물려 닫히지 않으면 던진다 */
function scanXml(b: Uint8Array, open: (name: string, attr: (key: string) => string | null, keys: () => string[]) => void, close: (name: string) => void): void {
  const n = b.length;
  const stack: string[] = [];
  const find = (s: string, from: number): number => {
    const c = s.charCodeAt(0);
    for (let i = b.indexOf(c, from); i >= 0; i = b.indexOf(c, i + 1)) {
      let k = 1;
      while (k < s.length && b[i + k] === s.charCodeAt(k)) k++;
      if (k === s.length) return i;
    }
    throw new Error(BROKEN);
  };
  const text = (s: number, e: number): string => {
    let t = '';
    for (let i = s; i < e; i++) t += String.fromCharCode(b[i]!);
    return t;
  };
  /** 속성마다 이름의 처음 · 끝, 값의 처음 · 끝 */
  const at: number[] = [];
  let used = 0;
  const key = (k: number): string => text(at[k]!, at[k + 1]!);
  const attr = (want: string): string | null => {
    for (let k = 0; k < used; k += 4) if (at[k + 1]! - at[k]! === want.length && key(k) === want) return text(at[k + 2]!, at[k + 3]!);
    return null;
  };
  const keys = (): string[] => Array.from({ length: used / 4 }, (_, k) => key(k * 4));
  const word = (i: number): boolean => i < n && b[i]! > 32 && b[i] !== 47 && b[i] !== 62 && b[i] !== 61;
  let i = 0;
  let root = false;
  for (;;) {
    i = b.indexOf(60, i);
    if (i < 0) break;
    i++;
    if (b[i] === 33) {
      // 주석 · CDATA · 그 밖의 선언
      if (b[i + 1] === 45) i = find('-->', i + 3) + 3;
      else if (b[i + 1] === 91) i = find(']]>', i) + 3;
      else for (let deep = 0; ; i++) {
        if (i >= n) throw new Error(BROKEN);
        if (b[i] === 91) deep++;
        else if (b[i] === 93) deep--;
        else if (b[i] === 62 && deep <= 0) break;
      }
      continue;
    }
    if (b[i] === 63) {
      i = find('?>', i) + 2;
      continue;
    }
    const shut = b[i] === 47;
    if (shut) i++;
    const s = i;
    while (word(i)) i++;
    const name = text(s, i);
    if (shut) {
      i = find('>', i) + 1;
      if (stack.pop() !== name) throw new Error(BROKEN);
      close(name);
      continue;
    }
    if (!name || (root && !stack.length)) throw new Error(BROKEN);
    root = true;
    used = 0;
    let empty = false;
    for (;;) {
      while (i < n && b[i]! <= 32) i++;
      if (b[i] === 47 && b[i + 1] === 62) empty = true;
      if (empty || b[i] === 62) break;
      const k = i;
      while (word(i)) i++;
      const e = i;
      while (i < n && b[i]! <= 32) i++;
      const eq = b[i] === 61;
      if (eq) i++;
      while (i < n && b[i]! <= 32) i++;
      const q = b[i];
      if (e === k || !eq || (q !== 34 && q !== 39)) throw new Error(BROKEN);
      const v = i + 1;
      i = b.indexOf(q, v);
      if (i < 0) throw new Error(BROKEN);
      at[used++] = k;
      at[used++] = e;
      at[used++] = v;
      at[used++] = i++;
    }
    i += empty ? 2 : 1;
    open(name, attr, keys);
    if (empty) close(name);
    else stack.push(name);
  }
  if (!root || stack.length) throw new Error(BROKEN);
}

// ───────────────────────── 모델 ─────────────────────────

interface Mesh {
  xyz: Float64Array;
  tri: Uint32Array;
  n: number;
  /** 좌표의 절댓값 가운데 가장 큰 것 */
  far: number;
}
/** item이나 component 하나 */
interface Ref {
  id: string;
  /** 다른 모델 파일(production 확장), 없으면 같은 파일 */
  path: string | null;
  /** 변환(적지 않았으면 그대로), 읽지 못했으면 null */
  m: Affine | null;
  name: string;
}
interface Thing {
  type: string;
  name: string;
  mesh: Mesh | null;
  kids: Ref[];
}
interface Model {
  unit: TargetUnit;
  things: Map<string, Thing>;
  items: Ref[];
}

const UNITS: Readonly<Record<string, TargetUnit>> = { micron: 'micron', millimeter: 'mm', centimeter: 'cm', inch: 'inch', foot: 'ft', meter: 'm' };
/** 모양을 바꾸지 않는 확장: 재질 · 다른 파일의 물체(읽는다) · 삼각형 묶음 */
const HARMLESS: readonly string[] = ['material', 'production', 'trianglesets'];
/** XML의 수: 빈 글은 수가 아니다 */
const num = (t: string | null): number => (t === null || !/\S/.test(t) ? NaN : Number(t));
const words = (t: string | null): string[] => (t ?? '').split(/\s+/).filter(Boolean);
const label = (t: string | null): string => (t === null ? '' : decodeXmlEntities(new TextDecoder().decode(Uint8Array.from(t, (c) => c.charCodeAt(0)))).trim());

const ID: Affine = Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
/** 적힌 수 열둘(m00 m01 m02 m10 … m32, 행 벡터에 곱함) → 열 벡터에 곱하는 affine.ts의 꼴 */
function transformOf(t: string | null): Affine | null {
  if (t === null) return ID;
  const v = words(t).map(Number);
  if (v.length !== 12 || !v.every(Number.isFinite)) return null;
  return Float64Array.from([v[0]!, v[3]!, v[6]!, v[1]!, v[4]!, v[7]!, v[2]!, v[5]!, v[8]!, v[9]!, v[10]!, v[11]!]);
}
const det = (m: Affine): number => m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);

function readModel(b: Uint8Array, unread: Set<string>): Model {
  const out: Model = { unit: 'mm', things: new Map(), items: [] };
  /** 뿌리의 앞말(「m:」 꼴, 없으면 빈 글) */
  let pre: string | null = null;
  let core: string | null = null;
  let deep = 0;
  /** 이 깊이의 요소 안은 다른 이름 공간이다(0 = 아님) */
  let away = 0;
  let thing: Thing | null = null;
  let mesh: { xyz: Grow<Float64Array>; tri: Grow<Uint32Array> } | null = null;
  scanXml(
    b,
    (name, attr, keys) => {
      deep++;
      if (pre === null) {
        const k = name.indexOf(':') + 1;
        if (name.slice(k) !== 'model') throw new Error(NO_MODEL);
        pre = name.slice(0, k);
        core = attr(k ? `xmlns:${name.slice(0, k - 1)}` : 'xmlns');
        const unit = attr('unit');
        if (unit !== null) out.unit = UNITS[unit.trim()] ?? 'mm';
        for (const x of words(attr('requiredextensions'))) {
          const space = attr(`xmlns:${x}`) ?? x;
          const kind = space.split('/3dmanufacturing/')[1]?.split('/')[0] ?? space;
          if (!HARMLESS.includes(kind)) unread.add(kind);
        }
        return;
      }
      if (away) return;
      if (name.endsWith('beamlattice')) unread.add('beamlattice');
      if (!name.startsWith(pre)) return;
      const space = attr(pre ? `xmlns:${pre.slice(0, -1)}` : 'xmlns');
      if (space !== null && space !== core) {
        away = deep;
        return;
      }
      const ref = (): Ref => {
        const far = keys().find((k) => k.endsWith(':path'));
        return { id: (attr('objectid') ?? '').trim(), path: far ? label(attr(far)) : null, m: transformOf(attr('transform')), name: label(attr('partnumber')) };
      };
      switch (name.slice(pre.length)) {
        case 'vertex':
          if (mesh) for (const a of ['x', 'y', 'z']) mesh.xyz.push(num(attr(a)));
          break;
        case 'triangle':
          if (mesh)
            for (const a of ['v1', 'v2', 'v3']) {
              const v = num(attr(a));
              // 없는 꼭짓점은 읽지 못한 삼각형으로 센다(target.ts lookStl)
              mesh.tri.push(Number.isInteger(v) && v >= 0 && v < 0xffffffff ? v : 0xffffffff);
            }
          break;
        case 'object': {
          const id = (attr('id') ?? '').trim();
          thing = { type: (attr('type') ?? 'model').trim(), name: label(attr('name')) || label(attr('partnumber')), mesh: null, kids: [] };
          if (!out.things.has(id)) out.things.set(id, thing);
          break;
        }
        case 'mesh':
          if (thing) mesh = { xyz: new Grow(new Float64Array(1536)), tri: new Grow(new Uint32Array(1536)) };
          break;
        case 'component':
          thing?.kids.push(ref());
          break;
        case 'item':
          out.items.push(ref());
      }
    },
    (name) => {
      if (away) {
        if (deep === away) away = 0;
      } else if (name === `${pre}mesh` && mesh && thing) {
        const xyz = mesh.xyz.a.slice(0, mesh.xyz.n);
        thing.mesh = { xyz, tri: mesh.tri.a.slice(0, mesh.tri.n), n: mesh.tri.n / 3, far: xyz.reduce((a, v) => (Math.abs(v) > a ? Math.abs(v) : a), 0) };
        mesh = null;
      } else if (name === `${pre}object`) thing = null;
      deep--;
    },
  );
  return out;
}

/** 꾸러미가 가리키는 모델. 가리키는 것이 없거나 그 파일이 없으면, 모델이 하나뿐일 때만 그것 */
async function rootOf(b: Uint8Array, list: ReadonlyMap<string, Entry>): Promise<string> {
  const rels = list.get('_rels/.rels');
  let want = '';
  if (rels)
    scanXml(
      await unpack(b, rels),
      (_, attr) => {
        if (!want && attr('Type')?.trim().endsWith('/3dmanufacturing/2013/01/3dmodel')) want = partKey(label(attr('Target')));
      },
      () => {},
    );
  if (list.has(want)) return want;
  const all = [...list.keys()].filter((n) => n.endsWith('.model'));
  if (all.length !== 1) throw new Error(NO_MODEL);
  return all[0]!;
}

/** 놓인 물체 하나: 삼각형의 구간 [start, start + mesh.n) */
interface Placed {
  mesh: Mesh;
  start: number;
}

export async function read3mf(b: Uint8Array): Promise<Stl> {
  const list = zipList(b);
  const unread = new Set<string>();
  const root = await rootOf(b, list);
  const models = new Map<string, Model | null>();
  const load = async (path: string): Promise<void> => {
    const e = list.get(path);
    models.set(path, e ? readModel(await unpack(b, e), unread) : null);
  };
  await load(root);
  const top = models.get(root)!;
  // 다른 파일에 든 물체: 읽은 파일이 또 가리킬 수 있다(명세는 뿌리에서만 허락한다)
  const far = (m: Model): string[] => [...m.items, ...[...m.things.values()].flatMap((t) => t.kids)].flatMap((r) => (r.path === null ? [] : [partKey(r.path)]));
  for (const todo = far(top); todo.length; ) {
    const path = todo.pop()!;
    if (models.has(path)) continue;
    await load(path);
    const m = models.get(path);
    if (m) for (const next of far(m)) todo.push(next);
  }

  let [count, lost, spare] = [0, 0, 0];
  const find = (r: Ref, home: string): [Thing | undefined, string] => {
    const path = r.path === null ? home : partKey(r.path);
    return [models.get(path)?.things.get(r.id), path];
  };
  // 놓인 물체를 먼저 센다(물체마다 한 번): 겹겹이 품은 물체는 파일이 작아도 수가 곱으로 는다. 담을 수 없으면 여기서 메모리 부족으로 던진다
  const sizes = new Map<Thing, number>();
  const size = (r: Ref, home: string): number => {
    const [thing, path] = find(r, home);
    if (!thing) return 1;
    const known = sizes.get(thing);
    if (known !== undefined) return known;
    sizes.set(thing, 1);
    const n = thing.kids.reduce((s, k) => s + size(k, path), 1);
    sizes.set(thing, n);
    return n;
  };
  /** 놓인 물체마다의 변환 */
  const m12 = new Float64Array(12 * top.items.reduce((s, r) => s + size(r, root), 0));
  const placed: Placed[] = [];
  const PER: Record<TargetUnit, number> = { micron: 1, mm: 1e3, cm: 1e4, inch: 25_400, ft: 304_800, m: 1e6 };
  const put = (r: Ref, home: string, outer: Affine, up: readonly Thing[]): void => {
    const [thing, path] = find(r, home);
    if (!thing || !r.m || up.includes(thing)) return void lost++;
    if (thing.type !== 'model' && thing.type !== 'surface') return void spare++;
    // 그물도 구성 요소도 없으면 이 앱이 모르는 확장으로 적은 모양이다
    if (!thing.mesh && !thing.kids.length) return void lost++;
    let m = composeAffine(outer, r.m);
    // 물체는 제 파일의 단위로 적혀 있고, 변환은 가리킨 파일의 단위다
    const f = PER[models.get(path)!.unit] / PER[models.get(home)!.unit];
    if (f !== 1) m = m.map((v, k) => (k < 9 ? v * f : v));
    if (thing.mesh?.n) {
      m12.set(m, 12 * placed.length);
      placed.push({ mesh: thing.mesh, start: count });
      count += thing.mesh.n;
    }
    for (const k of thing.kids) put(k, path, m, [...up, thing]);
  };
  // 부품: 놓인 것이 하나뿐이고 구성 요소만 여럿이면 그 안에서 고른다
  let level: { refs: readonly Ref[]; home: string; m: Affine; up: Thing[] } = { refs: top.items, home: root, m: ID, up: [] };
  for (;;) {
    const [r] = level.refs;
    if (level.refs.length !== 1 || !r!.m) break;
    const [thing, path] = find(r!, level.home);
    if (!thing || thing.type !== 'model' || thing.mesh?.n || !thing.kids.length || level.up.includes(thing) || models.get(path)!.unit !== models.get(level.home)!.unit) break;
    level = { refs: thing.kids, home: path, m: composeAffine(level.m, r!.m), up: [...level.up, thing] };
  }
  const parts: TargetPart[] = [];
  for (const r of level.refs) {
    const start = count;
    put(r, level.home, level.m, level.up);
    if (count > start) parts.push({ name: r.name || find(r, level.home)[0]!.name, start, count: count - start });
  }
  if (!count) throw new Error(unread.size ? OTHER : lost ? BROKEN : EMPTY);

  // 한 덩어리의 면이 변환이 다른 물체들에 나뉘어 있어도 맞닿은 꼭짓점이 같은 수가 되게, 셈의 끝자리(크기의 1조분의 1)를 자른다
  const reach = placed.reduce((a, p, k) => Math.max(a, m12.subarray(k * 12, k * 12 + 9).reduce((s, v) => s + Math.abs(v), 0) * p.mesh.far + Math.abs(m12[k * 12 + 9]!) + Math.abs(m12[k * 12 + 10]!) + Math.abs(m12[k * 12 + 11]!)), 0);
  const step = 2 ** (Math.ceil(Math.log2(reach || 1)) - 40);
  const turned = placed.map((_, k) => det(m12.subarray(k * 12, k * 12 + 12)) < 0);
  let k = 0;
  return {
    count,
    at: (i, out) => {
      if (i < placed[k]!.start || i >= placed[k]!.start + placed[k]!.mesh.n) {
        // 대개 바로 다음 물체다
        if (k + 1 < placed.length && i === placed[k + 1]!.start) k++;
        else {
          let [lo, hi] = [0, placed.length - 1];
          while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (placed[mid]!.start <= i) lo = mid;
            else hi = mid - 1;
          }
          k = lo;
        }
      }
      const { mesh, start } = placed[k]!;
      const o = k * 12;
      for (let c = 0; c < 3; c++) {
        const v = mesh.tri[(i - start) * 3 + c]! * 3;
        const [x, y, z] = [mesh.xyz[v]!, mesh.xyz[v + 1]!, mesh.xyz[v + 2]!];
        const q = (c && turned[k] ? 3 - c : c) * 3;
        for (let a = 0; a < 3; a++) out[q + a] = Math.round((m12[o + a * 3]! * x + m12[o + a * 3 + 1]! * y + m12[o + a * 3 + 2]! * z + m12[o + 9 + a]!) / step) * step + 0;
      }
    },
    text: true,
    cut: false,
    bad: 0,
    own: null,
    file: { kind: '3mf', unit: top.unit, parts: parts.length > 1 ? parts : [], lost, spare, curves: 0, unread: [...unread] },
  };
}
