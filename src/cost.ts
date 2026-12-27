/**
 * 639차: 가공비 견적(순수 셈 — 화면은 src/app/cost-ui.ts). 값은 모두 사용자가 넣는다. 모르는 것(null)은 0으로 더하고 lacks에 남겨, 화면이 합 앞에 「≥」를 적는다.
 *
 * 개수 N을 만드는 돈(통화의 단위):
 *
 * | 몫 | 셈 |
 * |---|---|
 * | 준비 | 프로그램마다 준비 시간 × 준비의 시간당 값. **개수와 상관없이 한 번**. 640차: 같은 준비로 함께 내는 부품이 share가지면 그 하나만큼(똑같이 나눔) |
 * | 도는 시간 · 갈아 끼우기 | 도는 번수 × 한 번의 시간 × 기계의 시간당 값. 도는 번수 = 올림(N ÷ 한 번에 만드는 개수) |
 * | 공구 | 도는 번수 × 한 번에 닳은 몫 × 날 하나의 값. 날 하나의 값 = 값 × 꽂는 인서트 수 ÷ 쓰는 횟수(코너 수) |
 * | 소재 | N × 한 개의 값 |
 * | 그 밖 | 한 번 드는 줄 + N × 개당 드는 줄 |
 * | 불량 | 개수마다 드는 것(도는 시간 · 갈아 끼우기 · 공구 · 소재 · 개당 줄) × (1 ÷ (1 − 불량) − 1). 한 번 드는 것에는 곱하지 않는다 |
 * | 이익 | 원가에 더하기: 원가 × 이익 · 판매가의 몫: 원가 × 이익 ÷ (1 − 이익) |
 * | 최소 금액을 채우는 몫(640차) | 주문의 합(함께 내는 다른 부품의 합까지)이 최소 금액에 모자라는 만큼. 모자라면 한 개의 값을 step으로 올림해 합이 최소 금액보다 적지 않다 |
 *
 * **닳은 몫**: 깎은 양 ÷ 수명. 수명이 부품 하나보다 짧아도 그대로다. whole이면 버리는 몫까지: 부품 사이에서만 갈므로 1 ÷ (공구 하나로 되는 부품 수), 부품 가운데서 갈면 드는 공구의 수(kit.ts planOf와 같다).
 *
 * **한 주문의 여러 부품**(641차, orderOf): 부품마다 위와 같이 셈하되, 이름이 같은 준비는 한 번만 세어 그 부품들이 똑같이 나눠 갖는다. 최소 금액은 부품마다가 아니라 주문의 합에 한 번만 본다.
 *
 * **반올림**: 한 개의 값을 step의 배수로 반올림하고, 합은 거기에 개수를 곱한 것이다. 몫마다의 줄은 버림한 뒤 남은 step을 끝수가 큰 줄부터 하나씩 얹어, 줄의 합이 늘 한 개의 값과 같다.
 */

export interface CostRun {
  /** 한 번 도는 초(실제로 걸린 시간을 넣었으면 그것). 모르면 null */
  sec: number | null;
  /** 예상 시간인가(실제로 잰 것이 아닌가) */
  guess: boolean;
  /** 예상 시간이 다 세지 못한 것인가(이송을 모르는 길 · 찾지 못한 부프로그램 · 끝까지 읽지 않음) */
  short: boolean;
  /** 부품을 갈아 끼우는 초(한 번 돌 때마다) */
  load: number | null;
  setup: number | null;
  /** 기계의 시간당 값과, 준비의 시간당 값 */
  rate: number | null;
  setupRate: number | null;
  /** 한 번에 만드는 개수 */
  per: number;
  /** 640차: 이 준비를 나눠 갖는 부품의 가짓수(이 부품까지. 없으면 혼자) */
  share?: number;
}
export interface CostTool {
  /** 공구나 인서트 하나의 값 */
  price: number | null;
  inserts: number;
  edges: number;
  /** 드는 프로그램과, 한 번 돌 때 드는 몫: 닳은 만큼 · 버리는 몫까지. 수명을 모르면 null */
  uses: readonly { run: number; worn: number | null; whole: number | null }[];
}
interface CostLine {
  value: number | null;
  /** 주문마다 한 번 · 부품마다 */
  by: 'lot' | 'part';
}
export interface CostAsk {
  runs: readonly CostRun[];
  tools: readonly CostTool[];
  /** 소재 한 개의 값 */
  stock: number | null;
  lines: readonly CostLine[];
  /** 0 이상 1 미만. 넣지 않았으면 0 */
  scrap: number;
  profit: number;
  /** 이익이 판매가의 몫인가 */
  margin: boolean;
  whole: boolean;
  /** 한 개의 값을 맞추는 자리(1원 · 0.01달러) */
  step: number;
  /** 640차: 주문 하나의 최소 금액과, 그 주문에 든 다른 부품의 합 */
  least?: number;
  others?: number;
}
export const COST_PARTS = ['setup', 'run', 'load', 'tool', 'stock', 'other', 'scrap', 'profit', 'least'] as const;
export type CostPart = (typeof COST_PARTS)[number];

/** 넣지 않아 0으로 더한 것 */
export type CostLack = { what: 'rate' | 'time' | 'short' | 'load' | 'setup' | 'setupRate'; run: number } | { what: 'price' | 'life'; tool: number } | { what: 'line'; line: number } | { what: 'stock' };

export interface CostAt {
  count: number;
  /** 한 개의 값과 그 몫들(step의 배수). 몫의 합 = unit */
  unit: number;
  parts: Record<CostPart, number>;
  total: number;
  /** 반올림하기 앞의 한 개의 값과 몫들 */
  exact: Record<CostPart, number>;
  /** 프로그램마다 도는 번수 */
  turns: number[];
}

/** 도는 번수. 여러 개를 한 번에 만들면 모자란 판도 한 번이다 */
const turnsOf = (r: CostRun, count: number): number => Math.ceil(count / r.per);
/** 640차: 이 부품이 채워야 하는 돈: 최소 금액에서 같은 주문의 다른 부품을 뺀 것 */
const topOf = (a: CostAsk): number => Math.max(0, (a.least ?? 0) - (a.others ?? 0));
/** 날 하나(다 닳을 때까지)의 값 */
const edgeOf = (t: CostTool): number => ((t.price ?? 0) * t.inserts) / t.edges;

/** 개수마다의 몫(반올림 앞, 주문 전체의 돈). stretch = 예상 시간을 몇 배로 볼까(실제로 잰 시간에는 곱하지 않는다) */
function lotOf(a: CostAsk, count: number, stretch: number): Record<CostPart, number> {
  const out = { setup: 0, run: 0, load: 0, tool: 0, stock: 0, other: 0, scrap: 0, profit: 0, least: 0 };
  for (const r of a.runs) {
    const turns = turnsOf(r, count);
    const rate = (r.rate ?? 0) / 3600;
    out.setup += ((r.setup ?? 0) * (r.setupRate ?? 0)) / 3600 / (r.share ?? 1);
    out.run += turns * (r.sec ?? 0) * (r.guess ? stretch : 1) * rate;
    out.load += turns * (r.load ?? 0) * rate;
  }
  for (const t of a.tools) for (const u of t.uses) out.tool += turnsOf(a.runs[u.run]!, count) * ((a.whole ? u.whole : u.worn) ?? 0) * edgeOf(t);
  out.stock = count * (a.stock ?? 0);
  const each = a.lines.reduce((n, l) => n + (l.by === 'part' ? (l.value ?? 0) * count : 0), 0);
  out.other = each + a.lines.reduce((n, l) => n + (l.by === 'lot' ? (l.value ?? 0) : 0), 0);
  out.scrap = (out.run + out.load + out.tool + out.stock + each) * (a.scrap / (1 - a.scrap));
  const cost = out.setup + out.run + out.load + out.tool + out.stock + out.other + out.scrap;
  out.profit = cost * (a.margin ? a.profit / (1 - a.profit) : a.profit);
  out.least = Math.max(0, topOf(a) - cost - out.profit);
  return out;
}

export function costAt(a: CostAsk, count: number, stretch = 1): CostAt {
  const lot = lotOf(a, count, stretch);
  const exact = Object.fromEntries(COST_PARTS.map((k) => [k, lot[k] / count])) as Record<CostPart, number>;
  /** step의 몇 배인가. 나누며 생긴 1e-12쯤의 끝수를 떨군다 */
  const steps = COST_PARTS.map((k) => Number((exact[k] / a.step).toPrecision(13)));
  // 최소 금액이 있으면 반올림한 값에 개수를 곱한 합도 그보다 적지 않게
  const floor = Math.ceil(Number((topOf(a) / count / a.step).toPrecision(13)));
  const unit = Math.max(Math.floor(Number(steps.reduce((n, v) => n + v, 0).toPrecision(13)) + 0.5), floor);
  const whole = steps.map(Math.floor);
  let left = unit - whole.reduce((n, v) => n + v, 0);
  // 끝수가 같으면 앞의 줄부터. 셈의 끝수가 차례를 바꾸지 않게 다섯째 자리에서 견준다
  const order = steps.map((v, i) => [Math.round((v - whole[i]!) * 1e5), i] as const).filter(([, i]) => steps[i]! > 0).sort((p, q) => q[0] - p[0] || p[1] - q[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    whole[i]!++;
    left--;
  }
  const money = (n: number): number => Number((n * a.step).toPrecision(15));
  return { count, unit: money(unit), parts: Object.fromEntries(COST_PARTS.map((k, i) => [k, money(whole[i]!)])) as Record<CostPart, number>, total: money(unit * count), exact, turns: a.runs.map((r) => turnsOf(r, count)) };
}

/** 640차: 몇 개부터 최소 금액을 채우는 몫 없이 되나(100만 개로도 모자라면 null). 드는 돈은 개수가 늘 때 줄지 않는다 */
export function enoughAt(a: CostAsk): number | null {
  const full = (n: number): boolean => lotOf(a, n, 1).least <= 1e-9 * topOf(a);
  let [lo, hi] = [0, 1e6];
  if (!full(hi)) return null;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (full(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
/** 640차: 준비를 나눠 갖는 부품 없이 이 부품만 주문할 때의 물음(나눠 갖지 않으면 null) */
export const aloneAsk = (a: CostAsk): CostAsk | null => (a.runs.some((r) => (r.share ?? 1) > 1) ? { ...a, others: 0, runs: a.runs.map((r) => ({ ...r, share: 1 })) } : null);

/** 무엇을 넣지 않았나. 값이 없어도 답이 달라지지 않는 것(0초 · 0원)은 묻지 않는다 */
export function costLacks(a: CostAsk): CostLack[] {
  const out: CostLack[] = [];
  a.runs.forEach((r, run) => {
    if (r.setup === null) out.push({ what: 'setup', run });
    else if (r.setup > 0 && r.setupRate === null) out.push({ what: 'setupRate', run });
    if (r.sec === null) out.push({ what: 'time', run });
    else if (r.short && r.guess) out.push({ what: 'short', run });
    if (r.load === null) out.push({ what: 'load', run });
    if (r.rate === null && !(r.sec === 0 && r.load === 0)) out.push({ what: 'rate', run });
  });
  a.tools.forEach((t, tool) => {
    // 값이 0이라고 넣은 공구는 수명을 묻지 않는다
    if (t.price === null) out.push({ what: 'price', tool });
    if (t.price !== 0 && t.uses.some((u) => u.worn === null)) out.push({ what: 'life', tool });
  });
  if (a.stock === null) out.push({ what: 'stock' });
  a.lines.forEach((l, line) => {
    if (l.value === null) out.push({ what: 'line', line });
  });
  return out;
}

// ───────────────────────── 한 주문의 여러 부품 ─────────────────────────

/** 641차: 주문에 담은 부품 하나 */
interface OrderItem {
  ask: CostAsk;
  count: number;
  /** 프로그램마다 준비의 이름. 이름이 같으면 같은 준비다(빈 글이면 이 부품만의 것) */
  setups: readonly string[];
}
/** 함께 쓰는 준비 하나 */
interface OrderSetup {
  name: string;
  /** 드는 초와, 나눠 갖는 부품의 번호 */
  sec: number | null;
  parts: number[];
  /** 부품마다 넣은 시간이나 시간당 값이 다르다(가장 비싼 것으로 셈함) */
  uneven: boolean;
}
export interface Order {
  /** 부품마다의 물음(준비를 나눠 가진 뒤)과 답. 줄의 합계 = 한 개의 값 × 개수 */
  rows: { ask: CostAsk; at: CostAt }[];
  setups: OrderSetup[];
  sum: number;
  /** 최소 주문 금액에 모자라 더 받는 돈 */
  fill: number;
  total: number;
}
export function orderOf(items: readonly OrderItem[], least: number, step: number): Order {
  const nameAt = (i: number, k: number): string => (items[i]!.setups[k] ?? '').trim();
  const price = (r: CostRun): number => (r.setup ?? 0) * (r.setupRate ?? 0);
  const groups = new Map<string, { i: number; r: CostRun }[]>();
  items.forEach((x, i) => x.ask.runs.forEach((r, k) => ((name) => name && groups.set(name, [...(groups.get(name) ?? []), { i, r }]))(nameAt(i, k))));
  /** 준비마다 셈에 쓸 것: 가장 비싼 것. 값을 모르면 시간이 긴 것 */
  const lead = new Map([...groups].map(([name, l]) => [name, l.reduce((a, b) => (price(b.r) > price(a.r) || (price(b.r) === price(a.r) && (b.r.setup ?? -1) > (a.r.setup ?? -1)) ? b : a)).r]));
  const setups = [...groups].flatMap(([name, l]): OrderSetup[] => {
    const parts = [...new Set(l.map((x) => x.i))];
    const told = l.filter((x) => x.r.setup !== null);
    return l.length > 1 ? [{ name, sec: lead.get(name)!.setup, parts, uneven: told.some((x) => x.r.setup !== told[0]!.r.setup || x.r.setupRate !== told[0]!.r.setupRate) }] : [];
  });
  const rows = items.map((x, i) => {
    const seen = new Set<string>();
    const runs = x.ask.runs.map((r, k): CostRun => {
      const name = nameAt(i, k);
      if (!name) return { ...r, share: 1 };
      // 한 부품의 두 프로그램이 같은 준비를 쓰면 한 번만
      if (seen.has(name)) return { ...r, setup: 0, share: 1 };
      seen.add(name);
      const { setup, setupRate } = lead.get(name)!;
      return { ...r, setup, setupRate, share: new Set(groups.get(name)!.map((q) => q.i)).size };
    });
    const ask = { ...x.ask, runs, least: 0, others: 0 };
    return { ask, at: costAt(ask, x.count) };
  });
  const tidy = (v: number): number => Number(v.toPrecision(14));
  const sum = tidy(rows.reduce((n, r) => n + r.at.total, 0));
  const fill = tidy(Math.ceil(Number((Math.max(0, least - sum) / step).toPrecision(12))) * step);
  return { rows, setups, sum, fill, total: tidy(sum + fill) };
}

// ───────────────────────── 소재 ─────────────────────────

/** 소재의 꼴. 자르는 쪽의 길이는 늘 마지막 칸이다: 판 폭 × 두께 · 둥근 봉 지름 · 육각 봉 맞변 · 파이프 바깥지름 × 안지름 */
export type StockShape = 'box' | 'round' | 'hex' | 'tube';
export const STOCK_SIZES: Record<StockShape, number> = { box: 3, round: 2, hex: 2, tube: 3 };
/** 1 lb(정의) */
const LB = 0.45359237;

/** 소재 한 개의 무게(kg). 길이는 문서의 단위, 비중은 g/cm³. saw = 자를 때마다 더 드는 길이(톱날의 폭과 다듬을 여유) */
export function stockWeight(shape: StockShape, size: readonly number[], saw: number, density: number, inch: boolean): number | null {
  const [a, b] = [size[0]!, size[1]!];
  if (shape === 'tube' && !(b < a)) return null;
  const area = shape === 'box' ? a * b : shape === 'round' ? (Math.PI * a * a) / 4 : shape === 'hex' ? (Math.sqrt(3) / 2) * a * a : (Math.PI * (a * a - b * b)) / 4;
  const cm3 = area * (size[STOCK_SIZES[shape] - 1]! + saw) * (inch ? 2.54 ** 3 : 1e-3);
  return (cm3 * density) / 1000;
}
/** 무게의 단가로 셈한 값. pound = 1 lb의 단가인가 */
export const byWeight = (kg: number, price: number, pound: boolean): number => (pound ? kg / LB : kg) * price;
export const inPounds = (kg: number): number => kg / LB;
