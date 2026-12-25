/**
 * 최근 문서: 열어 본 NC 파일을 이 브라우저의 IndexedDB(데이터베이스 `opencad-nc`, 저장소 `recent`)에만 둔다 — 서버로 보내지 않는다.
 *
 * 휴대폰 브라우저는 뒤로 간 탭(특히 WebGL 화면)을 버렸다가 돌아오면 페이지를 다시 읽어 열린 파일이 사라진다.
 * 시작 화면의 "최근 문서"에서 파일 앱을 다시 거치지 않고 바로 다시 연다.
 * - 새것이 먼저, 8개까지(넘치면 오래된 것부터 지운다). 60MB보다 큰 파일과 빈 파일은 두지 않는다.
 * - 같은 이름·크기는 한 항목(다시 열면 시각만 새로).
 * - 여러 파일을 한 작업으로 연 것은 이은 글을 주 프로그램 이름으로 둔다(files = 파일 수). 다시 열면 같은 작업으로 읽힌다.
 * - IndexedDB를 못 쓰면(비공개 창·막힌 저장소·용량 부족) 조용히 아무 일도 하지 않는다.
 * - 목록(이름·크기·시각)과 내용은 열쇠를 나눠(`meta:`·`data:`) 두어, 목록을 읽을 때 파일 내용을 읽지 않는다.
 * - 연결은 일마다 열고 닫는다: 휴대폰(iOS WebKit)이 뒤로 간 페이지의 연결을 끊거나 사이트 자료를 지워도
 *   다음 일은 새 연결로 한다. 끊긴 연결 오류(UnknownError·InvalidStateError)는 새 연결로 한 번 더 해 본다.
 * - 읽기는 "없음"(지워졌다)과 "못 읽음"(잠깐의 실패)을 가른다 — 못 읽은 항목은 지우지 않는다.
 * - 저장 방식은 RecentBackend로 바꿔 끼운다(시험은 tests/app/recent-memory.ts의 메모리 바탕).
 * - 공유 받기(서비스 워커 — tools/sw-source.mjs)는 파일 하나를 이 꼴 그대로 넣고 `?recent=<id>`로 보낸다. 여러 파일·큰 파일은
 *   같은 저장소의 한 번 쓸 자리(`share:<열쇠>` = { time, files: [{ name, data }] })에 두고 `?share=<열쇠>`로 보낸다 — takeShare가 읽고 지운다.
 *
 * 2dcad-viewer의 src/app/recent.ts(같은 한도)를 따라 다시 짰다.
 */
import { screenLanguage } from './format';

export interface RecentEntry {
  /** 이름·크기로 만든 열쇠 */
  id: string;
  name: string;
  /** 바이트 */
  size: number;
  /** 마지막으로 연 시각(ms) */
  time: number;
  /** 여러 파일을 한 작업으로 연 것이면 파일 수(내용은 이은 글 — 다시 열면 같은 작업으로 읽힌다) */
  files?: number;
}

/** 파일 내용: 고른 파일(File·Blob) 그대로 또는 바이트 */
export type RecentData = Blob | ArrayBuffer;

/** 읽은 결과: ok = 내용(바이트 사본), missing = 저장소에 내용이 없음, error = 저장소·파일을 지금 읽지 못함 */
/** error의 e(253차): 못 읽은 까닭(메모리가 모자라 내용을 올리지 못함이면 앱이 그 글로) */
export type RecentRead = { kind: 'ok'; data: ArrayBuffer } | { kind: 'missing' } | { kind: 'error'; e?: unknown };

/** 저장 바탕(IndexedDB·시험용 메모리) */
export interface RecentBackend {
  /** 목록(내용 없이) */
  list(): Promise<RecentEntry[]>;
  read(id: string): Promise<RecentData | null>;
  /** 목록 항목과 내용을 함께 둔다(같은 id면 바꾼다) */
  put(entry: RecentEntry, data: RecentData): Promise<void>;
  /** 시각만 새로 */
  touch(id: string, time: number): Promise<void>;
  remove(ids: readonly string[]): Promise<void>;
  clear(): Promise<void>;
  /** 공유 받은 한 번 쓸 자리(share:<key>)를 읽고, 그 자리와 남은 다른 자리(앞서 열지 못한 것)를 모두 지운다. 없으면 null */
  takeShare(key: string): Promise<SharedFile[] | null>;
  /** 615차: 같은 저장소에 거래 하나(고치던 줄 — edit-store.ts) */
  run?<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined>;
}

/** 공유 받은 파일 하나(한 번 쓸 자리) */
export interface SharedFile {
  name: string;
  data: RecentData;
}

/** 공유 받은 파일 읽기 결과: ok = 파일들(File), missing = 자리가 없음(이미 열었거나 지워짐), error = 저장소를 못 읽음 */
export type ShareRead = { kind: 'ok'; files: File[] } | { kind: 'missing' } | { kind: 'error' };

export const RECENT_DB = 'opencad-nc';
export const RECENT_STORE = 'recent';
export const RECENT_MAX = 8;
export const RECENT_MAX_SIZE = 60 * 1024 * 1024;

export const recentId = (name: string, size: number): string => `${name}:${size}`;

/** 최근 문서에 둘 크기인지(빈 파일·60MB 넘는 파일은 두지 않는다) */
export function fitsRecent(size: number): boolean {
  return Number.isFinite(size) && size > 0 && size <= RECENT_MAX_SIZE;
}

/**
 * 334차: 이름 차례 — 그 언어 꼴의 자연 순서. 숫자는 수로(「T2」 < 「T10」·「O99」 < 「O100」), 대소문자·악센트는 같은 글자 뒤 차례로만
 * (「a.nc」 < 「B.nc」 < 「é.nc」), 글자 무리 차례는 그 언어 꼴(한국어는 한글 먼저). 언어마다 한 번 만들어 둔다. 모르는·꼴이 틀린 꼬리표는 한국어.
 * 전에는 지역 인자 없는 비교라 실행 환경 기본 지역(브라우저 UI 언어 — 화면 언어와 다를 수 있음, Node는 LANG)을 따라 기기마다 차례가 달랐고
 * 숫자는 글자 차례(「T10.nc」가 「T2.nc」 앞)였다
 */
const orders = new Map<string, Intl.Collator['compare']>();
export function nameOrder(lang: string): Intl.Collator['compare'] {
  let by = orders.get(lang);
  if (!by) {
    let tag: string | undefined;
    try {
      tag = Intl.Collator.supportedLocalesOf(lang)[0];
    } catch {
      /* 꼴이 틀린 꼬리표 */
    }
    orders.set(lang, (by = new Intl.Collator(tag ?? 'ko', { numeric: true }).compare));
  }
  return by;
}

/** 334차: 목록 차례의 언어 — 화면 언어(format.ts screenLanguage — 294차 수 표시·264차 시각 글과 같은 꼴), DOM이 없는 곳(Node 시험)은 한국어 */
const listLang = (): string => (typeof document == 'object' ? screenLanguage() : 'ko');

/** 새것이 먼저(시각이 같으면 이름 차례 — nameOrder) */
export function sortRecent(list: readonly RecentEntry[], lang = listLang()): RecentEntry[] {
  const by = nameOrder(lang);
  return [...list].sort((a, b) => b.time - a.time || by(a.name, b.name));
}

/**
 * 242차: 저장소에서 읽은 목록 항목이 앱이 쓰는 꼴인지(열쇠·이름은 글, 시각은 날짜 범위 안의 수) — 깨진·다른 꼴 항목은 목록에서 뺀다(저장소에는 두고, 모두 지우기로 지운다).
 * 전에는 시각이 날짜 범위 밖이면 시각 글(formatRecentTime)이 RangeError로 목록 그리기를 멈췄고, 빈 항목·이름이 글이 아니면 줄 세우기가 던져 목록이 통째로 비었다
 */
const usable = (e: RecentEntry | null | undefined): boolean => typeof e?.id === 'string' && typeof e.name === 'string' && typeof e.time === 'number' && !Number.isNaN(new Date(e.time).getTime());

/** 한도를 넘는 오래된 항목의 id */
export function overflowIds(list: readonly RecentEntry[], max = RECENT_MAX): string[] {
  return sortRecent(list)
    .slice(max)
    .map((e) => e.id);
}

/**
 * 연 시각 글: 오늘이면 시각만, 올해면 월·일·시각, 그 앞이면 연·월·일(화면 언어 lang의 형식).
 * 화면 언어가 바뀌면 다시 그린다(앱의 languagechange).
 * 250차: 지금보다 늦은 시각(시계를 뒤로 돌림 — 앞당긴 시계로 둔 기록)은 지금으로 자른다(「방금」 — 전에는 내일 날짜로 보였다)
 */
export function formatRecentTime(time: number, now: number, lang = 'ko'): string {
  const d = new Date(Math.min(time, now));
  const n = new Date(now);
  const sameYear = d.getFullYear() === n.getFullYear();
  const sameDay = sameYear && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  const opts: Intl.DateTimeFormatOptions = sameDay
    ? { hour: 'numeric', minute: '2-digit' }
    : sameYear
      ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
      : { year: 'numeric', month: 'short', day: 'numeric' };
  try {
    return new Intl.DateTimeFormat(lang, opts).format(d);
  } catch {
    return new Intl.DateTimeFormat('ko', opts).format(d);
  }
}

/** Blob(File)인지 — 다른 영역(realm)의 ArrayBuffer도 바르게 가리게 instanceof 대신 모양으로 본다 */
const isBlob = (d: RecentData): d is Blob => typeof (d as Blob).arrayBuffer === 'function' && typeof (d as Blob).size === 'number';
const sizeOf = (d: RecentData): number => (isBlob(d) ? d.size : d.byteLength);

export class RecentStore {
  /** backend가 null이면(IndexedDB 없음) 모든 일이 빈손으로 끝난다 */
  constructor(private readonly backend: RecentBackend | null = indexedDbBackend()) {}

  get available(): boolean {
    return !!this.backend;
  }

  /** 새것이 먼저. 못 읽으면 빈 목록 */
  async list(): Promise<RecentEntry[]> {
    return (await this.tryList()) ?? [];
  }

  /** 364차: list와 같되 저장소를 못 읽으면 null — 탭 복귀 다시 읽기(앱 reloadRecent)가 잠깐의 실패로 보이던 목록을 비우지 않게 */
  async tryList(): Promise<RecentEntry[] | null> {
    if (!this.backend) return [];
    try {
      return sortRecent((await this.backend.list()).filter(usable));
    } catch {
      return null;
    }
  }

  /** 491차: 넣기가 저장 공간 부족으로 거절되어 오래된 항목을 지웠으면 지운 수(넣기 한 번에 한 번 — 끝내 못 넣어도). 앱이 알림·목록 다시 그리기에 쓴다 */
  onFreed: ((n: number) => void) | null = null;

  /** 509차: 저장소가 있는데 한도(60 MB)를 넘어 두지 않을 때 넣기마다 한 번 — 앱이 알린다(전에는 말없이 빠져 목록에 없는 까닭을 몰랐다) */
  onTooBig: (() => void) | null = null;

  /** 열린 파일을 둔다(files = 여러 파일 작업의 파일 수). 두었으면 true(너무 큰 파일·저장 실패는 false) */
  async add(name: string, data: RecentData, now = Date.now(), files = 1): Promise<boolean> {
    const size = sizeOf(data);
    if (!this.backend || !fitsRecent(size)) {
      if (this.backend && size > RECENT_MAX_SIZE) this.onTooBig?.();
      return false;
    }
    let freed = 0;
    try {
      const id = recentId(name, size);
      const entry: RecentEntry = { id, name, size, time: now, ...(files > 1 ? { files } : {}) };
      // 491차: 저장 공간이 차서 거절되면 가장 오래된 항목부터 하나씩 지우고 다시 넣는다. 지울 것이 없거나, 지운 크기 합이 새 크기 이상인데도
      // 거절되면(새 문서 하나만으로 넘침 — 더 지워도 소용없음) 그만둔다(문서는 열려 있다). 전에는 거절되면 옛 항목을 그대로 두고 새 파일만 못 남겼다
      for (let room = 0; ; ) {
        try {
          await this.backend.put(entry, data);
          break;
        } catch (e) {
          const old = (e as { name?: unknown } | null)?.name === 'QuotaExceededError' && room < size ? sortRecent((await this.backend.list()).filter((x) => usable(x) && x.id !== id)).pop() : undefined;
          if (!old) throw e;
          await this.backend.remove([old.id]);
          freed++;
          room += old.size > 0 ? old.size : 0;
        }
      }
      // 250차: 남긴 것은 늘 맨 앞(나머지는 모두 now 앞) — 한도는 나머지에서(서비스 워커 putRecent와 같은 꼴).
      // 252차(여러 탭): 나머지는 넣은 뒤 다시 읽는다 — 넣기 전 목록으로 지우면 넣는 사이 다른 탭이 다시 연(맨 앞으로 온) 기록·내용을 지웠다
      const extra = overflowIds(await this.pin(id, now), RECENT_MAX - 1);
      if (extra.length) await this.backend.remove(extra);
      return true;
    } catch {
      return false;
    } finally {
      if (freed) this.onFreed?.(freed);
    }
  }

  /** 내용(바이트 사본 — 워커로 넘겨도 저장한 것은 그대로). 내용이 없으면 missing, 저장소·파일을 못 읽으면 error */
  async read(id: string): Promise<RecentRead> {
    if (!this.backend) return { kind: 'error' };
    try {
      const d = await this.backend.read(id);
      if (!d) return { kind: 'missing' };
      return { kind: 'ok', data: isBlob(d) ? await d.arrayBuffer() : d.slice(0) };
    } catch (e) {
      return { kind: 'error', e };
    }
  }

  /** 다시 연 항목을 맨 앞으로 */
  async touch(id: string, now = Date.now()): Promise<void> {
    try {
      if (this.backend) {
        await this.pin(id, now);
        await this.backend.touch(id, now);
      }
    } catch {
      /* 저장소를 못 쓰면 넘어간다 */
    }
  }

  /**
   * 250차: id 밖의 목록(쓸 수 있는 항목). 시각이 지금(now)과 같거나 늦은 기록 — 시계를 뒤로 돌렸거나 앞당긴 시계로 둔 것 — 은 지금 바로 앞으로 시각을 고정한다(차례 그대로 — 지우지 않는다).
   * 전에는 그 기록이 맨 앞을 차지해 새로 연·다시 연 파일이 그 뒤로 갔고, 8개를 넘으면 방금 남긴 파일부터 지웠다(진짜 시각이 따라잡을 때까지 그 기록만 남음)
   */
  private async pin(id: string, now: number): Promise<RecentEntry[]> {
    const b = this.backend!;
    const rest = (await b.list()).filter((e) => usable(e) && e.id !== id);
    let k = 0;
    for (const e of sortRecent(rest)) if (e.time >= now) await b.touch(e.id, (e.time = now - ++k));
    return rest;
  }

  /** 한 항목 지우기. 지웠으면 true */
  async remove(id: string): Promise<boolean> {
    if (!this.backend) return false;
    try {
      await this.backend.remove([id]);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 303차(실수 회복): 지우기 전에 항목마다 내용(바이트 사본)을 읽어 둔다 — 못 읽은 항목은 되돌릴 수 없어 뺀다(restore로 다시 넣는다).
   * 목록 크기 합이 한 항목 한도(60 MB)를 넘으면(또는 수가 아니면) 읽지 않는다(빈 목록 — 되돌리기 없이 지금처럼 지움): 모두 지우기가 최대 8 × 60 MB를
   * 알림이 닫힐 때까지 메모리에 쥐면 휴대폰 탭이 메모리 부족으로 죽을 수 있다(리드 검토). 한 줄 지우기는 항목 하나라 늘 한도 안
   */
  async keep(list: readonly RecentEntry[]): Promise<[RecentEntry, ArrayBuffer][]> {
    const out: [RecentEntry, ArrayBuffer][] = [];
    if (!(list.reduce((n, e) => n + e.size, 0) <= RECENT_MAX_SIZE)) return out;
    for (const e of list) {
      const r = await this.read(e.id);
      if (r.kind === 'ok') out.push([e, r.data]);
    }
    return out;
  }

  /**
   * 303차(되돌리기): keep으로 읽어 둔 항목을 그대로(이름·크기·파일 수·마지막 연 시각 — 차례가 돌아온다) 다시 넣는다. 그 사이 같은 항목이 다시 들어왔으면
   * (다른 탭·다시 연 파일 — 252차) 그것을 둔다. 한도(8)는 넣은 뒤 다시 읽어 넘친 오래된 것부터(add 꼴). 못 쓰면 넘어간다(앱이 목록을 다시 그려 보인다)
   */
  async restore(kept: readonly [RecentEntry, RecentData][]): Promise<void> {
    try {
      const b = this.backend!;
      const has = new Set((await b.list()).map((e) => e.id));
      for (const [e, d] of kept) if (!has.has(e.id)) await b.put(e, d);
      const extra = overflowIds((await b.list()).filter(usable));
      if (extra.length) await b.remove(extra);
    } catch {
      /* 저장소를 못 쓰면 넘어간다 */
    }
  }

  /** 공유 받은 파일들(한 번 쓸 자리 — 읽으면 지운다). 이름 없는 파일은 shared-N.nc */
  async takeShare(key: string): Promise<ShareRead> {
    if (!this.backend) return { kind: 'error' };
    try {
      const got = await this.backend.takeShare(key);
      if (!got?.length) return { kind: 'missing' };
      return { kind: 'ok', files: got.map((f, i) => new File([f.data], (f.name || `shared-${i + 1}.nc`).replace(/^.*[\\/]/, ''))) };
    } catch {
      return { kind: 'error' };
    }
  }

  /** 모두 지우기. 지웠으면 true */
  async clear(): Promise<boolean> {
    if (!this.backend) return false;
    try {
      await this.backend.clear();
      return true;
    } catch {
      return false;
    }
  }
}

// ───────────────────────── IndexedDB ─────────────────────────

const META = 'meta:';
const DATA = 'data:';
const SHARE = 'share:';

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function finished(t: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('IndexedDB 작업이 취소되었습니다.'));
  });
}

/** 끊긴 연결로 보이는 오류(새 연결로 한 번 더 해 본다): iOS "Connection to Indexed Database server lost"·닫히는 연결 */
const staleConnection = (e: unknown): boolean => e instanceof Error && (e.name === 'UnknownError' || e.name === 'InvalidStateError');

/**
 * IndexedDB 바탕. 저장소 하나에 열쇠를 밖에 두고(out-of-line) 목록은 `meta:<id>`, 내용은 `data:<id>`(Blob)로 둔다.
 * 연결은 일마다 열고 거래가 끝나면 닫는다(뒤로 간 사이 끊긴 연결을 다시 쓰지 않게). IndexedDB가 없거나 막혀 있으면 null.
 */
export function indexedDbBackend(dbName = RECENT_DB): RecentBackend | null {
  let factory: IDBFactory | undefined;
  try {
    factory = globalThis.indexedDB;
  } catch {
    return null;
  }
  if (!factory) return null;
  const idb = factory;
  const open = (): Promise<IDBDatabase> =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const r = idb.open(dbName, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(RECENT_STORE)) r.result.createObjectStore(RECENT_STORE);
      };
      r.onsuccess = () => {
        const db = r.result;
        // 다른 탭이 판을 올리면 바로 닫는다
        db.onversionchange = () => db.close();
        resolve(db);
      };
      r.onerror = () => reject(r.error ?? new Error('IndexedDB'));
      r.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
  /** 거래 하나(새 연결): fn이 돌려준 요청의 결과를 거래가 끝난 뒤(쓰기는 디스크에 남았을 때) 돌려준다 */
  const once = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined> => {
    const db = await open();
    try {
      const t = db.transaction(RECENT_STORE, mode);
      const r = fn(t.objectStore(RECENT_STORE));
      const [value] = await Promise.all([r ? request(r) : undefined, finished(t)]);
      return value;
    } finally {
      db.close();
    }
  };
  /** 끊긴 연결 오류면 새 연결로 한 번 더(일은 모두 같은 열쇠에 쓰고 지우기라 두 번 해도 같다) */
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | null): Promise<T | undefined> => {
    try {
      return await once(mode, fn);
    } catch (e) {
      if (!staleConnection(e)) throw e;
      return once(mode, fn);
    }
  };
  const metaRange = (): IDBKeyRange => IDBKeyRange.bound(META, `${META}\uffff`);
  return {
    run,
    async list() {
      return ((await run('readonly', (s) => s.getAll(metaRange()))) ?? []) as RecentEntry[];
    },
    async read(id) {
      return ((await run('readonly', (s) => s.get(DATA + id))) as RecentData | undefined) ?? null;
    },
    async put(entry, data) {
      // 바이트는 Blob으로 감싸 둔다(목록을 읽을 때 내용을 메모리에 올리지 않게)
      const blob = isBlob(data) ? data : new Blob([data]);
      await run('readwrite', (s) => {
        s.put(blob, DATA + entry.id);
        s.put(entry, META + entry.id);
        return null;
      });
    },
    async touch(id, time) {
      await run('readwrite', (s) => {
        const r = s.get(META + id);
        r.onsuccess = () => {
          const e = r.result as RecentEntry | undefined;
          if (e) s.put({ ...e, time }, META + id);
        };
        return null;
      });
    },
    async remove(ids) {
      await run('readwrite', (s) => {
        for (const id of ids) {
          s.delete(META + id);
          s.delete(DATA + id);
          // 615차: 그 문서에서 고치던 줄(edit-store.ts)도
          s.delete(`edit:${id}`);
        }
        return null;
      });
    },
    async clear() {
      await run('readwrite', (s) => s.clear());
    },
    async takeShare(key) {
      const v = (await run('readonly', (s) => s.get(SHARE + key))) as { files?: SharedFile[] } | undefined;
      // 읽었으면(없어도) 그 자리와 앞서 열지 못하고 남은 자리를 지운다. 252차(여러 창): 열쇠 앞은 서비스 워커가 둔 시각(36진 — tools/sw-source.mjs putShare)이라
      // 지금 앞뒤 10분 안의 다른 자리는 둔다 — 전에는 모두 지워, 거의 같이 공유한 다른 창이 제 파일을 찾지 못했다
      const at = (ms: number): string => SHARE + (Date.now() + ms).toString(36);
      await run('readwrite', (s) => {
        s.delete(SHARE + key);
        s.delete(IDBKeyRange.bound(SHARE, at(-6e5)));
        s.delete(IDBKeyRange.bound(at(6e5), `${SHARE}\uffff`));
        return null;
      });
      return v?.files ?? null;
    },
  };
}
