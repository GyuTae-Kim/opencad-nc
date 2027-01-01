/**
 * 655차: 선반 프로그램이 봉에서 잘라 떨구는 부품 하나(순수 셈 — 소재 고르기 src/app/buy-ui.ts가 쓴다). 길이는 mm다.
 *
 * - **절단**: 바깥에서 X로만 들어가 축(관이면 구멍의 벽)까지 간 홈 바이트의 이송. 부품의 뒷면은 그 날의 앞쪽 귀다. 프로그램이 적는 자리가 척 쪽 귀이면 날의 폭만큼 앞이므로, 폭을 모르면 길이를 말하지 않는다.
 * - **다 깎은 앞면**: 절단한 데보다 앞에서, 바깥에서 X로만 축(구멍의 벽)까지 간 이송 가운데 가장 척 쪽의 것. 그런 길이 없으면 길이를 말하지 않는다(Z0이라고 짐작하지 않는다).
 * - 잘라 내는 자리가 둘이 넘으면(한 번에 여러 개를 깎는 프로그램) 하나의 길이를 말하지 않는다.
 *
 * 일의 양: 이동 수.
 */
import { LATHE_TIP } from './comp';
import { FLAG_MACHINE_EST, FLAG_START_EST, MOVE_DRILL, MOVE_RAPID, type NcMoves } from './model';
import type { TurnToolRow } from './sim/turn-setup';

interface BarProgram {
  units: 'mm' | 'inch';
  moves: Pick<NcMoves, 'count' | 'kind' | 'points' | 'line' | 'tool' | 'flags'>;
  /** 넣은(또는 파일이 적은) 소재. 반지름으로 */
  stock?: { min: readonly number[]; max: readonly number[]; bore?: number; left?: unknown } | null;
}
export interface BarWork {
  /** 자르는 줄(0부터)과 공구 */
  line: number;
  tool: number;
  /** 날의 폭. 모르면 null */
  cut: number | null;
  /** 다 깎은 앞면에서 잘라 낸 뒷면까지. 모르면 null */
  length: number | null;
  /** 소재를 아는 문서에서: 앞면에서 깎는 살과 봉의 바깥지름 · 안지름(봉이면 0) */
  front: number | null;
  outer: number | null;
  inner: number;
}
/** 축에 이만큼 가까우면 다 들어간 것으로 본다(반지름, mm) */
const NEAR = 0.5;

/** 잘라 떨구는 길이 없으면 null. many = 자르는 자리가 둘이 넘음 */
export function barWork({ units, moves: m, stock }: BarProgram, rows: readonly TurnToolRow[]): BarWork | 'many' | null {
  const f = units === 'inch' ? 25.4 : 1;
  const tools = new Map(rows.map((r) => [r.number, r.tool]));
  const inner = stock?.bore ?? 0;
  /** 구멍: [가장 깊은 Z, 반지름] */
  const holes: [z: number, r: number][] = [];
  const across: { i: number; z: number; x: number; groove: boolean }[] = [];
  for (let i = 0; i < m.count; i++) {
    const t = tools.get(m.tool[i]!);
    if (!t || m.kind[i] === MOVE_RAPID || m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST)) continue;
    const o = i * 3;
    if (Math.abs(m.points[o + 1]!) > 1e-6 || Math.abs(m.points[o + 4]!) > 1e-6) continue;
    const [x0, z0, x1, z1] = [m.points[o]!, m.points[o + 2]!, m.points[o + 3]!, m.points[o + 5]!];
    const way = (LATHE_TIP[t.tip] ?? LATHE_TIP[4]!)[1];
    if (t.kind === 'drill' || m.kind[i] === MOVE_DRILL) {
      if (Math.abs(x1) < 1e-6 && t.size > 0) holes.push([z1, t.size / 2]);
    } else if (way > 0) {
      if (Math.abs(z1 - z0) > 1e-9) holes.push([Math.min(z0, z1), Math.min(Math.abs(x0), Math.abs(x1))]);
    } else if ((t.kind === 'turn' || t.kind === 'groove') && Math.abs(z1 - z0) <= 1e-6 && x1 < x0 - 1e-9) across.push({ i, z: z1, x: x1, groove: t.kind === 'groove' });
  }
  /** 그 Z에서 살이 있는 가장 안쪽 */
  const hole = (z: number): number => holes.reduce((r, [deep, q]) => (deep <= z + 1e-6 ? Math.max(r, q) : r), inner);
  const through = across.filter((a) => a.x <= hole(a.z) + NEAR / f);
  const cuts = through.filter((a) => a.groove);
  if (!cuts.length) return null;
  const at = cuts.reduce((v, a) => (a.z < v.z ? a : v));
  const t = tools.get(m.tool[at.i]!)!;
  const wide = t.size > 0 ? t.size : null;
  // 같은 자리에 나눠 들어가거나 벌려 자른 것은 한 번이다
  const own = (a: { z: number }): boolean => a.z <= at.z + 2 * (wide ?? 0) + NEAR / f;
  // 그보다 앞에서도 축까지 들어간 것: 절단 바이트로 앞면을 깎은 것이거나(그 뒤에 앞면을 다시 깎지 않음) 앞의 부품을 자른 것이다
  const upper = cuts.filter((a) => !own(a)).map((a) => a.z);
  const low = upper.reduce((v, z) => Math.min(v, z), Infinity);
  if (upper.some((z) => z > low + 2 * (wide ?? 0) + NEAR / f) || across.some((b) => !b.groove && b.z < low - 1e-6 && upper.length)) return 'many';
  const side = (LATHE_TIP[t.tip] ?? LATHE_TIP[4]!)[0];
  const front = cuts.filter(own).reduce((v, a) => Math.max(v, a.z), -Infinity);
  const back = side > 0 ? front : wide === null ? null : front + (side < 0 ? wide : wide / 2);
  /** 절단 바이트로 낸 앞면은 날의 척 쪽 귀가 지난 데다 */
  const chuck = side < 0 ? 0 : side > 0 ? (wide ?? NaN) : (wide ?? NaN) / 2;
  const faces = through.flatMap((a) => (a.z > front + (wide ?? 0) + 1e-6 ? [a.z - (a.groove ? chuck : 0)] : []));
  const face = faces.reduce((v, z) => (z < v ? z : v), Infinity);
  const whole = stock && !stock.left ? stock : null;
  return {
    line: m.line[at.i]!,
    tool: m.tool[at.i]!,
    cut: wide === null ? null : wide * f,
    length: back === null || face === Infinity ? null : (face - back) * f,
    // 절단 바이트가 낸 앞면은 앞의 부품을 자른 자리일 수 있다: 거기서 소재의 끝까지는 깎는 살이 아니다
    front: whole && face < Infinity && !upper.length && whole.max[2]! >= face - 1e-6 ? Math.max(0, (whole.max[2]! - face) * f) : null,
    outer: whole ? 2 * whole.max[0]! * f : null,
    inner: whole ? 2 * inner * f : 0,
  };
}
