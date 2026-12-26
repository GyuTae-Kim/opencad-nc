/**
 * 기계·읽기 설정(앱 전체, localStorage에 기억): 급속 속도·공구 교환 시간·축 가속도와 귀를 둥글리는 폭·블록 건너뛰기·H/D 번호 확인·도그레그 급속,
 * 작업 원점(G54)의 기계 좌표·G28 기준점·축별 허용 범위, 공구 표시를 실제 크기로, 선반 공구 표(노즈 반지름·공구 방향 — 파일에 없을 때).
 * 길이는 모두 mm(inch 프로그램은 해석기가 바꿔 쓴다).
 * 저장소를 못 쓰면(사생활 보호 창 등) 기본값으로 동작하고 이번 창에서만 기억한다.
 */
import type { NcMachineOptions } from '../model';
import { toast } from './dom';
import type { NcOpenOptions } from './protocol';

export type Xyz = [number | null, number | null, number | null];

export interface NcSettings {
  /** 급속 속도(mm/분, null = 기본 10000 mm/분 · 400 inch/분) */
  rapidFeedMm: number | null;
  /** 608차: 회전축의 급속(도/분, null = 모름) */
  rotaryRapid: number | null;
  /** 609차: A · B · C 둘레에서 깎는 자리의 지름(mm — Haas 설정 34 · 79) */
  rotaryDiaMm: Xyz;
  /** 공구 교환 한 번에 걸리는 시간(초, null = 0) */
  toolChangeSec: number | null;
  /** 607차: X·Y·Z의 가속도(mm/초², 빈 Y·Z는 X와 같음)와 귀를 둥글리는 폭(mm). X와 폭이 모두 있어야 시간에 넣는다 */
  accelMm: Xyz;
  cornerMm: number | null;
  /** '/' 블록 건너뛰기 스위치 켬(그 블록을 실행하지 않음) */
  blockDelete: boolean;
  /** H·D 번호가 공구 번호와 다르면 경고 */
  checkToolNumbers: boolean;
  /** 여러 축 급속을 도그레그(축마다 같은 속도로 함께 가다 짧은 축부터 멈춤)로 그리고 시간 계산 */
  dogleg: boolean;
  /** 첫 작업 좌표계(G54) 원점의 기계 좌표(mm). 세 축 모두 있어야 쓴다 */
  offsetMm: Xyz;
  /** G28 기준점의 기계 좌표(mm, 기계 좌표를 쓸 때. 빈 축은 0) */
  referenceMm: Xyz;
  /** 축별 허용 범위(작업 좌표 mm, 빈 칸 = 제한 없음) */
  limitMin: Xyz;
  limitMax: Xyz;
  /** 재생 중 공구 표시를 실제 공구 지름 크기로(지름을 모르면 화면 크기) */
  toolSize: boolean;
  /** 579차: 5축 기계 구조(NcMachineOptions.axes5 — '' = 정하지 않음) */
  axes5: string;
  /** 623차: Haas의 다섯 자리 P(NcMachineOptions.haasCalls — '' = 묻지 않았음) */
  haasCalls: string;
  /** 선반 공구 표: 공구 번호 → 노즈 반지름(mm)·LinuxCNC 공구 방향(1~9). 선반 반경 보정에서 파일에 값이 없을 때 쓴다 */
  latheTools: Record<string, LatheToolSetting>;
}

export interface LatheToolSetting {
  radiusMm: number | null;
  orientation: number | null;
}

export const SETTINGS_KEY = 'opencad-nc.settings';

/**
 * 기본값 = 빈 저장 글을 읽은 값(급속 속도·공구 교환 시간 비움, 블록 건너뛰기·도그레그·실제 크기 끔, H/D 번호 확인 켬, 좌표·범위 비움, 선반 공구 표 비움).
 * 504차: 칸마다의 기본값은 parseSettings 한 곳에 — 같은 값을 따로 적던 묶음을 빼 첫 화면 바이트를 줄임(값·칸 차례 같음)
 */
export function defaultSettings(): NcSettings {
  return parseSettings('{}');
}

/** 선반 공구 표 한 칸 정리: 노즈 반지름은 0보다 큰 수, 방향은 1~9의 정수(그 밖은 비움). 둘 다 비면 null */
export function cleanLatheTool(v: unknown): LatheToolSetting | null {
  // 505차: 묶음 판정은 plain 한 곳으로(배열은 radiusMm·orientation이 없어 전에도 null — 동작 같음, 늘어난 첫 화면 바이트 갚기)
  if (!plain(v)) return null;
  const radiusMm = num(v.radiusMm, true);
  const q = v.orientation;
  const orientation = typeof q === 'number' && Number.isInteger(q) && q >= 1 && q <= 9 ? q : null;
  return radiusMm === null && orientation === null ? null : { radiusMm, orientation };
}

/** 287차: 칸 묶음(객체)인지 — 배열·글·수·null은 아니다(배열을 묶음으로 읽으면 차례가 공구 번호가 됐다 — 선반 공구 표·깎기 공구 표) */
export const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function latheTools(v: unknown): Record<string, LatheToolSetting> {
  const out: Record<string, LatheToolSetting> = {};
  if (plain(v))
    for (const [k, t] of Object.entries(v)) {
      const c = /^\d{1,6}$/.test(k) ? cleanLatheTool(t) : null;
      if (c) out[String(+k)] = c;
    }
  return out;
}

const num = (v: unknown, positive = false): number | null => (typeof v === 'number' && Number.isFinite(v) && (!positive || v > 0) ? v : null);
const xyz = (v: unknown): Xyz => (Array.isArray(v) ? ([0, 1, 2].map((i) => num(v[i])) as Xyz) : [null, null, null]);

/**
 * 287차(저장된 값 읽기): 저장한 글 → 칸 묶음. 깨진·잘린 글과 묶음이 아닌 값(배열·글·수·null)은 null — 앱 저장소 읽기 한 곳(기계·읽기 설정·깎기 보기·공구 표).
 * 전에는 깎기 쪽이 거르지 않고 기본값 위에 펼쳐, 공구 표 배열은 차례가 공구 번호(T1 지름 = 배열 둘째 값)로, JSON 글은 글자마다 칸(수 MB면 수백만 칸)으로 읽혔다
 */
export function storedObject(text: string | null): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text ?? '');
    return plain(v) ? v : null;
  } catch {
    return null;
  }
}

/** 저장된 글 → 설정(모르는 값·깨진 글은 기본값으로 — 칸마다 형·범위를 보아 이상한 칸만 기본값) */
export function parseSettings(text: string | null): NcSettings {
  const o = storedObject(text);
  if (!o) return defaultSettings();
  return {
    rapidFeedMm: num(o.rapidFeedMm, true),
    rotaryRapid: num(o.rotaryRapid, true),
    rotaryDiaMm: xyz(o.rotaryDiaMm),
    toolChangeSec: num(o.toolChangeSec, true),
    accelMm: xyz(o.accelMm),
    cornerMm: num(o.cornerMm),
    blockDelete: o.blockDelete === true,
    checkToolNumbers: o.checkToolNumbers !== false,
    dogleg: o.dogleg === true,
    offsetMm: xyz(o.offsetMm),
    referenceMm: xyz(o.referenceMm),
    limitMin: xyz(o.limitMin),
    limitMax: xyz(o.limitMax),
    toolSize: o.toolSize === true,
    axes5: typeof o.axes5 === 'string' ? o.axes5 : '',
    haasCalls: typeof o.haasCalls === 'string' ? o.haasCalls : '',
    latheTools: latheTools(o.latheTools),
  };
}

export function loadSettings(): NcSettings {
  try {
    // 504차: 저장소가 없거나 닿기만 해도 던지면(SecurityError) 아래 catch가 기본값 — 같은 일을 하던 storage() 도우미를 빼 첫 화면 바이트를 줄임(동작 같음)
    return parseSettings(localStorage.getItem(SETTINGS_KEY));
  } catch {
    return defaultSettings();
  }
}

/**
 * 252차(같은 앱을 탭 여럿으로): 이 탭이 바꾼 칸(was → now)만 저장소의 지금 값(stored) 위에 얹는다 — 묶음(객체·배열)은 칸마다, now에 없는 칸은 지운다.
 * 전에는 설정 묶음을 통째로 써, 다른 탭이 그 사이 바꾼 다른 칸(급속 속도·좌표 한 축·선반 공구·깎기 보기·공구 표)을 이 탭이 읽어 둔 옛 값으로 되돌렸다
 */
export function mergeChanged(stored: unknown, was: unknown, now: unknown): unknown {
  if (JSON.stringify(was) === JSON.stringify(now)) return stored;
  const o = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
  if (!o(stored) || !o(was) || !o(now)) return now;
  const out: Record<string, unknown> = Object.assign(Array.isArray(now) ? [] : {}, stored);
  for (const k in { ...was, ...now }) {
    const v = mergeChanged(stored[k], was[k], now[k]);
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}

/** 277차: 열쇠마다 쓰지 못한 바꿈의 바탕(처음 못 쓴 바꿈 앞의 값 — undefined면 다음 쓰기도 통째로) */
const unsaved = new Map<string, unknown>();
let told = false;

/**
 * 505차(리드 결정 12-11 — SKP 486·488·STEP 497과 맞춤): 묶음에서 글로 다시 쓸 수 없는 칸(아주 깊은 중첩 — JSON.stringify RangeError)만 뺀 사본(묶음이 아니면 그대로).
 * 287차는 그런 칸이 있으면 쓰기 전체를 못 쓴 쓰기로 돌려(한 번 알림) 사용자가 바꾼 값이 새로 고치면 사라졌다 — 다시 쓸 수 없는 칸은 어차피 지닐 수 없다. 다른 모르는 칸·큰 칸은 지닌다
 */
function cut(v: unknown): unknown {
  if (!plain(v)) return v;
  // 펼친 사본에서 지운다(새 글 열쇠 표 0 — inject336). 펼치기가 제 칸으로 옮긴 `__proto__` 열쇠는 얹기(mergeChanged의 Object.assign)가
  // 제 칸으로 옮기지 않아 글에 나가지 않는다(504차와 같음 — deepfield505 D2·unknown504 U1·U4·U6)
  const o = { ...v };
  for (const k in o) {
    try {
      JSON.stringify(o[k]);
    } catch {
      delete o[k]; // 다시 쓸 수 없는 깊은 칸 — 그 칸만 뺀다
    }
  }
  return o;
}

/**
 * 277차(저장 실패 견딤): 사용자가 고친 값(기계·읽기 설정·선반 공구 표·깎기 공구 표·보기)을 쓴다 — was(바꾸기 전 값)를 주면 저장소를 다시 읽어(read) 바꾼 칸만 얹고(252차),
 * 없으면 통째로(「기본값으로」·「기억 지우기」). 바탕과 같으면 쓰지 않는다(고르지 않은 부름이 망가진·다른 판 값을 덮지 않게). 쓰지 못하면(가득 참·막힘) 화면은 고른 대로 두고
 * 바탕을 남겨 다음 쓰기가 못 쓴 바꿈까지 함께 쓰며, 세션에 한 번 알린다 — 전에는 「이 브라우저에 기억합니다」인데 조용히 넘어가(새로 고치면 옛 값) 다음 쓰기도 그 뒤 바꾼 칸만 얹어
 * 먼저 못 쓴 바꿈은 영영 빠졌다. 자리를 만들려고 다른 값을 지우지 않는다
 */
export function saveValue(key: string, now: unknown, was?: unknown, read?: () => unknown): void {
  const base = cut(was !== undefined && unsaved.has(key) ? unsaved.get(key) : was);
  try {
    // 287차: 같은 값 견줌도 try 안 — 읽어 둔 값을 글로 바꿀 수 없으면(공구 표 한 칸이 아주 깊은 중첩 — RangeError) 잡히지 않은 오류로 바꾼 값이 계산에 들지 않았다.
    // 505차: 바꾸기 전·뒤 값과 읽은 저장값은 다시 쓸 수 없는 칸을 뺀 사본(cut)으로 견주고 얹는다 — 그 칸만 빠지고 바꾼 값은 써진다(287차는 쓰기 전체를 못 쓴 쓰기로 돌려
    // 한 번 알렸다). 「기억 지우기」·「기본값으로」는 통째로 쓴다
    now = cut(now);
    if (base !== undefined && JSON.stringify(base) === JSON.stringify(now)) return;
    localStorage.setItem(key, JSON.stringify(base === undefined ? now : mergeChanged(cut(read!()), base, now)));
    unsaved.delete(key);
  } catch {
    unsaved.set(key, base);
    if (!told) toast('바꾼 값을 이 브라우저에 기억하지 못했습니다. 이 창을 닫으면 사라집니다.', 'error', 8000);
    told = true;
  }
}

/**
 * 287차: 저장소의 지금 설정 — 이 판이 아는 칸은 걸러 읽은 값(망가진 값은 고쳐 쓴다), 모르는 칸(새 판 탭이 쓴 것)은 그대로 둔다.
 * 전에는 걸러 읽은 값만이라 이 탭이 한 칸을 바꾸면 새 판 탭이 쓴 칸을 말없이 지웠다(옛 판 탭이 열려 있는 채 새 판이 배포된 때)
 * 504차: 선반 공구 칸 안의 모르는 칸(새 판이 공구마다 더한 칸)도 지닌다 — 노즈 R·방향은 걸러 읽은 값, `__proto__`는 빼고, 글로 다시 쓸 수 없는 깊은 칸은
 * 그 칸만 뺀다(쓰기가 막히지 않게 — 505차 cut; 504차는 그 공구를 걸러 읽은 값만). 전에는 걸러 읽은 칸으로 덮어 설정 하나만 바꿔도 지웠다(Protocol Buffers Unknown Fields — 안긴 메시지도 모르는 칸을 지님; SKP 488 꼴)
 */
function storedSettings(): unknown {
  const t = localStorage.getItem(SETTINGS_KEY);
  const raw = storedObject(t);
  const s = parseSettings(t);
  for (const k in s.latheTools) {
    // 걸러 읽은 칸이 있으면 날 값의 latheTools는 칸 묶음이다(latheTools()가 plain만 읽음)
    const r = (raw?.latheTools as Record<string, unknown>)[k];
    // Object.assign은 `__proto__` 열쇠를 제 칸으로 옮기지 않는다(대입 — 그 객체의 물려받는 꼴만, 글로 내지 않음)
    // 505차: 다시 쓸 수 없는 깊은 칸은 그 칸만 뺀다(cut — 504차는 그 공구를 걸러 읽은 값만으로 써 그 공구의 다른 모르는 칸도 지웠다)
    s.latheTools[k] = cut(Object.assign({}, plain(r) ? r : {}, s.latheTools[k])) as LatheToolSetting;
  }
  return { ...raw, ...s };
}

/** 252차: was(이 탭이 바꾸기 전 설정)를 주면 저장소를 다시 읽어 바꾼 칸만 얹는다(mergeChanged), 없으면 통째로(「기본값으로」). 277차: saveValue 한 길 */
export function saveSettings(s: NcSettings, was?: NcSettings): void {
  saveValue(SETTINGS_KEY, s, was, storedSettings);
}

/** 설정 → 해석 옵션(파일을 열고 다시 읽을 때 화면 고르기에 덧붙인다) */
export function settingsOpenOptions(s: NcSettings): Pick<NcOpenOptions, 'blockDelete' | 'checkToolNumbers' | 'machine'> {
  const m: NcMachineOptions = {};
  // 608차: 있으면 그대로 옮기는 칸은 한 고리로(값 같음 — 회전축 급속 칸이 늘린 첫 화면 바이트 갚기). 609차: 세 칸짜리(회전축 지름)는 하나라도 있으면
  for (const k of ['rapidFeedMm', 'rotaryRapid', 'rotaryDiaMm', 'toolChangeSec', 'dogleg', 'axes5', 'haasCalls'] as const) if ([s[k]].flat().some(Boolean)) Object.assign(m, { [k]: s[k] });
  // 607차: 0 이하의 값은 해석기가 거른다(emitter.ts applyMachine)
  const { accelMm, cornerMm, offsetMm } = s;
  if (accelMm[0] && cornerMm !== null) Object.assign(m, { accelMm, cornerMm });
  // 505차: 세 칸 같은 꼴은 map 하나로(값 같음 — 늘어난 첫 화면 바이트 갚기)
  if (offsetMm.every((v) => v !== null)) Object.assign(m, { offsetMm, referenceMm: s.referenceMm.map((v) => v ?? 0) });
  if ([...s.limitMin, ...s.limitMax].some((v) => v !== null)) m.limitsMm = { min: s.limitMin, max: s.limitMax };
  const lt: NonNullable<NcMachineOptions['latheToolsMm']> = {};
  // 505차: 빈 칸(null)은 빼는 꼴을 짧게(값 같음 — 늘어난 첫 화면 바이트 갚기)
  for (const [k, { radiusMm, orientation }] of Object.entries(s.latheTools ?? {}))
    lt[+k] = { ...(radiusMm !== null && { radiusMm }), ...(orientation !== null && { orientation }) };
  if (Object.keys(lt).length) m.latheToolsMm = lt;
  return {
    ...(s.blockDelete && { blockDelete: true }),
    ...(!s.checkToolNumbers && { checkToolNumbers: false }),
    ...(Object.keys(m).length && { machine: m }),
  };
}

/** 다시 읽어야 하는 바뀜인지: 해석 옵션이 달라질 때만(공구 표시 크기, 세 축을 다 채우지 않은 기계 좌표 등은 아님) */
export function settingsNeedReparse(a: NcSettings, b: NcSettings): boolean {
  return JSON.stringify(settingsOpenOptions(a)) !== JSON.stringify(settingsOpenOptions(b));
}
