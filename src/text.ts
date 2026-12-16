/**
 * NC 원본 글을 바이트 그대로 다룬다: 줄 나누기(LF·CRLF·CR), 줄 글 꺼내기, 글자 인코딩 추정.
 * 수십 MB 파일도 한 덩어리 문자열로 바꾸지 않고 줄 시작 위치만 둔다(줄 글은 필요할 때 꺼낸다).
 * DOM에 기대지 않는다(워커에서도 돈다).
 */

/** 원본 글: 바이트와 줄 시작 위치 */
export interface NcSource {
  bytes: Uint8Array;
  /** 줄 i의 시작 바이트 위치. 길이 lineCount+1이고 마지막 값은 끝 위치 */
  lineStart: Uint32Array;
  lineCount: number;
  /** 줄 글을 꺼낼 때 쓸 인코딩(guessEncoding — UTF-8로 맞지 않으면 EUC-KR·Shift_JIS를 보수적으로 가리고, 아니면 windows-1252) */
  encoding: 'utf-8' | 'windows-1252' | 'euc-kr' | 'shift_jis';
}

const enc = new TextEncoder();

/** 문자열·바이트를 받아 원본 글로 만든다 */
export function makeSource(input: Uint8Array | ArrayBuffer | string): NcSource {
  const bytes = typeof input === 'string' ? enc.encode(input) : input instanceof Uint8Array ? input : new Uint8Array(input);
  const lineStart = splitLines(bytes);
  return { bytes, lineStart, lineCount: lineStart.length - 1, encoding: guessEncoding(bytes) };
}

/**
 * 줄 시작 위치. LF가 하나라도 있으면 LF로 나누고(줄 끝 CR은 꺼낼 때 뺀다), LF 없이 CR만 있으면 CR로 나눈다.
 * 돌려주는 배열의 길이는 줄 수 + 1(마지막은 바이트 길이).
 */
export function splitLines(bytes: Uint8Array): Uint32Array {
  let sep = 10;
  if (bytes.indexOf(10) < 0 && bytes.indexOf(13) >= 0) sep = 13;
  let n = 0;
  for (let i = bytes.indexOf(sep); i >= 0; i = bytes.indexOf(sep, i + 1)) n++;
  const len = bytes.length;
  // 마지막 줄이 줄바꿈으로 끝나면 빈 줄을 하나 더 만들지 않는다
  const tail = len > 0 && bytes[len - 1] !== sep ? 1 : 0;
  const out = new Uint32Array(n + tail + 1);
  let k = 0;
  // UTF-8 BOM은 첫 줄에서 뺀다
  out[k++] = len >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  for (let i = bytes.indexOf(sep); i >= 0; i = bytes.indexOf(sep, i + 1)) out[k++] = i + 1;
  if (!tail) out[k - 1] = len;
  else out[k] = len;
  return out;
}

/** 줄 i의 내용 범위 [s, e) — 줄 끝 CR·LF는 뺀다 */
export function lineRange(src: NcSource, i: number): [number, number] {
  const s = src.lineStart[i]!;
  let e = src.lineStart[i + 1]!;
  const b = src.bytes;
  while (e > s && (b[e - 1] === 10 || b[e - 1] === 13)) e--;
  return [s, e];
}

const decoders: Partial<Record<NcSource['encoding'], TextDecoder>> = {};
function decoder(e: NcSource['encoding']): TextDecoder {
  return (decoders[e] ??= new TextDecoder(e));
}

/** 바이트 구간을 글로 */
export function decodeRange(src: NcSource, s: number, e: number): string {
  const b = src.bytes;
  // ASCII면 빠른 길
  if (e - s < 256) {
    let ascii = true;
    for (let i = s; i < e; i++)
      if (b[i]! >= 0x80) {
        ascii = false;
        break;
      }
    if (ascii) return String.fromCharCode(...b.subarray(s, e));
  }
  return decoder(src.encoding).decode(b.subarray(s, e));
}

/** 줄 i의 글(0부터 센다) */
export function sourceLine(src: NcSource, i: number): string {
  if (i < 0 || i >= src.lineCount) return '';
  const [s, e] = lineRange(src, i);
  return decodeRange(src, s, e);
}

/**
 * 288차(큰 파일 찾기 — 50만 줄을 줄마다 글로 풀어 약 0.36초 메인을 막았다): 줄 i가 찾는 글 up(대문자로 바꾼 인쇄 ASCII)을 대소문자 없이 품는지 바이트로 본다.
 * 0x80 이상 바이트가 나오기 전에 찾으면 true, 없으면 false, 찾기 전에 0x80 이상이 나오면 null(그 줄은 글로 풀어 본다 — 대문자로 ASCII가 되는 글자 ſ → S·ß → SS까지
 * 옛 셈 sourceLine(…).toUpperCase().includes(up)과 같은 답). ASCII 바이트는 UTF-8·windows-1252 모두 같은 글자이고 대문자 바꿈이 ASCII 줄기를 끊지 않는다
 * (293차 EUC-KR·Shift_JIS도 같다 — 둘째 바이트가 ASCII인 글자는 첫 0x80 이상 바이트 뒤에만 온다)
 */
export function asciiHas(src: NcSource, i: number, up: string): boolean | null {
  const [s, e] = lineRange(src, i);
  const b = src.bytes;
  for (let k = s; k < e; k++) {
    if (b[k]! > 127) return null;
    let j = 0;
    for (let c; j < up.length && k + j < e; j++) if (((c = b[k + j]!) > 96 && c < 123 ? c - 32 : c) !== up.charCodeAt(j)) break;
    if (j === up.length) return true;
  }
  return false;
}

/** 전체 글(작은 파일용) */
export function sourceText(src: NcSource): string {
  return decoder(src.encoding).decode(src.bytes);
}

/** 글 맨 앞의 BOM — 풀린 글자 U+FEFF, 또는 바이트를 latin1로 푼 판별용 글의 EF BB BF */
export const HEAD_BOM = /^(?:\ufeff|\u00ef\u00bb\u00bf)/;

/**
 * 53차: 판별용 글 앞부분 — 64자 넘게 이어진 공백(줄 바꿈 포함)을 줄 바꿈 하나(줄 바꿈이 없으면 빈칸 하나)로 줄인다.
 * 판별 정규식은 `^\s*낱말`(여러 줄 모드)처럼 줄 첫머리 공백을 건너뛰는데, \s가 줄 바꿈도 받아 빈 줄(CR) 수만 개가 이어지면
 * 줄마다 남은 공백 전체를 다시 훑어 글 길이의 제곱(64 KB에 정규식 하나 7초쯤)이 걸렸다(퍼징에서 찾음). 줄여도 낱말·줄 첫머리·줄 끝과
 * "공백이 있음"은 그대로라 판별 결과는 같다. 그런 긴 공백·BOM·CR이 없으면 같은 글을 그대로 돌려준다
 */
export function detectionHead(s: string): string {
  // 521차: 같은 프로그램은 적는 꼴과 상관없이 같은 판별 — 앞의 UTF-8 BOM(latin1로 풀면 ï»¿)은 빼고, CR만 쓴 줄 끝은 LF로(판별 정규식의 `[^\n]*`가 글 끝까지 먹어
  // 첫 `;` 주석 뒤를 모두 버렸다 — CR만 쓴 Sinumerik 파일이 ISO로 읽힘. 줄 나누기 splitLines는 본디 CR도 받는다)
  s = s.replace(HEAD_BOM, '').replace(/\r\n?/g, '\n');
  // 줄 나눔 글자(정규식의 여러 줄 모드가 줄 끝으로 보는 것 — LF·CR·줄 구분자 U+2028·문단 구분자 U+2029)
  return s.replace(/\s{65,}/g, (w) => ([10, 13, 0x2028, 0x2029].some((c) => w.includes(String.fromCharCode(c))) ? '\n' : ' '));
}

/**
 * 바이트가 올바른 UTF-8인지 본다(문자열을 만들지 않는다). 0x80 이상이 없으면 UTF-8로 본다.
 * 293차: UTF-8이 아닐 때만 한국·일본 가공 현장 파일(CAM·컨트롤러가 주석·공구 이름을 EUC-KR(CP949)·Shift_JIS로 쓴다 — 1252로 풀면 「°ø±¸ ±³È¯」 꼴로 깨져
 * 코드 목록·공구 표에 나오고 찾기에 걸리지 않았다)을 보수적으로 가린다(legacyFits — EUC-KR 먼저: 한국어 화면이 기본). 아니면 전처럼 windows-1252
 */
export function guessEncoding(b: Uint8Array): NcSource['encoding'] {
  const n = b.length;
  let i = 0;
  while (i < n) {
    const c = b[i]!;
    if (c < 0x80) {
      i++;
      continue;
    }
    let k = 0;
    if (c >= 0xc2 && c <= 0xdf) k = 1;
    else if (c >= 0xe0 && c <= 0xef) k = 2;
    else if (c >= 0xf0 && c <= 0xf4) k = 3;
    else return legacy(b);
    for (let j = 1; j <= k; j++) {
      const d = b[i + j];
      if (d === undefined || (d & 0xc0) !== 0x80) return legacy(b);
    }
    i += k + 1;
  }
  return 'utf-8';
}

const legacy = (b: Uint8Array): NcSource['encoding'] => (legacyFits(b, 'euc-kr') ? 'euc-kr' : legacyFits(b, 'shift_jis') ? 'shift_jis' : 'windows-1252');

/**
 * 293차: UTF-8이 아닌 바이트가 두 바이트 인코딩 label로 맞는지. 비ASCII 구간(둘째 바이트가 ASCII일 수 있어 글자 단위로 잇는다)마다 TextDecoder(fatal)로 풀려야 하고,
 * 글자를 셋으로 센다 — 맞는 글자(EUC-KR: KS X 1001 한글 칸 B0–C8 × A1–FE · Shift_JIS: 한자 88–9F·E0–EA, 히라가나 82 9F–F1, 가타카나 83 40–96),
 * 가리지 않는 글자(EUC-KR 기호 칸 A1–AF — φ·Ø·°·㎜ · Shift_JIS 81~87 기호·반각 가나), 다른 글자(한자·확장·사용자 정의 — 다른 인코딩 글이 우연히 풀린 꼴).
 * 맞는 글자가 둘 이상 이어진 곳이 있고 다른 글자의 네 배 이상일 때만 맞다. 서유럽 1252 글(ä·ö·ü·ß·°·Ø)은 뒤 빈칸·ASCII와 풀리지 않거나(EUC-KR C7 넘는 머리)
 * 맞는 글자가 이어지지 않아(높은 바이트 넷이 잇달아야) 그대로 1252다. 일본어 Shift_JIS(머리 81–9F)는 EUC-KR 한글 칸에 들지 않아 EUC-KR이 먼저 잡지 않는다
 */
function legacyFits(b: Uint8Array, label: 'euc-kr' | 'shift_jis'): boolean {
  const sj = label === 'shift_jis';
  try {
    const dec = new TextDecoder(label, { fatal: true });
    let good = 0;
    let other = 0;
    let pair = false;
    for (let i = 0, n = b.length; i < n; ) {
      if (b[i]! < 0x80) {
        i++;
        continue;
      }
      const s = i;
      for (let run = 0; i < n && b[i]! >= 0x80; ) {
        const c = b[i]!;
        const d = b[i + 1] ?? 0;
        // Shift_JIS 한 바이트 글자(반각 가나 A1–DF 등)
        if (sj && !((c > 0x80 && c < 0xa0) || (c >= 0xe0 && c <= 0xfc))) {
          i++;
          run = 0;
          continue;
        }
        i += 2;
        if (sj ? (c >= 0x88 && c <= 0x9f) || (c >= 0xe0 && c <= 0xea) || (c === 0x82 && d >= 0x9f) || (c === 0x83 && d <= 0x96) : c >= 0xb0 && c <= 0xc8 && d >= 0xa1) {
          good++;
          if (++run > 1) pair = true;
        } else {
          run = 0;
          if (sj ? c > 0x87 : c < 0xa1 || c > 0xaf || d < 0xa1) other++;
        }
      }
      dec.decode(b.subarray(s, i));
    }
    return pair && good >= other * 4;
  } catch {
    return false;
  }
}

/**
 * 293차: UTF-16 BOM 파일(Windows 메모장 「유니코드」 저장)은 바이트 0x00이 섞여 「이진 자료」로 막혔다(해석 0). 여는 길(app/payload.ts parseForView)에서 한 번
 * UTF-8 바이트로 바꾼다(BOM은 뗀다 — UTF-8 판과 바이트 하나 다르지 않다): 줄 나누기·바이트 자리(선택 줄·경고 줄·찾기)·해석·다시 읽기가 모두 바꾼 바이트를 기준으로 돈다.
 * 1 MiB씩 풀어 큰 파일도 한 덩어리 문자열을 만들지 않는다(메모리: 바꾼 바이트 한 벌 — 잇는 동안 잠깐 두 벌). BOM이 없으면 같은 배열 그대로(UTF-16인지 추정하지 않는다)
 */
export function fromUtf16(b: Uint8Array): Uint8Array {
  const le = b[0] === 0xff && b[1] === 0xfe;
  if (!le && !(b[0] === 0xfe && b[1] === 0xff)) return b;
  const dec = new TextDecoder(le ? 'utf-16le' : 'utf-16be');
  const parts: Uint8Array[] = [];
  let n = 0;
  for (let i = 0; i < b.length; i += 1 << 20) {
    const p = enc.encode(dec.decode(b.subarray(i, i + (1 << 20)), { stream: i + (1 << 20) < b.length }));
    parts.push(p);
    n += p.length;
  }
  const out = new Uint8Array(n);
  n = 0;
  for (const p of parts) {
    out.set(p, n);
    n += p.length;
  }
  return out;
}
