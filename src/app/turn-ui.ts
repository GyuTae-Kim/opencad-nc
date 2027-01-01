/**
 * 614차: 선반 프로그램의 깎기 탭 — 회전체로 깎은 모양(3D · 단면), 급속이 소재를 지나는 줄, 가공마다의 절입과 부피, 소재와 공구 표(셈은 src/sim/turn.ts, sim.ts와 같은 늦게 받는 조각).
 *
 * - 밀링의 깎기 탭과 같은 자리에 같은 말로 둔다. 켜고 끄기 · 공구 경로 · 색 · 알림은 sim.ts의 것이고, 여기는 그 사이에 드는 것만 짓는다.
 * - 프로그램을 처음에 끝까지 한 번 깎으므로 목록과 표는 늘 프로그램 전체의 것이다. 3D와 단면만 재생 자리를 따라간다.
 * - 선반 프로그램에는 봉의 크기도 날의 모양도 거의 없다. 어림한 것은 그렇다고 적고, 모르는 것은 깎지 않고 센다.
 * - 고친 공구 값은 문서의 이름마다 이 브라우저에 기억한다: 같은 번호라도 프로그램마다 다른 공구다(밀링의 공구 표와 다르다).
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { LATHE_TIP } from '../comp';
import { cutSpeeds } from '../sim/load';
import { DEPTH_RAMP, RAPID_RGB, STOCK_CUT_RGB, STOCK_RGB, type SimColorMode } from '../sim/mesh';
import type { SimPosition } from '../sim/engine';
import type { SimRequest, SimResponse, SimTurnRequest, SimTurnUpdate } from '../sim/protocol';
import type { SimBox } from '../sim/setup';
import { TURN_TOOL_KINDS, type TurnFacts, type TurnHit, type TurnJob, type TurnSkip, type TurnStock, type TurnTool, type TurnToolKind } from '../sim/turn';
import { turnComp, turnFeeds, turnJobs, turnPoints, turnSpins, turnStock, turnToolRows, type TurnToolRow, type TurnToolTable } from '../sim/turn-setup';
import type { HoldHit, TurnHold } from '../sim/turn-hold';
import type { TurnSpot } from '../sim/turn-spots';
import { SKIN_RAPID, SKIN_RAW, revolve, ringOf, type TurnLoop } from '../sim/turn-shape';
import { turnCuts } from '../power';
import { sourceLine } from '../text';
import { docLate } from './core';
import { jobLineOf, lineAtLabel, unitLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { TURN_KEY as KEY, readJson } from './faces';
import { fileText } from './filetext';
import { fmtInt, fmtNum } from './format';
import { mixText } from './i18n';
import { AIR, airKnown, airTables, printAir, renderAir, type AirHost } from './air-ui';
import { renderCond, type CondHost, type CondKit } from './cond-ui';
import type { LoadCell } from './load-ui';
import type { PowerFacts } from './sim';
import { SPOT } from '../sim/kinds';
import { plain, saveValue } from './settings';
import { LOOSE, LOOSE_HEAD, type TouchHost, type TouchRow } from './touch-ui';

/** 기억하는 문서의 수(오래 쓰지 않은 것부터 잊는다) */
const FILES = 200;
const GROUP = '깎인 소재';
const ID = 'sim-turn';
const KIND: Record<TurnToolKind, string> = { turn: '선삭 날', groove: '홈 · 절단', face: '앞면 홈', drill: '드릴(축 위)', live: '도는 공구', none: '보지 않음' };
const FROM = { file: '파일 값', user: '사용자 값', default: '어림' } as const;
/** 고를 수 있는 향한 쪽(선삭 날 · 홈). 번호는 LinuxCNC의 것이고 화면에는 쪽만 적는다 */
const TIPS: Partial<Record<TurnToolKind, readonly number[]>> = { turn: [4, 3, 8, 1, 2, 6, 5, 7], groove: [4, 8, 3, 1, 6, 2], face: [4, 5, 1] };
/** 표에 적는 닿은 줄의 수 */
const LIST = 200;
type Sorted = Record<'sure' | 'loose' | 'unsure' | 'bar' | 'late', (TurnHit & { line: number })[]>;

/** 깎기 탭이 주는 것 */
interface TurnHost {
  doc(): NcDoc | null;
  worker(): Worker;
  fault(ev: Event): string;
  /** 재생 자리 */
  target(d: NcDoc): SimPosition;
  /** 단면이 바뀜(3D의 그물 하나) · 안 것이나 상태가 바뀜(탭을 다시 그림) · 진행 글만 */
  changed(what: 'mesh' | 'facts' | 'progress'): void;
  fail(message: unknown): void;
  select(line: number, moves: number[]): void;
}

/** 깎기 탭의 칸 만들기(sim.ts) */
interface TurnKit {
  group(title: string, ...children: (Node | null)[]): HTMLElement;
  fields(title: string, ...children: (Node | null)[]): HTMLElement;
  row(k: string, ...v: (Node | string)[]): HTMLElement;
  /** 수 칸(NaN이면 빈칸): 자리 · 크기(0보다 큼) · 0부터 */
  num(v: number, label: string, set: (n: number) => void, of: 'coord' | 'size' | 'gap'): HTMLInputElement;
  /** 634차: 비울 수 있는 칸(줄 번호는 1부터) */
  blank(v: number | null, label: string, set: (n: number | null) => void, of: 'coord' | 'size' | 'line'): HTMLInputElement;
  forget(sec: Element): void;
  /** 619차: 절삭 조건의 칸 만들기 */
  cond: CondKit;
}

/** 모두 깎아 안 것과, 그것을 셈한 물음의 글(같은 물음이면 다시 셈하지 않는다) */
interface Known {
  of: object;
  sig: string;
  facts: TurnFacts;
}

/** 634차: 넣은 척과 심압대(지름과 Z는 mm, 줄은 1부터). 비운 것은 없다 */
interface HoldUser {
  /** 척의 바깥지름과 조의 앞면 */
  dia?: number;
  jaw?: number;
  /** 심압대의 지름과 앞 끝, 나와 있는 첫 줄과 끝 줄 */
  tail?: number;
  end?: number;
  from?: number;
  to?: number;
}
const HOLDS = ['dia', 'jaw', 'tail', 'end', 'from', 'to'] as const;

const stockOk = (s: TurnStock): boolean => s.outer > 0 && s.inner >= 0 && s.inner < s.outer && s.front > s.back && [s.outer, s.front, s.back].every((v) => Math.abs(Math.fround(v)) < Infinity);

/** 선반으로 읽은 G-code인가(이 탭이 깎는 것) */
export const canTurn = (d: NcDoc): boolean => d.nc?.kind === 'gcode' && !!d.nc.lathe;

/** 635차: 선반의 길은 XZ 평면에 있다 */
const TURN_UPS = [[0, 1, 0], [1, 0, 0]];
const at = (p: number, l: readonly number[]): [readonly number[], readonly number[]] => [[l[p * 4]!, 0, l[p * 4 + 1]!], [l[p * 4 + 2]!, 0, l[p * 4 + 3]!]];

const THIN_HOLDER = (n: number): string => `홀더 폭을 넣지 않은 바깥 공구 ${fmtInt(n)}개는 날만 봤습니다. 아래 「공구」에 넣으면 홀더도 봅니다.`;

export class TurnDesk {
  rows: TurnToolRow[] = [];
  facts: TurnFacts | null = null;
  loops: TurnLoop[] | null = null;
  /** 단면의 자리와, 거기까지의 몫(0 … 1) · 셈한 시간 */
  pos: SimPosition | null = null;
  at = 0;
  ms = 0;
  private of: object | null = null;
  private name = '';
  private auto: TurnStock | null = null;
  private own: TurnStock | null = null;
  /** 647차: 가공 짓기가 문서를 열며 소재를 함께 주었다(어림이 아니다) */
  private given = false;
  private user: TurnToolTable = {};
  /** 634차: 척과 심압대 */
  private grip: HoldUser = {};
  /** 가공마다의 사이클 이름(turnJobs) */
  private jobs: { at: Int32Array; code: string[] } = { at: new Int32Array(0), code: [] };
  /** 보정 경로의 알림(요소가 노즈보다 짧음 등) */
  private notes: string[] = [];
  private w: Worker | null = null;
  private gen = 0;
  private sent: SimPosition | null = null;
  private known: Known | null = null;
  private sig = '';

  constructor(private readonly host: TurnHost) {}

  /** 문서마다 한 번: 공구 표와 소재의 처음 값 */
  open(d: NcDoc): void {
    const nc = d.nc!;
    if (this.of === nc) return;
    this.of = nc;
    this.name = d.name;
    const all = readJson<Record<string, unknown>>(KEY, {});
    const mine = Object.hasOwn(all, d.name) ? all[d.name] : null;
    const { hold, ...tools } = plain(mine) ? mine : {};
    this.user = Object.fromEntries(Object.entries(tools).filter(([, v]) => plain(v))) as TurnToolTable;
    this.grip = plain(hold) ? Object.fromEntries(HOLDS.flatMap((k) => (typeof hold[k] === 'number' && Number.isFinite(hold[k]) ? [[k, hold[k]]] : []))) : {};
    const line = (i: number): string => sourceLine(nc.source, i);
    this.jobs = turnJobs(nc, line);
    this.known = null;
    this.guess(d);
  }

  /** 공구 표와 소재의 어림을 다시 */
  private guess(d: NcDoc): void {
    const nc = d.nc!;
    this.rows = turnToolRows(nc, (i) => sourceLine(nc.source, i), nc.source.lineCount, this.user);
    const { stock } = nc;
    this.given = !!stock;
    this.auto = stock ? { outer: stock.max[0], inner: stock.bore ?? 0, back: stock.min[2], front: stock.max[2], ...(stock.left ? { left: stock.left } : {}) } : turnStock(nc, this.rows);
  }

  /** 새 문서(keep = 같은 문서를 같은 꼴로 다시 읽음: 직접 정한 소재는 그대로) */
  reset(keep: boolean): void {
    this.stop();
    this.of = null;
    this.known = null;
    if (!keep) this.own = null;
  }

  stop(): void {
    this.gen++;
    this.w?.terminate();
    this.w = null;
    this.facts = this.loops = this.pos = this.sent = null;
    this.at = this.ms = 0;
  }

  /** 소재의 크기를 정한 곳 */
  private from(): string {
    return this.own ? '직접 정함' : this.auto?.left ? '첫 물림이 깎고 남긴 모양' : this.given ? '가공 짓기에 넣은 소재' : '프로그램에서 어림';
  }

  stock(): TurnStock | null {
    return this.own ?? this.auto;
  }

  /** 3D에서 차지하는 범위 */
  box(): SimBox | null {
    const s = this.stock();
    return s && { min: [-s.outer, -s.outer, s.back], max: [s.outer, s.outer, s.front] };
  }

  /** 셈할 수 없는 까닭(되면 null) */
  why(): string | null {
    const s = this.stock();
    if (!s) return '이송으로 깎는 이동이 없어 소재의 크기를 어림할 수 없습니다.';
    return stockOk(s) ? null : '소재의 크기가 올바르지 않습니다(바깥지름은 안지름보다 크고, 앞면은 척 쪽 끝보다 앞이어야 합니다).';
  }

  private request(d: NcDoc, target: SimPosition, bites = false): SimTurnRequest {
    const nc = d.nc!;
    const inch = nc.units === 'inch';
    const m = nc.moves;
    const comp = turnComp(nc, this.rows, inch ? 0.00002 : 0.0005, (l) => lineText(d, l));
    this.notes = comp?.warnings ?? [];
    return {
      type: 'turn',
      gen: this.gen,
      inch,
      target,
      moves: { count: m.count, kind: m.kind, points: turnPoints(nc, this.rows), tool: m.tool, flags: m.flags, arc: m.arc, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep, ...(nc.entry === undefined ? {} : { entry: true }) },
      speed: cutSpeeds(m, nc.arcs, nc.timeline, nc.pace?.extra),
      feed: turnFeeds(m),
      spins: turnSpins(nc),
      jobs: this.jobs.at,
      threads: Int32Array.from(nc.threads ?? []),
      tools: this.rows.map((r) => ({ number: r.number, tool: r.tool })),
      stock: this.stock()!,
      guess: !this.own && !this.given,
      comp: comp && { at: comp.at, seg: comp.seg },
      tol: inch ? 0.0005 : 0.01,
      ...(this.holdOf(d) ? { hold: this.holdOf(d)! } : {}),
      ...(bites ? { bites: true } : {}),
    };
  }

  /** 634차: 넣은 척과 심압대(문서의 단위). 지름과 Z를 모두 넣은 것만 본다 */
  private holdOf(d: NcDoc): TurnHold | null {
    const nc = d.nc!;
    const u = nc.units === 'inch' ? 1 / 25.4 : 1;
    const { dia, jaw, tail, end, from, to } = this.grip;
    const chuck = dia && jaw !== undefined ? { r: (dia * u) / 2, z: jaw * u } : null;
    const line = nc.moves.line;
    const away = from || to ? Uint8Array.from({ length: nc.moves.count }, (_, i) => +(line[i]! + 1 < (from ?? 1) || line[i]! + 1 > (to ?? Infinity))) : null;
    const rest = tail && end !== undefined ? { r: (tail * u) / 2, z: end * u, away } : null;
    return chuck || rest ? { chuck, tail: rest } : null;
  }

  /** 643차: 깎아 본 답에 드는 값들(고쳤으면 다시 보아야 한다) */
  stamp(d: NcDoc): string {
    this.open(d);
    return this.signature();
  }

  private signature(): string {
    return JSON.stringify([this.stock(), !this.own && !this.given, this.rows.map((r) => [r.number, r.tool]), this.grip]);
  }

  start(d: NcDoc): void {
    this.stop();
    const w = (this.w = this.host.worker());
    w.onmessage = ({ data }: MessageEvent<SimResponse>) => {
      if (this.w !== w || data.gen !== this.gen) return;
      if (data.type === 'error') this.host.fail(data.message);
      else if (data.type === 'turn') this.got(d, data);
    };
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      if (this.w === w) this.host.fail(this.host.fault(ev));
    };
    this.sent = this.host.target(d);
    this.sig = this.signature();
    w.postMessage(this.request(d, this.sent));
  }

  private got(d: NcDoc, m: SimTurnUpdate): void {
    this.at = m.at;
    this.ms = m.ms;
    if (m.facts) {
      this.facts = m.facts;
      this.known = { of: d.nc!, sig: this.sig, facts: m.facts };
    }
    if (m.loops) {
      this.loops = m.loops;
      this.pos = m.pos!;
      this.host.changed('mesh');
    }
    this.host.changed(m.facts ? 'facts' : 'progress');
  }

  follow(t: SimPosition): void {
    if (!this.w || (this.sent && this.sent.move === t.move && this.sent.frac === t.frac)) return;
    this.sent = t;
    this.w.postMessage({ type: 'target', gen: this.gen, target: t } satisfies SimRequest);
  }

  computing(): boolean {
    return !!this.w && (!this.loops || !this.pos || !this.sent || this.pos.move !== this.sent.move || Math.abs(this.pos.frac - this.sent.frac) > 1e-9);
  }

  /** 3D에 올릴 그물 */
  mesh(mode: SimColorMode): Mesh3d | null {
    const s = this.stock();
    if (!this.loops || !s) return null;
    const origin: [number, number, number] = [0, 0, (s.back + s.front) / 2];
    const paint = (skin: number, r: number): readonly [number, number, number] => {
      if (skin === SKIN_RAPID) return RAPID_RGB;
      if (skin === SKIN_RAW) return STOCK_RGB;
      if (mode === 'stock') return STOCK_CUT_RGB;
      const f = Math.max(0, Math.min(1, (s.outer - r) / s.outer)) * (DEPTH_RAMP.length - 1);
      const k = Math.min(DEPTH_RAMP.length - 2, Math.floor(f));
      const [a, b] = [DEPTH_RAMP[k]!, DEPTH_RAMP[k + 1]!];
      return [0, 1, 2].map((j) => a[j]! + (b[j]! - a[j]!) * (f - k)) as [number, number, number];
    };
    const m = revolve(this.loops, ringOf(this.loops, s.outer / 2000), origin, paint);
    return { id: ID, name: GROUP, group: GROUP, positions: m.positions, normals: m.normals, colors: m.colors, indices: m.indices, color: [STOCK_RGB[0], STOCK_RGB[1], STOCK_RGB[2], 1], origin, doubleSided: false, triangleEdges: false, capGroup: 'sim-stock' };
  }

  /** 자동 확인용 */
  state(): { stock: TurnStock | null; tools: [number, TurnTool][]; hits: number; holds: number; jobs: number; parted: number | null; skipped: number; points: number } {
    const f = this.facts;
    return {
      stock: this.stock(),
      tools: this.rows.map((r) => [r.number, r.tool]),
      hits: f?.hits.length ?? -1,
      holds: f?.holds?.length ?? -1,
      jobs: f?.jobs.length ?? -1,
      parted: f?.parted?.z ?? null,
      skipped: Object.values(f?.skips ?? {}).reduce((n, s) => n + s.count, 0),
      points: this.loops?.reduce((n, l) => n + l.skin.length, 0) ?? 0,
    };
  }

  // ───────────────────────── 고치기 ─────────────────────────

  /** 소재를 고침(null이면 자동으로) */
  setStock(s: TurnStock | null): void {
    this.own = s;
  }

  /** 공구 하나를 고침(기억) */
  private edit(d: NcDoc, number: number, patch: Partial<TurnTool>): void {
    this.user = { ...this.user, [number]: { ...this.user[number], ...patch } };
    this.save();
    this.guess(d);
  }

  private save(): void {
    const { [this.name]: _, ...rest } = readJson<Record<string, unknown>>(KEY, {});
    const old = Object.entries(rest);
    const mine = { ...this.user, ...(Object.keys(this.grip).length ? { hold: this.grip } : {}) };
    saveValue(KEY, { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), ...(Object.keys(mine).length ? { [this.name]: mine } : {}) });
  }

  // ───────────────────────── 탭 ─────────────────────────

  /** 처음 묶음에 드는 풀이와 단면 */
  head(d: NcDoc, on: boolean): HTMLElement[] {
    const p = (t: string, cls = 'hint'): HTMLElement => h('p', { class: cls }, t);
    return [
      ...(on && this.loops ? [this.drawing(this.holdOf(d))] : []),
      p('소재가 도는 회전체로 깎은 결과입니다. 날은 노즈의 원과 향한 쪽만 봅니다. 인서트의 각이 프로그램에 없어, 날의 뒤쪽이 벽에 닿는 것은 보지 않았습니다.'),
      ...(on ? this.unseen(d, this.facts).map((t) => p(t)) : []),
    ];
  }

  /** 깎지 않은 것과 어림한 것 */
  private unseen(d: NcDoc, facts: TurnFacts | null): string[] {
    const { rows } = this;
    const say = (k: TurnSkip, text: (count: number) => string): string[] => (facts?.skips[k] ? [text(facts.skips[k].count)] : []);
    const used = rows.filter((r) => !r.thread && r.tool.kind !== 'none' && r.tool.kind !== 'live');
    const sharp = used.filter((r) => r.tool.kind === 'turn' && r.from.r === 'default').length;
    const tip = used.filter((r) => r.tool.kind === 'turn' && r.from.tip === 'default').length;
    const parted = facts?.parted;
    return [
      ...say('size', (count) => `폭이나 지름을 모르는 홈 공구와 드릴의 절삭 이동 ${fmtInt(count)}개는 깎지 않았습니다. 아래 「공구」에 넣으면 깎습니다.`),
      ...say('thread', (count) => `나사를 깎는 이동 ${fmtInt(count)}개는 깎지 않았습니다. 그 자리는 나사를 내기 전의 지름으로 보입니다.`),
      ...say('live', (count) => `축에서 벗어난 구멍이나 옆을 파는 절삭 이동 ${fmtInt(count)}개는 깎지 않았습니다.`),
      ...say('none', (count) => `보지 않게 둔 공구의 절삭 이동 ${fmtInt(count)}개는 깎지 않았습니다.`),
      ...(sharp ? [`노즈 반지름을 모르는 공구 ${fmtInt(sharp)}개는 뾰족한 날로 봤습니다. 테이퍼와 원호, 안쪽 귀의 모양이 실제와 다를 수 있습니다.`] : []),
      ...(tip ? [`날이 향한 쪽이 파일에 없는 공구 ${fmtInt(tip)}개는 깎는 길에서 어림했습니다.`] : []),
      ...(this.notes.length ? ['보정을 켠 길에 살펴볼 데가 있습니다. 컨트롤러가 거기서 멈추거나 모양이 다를 수 있습니다.', ...this.notes] : []),
      ...(parted ? [`${lineText(d, d.nc!.moves.line[parted.move]!)}번 줄에서 절단했습니다(Z ${fmtNum(parted.z)}).`] : []),
    ];
  }

  /** 단면(축의 위아래로 비춘 것). 처음 소재는 끊은 선. 634차: 넣은 척과 심압대는 회색 */
  private drawing(hold: TurnHold | null): HTMLElement {
    const s = this.stock()!;
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
      const e = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      return e;
    };
    const pad = 0.03 * Math.max(s.front - s.back, 2 * s.outer);
    const { chuck = null, tail = null } = hold ?? {};
    // 척은 조의 앞면이, 심압대는 앞 끝이 보이게 그림을 넓힌다
    const more = 0.12 * (s.front - s.back);
    const [left, right] = [Math.min(s.back - pad, chuck ? chuck.z - more : Infinity), Math.max(s.front + pad, tail ? tail.z + more : -Infinity)];
    const top = Math.max(s.outer, chuck?.r ?? 0, tail?.r ?? 0) + pad;
    const svg = el('svg', { viewBox: `${left} ${-top} ${right - left} ${2 * top}`, preserveAspectRatio: 'xMidYMid meet', style: `display:block;width:100%;height:auto;max-height:220px` });
    const n = (v: number): number => Math.round(v * 1e4) / 1e4;
    let path = '';
    for (const up of [-1, 1])
      for (const { points: p } of this.loops!) {
        for (let k = 0; k < p.length; k += 2) path += `${k ? 'L' : 'M'}${n(p[k]!)} ${n(up * p[k + 1]!)}`;
        path += 'Z';
      }
    const thin = { 'vector-effect': 'non-scaling-stroke' };
    const gray = { ...thin, style: 'fill:var(--border);stroke:var(--text-dim);stroke-width:1' };
    if (chuck && chuck.r > s.outer) for (const y of [-chuck.r, s.outer]) svg.append(el('rect', { ...gray, x: left, y, width: chuck.z - left, height: chuck.r - s.outer }));
    if (tail) svg.append(el('rect', { ...gray, x: tail.z, y: -tail.r, width: right - tail.z, height: 2 * tail.r }));
    svg.append(
      el('path', { ...thin, d: path, 'fill-rule': 'evenodd', style: 'fill:var(--accent-soft);stroke:var(--accent);stroke-width:1.25' }),
      el('rect', { ...thin, x: s.back, y: -s.outer, width: s.front - s.back, height: 2 * s.outer, style: 'fill:none;stroke:var(--text-dim);stroke-width:1;stroke-dasharray:4 3' }),
      el('line', { ...thin, x1: left, x2: right, y1: 0, y2: 0, style: 'stroke:var(--text-dim);stroke-width:1;stroke-dasharray:10 3 2 3' }),
    );
    return h('div', { role: 'img', 'aria-label': hold ? '깎은 모양과 척 · 심압대의 단면' : '깎은 모양의 단면' }, svg);
  }

  /** 닿은 줄과 표, 소재와 공구 */
  fill(body: HTMLElement, d: NcDoc, on: boolean, kit: TurnKit, redo: () => void): void {
    const { facts } = this;
    if (on && facts) {
      this.lists(body, d, facts, kit);
      body.append(kit.group('한꺼번에 깎는 양', ...this.volumes(d, facts)));
      body.append(...renderCond(this.condHost(d, facts), kit.cond));
      const air = this.airHost(d, facts);
      if (air) body.append(kit.group(AIR, ...renderAir(air)));
    }
    body.append(this.stockGroup(d, kit, redo), this.holdGroup(d, kit, redo), this.toolGroup(d, kit, redo));
  }

  private lists(body: HTMLElement, d: NcDoc, facts: TurnFacts, kit: TurnKit): void {
    const u = unitLabel(d.scene.units);
    const hint = (t: string): HTMLElement => h('p', { class: 'hint' }, t);
    const line = (i: number): number => d.nc!.moves.line[i]!;
    const list = (key: string, hits: Sorted['sure'], depth: boolean): (Node | null)[] =>
      hits.length
        ? docLate().moreList(d, key, h('ul', { class: 'warn-list' }), hits.length, LIST, (k) => {
            const r = hits[k]!;
            const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, r.line), 'ln'), h('span', { class: 'msg' }, this.toolSpan(d, d.nc!.moves.tool[r.move]!), ...(depth ? [' · ', h('span', {}, `깊이 ${fmtNum(r.depth)} ${u}`)] : [])));
            b.addEventListener('click', () => this.host.select(r.line, [r.move]));
            return h('li', {}, b);
          })
        : [];
    const { sure, loose, unsure, bar, late } = this.sorted(d, facts);
    if (facts.holds) {
      const held = this.held(d, facts.holds);
      const rows = docLate().moreList(d, 'turn-hold', h('ul', { class: 'warn-list' }), held.length, LIST, (k) => {
        const r = held[k]!;
        const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line(r.move)), 'ln'), h('span', { class: 'msg' }, this.toolSpan(d, d.nc!.moves.tool[r.move]!), ' · ', h('span', {}, PART[r.part]), ' → ', h('span', {}, ON[r.on]), ' · ', h('span', {}, d.nc!.moves.kind[r.move] === 0 ? '급속' : '이송'), ' · ', h('span', {}, `깊이 ${fmtNum(r.depth)} ${u}`)));
        b.addEventListener('click', () => this.host.select(line(r.move), [r.move]));
        return h('li', {}, b);
      });
      body.append(kit.group(`척 · 심압대에 닿음 ${fmtInt(held.length)}곳`, ...(held.length ? rows : [hint('본 것 가운데 닿는 곳을 찾지 못했습니다.')]), ...this.holdSays(d).map(hint)));
    }
    if (sure.length) body.append(kit.group(`급속 이동이 소재를 지남 ${fmtInt(sure.length)}곳`, ...list('turn-rapid', sure, true), hint(facts.holds ? '재생 자리와 상관없이 프로그램 전체를 봅니다. 소재의 크기가 실제와 같아야 맞고, 공구대가 닿는 것은 보지 않습니다.' : '재생 자리와 상관없이 프로그램 전체를 봅니다. 소재의 크기가 실제와 같아야 맞고, 척과 심압대, 공구대가 닿는 것은 보지 않습니다.')));
    if (loose.length) body.append(kit.group(LOOSE_HEAD(loose.length), ...list('turn-loose', loose, true), hint('어림한 소재에서만 닿는 급속입니다. 실제 소재가 그보다 가늘거나 짧으면 닿지 않아 따로 적습니다. 아래 「소재」에 실제 크기를 넣으면 확실해집니다.')));
    if (unsure.length) body.append(kit.group(`확실하지 않은 닿음 ${fmtInt(unsure.length)}곳`, ...list('turn-unsure', unsure, true), hint('깎지 않은 이동보다 뒤에서 급속이 소재에 닿은 줄입니다. 그 이동이 이미 깎아 낸 자리일 수 있어 따로 적습니다.')));
    if (late.length) body.append(kit.group(`절단한 뒤에 남은 절삭 ${fmtInt(late.length)}곳`, ...list('turn-late', late, false), hint('이미 잘려 나간 쪽을 깎는 줄입니다. 그 살은 깎지 않은 것으로 그립니다. 봉을 밀어 여러 개를 깎는 프로그램이면 다음 부품의 절삭입니다.')));
    const inner = this.rows.filter((r) => !r.thread && (r.tool.kind === 'turn' || r.tool.kind === 'groove') && (LATHE_TIP[r.tool.tip]?.[1] ?? 0) > 0);
    const blind = inner.filter((r) => !(r.tool.bar > 0)).length;
    if (inner.length)
      body.append(
        kit.group(
          `안지름 바가 반대편 벽에 닿음 ${fmtInt(bar.length)}곳`,
          ...list('turn-bar', bar, true),
          inner.length > blind && !bar.length ? hint('본 것 가운데 닿는 곳을 찾지 못했습니다.') : null,
          blind ? hint(`바의 지름을 적지 않은 안지름 공구 ${fmtInt(blind)}개는 바가 닿는지 보지 않았습니다.`) : null,
        ),
      );
  }

  /** 634차: 척 · 심압대에 든 이동 → 줄과 공구, 닿은 것마다 하나(가장 깊은 것) */
  private held(d: NcDoc, holds: readonly HoldHit[]): HoldHit[] {
    const by = new Map<string, HoldHit>();
    for (const x of holds) {
      const key = `${d.nc!.moves.line[x.move]} ${d.nc!.moves.tool[x.move]} ${x.on} ${x.part}`;
      const cur = by.get(key);
      if (!cur || x.depth > cur.depth) by.set(key, x);
    }
    return [...by.values()].sort((a, b) => a.move - b.move);
  }
  /** 척과 심압대에서 무엇을 보았고 무엇을 보지 않았나 */
  /** 홀더 폭을 넣지 않은 바깥 공구의 수 */
  private thinOut(): number {
    const out = this.rows.filter((r) => r.tool.kind !== 'none' && r.tool.kind !== 'live' && r.tool.kind !== 'drill' && r.tool.kind !== 'face' && (LATHE_TIP[r.tool.tip]?.[1] ?? -1) <= 0);
    return out.filter((r) => !r.tool.wide).length;
  }
  /** 643차: 척과 심압대에서 보지 못한 것 */
  private holdMissed(d: NcDoc): string[] {
    const hold = this.holdOf(d)!;
    const thin = this.thinOut();
    return [
      ...(hold.tail ? [] : ['심압대는 넣지 않아 보지 않았습니다.']),
      ...(hold.chuck ? [] : ['척은 넣지 않아 보지 않았습니다.']),
      ...(thin ? [THIN_HOLDER(thin)] : []),
    ];
  }
  private holdSays(d: NcDoc): string[] {
    const hold = this.holdOf(d);
    if (!hold) return [];
    const [bare, thin] = [this.holdMissed(d), this.thinOut()];
    return [
      ...bare.slice(0, bare.length - (thin ? 1 : 0)),
      '척은 조의 앞면보다 안쪽에서 바깥지름까지, 심압대는 앞 끝보다 바깥에서 제 지름까지 꽉 찬 것으로 봅니다.',
      ...(thin ? [THIN_HOLDER(thin)] : []),
      '기준점(G28 · G53)으로 가는 길과 도는 공구, 공구대는 보지 않았습니다.',
    ];
  }

  /** 닿은 이동 → 줄마다 하나(가장 깊은 것), 깎지 않은 이동 뒤의 급속은 따로. 647차: 어림한 소재에서만 닿은 급속도 따로. 첫 이동 앞의 급속(-1)은 그 줄을 entry가 말하고, 화면에서는 첫 이동을 고른다 */
  private sorted(d: NcDoc, facts: TurnFacts): Sorted {
    const by = new Map<string, Sorted['sure'][number] & { to: keyof Sorted }>();
    const { line, tool } = d.nc!.moves;
    for (const x of facts.hits) {
      const to = x.what !== 'rapid' ? x.what : facts.doubt >= 0 && x.move > facts.doubt ? 'unsure' : x.loose ? 'loose' : 'sure';
      const move = Math.max(0, x.move);
      const at = x.move < 0 ? d.nc!.entry! : line[move]!;
      const key = `${to} ${at} ${tool[move]}`;
      const cur = by.get(key);
      if (cur) cur.depth = Math.max(cur.depth, x.depth);
      else by.set(key, { ...x, move, line: at, to });
    }
    const out: Sorted = { sure: [], loose: [], unsure: [], bar: [], late: [] };
    for (const [key, x] of by) if (x.to !== 'loose' || !by.has(key.replace('loose', 'sure'))) out[x.to].push(x);
    return out;
  }

  private label(d: NcDoc, n: number): [string, string?] {
    const named = n >= 100000 ? d.nc!.tools.find((x) => x.number === n)?.name || undefined : undefined;
    return [named ?? (n >= 100000 ? '—' : n >= 0 ? `T${n}` : '공구 없음'), named];
  }
  private toolSpan(d: NcDoc, n: number): HTMLElement {
    const [name, named] = this.label(d, n);
    return h('span', { translate: named !== undefined ? 'no' : null }, name);
  }

  /** 가공(공구와 사이클)마다의 표. line = 그 이동의 줄을 적는 마디 */
  private jobTable(d: NcDoc, facts: TurnFacts, line: (move: number) => Node, look: string | null): HTMLElement {
    const t = units(d);
    const num = (text: string): HTMLElement => h('th', { class: 'num' }, text);
    const cell = (v: string, move?: number): HTMLElement => h('td', { class: 'num' }, ...(move === undefined ? [v] : [h('div', {}, v), line(move)]));
    return h(
      'table',
      { class: look, 'aria-label': '가공마다 한꺼번에 깎는 양' },
      h('thead', {}, h('tr', {}, h('th', {}, '번호'), num(`부피(${t.big})`), num(`가장 깊은 절입(${t.u})`), num(`보통 부피율(${t.big}/min)`), num(`가장 큰 부피율(${t.big}/min)`))),
      h(
        'tbody',
        {},
        ...facts.jobs.map((j) =>
          h(
            'tr',
            {},
            h('td', { class: 'wrap', style: 'min-width:4.8em' }, this.toolSpan(d, j.tool), ...(this.codeOf(j) ? [' ', h('span', { translate: 'no' }, this.codeOf(j))] : []), h('div', {}, line(j.move))),
            cell(t.vol(j.volume)),
            cell(sig(j.depth), j.depthAt),
            cell(j.usual === null ? '—' : t.vol(j.usual)),
            j.peak === null ? cell('—') : cell(t.vol(j.peak), j.peakAt),
          ),
        ),
      ),
    );
  }

  private codeOf(j: TurnJob): string {
    let code = '';
    for (let k = 0; k < this.jobs.at.length && this.jobs.at[k]! <= j.move; k++) code = this.jobs.code[k]!;
    return code;
  }

  private total(d: NcDoc, facts: TurnFacts): string {
    const t = units(d);
    return `걷어 낸 부피는 모두 ${t.vol(facts.volume)} ${t.big}입니다(소재의 ${fmtNum((facts.volume / Math.max(1e-12, facts.stock)) * 100, 1)}%).`;
  }

  private volumes(d: NcDoc, facts: TurnFacts): (Node | null)[] {
    if (!(facts.volume > 0)) return [h('p', { class: 'hint' }, '이 프로그램은 소재를 걷어 내지 않았습니다.')];
    const line = (move: number): HTMLElement => {
      const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!)));
      b.addEventListener('click', () => this.host.select(d.nc!.moves.line[move]!, [move]));
      return b;
    };
    const save = h('button', { class: 'btn small', type: 'button' }, '깎는 양 CSV로 저장');
    save.addEventListener('click', () => docLate().withExport('깎는 양 CSV로 저장', (m) => m.saveLoad(d, this.jobRows(d, facts))));
    return [
      h('p', { class: 'hint' }, this.total(d, facts)),
      h('div', { class: 'table-wrap' }, this.jobTable(d, facts, line, 'grid')),
      ...this.heavy(d, facts),
      ...this.about().map((t) => h('p', { class: 'hint' }, t)),
      h('div', { class: 'share-actions' }, save),
    ];
  }

  /** 619차: 절삭 조건(cond-ui.ts) */
  condHost(d: NcDoc, facts: TurnFacts): CondHost {
    return {
      d,
      lines: facts.jobs.flatMap((j) => (j.cut?.conds.length ? [{ tool: j.tool, down: false, part: this.codeOf(j), cut: j.cut, rate: j.usual !== null && j.peak !== null ? { usual: j.usual, high: j.peak, at: j.peakAt } : null }] : [])),
      lathe: true,
      cell: 0,
      name: (n) => this.label(d, n),
      tool: (n) => ({ dia: 0, teeth: 0, drill: this.rows.find((r) => r.number === n)?.tool.kind === 'drill', key: `turn:${n}` }),
      go: (move) => this.host.select(d.nc!.moves.line[move]!, [move]),
      face: null,
    };
  }

  /** 617차: 허공의 시간을 적는 데 드는 것 */
  private airHost(d: NcDoc, { air, skips }: TurnFacts): AirHost | null {
    if (!airKnown(air)) return null;
    const notes = [
      ...(this.own || this.given ? [] : ['소재의 크기를 어림했습니다. 실제 소재가 더 크면 허공이라고 적은 데서 깎고, 더 작으면 소재 밖을 도는 시간이 빠져 있습니다. 「소재」에서 크기를 정하고 다시 보십시오.']),
      '소재까지의 거리는 노즈에서 잰 것이고, 공구의 몸은 보지 않습니다.',
      ...(Object.keys(skips).length ? ['나사, 도는 공구, 치수를 모르는 공구의 이동은 보지 않았습니다.'] : []),
    ];
    return { d, air, notes, face: null, name: (n) => this.label(d, n), go: (move) => this.host.select(d.nc!.moves.line[move]!, [move]) };
  }

  /** 615차: 많이 깎는 곳 → 줄마다 하나(가장 큰 것), 이동의 차례로 */
  private spots(d: NcDoc, facts: TurnFacts): TurnSpot[] {
    const by = new Map<string, TurnSpot>();
    for (const s of facts.spots) {
      const key = `${d.nc!.moves.line[s.move]} ${s.tool}`;
      const cur = by.get(key);
      if (!cur || cur.times < s.times) by.set(key, s);
    }
    return [...by.values()];
  }

  /** 많이 깎는 곳 하나를 말하는 조각들 */
  private spotSays(d: NcDoc, s: TurnSpot): Node[] {
    const { u } = units(d);
    const says = [
      this.toolSpan(d, s.tool),
      // 616차: 다 재지 못한 절입을 그대로 적으면 덜 위험해 보인다
      h('b', {}, s.least ? `적어도 보통의 ${fmtNum(s.times, 1)}배` : `보통의 ${fmtNum(s.times, 1)}배`),
      h('span', {}, s.least ? `절입은 적어도 ${sig(s.depth)} ${u}(보통은 ${sig(s.usual)})` : `절입 ${sig(s.depth)} ${u}(보통은 ${sig(s.usual)})`),
      ...(s.feed > 0 && s.usualFeed > 0 && Math.abs(s.feed / s.usualFeed - 1) > 0.01 ? [h('span', {}, `한 바퀴에 ${sig(s.feed)} ${u}(보통은 ${sig(s.usualFeed)})`)] : []),
      h('span', { translate: 'no' }, `X${fmtNum(2 * s.at[1])} Z${fmtNum(s.at[0])}`),
    ];
    return says.flatMap((x, i) => (i ? [document.createTextNode(' · '), x] : [x]));
  }

  /** 적지 않은 곳과 까닭 */
  private unsureSays(facts: TurnFacts): string[] {
    const { stock, skip } = facts.unsure;
    return [
      ...(stock ? [`소재의 크기를 어림해, 처음 소재의 겉을 깎는 ${fmtInt(stock)}곳은 많이 깎는지 확실하지 않아 적지 않았습니다. 「소재」에서 크기를 정하면 가려집니다.`] : []),
      ...(this.own || this.given ? [] : ['소재의 크기를 어림한 채로는 깊은 첫 층이나 빠뜨린 층을 놓칠 수 있습니다. 「소재」에서 크기를 정하고 다시 보십시오.']),
      ...(skip ? [`깎지 않은 이동보다 뒤라 확실하지 않은 ${fmtInt(skip)}곳은 적지 않았습니다.`] : []),
    ];
  }

  private heavy(d: NcDoc, facts: TurnFacts): (Node | null)[] {
    const list = this.spots(d, facts);
    const hint = (t: string): HTMLElement => h('p', { class: 'hint' }, t);
    return [
      h('h4', { class: 'sim-skip-head' }, h('b', {}, `보통보다 뚜렷이 많이 깎는 곳 ${fmtInt(list.length)}곳`)),
      ...(list.length
        ? docLate().moreList(d, 'turn-heavy', h('ul', { class: 'warn-list' }), list.length, LIST, (k) => {
            const s = list[k]!;
            const line = d.nc!.moves.line[s.move]!;
            const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line), 'ln'), h('span', { class: 'msg' }, ...this.spotSays(d, s)));
            b.addEventListener('click', () => this.host.select(line, [s.move]));
            return h('li', {}, b);
          })
        : [hint(NO_SPOT())]),
      ...this.unsureSays(facts).map(hint),
      ...(list.length ? [hint(HELD)] : []),
      ...(list.some((s) => s.least) ? [hint(LEAST)] : []),
      hint(HEAVY()),
    ];
  }

  private about(): string[] {
    return [
      '절입은 나아가는 쪽에 수직으로 물린 두께입니다. 바깥지름을 깎으면 반지름으로, 앞면을 깎으면 Z로, 홈이면 날의 폭으로 나옵니다. 0.5 mm(0.02 inch) 넘게 이어진 데 가운데 가장 깊은 값이고, 그보다 짧은 데는 더 깊을 수 있습니다.',
      '부피율은 걷어 낸 부피를 적힌 이송과 회전수로 걸리는 시간으로 나눈 값이고, 보통 값은 그 가공이 깎는 시간의 가운뎃값입니다. 공구나 사이클이 바뀌면 다른 가공으로 적습니다.',
      ...(this.own || this.given ? [] : ['소재의 크기를 프로그램에서 어림했습니다. 처음 깎는 층의 값은 소재의 크기에 달려 있습니다.']),
    ];
  }

  /** CSV의 표(가공마다 한 줄) */
  private jobRows(d: NcDoc, facts: TurnFacts): LoadCell[][][] {
    const t = units(d);
    const m = d.nc!.moves;
    const three = (v: number | null): LoadCell => (v === null ? '' : [v, places(v)]);
    const vol = (v: number | null): LoadCell => three(v === null ? null : t.size(v));
    const at = (move: number): LoadCell => ({ line: m.line[move]! });
    const tool = (n: number): LoadCell[] => {
      const [text, named] = this.label(d, n);
      return named === undefined ? [{ file: text }, { file: d.nc!.tools.find((x) => x.number === n)?.name ?? '' }] : ['', { file: named }];
    };
    const xy = (v: number): LoadCell => [v, t.u === 'in' ? 4 : 3];
    const air = this.airHost(d, facts);
    return [
      [
        ['번호', '이름', '사이클', '시작 줄', `부피(${t.big})`, `가장 깊은 절입(${t.u})`, '절입 줄', `보통 부피율(${t.big}/min)`, `가장 큰 부피율(${t.big}/min)`, '부피율 줄', '깎은 시간(초)'],
        ...facts.jobs.map((j): LoadCell[] => [...tool(j.tool), { file: this.codeOf(j) }, at(j.move), vol(j.volume), three(j.depth), at(j.depthAt), vol(j.usual), vol(j.peak), j.peak === null ? '' : at(j.peakAt), [j.minutes * 60, 1]]),
      ],
      [
        ['번호', '이름', '줄', '보통의 몇 배(절입 × 이송)', `절입(${t.u})`, `보통 절입(${t.u})`, `한 바퀴에(${t.u})`, `보통 한 바퀴에(${t.u})`, 'X', 'Z', '절입이 더 깊은 데가 있음'],
        ...this.spots(d, facts).map((s): LoadCell[] => [...tool(s.tool), at(s.move), [s.times, 1], three(s.depth), three(s.usual), s.feed > 0 ? three(s.feed) : '', s.usualFeed > 0 ? three(s.usualFeed) : '', xy(2 * s.at[1]), xy(s.at[0]), s.least ? '적어도' : '']),
      ],
      ...(air ? airTables(air, tool) : []),
    ];
  }

  private stockGroup(d: NcDoc, kit: TurnKit, redo: () => void): HTMLElement {
    const u = unitLabel(d.scene.units) || '모름';
    const s: TurnStock = this.stock() ?? { outer: 0, inner: 0, back: 0, front: 0 };
    const set = (patch: Partial<TurnStock>): void => {
      // 크기를 고치면 앞 물림이 남긴 모양은 버리고 봉으로 본다
      const { left, ...bar } = s;
      this.setStock({ ...bar, ...(left && !Object.keys(patch).length ? { left } : {}), ...patch });
      redo();
    };
    const line = (label: string, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), ...c);
    const keep = h('button', { class: 'btn small', type: 'button', disabled: !!this.own || !this.auto }, '이 크기로 정함');
    keep.addEventListener('click', () => set({}));
    const reset = h('button', { class: 'btn small', type: 'button', disabled: !this.own }, '자동으로');
    reset.addEventListener('click', () => {
      kit.forget(reset.closest('section') ?? reset.parentElement!);
      this.setStock(null);
      redo();
    });
    return kit.fields(
      '소재',
      line('바깥지름', kit.num(2 * s.outer, '소재의 바깥지름', (n) => set({ outer: n / 2 }), 'size')),
      line('안지름(봉이면 0)', kit.num(2 * s.inner, '소재의 안지름', (n) => set({ inner: n / 2 }), 'gap')),
      line('Z 범위(척 쪽 ~ 앞면)', h('span', { class: 'sim-pair' }, kit.num(s.back, 'Z 범위 — 척 쪽', (n) => set({ back: n }), 'coord'), kit.num(s.front, 'Z 범위 — 앞면', (n) => set({ front: n }), 'coord'))),
      kit.row('단위', u),
      kit.row('정한 곳', this.from()),
      s.left ? h('p', { class: 'hint' }, '돌려 물린 부품이라, 첫 물림의 글이 깎고 남긴 모양에서 시작합니다. 크기를 고치면 봉으로 봅니다.') : h('p', { class: 'hint' }, '선반 프로그램에는 소재의 크기가 없어, 이송이 시작하는 X와 소재 위를 지나는 급속, 앞면을 깎는 Z에서 어림했습니다. 실제 소재의 크기로 고치십시오. 바꾸면 처음부터 다시 계산합니다.'),
      h('div', { class: 'share-actions' }, keep, reset),
    );
  }

  /** 634차: 척과 심압대 */
  private holdGroup(d: NcDoc, kit: TurnKit, redo: () => void): HTMLElement {
    const u = unitLabel(d.scene.units) || '단위';
    const mm = d.nc!.units === 'inch' ? 25.4 : 1;
    const cell = (k: (typeof HOLDS)[number], label: string, of: 'coord' | 'size' | 'line'): HTMLInputElement =>
      kit.blank(this.grip[k] === undefined ? null : of === 'line' ? this.grip[k]! : this.grip[k]! / mm, label, (n) => {
        const { [k]: _, ...rest } = this.grip;
        this.grip = n === null ? rest : { ...rest, [k]: of === 'line' ? n : n * mm };
        this.save();
        redo();
      }, of);
    const line = (label: string, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), ...c);
    return kit.fields(
      '척과 심압대',
      line(`척의 바깥지름(${u})`, cell('dia', '척의 바깥지름', 'size')),
      line('조의 앞면 Z', cell('jaw', '조의 앞면 Z', 'coord')),
      line(`심압대의 지름(${u})`, cell('tail', '심압대의 지름', 'size')),
      line('심압대의 앞 끝 Z', cell('end', '심압대의 앞 끝 Z', 'coord')),
      line('심압대가 나와 있는 줄(처음 ~ 끝)', h('span', { class: 'sim-pair' }, cell('from', '심압대가 나와 있는 첫 줄', 'line'), cell('to', '심압대가 나와 있는 끝 줄', 'line'))),
      h('p', { class: 'hint' }, '지름과 Z를 함께 넣으면 공구와 홀더가 거기에 닿는 줄을 찾습니다. 비우면 보지 않습니다. 조가 척보다 바깥으로 나와 있으면 조의 바깥지름을 넣으십시오. 줄을 비우면 심압대가 처음부터 끝까지 나와 있는 것으로 봅니다. 이 문서의 이름으로 이 브라우저에 기억합니다.'),
    );
  }

  private toolGroup(d: NcDoc, kit: TurnKit, redo: () => void): HTMLElement {
    const u = unitLabel(d.scene.units) || '단위';
    const mm = d.nc!.units === 'inch' ? 25.4 : 1;
    const body = h('tbody');
    for (const r of this.rows) {
      const { tool, from } = r;
      const [name, named] = this.label(d, r.number);
      const put = (patch: Partial<TurnTool>): void => {
        this.edit(d, r.number, patch);
        redo();
      };
      // 이름으로 부른 공구(파일 글)면 지금 언어의 틀에 이름을 그대로 끼운다(sim.ts 공구 표와 같은 꼴)
      const label = (what: string): Record<string, string> => (named !== undefined ? { 'aria-label': mixText([fileText(named), ` ${what}`]), 'data-i18n-keep': 'aria-label' } : { 'aria-label': `${name} ${what}` });
      const num = (v: number, what: string, set: (n: number) => void, of: 'size' | 'gap'): HTMLInputElement => {
        const el = kit.num(v, '', set, of);
        for (const [k, t] of Object.entries(label(what))) el.setAttribute(k, t);
        return el;
      };
      const kind = h('select', { class: 'select small', ...label('종류'), disabled: r.thread });
      if (r.thread) kind.append(h('option', { value: 'thread' }, '나사(깎지 않음)'));
      else for (const k of TURN_TOOL_KINDS) kind.append(h('option', { value: k }, KIND[k]));
      kind.value = r.thread ? 'thread' : tool.kind;
      kind.addEventListener('change', () => put({ kind: kind.value as TurnToolKind }));
      const tips = r.thread ? undefined : TIPS[tool.kind];
      const tip = tips && h('select', { class: 'select small', ...label('향한 쪽') }, ...tips.map((k) => h('option', { value: String(k), translate: 'no' }, sideOf(k))));
      if (tip) {
        tip.value = String(tool.tip);
        tip.addEventListener('change', () => put({ tip: Number(tip.value) }));
      }
      const cell = (el: Node | null): HTMLElement => h('td', { class: 'sim-num' }, el ?? '');
      const own = !r.thread && tool.kind !== 'none' && tool.kind !== 'live';
      const inward = (LATHE_TIP[tool.tip]?.[1] ?? 0) > 0 && (tool.kind === 'turn' || tool.kind === 'groove');
      const size = own && tool.kind !== 'turn' ? num(tool.size || NaN, tool.kind === 'drill' ? '지름' : '폭', (n) => put({ size: n * mm }), 'size') : null;
      const bar = own && (inward ? num(tool.bar || NaN, '바 지름', (n) => put({ bar: n * mm }), 'gap') : tool.kind === 'drill' ? num(tool.angle, '끝 각(도)', (n) => put({ angle: Math.max(1, Math.min(180, n)) }), 'size') : null);
      const all = [from.kind, from.tip, from.r, from.size];
      const src = all.includes('user') ? 'user' : r.thread || (own && (tool.kind === 'turn' ? from.r : from.size) === 'default') ? 'default' : all.includes('file') ? 'file' : 'default';
      body.append(
        h(
          'tr',
          {},
          h('td', { class: 'wrap', style: 'min-width:6.5em' }, h('span', { translate: named !== undefined ? 'no' : null }, name), ...(this.named(d, r.number) ? [h('div', { class: 'dim', translate: 'no' }, this.named(d, r.number))] : [])),
          h('td', {}, kind),
          h('td', {}, tip ?? ''),
          cell(own && tool.kind !== 'drill' ? num(tool.r, '노즈 R', (n) => put({ r: n * mm }), 'gap') : null),
          cell(size),
          cell(bar || null),
          cell(!r.thread && !own || inward || tool.kind === 'drill' || tool.kind === 'face' ? null : num(tool.wide || NaN, '홀더 폭', (n) => put({ wide: n * mm }), 'gap')),
          h('td', { class: 'dim' }, FROM[src]),
        ),
      );
    }
    const forget = h('button', { class: 'btn small', type: 'button', disabled: !Object.keys(this.user).length }, '기억 지우기');
    forget.addEventListener('click', () => {
      kit.forget(forget.parentElement!);
      this.user = {};
      this.save();
      this.guess(d);
      redo();
    });
    return kit.group(
      '공구',
      h('div', { class: 'table-wrap sim-lathe-tools' }, h('table', { class: 'grid sim-tools' }, h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', {}, '종류'), h('th', {}, '향한 쪽'), h('th', {}, `노즈 R(${u})`), h('th', {}, `폭 · 지름(${u})`), h('th', { style: 'min-width:5.2em' }, `바 지름(${u}) · 끝 각`), h('th', { style: 'min-width:5.2em' }, `홀더 폭(${u})`), h('th', {}, '출처'))), body)),
      h('p', { class: 'hint' }, '향한 쪽은 노즈의 중심에서 본 날 끝의 쪽입니다. 바깥지름과 앞면을 깎는 날은 대개 X− Z−, 안지름은 X+ Z−입니다. 홈 날은 프로그램이 적은 귀의 쪽이고, X−나 X+만 고르면 폭의 가운데를 적은 것으로 봅니다.'),
      h('p', { class: 'hint' }, '홀더 폭은 바깥 공구의 홀더가 Z로 차지하는 폭입니다. 날에서 향한 쪽의 반대로 그만큼, 홈 날은 가운데에서 두 쪽으로 똑같이 본 것이 「척과 심압대」에 닿는지 봅니다.'),
      h('p', { class: 'hint' }, '노즈 R은 보정 값(G10 · G41.1 · 정보 탭의 「선반 공구 표」)과 주석의 인서트 이름(CNMG120408이면 0.8)에서 읽습니다. 없으면 0으로 둡니다. 바꾼 값은 이 문서의 이름으로 이 브라우저에 기억합니다.'),
      forget,
    );
  }

  /** 공구 주석의 이름(번호로 부른 공구만 — 이름으로 부른 공구는 번호 칸이 이름이다) */
  private named(d: NcDoc, n: number): string {
    return n >= 100000 ? '' : (d.nc!.tools.find((t) => t.number === n)?.name ?? '');
  }

  // ───────────────────────── 종이와 표 ─────────────────────────

  /** 프로그램 전체를 깎아 안 것(이미 있으면 그것). 깎을 수 없으면 까닭, 그만두면 null */
  async whole(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<TurnFacts | string | null> {
    for (;;) {
      if (signal.aborted) return null;
      this.open(d);
      const why = this.why();
      if (why) return why;
      const sig = this.signature();
      if (this.known?.of === d.nc && this.known.sig === sig) return this.known.facts;
      const facts = await once(this.host, this.request(d, { move: d.nc!.moves.count, frac: 0 }), say, signal);
      if (facts && this.of === d.nc) this.known = { of: d.nc!, sig, facts };
    }
  }

  /** 636차: 끝까지 깎은 옆 모습(첫 제품의 치수 — gauge-ui.ts). 깎을 수 없으면 까닭, 그만두면 null */
  async profile(d: NcDoc, signal: AbortSignal): Promise<{ loops: TurnLoop[]; sure: boolean } | string | null> {
    this.open(d);
    const why = this.why();
    if (why) return why;
    const loops = await last(this.host, this.request(d, { move: d.nc!.moves.count, frac: 0 }), signal);
    return loops && this.of === d.nc ? { loops, sure: !!this.own || this.given } : null;
  }

  /** 634차: 살을 걷어 낸 토막마다의 부피와 단면(깎는 힘과 동력 — power-ui.ts). 깎을 수 없으면 까닭, 그만두면 null */
  async power(d: NcDoc, say: (percent: number) => void, signal: AbortSignal): Promise<PowerFacts | string | null> {
    this.open(d);
    const why = this.why();
    if (why) return why;
    const req = this.request(d, { move: d.nc!.moves.count, frac: 0 }, true);
    const { feed, spins, inch } = req;
    const facts = await once(this.host, req, say, signal);
    if (!facts || this.of !== d.nc) return null;
    const { moves: m } = d.nc!;
    const tools = this.rows.filter((r) => r.tool.kind !== 'live' && r.tool.kind !== 'none' && !r.thread).map((r) => ({ number: r.number, dia: r.tool.size, teeth: 0, drill: r.tool.kind === 'drill' ? r.tool.angle / 2 : 0, wide: () => r.tool.size }));
    return {
      lathe: true,
      guessed: !this.own && !this.given,
      tools,
      bites: null,
      // 봉의 옆 모습 위에 놓인다. 어느 쪽에서 보아도 보이게 두 쪽으로 세운다
      strip: { count: facts.bites!.path.length / 4, at: (p) => at(p, facts.bites!.path), air: () => false, ups: () => TURN_UPS, lift: 0, cell: 0 },
      cuts: (_, toolOf) => {
        const got = turnCuts(facts.bites!, m, { feed, spins: spins!, inch }, toolOf);
        for (const [k, why] of [['thread', 'thread'], ['size', 'size']] as const) {
          const s = facts.skips[k];
          if (s) got.lack.set(why, { count: s.count, move: s.move, tools: new Set(s.tools) });
        }
        return got;
      },
    };
  }

  /** 작업 시트의 「한꺼번에 깎는 양」 */
  print(d: NcDoc, facts: TurnFacts): HTMLElement[] {
    const note = (t: string): HTMLElement => h('p', { class: 'sheet-note' }, t);
    const s = this.stock()!;
    const u = unitLabel(d.scene.units);
    const at = (move: number): Node => mixSpan(lineAtLabel(d, d.nc!.moves.line[move]!));
    const own = this.rows.filter((r) => !r.thread && r.tool.kind !== 'none' && r.tool.kind !== 'live');
    const list = this.spots(d, facts);
    const top = [...list].sort((a, b) => b.times - a.times).slice(0, PRINTED);
    const heavy = [
      h('h2', {}, `보통보다 뚜렷이 많이 깎는 곳 ${fmtInt(list.length)}곳`),
      top.length ? h('ul', {}, ...top.map((x) => h('li', {}, at(x.move), ' · ', ...this.spotSays(d, x))), list.length > PRINTED ? h('li', {}, `… ${fmtInt(list.length - PRINTED)}개 더`) : null) : note(NO_SPOT()),
      ...(list.length > PRINTED ? [note('모든 곳은 깎기 탭의 「깎는 양 CSV로 저장」에 있습니다.')] : []),
      ...this.unsureSays(facts).map(note),
      ...(top.length ? [note(HELD)] : []),
      ...(top.some((x) => x.least) ? [note(LEAST)] : []),
      note(HEAVY()),
    ];
    const air = this.airHost(d, facts);
    return [
      ...(facts.volume > 0 ? [this.jobTable(d, facts, at, null), note(this.total(d, facts)), ...heavy, ...(air ? printAir(air) : [])] : [note('이 프로그램은 소재를 걷어 내지 않았습니다.')]),
      h('p', { class: 'sheet-note' }, h('span', {}, `깎은 소재: 바깥지름 ${fmtNum(2 * s.outer)}, 안지름 ${fmtNum(2 * s.inner)}, Z ${fmtNum(s.back)} ~ ${fmtNum(s.front)} ${u}`), ' (', h('span', {}, this.from()), ')'),
      ...(own.length
        ? [
            h(
              'p',
              { class: 'sheet-note' },
              h('span', {}, '깎은 날:'),
              ...own.flatMap((r, i) => [i ? ' · ' : ' ', this.toolSpan(d, r.number), ' ', h('span', {}, KIND[r.tool.kind]), ...(r.tool.kind === 'drill' ? [] : [` ${sideOf(r.tool.tip)} R${fmtNum(r.tool.r)}`]), ...(r.tool.kind === 'turn' ? [] : r.tool.size ? (r.tool.kind === 'drill' ? [` Ø${fmtNum(r.tool.size)}`] : [' ', h('span', {}, `폭 ${fmtNum(r.tool.size)} ${u}`)]) : [' ', h('span', {}, '크기를 모름')]), ...(r.tool.wide ? [' ', h('span', {}, `홀더 폭 ${fmtNum(r.tool.wide)} ${u}`)] : [])]),
            ),
          ]
        : []),
      ...this.unseen(d, facts).map(note),
      ...this.about().map(note),
    ];
  }

  /** 시트와 CSV에 싣는 닿은 줄(touch-ui.ts) */
  touch(d: NcDoc, facts: TurnFacts): TouchHost {
    const m = d.nc!.moves;
    const { sure, loose, unsure, bar, late } = this.sorted(d, facts);
    const rows = (list: Sorted['sure'], part: string, state: string): TouchRow[] => list.map((x) => ({ move: x.move, line: x.line, tool: m.tool[x.move]!, part, on: '소재', state, rapid: x.what === 'rapid' || m.kind[x.move] === 0, depth: x.depth, side: 0, gap: null, at: null }));
    const inner = this.rows.filter((r) => !r.thread && (r.tool.kind === 'turn' || r.tool.kind === 'groove') && (LATHE_TIP[r.tool.tip]?.[1] ?? 0) > 0);
    const seen = inner.filter((r) => r.tool.bar > 0).length;
    return {
      d,
      rows: [
        ...this.held(d, facts.holds ?? []).map((x): TouchRow => ({ move: x.move, line: m.line[x.move]!, tool: m.tool[x.move]!, part: PART[x.part], on: ON[x.on], state: '닿음', rapid: m.kind[x.move] === 0, depth: x.depth, side: 0, gap: null, at: null })),
        ...rows(sure, '날', '닿음'), ...rows(bar, '안지름 바', '닿음'), ...rows(late, '날', '절단한 뒤'), ...rows([...loose, ...unsure], '날', '확실하지 않음')],
      fixtures: [],
      seen: [
        '급속이 소재를 지나는지는 프로그램 전체를 회전체 소재에 대고 봤습니다. 소재의 크기가 실제와 같아야 맞습니다.',
        ...(seen ? [`안지름 공구 ${fmtInt(seen)}개의 바가 반대편 벽에 닿는지 봤습니다.`] : []),
        ...(inner.length > seen ? [`바의 지름을 적지 않은 안지름 공구 ${fmtInt(inner.length - seen)}개는 바가 닿는지 보지 않았습니다.`] : []),
        ...(facts.holds ? this.holdSays(d) : ['척과 조, 심압대, 공구대, 홀더가 닿는 것은 보지 않았습니다.']),
        ...(facts.doubt >= 0 ? ['깎지 않은 절삭 이동이 있어, 그 뒤에 급속이 닿은 줄은 「확실하지 않음」으로 적었습니다.'] : []),
        ...(loose.length ? [LOOSE(loose.length)] : []),
      ],
      missed: {
        stock: [
          ...(this.own || this.given ? [] : ['소재의 크기를 어림했습니다. 깎기 탭의 「소재」에서 크기를 정하십시오.']),
          ...(inner.length > seen ? [`바의 지름을 적지 않은 안지름 공구 ${fmtInt(inner.length - seen)}개는 바가 닿는지 보지 않았습니다.`] : []),
          ...(facts.doubt >= 0 ? ['깎지 않은 절삭 이동이 있어, 그 뒤에 급속이 닿은 줄은 「확실하지 않음」으로 적었습니다.'] : []),
          ...(Object.keys(facts.skips).length ? ['나사, 도는 공구, 치수를 모르는 공구의 이동은 보지 않았습니다.'] : []),
        ],
        fixture: facts.holds ? this.holdMissed(d) : null,
      },
      face: null,
      name: (n) => this.label(d, n),
    };
  }
}

/** 향한 쪽의 글(X− Z− 등) */
function sideOf(tip: number): string {
  const [z, x] = LATHE_TIP[tip] ?? [0, 0];
  const s = (v: number, a: string): string => (v ? `${a}${v > 0 ? '+' : '−'}` : '');
  return [s(x, 'X'), s(z, 'Z')].filter(Boolean).join(' ');
}

const PART: Record<HoldHit['part'], string> = { edge: '날', holder: '홀더' };
const ON: Record<HoldHit['on'], string> = { chuck: '척', tail: '심압대' };
const NO_SPOT = (): string => `절입 × 이송(한 바퀴에 나아가는 거리)이 보통의 ${fmtNum(SPOT)}배를 넘는 곳을 찾지 못했습니다.`;
const HEAVY = (): string => `같은 공구가 이어 깎는 길에서 갑자기 깊어진 곳, 고르게 깎던 층 가운데 깊은 층, 이송이 몇 배로 빠른 곳입니다. 절입 × 이송이 보통의 ${fmtNum(SPOT)}배를 넘는 곳만 적고, 2 mm(0.08 inch)나 노즈 지름의 두 배보다 짧은 턱과 앞 공구의 노즈가 안쪽 귀에 남긴 살은 적지 않습니다.`;
const HELD = '여기에 적은 절입은 0.5 mm(0.02 inch) 넘게 이어진 데 가운데 가장 깊은 값입니다.';
const LEAST = '「적어도」는 거기에 절입이 더 깊은 데가 있다는 뜻입니다. 0.5 mm(0.02 inch)보다 짧게 더 깊어지거나, 어림한 소재의 겉이라 얼마나 깊은지 모르는 데입니다.';
/** 작업 시트에 적는 곳의 수 */
const PRINTED = 10;

/** 유효 숫자 셋이 되는 소수 자리 */
const places = (v: number): number => Math.max(0, 2 - Math.floor(Math.log10(Math.max(v, 1e-6))));
const sig = (v: number): string => fmtNum(v, places(v));
function units(d: NcDoc): { u: string; big: string; size(v: number): number; vol(v: number): string } {
  const inch = d.nc!.units === 'inch';
  const size = (v: number): number => (inch ? v : v / 1000);
  return { u: inch ? 'in' : 'mm', big: inch ? 'in³' : 'cm³', size, vol: (v) => sig(size(v)) };
}

/** 글 하나에 끼우는 줄(여러 파일 작업이면 파일 이름까지) */
function lineText(d: NcDoc, line: number): string {
  const at = jobLineOf(d.job, line);
  return at ? `${at.file} · ${at.local}` : String(line + 1);
}

/** 화면의 셈과 따로 끝까지 한 번. 그만두면 null */
const once = (host: Pick<TurnHost, 'worker' | 'fault'>, req: SimTurnRequest, say: (percent: number) => void, signal: AbortSignal): Promise<TurnFacts | null> => ask(host, req, (m) => m.facts, say, signal);
const last = (host: Pick<TurnHost, 'worker' | 'fault'>, req: SimTurnRequest, signal: AbortSignal): Promise<TurnLoop[] | null> => ask(host, req, (m) => m.loops, () => {}, signal);
function ask<T>(host: Pick<TurnHost, 'worker' | 'fault'>, req: SimTurnRequest, take: (m: SimTurnUpdate) => T | undefined, say: (percent: number) => void, signal: AbortSignal): Promise<T | null> {
  return new Promise((done, fail) => {
    const w = host.worker();
    const end = (run: () => void): void => {
      w.terminate();
      signal.removeEventListener('abort', stop);
      run();
    };
    const stop = (): void => end(() => done(null));
    signal.addEventListener('abort', stop);
    w.onmessage = ({ data: m }: MessageEvent<SimResponse>) => {
      if (m.type === 'error') end(() => fail(new Error(m.message)));
      else if (m.type === 'turn' && take(m)) end(() => done(take(m)!));
      else if (m.type === 'turn') say(Math.min(99, Math.floor(m.at * 100)));
    };
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      end(() => fail(new Error(host.fault(ev))));
    };
    w.postMessage(req);
  });
}

