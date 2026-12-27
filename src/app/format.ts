/**
 * 화면 글 만들기와 파일 이름·주소 다루기(순수 함수, DOM 없음).
 * 숫자·크기·시간 글, 열기 상자 accept, `?open=`·`?sample` 주소 인자를 여기서 정한다.
 */
import { resolveOpenUrl, type OpenUrlRefusal } from 'opencad-site-kit/open-url';
import { NC_EXTENSIONS } from '../extensions';

/** 바이트 수 → "512 B" / "1.5 KB" / "12.3 MB" / "1.02 GB" */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${Number(v.toFixed(digits))} ${units[i]}`;
}

/** 읽은 시간(ms) → "850 ms" / "1.2초" / "12초" / "2분 5초" */
export function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 10) return `${Number(s.toFixed(1))}초`;
  // 294차: 초를 먼저 반올림해 나눈다 — 전에는 59.6초가 「60초」, 119.6초가 「1분 60초」
  const r = Math.round(s);
  if (r < 60) return `${r}초`;
  const m = Math.floor(r / 60);
  return `${m}분 ${r - m * 60}초`;
}

/**
 * 221차: 화면 언어(i18n.ts가 사전을 받아 언어를 정하거나 바꿀 때 setNumberLanguage — 받기 전과 닫은 뒤는 한국어). 번역층은 사전 틀이 잡은 수 글을 그대로 끼워
 * 앱이 그릴 때 정한 꼴이 모든 언어에 간다 — 전에는 모두 한국어 꼴이라 독일어 화면에서 「12,345」가 소수로 읽혔다.
 * dot은 그 언어의 소수점이 「.」인지(ko·en·ja·zh-CN — Intl 꼴이 한국어와 같다. 독일어는 「,」)
 */
let numLang = 'ko';
let dot = true;
/** 637차: fmtNum의 수 꼴 — 자릿수와 dot마다 하나. 수마다 새로 만들면 표와 CSV가 40배 느리다 */
const plainNumbers: Intl.NumberFormat[] = [];
export function setNumberLanguage(lang: string): void {
  numLang = lang;
  dot = (0.5).toLocaleString(lang)[1] === '.';
}

/**
 * 264차: 번역층(i18n.ts metadata)이 정한 화면 언어 — 번역층을 거두면 ''. 브라우저 쪽 번역(Chrome·Edge)은 옮긴 뒤 <html lang>을 옮긴 언어(앱 사전에 없는 vi 등)로 바꿔,
 * 그 값을 화면 언어로 읽던 자리(측정 글상자·가상 커서 알림·키보드 붙잡기 사전·최근 문서 시각·단축키 창·알림 칸 열쇠)에 한국어 원문·그 언어 꼴이 섞였다
 */
let screenLang = '';
export function setScreenLanguage(lang: string): void {
  screenLang = lang;
}
/** 화면 언어: 번역층이 정한 언어, 번역층이 서기 전(첫 그림·시험)은 <html lang>, 그것도 없으면 한국어 */
export const screenLanguage = (): string => screenLang || document.documentElement.lang || 'ko';

/** 221차: 사람이 읽는 셈 수(개수·줄 번호·차례 — 정수) → 화면 언어의 천 단위 꼴(독일어 「12.345」, 다른 넷은 「12,345」) */
export const fmtInt = (n: number): string => n.toLocaleString(numLang);

/**
 * 294차: 길이 글의 소수 자리 — 인치 문서는 넷째(인치 제어기 위치 표시 관례, 키보드 알림 keysnap.ts keySnapNumber와 같게), 그 밖은 셋째.
 * 앱이 문서를 넣을 때(app.ts setDoc) 고친다. 전에는 인치 문서의 좌표·거리를 화면은 셋째(1.235), 화면 낭독기 측정 알림은 넷째(1.2346)로 읽었다
 */
let lenDigits = 3;
export function setLengthUnits(u: string | undefined): void {
  lenDigits = u === 'inch' ? 4 : 3;
}

/**
 * 숫자 → 글(소수 digits자리까지, 끝 0 없이, 천 단위 쉼표). 값이 없으면 "—".
 * 221차: 프로그램 값(좌표·길이·이송 — 프로그램 글 X·Y·Z·F와 같은 수)이라 소수점은 어느 언어든 「.」(NC 프로그램 글·제어기 위치 표시 꼴, 앱 안 다수 꼴).
 * 천 단위 쉼표는 소수점이 「.」인 화면 언어에서만 — 독일어는 「,」가 소수점이고 「.」는 소수점과 부딪혀 나누지 않는다(「2000.5」 — 프로그램 글과 같은 수 글)
 * 294차: 기본 자리는 문서 단위의 길이 자리(setLengthUnits — mm 3, 인치 4)
 */
export function fmtNum(v: number | undefined | null, digits = lenDigits): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '—';
  let r = Number(v.toFixed(digits));
  // 251차: 0이 아닌 값이 그 자릿수에서 0으로 뭉개지면(소수 1자리 글 — 전체 0.001 mm 프로그램의 이송 길이 「0 mm」·회당 이송 「F0(G95)」) 좌표 글의 자리로
  if (r === 0 && digits < lenDigits) r = Number(v.toFixed((digits = lenDigits)));
  return Object.is(r, -0) || r === 0 ? '0' : (plainNumbers[digits * 2 + +dot] ??= new Intl.NumberFormat('ko-KR', { maximumFractionDigits: digits, useGrouping: dot })).format(r);
}

/**
 * 382차: 이송 글(이동 설명·상태 줄의 F) — 이송은 float32(moves.feed)라 그 값으로 돌아가는 가장 짧은 십진(프로그램 글의 F 값)을 길이 자리(mm 3·인치 4)까지.
 * 전에는 소수 1자리라 회당 이송 F0.15가 「F0.2(G95)」·F0.12가 「F0.1」(다른 값), 길이 자리만 쓰면 float32 찌꺼기(F50000.3 → 50,000.301)가 보인다.
 * 383차: 상태 줄의 프로그램 회전수 S(float32 moves.spindle)도 이 길(전에는 정수 글이라 S1500.5가 「S1501」)
 */
export function fmtFeed(v: number): string {
  let p = 1;
  while (p < 9 && Math.fround(Number(v.toPrecision(p))) !== v) p++;
  const x = Number(v.toPrecision(p));
  const s = fmtNum(x);
  // 386차: 이 글은 0보다 클 때만 그리는 칩(이송 > 0·주축이 돎)에만 쓴다 — 길이 자리 반 밑(mm 0.0005·인치 0.00005 밑 — F0.0002(G95)·S0.0003)이
  // 「F0」·「S0 M3」(칩은 있는데 0)이었다. 그런 값만 첫 유효 자리까지(385차 nonZeroDuration 꼴), 아홉째 자리 밑은 그 자리 미만으로
  if (s !== '0' || !(x > 0)) return s;
  const d = -Math.floor(Math.log10(x));
  return d > 9 ? '<0.000000001' : fmtNum(x, d);
}

/**
 * 562차: X 글. 선반(lathe)은 단면을 그리려고 X를 반지름으로 두는데(프로그램·제어기 위치 표시는 지름) 화면 어디에도 그 말이 없어 `X50.` 줄의 끝점이 「X 25」였다 —
 * 지름을 함께 적는다(「25(Ø50)」. 3D 보기·측정 거리는 반지름 그대로)
 */
export const fmtX = (x: number | undefined, lathe?: boolean): string => fmtNum(x) + (lathe ? `(Ø${fmtNum(x! * 2)})` : '');

/** 점 → "x, y, z"(선반은 X에 지름도 — fmtX) */
export function fmtPt(p: readonly number[] | undefined | null, lathe?: boolean): string {
  if (!p) return '—';
  return `${fmtX(p[0], lathe)}, ${fmtNum(p[1])}, ${fmtNum(p[2])}`;
}

/** 개수 글 "1,234개"(221차: 천 단위는 화면 언어 — fmtInt) */
export function fmtCount(n: number, unit = '개'): string {
  return `${fmtInt(Math.max(0, Math.round(n)))}${unit}`;
}

/** RGBA(0~1) → CSS rgb() */
export function rgbCss(c: readonly number[]): string {
  const ch = (v: number | undefined): number => Math.max(0, Math.min(255, Math.round((v ?? 0) * 255)));
  return `rgb(${ch(c[0])},${ch(c[1])},${ch(c[2])})`;
}

/** 경로·주소의 마지막 이름(쿼리·조각 뺌) */
export function fileBaseName(path: string): string {
  const clean = path.replace(/[?#].*$/, '');
  const base = clean.replace(/^.*[\\/]/, '');
  return base;
}

/** 파일 이름의 확장자(소문자, 점 없이). 없으면 '' */
export function fileExtension(name: string): string {
  const m = /\.([^./\\]+)$/.exec(fileBaseName(name));
  return m ? m[1]!.toLowerCase() : '';
}

/** NC 뷰어가 아는 확장자인지(대소문자 무관) */
export function isNcFileName(name: string, exts: readonly string[] = NC_EXTENSIONS): boolean {
  const e = fileExtension(name);
  return !!e && exts.includes(e);
}

/** %인코딩 풀기 — 깨진 꼴(URIError)이면 keep(기본은 그 글 그대로) */
function unescapeName(s: string, keep = s): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return keep;
  }
}

/**
 * 341차(주소로 열기 응답): 받은 파일의 이름 — 머리 Content-Disposition의 filename*(UTF-8 %인코딩)>filename, 없으면 주소들을 앞에서부터 끝 마디(쿼리·조각 뺌)를
 * %인코딩을 풀어(깨진 꼴은 그대로). 풀어 낸 이름은 마지막 마디만(경로 나눔 / \ 앞을 버림)·제어 글자(C0·DEL·C1)와 앞뒤 빈칸을 걷는다(cleanName). 모두 비면 ''.
 * 전에는 이름 없이 부른 주소 열기(자동화 API openUrl)가 주소 끝을 풀지 않아 「%ED%95%9C%EA%B8%80.nc」가 문서 이름·제목에 그대로 나왔고, 서버가 준 이름은 읽지 않았다
 */
export function downloadName(disposition: string | null | undefined, ...urls: (string | null | undefined)[]): string {
  const d = disposition ?? '';
  // filename*(UTF-8 %꼴)가 앞, 없으면 filename(따옴표 안 또는 날 값)
  const m = /(?:^|;)\s*filename\*\s*=\s*[\w-]*'[^']*'([^;\s]+)/i.exec(d) ?? /(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(d);
  // %꼴을 풀고, 머리 값(바이트 하나가 글자 하나)에 날 UTF-8 바이트로 온 한글 이름은 UTF-8로 다시 읽는다(escape 뒤 풀기 — UTF-8이 아니면 그대로)
  const v = m ? unescapeName(m[1] ?? m[2] ?? '') : '';
  const n = cleanName(unescapeName(escape(v), v));
  if (n) return n;
  // 545차: 주소 끝 마디도 푼 뒤 서버 이름과 같은 다듬기(SKP 524·IFC 1과 같은 판단) — 전에는 풀기만 해(267차) ?open= 끝의 %2F·%5C·%0A가
  // 문서 이름·제목에 「a/b.nc」·줄 바꿈으로 남았다. 다듬어 비면(끝이 %2F) 다음 주소로. 내려받기 이름 다듬기는 그대로 safeFileName
  for (const u of urls) {
    const t = u ? cleanName(unescapeName(fileBaseName(u))) : '';
    if (t) return t;
  }
  return '';
}

/**
 * 545차: 받은 이름 다듬기(RFC 6266 §4.3 — 경로는 「the components of the field value delimited by the path separator characters "\" and "/"」의
 * 마지막 마디만, 「control characters and leading and trailing whitespace」는 걷는다): 서버 이름·주소 끝 마디가 함께 쓴다
 */
function cleanName(s: string): string {
  return s.split(/[\\/]/).pop()!.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
}

/** 글이 아닌 파일일 때 */
export const BINARY_MESSAGE = '글 파일이 아닌 이진 자료로 보입니다. NC 프로그램은 글(텍스트) 파일이어야 합니다.';

/** 파일 앞부분(4KB 남짓)에 NUL 바이트가 여럿이면 글 파일이 아니다(그림·동영상·압축·CAD 이진 등) */
export function looksBinary(head: Uint8Array): boolean {
  const n = Math.min(head.length, 4096);
  let zeros = 0;
  for (let i = 0; i < n; i++) if (head[i] === 0) zeros++;
  return zeros > Math.max(4, n / 100);
}

/** 열기 상자의 accept 값: 확장자마다 소문자·대문자 둘 다(".nc,.NC,…") */
export function fileAccept(exts: readonly string[] = NC_EXTENSIONS): string {
  const out: string[] = [];
  for (const e of exts) {
    out.push(`.${e.toLowerCase()}`);
    if (e.toUpperCase() !== e.toLowerCase()) out.push(`.${e.toUpperCase()}`);
  }
  return [...new Set(out)].join(',');
}

/** 시작 화면에 보이는 확장자 글(".nc .ngc …") */
export function extensionList(exts: readonly string[]): string {
  return exts.map((e) => `.${e}`).join(' ');
}

/** 주소 인자로 정한 시작 동작 */
export type StartRequest = { kind: 'sample' } | { kind: 'demo'; id: string } | ({ kind: 'url' } & OpenTarget) | { kind: 'error'; message: string };

/**
 * 파일 주소로 열 것(?open=·「주소로 열기」 — site-kit opencad-site-kit/open-url resolveOpenUrl이 받아들인 주소). crossOrigin이면 이 쪽과 다른 사이트 —
 * 시작 주소로 왔으면 받기 전에 host를 보이고 묻는다(app.ts openStartUrl). name은 주소 끝 마디(%인코딩 풀기 — downloadName, 341차)
 */
export interface OpenTarget {
  url: string;
  name: string;
  crossOrigin: boolean;
  host: string;
}

/**
 * G코드 사전 쪽(gcode-dictionary/)의 「재생」 예제 id 꼴(?demo=<id> — g02-g03·hh-200·sie-pocket3 …). 꼴만 본다: 있는 예제인지는 예제 조각(view/demos.ts)을
 * 받은 뒤 그 자료의 열쇠로 가린다(app.ts openDemo — 허용 목록). 주소로 프로그램 글·파일 주소는 받지 않는다
 */
const DEMO_ID = /^[a-z0-9][a-z0-9.-]{0,31}$/;

/** 사전 예제를 찾지 못했을 때(꼴이 맞지 않거나 자료에 없는 id) */
export const DEMO_MISSING = '주소의 예제(?demo=)를 찾지 못했습니다. 시작 화면의 예제 열기로 합성 예제를 열 수 있습니다.';

/** 예제 id의 형식(통계의 파일 형식 — 문서 이름 확장자와 같다): Heidenhain hh- → h, Siemens sie- → mpf, 그 밖 nc */
export function demoFormat(id: string): string {
  return id.startsWith('hh-') ? 'h' : id.startsWith('sie-') ? 'mpf' : 'nc';
}

/**
 * 받던 파일 주소가 받지 않는 주소로 넘어갔을 때 글(app.ts openUrl — site-kit openUrlFinalAllowed: 같은 사이트에서 시작했으면 끝도 같은 사이트만(묻지 않은 다른 사이트로 새지 않게),
 * 다른 사이트에서 시작했으면 https만). 290차부터 있던 「다른 사이트의 파일은 열지 않습니다」(OTHER_SITE)를 대신한다 — 이제 다른 사이트 파일도 물은 뒤 연다
 */
export const REDIRECT_REFUSED = '파일 주소가 이 앱이 열지 않는 주소로 넘어갔습니다. 파일을 내려받아 직접 여십시오.';

/** 시작 주소 ?open= 값을 받지 않은 까닭 글(site-kit OpenUrlRefusal — 빈 값·깨진 주소는 290차 글 그대로) */
export function openRefusalText(reason: OpenUrlRefusal): string {
  if (reason === 'empty') return '열 파일 주소(?open=)가 비어 있습니다.';
  if (reason === 'invalid') return '열 파일 주소(?open=)가 올바르지 않습니다.';
  return addressRefusalText(reason);
}

/** 「주소로 열기」 칸에 넣은 주소를 받지 않은 까닭 글 — 빈 값·깨진 주소만 칸 글로(?open= 없이), 나머지는 시작 주소와 같은 글 */
export function addressRefusalText(reason: OpenUrlRefusal): string {
  if (reason === 'empty') return '파일 주소를 넣으십시오.';
  if (reason === 'invalid') return '파일 주소가 올바르지 않습니다. https로 시작하는 주소 전체를 넣으십시오.';
  if (reason === 'scheme') return '열 파일 주소는 http·https 주소여야 합니다.';
  if (reason === 'insecure') return '다른 사이트의 파일은 https 주소만 열 수 있습니다.';
  return '사용자 이름·암호가 든 파일 주소는 열지 않습니다.';
}

/** 받아들인 주소에서 열 것(이름 = 주소 끝 마디, 없으면 program.nc) */
function openTarget(raw: string | null | undefined, pageHref: string): OpenTarget | OpenUrlRefusal {
  const t = resolveOpenUrl(raw, pageHref);
  if (!t.ok) return t.reason;
  return { url: t.url, name: downloadName(null, new URL(t.url).pathname) || 'program.nc', crossOrigin: t.crossOrigin, host: t.host };
}

/**
 * 「주소로 열기」 칸 값 읽기. 브라우저 주소 칸처럼 「github.com/…」·「raw.githubusercontent.com/…」(사이트 이름 + 경로, 앞 https:// 없이)는 https 주소로 본다 —
 * 그대로 두면 이 쪽 기준 상대 주소(같은 사이트 /opencad-nc/github.com/…)로 풀려 「HTTP 404」였다. 「/」·「./」로 시작하는 같은 사이트 주소와 이름만(part.nc)은 그대로
 */
export function addressTarget(value: string, pageHref: string): OpenTarget | OpenUrlRefusal {
  const v = value.trim();
  const host = !/^[a-z][a-z\d+.-]*:/i.test(v) && /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]*[a-z\d]\//i.test(v);
  return openTarget(host ? `https://${v}` : v, pageHref);
}

/**
 * 290차: 아는 주소 인자 이름(open·sample·recent·share·share-error)은 대소문자를 가리지 않는다 — 손으로 고친 링크(?OPEN=·?Sample·?Recent=)가
 * 조용히 시작 화면만 보였다(한 번 쓰는 것은 주소에도 남았다). 값은 그대로(주소·열쇠는 대소문자를 가린다), 같은 이름이 둘이면 앞의 것
 */
function startQuery(search: string): URLSearchParams {
  return new URLSearchParams(search.replace(/(^\??|&)(open|sample|demo|recent|share(?:-error)?)(?=[=&]|$)/gi, (_: string, a: string, k: string) => a + k.toLowerCase()));
}

/**
 * 주소 인자 읽기: `?open=<파일 주소>`(공유 링크 「이 파일 보기」·자동 확인용), `?demo=<예제 id>`(G코드 사전 쪽의 「재생」 — 사전 예제만) 또는 `?sample`(예제 바로 열기).
 * open은 site-kit 공용 규칙(resolveOpenUrl): 같은 사이트 주소는 그대로, 다른 사이트는 https 공개 파일만(GitHub 파일 쪽 주소는 원본 파일 주소로) — crossOrigin이면
 * 앱이 받기 전에 묻는다. 받지 않는 주소는 그 까닭 글(openRefusalText).
 * demo 값은 소문자로 맞춰 꼴만 보고(DEMO_ID), 맞지 않으면 「찾지 못함」 알림으로 돌린다.
 */
export function parseStartParams(search: string, pageHref: string): StartRequest | null {
  const q = startQuery(search);
  if (q.has('open')) {
    const t = openTarget(q.get('open'), pageHref);
    return typeof t === 'string' ? { kind: 'error', message: openRefusalText(t) } : { kind: 'url', ...t };
  }
  if (q.has('demo')) {
    const id = (q.get('demo') ?? '').trim().toLowerCase();
    return DEMO_ID.test(id) ? { kind: 'demo', id } : { kind: 'error', message: DEMO_MISSING };
  }
  if (q.has('sample')) return { kind: 'sample' };
  return null;
}

/** 공유 받기·홈 화면 앱이 붙인 한 번 쓸 시작 인자 */
export interface OnceParams {
  /** ?recent=<id> — 최근 문서 하나 바로 열기(공유 받은 파일 하나) */
  recent: string | null;
  /** ?share=<열쇠> — 공유 받은 여러 파일(한 작업으로)·큰 파일 열기 */
  share: string | null;
  /** ?share-error=<까닭> — 공유 받기 실패(no-file·too-big·store) */
  shareError: string | null;
}

/**
 * 한 번 쓸 시작 인자 읽기 — 없으면 null, 있는데 빈 값·빈칸이면 ''(290차: 전에는 없는 것으로 보아 조용히 시작 화면만 보이고 주소에도 남았다 —
 * 앱이 「찾지 못했습니다」·받기 실패 글로 알리고 주소에서 지운다)
 */
export function parseOnceParams(search: string): OnceParams {
  const q = startQuery(search);
  const get = (k: string): string | null => q.get(k)?.trim() ?? null;
  return { recent: get('recent'), share: get('share'), shareError: get('share-error') };
}

/** 이름이 keys에 걸리는 주소 인자를 뺀 주소 */
function withoutParams(href: string, keys: RegExp): string {
  const u = new URL(href);
  // 다른 인자(?sample 등)는 쓴 그대로 둔다(URLSearchParams로 다시 쓰면 ?sample이 ?sample=로 바뀐다)
  const keep = u.search
    .slice(1)
    .split('&')
    .filter((part) => {
      if (!part) return false;
      let k = part.split('=')[0]!;
      try {
        k = decodeURIComponent(k.replace(/\+/g, ' '));
      } catch {
        /* 그대로 */
      }
      // 290차: 대소문자 다른 꼴도(startQuery가 읽는 것과 같이)
      return !keys.test(k);
    });
  u.search = keep.length ? '?' + keep.join('&') : '';
  return u.href;
}

/** 한 번 쓸 시작 인자(?recent·?share·?share-error)를 뺀 주소 — 다시 읽어도 또 열지 않게 */
export function withoutOnceParams(href: string): string {
  return withoutParams(href, /^(recent|share(-error)?)$/i);
}

/** ?open=을 뺀 주소 — 다른 사이트 파일을 묻는 창에서 「취소」하면 주소에서 지운다(새로 고침·뒤로가 또 묻지 않게) */
export function withoutOpenParam(href: string): string {
  return withoutParams(href, /^open$/i);
}

/** 500차: 시작 인자(?open=·?demo=·?sample)를 뺀 주소 — 그 인자가 여는 것과 다른 문서를 열었을 때(새로 고침이 앞 문서를 다시 열지 않게 — app.ts syncStartArgs) */
export function withoutStartParams(href: string): string {
  return withoutParams(href, /^(open|demo|sample)$/i);
}

/** 공유 받기 실패 알림 글 */
export function shareErrorText(reason: string): string {
  return reason === 'too-big' ? '공유한 파일이 너무 커서 받지 못했습니다. 열기로 직접 여십시오.' : '공유한 파일을 받지 못했습니다. 열기로 직접 여십시오.';
}
