/**
 * 622차: 반경 보정(G41 · G42 · RL · RR)으로 옮긴 길로 예상 시간 · 재생 시계 · 공구마다의 길이를 잰다. 621차에 깎기는 옮긴 길을 깎게 됐지만 시간은 적힌 길의 것이라,
 * 바깥 윤곽을 짧게 안쪽을 길게 쟀다. 길은 깎기와 같은 것(comp-ui.ts compOf)이다. 얼마를 옮길지 모르면 적힌 길로 두고, 그렇다고 말한다.
 *
 * 해석 결과의 칸(timeline · stats · tools · pace)을 그 자리에서 바꾼다: 정보 탭 · 공구 표 · 재생 띠 · 작업 시트 · CSV · 견주기 · 줄 고치기가 모두 그 칸을 읽는다.
 * 처음 값은 따로 쥐고 있어, 고른 것이나 기계의 값이 바뀌면 거기서 다시 잰다. 옮기지 않는 프로그램은 손대지 않는다(같은 배열이다).
 *
 * 이동마다: 새 시간 = 적힌 시간 - 적힌 길을 간 시간 + 옮긴 길을 간 시간. 나머지(휴지 · 공구 교환 · 회전축이 더 도는 시간)는 그대로 남는다. 역시간(G93)은 블록의 시간이 정해져 있다.
 * 가속과 감속을 넣었으면 옮긴 길에서 다시 셈한다(pace.ts — 바깥 귀는 둥글게 돌아 덜 멈추고, 안쪽 귀는 그대로 꺾인다).
 *
 * 일의 양: 이동 수 + 옮긴 길의 조각 수.
 */
import { FLAG_INVERSE_TIME, FLAG_PER_REV, MOVE_RAPID, type NcPace, type NcProgram, type NcTool } from '../model';
import { applyPace } from '../pace';
import { lengthOf } from '../sim/load';
import { simToolRows, usedTools } from '../sim/setup';
import type { SimToolTable } from '../sim/tool';
import { widenFaces, type CompVia } from '../sim/via';
import { sourceLine } from '../text';
import { moveStartTime } from '../view/playback';
import { compLost, compOf, lineIn, type Comp } from './comp-ui';
import { playPosition, type NcDoc } from './doc';
import { TOOLS_KEY, readJson } from './faces';
import { machineRadius } from './machine';
import type { NcPayload } from './protocol';

/** 옮기기 앞의 값 */
interface Written {
  via: CompVia | null;
  timeline: Float64Array;
  stats: NcPayload['stats'];
  tools: Pick<NcTool, 'time' | 'feedLength' | 'rapidLength'>[];
  pace?: NcPace;
}
const kept = new WeakMap<NcPayload, Written>();
const first = (nc: NcPayload, was: Written): Pick<NcPayload, 'timeline' | 'stats' | 'tools' | 'pace'> => ({ timeline: was.timeline, stats: was.stats, tools: nc.tools.map((t, k) => ({ ...t, ...was.tools[k] })), ...(was.pace ? { pace: was.pace } : {}) });
/** 적힌 길로 잰 값을 든 사본(두 프로그램을 견주거나 이을 때) */
export function asWritten(nc: NcPayload): NcPayload {
  const was = kept.get(nc);
  if (!was) return nc;
  const { compTime: _, ...rest } = nc;
  return { ...rest, ...first(nc, was) };
}

/** PaceLog의 이동 번호를 옮긴 목록의 것으로 */
function marksOf({ marks: m }: NcPace, { at }: CompVia): NonNullable<NcPace['marks']> {
  const n = at.length - 1;
  const to = (i: number): number => at[Math.min(i, n)]!;
  const row = (list: readonly number[], size: number, first: (i: number) => number): number[] => list.map((v, k) => (k % size ? v : first(v)));
  /** [첫 이동, 수, …] */
  const span = (list: readonly number[], size: number): number[] => list.map((v, k) => (k % size === 0 ? to(v) : k % size === 1 ? to(list[k - 1]! + v) - to(list[k - 1]!) : v));
  return {
    ...m!,
    stops: m!.stops.map(to),
    // 폭은 적은 블록의 끝부터 듣는다: 그 이동의 마지막 조각까지는 앞의 폭이다
    widths: row(m!.widths, 5, (i) => (i < n ? at[i + 1]! - 1 : at[n]!)),
    joined: span(m!.joined, 2),
    dogs: span(m!.dogs, 2),
    turned: span(m!.turned, 3),
    grids: row(m!.grids, 4, to),
  } as NonNullable<NcPace['marks']>;
}

/** 옮긴 길로 잰 값을 해석 결과에 넣는다 */
function shift(nc: NcPayload, was: Written, v: CompVia): void {
  const { moves: m, arcs } = nc;
  const old = { kind: m.kind, points: m.points, arc: m.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep };
  const n = v.of.length;
  /** 조각마다의 이송(단위/분)과 시간, 이동마다 늘어난 시간 */
  const feed = new Float32Array(n);
  const time = new Float32Array(n);
  const more = new Float64Array(m.count);
  const stats = (nc.stats = { ...was.stats });
  const tools = new Map(nc.tools.map((t) => [t.number, t]));
  for (let i = 0; i < m.count; i++) {
    const rapid = m.kind[i] === MOVE_RAPID;
    const written = lengthOf(old, i);
    const [a, b] = [v.at[i]!, v.at[i + 1]!];
    const sec = was.timeline[i]! - (i ? was.timeline[i - 1]! : 0) - (was.pace?.extra[i] ?? 0);
    const fl = m.flags[i]!;
    const f = m.feed[i]!;
    let rate = rapid ? stats.rapidFeed : f > 0 ? f : 0;
    if (!rapid && fl & FLAG_PER_REV) rate *= Math.abs(m.spindle[i]!);
    let all = 0;
    let gone = 0;
    for (let k = a; k < b; k++) {
      const l = lengthOf(v, k);
      all += l;
      gone += l / (v.rate?.[k] ?? 1);
    }
    // 역시간: 블록의 시간이 정해져 있어 옮긴 길이 길면 그만큼 빠르게 간다
    if (!rapid && fl & FLAG_INVERSE_TIME) rate = f * gone;
    for (let k = a; k < b; k++) {
      feed[k] = rate * (v.rate?.[k] ?? 1);
      time[k] = feed[k]! > 0 ? (lengthOf(v, k) / feed[k]!) * 60 : 0;
    }
    const d = all - written;
    if (Math.abs(d) <= 1e-9 * written && !v.rate) continue;
    const tool = tools.get(m.tool[i]!);
    stats[rapid ? 'rapidLength' : 'feedLength'] += d;
    if (tool) tool[rapid ? 'rapidLength' : 'feedLength'] += d;
    if (!(rate > 0) || (!rapid && fl & FLAG_INVERSE_TIME)) continue;
    // 축마다 따로 가는 급속은 길이보다 빨리 간다: 가던 만큼의 비로
    const own = Math.min(Math.max(0, sec), (written / rate) * 60);
    more[i] = rapid ? (own * d) / written : (gone / rate) * 60 - own;
  }
  if (was.pace?.marks) {
    // 가속과 감속은 옮긴 길에서 다시
    const flags = new Uint16Array(n);
    const [tool, spindle] = [new Int32Array(n), new Float32Array(n)];
    for (let k = 0; k < n; k++) {
      const i = v.of[k]!;
      // 회전당 이송과 역시간은 분당 이송으로 바꿔 두었다
      flags[k] = m.flags[i]! & ~(FLAG_PER_REV | FLAG_INVERSE_TIME);
      [tool[k], spindle[k]] = [m.tool[i]!, m.spindle[i]!];
    }
    const p = {
      units: nc.units,
      source: nc.source,
      moves: { count: n, kind: v.kind, points: v.points, arc: v.arc, feed, flags, tool, spindle, time },
      arcs: { center: v.arcCenter, plane: v.arcPlane, sweep: v.arcSweep },
      ...(nc.faces ? { faces: widenFaces(nc.faces, v) } : {}),
      stats: { ...stats },
      tools: [],
      pace: { ...was.pace, extra: new Float32Array(n), added: 0, marks: marksOf(was.pace, v) },
    } as unknown as NcProgram;
    applyPace(p);
    const extra = new Float32Array(m.count);
    for (let k = 0; k < n; k++) extra[v.of[k]!]! += p.pace!.extra[k]!;
    for (let i = 0; i < m.count; i++) more[i]! += extra[i]! - was.pace.extra[i]!;
    nc.pace = { ...was.pace, extra, added: p.pace!.added, widths: widthTimes(was.pace, more) };
  }
  const line = new Float64Array(m.count);
  let at = 0;
  for (let i = 0; i < m.count; i++) {
    const sec = was.timeline[i]! - (i ? was.timeline[i - 1]! : 0);
    const d = Number.isFinite(more[i]!) ? Math.max(more[i]!, -sec) : 0;
    line[i] = at += sec + d;
    if (!d) continue;
    stats[m.kind[i] === MOVE_RAPID ? 'rapidTime' : 'feedTime'] += d;
    stats.time += d;
    const tool = tools.get(m.tool[i]!);
    if (tool) tool.time += d;
  }
  nc.timeline = line;
}

/** 폭마다의 시간에도 늘어난 만큼 */
function widthTimes({ widths, marks }: NcPace, more: Float64Array): NcPace['widths'] {
  const w = marks!.widths;
  const out = widths.map((x) => ({ ...x }));
  const of = (k: number): NcPace['widths'][number] | undefined => {
    const [dev, cut, rapid] = k < 0 ? [-1, 0, 0] : [w[k + 2], w[k + 3], w[k + 4]];
    return out.find((x) => x.dev === dev && x.cut === cut && x.rapid === rapid);
  };
  if (!out.length) return out;
  let k = -5;
  let cur = of(k);
  for (let i = 0; i < more.length; i++) {
    while (k + 5 < w.length && w[k + 5]! <= i) cur = of((k += 5));
    if (cur) cur.time += more[i]!;
  }
  return out;
}

/** 해석 결과의 시간과 길이를 comp의 길로. by = 고른 것과 기계의 값. 바뀌었으면 참 */
export function retime(nc: NcPayload, comp: Comp, by = ''): boolean {
  const { via } = comp;
  const had = kept.get(nc);
  const same = (had?.via ?? null) === via;
  if (!same) {
    const was: Written = had ?? { via, timeline: nc.timeline, stats: nc.stats, tools: nc.tools.map(({ time, feedLength, rapidLength }) => ({ time, feedLength, rapidLength })), ...(nc.pace ? { pace: nc.pace } : {}) };
    kept.set(nc, was);
    was.via = via;
    Object.assign(nc, first(nc, was));
    if (via) shift(nc, was, via);
  }
  const lost = compLost(comp);
  const old = nc.compTime;
  nc.compTime = { written: via ? kept.get(nc)!.stats.time : null, lost, by };
  return !same || old?.lost !== lost;
}

type Timed = Pick<NcDoc, 'nc' | 'job' | 'compAs'> & Partial<Pick<NcDoc, 'scene' | 'playSec' | 'playMove'>>;
/** 문서의 시간과 길이를 지금 고른 것과 공구 표로 다시 잰다(comp를 주면 그 길로). 재생 자리는 같은 이동의 같은 데에 둔다. 바뀌었으면 참 */
export function timeDoc(d: Timed, comp?: Comp | null): boolean {
  const { nc } = d;
  if (!nc?.compRuns?.length || nc.lathe) return false;
  if (comp === undefined) {
    const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, readJson<SimToolTable>(TOOLS_KEY, {}));
    comp = compOf(nc, rows, d.compAs ?? null, lineIn(d));
  }
  if (!comp) return false;
  const at = typeof d.playSec === 'number' ? playPosition(d as NcDoc) : null;
  const slots = [...new Set(nc.compRuns.flatMap((r) => r.slot ?? []))];
  if (!retime(nc, comp, JSON.stringify([d.compAs, slots.map((s) => machineRadius(s, false))]))) return false;
  // 공구 탭은 장면의 표를 그린다(색이 붙은 사본)
  const shown = (d.scene?.meta as { tools?: NcTool[] } | undefined)?.tools ?? [];
  for (const t of shown) {
    const own = nc.tools.find((x) => x.number === t.number);
    if (own) [t.time, t.feedLength, t.rapidLength] = [own.time, own.feedLength, own.rapidLength];
  }
  if (at && at.move >= 0) {
    const from = moveStartTime(nc.timeline, at.move);
    d.playSec = from + (nc.timeline[at.move]! - from) * at.frac;
  }
  return true;
}
