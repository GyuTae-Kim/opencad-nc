/**
 * 639차: 공구 준비표의 프로그램들과 넣은 값 → 견적의 물음(src/cost.ts CostAsk). 순수 함수다. 시간은 분, 몫은 %로 넣고 여기서 초와 비로 바꾼다.
 *
 * - 같은 공구(이름과 지름, 이름이 없으면 종류와 치수)는 값을 한 번만 묻고, 드는 프로그램마다 닳은 몫을 더한다. 번호밖에 모르는 공구는 프로그램마다 다른 것이다.
 * - 수명은 공구 준비표의 것(재질마다)이다. 깎는 시간 · 길이 · 구멍 수 가운데 그 수명의 단위로 센다.
 */
import { byWeight, stockWeight, STOCK_SIZES, type CostAsk, type CostTool, type StockShape } from '../cost';
import { planOf, spent, type Life } from '../kit';
import type { KitTool, Program } from './kit-ui';

/** 프로그램마다의 값. 시간은 분 */
export interface RunValues {
  /** 이 부품에 드는 프로그램인가 */
  on: boolean;
  /** 실제로 걸린 시간 */
  real: number | null;
  /** 한 번에 만드는 개수 */
  per: number | null;
  setup: number | null;
  load: number | null;
  /** 이 프로그램을 돌리는 기계의 시간당 값(비우면 모두의 값) */
  rate: number | null;
  /** 640차: 이 준비로 함께 내는 부품의 가짓수(이 부품까지) */
  share: number | null;
}
export interface ToolValues {
  price: number | null;
  /** 한 번에 꽂는 수(인서트), 하나를 쓰는 횟수(코너 수 · 재연마) */
  inserts: number | null;
  edges: number | null;
}
export interface StockValues {
  /** 무게로 · 개당 */
  by: 'weight' | 'piece';
  shape: StockShape;
  /** 문서의 단위 */
  size: (number | null)[];
  saw: number | null;
  piece: number | null;
}
/** 재질마다의 비중(g/cm³)과 무게의 단가 */
export interface StuffValues {
  density: number | null;
  price: number | null;
  pound: boolean;
}
export interface LineValues {
  name: string;
  value: number | null;
  by: 'lot' | 'part';
}
export interface ShopValues {
  rate: number | null;
  setupRate: number | null;
  /** % */
  scrap: number | null;
  profit: number | null;
  margin: boolean;
  whole: boolean;
  /** 640차: 주문 하나의 최소 금액 */
  least: number | null;
}

interface CostTools {
  /** 값을 기억하는 열쇠와 보일 공구 */
  key: string;
  tool: KitTool;
  /** 드는 프로그램의 번호 */
  runs: number[];
}
export interface CostDoc {
  ask: CostAsk;
  tools: CostTools[];
  /** 소재 한 개의 무게(kg). 모르거나 개당 값이면 null */
  weight: number | null;
}

/** 부품에 드는 프로그램들의 공구. 번호뿐인 공구의 열쇠에는 프로그램 이름을 붙인다: 다른 파일의 T5와 값을 나누지 않는다 */
export function costTools(progs: readonly Program[]): CostTools[] {
  const by = new Map<string, CostTools>();
  progs.forEach((x, k) => {
    for (const tool of x.tools) {
      const key = tool.by === 'number' ? `${x.name} ${tool.id}` : tool.id;
      const had = by.get(tool.by === 'number' ? `${k} ${tool.id}` : key);
      if (!had) by.set(tool.by === 'number' ? `${k} ${tool.id}` : key, { key, tool, runs: [k] });
      else if (!had.runs.includes(k)) had.runs.push(k);
    }
  });
  return [...by.values()];
}

/** 부품 하나를 한 번 돌 때 드는 몫. 수명을 모르거나 그 단위로 셀 수 없으면 null */
function wearShare(x: Pick<Program, 'nc'>, { use }: KitTool, life: Life | null): { worn: number; whole: number } | null {
  if (!life) return null;
  const inch = x.nc.units === 'inch';
  const plan = planOf(use.pieces.map((q) => spent(q, life.by, inch)), use.pieces.map((q) => q.rank), life.value);
  return plan && { worn: plan.share, whole: plan.every ? 1 / plan.every : plan.per };
}

/** 예상 시간을 다 세지 못한 프로그램인가 */
const shortTime = (x: Program): boolean => x.tools.some((t) => t.use.blind > 0) || x.nc.notices.some((n) => n.kind === 'missing-program' || n.kind === 'cut');

export function costDoc(progs: readonly Program[], own: (x: Program) => RunValues, toolOf: (key: string) => ToolValues, lifeOf: (t: KitTool) => Life | null, stock: StockValues, stuff: StuffValues, lines: readonly LineValues[], shop: ShopValues, step: number, inch: boolean, others: number | null = null): CostDoc {
  const list = progs.filter((x) => own(x).on);
  const sec = (min: number | null): number | null => (min === null ? null : min * 60);
  const tools = costTools(list);
  const { shape } = stock;
  const size = stock.size.slice(0, STOCK_SIZES[shape]);
  const weight = stock.by === 'weight' && size.length === STOCK_SIZES[shape] && size.every((v) => v !== null) && stuff.density !== null ? stockWeight(shape, size as number[], stock.saw ?? 0, stuff.density, inch) : null;
  const ask: CostAsk = {
    runs: list.map((x) => {
      const v = own(x);
      const rate = v.rate ?? shop.rate;
      return { sec: sec(v.real) ?? x.sec, guess: v.real === null, short: shortTime(x), load: sec(v.load), setup: sec(v.setup), rate, setupRate: shop.setupRate ?? rate, per: v.per ?? 1, share: v.share ?? 1 };
    }),
    tools: tools.map(({ key, tool, runs }): CostTool => {
      const v = toolOf(key);
      // 한 프로그램이 같은 공구를 두 번호로 부르면 저마다 닳는다
      const uses = runs.flatMap((run) =>
        list[run]!.tools
          .filter((t) => t.id === tool.id)
          .map((t) => {
            const w = wearShare(list[run]!, t, lifeOf(t));
            return { run, worn: w?.worn ?? null, whole: w?.whole ?? null };
          }),
      );
      return { price: v.price, inserts: v.inserts ?? 1, edges: v.edges ?? 1, uses };
    }),
    stock: stock.by === 'piece' ? stock.piece : weight === null || stuff.price === null ? null : byWeight(weight, stuff.price, stuff.pound),
    lines: lines.map(({ value, by }) => ({ value, by })),
    scrap: (shop.scrap ?? 0) / 100,
    profit: (shop.profit ?? 0) / 100,
    margin: shop.margin,
    whole: shop.whole,
    step,
    least: shop.least ?? 0,
    others: list.some((x) => (own(x).share ?? 1) > 1) ? (others ?? 0) : 0,
  };
  return { ask, tools, weight };
}

/** 「1, 10 100」 → 개수들. 읽을 수 없으면 null */
export function countsOf(text: string): number[] | null {
  const l = text.split(/[\s,;·/]+/).filter(Boolean);
  const n = l.map(Number);
  return l.length && l.every((t, i) => /^\d{1,7}$/.test(t) && n[i]! >= 1 && n[i]! <= 1e6) ? [...new Set(n)] : null;
}
