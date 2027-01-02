/**
 * 646차: 새 프로그램의 줄을 적는 것(순수 셈) — 남은 살 깎기(rest-write.ts)에서 떼어 가공 짓기(craft-write.ts)와 함께 쓴다.
 *
 * 수는 적을 자리(mm 0.001 · inch 0.0001)로 먼저 반올림하고, 다음 이동은 그 반올림한 자리에서 잰다. 적은 이동을 plan에 모아 두어, 지은 글을 다시 읽은 것과 하나하나 견줄 수 있게 한다.
 */
import { MOVE_ARC, MOVE_RAPID } from './model';

/** 적으려던 이동 하나 */
export interface Planned {
  kind: number;
  x: number;
  y: number;
  z: number;
  feed: number;
  arc?: { cx: number; cy: number; sweep: number };
}

/** 컨트롤러 화면에 나오는 글자만(괄호는 주석을 끊는다) */
export const plainText = (t: string): string => t.normalize('NFKD').replace(/[^\x20-\x7e]|[();%~"]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 40);

export class NcWriter {
  readonly lines: string[] = [];
  readonly plan: Planned[] = [];
  readonly digits: number;
  /** 지금 공구가 있는 데(적은 값) */
  now = { x: 0, y: 0, z: 0 };
  constructor(readonly hei: boolean, readonly sie: boolean, readonly inch: boolean) {
    this.digits = inch ? 4 : 3;
  }
  put(...l: string[]): void {
    for (const x of l) this.lines.push(x);
  }
  /** 적을 자리로 */
  at(v: number): number {
    return Number(v.toFixed(this.digits)) + 0;
  }
  /** 자리와 이송의 수 */
  num(v: number): string {
    const q = String(this.at(v));
    return this.hei ? `${v < 0 && this.at(v) !== 0 ? '' : '+'}${q}` : this.sie || q.includes('.') ? q : `${q}.`;
  }
  plain(v: number): string {
    return String(Number(v.toFixed(4)));
  }
  say(x: string): string {
    return this.hei || this.sie ? `; ${x}` : `(${x})`;
  }
  /** 적을 이송. Heidenhain의 인치 프로그램은 F를 1/10 inch/min으로 읽는다(heidenhain.ts 522차 — TNC 620 사용 설명서) */
  rate(feed: number): number {
    return this.hei && this.inch ? feed * 10 : feed;
  }
  /** 이송의 낱말 */
  f(feed: number): string {
    return this.hei || this.sie ? ` F${this.plain(this.rate(feed))}` : ` F${this.num(feed)}`;
  }
  /** 이동 한 줄(적을 자리로 반올림한 끝점). 이미 그 자리면 적지 않는다 */
  go(kind: number, x: number, y: number, z: number, feed: number, arc?: Planned['arc']): void {
    const { now, hei } = this;
    if (x === now.x && y === now.y && z === now.z) return;
    this.plan.push({ kind, x, y, z, feed, ...(arc ? { arc } : {}) });
    const [dx, dy, dz] = [x !== now.x, y !== now.y, z !== now.z];
    const n = (v: number): string => this.num(v);
    const f = kind === MOVE_RAPID ? '' : this.f(feed);
    if (arc) {
      const ccw = arc.sweep > 0;
      if (hei) this.put(`CC X${n(arc.cx)} Y${n(arc.cy)}`, dz ? `CP IPA${n((arc.sweep * 180) / Math.PI)} IZ${n(this.at(z - now.z))} ${ccw ? 'DR+' : 'DR-'} R0${f}` : `C X${n(x)} Y${n(y)} ${ccw ? 'DR+' : 'DR-'} R0${f}`);
      else this.put(`${ccw ? 'G3' : 'G2'} X${n(x)} Y${n(y)}${dz ? ` Z${n(z)}` : ''} I${n(this.at(arc.cx) - now.x)} J${n(this.at(arc.cy) - now.y)}${f}`);
    } else {
      const to = `${dx ? ` X${n(x)}` : ''}${dy ? ` Y${n(y)}` : ''}${dz ? ` Z${n(z)}` : ''}`;
      this.put(hei ? `L${to} R0${kind === MOVE_RAPID ? ' FMAX' : f}` : `${kind === MOVE_RAPID ? 'G0' : 'G1'}${to}${f}`);
    }
    this.now = { x, y, z };
  }
  /** 적을 자리로 반올림한 중심. 두 끝까지의 반지름이 한 칸 가까이 어긋나면(기계가 알람을 낼 수 있다) 곁의 것 가운데 고른 것으로 */
  middle(x: number, y: number, cx: number, cy: number, now: { x: number; y: number } = this.now): { cx: number; cy: number } {
    const { digits } = this;
    let best = { cx: this.at(cx), cy: this.at(cy) };
    let least = Infinity;
    // 가장 가까운 자리에서 두 반지름이 맞으면 곁의 것을 볼 것이 없다(답은 아래와 같다)
    const half = 0.49 * 10 ** -digits;
    if (Math.abs(best.cx - cx) < half && Math.abs(best.cy - cy) < half && Math.abs(Math.hypot(now.x - best.cx, now.y - best.cy) - Math.hypot(x - best.cx, y - best.cy)) <= 0.7 * 10 ** -digits) return best;
    // 656차: 적을 자리로 맞추는 일이 가장 느리다. 아홉 자리의 X와 Y는 셋씩뿐이다
    const [us, vs] = [best.cx, best.cy].map((c) => [-1, 0, 1].map((i) => this.at(c + i * 10 ** -digits))) as [number[], number[]];
    for (const u of us)
      for (const v of vs) {
        const off = 10 * Math.max(0, Math.abs(Math.hypot(now.x - u, now.y - v) - Math.hypot(x - u, y - v)) - 0.7 * 10 ** -digits) + Math.hypot(u - cx, v - cy);
        if (off < least - 1e-12) [best, least] = [{ cx: u, cy: v }, off];
      }
    return best;
  }
  /** 648차: 그 두 끝을 고른 중심에서 보아 두 반지름이 한 칸 가까이 어긋나는가. 지름이 홀수 칸인 반원은 어느 중심으로도 그렇다 */
  private skewed(x: number, y: number, cx: number, cy: number, now: { x: number; y: number } = this.now): boolean {
    const c = this.middle(x, y, cx, cy, now);
    return Math.abs(Math.hypot(now.x - c.cx, now.y - c.cy) - Math.hypot(x - c.cx, y - c.cy)) > 0.75 * 10 ** -this.digits;
  }
  /**
   * 648차: 비스듬히 도는 원호를 끝점 (x, y)까지(반 바퀴 안). Heidenhain의 CP는 끝점이 아니라 도는 각을 적으므로, 적은 각만큼 돌면 끝점에 떨어지는 중심을 다시 잡는다:
   * 원호를 몇 개 이어도 반올림이 쌓이지 않는다
   */
  coil(x: number, y: number, z: number, { cx, cy, sweep }: NonNullable<Planned['arc']>, feed: number): void {
    const { now, hei } = this;
    const [u, v] = [this.at(x), this.at(y)];
    if (!hei) {
      if (Math.abs(sweep) > 1 && this.skewed(u, v, cx, cy)) {
        const [r, a] = [Math.hypot(x - cx, y - cy), Math.atan2(y - cy, x - cx) - sweep / 2];
        this.coil(cx + r * Math.cos(a), cy + r * Math.sin(a), this.at((now.z + z) / 2), { cx, cy, sweep: sweep / 2 }, feed);
        return this.coil(x, y, z, { cx, cy, sweep: sweep / 2 }, feed);
      }
      if (this.skewed(u, v, cx, cy)) {
        // 659차: 나눌 수도 없이 짧은 나선에서 곁의 어느 중심으로도 두 반지름이 맞지 않으면(인치로 적은 반지름 2 mm쯤의 원호), 끝점을 한 칸 비켜 맞춘다. 다음 이동은 적은 끝점에서 이어진다
        const by = [-1, 0, 1].map((i) => i * 10 ** -this.digits);
        const ends = by.flatMap((i) => by.map((j) => [this.at(u + i), this.at(v + j)] as const)).filter(([p, q]) => !this.skewed(p, q, cx, cy));
        const off = ([p, q]: readonly [number, number]): number => Math.hypot(p - x, q - y);
        if (ends.length) {
          const [p, q] = ends.reduce((a, b) => (off(b) < off(a) ? b : a));
          return this.go(MOVE_ARC, p, q, z, feed, { ...this.middle(p, q, cx, cy), sweep });
        }
      }
      return this.go(MOVE_ARC, u, v, z, feed, { ...this.middle(u, v, cx, cy), sweep });
    }
    const turn = (this.at((sweep * 180) / Math.PI) * Math.PI) / 180;
    const k = 1 / (2 * Math.tan(turn / 2));
    const [mx, my] = [this.at((now.x + u) / 2 - (v - now.y) * k), this.at((now.y + v) / 2 + (u - now.x) * k)];
    const [c, s, dx, dy] = [Math.cos(turn), Math.sin(turn), now.x - mx, now.y - my];
    // 적을 자리에 떨어졌으면 그 수로: 다음 줄이 같은 자리로 가는 이동을 또 적지 않는다
    const snap = (q: number): number => (Math.abs(this.at(q) - q) < 1e-6 ? this.at(q) : q);
    this.go(MOVE_ARC, snap(mx + dx * c - dy * s), snap(my + dx * s + dy * c), z, feed, { cx: mx, cy: my, sweep: turn });
  }
  /** 높이가 그대로인 원호를 끝점 (x, y)까지. 반 바퀴가 넘으면 나눈다(두 끝과 가운데로 하나로 정해지게) */
  bend(x: number, y: number, z: number, { cx, cy, sweep }: NonNullable<Planned['arc']>, feed: number): void {
    let n = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI - 1e-6));
    const [r, a1] = [Math.hypot(x - cx, y - cy), Math.atan2(y - cy, x - cx)];
    const at = (i: number): [number, number] => {
      const g = a1 - (sweep * (n - i)) / n;
      return i === n ? [this.at(x), this.at(y)] : [this.at(cx + r * Math.cos(g)), this.at(cy + r * Math.sin(g))];
    };
    // 두 반지름이 어긋나는 토막이 있으면 한 번 더 나눈다
    let [px, py] = [this.now.x, this.now.y];
    for (let i = 1, k = n; i <= k; i++) {
      const [u, v] = at(i);
      if (Math.abs(sweep) / k > 1 && this.skewed(u, v, cx, cy, { x: px, y: py })) n = 2 * k;
      if (n > k) break;
      [px, py] = [u, v];
    }
    for (let i = 1; i <= n; i++) {
      const [u, v] = at(i);
      this.go(MOVE_ARC, u, v, this.at(z), feed, { ...this.middle(u, v, cx, cy), sweep: sweep / n });
    }
  }
}
