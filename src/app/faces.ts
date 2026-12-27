/**
 * 584차: 깎기 탭(sim.ts)과 작업 시트(sheet.ts)가 함께 쓰는 면의 이름과 자동 소재, 기억한 공구 표 — 화면과 종이의 글과 상자가 갈리지 않게 한곳에 둔다. 둘 다 늦게 받는 조각이다.
 */
import { FLAG_OFF_WORK, type NcFace } from '../model';
import { faceBack, faceMoves, type FaceRow } from '../sim/face';
import { cutBox, defaultStock, type SimBox, type SimSkip } from '../sim/setup';
import { tiltOf } from '../tooldir';
import type { NcDoc } from './doc';
import { fmtNum, fmtPt } from './format';
import type { NcPayload } from './protocol';
import { storedObject } from './settings';

/** 깎기 탭에서 고친 공구 표(지름·날 끝)의 열쇠 */
export const TOOLS_KEY = 'opencad-nc.sim.tools';
/** 선반의 것(파일 이름마다 — turn-ui.ts) */
export const TURN_KEY = `${TOOLS_KEY.slice(0, -5)}turn`;

/** 634차: 깎는 힘과 동력(power-ui.ts) — 문서마다 고른 재료와 기계. 이 문서에 넣은 적이 있나(작업 시트가 그 조각을 받을지 정한다) */
export const POWER_KEY = 'opencad-nc.power';
/** 636차: 첫 제품에서 잰 치수(gauge-ui.ts) */
export const GAUGE_KEY = 'opencad-nc.gauge';
/** 637차: 문서마다 넣은 거칠기(finish-ui.ts) */
export const FINISH_KEY = 'opencad-nc.finish';
export const powerSaved = (name: string): boolean => Object.hasOwn(readJson<{ docs?: object }>(POWER_KEY, {}).docs ?? {}, name);

/**
 * 287차: 칸 묶음만 기본값 위에 펼친다(settings.ts storedObject — 배열·글·수·null·깨진 글은 기본값). 전에는 거르지 않아 공구 표 배열의 차례가 공구 번호
 * (T1 지름 = 배열 둘째 값 — 깎기에 들어감)로, JSON 글은 글자마다 칸(20만 자면 20만 칸 — 「기억 지우기」가 켜지고 바꾸면 다시 썼다)으로 읽혔다
 */
export function readJson<T>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...storedObject(localStorage.getItem(key)) } as T;
  } catch {
    /* 저장소를 못 쓰는 환경 */
  }
  return fallback;
}

/** 582차: 면을 알아보는 글 — 다시 읽어도 같은 면이면 같다 */
export const faceKey = (f: NcFace): string => (f.turn ? `turn ${f.turn.join(' ')} ${f.wcs}` : f.wcs < 0 ? 'up' : `dir ${f.dir.map((v) => Math.round(v * 1e4) / 1e4 + 0).join(' ')} ${f.wcs}`);

/** 582차: 면 이름 — 회전축을 돌린 각이나 공구가 기운 각과 방향. 작업 좌표계(wcs)는 갈라 볼 것이 있을 때만 */
export function faceName(f: NcFace, wcs: string | null): string {
  if (f.wcs < 0) return '똑바로 선 면';
  const name = f.turn ? `회전축 ${f.turn.map((v, k) => (v ? `${'ABC'[k]}${fmtNum(v)}°` : '')).filter(Boolean).join(' ')}` : `공구 기움 ${fmtNum(tiltOf(f.dir), 1)}° (${fmtPt(f.dir)})`;
  return wcs ? `${name} · ${wcs}` : name;
}
/** 면들이 쓰는 작업 좌표계가 둘 이상인가(이름에 좌표계를 적는다) */
export const manyWcs = (rows: readonly FaceRow[]): boolean => new Set(rows.map((r) => r.face.wcs).filter((v) => v >= 0)).size > 1;

/** 582차: 면 하나의 자동 소재(그 면의 좌표)와, 그 면만 남긴 이동 표시 */
export function faceStock(nc: Pick<NcPayload, 'moves' | 'arcs' | 'units' | 'stock' | 'cutBounds'> & { faces: NonNullable<NcPayload['faces']> }, row: FaceRow, maxToolRadius: number): { flags: Uint16Array; skip: SimSkip | null; back: Float64Array | null; stock: SimBox | null } {
  const m = nc.moves;
  const { flags, skip } = faceMoves(m, nc.faces, row.id);
  const back = faceBack(row.face);
  const only = { ...m, flags };
  const own = cutBox(only, nc.arcs, 0, back);
  // 581차: 똑바로 선 면의 옆과 바닥은 기운 절삭까지(자리를 아는 것만), 윗면은 똑바로 선 절삭으로. 582차: 다른 면은 그 면의 절삭만 담는다(공작물 상자는 0도의 것이라 쓰지 않는다)
  const bounds = row.id ? { cutBounds: own, back, z0: row.face.top } : { stock: nc.stock ?? null, ...(skip ? { cutBounds: cutBox(m, nc.arcs, FLAG_OFF_WORK), upBounds: own } : { cutBounds: nc.cutBounds ?? null }) };
  return { flags, skip, back, stock: defaultStock({ ...bounds, units: nc.units, moves: only }, maxToolRadius) };
}

/** 공구 이름과, 그것이 파일 글이면(이름으로 부른 공구 — 번호 100000부터) 한 번 더 */
export function toolName(d: Pick<NcDoc, 'nc'>, n: number): [name: string, named?: string] {
  const named = n >= 100000 ? d.nc?.tools.find((x) => x.number === n)?.name || undefined : undefined;
  return [named ?? (n >= 100000 ? '—' : n >= 0 ? `T${n}` : '공구 없음'), named];
}
