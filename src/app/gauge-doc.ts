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
 * 어느 날이 켜졌는지는 글의 차례로 본다(부프로그램이 날을 바꾸면 틀릴 수 있어, 한 공구가 여러 번호를 쓰면 화면이 줄과 함께 보인다).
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

/** 줄마다 켜져 있는 날의 글(글의 차례): Sinumerik 「T1 D1」, 선반의 「T0101」 */
export function edgesOf(nc: Pick<NcPayload, 'source' | 'dialect'>, lathe: boolean): string[] {
  const { source, dialect } = nc;
  const out: string[] = [];
  let [t, d, now] = ['', 1, ''];
  for (let l = 0; l < source.lineCount; l++) {
    const text = bare(sourceLine(source, l));
    if (dialect === 'siemens') {
      const a = /(?:^|[^A-Z_$])T(?:\s*=\s*"([^"]+)"|\s*=?\s*(\d+))/.exec(text);
      if (a) [t, d] = [a[1] ?? a[2]!, 1];
      const b = /(?:^|[^A-Z_$])D(\d+)/.exec(text);
      if (b && Number(b[1]) > 0) d = Number(b[1]);
      if (t) now = `T${t} D${d}`;
    } else if (lathe && dialect !== 'linuxcnc') {
      // T0101: 뒤의 두 자리가 보정 번호다. 00은 끄는 것이라 앞의 것을 그대로 둔다
      const a = /(?:^|[^A-Z])T(\d{1,2})(\d{2})(?!\d)/.exec(text);
      if (a && a[2] !== '00') now = `T${a[1]!.padStart(2, '0')}${a[2]}`;
    } else {
      const a = /(?:^|[^A-Z])T(\d+)/.exec(text);
      if (a) now = `T${a[1]}`;
    }
    out.push(now);
  }
  return out;
}

const reg = (kind: GaugeReg['kind'], name: string, tool: number): GaugeReg => ({ id: name, kind, name, tool });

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
  const edges = sie ? edgesOf(nc, false) : [];
  const edge = (i: number): string => edges[m.line[i]!] || `T${m.tool[i]} D1`;
  /** 도는 이동마다 켜진 보정 구간 */
  const run = new Int32Array(m.count).fill(-1);
  plan?.steps.forEach((s, k) => run.fill(k, s.run.first, Math.min(s.run.end, m.count)));
  let flip = false;
  for (let l = 0; !flip && l < nc.source.lineCount; l++) flip = !hei && !sie && /G\s*44(?!\d|\.)/.test(bare(sourceLine(nc.source, l)));
  const auto = new Map<number, GaugeReg | null>();
  /** 사이클이 저절로 옮긴 길의 보정 */
  const cycle = (i: number): GaugeReg | null => {
    if (hei) return reg('rad', `T${m.tool[i]} DR`, m.tool[i]!);
    if (sie) return reg('rad', `${edge(i)} R`, m.tool[i]!);
    const l = m.line[i]!;
    let r = auto.get(l);
    if (r === undefined) {
      const d = /G\s*(?:1[23]|150)(?!\d)/.test(bare(sourceLine(nc.source, l))) ? /(?:^|[^A-Z])D\s*(\d+)/.exec(bare(sourceLine(nc.source, l))) : null;
      auto.set(l, (r = d && Number(d[1]) > 0 ? reg('rad', `D${Number(d[1])}`, m.tool[i]!) : null));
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
        return r && { reg: r, side: 0 };
      }
      // D0은 고칠 칸이 없다
      if (!hei && !sie && nc.dialect !== 'linuxcnc' && m.dNum[i] === 0) return null;
      const name = hei ? `T${m.tool[i]} DR` : sie ? `${edge(i)} R` : nc.dialect === 'linuxcnc' ? (s.run.slot ?? `T${m.tool[i]}`) : m.dNum[i]! > 0 ? `D${m.dNum[i]}` : (s.run.slot ?? `D${m.tool[i]}`);
      // 왼쪽으로 옮기면 윤곽은 길의 오른쪽에 있다. 거울이면 뒤집힌다
      return { reg: reg('rad', nc.dialect === 'linuxcnc' ? `${name} D` : name, m.tool[i]!), side: (s.run.side === 1) !== !!s.run.mirror ? -1 : 1 };
    },
    length: (k): GaugeReg | LockWhy => {
      const i = own(k);
      const tool = m.tool[i]!;
      if (hei) return reg('len', `T${tool} DL`, tool);
      if (sie) return reg('len', `${edge(i)} L1`, tool);
      if (flip) return 'g44';
      const h = m.hNum[i]!;
      if (!(m.flags[i]! & FLAG_TOOL_LENGTH) || h === 0) return 'nolen';
      return nc.dialect === 'linuxcnc' ? reg('len', `T${h > 0 ? h : tool} Z`, tool) : reg('len', `H${h > 0 ? h : tool}`, tool);
    },
    stock,
    holes: nc.holes ?? null,
    inch: nc.units === 'inch',
  };
}

export function turnGauge(nc: NcPayload, loops: readonly TurnLoop[], rows: readonly TurnToolRow[], sure: boolean): TurnGauge {
  const { moves: m } = nc;
  const edges = edgesOf(nc, true);
  return {
    loops,
    moves: m,
    line: (i) => m.line[i]!,
    tools: new Map(rows.filter((r) => !r.thread).map((r) => [r.number, r.tool])),
    regs: (i) => {
      const name = edges[m.line[i]!] || `T${m.tool[i]}`;
      const tool = m.tool[i]!;
      return { x: reg('x', `${name} X`, tool), z: reg('z', `${name} Z`, tool) };
    },
    sure,
    inch: nc.units === 'inch',
  };
}
