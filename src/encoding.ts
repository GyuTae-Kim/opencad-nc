/**
 * 글의 부호화 알아내기. 589차: text.ts에서 나눴다 — 첫 화면 조각은 이미 읽은 글만 쓰므로, 견주기(pairing.ts)가 파일 앞머리를 읽어도 첫 화면이 커지지 않게.
 */
import type { NcSource } from './text';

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
