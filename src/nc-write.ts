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
  middle(x: number, y: number, cx: number, cy: number): { cx: number; cy: number } {
    const { now, digits } = this;
    let best = { cx: this.at(cx), cy: this.at(cy) };
    let least = Infinity;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const [u, v] = [this.at(this.at(cx) + i * 10 ** -digits), this.at(this.at(cy) + j * 10 ** -digits)];
        const off = 10 * Math.max(0, Math.abs(Math.hypot(now.x - u, now.y - v) - Math.hypot(x - u, y - v)) - 0.7 * 10 ** -digits) + Math.hypot(u - cx, v - cy);
        if (off < least - 1e-12) [best, least] = [{ cx: u, cy: v }, off];
      }
    return best;
  }
  /** 높이가 그대로인 원호를 끝점 (x, y)까지. 반 바퀴가 넘으면 나눈다(두 끝과 가운데로 하나로 정해지게) */
  bend(x: number, y: number, z: number, { cx, cy, sweep }: NonNullable<Planned['arc']>, feed: number): void {
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI - 1e-6));
    const [r, a1] = [Math.hypot(x - cx, y - cy), Math.atan2(y - cy, x - cx)];
    for (let i = 1; i <= n; i++) {
      const g = a1 - (sweep * (n - i)) / n;
      const [u, v] = i === n ? [this.at(x), this.at(y)] : [this.at(cx + r * Math.cos(g)), this.at(cy + r * Math.sin(g))];
      this.go(MOVE_ARC, u, v, this.at(z), feed, { ...this.middle(u, v, cx, cy), sweep: sweep / n });
    }
  }
}
