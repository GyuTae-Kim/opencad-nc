/**
 * 613차: 깎기 탭의 「고정구」 — 바이스 · 클램프 · 파일(STL · 3MF · OBJ)을 놓고, 공구가 거기에 닿는 줄을 적는다(셈은 src/sim/fixture.ts, sim.ts와 같은 늦게 받는 조각).
 *
 * - 처음에는 아무것도 없고, 놓지 않은 문서에서는 아무것도 셈하지 않는다. 소재를 깎는 셈과 따로라 놓거나 고쳐도 다시 깎지 않는다.
 * - **어느 면의 것인가**: 고른 면(합친 모양이면 공작물)의 좌표에 놓는다. 한 프로그램의 면들은 대개 기계가 부품을 물린 채 돌려 깎으므로, 자리를 아는 다른 면에서도 그대로 물려 있는 것으로 본다.
 *   면마다 고쳐 물리면 그 상자를 끈다. 회전축만 돌린 면처럼 자리를 모르는 면은 그 면에 놓은 것만 본다. 놓인 것이 없는 면은 보지 않았다고 적는다.
 * - 바이스는 소재 상자의 옆면 둘을 문다: 조의 윗면은 소재의 바닥에서 물린 깊이만큼 위다. 소재 상자를 바꾸면 따라간다.
 * - 기억: 문서의 이름마다 이 브라우저에(값만). 파일의 모양은 이 창을 닫으면 사라져 다시 골라야 하고, 고르기 전에는 보지 않았다고 적는다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { applyAffine } from '../affine';
import { faceMatrix } from '../sim/face';
import { docLate } from './core';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { h, mixSpan, toast } from './dom';
import { fileText, mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import { mixText } from './i18n';
import { errorParts } from './protocol';
import { plain, saveValue } from './settings';
import { TOOLS_KEY, readJson } from './faces';
import type { TouchName } from './touch-ui';
import { boxMesh, type FixtureInput, type FixturePiece, type FixtureResult, type FixtureRow, type FixtureView } from '../sim/fixture';
import { hitPins } from '../sim/mesh';
import type { SimRequest, SimResponse } from '../sim/protocol';
import type { SimBox } from '../sim/setup';
import type { TargetUnit } from '../sim/target';
import { BODY_KEYS, type SimToolRow } from '../sim/tool';

const KEY = `${TOOLS_KEY.slice(0, -5)}fixtures`;
/** 기억하는 문서의 수(이름마다 수백 바이트 — 오래 쓰지 않은 것부터 잊는다)와, 이 창에서 파일의 모양까지 쥐는 문서의 수 */
const FILES = 200;
const HELD = 8;
const GROUP = '고정구';
const RGBA: Mesh3d['color'] = [0.33, 0.47, 0.56, 1];
const PIN_RGBA: Mesh3d['color'] = [0.9, 0.1, 0.72, 1];
export const PART = ['날', '자루', '홀더'] as const;
const MM: Readonly<Record<TargetUnit, number>> = { mm: 1, inch: 25.4, cm: 10, m: 1000, micron: 0.001, ft: 304.8 };
const UNITS: Readonly<Record<TargetUnit, string>> = { mm: 'mm', inch: 'inch', cm: 'cm', m: 'm', micron: 'µm', ft: 'ft' };

/** 무는 쪽(0 = X 방향의 두 옆면, 1 = Y 방향), 조의 폭 · 높이 · 두께, 물린 깊이 */
interface Vise {
  axis: 0 | 1;
  size: [number, number, number, number];
}
interface FileFixture {
  name: string;
  unit: TargetUnit;
  shift: [number, number, number];
  /** 파일의 수 그대로. 다시 골라야 하면 null */
  mesh: Float64Array | null;
  short: boolean;
}
/** 면 하나에 놓은 것(문서 단위) */
interface FixtureSet {
  vise: Vise | null;
  clamps: SimBox[];
  files: FileFixture[];
  /** 다른 면에서 깎을 때도 그대로 물려 있다 */
  stays: boolean;
}
interface Book {
  units: 'mm' | 'inch';
  clear: number;
  faces: Map<string, FixtureSet>;
}

/** 고정구를 놓을 수 있는 면 */
export interface FixtureSeat {
  key: string;
  id: number;
  /** 면의 이름(면이 하나뿐인 프로그램이면 null) */
  name: string | null;
  back: Float64Array | null;
  frame: Float64Array | null;
  /** 다른 면과의 자리를 안다 */
  joined: boolean;
  /** 645차: 면이 아니라 테이블에 나란히 놓은 자리다 — 늘 모두 함께 물려 있다. 처음 자리의 것은 따로 놓지 않은 자리에도 똑같이 놓인 것으로 볼 수 있다 */
  spot?: true;
}

/** 깎기 탭이 주는 것 */
interface FixtureHost {
  doc(): NcDoc | null;
  on(): boolean;
  /** 놓을 수 있는 면들, 지금 볼 면들의 번호, 지금 고칠 면의 열쇠 */
  seats(d: NcDoc): FixtureSeat[];
  look(): number[];
  here(): string;
  box(key: string): SimBox | null;
  /** 소재 상자를 추정했다 */
  guessed(): boolean;
  rows(): readonly SimToolRow[];
  /** 공통으로 줄 값(이동 · 면 · 공구) */
  base(d: NcDoc): Omit<FixtureInput, 'views' | 'pieces' | 'clear'>;
  worker(): Worker;
  fault(ev: Event): string;
  /** 장면을 다시 올리고 탭을 다시 그린다. keep = 사용자가 바꾼 것이 아니다, to = 누른 단추가 사라지면 초점을 옮길 칸(sim.ts tabControls의 열쇠) */
  changed(scene: boolean, keep?: boolean, to?: string): void;
  select(line: number, moves: number[]): void;
}

/** 깎기 탭의 칸 만들기(sim.ts) */
interface FixtureKit {
  fields(title: string, ...children: (Node | null)[]): HTMLElement;
  /** 수 칸: 자리 · 크기(0보다 큼) · 여유(0부터) */
  num(v: number, label: string, set: (n: number) => void, of: 'coord' | 'size' | 'gap'): HTMLInputElement;
}

/** 파일을 더하는 단추(탭의 칸 열쇠) */
const FILE = 'BUTTON|파일에서 더하기…';
const SIZES = ['조의 폭', '조의 높이', '조의 두께', '물린 깊이'] as const;
const blank = (): FixtureSet => ({ vise: null, clamps: [], files: [], stays: true });
const isBlank = (s: FixtureSet): boolean => !s.vise && !s.clamps.length && !s.files.length;
const ordered = (b: SimBox): SimBox => ({ min: b.min.map((v, k) => Math.min(v, b.max[k]!)) as SimBox['min'], max: b.min.map((v, k) => Math.max(v, b.max[k]!)) as SimBox['max'] });

/** 바이스의 두 조: 소재 옆면의 바깥, 소재의 가운데에 */
function jaws({ axis, size: [width, height, thick, grip] }: Vise, stock: SimBox): SimBox[] {
  const top = stock.min[2] + grip;
  const across = 1 - axis;
  const mid = (stock.min[across]! + stock.max[across]!) / 2;
  return [stock.min[axis] - thick, stock.max[axis]].map((from) => {
    const b: SimBox = { min: [0, 0, top - height], max: [0, 0, top] };
    [b.min[axis], b.max[axis], b.min[across], b.max[across]] = [from, from + thick, mid - width / 2, mid + width / 2];
    return b;
  });
}

/** 놓은 것 하나: 이름(파일이면 파일 글)과 놓은 면. named = 두 면 넘게에 놓아 면의 이름까지 말해야 함 */
interface FixtureItem {
  name: TouchName;
  seat: FixtureSeat;
  named: boolean;
}
/** 볼 면들과, 거기에 물려 있는 것 */
interface FixturePlan {
  items: FixtureItem[];
  pieces: FixturePiece[];
  views: FixtureView[];
  /** 놓인 것이 있어 본 면, 놓인 것이 없는 면의 수, 다시 골라야 해서 보지 못한 파일의 수 */
  seen: FixtureSeat[];
  unset: number;
  lost: number;
}
const NOTHING: FixturePlan = { items: [], pieces: [], views: [], seen: [], unset: 0, lost: 0 };
/** 614차: 프로그램 전체를 본 답(작업 시트와 CSV — touch-ui.ts) */
export interface FixtureReport extends FixturePlan {
  rows: FixtureRow[];
  /** 보지 못한 것까지 말하는 글 */
  says: string[];
  /** 643차: 그 가운데 보지 못한 것만 */
  missed: string[];
  /** 여유 */
  clear: number;
}
const labelOf = ({ name, seat, named }: FixtureItem): Node[] => [typeof name === 'string' ? h('span', {}, name) : h('span', { translate: 'no' }, name.file), ...(named ? [document.createTextNode(' · '), h('span', {}, seat.name!)] : [])];

/** 저장한 것 → 쓸 수 있는 것만 */
const nums = (v: unknown, n: number): number[] | null => (Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Math.abs(x) <= 1e5) ? (v as number[]) : null);
function readSet(v: unknown, f: number): FixtureSet {
  const out = blank();
  if (!plain(v)) return out;
  const size = plain(v.vise) && nums(v.vise.size, 4);
  if (size && size.every((x) => x > 0)) out.vise = { axis: (v.vise as { axis?: unknown }).axis === 0 ? 0 : 1, size: size.map((x) => x * f) as Vise['size'] };
  for (const c of Array.isArray(v.clamps) ? v.clamps : []) {
    const b = nums(c, 6)?.map((x) => x * f);
    if (b) out.clamps.push({ min: b.slice(0, 3) as SimBox['min'], max: b.slice(3) as SimBox['max'] });
  }
  for (const c of Array.isArray(v.files) ? v.files : []) {
    const shift = plain(c) && nums(c.shift, 3)?.map((x) => x * f);
    if (shift && typeof c.name === 'string') out.files.push({ name: c.name, unit: typeof c.unit === 'string' && c.unit in MM ? (c.unit as TargetUnit) : 'mm', shift: shift as FileFixture['shift'], mesh: null, short: false });
  }
  out.stays = v.stays !== false;
  return out;
}
const writeSet = (s: FixtureSet): unknown => ({ vise: s.vise, clamps: s.clamps.map((b) => [...b.min, ...b.max]), files: s.files.map(({ name, unit, shift }) => ({ name, unit, shift })), stays: s.stays });

/** 그 이름의 문서에 기억한 것(없으면 빈 것) */
function bookOf(name: string, units: 'mm' | 'inch'): Book {
  const all = readJson<Record<string, unknown>>(KEY, {});
  const v = Object.hasOwn(all, name) ? all[name] : null;
  const f = plain(v) ? MM[v.units === 'inch' ? 'inch' : 'mm'] / MM[units] : 1;
  const clear = plain(v) && typeof v.clear === 'number' && v.clear >= 0 && v.clear <= 1000 ? v.clear * f : units === 'inch' ? 0.04 : 1;
  return { units, clear, faces: new Map(plain(v) && plain(v.faces) ? Object.entries(v.faces).map(([k, s]) => [k, readSet(s, f)]) : []) };
}
/** 626차: 합친 파일을 볼 때 — 그 이름의 문서에 기억한 고정구 가운데 똑바로 선 면의 바이스와 클램프, 보지 못하는 것의 수(파일의 모양은 연 문서의 깎기 탭에만 있다), 가까움의 거리 */
export function heldFixtures(name: string, units: 'mm' | 'inch', stock: SimBox | null): { items: { name: string; boxes: SimBox[] }[]; lost: number; clear: number } {
  const { clear, faces } = bookOf(name, units);
  const s = faces.get('up') ?? blank();
  const lost = [...faces].reduce((n, [k, x]) => n + (k === 'up' ? x.files.length : 1), 0) + (s.vise && !stock ? 1 : 0);
  return { items: [...(s.vise && stock ? [{ name: '바이스', boxes: jaws(s.vise, stock) }] : []), ...s.clamps.map((b, k) => ({ name: `클램프 ${k + 1}`, boxes: [ordered(b)] }))], lost, clear };
}

export class FixtureDesk {
  /** 이 창에서 연 문서마다(파일의 모양까지) */
  private readonly books = new Map<string, Book>();
  private book: Book | null = null;
  private of: object | null = null;
  private name = '';
  private job: Worker | null = null;
  private at = 0;
  /** 셈하는 동안의 글(진행이 올 때마다 탭을 다시 그리지 않고 이 칸만 고친다) */
  private wait: HTMLElement | null = null;
  private result: FixtureResult | null = null;
  private error: unknown = null;
  /** 마지막으로 본 것 */
  private plan: FixturePlan = NOTHING;
  /** 파일을 읽는 중 */
  private reading = false;

  constructor(private readonly host: FixtureHost) {}

  /** 615차: 이 창에서 고른 파일의 모양까지 함께 쓴다(sim.ts aside) */
  share(to: FixtureDesk): void {
    for (const [name, book] of this.books) to.books.set(name, book);
  }

  /** 새 문서나 다시 읽은 결과면 그 문서에 놓은 것을 꺼낸다 */
  private open(d: NcDoc): void {
    if (this.of === d.nc) return;
    this.of = d.nc;
    const { units } = d.nc!;
    this.name = d.name;
    const was = this.books.get(d.name);
    if (was?.units === units) {
      this.book = was;
      return;
    }
    this.book = bookOf(d.name, units);
    // 단위를 바꿔 다시 읽었어도 이미 고른 파일의 모양은 그대로다
    for (const [k, s] of this.book.faces) s.files.forEach((o, i) => Object.assign(o, was?.faces.get(k)?.files[i]?.name === o.name ? { mesh: was.faces.get(k)!.files[i]!.mesh, short: was.faces.get(k)!.files[i]!.short } : {}));
    this.books.delete(d.name);
    this.books.set(d.name, this.book);
    if (this.books.size > HELD) this.books.delete(this.books.keys().next().value!);
  }

  private set(key = this.host.here()): FixtureSet {
    return this.book?.faces.get(key) ?? blank();
  }

  /** 고친 것을 기억하고 다시 본다 */
  private edit(run: (s: FixtureSet) => void, to?: string): void {
    const b = this.book!;
    const key = this.host.here();
    const s = this.set(key);
    run(s);
    if (isBlank(s)) b.faces.delete(key);
    else b.faces.set(key, s);
    this.save();
    this.start();
    this.host.changed(true, false, to);
  }

  private save(): void {
    const b = this.book!;
    const { [this.name]: _, ...rest } = readJson<Record<string, unknown>>(KEY, {});
    const old = Object.entries(rest);
    const own = b.faces.size ? { [this.name]: { units: b.units, clear: b.clear, faces: Object.fromEntries([...b.faces].map(([k, s]) => [k, writeSet(s)])) } } : {};
    saveValue(KEY, { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), ...own });
  }

  stop(): void {
    this.job?.terminate();
    this.job = null;
    this.result = this.error = null;
    this.plan = NOTHING;
    this.at = 0;
  }

  /** 지금 볼 면들과 거기에 물려 있는 것을 모은다 */
  private gather(d: NcDoc): FixturePlan {
    const out: FixturePlan = { items: [], pieces: [], views: [], seen: [], unset: 0, lost: 0 };
    if (!this.book!.faces.size) return out;
    const { items, pieces } = out;
    const seats = this.host.seats(d);
    if (seats[0]?.spot) return this.line(seats, out);
    const ids = new Set(this.host.look());
    const looked = seats.filter((s) => ids.has(s.id));
    const spread = seats.filter((s) => !isBlank(this.set(s.key))).length > 1;
    /** 면마다 놓은 조각의 번호 */
    const own = new Map<number, number[]>();
    for (const seat of seats) {
      const s = this.set(seat.key);
      if (isBlank(s) || !(ids.has(seat.id) || (s.stays && seat.joined && looked.some((o) => o.joined)))) continue;
      const list: number[] = [];
      own.set(seat.id, list);
      out.lost += s.files.filter((f) => !f.mesh).length;
      const add = (name: TouchName, ...shapes: Pick<FixturePiece, 'box' | 'mesh'>[]): void => {
        items.push({ name, seat, named: spread && !!seat.name });
        for (const o of shapes) list.push(pieces.push({ item: items.length - 1, ...o, of: seat.id, frame: seat.frame }) - 1);
      };
      const box = s.vise && this.host.box(seat.key);
      if (box) add('바이스', ...jaws(s.vise!, box).map((b) => ({ box: b })));
      s.clamps.forEach((b, k) => add(`클램프 ${k + 1}`, { box: ordered(b) }));
      for (const f of s.files) if (f.mesh) add({ file: f.name }, { mesh: placed(f, this.book!.units) });
    }
    const views = looked.map((v) => ({ id: v.id, back: v.back, pieces: seats.flatMap((o) => (o === v || (v.joined && o.joined && this.set(o.key).stays) ? (own.get(o.id) ?? []) : [])) }));
    out.seen = looked.filter((_, k) => views[k]!.pieces.length);
    out.unset = looked.length - out.seen.length;
    out.views = views.filter((v) => v.pieces.length);
    return out;
  }

  /** 645차: 테이블에 나란히 놓은 자리들. 모두 함께 물려 있으므로 한 번에 모두 본다. 따로 놓지 않은 자리에는 처음 자리의 것이 똑같이 놓인다 */
  private line(seats: readonly FixtureSeat[], out: FixturePlan): FixturePlan {
    const first = this.set(seats[0]!.key);
    for (const seat of seats) {
      const own = this.set(seat.key);
      const s = !isBlank(own) ? own : first.stays ? first : blank();
      if (isBlank(s)) {
        out.unset++;
        continue;
      }
      if (s === own) out.lost += s.files.filter((f) => !f.mesh).length;
      const add = (name: TouchName, ...shapes: Pick<FixturePiece, 'box' | 'mesh'>[]): void => {
        out.items.push({ name, seat, named: true });
        for (const o of shapes) out.pieces.push({ item: out.items.length - 1, ...o, of: seat.id, frame: seat.frame });
      };
      const box = s.vise && this.host.box(seat.key);
      if (box) add('바이스', ...jaws(s.vise!, box).map((b) => ({ box: b })));
      s.clamps.forEach((b, k) => add(`클램프 ${k + 1}`, { box: ordered(b) }));
      for (const f of s.files) if (f.mesh) add({ file: f.name }, { mesh: placed(f, this.book!.units) });
    }
    if (!out.pieces.length) return out;
    out.views = [{ id: 0, back: null, pieces: out.pieces.map((_, k) => k) }];
    out.seen = [seats[0]!];
    return out;
  }

  private request(d: NcDoc, { views, pieces }: FixturePlan): SimRequest {
    return { type: 'fixture', gen: 0, ...this.host.base(d), views, pieces, clear: this.book!.clear };
  }

  /** 놓인 것이 있으면 셈하게 한다 */
  start(): void {
    this.stop();
    const d = this.host.doc();
    if (!d?.nc) return;
    this.open(d);
    if (!this.host.on()) return;
    this.plan = this.gather(d);
    if (this.plan.pieces.length) this.run(this.request(d, this.plan));
  }

  /**
   * 614차: 놓은 것에 닿는 줄 모두와 보지 못한 것. 깎기를 켜지 않았어도 따로 한 번 셈한다(이미 셈한 것이 있으면 그것). 놓은 것이 없으면 null, 그만두면 'stopped'.
   * 셈하는 사이에 놓은 것을 고쳤으면 고친 것으로 다시 한다
   */
  async report(d: NcDoc, signal: AbortSignal): Promise<FixtureReport | null | 'stopped'> {
    for (;;) {
      if (signal.aborted) return 'stopped';
      this.open(d);
      if (!this.book!.faces.size) return null;
      const now = (): string => JSON.stringify([this.book!.clear, [...this.book!.faces].map(([k, s]) => [k, writeSet(s)]), this.host.here(), this.host.box(this.host.here())]);
      const was = now();
      const plan = this.result ? this.plan : this.gather(d);
      const result = this.result ?? (plan.pieces.length ? await once(this.host, this.request(d, plan), signal) : { rows: [], high: 0 });
      if (!result) return 'stopped';
      if (this.of === d.nc && now() === was) return { ...plan, rows: result.rows, says: this.says(plan, result.high), missed: this.missed(plan, result.high), clear: this.book!.clear };
      if (this.of !== d.nc) return 'stopped';
    }
  }

  private run(req: SimRequest): void {
    const fail = (why: unknown): void => {
      this.job?.terminate();
      this.job = null;
      this.error = why;
      this.host.changed(false, true);
    };
    try {
      const w = (this.job = this.host.worker());
      w.onmessage = ({ data: m }: MessageEvent<SimResponse>) => {
        if (this.job !== w) return;
        if (m.type === 'error') return fail(m.message);
        if (m.type !== 'fixture') return;
        this.at = m.at;
        if (!m.result) {
          if (this.wait?.isConnected) this.wait.textContent = this.progress();
          return;
        }
        w.terminate();
        this.job = null;
        this.result = m.result;
        this.host.changed(m.result.rows.some((r) => r.touch), true);
      };
      w.onerror = w.onmessageerror = (ev: Event) => {
        ev.preventDefault();
        if (this.job === w) fail(this.host.fault(ev));
      };
      w.postMessage(req);
    } catch (e) {
      fail(e);
    }
  }

  private progress(): string {
    return `계산하는 중… ${Math.min(99, Math.floor(this.at * 100))}%`;
  }

  /** 자동 확인용 */
  state(): { pieces: number; touches: number; near: number } | null {
    const rows = this.result?.rows;
    return this.plan.pieces.length ? { pieces: this.plan.pieces.length, touches: rows ? rows.filter((r) => r.touch).length : -1, near: rows ? rows.filter((r) => !r.touch).length : -1 } : null;
  }

  /** 놓은 것과 닿은 자리의 그물 */
  meshes(size: number): Mesh3d[] {
    const matrix = (f: Float64Array | null): Pick<Mesh3d, 'matrix'> => (f ? { matrix: faceMatrix(f) } : {});
    const out = this.plan.pieces.map((p, k): Mesh3d => {
      const t = p.mesh ?? boxMesh(p.box!);
      const origin: [number, number, number] = [t[0]!, t[1]!, t[2]!];
      const rel = Float32Array.from(t, (v, i) => v - origin[i % 3]!);
      return { id: `sim-fixture-${k}`, name: GROUP, group: GROUP, positions: rel, color: RGBA, origin, ...matrix(p.frame), ...(p.box ? { edges: boxEdges(p.box, origin) } : {}), doubleSided: true, triangleEdges: false };
    });
    for (const s of this.plan.seen) {
      const at = (this.result?.rows ?? []).filter((r) => r.touch && r.face === s.id);
      if (!at.length) continue;
      const origin = at[0]!.at;
      out.push({ id: `sim-fixture-pins-${s.id}`, name: '고정구에 닿은 곳', group: GROUP, ...hitPins(at, origin, size), color: PIN_RGBA, origin, ...matrix(s.frame) });
    }
    return out;
  }

  /** 화면 좌표에서 차지하는 범위 */
  bounds(): SimBox | null {
    const { pieces } = this.plan;
    return pieces.length ? spanOf(pieces) : null;
  }

  /** 643차: 놓은 것과 파일의 모양을 알아보는 글(고쳤으면 다시 보아야 한다) */
  stamp(d: NcDoc): string {
    this.open(d);
    return JSON.stringify([this.book!.clear, [...this.book!.faces].map(([k, s]) => [k, writeSet(s), s.files.map((f) => !!f.mesh)])]);
  }

  /** 놓은 것에서 보지 못한 것 */
  private missed({ pieces, lost, unset, seen }: FixturePlan, high: number): string[] {
    const used = pieces.length ? this.host.rows() : [];
    const none = (keys: readonly (typeof BODY_KEYS)[number][]): number => used.filter((r) => keys.some((k) => !r.tool[k])).length;
    const [shank, holder, dia] = [none(['fluteLen', 'shankDia']), none(['holderAt', 'holderDia']), used.filter((r) => r.diameterFrom === 'default').length];
    return [
      ...(lost ? [`파일을 다시 골라야 하는 고정구 ${fmtInt(lost)}개는 보지 않았습니다.`] : []),
      ...(unset ? [seen[0]?.spot ? `고정구를 놓지 않은 자리가 ${fmtInt(unset)}개 있습니다. 거기에 닿는지는 보지 않았습니다.` : `고정구를 정하지 않은 면 ${fmtInt(unset)}개는 보지 않았습니다.`] : []),
      ...(shank ? [`자루 치수를 적지 않은 공구 ${fmtInt(shank)}개는 자루를 보지 않았습니다.`] : []),
      ...(holder ? [`홀더 치수를 적지 않은 공구 ${fmtInt(holder)}개는 홀더를 보지 않았습니다.`] : []),
      ...(dia ? [`지름을 모르는 공구 ${fmtInt(dia)}개는 기본값으로 봤습니다.`] : []),
      ...(high ? [`높이를 모르는 이동 ${fmtInt(high)}개(기계 좌표로 물러난 뒤 옆으로 가는 것 등)는 보지 않았습니다.`] : []),
      ...(this.host.guessed() && pieces.length && [...this.book!.faces.values()].some((s) => s.vise) ? ['소재 상자를 절삭 범위에서 추정해 바이스의 자리도 추정입니다. 소재의 바닥과 옆면을 실제와 맞추십시오.'] : []),
    ];
  }
  /** 보지 못한 것과, 무엇을 어떻게 보는지 */
  private says(plan: FixturePlan, high: number): string[] {
    const { pieces } = plan;
    return [
      ...this.missed(plan, high),
      ...(pieces.some((x) => x.mesh) ? ['파일의 모양은 잘게 나눈 칸마다의 가장 높은 데로 봅니다. 칸 하나 안에서 갈리는 것은 닿음이 아니라 가까운 곳으로 적습니다.'] : []),
      ...(pieces.length ? ['재생 자리와 상관없이 프로그램 전체를 급속까지 봅니다. 공구는 위로 곧게 이어진 것으로 보고, 놓지 않은 것(바이스의 몸통 · 테이블 · 스핀들)은 보지 않습니다.'] : []),
    ];
  }

  /** 닿은 줄들과 보지 못한 것 */
  results(d: NcDoc, tools: (n: number) => [string, string?]): HTMLElement[] {
    if (!this.host.on() || !this.book?.faces.size) return [];
    const u = unitLabel(d.scene.units);
    const { clear } = this.book;
    const p = (text: string): HTMLElement => h('p', { class: 'hint' }, text);
    const sec = (title: string, ...c: (Node | null)[]): HTMLElement => h('section', { class: 'prop-group' }, h('h3', {}, title), ...c);
    const HEAD = '공구가 고정구에 닿음';
    if (this.error) return [sec(HEAD, h('p', { class: 'hint' }, mixSpan(mix`고정구에 닿는지 셈하지 못했습니다: ${errorParts(this.error, false)}`, undefined, true)))];
    const { items, pieces } = this.plan;
    if (pieces.length && !this.result) return [sec(HEAD, (this.wait = p(this.progress())))];
    const rows = this.result?.rows ?? [];
    const [hit, near] = [rows.filter((r) => r.touch), rows.filter((r) => !r.touch)];
    const li = (r: FixtureRow): HTMLElement => {
      const [name, named] = tools(r.tool);
      const says: Node[][] = [
        [h('span', { translate: named !== undefined ? 'no' : null }, name), document.createTextNode(' '), h('b', {}, PART[r.part])],
        labelOf(items[r.item]!),
        ...(r.rapid ? [[h('span', {}, '급속')]] : []),
        ...(r.touch ? [[h('span', {}, `깊이 ${fmtNum(r.depth)} ${u}`)], ...(r.side && r.side < r.depth ? [[h('span', {}, `옆으로 ${fmtNum(r.side)} ${u}`)]] : [])] : [[h('span', {}, r.slack ? `틈 ${fmtNum(r.gap)} ~ ${fmtNum(r.gap + r.slack)} ${u}` : `틈 ${fmtNum(r.gap)} ${u}`)]]),
      ];
      const b = h('button', { class: 'warn-item', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, r.line), 'ln'), h('span', { class: 'msg' }, ...says.flatMap((x, i) => (i ? [document.createTextNode(' · '), ...x] : x))));
      b.addEventListener('click', () => this.host.select(r.line, [r.move]));
      return h('li', {}, b);
    };
    const list = (key: string, of: FixtureRow[]): (Node | null)[] => (of.length ? docLate().moreList(d, key, h('ul', { class: 'warn-list' }), of.length, 200, (i) => li(of[i]!)) : []);
    return [
      sec(
        pieces.length ? `${HEAD} ${fmtInt(hit.length)}곳` : HEAD,
        ...list('fixture', hit),
        hit.length ? p('깊이는 고정구의 윗면보다 내려간 길이입니다. 「옆으로」가 있으면 그만큼만 비켜도 닿지 않습니다. 닿은 자리는 3D에 자홍색 뿔로 표시합니다.') : pieces.length ? p('본 것 가운데 닿는 곳을 찾지 못했습니다.') : null,
        ...this.says(this.plan, this.result?.high ?? 0).map(p),
      ),
      ...(near.length ? [sec(clear > 0 ? `고정구에 ${fmtNum(clear)} ${u}보다 가까움 ${fmtInt(near.length)}곳` : `고정구에 닿을 수 있음 ${fmtInt(near.length)}곳`, ...list('fixture-near', near), p('닿지는 않지만 물린 자리나 공구 길이가 조금만 달라도 닿을 수 있는 줄입니다.'))] : []),
    ];
  }

  /** 「고정구」 묶음 */
  group(d: NcDoc, kit: FixtureKit): HTMLElement {
    this.open(d);
    const u = unitLabel(d.scene.units) || '단위';
    const s = this.set();
    const { clear } = this.book!;
    const btn = (text: string, run: () => void, off = false): HTMLButtonElement => {
      const b = h('button', { class: 'btn small', type: 'button', disabled: off }, text);
      b.addEventListener('click', run);
      return b;
    };
    const row = (label: string, ...c: Node[]): HTMLElement => h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, label), ...c);
    const pair = (...c: Node[]): HTMLElement => h('span', { class: 'sim-pair', style: c.length > 2 ? `grid-template-columns:repeat(${c.length},minmax(0,1fr))` : null }, ...c);
    const part = (title: Node | string, ...c: (Node | null)[]): HTMLElement => h('div', {}, h('h4', { class: 'sim-skip-head' }, h('b', {}, title)), ...c);
    const out: (Node | null)[] = [];

    if (s.vise) {
      const v = s.vise;
      const side = h('select', { class: 'select', 'aria-label': '바이스 — 무는 쪽' }, h('option', { value: '1' }, 'Y 방향의 두 옆면'), h('option', { value: '0' }, 'X 방향의 두 옆면'));
      side.value = String(v.axis);
      side.addEventListener('change', () => this.edit((x) => (x.vise = { ...v, axis: side.value === '0' ? 0 : 1 })));
      const size = (k: number): HTMLElement =>
        row(`${SIZES[k]!}(${u})`, kit.num(v.size[k]!, `바이스 — ${SIZES[k]!}`, (n) => this.edit((x) => (x.vise = { ...v, size: v.size.map((o, i) => (i === k ? n : o)) as Vise['size'] })), 'size'));
      out.push(
        part(
          '바이스',
          h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, '무는 쪽'), side),
          ...SIZES.map((_, k) => size(k)),
          h('p', { class: 'hint' }, '조는 소재의 옆면에 붙고 소재의 가운데에 섭니다. 물린 깊이는 소재의 바닥에서 조의 윗면까지, 두께는 무는 면에서 바깥 끝까지입니다. 처음 값은 흔한 6인치 바이스의 조판이니 실제 치수로 고치십시오.'),
          h('div', { class: 'share-actions' }, btn('바이스 빼기', () => this.edit((x) => (x.vise = null), 'BUTTON|바이스 놓기'))),
        ),
      );
    }
    s.clamps.forEach((b, k) => {
      const name = `클램프 ${k + 1}`;
      const put = (axis: number, end: 'min' | 'max', n: number): void => this.edit((x) => (x.clamps[k]![end][axis] = n));
      const axis = (label: string, a: number): HTMLElement => row(label, pair(kit.num(b.min[a]!, `${name} — ${label} — 최소`, (n) => put(a, 'min', n), 'coord'), kit.num(b.max[a]!, `${name} — ${label} — 최대`, (n) => put(a, 'max', n), 'coord')));
      out.push(part(name, axis('X 범위', 0), axis('Y 범위', 1), axis('Z 범위', 2), h('div', { class: 'share-actions' }, btn(`${name} 빼기`, () => this.edit((x) => x.clamps.splice(k, 1), 'BUTTON|클램프 더하기')))));
    });
    s.files.forEach((f, k) => {
      const label = (what: string): Record<string, string> => ({ 'aria-label': mixText([fileText(f.name), ` ${what}`]), 'data-i18n-keep': 'aria-label' });
      const unit = h('select', { class: 'select', ...label('단위') }, ...(Object.keys(UNITS) as TargetUnit[]).map((x) => h('option', { value: x, translate: 'no' }, UNITS[x])));
      unit.value = f.unit;
      unit.addEventListener('change', () => this.edit((x) => (x.files[k]!.unit = unit.value as TargetUnit)));
      const move = f.shift.map((v, a) => {
        const el = kit.num(v, '', (n) => this.edit((x) => (x.files[k]!.shift[a] = n)), 'coord');
        for (const [n, t] of Object.entries(label(`${'XYZ'[a]!} 옮길 거리`))) el.setAttribute(n, t);
        return el;
      });
      const drop = h('button', { class: 'btn small', type: 'button', ...label('빼기') }, '빼기');
      drop.addEventListener('click', () => this.edit((x) => x.files.splice(k, 1), FILE));
      out.push(
        part(
          h('span', { translate: 'no' }, f.name),
          f.mesh ? null : h('p', { class: 'sim-block' }, '이 창을 새로 열어 파일의 모양이 없습니다. 파일을 다시 고르면 같은 자리에 놓습니다.'),
          f.short ? h('p', { class: 'sim-block' }, '파일에 읽지 못한 부분이 있습니다. 빠진 곳에 닿는 것은 알 수 없습니다.') : null,
          h('label', { class: 'prop-row edit' }, h('span', { class: 'k' }, '파일의 단위'), unit),
          row(`X · Y · Z 옮길 거리(${u})`, pair(...move)),
          h('div', { class: 'share-actions' }, f.mesh ? null : btn('파일 다시 고르기…', () => this.pick(d, k)), drop),
        ),
      );
    });

    const box = this.host.box(this.host.here());
    const start = (mm: number, inch: number): number => (this.book!.units === 'inch' ? inch : mm);
    const vise = btn('바이스 놓기', () => this.edit((x) => (x.vise = { axis: box!.max[0] - box!.min[0] >= box!.max[1] - box!.min[1] ? 1 : 0, size: [start(152, 6), start(44, 1.735), start(18, 0.725), tidy(Math.min(start(5, 0.2), (box!.max[2] - box!.min[2]) / 2))] }), 'SELECT|바이스 — 무는 쪽'), !box);
    const clamp = btn(
      '클램프 더하기',
      () =>
        this.edit((x) => {
          // 소재의 왼쪽 윗모서리에 걸친 막대. 더할 때마다 왼쪽과 오른쪽을 오간다
          const [w, t] = [start(20, 0.75), start(12, 0.5)];
          const [edge, mid] = [x.clamps.length % 2 ? box!.max[0] : box!.min[0], (box!.min[1] + box!.max[1]) / 2];
          x.clamps.push({ min: [tidy(edge - w), tidy(mid - w / 2), box!.max[2]], max: [tidy(edge + w), tidy(mid + w / 2), box!.max[2] + t] });
        }),
      !box,
    );
    const file = btn('파일에서 더하기…', () => this.pick(d, -1));
    out.push(h('div', { class: 'share-actions' }, s.vise ? null : vise, clamp, file));
    if (this.reading) out.push(h('p', { class: 'hint' }, '파일을 읽는 중입니다…'));
    if (!isBlank(s) || this.plan.pieces.length) {
      out.push(row(`여유(${u})`, kit.num(clear, '고정구에서 띄울 여유', (n) => this.clearance(n), 'gap')));
      out.push(h('p', { class: 'hint' }, '이보다 가까이 지나는 줄을 따로 적습니다. 0이면 닿는 것만 봅니다.'));
    }
    const seats = this.host.seats(d);
    const here = seats.find((x) => x.key === this.host.here());
    /** 다른 면이나 자리에서도 그대로인가 */
    const stays = (label: string): HTMLElement => {
      const cb = h('input', { type: 'checkbox' });
      cb.checked = s.stays;
      cb.addEventListener('change', () => this.edit((x) => (x.stays = cb.checked)));
      return h('label', { class: 'group-item opt' }, cb, h('span', { class: 'name' }, label));
    };
    if (here?.spot) {
      const first = here === seats[0];
      if (first && !isBlank(s)) out.push(stays('따로 놓지 않은 다른 자리에도 똑같이 놓음'));
      const root = this.set(seats[0]!.key);
      if (!first && isBlank(s) && root.stays && !isBlank(root)) out.push(h('p', { class: 'hint' }, '처음 자리에 놓은 것이 이 자리에도 똑같이 놓여 있습니다. 여기에 따로 놓으면 이 자리에서는 그것만 봅니다.'));
      out.push(h('p', { class: 'hint' }, '고른 자리의 좌표에 놓습니다. 모든 자리의 고정구를 함께 보고, 한 자리에서 다른 자리로 건너가다 닿는 것도 찾습니다.'));
    }
    const more = !here?.spot && seats.filter((x) => x.joined).length > 1 && !!here?.joined;
    if (more && !isBlank(s)) out.push(stays('다른 면에서 깎을 때도 그대로 물려 있음'));
    const others = new Set(this.plan.items.filter((x) => x.seat.key !== this.host.here()).map((x) => x.seat)).size;
    if (others && !here?.spot) out.push(h('p', { class: 'hint' }, `다른 면 ${fmtInt(others)}개에 놓은 고정구도 함께 봅니다. 고치려면 「깎을 면」에서 그 면을 고르십시오.`));
    if (seats.length > 1 && !here?.spot) out.push(h('p', { class: 'hint' }, more ? '고른 면의 좌표에 놓습니다(합친 모양이면 공작물의 좌표). 면마다 고쳐 물리면 「다른 면에서 깎을 때도 그대로 물려 있음」을 끄고 면마다 따로 놓으십시오.' : '고른 면의 좌표에 놓고, 이 면에서 깎을 때만 봅니다.'));
    if (!this.host.on() && !isBlank(s)) out.push(h('p', { class: 'hint' }, '「소재 깎기」를 켜면 3D에 보이고 닿는 줄을 찾습니다.'));
    out.push(h('p', { class: 'hint' }, '놓은 고정구에 공구의 날 · 자루 · 홀더가 닿는 줄을 찾습니다. 파일은 기기 밖으로 보내지 않습니다. 값은 이 문서의 이름으로 이 브라우저에 기억합니다.'));
    return kit.fields(GROUP, ...out);
  }

  private clearance(n: number): void {
    this.book!.clear = n;
    this.save();
    this.start();
    this.host.changed(true);
  }

  /** 파일을 골라 더한다(k = 다시 고르는 것의 차례, 새로 더하면 -1) */
  private pick(d: NcDoc, k: number): void {
    if (this.reading) return;
    const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: matchMedia('(pointer: coarse)').matches ? null : '.stl,.3mf,.obj' });
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.remove();
      if (f) this.read(d, f, k);
    });
    // iOS는 문서에 붙지 않은 칸의 고르기 결과를 놓칠 수 있다
    document.body.append(input);
    input.click();
  }

  /** 파일을 워커가 읽는다. 읽는 사이에 다른 문서를 열었거나 다른 면을 골랐으면 버린다 */
  private read(d: NcDoc, file: File, k: number): void {
    const [book, key] = [this.book!, this.host.here()];
    const w = this.host.worker();
    this.reading = true;
    const end = (run: () => void): void => {
      w.terminate();
      this.reading = false;
      if (this.book === book && this.host.doc() === d && this.host.here() === key) run();
      this.host.changed(false);
    };
    const fail = (why: string): void => end(() => toast([mixSpan(mix`${fileText(file.name)}: 파일을 읽지 못했습니다(${errorParts(why, false)}).`, undefined, true)], 'error', undefined, undefined, true));
    w.onmessage = ({ data: m }: MessageEvent<SimResponse>) => {
      if (m.type === 'error') return fail(m.message);
      if (m.type !== 'solid') return;
      end(() =>
        this.edit((s) => {
          const was = s.files[k];
          const { mesh, short } = m;
          if (was) Object.assign(was, { name: file.name, mesh, short });
          else s.files.push({ name: file.name, unit: m.unit ?? book.units, shift: [0, 0, 0], mesh, short });
        }, FILE),
      );
    };
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      fail(this.host.fault(ev));
    };
    w.postMessage({ type: 'solid', gen: 0, file } satisfies SimRequest);
    this.host.changed(false);
  }
}

/** 614차: 화면의 셈과 따로 한 번 본다. 그만두면 null */
function once(host: Pick<FixtureHost, 'worker' | 'fault'>, req: SimRequest, signal: AbortSignal): Promise<FixtureResult | null> {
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
      else if (m.type === 'fixture' && m.result) end(() => done(m.result!));
    };
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      end(() => fail(new Error(host.fault(ev))));
    };
    w.postMessage(req);
  });
}

/** 조각들이 차지하는 범위(turn이면 놓은 면에서 화면의 좌표로) */
export function spanOf(pieces: readonly FixturePiece[], turn = true): SimBox {
  const out: SimBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const q = [0, 0, 0];
  for (const { mesh, box, frame } of pieces) {
    const t = mesh ?? boxMesh(box!);
    for (let i = 0; i < t.length; i += 3) {
      [q[0], q[1], q[2]] = [t[i]!, t[i + 1]!, t[i + 2]!];
      if (frame && turn) applyAffine(frame, q, q);
      for (let k = 0; k < 3; k++) {
        if (q[k]! < out.min[k]!) out.min[k] = q[k]!;
        if (q[k]! > out.max[k]!) out.max[k] = q[k]!;
      }
    }
  }
  return out;
}

/** 소수 셋째 자리까지 */
const tidy = (v: number): number => Math.round(v * 1000) / 1000;

/** 파일의 수 → 문서 단위로 키우고 옮긴 것 */
function placed({ mesh, unit, shift }: FileFixture, units: 'mm' | 'inch'): Float64Array {
  const f = MM[unit] / MM[units];
  return mesh!.map((v, i) => v * f + shift[i % 3]!);
}

/** 상자의 모서리 열둘 */
function boxEdges({ min, max }: SimBox, o: readonly number[]): Float32Array {
  const at = (k: number): number[] => [0, 1, 2].map((e) => (k & (1 << e) ? max : min)[e]! - o[e]!);
  return Float32Array.from([0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7].flatMap(at));
}
