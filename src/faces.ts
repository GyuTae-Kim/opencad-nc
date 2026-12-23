/**
 * 면(공구 방향)마다의 이동(582차): 회전축을 돌려 세우거나 기울인 평면에 공구를 맞춘 프로그램은 면 하나만 보면 공구가 수직이라 3축 높이 지도로 깎을 수 있다.
 * 해석기(emitter.ts)가 이동을 쌓을 때마다 지금 자세를 넘기고, 여기서 자세를 면 번호로 바꿔 구간으로 적는다. 0번은 똑바로 선 면이고 -1은 어느 면도 아닌 이동이다.
 *
 * 면이 아닌 것(정한 것 — 깎지 않고 센다): 회전축이 직선 축과 함께 도는 이동, 방향이나 좌표를 모르는 이동, 면이 바뀐 뒤 출발점을 모르는 이동.
 * 출발점: 평면을 켜거나 끄면 기계는 서 있어도 적힌 좌표가 달라진다. 화면 경로는 앞 자리에서 이어 그리지만 공구가 실제로 지난 길이 아니라, 그 이동을 깎으면 소재에
 * 없는 구멍이 난다(`G68.2 … G53.1` 뒤의 `G0 X Y` · `Z50`). 그래서 세 축을 다시 적거나 옮길 때까지는 어느 면에도 넣지 않는다.
 *
 * 작업 좌표계: 똑바로 선 면은 전처럼 나누지 않고, 나머지는 좌표계마다 면을 나눈다. 원점 값은 기계의 표에 있어 글로는 두 좌표계 사이의 거리를 모르므로 한 소재에 겹치면 틀린다.
 */
import { applyAffine, invertAffine, type Affine } from './affine';
import type { NcFace, NcFaces } from './model';

/** 자세의 종류: 똑바로 섬 · 모름(면이 아님) · 방향을 아는 공작물 좌표(평면·벡터·끝점 제어) · 회전축이 멈춘 각 */
export const STAND_UP = 0;
export const STAND_LOST = 1;
export const STAND_DIR = 2;
export const STAND_TURN = 3;
/** 좌표의 종류: 적힌 직선 축 값 그대로 · 공구 끝을 붙드는 제어(회전축이 돌아도 자리가 그대로) · 기울인 좌표계 */
export const AXES_RAW = 0;
export const AXES_TIP = 1;
export const AXES_FRAME = 2;

/** 자세: 종류, 방향(길이 1)이나 각 셋(0 이상 360 미만), 좌표의 종류 */
export type Stance = readonly [kind: number, a: number, b: number, c: number, axes: number];
export const UP_STANCE: Stance = [STAND_UP, 0, 0, 1, AXES_RAW];

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-5;
export const sameStand = (a: Stance, b: Stance): boolean => a[0] === b[0] && near(a[1], b[1]) && near(a[2], b[2]) && near(a[3], b[3]);

/** 각(도) → 0 이상 360 미만 */
export const wholeTurn = (deg: number): number => {
  const r = Math.round((((deg % 360) + 360) % 360) * 1e6) / 1e6;
  return r === 360 ? 0 : r;
};

/** 방향 n이 Z인 좌표계(화면 ← 면). x가 있으면 그 축을 면에 눕혀 X로, 없으면 X는 수평(Z × n)이다 — A로만 기운 면은 그 각의 평면 좌표와 같다 */
export function faceFrame(n: readonly number[], at: ArrayLike<number>, x?: readonly number[]): Affine {
  const [nx, ny, nz] = [n[0]!, n[1]!, n[2]!];
  let u = x ?? [-ny, nx, 0];
  const d = u[0]! * nx + u[1]! * ny + u[2]! * nz;
  u = [u[0]! - d * nx, u[1]! - d * ny, u[2]! - d * nz];
  const l = Math.hypot(u[0]!, u[1]!, u[2]!);
  const [ux, uy, uz] = l > 1e-9 ? [u[0]! / l, u[1]! / l, u[2]! / l] : [1, 0, 0];
  const v = [ny * uz - nz * uy, nz * ux - nx * uz, nx * uy - ny * ux];
  return Float64Array.from([ux, v[0]!, nx, uy, v[1]!, ny, uz, v[2]!, nz, at[0]!, at[1]!, at[2]!]);
}

/** 해석하며 면을 모은다 */
export class FaceLog {
  /** [이동 번호, 면 번호]의 나열 — 앞의 이동은 모두 똑바로 섰다 */
  private readonly runs: number[] = [0, 0];
  private readonly list: NcFace[] = [{ dir: [0, 0, 1], wcs: -1, top: 0 }];
  private readonly inv: (Affine | null)[] = [null];
  private readonly ids = new Map<string, number>();
  private last: Stance;
  private wcs: number;
  private id = 0;
  /** 마지막으로 본 평면(원점의 높이를 다시 볼 때를 안다) */
  private view = -1;
  /** 자리를 아는 축의 비트(면이 바뀌어 출발점을 모르면 0부터 다시) */
  private known: number;
  /** 587차: NcFaces.loose */
  private readonly loose: number[] = [];
  /** 똑바로 선 채 작업 좌표계만 바꿈: 새 좌표의 자리는 몰라도 0번 면은 581차처럼 이어서 깎는다. 면을 벗어나면 아는 축만 남는다 */
  private open: boolean;

  /** 여기까지는 똑바로 섰다 — 그 자세와 좌표계, 그 좌표계에서 자리를 아는 축 */
  constructor(last: Stance, wcs: number, known: number) {
    this.last = last;
    this.wcs = wcs;
    this.known = known;
    this.open = known !== 7;
  }

  private put(i: number, id: number): void {
    const r = this.runs;
    if (r[r.length - 1] === id) return;
    if (r[r.length - 2] === i) r.length -= 2;
    if (r.length && r[r.length - 1] === id) return;
    r.push(i, id);
  }

  private find(s: Stance, wcs: number, view: number, frame: () => Affine | null): number {
    if (s[0] === STAND_UP) return 0;
    if (s[0] === STAND_LOST) return -1;
    const key = [wcs, s[0], ...s.slice(1, 4).map((v) => Math.round(v * 1e5) + 0)].join();
    let id = this.ids.get(key);
    if (id === undefined) {
      const f = frame();
      this.ids.set(key, (id = this.list.length));
      this.list.push({ dir: f ? [f[2]!, f[5]!, f[8]!] : [0, 0, 1], wcs, top: 0, ...(s[0] === STAND_TURN ? { turn: [s[1], s[2], s[3]] } : {}), ...(f ? { frame: Array.from(f) } : {}) });
      this.inv.push(f && invertAffine(f));
    } else if (view !== this.view && this.inv[id]) {
      // 방향이 같은 평면이 여럿이면(구멍마다 원점을 옮긴 평면) 한 면이다. 소재 윗면을 정할 때 볼 가장 높은 원점을 둔다
      const f = frame();
      const o = [0, 0, 0];
      if (f) applyAffine(this.inv[id]!, f.subarray(9), o);
      const e = this.list[id]!;
      e.top = Math.max(e.top, o[2]!);
    }
    this.view = view;
    return id;
  }

  /** 자세 s, 좌표계 wcs에서 좌표를 적었다: 앞 자리를 새 좌표로도 아는지 정한다. 이미 그 자리라 이동이 없는 블록에도 부른다 */
  enter(s: Stance, wcs: number): void {
    const p = this.last;
    const same = s === p || sameStand(s, p);
    const up = s[0] === STAND_UP;
    if (wcs !== this.wcs) {
      this.open = up && p[0] === STAND_UP && (this.open || this.known === 7);
      this.known = 0;
    } else if (s !== p && !(up && p[0] === STAND_UP) && !(same && s[0] !== STAND_LOST) && (s[4] !== p[4] || s[4] === AXES_FRAME)) this.known = 0;
    if (!up) this.open = false;
    if (!same || wcs !== this.wcs) this.id = -2;
    this.last = s;
    this.wcs = wcs;
  }

  /**
   * 이동 i(적는 좌표의 축으로 d만큼 — emitter.ts written)를 자세 s에서 쌓았다. turning = 이 이동 동안 회전축이 돈다(끝에서 s가 된다),
   * set = 블록에 적은 축의 비트, hold = 도그레그 조각의 가운데(축을 아는 것은 마지막 조각 뒤), fresh = 앞 자리를 몰라 그리기 시작한 첫 이동
   */
  note(i: number, s: Stance, wcs: number, turning: boolean, d: readonly [number, number, number], set: number, hold: boolean, fresh: boolean, view: number, frame: () => Affine | null): void {
    this.enter(s, wcs);
    if (fresh) {
      this.known = 0;
      this.open = false;
    }
    if (turning) this.id = -2;
    else if (this.id === -2 || view !== this.view) this.id = this.find(s, wcs, view, frame);
    this.put(i, !turning && (this.known === 7 || this.open) ? this.id : -1);
    if (!hold) this.settle(d, set);
    if (!hold && s[0] === STAND_DIR && s[4] === AXES_FRAME && this.known !== 7) this.loose.push(i + 1, this.known, s[1], s[2], s[3]);
  }

  /** 적은 축과 옮긴 축의 자리를 안다(도그레그 급속은 다 간 뒤에 부른다) */
  settle(d: readonly [number, number, number], set: number): void {
    if (this.known !== 7) this.known |= d.reduce((b, v, k) => (Math.abs(v) > 1e-7 ? b | (1 << k) : b), set);
  }

  /** 적는 좌표의 축이 돌았다: 두 축만 알던 자리는 새 축으로는 모른다 */
  turned(): void {
    if (this.known !== 7) this.known = 0;
  }

  finish(count: number): NcFaces | undefined {
    const r = this.runs;
    while (r.length > 2 && r[r.length - 2]! >= count) r.length -= 2;
    if (r.length === 2 && r[1] === 0) return undefined;
    const pick = (k: number): Int32Array => Int32Array.from({ length: r.length / 2 }, (_, i) => r[i * 2 + k]!);
    const l = this.loose;
    while (l.length && l[l.length - 5]! > count) l.length -= 5;
    return { move: pick(0), face: pick(1), list: this.list, ...(l.length ? { loose: Float64Array.from(l) } : {}) };
  }
}
