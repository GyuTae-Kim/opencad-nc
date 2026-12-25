/**
 * 615차: 고치던 줄을 이 브라우저에 남긴다 — 최근 문서와 같은 데이터베이스(recent.ts)에 `edit:<최근 문서 열쇠>`로. 최근 문서를 지우면 함께 지워진다.
 * 휴대폰 브라우저가 뒤로 간 탭을 버렸다 다시 읽어도, 같은 파일을 다시 열면 이어서 고칠 수 있다(doc-late.ts recallEdit — 묻고 나서).
 * 저장소를 쓸 수 없으면(비공개 창 · 용량 부족) 조용히 넘어간다. 고친 글은 화면에 그대로 있고 새 파일로 저장할 수 있다.
 */
import type { SavedEdit } from '../edit';
import { indexedDbBackend, recentId } from './recent';

/** 같은 파일인지 보는 표식(FNV-1a 32비트) — 이름과 크기가 같아도 글이 다르면 되살리지 않는다 */
export function hashOf(b: Uint8Array): number {
  let x = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) x = Math.imul(x ^ b[i]!, 0x01000193);
  return x >>> 0;
}

const EDIT = 'edit:';
/** 남겨 두는 문서의 수. 넘으면 오래된 것부터 지운다 */
const MOST = 16;

type Kept = SavedEdit & { time: number };

export const editStore = {
  async read(name: string, size: number): Promise<SavedEdit | null> {
    try {
      return ((await indexedDbBackend()?.run!('readonly', (s) => s.get(EDIT + recentId(name, size)))) as Kept | undefined) ?? null;
    } catch {
      return null;
    }
  },
  /** v가 null이면 지운다 */
  async write(name: string, size: number, v: SavedEdit | null): Promise<void> {
    const id = EDIT + recentId(name, size);
    try {
      await indexedDbBackend()?.run!('readwrite', (s) => {
        if (!v) return s.delete(id) as IDBRequest;
        s.put({ ...v, time: Date.now() } satisfies Kept, id);
        const all = IDBKeyRange.bound(EDIT, `${EDIT}\uffff`);
        const keys = s.getAllKeys(all);
        keys.onsuccess = () => {
          if (keys.result.length <= MOST) return;
          const kept = s.getAll(all);
          kept.onsuccess = () => {
            const old = (kept.result as Kept[]).map((x, k): [number, IDBValidKey] => [x.time, keys.result[k]!]).sort((a, b) => a[0] - b[0]);
            for (const [, key] of old.slice(0, old.length - MOST)) s.delete(key);
          };
        };
        return keys as IDBRequest;
      });
    } catch {
      /* 위 */
    }
  },
};
