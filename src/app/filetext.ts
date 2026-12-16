/**
 * 파일에서 온 글(주석·공구 이름·프로그램 이름·작업 파일 이름·판재 가공 이름 등)을 앱 글과 섞을 때 쓰는 꼴(DOM·번역 없음 — 54차, opencad-skp 52차와 같은 꼴).
 * 화면 번역층(i18n.ts)은 사전 열쇠와 같은 글 마디를 통째로 바꾸고, 다른 언어 사전의 번역 글을 열쇠로 되찾으며, 틀이 맞지 않으면 " · "·" — "로
 * 나눈 조각마다 옮긴다. 그래서 이름을 앱 글에 그대로 이어 붙이면 이름까지 바뀌었다(공구 "무늬 · 연구" → "Texture · 연구",
 * 일본어 화면의 가공 이름 "Texture" → "テクスチャ"). 섞은 글은 i18n.ts의 mixText(속성 글)·mixNodes(화면 마디)로 옮긴다 — 파일 글 자리는 번역기가 보지 않는다.
 */
export interface FileText {
  readonly file: string;
  /** 235차(WCAG 3.1.2): 글의 언어를 알면(언어 이름 — 언어 메뉴 글) 담는 마디의 lang */
  readonly lang?: string;
}

/** 앱 글(문자열)과 파일 글이 섞인 글 */
export type Mixed = readonly (string | FileText)[];

export const fileText = (file: string): FileText => ({ file });

/**
 * 328차(WCAG 1.3.2 의미 있는 차례): 오른쪽에서 왼쪽으로 쓰는 글자(히브리·아랍 등)나 방향 글자(U+200E·U+200F·U+202A~U+202E·U+2066~U+2069)가 든 파일 글.
 * 앱 글(다섯 언어 — 왼쪽에서 오른쪽)에 그대로 이으면 뒤 앱 글의 차례가 바뀌어 보였다(속성 「최근 문서에서 이름 지우기」·제목 「이름 - 앱 이름」의 꼬리가 뒤집힘 — 속임 이름).
 * 왼쪽 글자뿐인 이름은 가두어도 보이는 것이 같아 그대로 둔다(글·화면 낭독 글·복사 글을 바꾸지 않게)
 */
const BIDI = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe\u200e\u200f\u202a-\u202e\u2066-\u2069\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
/**
 * 가둘 파일 글이면 [앞, 뒤] — 앞 + 글 + 뒤는 가둠 글자 짝이 맞는다(짝 없는 PDI(U+2069) 수만큼 앞에 FSI(U+2068), 닫지 않은 LRI·RLI·FSI(U+2066~U+2068) 수만큼 뒤에 PDI).
 * 그래야 이름이 담는 칸(CSS 가둠 — 248차)·FSI…PDI의 가둠을 먼저 닫거나 그 닫음을 가로채지 않는다. 아니면 undefined. 파일 글의 글자는 지우거나 바꾸지 않는다(사용자 자료)
 */
export function bidiEdges(s: string): [string, string] | undefined {
  if (!BIDI.test(s)) return undefined;
  let open = 0;
  let stray = 0;
  for (const c of s) {
    if (c === '\u2069') {
      if (open) open--;
      else stray++;
    } else if (c >= '\u2066' && c <= '\u2068') open++;
  }
  return ['\u2068'.repeat(stray), '\u2069'.repeat(open)];
}
/** 속성·제목 글에 잇는 파일 글(CSS로 가둘 수 없다): 가둘 글이면 FSI(U+2068)…PDI(U+2069)로 감싼다 */
export function isolateText(s: string): string {
  const e = bidiEdges(s);
  return e ? `\u2068${e[0]}${s}${e[1]}\u2069` : s;
}

/** 앱 글 틀에 값 끼우기: mix`공구 ${fileText(name)} 숨기기`. fileText·섞은 글이 아닌 값(수·앱 글)은 앱 글로 잇는다 */
export function mix(s: TemplateStringsArray, ...v: (string | number | FileText | Mixed)[]): Mixed {
  const out: (string | FileText)[] = [];
  let t = s[0]!;
  v.forEach((x, i) => {
    for (const p of Array.isArray(x) ? x : [x]) {
      if (typeof p === 'object') {
        out.push(t, p);
        t = '';
      } else t += String(p);
    }
    t += s[i + 1]!;
  });
  out.push(t);
  return out.filter((p) => p !== '');
}

/** 섞은 글 여럿을 나눔 글로 잇기 */
export function joinMixed(list: readonly Mixed[], sep = ' · '): Mixed {
  return list.flatMap((m, i) => (i ? [sep, ...m] : m));
}

/**
 * 517차(WCAG 1.3.2): 이름 여럿은 이름마다 파일 글 칸, 쉼표는 칸 밖 앱 글 — 한 칸에 이으면(「a, b」) 칸이 첫 이름의 방향(dir="auto" — 첫 강한 글자)을 따라
 * 오른쪽 글자 이름이 앞이면 이름 차례가 뒤집혀 보였다(W3C 「Inline markup and bidirectional text in HTML」 Spillover — 쉼표로 나뉜 항목은 항목마다 가둠)
 */
export const fileList = (names: readonly string[]): Mixed => joinMixed(names.map((n) => [fileText(n)]), ', ');

/** 섞은 글의 원문(한국어 화면·복사·시험) */
export const plainText = (m: Mixed | string): string => (typeof m === 'string' ? m : m.map((p) => (typeof p === 'string' ? p : p.file)).join(''));

/** 앱이 지은 이름의 앞이 파일 글이면(공구 이름 + " 이송", 판재 가공 이름 + " Ø8 깊이 12") 그 앞만 파일 글로 */
export function filePrefix(name: string, file: string | undefined): Mixed {
  return file && name.startsWith(file) ? mix`${fileText(file)}${name.slice(file.length)}` : [name];
}
