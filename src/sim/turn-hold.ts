/**
 * 634차: 선반의 공구가 척과 심압대에 드는가(순수 셈 — turn.ts가 이동마다 부른다). 사용자가 넣은 것만 본다: 넣지 않으면 아무것도 셈하지 않는다.
 *
 * 척과 조는 함께 도므로 자리와 상관없이 한 바퀴를 모두 쓴다: Z가 조의 앞면보다 척 쪽이고 반지름이 척의 바깥 반지름보다 안쪽인 데. 심압대는 Z가 그 앞 끝보다 바깥(+)이고 반지름이 제 반지름보다 안쪽인 데다.
 *
 * | 공구 | 차지하는 데 |
 * |---|---|
 * | 바깥을 깎는 날 · 홈 날(X−나 곧은 쪽을 향함) | 노즈의 원(홈은 두 귀의 원 사이)과 그 바깥(X+) 모두. 홀더의 폭(Z)을 넣으면 날에서 향한 쪽의 반대로 그 폭만큼도 |
 * | 안쪽을 깎는 날 · 앞면 홈 · 드릴 | 날(바의 지름을 넣었으면 바까지)과 그 앞(Z+) 모두. 봉의 안쪽에서는 척에 닿지 않는다 |
 *
 * 이동을 점으로 나누지 않는다. 노즈의 중심에서 척의 귀까지의 거리는 곧은 이동을 따라 아래로 볼록하므로, 가장 깊은 데는 두 끝과 꺾이는 데(많아야 넷)에 있다. 원호는 부르는 쪽이 선분으로 나눠 준다.
 *
 * 일의 양: 선분마다 셈 몇 번
 */
export interface TurnHold {
  /** 척: 바깥 반지름과 조의 앞면 Z */
  chuck: { r: number; z: number } | null;
  /** 심압대: 반지름과 앞 끝 Z, 물러나 있는 이동(1. 없으면 늘 나와 있음) */
  tail: { r: number; z: number; away: Uint8Array | null } | null;
}
export interface HoldHit {
  move: number;
  on: 'chuck' | 'tail';
  part: 'edge' | 'holder';
  depth: number;
}

/** 선분 하나를 지나는 공구: 노즈의 중심 둘(z0 x0 → z1 x1) */
export interface HoldTool {
  /** 바깥으로 뻗음(아니면 앞으로 뻗음) */
  out: boolean;
  /** 노즈의 반지름, 중심에서 다른 귀의 중심까지(홈의 폭) */
  r: number;
  wide: number;
  /** 홀더가 차지하는 Z(중심에서 잰 처음과 끝). 모르면 null */
  holder: readonly [number, number] | null;
  /** 앞으로 뻗은 공구가 차지하는 X(중심에서 잰 처음과 끝) */
  span: readonly [number, number];
}

/** 귀가 원점인 사분면(a < 0, b < 0)으로, 반지름 r인 원이 (a0, b0)에서 (a1, b1)로 가며 가장 깊이 든 거리(들지 않으면 0보다 작다) */
export function dip(a0: number, b0: number, a1: number, b1: number, r: number): number {
  const [da, db] = [a1 - a0, b1 - b0];
  let least = Infinity;
  for (const t of [0, 1, -a0 / da, -b0 / db, (b0 - a0) / (da - db), -(a0 * da + b0 * db) / (da * da + db * db)]) {
    if (!(t >= 0 && t <= 1)) continue;
    const [a, b] = [a0 + da * t, b0 + db * t];
    least = Math.min(least, a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b));
  }
  return r - least;
}

/** 이 선분에서 척 · 심압대에 든 깊이. inner = 봉의 바깥 반지름(앞으로 뻗은 공구는 이 안에서 척에 닿지 않는다) */
export function holdAt(t: HoldTool, on: { r: number; z: number }, tail: boolean, inner: number, z0: number, x0: number, z1: number, x1: number): { edge: number; holder: number } {
  // 심압대는 Z를 뒤집어 척과 같은 셈으로
  const s = tail ? -1 : 1;
  const [a0, a1] = [s * (z0 - on.z), s * (z1 - on.z)];
  if (t.out) {
    const near = tail ? t.wide : 0;
    const edge = dip(a0 - near, x0 - on.r, a1 - near, x1 - on.r, t.r);
    if (!t.holder) return { edge, holder: -Infinity };
    const reach = tail ? -t.holder[1] : t.holder[0];
    return { edge, holder: dip(a0 + reach, x0 - t.r - on.r, a1 + reach, x1 - t.r - on.r, 0) };
  }
  // 앞으로 끝없이 뻗으므로 심압대에는 반지름만 본다
  const low: [number, number] = [x0 + t.span[0] - on.r, x1 + t.span[0] - on.r];
  if (tail) return { edge: -Math.min(low[0], low[1]), holder: -Infinity };
  // 척: 봉의 바깥 반지름보다 밖에 든 몫이 있어야 한다. 셋 모두에 드는 가장 깊은 데는 직선 셋의 위쪽 껍질이 가장 낮은 자리다
  const lines = [[a0 - t.r, a1 - t.r], low, [inner - x0 - t.span[1], inner - x1 - t.span[1]]] as const;
  let least = Infinity;
  const at = (q: number): void => {
    if (q >= 0 && q <= 1) least = Math.min(least, lines.reduce((n, [p, e]) => Math.max(n, p + (e - p) * q), -Infinity));
  };
  at(0);
  at(1);
  for (const [i, p] of lines.entries()) for (const q of lines.slice(i + 1)) at((q[0] - p[0]) / (p[1] - p[0] - q[1] + q[0]));
  return { edge: -least, holder: -Infinity };
}
