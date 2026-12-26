/** 627차: 여러 파일을 zip 하나로 묶는다(누르지 않고 담기만 한다 — NC 글은 작고, 어떤 기계의 PC에서도 풀린다). 이름은 UTF-8이다. CRC-32는 3MF 읽기(sim/threemf.ts)도 쓴다 */
let table: Uint32Array | null = null;
export function crc32(b: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
  });
  let c = -1;
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

export function zipOf(files: readonly { name: string; bytes: Uint8Array }[], at = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
  const day = ((Math.max(1980, at.getFullYear()) - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
  const list = files.map((f) => ({ name: enc.encode(f.name), bytes: f.bytes, crc: crc32(f.bytes) }));
  const size = list.reduce((n, f) => n + 76 + 2 * f.name.length + f.bytes.length, 22);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  let o = 0;
  /** 파일마다의 머리와 목록에 함께 드는 것 */
  const facts = (f: (typeof list)[number]): void => {
    v.setUint16(o, 20, true);
    v.setUint16(o + 2, 0x800, true);
    v.setUint16(o + 6, time, true);
    v.setUint16(o + 8, day, true);
    v.setUint32(o + 10, f.crc, true);
    v.setUint32(o + 14, f.bytes.length, true);
    v.setUint32(o + 18, f.bytes.length, true);
    v.setUint16(o + 22, f.name.length, true);
    o += 26;
  };
  const starts = list.map((f) => {
    const from = o;
    v.setUint32(o, 0x04034b50, true);
    o += 4;
    facts(f);
    out.set(f.name, o);
    out.set(f.bytes, o + f.name.length);
    o += f.name.length + f.bytes.length;
    return from;
  });
  const dir = o;
  list.forEach((f, k) => {
    v.setUint32(o, 0x02014b50, true);
    v.setUint16(o + 4, 20, true);
    o += 6;
    facts(f);
    v.setUint32(o + 10, starts[k]!, true);
    out.set(f.name, o + 14);
    o += 14 + f.name.length;
  });
  v.setUint32(o, 0x06054b50, true);
  v.setUint16(o + 8, list.length, true);
  v.setUint16(o + 10, list.length, true);
  v.setUint32(o + 12, o - dir, true);
  v.setUint32(o + 16, dir, true);
  return out;
}
