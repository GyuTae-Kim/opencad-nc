/** 595차: 시험에 쓰는 3MF(zip 꾸러미)와 OBJ 쓰기 — 앱의 읽기와 따로 zlib과 글로 적는다 */
import { crc32, deflateRawSync } from 'node:zlib';
import type { Tri } from './stl-parts';

export interface Packed {
  name: string;
  data: string | Uint8Array;
  /** 압축하지 않고 담기 */
  store?: boolean;
  /** 크기와 CRC를 데이터 뒤에 적기 */
  later?: boolean;
  /** 크기와 자리를 zip64 칸에 적기 */
  wide?: boolean;
  /** 목록에 거짓으로 적을 것 */
  lie?: { flags?: number; method?: number; crc?: number; full?: number };
}

/** zip: 항목마다의 머리와 데이터, 목록, 끝 기록(주석까지) */
export function zip(list: readonly Packed[], { wide = false, note = '' } = {}): ArrayBuffer {
  const out: number[][] = [];
  let n = 0;
  const add = (b: Uint8Array | number[]): void => void (out.push(Array.from(b)), (n += b.length));
  const le = (v: number, k: number): number[] => Array.from({ length: k }, (_, i) => Math.floor(v / 2 ** (8 * i)) % 256);
  const FULL = 0xffffffff;
  const rows = list.map((e) => {
    const raw = typeof e.data === 'string' ? new TextEncoder().encode(e.data) : e.data;
    const data = e.store ? raw : deflateRawSync(raw);
    const name = new TextEncoder().encode(e.name);
    const at = n;
    const flags = e.lie?.flags ?? (e.later ? 8 : 0);
    const method = e.lie?.method ?? (e.store ? 0 : 8);
    const crc = e.lie?.crc ?? crc32(raw);
    const full = e.lie?.full ?? raw.length;
    add([...le(0x04034b50, 4), ...le(20, 2), ...le(flags, 2), ...le(method, 2), ...le(0, 4), ...(e.later ? le(0, 12) : [...le(crc, 4), ...le(data.length, 4), ...le(full, 4)]), ...le(name.length, 2), ...le(5, 2), ...name, 0x99, 0x99, 1, 0, 7]);
    add(data);
    if (e.later) add([...le(0x08074b50, 4), ...le(crc, 4), ...le(data.length, 4), ...le(full, 4)]);
    const extra = e.wide ? [...le(0x9999, 2), ...le(2, 2), 0, 0, ...le(1, 2), ...le(24, 2), ...le(full, 8), ...le(data.length, 8), ...le(at, 8)] : [];
    return [...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(flags, 2), ...le(method, 2), ...le(0, 4), ...le(crc, 4), ...le(e.wide ? FULL : data.length, 4), ...le(e.wide ? FULL : full, 4), ...le(name.length, 2), ...le(extra.length, 2), ...le(3, 2), ...le(0, 8), ...le(e.wide ? FULL : at, 4), ...name, ...extra, 1, 2, 3];
  });
  const at = n;
  rows.forEach(add);
  const size = n - at;
  if (wide) {
    const far = n;
    add([...le(0x06064b50, 4), ...le(44, 8), ...le(45, 2), ...le(45, 2), ...le(0, 8), ...le(rows.length, 8), ...le(rows.length, 8), ...le(size, 8), ...le(at, 8)]);
    add([...le(0x07064b50, 4), ...le(0, 4), ...le(far, 8), ...le(1, 4)]);
  }
  const tail = new TextEncoder().encode(note);
  add([...le(0x06054b50, 4), ...le(0, 4), ...le(wide ? 0xffff : rows.length, 2), ...le(wide ? 0xffff : rows.length, 2), ...le(wide ? FULL : size, 4), ...le(wide ? FULL : at, 4), ...le(tail.length, 2), ...tail]);
  return Uint8Array.from(out.flat()).buffer;
}

/** 꼭짓점 목록과 번호 셋씩 */
export function indexed(tris: readonly Tri[]): { xyz: number[][]; tri: number[][] } {
  const at = new Map<string, number>();
  const xyz: number[][] = [];
  const tri = tris.map((t) =>
    [0, 3, 6].map((k) => {
      const p = t.slice(k, k + 3);
      const id = p.join(' ');
      if (!at.has(id)) at.set(id, xyz.push(p) - 1);
      return at.get(id)!;
    }),
  );
  return { xyz, tri };
}

/** 3MF의 그물 물체 */
export function solid(id: number, tris: readonly Tri[], attrs = 'type="model"'): string {
  const { xyz, tri } = indexed(tris);
  return `<object id="${id}" ${attrs}><mesh><vertices>${xyz.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${tri.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh></object>`;
}

export const CORE = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
export const MODEL_REL = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel';

/** 3MF 모델 글: 물체들과 build의 item들 */
export const model = (objects: string, items: string, attrs = 'unit="millimeter"'): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<model ${attrs} xml:lang="en-US" xmlns="${CORE}"><metadata name="Title">a &gt; b</metadata><resources>${objects}</resources><build>${items}</build></model>`;

export const rels = (target = '/3D/3dmodel.model', type = MODEL_REL): Packed => ({
  name: '_rels/.rels',
  data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/Metadata/thumbnail.png" Id="rel1" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/><Relationship Target="${target}" Id="rel0" Type="${type}"/></Relationships>`,
});

/** 보통의 3MF 꾸러미 */
export const threemf = (text: string, how: Partial<Packed> = {}, more: readonly Packed[] = []): ArrayBuffer => zip([rels(), { name: '3D/3dmodel.model', data: text, ...how }, ...more]);

/** OBJ 글: quads면 이어진 삼각형 둘(a b c · a c d)을 네모로 묶는다 */
export function obj(tris: readonly Tri[], { quads = false, back = false, eol = '\n', corner = (v: number): string => String(v) } = {}): string {
  const { xyz, tri } = indexed(tris);
  const faces: number[][] = [];
  for (const [a, b, c] of tri as [number, number, number][]) {
    const was = faces[faces.length - 1];
    if (quads && was?.length === 3 && was[0] === a && was[2] === b) was.push(c);
    else faces.push([a, b, c]);
  }
  const lines = [...xyz.map((p) => `v ${p.join(' ')}`), ...faces.map((f) => `f ${f.map((v) => corner(back ? v - xyz.length : v + 1)).join(' ')}`)];
  return lines.join(eol) + eol;
}

export const bytes = (t: string): ArrayBuffer => new TextEncoder().encode(t).buffer as ArrayBuffer;

/** build의 한 줄: 물체 번호와 놓는 행렬 */
export const item = (id: number, m = '', more = ''): string => `<item objectid="${id}"${m && ` transform="${m}"`}${more}/>`;
