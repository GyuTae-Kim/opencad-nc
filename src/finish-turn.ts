/**
 * 637차: 선반의 이론 거칠기 — 다 깎은 옆 모습(src/sim/turn-shape.ts)의 겉을 따라가며, 그 자리를 마지막에 남긴 날과 한 바퀴의 이송을 찾는다(순수 셈 — 식은 src/finish.ts, 화면은 src/app/finish-ui.ts).
 *
 * 길이 아니라 **남은 겉**에서 시작한다. 다듬기가 닿지 않아 황삭이 남은 자리와, 뒤에서 더 깊이 지나간 자리가 저절로 갈린다.
 * 겉의 점에서 노즈 R만큼 떨어진 데를 노즈의 중심이 겉과 나란히 지났으면 그 이동이 남긴 면이다. 같은 겉을 여러 번 지났으면 자취가 겹치므로 가장 고운 것보다 거칠지 않다.
 * 654차: 다른 길이 겉에서 g만큼 위를 나란히 지나 골의 꼭대기만 깎았으면, 남은 골은 g에 그 길의 골을 더한 것보다 높지 않다(전에는 그 길을 보지 않아 47.5 µm를 53.6으로 말했다). 길의 끝에서는 그 길이 겉과 나란하지 않아 낮추지 못하므로, 그런 이동의 값은 「그보다 높지 않음」(most)이라고 적는다.
 *
 * | 셈하지 않는 것 | 까닭 |
 * |---|---|
 * | 노즈 R이 0이거나 모르는 날 | 골의 높이를 날의 각이 정한다 |
 * | 홈 · 절단 · 앞면 홈 날, 드릴이 낸 면 | 곧은 날이 고르거나 다른 식이다 |
 * | 나사 | 골이 나사산이다 |
 * | 옆날이 낸 면 | 노즈가 아니라 곧은 날이 지났다 |
 * | 귀에 남은 노즈의 R | 날 끝의 꼴 그대로다(거칠기로 세지 않는다) |
 *
 * 분당 이송이면 그 자리의 회전수로 나눈다. 주속 일정이면 지름이 큰 데서 회전이 느려져 한 바퀴의 이송이 커지고, 최고 회전수에 걸린 데서는 그 회전수다.
 *
 * 일의 양: 겉의 점 × 그 자리의 칸에 든 길의 조각 수.
 */
import { LATHE_TIP } from './comp';
import { addLack, addSpot, heightAt, noFinish, type FinishKind, type FinishLack, type FinishResult, type FinishSpot } from './finish';
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_RAPID } from './model';
import { STEP } from './place';
import { eachChord, type SimMoves } from './sim/engine';
import type { TurnTool } from './sim/turn';
import type { TurnLoop } from './sim/turn-shape';
import { SKIN_RAW } from './sim/turn-solid';

interface TurnFinish {
  loops: readonly TurnLoop[];
  /** 길(X는 반지름. 홈의 큰 귀는 옮긴 것 — turn-setup.ts turnPoints) */
  moves: SimMoves;
  /** 보정을 켠 이동의 노즈 중심 경로(turn-setup.ts turnComp) */
  comp: { at: Int32Array; seg: Float64Array } | null;
  tools: ReadonlyMap<number, TurnTool>;
  /** 한 바퀴의 이송(turn-setup.ts turnFeeds)과, 분당 이송(문서 단위/분 — 회전당 이송이면 0) */
  feed: Float32Array;
  perMin: Float32Array;
  spins: Record<'spin' | 'css' | 'cap', Float32Array>;
  /** 나사를 깎는 이동 [처음, 끝) 짝 */
  threads: ArrayLike<number>;
  inch: boolean;
}

/** 길의 조각 하나(노즈의 중심) */
interface Piece {
  move: number;
  z0: number;
  x0: number;
  z1: number;
  x1: number;
  /** 원호의 가운데(곧으면 NaN)와 반지름 */
  cz: number;
  cx: number;
  rho: number;
}

/** 그 자리의 한 바퀴 이송. 모르면 까닭 */
function revAt(g: Pick<TurnFinish, 'feed' | 'perMin' | 'spins' | 'inch'>, i: number, x: number): number | FinishLack {
  const f = g.perMin[i]!;
  const css = g.spins.css[i]!;
  if (f > 0 && css) {
    const free = (css * (g.inch ? 12 : 1000)) / (2 * Math.PI * Math.max(1e-9, Math.abs(x)));
    const cap = g.spins.cap[i]!;
    return f / (cap ? Math.min(cap, free) : free);
  }
  const rev = g.feed[i]!;
  return rev > 0 ? rev : rev < 0 ? 'spin' : 'feed';
}

export function* turnFinish(g: TurnFinish): Generator<void, FinishResult> {
  const { moves: m } = g;
  const out = noFinish();
  const mm = g.inch ? 1 / 25.4 : 1;
  /** 같은 자리로 보는 거리: 옆 모습과 길을 곧은 선으로 줄인 어긋남보다 크다 */
  const near = 0.004 * mm;
  const pieces: Piece[] = [];
  /** 노즈로 셈하지 않는 공구의 길과, 그 까닭 */
  const others: (Piece & { why: FinishLack; wide: number })[] = [];
  const thread = new Uint8Array(m.count);
  for (let k = 0; k < g.threads.length; k += 2) thread.fill(1, g.threads[k]!, g.threads[k + 1]!);
  for (let i = 0; i < m.count; i++) {
    if (i % STEP === STEP - 1) yield;
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST)) continue;
    const t = g.tools.get(m.tool[i]!);
    const a = m.arc[i]!;
    const arc = a >= 0 && m.arcPlane[a] === 1;
    const flip = m.points[i * 3]! + m.points[i * 3 + 3]! < 0 ? -1 : 1;
    const nose = !!t && t.kind === 'turn' && t.r > 0 && !thread[i];
    const [tz, tx] = nose ? (LATHE_TIP[t.tip] ?? LATHE_TIP[4]!) : [0, 0];
    const [dz, dx] = nose ? [tz * t.r, tx * t.r] : [0, 0];
    const [cz, cx] = arc ? [m.arcCenter[a * 3 + 2]!, flip * m.arcCenter[a * 3]!] : [NaN, NaN];
    const why: FinishLack = thread[i] ? 'thread' : !t || t.kind === 'live' || t.kind === 'none' ? 'live' : t.kind === 'drill' ? 'drill' : t.kind === 'turn' ? 'sharp' : 'wide';
    const wide = thread[i] ? 4 * mm : !t ? 0 : t.kind === 'drill' ? t.size / 2 : t.kind === 'groove' || t.kind === 'face' ? t.size + t.r : 0;
    const add = (z0: number, x0: number, z1: number, x1: number, own: boolean): void => {
      if (Math.hypot(z1 - z0, x1 - x0) < 1e-9) return;
      const [oz, ox] = own ? [0, 0] : [dz, dx];
      const p: Piece = { move: i, z0: z0 - oz, x0: x0 - ox, z1: z1 - oz, x1: x1 - ox, cz: NaN, cx: NaN, rho: 0 };
      if (arc) {
        // 보정으로 옮긴 길의 원호는 적힌 원호와 가운데가 같다. 귀를 도는 조각은 반지름이 노즈의 것이라 겉이 없다
        [p.cz, p.cx] = own ? [cz, cx] : [cz - oz, cx - ox];
        p.rho = Math.hypot((p.z0 + p.z1) / 2 - p.cz, (p.x0 + p.x1) / 2 - p.cx);
        const ends = Math.hypot(p.z0 - p.cz, p.x0 - p.cx);
        if (Math.abs(ends - p.rho) > 0.01 * mm) [p.cz, p.rho] = [NaN, 0];
        else p.rho = ends;
      }
      if (nose) pieces.push(p);
      else others.push({ ...p, why, wide });
    };
    const own = nose && g.comp && g.comp.at[i + 1]! > g.comp.at[i]!;
    if (own) for (let q = g.comp!.at[i]!; q < g.comp!.at[i + 1]!; q++) add(...([0, 1, 2, 3].map((k) => g.comp!.seg[q * 4 + k]!) as [number, number, number, number]), true);
    else eachChord(m, i, 1, 0.0005 * mm, (ax, _ay, az, bx, _by, bz) => void add(az, flip * ax, bz, flip * bx, false));
  }
  if (!g.loops.length || !(pieces.length + others.length)) return out;

  // ── 자리마다 지나간 조각(칸) ──
  let [z0, z1, x0, x1, long] = [Infinity, -Infinity, Infinity, -Infinity, 0];
  for (const p of pieces) {
    [z0, z1] = [Math.min(z0, p.z0, p.z1), Math.max(z1, p.z0, p.z1)];
    [x0, x1] = [Math.min(x0, p.x0, p.x1), Math.max(x1, p.x0, p.x1)];
    long += Math.hypot(p.z1 - p.z0, p.x1 - p.x0);
  }
  const size = Math.max((z1 - z0) / 400, (x1 - x0) / 400, long / 1e6, 0.05 * mm);
  const [nz, nx] = pieces.length ? [Math.floor((z1 - z0) / size) + 1, Math.floor((x1 - x0) / size) + 1] : [1, 1];
  const cells: number[][] = Array.from({ length: nz * nx });
  const at = (v: number, from: number, n: number): number => Math.min(n - 1, Math.max(0, Math.floor((v - from) / size)));
  for (const [k, p] of pieces.entries()) {
    if (k % STEP === STEP - 1) yield;
    const [a, b] = [at(Math.min(p.x0, p.x1) - near, x0, nx), at(Math.max(p.x0, p.x1) + near, x0, nx)];
    for (let j = a; j <= b; j++) {
      // 이 줄의 칸에 닿는 토막의 Z만
      let [u, v] = [0, 1];
      if (Math.abs(p.x1 - p.x0) > 1e-9) {
        const t = [x0 + j * size - near, x0 + (j + 1) * size + near].map((x) => Math.min(1, Math.max(0, (x - p.x0) / (p.x1 - p.x0))));
        [u, v] = [Math.min(t[0]!, t[1]!), Math.max(t[0]!, t[1]!)];
      }
      const [c, d] = [p.z0 + (p.z1 - p.z0) * u, p.z0 + (p.z1 - p.z0) * v];
      for (let q = at(Math.min(c, d) - near, z0, nz); q <= at(Math.max(c, d) + near, z0, nz); q++) (cells[j * nz + q] ??= []).push(k);
    }
  }
  const radii = [...new Set([...g.tools.values()].flatMap((t) => (t.kind === 'turn' && t.r > 0 ? [t.r] : [])))];

  const screws = others.filter((p) => p.why === 'thread' && p.x0 > 0.1 * mm);
  /** 조각까지의 거리 */
  const far = (p: Piece, z: number, x: number): number => {
    const [a, b] = [p.z1 - p.z0, p.x1 - p.x0];
    const w = Math.min(1, Math.max(0, ((z - p.z0) * a + (x - p.x0) * b) / (a * a + b * b)));
    return Math.hypot(z - p.z0 - a * w, x - p.x0 - b * w);
  };
  /** 겉의 점에서 골의 높이 안을 나란히 지난 다른 길이 있으면, 남은 골의 높이를 낮춘다 */
  const shave = (b: FinishSpot, z: number, x: number, oz: number, ox: number, uz: number, ux: number): void => {
    for (const r of radii)
      for (let g0 = 0; g0 < Math.min(b.h, mm / 2); g0 += size / 2) {
        const [cz, cx] = [z + oz * (r + g0), x + ox * (r + g0)];
        if (cz < z0 - near || cz > z1 + near || cx < x0 - near || cx > x1 + near) continue;
        for (const id of cells[at(cx, x0, nx) * nz + at(cz, z0, nz)] ?? []) {
          const p = pieces[id]!;
          const gap = far(p, z, x) - r;
          if (g.tools.get(m.tool[p.move]!)!.r !== r || gap <= near || gap >= b.h) continue;
          // 겉과 나란한 길만: 조금만 기울어도 점마다 떨어진 거리가 다르다
          const go = Math.hypot(p.z1 - p.z0, p.x1 - p.x0);
          if (Math.abs((p.z1 - p.z0) * ux - (p.x1 - p.x0) * uz) / go > 2e-3 + (0.004 * mm) / go) continue;
          const s = revAt(g, p.move, x + gap);
          if (typeof s === 'string') continue;
          const rho = p.rho ? (oz * (cz - p.cz) + ox * (cx - p.cx) > 0 ? p.rho : -p.rho) : 0;
          const left = gap + heightAt({ r, s, rho, p: 0, r2: r, cut: 0, along: r });
          if (left < b.h) [b.h, b.most] = [left, true];
        }
      }
  };
  let work = 0;
  for (const { points, skin } of g.loops) {
    const n = points.length / 2;
    for (let k = 0; k < n; k++) {
      const q = (k + 1) % n;
      const [pz, px, qz, qx] = [points[k * 2]!, points[k * 2 + 1]!, points[q * 2]!, points[q * 2 + 1]!];
      const len = Math.hypot(qz - pz, qx - px);
      // 처음 소재의 겉과 축, 곧은 선으로 줄인 자투리는 보지 않는다
      if (skin[k] === SKIN_RAW || len < 0.002 * mm || (px < 1e-6 && qx < 1e-6)) continue;
      const [uz, ux] = [(qz - pz) / len, (qx - px) / len];
      // 살은 가는 쪽의 왼쪽에 있다: 밖은 오른쪽
      const [oz, ox] = [ux, -uz];
      const many = Math.min(64, Math.max(1, Math.ceil(len / (0.5 * mm))));
      for (let e = 0; e < many; e++) {
        if (++work % 512 === 0) yield;
        const w = (e + 0.5) / many;
        const [z, x] = [pz + (qz - pz) * w, px + (qx - px) * w];
        let [best, why]: [FinishSpot | null, FinishLack | null] = [null, null];
        let [corner, from] = [false, -1];
        for (const r of radii) {
          const [cz, cx] = [z + oz * r, x + ox * r];
          // 짧은 선은 노즈의 원을 곧은 선으로 줄인 만큼 기울어 있다
          const slack = near + r * Math.min(0.2, (0.002 * mm) / len);
          if (cz < z0 - slack || cz > z1 + slack || cx < x0 - slack || cx > x1 + slack) continue;
          for (const id of cells[at(cx, x0, nx) * nz + at(cz, z0, nz)] ?? []) {
            const p = pieces[id]!;
            const t = g.tools.get(m.tool[p.move]!)!;
            if (t.r !== r || far(p, cz, cx) > slack) continue;
            const go = Math.hypot(p.z1 - p.z0, p.x1 - p.x0);
            // 겉과 나란히 가지 않았으면 길의 귀에 선 노즈가 남긴 자국이다. 짧은 조각은 곧은 선으로 줄인 만큼 더 봐준다
            if (Math.abs((p.z1 - p.z0) * ux - (p.x1 - p.x0) * uz) / go > 0.02 + (0.004 * mm) / Math.min(go, len)) {
              corner = true;
              continue;
            }
            // 회전이 지름에 따라 달라지면 이 조각에서 가장 큰 지름의 것이 가장 거칠다
            const s = revAt(g, p.move, Math.max(x, px + ((qx - px) * e) / many, px + ((qx - px) * (e + 1)) / many));
            if (typeof s === 'string') {
              [why, from] = [s, p.move];
              continue;
            }
            const rho = p.rho ? (oz * (cz - p.cz) + ox * (cx - p.cx) > 0 ? p.rho : -p.rho) : 0;
            const slope = Math.abs(p.x1 - p.x0) < 1e-4 * go ? (ox > 0 ? 'od' : 'id') : Math.abs(p.z1 - p.z0) < 1e-4 * go ? 'face' : 'taper';
            const spot: FinishSpot = { move: p.move, what: (p.rho ? 'arc' : slope) as FinishKind, r, s, rho, p: 0, r2: r, cut: 0, along: r, h: 0, at: [x, 0, z] };
            spot.h = heightAt(spot);
            if (!best || spot.h < best.h || (spot.h === best.h && spot.move > best.move)) best = spot;
          }
        }
        // 그 뒤에 나사를 깎았으면 남은 것은 나사산이다
        const cut = best && screws.find((p) => p.move > best!.move && z > Math.min(p.z0, p.z1) && z < Math.max(p.z0, p.z1) && Math.abs(x - (p.x0 + p.x1) / 2) <= p.wide);
        if (cut) {
          addLack(out, 'thread', cut.move);
          continue;
        }
        if (best) {
          shave(best, z, x, oz, ox, uz, ux);
          addSpot(out, best);
          continue;
        }
        if (why) {
          addLack(out, why, from);
          continue;
        }
        // 뒤에서 지난 것부터: 어느 공구가 낸 면인가
        for (let j = others.length - 1; j >= 0 && !why; j--) {
          const p = others[j]!;
          const reach = p.wide + near;
          if (z < Math.min(p.z0, p.z1) - reach || z > Math.max(p.z0, p.z1) + reach || x < Math.min(p.x0, p.x1) - reach || x > Math.max(p.x0, p.x1) + reach) continue;
          if (far(p, z, x) <= reach) [why, from] = [p.why, p.move];
        }
        if (why) addLack(out, why, from);
        else if (!corner) addLack(out, 'edge', -1);
      }
    }
  }
  return out;
}
