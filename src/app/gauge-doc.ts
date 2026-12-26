/**
 * 636차: 해석한 문서 → 재어 볼 치수를 찾는 셈(src/gauge-mill.ts · src/gauge-turn.ts)의 입력(순수 함수). 이동마다 켜진 보정이 기계의 어느 칸인지 정한다.
 *
 * | 컨트롤러 | 길이 | 반경 |
 * |---|---|---|
 * | Fanuc 갈래 · Haas · Mach3 | `G43 H1` → H1 | `G41 D1` → D1(사이클이 저절로 옮기는 `G12` · `G13` · `G150`은 그 줄의 D) |
 * | LinuxCNC | `G43` → 공구 표의 Z(T1) | 공구 표의 지름(T1) |
 * | Sinumerik | 켜진 날(T1 D1)의 길이 1 | 켜진 날의 반지름. 포켓 사이클은 G40에서도 이것으로 옮긴다 |
 * | Heidenhain | 공구 표의 DL(T1) | 공구 표의 DR(T1). 포켓 사이클도 |
 * | 선반 | `T0101` · T1 D1의 X와 Z | |
 *
 * 번호는 해석기가 도는 동안 적은 것이다(model.ts offs와, 반경은 이동마다의 dNum). 글의 차례로 보면 M30 뒤에 둔 부프로그램의 이동이 주 프로그램의 마지막 공구의 것이 된다.
 * 글에서 번호를 알 수 없으면(H 없는 G43 · 값을 바로 적은 G43.1 · G41.1 · T가 없음) 칸의 이름을 짓지 않고 'slot'이라 한다. 끈 채 깎았으면(T0100 · D0) 'off'.
 */
import type { GaugeReg, LockWhy } from '../gauge';
import type { MillGauge } from '../gauge-mill';
import type { TurnGauge } from '../gauge-turn';
import { FLAG_CYCLE, FLAG_TOOL_LENGTH, type NcDialect } from '../model';
import type { SimToolRow } from '../sim/tool';
import type { TurnToolRow } from '../sim/turn-setup';
import type { TurnLoop } from '../sim/turn-shape';
import type { CompPlan, CompVia } from '../sim/via';
import { sourceLine } from '../text';
import type { NcPayload } from './protocol';

const bare = (t: string): string => t.replace(/\([^)]*\)/g, '').replace(/;.*$/, '').toUpperCase();

/** 이동마다 켜진 보정의 번호(model.ts offs). 적은 것이 없으면 -1 */
function offsetAt(nc: Pick<NcPayload, 'offs' | 'moves'>): (move: number) => number {
  const l = nc.offs ?? [];
  const at = new Int32Array(nc.moves.count).fill(-1);
  for (let q = 0; q < l.length; q += 2) at.fill(l[q + 1]!, l[q]!, l[q + 2] ?? nc.moves.count);
  return (i) => at[i]!;
}

const reg = (kind: GaugeReg['kind'], name: string, tool: number): GaugeReg => ({ id: name, kind, name, tool });

/** 켜진 날의 이름이나, 이름을 말할 수 없는 까닭 */
type Edge = { name: string } | LockWhy;
const named = (e: Edge, tail: string, kind: GaugeReg['kind'], tool: number): GaugeReg | LockWhy => (typeof e === 'string' ? e : reg(kind, `${e.name} ${tail}`, tool));

/** 켜진 번호 n의 칸 이름: Sinumerik 「T1 D2」, 선반 「T0111」, LinuxCNC 「T1」. 껐거나 모르면 까닭 */
function edgeName(nc: Pick<NcPayload, 'dialect' | 'tools'>, tool: number, n: number): Edge {
  if (nc.dialect === 'linuxcnc') return n > 0 ? { name: `T${n}` } : n ? 'slot' : 'nolen';
  if (nc.dialect !== 'siemens') {
    // T0100은 공구 1의 보정을 끈다. T1처럼 한두 자리면 적은 대로 부른다
    if (n < 0) return 'slot';
    if (n % 100 === 0) return 'off';
    return { name: n < 100 ? `T${n}` : `T${String(n).padStart(4, '0')}` };
  }
  const own = tool >= 100000 ? nc.tools.find((x) => x.number === tool)?.name : tool > 0 ? String(tool) : '';
  return n < 0 || !own ? 'slot' : n ? { name: `T${own} D${n}` } : 'off';
}

export interface MillParts {
  nc: NcPayload;
  /** 옮긴 길로 바꾼 해석 결과(옮기지 않으면 nc 그대로)와 이동 번호 */
  wide: NcPayload;
  via: CompVia | null;
  plan: CompPlan | null;
  rows: readonly SimToolRow[];
  stock: MillGauge['stock'];
}
export function millGauge({ nc, wide, via, plan, rows, stock }: MillParts, wcsName: (index: number, dialect: NcDialect) => string): MillGauge {
  const own = (i: number): number => (via ? via.of[i]! : i);
  const { moves: m } = nc;
  const hei = nc.kind === 'heidenhain';
  const sie = nc.dialect === 'siemens';
  const off = offsetAt(nc);
  const edge = (i: number): Edge => edgeName(nc, m.tool[i]!, off(i));
  /** 도는 이동마다 켜진 보정 구간 */
  const run = new Int32Array(m.count).fill(-1);
  plan?.steps.forEach((s, k) => run.fill(k, s.run.first, Math.min(s.run.end, m.count)));
  let flip = false;
  for (let l = 0; !flip && l < nc.source.lineCount; l++) flip = !hei && !sie && /G\s*44(?!\d|\.)/.test(bare(sourceLine(nc.source, l)));
  const auto = new Map<number, GaugeReg | LockWhy | null>();
  /** 사이클이 저절로 옮긴 길의 보정 */
  const cycle = (i: number): GaugeReg | LockWhy | null => {
    if (hei) return reg('rad', `T${m.tool[i]} DR`, m.tool[i]!);
    if (sie) return named(edge(i), 'R', 'rad', m.tool[i]!);
    const l = m.line[i]!;
    let r = auto.get(l);
    if (r === undefined) {
      const text = bare(sourceLine(nc.source, l));
      const d = /(?:^|[^A-Z])D\s*(\d+)/.exec(text);
      // D를 변수로 적었거나 적지 않았으면 그 번호를 모른다
      r = !/G\s*(?:1[23]|150)(?!\d)/.test(text) ? null : !d ? 'slot' : Number(d[1]) > 0 ? reg('rad', `D${Number(d[1])}`, m.tool[i]!) : null;
      auto.set(l, r);
    }
    return r;
  };
  return {
    moves: wide.moves,
    arcs: wide.arcs,
    line: (i) => m.line[own(i)]!,
    wcs: (i) => (hei ? 'PRESET' : wcsName(m.wcs[own(i)]!, nc.dialect)),
    tools: new Map(rows.map((r) => [r.number, { tool: r.tool, sure: r.diameterFrom !== 'default' }])),
    comp: (k) => {
      const i = own(k);
      const s = run[i]! >= 0 ? plan!.steps[run[i]!]! : null;
      if (!s) {
        const r = m.flags[i]! & FLAG_CYCLE ? cycle(i) : null;
        return r && (typeof r === 'string' ? r : { reg: r, side: 0 });
      }
      // D0은 고칠 칸이 없다
      if (!hei && !sie && nc.dialect !== 'linuxcnc' && m.dNum[i] === 0) return null;
      const [tool, d] = [m.tool[i]!, m.dNum[i]!];
      // 번호를 적지 않은 G41은 LinuxCNC면 그 공구의 줄이다. G41.1은 지름을 글에 적어 칸이 없다
      const linux = nc.dialect === 'linuxcnc' ? (s.run.slot ?? `T${d > 0 ? d : tool}`) : '';
      const r = hei ? reg('rad', `T${tool} DR`, tool) : sie ? named(edge(i), 'R', 'rad', tool) : /^G4[12]\.1 /.test(s.run.source) || (!linux && d < 0) ? 'slot' : reg('rad', linux ? `${linux} D` : `D${d}`, tool);
      // 왼쪽으로 옮기면 윤곽은 길의 오른쪽에 있다. 거울이면 뒤집힌다
      return typeof r === 'string' ? r : { reg: r, side: (s.run.side === 1) !== !!s.run.mirror ? -1 : 1 };
    },
    length: (k): GaugeReg | LockWhy => {
      const i = own(k);
      const tool = m.tool[i]!;
      if (hei) return reg('len', `T${tool} DL`, tool);
      if (sie) return named(edge(i), 'L1', 'len', tool);
      if (flip) return 'g44';
      const linux = nc.dialect === 'linuxcnc';
      const h = off(i);
      if (!(m.flags[i]! & FLAG_TOOL_LENGTH) || h === 0) return 'nolen';
      return h < 0 ? 'slot' : reg('len', linux ? `T${h} Z` : `H${h}`, tool);
    },
    stock,
    holes: nc.holes ?? null,
    inch: nc.units === 'inch',
  };
}

export function turnGauge(nc: NcPayload, loops: readonly TurnLoop[], rows: readonly TurnToolRow[], sure: boolean): TurnGauge {
  const { moves: m } = nc;
  const off = offsetAt(nc);
  return {
    loops,
    moves: m,
    line: (i) => m.line[i]!,
    tools: new Map(rows.filter((r) => !r.thread).map((r) => [r.number, r.tool])),
    regs: (i) => {
      const tool = m.tool[i]!;
      const name = edgeName(nc, tool, off(i));
      const x = named(name, 'X', 'x', tool);
      const z = named(name, 'Z', 'z', tool);
      return typeof x === 'string' ? x : typeof z === 'string' ? z : { x, z };
    },
    sure,
    inch: nc.units === 'inch',
  };
}
