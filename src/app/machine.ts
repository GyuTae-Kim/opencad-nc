/**
 * 621차: 이 브라우저에 기억한 기계들(618차 — 축의 범위 · 원점 · 공구 길이, 620차 — 반경 보정 값). 넣는 칸은 reach-ui.ts이고, 깎기도 보정 값을 읽는다(comp-ui.ts).
 */
import type { ReachSetup } from '../reach';
import { readBook, type Book } from './book-ui';
import { plain, saveValue, type Xyz } from './settings';

const KEY = 'opencad-nc.machines';
/** 받는 값의 크기(정보 탭의 좌표 칸과 같은 범위). 정보 탭의 조각을 부르지 않는다: 그 조각을 받지 못해도 깎기는 켜져야 한다 */
const FAR = 1e5;
export const none = (): Xyz => [null, null, null];
const xyz = (v: unknown): Xyz => (Array.isArray(v) ? ([0, 1, 2].map((k) => (typeof v[k] === 'number' && Math.abs(v[k]) <= FAR ? v[k] : null)) as Xyz) : none());
const table = (v: unknown): Record<string, Xyz> => (plain(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (k.length <= 64 ? [[k, xyz(x)]] : []))) : {});
/** 저장한 것이나 받은 파일 → 쓸 수 있는 것만 */
export const machine = (v: unknown): ReachSetup => {
  const o = plain(v) ? v : {};
  return { min: xyz(o.min), max: xyz(o.max), home: xyz(o.home), origins: table(o.origins), lengths: table(o.lengths), radii: table(o.radii) };
};
const read = (): Book<ReachSetup> => {
  const { use, list } = readBook(KEY, machine);
  return { use, list };
};
/** 처음 물을 때 읽는다 */
export const shop: { book: Book<ReachSetup> | null; get(): Book<ReachSetup>; save(next: Book<ReachSetup>): void } = {
  book: null,
  get: () => (shop.book ??= read()),
  save: (next) => {
    const was = shop.book!;
    shop.book = next;
    saveValue(KEY, next, was, read);
  },
};
/** 지금 고른 기계에 넣은 반경 보정 값(반지름, 문서의 단위). 없으면 null */
export function machineRadius(slot: string, inch: boolean): number | null {
  const { use, list } = shop.get();
  const v = list[use]?.radii?.[slot]?.[2];
  return typeof v === 'number' ? v / (inch ? 25.4 : 1) : null;
}
