/**
 * 661차: 가공 짓기 상자의 3D 모형 — 모형을 골라 단위와 위로 올 면과 자리를 정하는 칸(ModelPanel), 황삭의 칸(SolidCard), 답에 적을 것들. 셈은 모두 워커가 한다(src/craft-solid-job.ts): 길은 src/craft-solid.ts, 지은 글과 견주기는 src/craft-solid-check.ts.
 *
 * - 단위 · 놓는 자리 · 공구 · 층의 깊이 · 옆 폭 · 남길 살은 앱이 정하지 않는다. 파일에 단위가 적혀 있어도(3MF) 사람이 고른다. 크기를 함께 보여 틀린 단위를 알아보게 한다.
 * - 읽지 못한 세모가 있거나 면이 닫히지 않은 모형으로는 짓지 않는다: 빠진 면이 있는 자리를 공구가 파먹어도 견줄 것이 없어 알 수 없다.
 * - 모형은 이 창이 열려 있는 동안만 들고 있는다(도면과 같다). 일감으로 저장하면 파일의 바이트 그대로 들어간다.
 * - 볼로 마저 다듬는 칸과 답은 craft-scan-ui.ts(662차). 길을 셈하고 견주는 일은 여기의 워커가 함께 맡는다.
 *
 * | 바뀌는 것 | 하는 일 |
 * |---|---|
 * | 파일 | 워커가 다시 읽는다 |
 * | 위로 올 면 · 돌림 · 부품 | 크기와 모형의 사실을 다시 잰다 |
 * | 단위 · 자리 · 가공의 값 | 길을 다시 셈한다. 길에 상관없는 값(회전수 · 이송)만 바뀌었으면 앞의 길을 쓴다 |
 */
import { scanAsk, stockShape, type CraftCut, type CraftJob, type CraftPart, type ScanReason, type SolidReason } from '../craft';
import type { CraftDoc } from '../craft-check';
import { tipOf } from '../craft-reach';
import type { SolidAsk, SolidMade } from '../craft-solid';
import type { SolidBad, SolidLeft, SolidRest } from '../craft-solid-check';
import type { SolidReply, SolidRequest, SolidSeen } from '../craft-solid-job';
import type { SolidFacts } from '../craft-solid-mesh';
import type { CraftText } from '../craft-write';
import type { HeightGrid } from '../sim/grid';
import type { StlLook, TargetUnit } from '../sim/target';
import { chooseFile } from './craft-job-ui';
import { heldModel, holdModel } from './craft-solid-held';
import { scaleOf, seatSolid, turnRows } from './craft-solid-place';
import { h, mixSpan } from './dom';
import { fileText, mix } from './filetext';
import { ANY, COUNT, MONEY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { errorParts } from './protocol';
import { plain } from './settings';
import { UNIT_NAMES, UPS } from './shape-setup';

type Num = number | null;

// ───────────────────────── 모형 ─────────────────────────

/** 파일마다의 값(key = 이름과 크기) */
export interface ModelPick {
  key: string;
  unit: TargetUnit | '';
  up: number;
  spin: number;
  /** 부품이 여럿이면 하나만(모두면 null) */
  part: number | null;
  x: Num;
  y: Num;
  z: Num;
}
const UNITS = Object.keys(UNIT_NAMES) as TargetUnit[];
/** 들고 있을 길의 수(가공을 오가며 고칠 때 앞의 것을 다시 셈하지 않게) */
const KEPT = 4;
export const modelIn = (v: unknown): ModelPick => {
  const o = plain(v) ? v : {};
  const whole = (x: unknown, most: number): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= most ? x : 0);
  return { key: typeof o.key === 'string' ? o.key : '', unit: oneOf(o.unit, ['', ...UNITS], ''), up: whole(o.up, 5), spin: whole(o.spin, 3), part: typeof o.part === 'number' && Number.isInteger(o.part) && o.part >= 0 ? o.part : null, x: finiteIn(o.x), y: finiteIn(o.y), z: finiteIn(o.z) };
};
interface ModelHost {
  inch(): boolean;
  pick(): ModelPick;
  put(patch: Partial<ModelPick>): void;
  stock(): { x: Num; y: Num; top: Num; origin: CraftJob['origin'] };
  /** 모형이나 놓은 자리가 바뀌었다: 다시 짓는다 */
  changed(): void;
  /** 치수표의 보이지 않는 상자: 모형을 이미 읽은 칸의 것을 함께 쓴다 */
  like?: ModelPanel | null;
}
type Reply<W extends SolidReply['what']> = Extract<SolidReply, { what: W }>;
/** 워커 하나에 요청을 하나씩. 새 요청이 앞의 것을 그친다(앞의 것은 null로 끝난다) */
class SolidLink {
  private worker: Worker | null = null;
  private no = 0;
  private wait: { no: number; done(r: SolidReply | null): void; fail(e: Error): void; told?: ((done: number) => void) | undefined } | null = null;
  ask<W extends SolidRequest['what']>(q: Extract<SolidRequest, { what: W }> extends infer Q ? Omit<Q, 'no'> : never, told?: (done: number) => void): Promise<Reply<W> | null> {
    this.wait?.done(null);
    const no = ++this.no;
    if (!this.worker) {
      const w = (this.worker = new Worker(new URL('../worker/solid.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-solid' }));
      w.onmessage = ({ data: m }: MessageEvent<SolidReply>) => {
        if (m.no !== this.wait?.no) return;
        if (m.what === 'progress') return this.wait.told?.(m.done);
        const { done, fail } = this.wait;
        this.wait = null;
        if (m.what === 'failed') fail(new Error(m.why));
        else done(m);
      };
      w.onerror = (e) => {
        const { wait } = this;
        this.drop();
        wait?.fail(new Error(e.message || '워커가 멈췄습니다(메모리가 모자랄 수 있습니다)'));
      };
    }
    return new Promise((done, fail) => {
      this.wait = { no, done: done as (r: SolidReply | null) => void, fail, told };
      this.worker!.postMessage({ ...(q as object), no });
    });
  }
  /** 하던 셈을 그친다. 읽어 둔 모형은 남는다 */
  halt(): void {
    this.wait?.done(null);
    this.wait = null;
    this.worker?.postMessage(null);
  }
  drop(): void {
    this.wait?.done(null);
    this.wait = null;
    this.worker?.terminate();
    this.worker = null;
  }
}

export class ModelPanel {
  readonly el = h('div', { class: 'cr-sheet pl-form' });
  private readonly link: SolidLink;
  private info: Reply<'read'> | null = null;
  private seen: { key: string; look: StlLook; facts: SolidFacts } | null = null;
  /** 읽거나 재는 중인가. 다 되면 changed를 부른다 */
  joining = false;
  private busy = 0;
  private live = true;
  private why: HTMLElement | null = null;
  private readonly told = h('p', { class: 'hint', 'aria-live': 'polite' });
  /** 앞서 셈한 길들(물음 → 길). 지금의 가공들의 것만 남긴다 */
  private last = new Map<string, Reply<'rough'>['made'] | Reply<'scan'>['made']>();
  constructor(private readonly host: ModelHost) {
    const { like } = host;
    this.link = like?.link ?? new SolidLink();
    if (like) [this.info, this.seen, this.last] = [like.info, like.seen, new Map(like.last)];
    if (heldModel() && !this.info) void this.read();
    else this.look();
  }
  stop(): void {
    this.live = false;
    this.busy++;
    if (this.host.like) this.link.halt();
    else this.link.drop();
  }
  /** 길을 셈하거나 견주던 것을 그친다. 모형을 읽고 재는 일은 두고 본다: 그것이 끝나야 다시 지을 수 있다 */
  halt(): void {
    if (!this.joining) this.link.halt();
  }
  get facts(): SolidFacts | null {
    return this.seen?.facts ?? null;
  }
  /** 넣지 않은 것들 */
  lacks(): string[] {
    const p = this.host.pick();
    if (!heldModel() || !this.info) return ['3D 모형'];
    return [...(p.unit ? [] : ['모형의 단위']), ...(p.x === null ? ['모형의 왼쪽 앞 귀의 X'] : []), ...(p.y === null ? ['모형의 왼쪽 앞 귀의 Y'] : []), ...(p.z === null ? ['모형의 가장 높은 데의 Z'] : [])];
  }
  /** 이 모형으로는 지을 수 없는 까닭 */
  fault(): string | null {
    const l = this.seen?.look;
    return !l ? null : l.bad ? `모형에 읽지 못한 삼각형이 ${fmtInt(l.bad)}개 있어 짓지 않습니다. 그 자리를 파먹어도 알 수 없습니다. CAD에서 다시 내보내십시오.` : l.cut ? '모형 파일이 끝까지 있지 않아 짓지 않습니다. 다시 받거나 내보내십시오.' : l.closed ? null : '모형의 면이 닫혀 있지 않아 짓지 않습니다. 빠진 면이 있는 자리를 파먹어도 알 수 없습니다. CAD에서 덩어리(솔리드)로 내보내십시오.';
  }
  /** 작업 좌표로 놓은 것 */
  seat(): { m: number[]; min: number[]; max: number[]; from: number[]; scale: number; part: number | null; name: string } | null {
    const p = this.host.pick();
    if (!this.seen || !p.unit || p.x === null || p.y === null || p.z === null) return null;
    const scale = scaleOf(p.unit, this.host.inch());
    return { ...seatSolid(this.seen.look, turnRows(p.up, p.spin), scale, [p.x, p.y, p.z]), from: this.seen.look.min, scale, part: p.part, name: heldModel()!.name };
  }
  /** 가공마다의 길. 그 사이에 그만두었으면 null. 같은 물음이면 앞의 길을 준다. old = 이번에 쓰지 않으면 버릴 것들 */
  async rough(ask: Omit<SolidAsk, 'tri'>, told: (done: number) => void): Promise<Reply<'rough'>['made'] | null> {
    const { m, part } = this.seat()!;
    return this.once(JSON.stringify([heldModel()!.key, m, part, ask]), async () => (await this.link.ask<'rough'>({ what: 'rough', m, part, ask }, told))?.made ?? null);
  }
  /** 662차: 다듬는 길. before = 앞의 가공들의 길(makeCraft가 지은 것)과, 그것을 가릴 글 */
  async scan({ ask, before }: NonNullable<ReturnType<typeof scanAsk>>, key: string, told: (done: number) => void): Promise<Reply<'scan'>['made'] | null> {
    const { m, part } = this.seat()!;
    return this.once(JSON.stringify([heldModel()!.key, m, part, ask, key]), async () => (await this.link.ask<'scan'>({ what: 'scan', m, part, ask, before }, told))?.made ?? null);
  }
  private async once<T extends Reply<'rough'>['made'] | Reply<'scan'>['made']>(key: string, go: () => Promise<T | null>): Promise<T | null> {
    const was = this.last.get(key) as T | undefined;
    const made = was ?? (await go());
    if (!made) return null;
    this.last.delete(key);
    this.last.set(key, made);
    for (const k of this.last.keys()) if (this.last.size > KEPT) this.last.delete(k);
    return made;
  }
  /** 다시 읽은 글을 모형과 견준다 */
  async see(job: CraftJob, cuts: readonly CraftCut[], made: CraftText, now: CraftDoc, grid: HeightGrid, told: (done: number) => void): Promise<SolidSeen | null> {
    const { m, part } = this.seat()!;
    const { moves, arcs } = now;
    const tool = new Uint8Array(moves.count);
    for (let i = 0, b = 0; i < moves.count; i++) {
      while (b < made.blocks.length - 1 && moves.line[i]! >= made.blocks[b]!.to) b++;
      tool[i] = b;
    }
    const parts = made.blocks.map((b) => job.parts[b.part]!);
    const tips = parts.map(({ tool: t }) => tipOf(t.dia, t.nose ?? 0));
    const rough = job.parts.find((q) => q.solid);
    const p = rough ?? job.parts.find((q) => q.scan)!;
    const got = await this.link.ask<'see'>({
      what: 'see', m, part,
      ask: {
        moves: { count: moves.count, kind: moves.kind, points: moves.points, tool: moves.tool, flags: moves.flags, arc: moves.arc, arcCenter: arcs.center, arcPlane: arcs.plane, arcSweep: arcs.sweep, line: moves.line },
        tool, tips, keep: parts.map((q) => (q.scan ? q.leave : null)),
        spec: grid.spec, left: grid.h, floor: p.floor, deep: rough ? (rough.solid!.made as SolidMade).deep : 0, leave: p.leave, under: p.under, rough: rough ? tipOf(rough.tool.dia, rough.tool.nose ?? 0) : null, mm: job.mm ?? 1,
        passes: parts.flatMap((q, block) => {
          const c = cuts.find((x) => x.part === made.blocks[block]!.part)?.scan;
          return q.scan && c ? [{ block, tip: tips[block]!, leave: q.leave, tol: q.scan.tol, along: q.scan.along, rows: c.rows, skips: c.skips, step: c.step, flat: c.flat, box: q.scan.box, floor: q.floor, rough: q.scan.rough }] : [];
        }),
      },
    }, told);
    return got && got.seen;
  }

  private async open(file: File): Promise<void> {
    const turn = ++this.busy;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!this.live || turn !== this.busy) return;
      holdModel({ name: file.name, bytes });
      const { key } = heldModel()!;
      // 다른 파일이면 앞 파일에서 고른 단위와 자리는 뜻이 없다
      if (this.host.pick().key !== key) this.host.put({ key, unit: '', up: 0, spin: 0, part: null, x: null, y: null, z: null });
      await this.read();
    } catch (e) {
      this.failed(e, file.name);
    }
  }
  private failed(e: unknown, name: string): void {
    if (!this.live) return;
    console.error(e);
    holdModel(null);
    this.info = this.seen = null;
    this.joining = false;
    this.told.textContent = '';
    this.why = h('p', { class: 'ud-error' }, mixSpan(mix`${fileText(name)}: 파일을 읽지 못했습니다(${errorParts(e, false)}).`));
    this.draw();
    this.host.changed();
  }
  private async read(): Promise<void> {
    const own = heldModel()!;
    this.info = this.seen = null;
    this.last.clear();
    this.why = null;
    this.joining = true;
    this.told.textContent = '모형을 읽는 중입니다.';
    this.draw();
    try {
      const got = await this.link.ask<'read'>({ what: 'read', file: new Blob([own.bytes as Uint8Array<ArrayBuffer>]) });
      if (!got || !this.live || heldModel() !== own) return;
      this.info = got;
      this.look();
    } catch (e) {
      this.failed(e, own.name);
    }
  }
  /** 위로 올 면이나 부품이 바뀌면 크기를 다시 잰다 */
  look(): void {
    const p = this.host.pick();
    const own = heldModel();
    const key = own ? JSON.stringify([own.key, p.up, p.spin, p.part]) : '';
    if (!own || !this.info || this.seen?.key === key) {
      this.joining = false;
      this.told.textContent = '';
      this.draw();
      return this.host.changed();
    }
    this.seen = null;
    this.joining = true;
    this.told.textContent = '모형을 재는 중입니다.';
    this.draw();
    void (async () => {
      try {
        const got = await this.link.ask<'look'>({ what: 'look', turn: turnRows(p.up, p.spin), part: p.part !== null && p.part < this.info!.parts.length ? p.part : null });
        if (!got || !this.live || heldModel() !== own) return;
        this.seen = { key, look: got.look, facts: got.facts };
        this.look();
      } catch (e) {
        this.failed(e, own.name);
      }
    })();
  }

  draw(): void {
    const named = (e: Element): string => (e.matches('.cr-open') ? 'open' : (e.getAttribute('aria-label') ?? e.textContent!));
    const kept = this.el.contains(document.activeElement) ? named(document.activeElement!) : null;
    const { host } = this;
    const held = heldModel();
    const u = host.inch() ? 'inch' : 'mm';
    const p = host.pick();
    const f = formOf(() => {});
    const open = h('button', { class: 'btn small cr-open', type: 'button' }, held ? '다른 모형 열기' : '3D 모형(STL · 3MF · OBJ) 열기');
    open.addEventListener('click', () => chooseFile('.stl,.3mf,.obj', (x) => void this.open(x)));
    const note = (t: string): HTMLElement => h('span', { class: 'ce-note' }, t);
    const rows: (Node | null)[] = [h('div', { class: 'share-actions' }, open, ...(held ? [h('span', { class: 'ce-note', translate: 'no' }, held.name)] : [])), this.why, this.told];
    if (!held || !this.info) rows.push(h('p', { class: 'hint' }, '둥근 윗면이나 기운 벽이 있는 부품의 모형을 열면 「3D 모형의 황삭」과 「3D 모형의 다듬기」로 깎는 길을 짓습니다. 파일은 기기 밖으로 보내지 않습니다.'));
    else {
      const { unit, parts, count } = this.info;
      const turn = (patch: Partial<ModelPick>): void => {
        host.put(patch);
        this.look();
      };
      const put = (patch: Partial<ModelPick>): void => {
        host.put(patch);
        this.draw();
        host.changed();
      };
      const l = this.seen?.look;
      const scale = p.unit ? scaleOf(p.unit, host.inch()) : null;
      const size = l ? [0, 1, 2].map((k) => l.max[k]! - l.min[k]!) : null;
      const num = (v: number): string => fmtNum(v, host.inch() ? 4 : 3);
      const s = host.stock();
      const middle = h('button', { class: 'btn small', type: 'button', disabled: !size || scale === null || s.x === null || s.y === null }, '모형을 소재의 가운데에');
      middle.addEventListener('click', () => {
        const c = s.origin === 'corner' ? 0.5 : 0;
        const at = (a: number, b: number): number => Number((a * c - (b * scale!) / 2).toFixed(host.inch() ? 4 : 3)) + 0;
        put({ x: at(s.x!, size![0]!), y: at(s.y!, size![1]!) });
      });
      const fault = this.fault();
      rows.push(
        fault ? h('p', { class: 'ud-error' }, h('b', {}, fault)) : null,
        f.row(
          '모형의 단위',
          h('span', {}, '모형의 단위'),
          f.pick('모형의 1은 얼마인가', p.unit, [['', '고르십시오'], ...UNITS.map((x) => [x, `1 ${UNIT_NAMES[x]}`] as const)], (x) => put({ unit: x as TargetUnit | '' })),
          note(unit ? `파일에는 단위가 ${UNIT_NAMES[unit]}(으)로 적혀 있습니다.` : '파일에는 단위가 적혀 있지 않습니다.'),
          size ? note(scale === null ? `모형의 크기(파일의 수): ${size.map(num).join(' × ')}` : `모형의 크기: ${size.map((v) => num(v * scale)).join(' × ')} ${u}`) : null,
        ),
        parts.length > 1 ? f.row('부품', h('span', {}, '부품'), f.pick('깎을 부품', p.part === null ? '' : String(p.part), [['', '모두(놓인 자리 그대로)'], ...parts.map((n, k) => [String(k), `${fmtInt(k + 1)}: ${n}`] as const)], (x) => turn({ part: x === '' ? null : Number(x) }))) : null,
        f.row('방향', h('span', {}, '방향'), f.field('위로 올 면', f.pick('위로 올 면', String(p.up), UPS.map((n, k) => [String(k), n] as const), (x) => turn({ up: Number(x) }))), f.field('위에서 보아 반시계로', f.pick('위에서 보아 반시계로', String(p.spin), [0, 1, 2, 3].map((k) => [String(k), `${k * 90}°`] as const), (x) => turn({ spin: Number(x) })))),
        f.row(
          '놓을 자리',
          h('span', {}, '놓을 자리'),
          f.num('모형의 왼쪽 앞 귀의 X', '모형의 왼쪽 앞 귀의 X', p.x, ANY, (x) => put({ x }), '', 'x'),
          f.num('모형의 왼쪽 앞 귀의 Y', '모형의 왼쪽 앞 귀의 Y', p.y, ANY, (y) => put({ y }), '', 'y'),
          f.num('모형의 가장 높은 데의 Z', '모형의 가장 높은 데의 Z', p.z, ANY, (z) => put({ z }), '', 'z'),
          middle,
        ),
        h('p', { class: 'hint' }, `삼각형 ${fmtInt(count)}개. 왼쪽 앞 귀는 돌린 모형을 담는 네모의 귀입니다.`),
      );
    }
    this.el.replaceChildren(...rows.filter((x) => x !== null));
    if (kept) [...this.el.querySelectorAll<HTMLElement>('button, input, select')].find((e) => named(e) === kept)?.focus({ preventScroll: true });
  }
}

// ───────────────────────── 황삭의 칸 ─────────────────────────

const NUMS = ['h', 'dia', 'nose', 'spin', 'feed', 'plunge', 'top', 'floor', 'down', 'side', 'leave', 'under', 'angle'] as const;
type Key = (typeof NUMS)[number];
export type SolidPick = Record<Key, Num> & { call: string; way: 'climb' | 'up'; along: 'x' | 'y' };
export function solidPickIn(v: unknown): SolidPick {
  const o = plain(v) ? v : {};
  return { ...(Object.fromEntries(NUMS.map((k) => [k, finiteIn(o[k])])) as Record<Key, Num>), call: typeof o.call === 'string' ? o.call.slice(0, 32) : '', way: oneOf(o.way, ['climb', 'up'], 'climb'), along: oneOf(o.along, ['x', 'y'], 'x') };
}
export interface SolidHost {
  inch(): boolean;
  dialect(): string;
  pick(): SolidPick;
  put(patch: Partial<SolidPick>): void;
  changed(): void;
}
const LABEL: Record<Exclude<Key, 'h' | 'top'>, string> = { dia: '지름', nose: '귀의 둥근 반지름', spin: '회전수', feed: '깎는 이송', plunge: '내려가는 이송', floor: '바닥', down: '한 번에 내려가는 깊이', side: '옆으로 먹는 폭', leave: '벽에 남길 살', under: '바닥에 남길 살', angle: '내려가는 각' };
export class SolidCard {
  readonly el = h('div', { class: 'cr-cards' });
  constructor(host: SolidHost) {
    const u = host.inch() ? 'inch' : 'mm';
    const p = host.pick();
    const l = (t: string): string => `${t}(${u})`;
    const f = formOf(() => host.changed());
    const num = (key: Key, label: string, shown: string, range: Parameters<typeof f.num>[3], holder = ''): HTMLElement => f.num(label, shown, p[key], range, (x) => host.put({ [key]: x }), holder, key);
    const own = (key: keyof typeof LABEL, shown: string, range: Parameters<typeof f.num>[3]): HTMLElement => num(key, LABEL[key], shown, range);
    const byNumber = !['siemens', 'heidenhain', 'grbl'].includes(host.dialect());
    const pick = (key: string, label: string, value: string, options: readonly (readonly [string, string])[], put: (v: string) => void): HTMLElement => f.field(label, f.pick(label, value, options, (v) => {
      put(v);
      host.changed();
    }, key));
    this.el.append(
      h('p', { class: 'ce-note' }, '연 3D 모형을 피해 소재를 층마다 걷어 냅니다. 모형은 그대로 두고 남길 살까지만 깎습니다. 둥근 면과 기운 벽에 남는 계단은 「3D 모형의 다듬기」를 뒤에 더해 깎습니다.'),
      f.row(
        '공구',
        h('span', {}, '공구'),
        ...(host.dialect() === 'grbl' ? [] : [f.text(byNumber ? '공구 번호' : '공구 번호나 이름', byNumber ? '공구 번호' : '공구 번호나 이름', p.call, (call) => host.put({ call }), '', 'call')]),
        ...(byNumber ? [num('h', '길이 보정 번호(H)', '길이 보정 번호(H)', COUNT, '공구 번호')] : []),
        own('dia', l('지름'), SIZE),
        own('nose', l('귀의 둥근 반지름(평 엔드밀이면 0)'), MONEY),
        own('spin', '회전수', COUNT),
        own('feed', `깎는 이송(${u}/min)`, SIZE),
        own('plunge', `내려가는 이송(${u}/min)`, SIZE),
      ),
      f.row('깊이', h('span', {}, '깊이'), own('floor', '바닥 Z(공구 끝이 갈 가장 낮은 데)', ANY), num('top', '깎기 시작하는 윗면 Z', '깎기 시작하는 윗면 Z', ANY, '지금 높이'), own('down', l('한 번에 내려가는 깊이'), SIZE), own('side', l('옆으로 먹는 폭'), SIZE), own('leave', l('벽에 남길 살'), MONEY), own('under', l('바닥에 남길 살'), MONEY)),
      f.row('깎는 법', h('span', {}, '깎는 법'), pick('along', '줄의 방향', p.along, [['x', 'X와 나란히'], ['y', 'Y와 나란히']], (v) => host.put({ along: v as SolidPick['along'] })), pick('way', '벽을 도는 쪽', p.way, [['climb', '하향'], ['up', '상향']], (v) => host.put({ way: v as SolidPick['way'] })), own('angle', '비스듬히 내려가는 각(도)', SIZE)),
    );
  }
}
/** 넣지 않은 값들 */
export function solidLacks(host: SolidHost): string[] {
  const p = host.pick();
  return [...(host.dialect() === 'grbl' || p.call.trim() ? [] : ['공구 번호']), ...(Object.keys(LABEL) as (keyof typeof LABEL)[]).flatMap((k) => (p[k] === null ? [LABEL[k]] : []))];
}
/** 셈에 넘길 가공(빈 칸이 없을 때만) */
export function solidPart(host: SolidHost, seat: NonNullable<ReturnType<ModelPanel['seat']>>, callOf: (t: string) => string): CraftPart {
  const p = host.pick();
  const named = ['siemens', 'heidenhain', 'grbl'].includes(host.dialect());
  return {
    kind: 'solid', tool: { call: callOf(p.call), h: named ? null : p.h, dia: p.dia!, spin: p.spin!, feed: p.feed!, plunge: p.plunge!, ...(p.nose ? { nose: p.nose } : {}) },
    top: p.top, floor: p.floor!, down: p.down!, side: p.side!, leave: p.leave!, under: p.under!, way: p.way, enter: 'ramp', angle: Math.min(80, p.angle!), cycle: 'drill',
    x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0,
    solid: { along: p.along, name: seat.name, min: seat.min, max: seat.max, from: seat.from },
  };
}

// ───────────────────────── 답 ─────────────────────────

/** 나간 쪽: 왼쪽 · 오른쪽 · 앞 · 뒤 · 아래 · 위 */
const OUT: readonly ((by: string) => string)[] = [(v) => `모형이 소재의 왼쪽으로 ${v} 나갑니다.`, (v) => `모형이 소재의 오른쪽으로 ${v} 나갑니다.`, (v) => `모형이 소재의 앞으로 ${v} 나갑니다.`, (v) => `모형이 소재의 뒤로 ${v} 나갑니다.`, (v) => `모형이 소재의 바닥 아래로 ${v} 나갑니다.`, (v) => `모형이 소재의 윗면 위로 ${v} 나갑니다.`];
export const SOLID_REASON: Record<Exclude<SolidReason, ScanReason>, (v: readonly string[]) => string> = {
  nose: ([a, b]) => `귀의 둥근 반지름(${a})이 공구의 반지름(${b})보다 큽니다.`,
  'solid-out': ([k, by]) => OUT[Number(k)]!(by!),
  'solid-miss': () => '깎을 것이 없습니다: 넣은 바닥까지 공구가 내려갈 자리가 없습니다. 공구의 지름과 남길 살, 바닥 Z를 확인하십시오.',
  'solid-cusp': ([a, b]) => `귀가 둥근 공구는 줄과 줄 사이에 높이 ${a}의 골을 남기는데, 한 번에 내려가는 깊이(${b})에 가까워 다음 층이 너무 깊이 먹습니다. 옆으로 먹는 폭을 줄이십시오.`,
  'solid-mix': () => '3D 모형을 깎는 글에는 황삭 하나와 다듬기, 윗면 깎기만 함께 넣을 수 있습니다. 다른 가공은 따로 지으십시오.',
};
/** 지은 글이 모형을 파먹을 때의 까닭 */
export const solidFault = (s: SolidBad, len: (v: number) => string): string => s.fault === 'keep' ? `지은 글을 다시 읽으니 X${len(s.x)} Y${len(s.y)} Z${len(s.z)}에서 면에 남길 살보다 ${len(s.deep)} 얇게 깎습니다.` : `지은 글을 다시 읽으니 X${len(s.x)} Y${len(s.y)} Z${len(s.z)}에서 모형을 ${len(s.deep)} 파먹습니다.`;
/** 알아 둘 것들 */
export function solidNotes(n: string, job: CraftJob, p: CraftPart, rest: SolidRest | null, len: (v: number) => string): string[] {
  const made = p.solid!.made as SolidMade;
  const low = made.levels[made.levels.length - 1]!;
  const mm = job.mm ?? 1;
  return [
    `${n}번 가공은 모형의 벽에 ${len(p.leave)}, 바닥에 ${len(p.under)}을(를) 남깁니다.`,
    ...(rest ? [`${n}번 가공의 층 사이에는 계단으로 살이 남습니다. 표에 없는 데에서 가장 두꺼운 살은 다시 읽어 재니 ${len(rest.most)}입니다. 뒤에 「3D 모형의 다듬기」를 더하면 볼이나 코너 R로 마저 깎습니다.`] : []),
    `${n}번 가공은 ${fmtInt(made.levels.length)}층으로 깎습니다. 모형의 평평한 높이마다 층을 하나씩 더했습니다.`,
    ...(made.cusp > 0.001 / mm ? [`${n}번 가공의 공구는 귀가 둥글어 줄과 줄 사이에 높이 ${len(made.cusp)}의 골을 남깁니다. 다음 층이 넣은 깊이보다 깊이 먹지 않게 층을 그만큼 얕게 나눴습니다.`] : []),
    `${n}번 가공에서 소재의 안으로 처음 들어가는 줄과 벽 사이의 좁은 데에서는 공구의 온 폭을 먹습니다.`,
    ...(low > p.floor + 0.002 / mm ? [`${n}번 가공은 넣은 바닥 Z${len(p.floor)}까지 내려갈 자리가 없어 Z${len(low)}까지만 깎습니다.`] : []),
    ...(low <= job.stock.bottom + 0.002 / mm ? [`${n}번 가공은 모형의 둘레를 소재의 바닥까지 걷어 냅니다. 물고 있는 데가 남는지 확인하십시오.`] : []),
  ];
}
/** 모형에서 알아 둘 것들(황삭과 다듬기에 함께) */
export function modelNotes(p: CraftPart, facts: SolidFacts | null, scale: number, len: (v: number) => string): string[] {
  const at = (q: { x: number; y: number; z: number }): string => `X${len(q.x)} Y${len(q.y)} Z${len(q.z)}`;
  return [
    ...(facts?.under ? [`모형에 위에서 보이지 않는 밑이 있습니다(가장 높은 데는 ${at(seated(facts.under, p, scale))}). 공구는 그 위에서 그치고, 밑의 살은 그대로 남습니다.`] : []),
    ...(facts?.bend ? [`모형의 굽은 면은 삼각형으로 나뉘어 있습니다. 가장 큰 꺾임은 ${fmtNum(facts.bend.angle, 1)}도이고, 원래가 둥근 면이면 삼각형은 거기서 ${len(facts.bend.off * scale)}까지 벗어나 있습니다. 앱은 삼각형을 기준으로 깎고 견줬습니다.`] : []),
  ];
}
/** 모형을 돌린 좌표(파일의 수)에서 잰 자리를 작업 좌표로 */
const seated = (q: { x: number; y: number; z: number }, p: CraftPart, scale: number): { x: number; y: number; z: number } => ((d) => ({ x: q.x * scale + d.min[0]! - d.from![0]! * scale, y: q.y * scale + d.min[1]! - d.from![1]! * scale, z: q.z * scale + d.min[2]! - d.from![2]! * scale }))((p.solid ?? p.scan)!);

const SHOWN = 12;
/** 공구가 들어가지 못해 두껍게 남는 데의 표와, 위에서 본 그림 */
export function solidAnswer(job: CraftJob, p: CraftPart, rest: SolidRest, u: string, len: (v: number) => string): HTMLElement[] {
  const { dead } = p.solid!.made as SolidMade;
  const cell = (t: string): HTMLElement => h('td', { class: 'num', translate: 'no' }, t);
  const head = (t: string): HTMLElement => h('th', { class: 'num', scope: 'col' }, t);
  /** 내려갈 데가 없어 비운 데의 곁인가 */
  const stuck = (x: number, y: number): boolean => dead.some((d) => Math.hypot(d.x - x, d.y - y) < p.tool.dia + d.long / 2);
  const rows = rest.left.slice(0, SHOWN);
  return [
    ...(rest.left.length
      ? [
          h('p', { class: 'ud-error' }, h('b', {}, `공구가 들어가지 못해 층의 계단보다 두껍게 남는 데가 ${fmtInt(rest.left.length)}곳 있습니다.`)),
          h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '두껍게 남는 데' }, h('thead', {}, h('tr', {}, head('번호'), head('X'), head('Y'), head(`가장 두꺼운 살(${u})`), head(`위에서 잰 높이(${u})`), h('th', { scope: 'col' }, '까닭'))), h('tbody', {}, ...rows.map((l, k) => h('tr', {}, cell(fmtInt(k + 1)), cell(len(l.x)), cell(len(l.y)), cell(len(l.thick)), cell(len(l.high)), h('td', {}, stuck(l.x, l.y) ? '비스듬히 내려갈 자리가 없음' : '공구보다 좁음')))))),
          ...(rest.left.length > SHOWN ? [h('p', { class: 'ce-note' }, `두꺼운 것부터 ${fmtInt(SHOWN)}곳만 보였습니다. 나머지는 이보다 얇습니다.`)] : []),
        ]
      : [h('p', { class: 'ce-note' }, '공구가 들어가지 못해 층의 계단보다 두껍게 남는 데는 없습니다.')]),
    picture(job, rest.paint, rows, LOOKS, ORDER),
  ];
}
const LOOKS = ['넣은 대로', '층의 계단', '두껍게 남음', '모형의 밖(바닥까지 걷음)'] as const;
const WIDE = 150;
/** 남은 살을 칠한 그림: 줄마다 같은 빛깔끼리 이은 네모. looks = 마디의 값마다의 이름, order = 값마다의 나쁜 차례 */
export function picture(job: CraftJob, { nx, ny, look }: SolidRest['paint'], left: readonly Pick<SolidLeft, 'x' | 'y'>[], looks: readonly string[], order: readonly number[]): HTMLElement {
  const s = stockShape(job);
  const [w, d] = [2 * s.hx, 2 * s.hy];
  const long = Math.max(w, d);
  const [cols, rows] = [Math.max(1, Math.round((WIDE * w) / long)), Math.max(1, Math.round((WIDE * d) / long))];
  const at = (i: number, j: number): number => {
    // 그 칸에 든 마디 가운데 가장 나쁜 것을 보인다
    let worst = 0;
    const [i0, i1, j0, j1] = [Math.floor((i * nx) / cols), Math.max(Math.floor((i * nx) / cols) + 1, Math.floor(((i + 1) * nx) / cols)), Math.floor((j * ny) / rows), Math.max(Math.floor((j * ny) / rows) + 1, Math.floor(((j + 1) * ny) / rows))];
    for (let b = j0; b < Math.min(ny, j1); b++) for (let a = i0; a < Math.min(nx, i1); a++) worst = Math.max(worst, order[look[b * nx + a]!]!);
    return order.indexOf(worst);
  };
  const paths = looks.map(() => '');
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; ) {
      const v = at(i, j);
      let to = i + 1;
      while (to < cols && at(to, j) === v) to++;
      paths[v] += `M${i} ${rows - j - 1}h${to - i}v1h${i - to}z`;
      i = to;
    }
  const svg = <K extends keyof SVGElementTagNameMap>(tag: K, a: Record<string, string | number>, ...c: (SVGElement | string)[]): SVGElementTagNameMap[K] => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, q] of Object.entries(a)) el.setAttribute(k, String(q));
    el.append(...c);
    return el;
  };
  const size = Math.max(cols, rows) * 0.05;
  return h(
    'figure',
    { class: 'rm-plan cs-plan', 'aria-label': '위에서 본 남은 살' },
    svg('svg', { viewBox: `0 0 ${cols} ${rows}`, 'aria-hidden': 'true' }, ...paths.flatMap((p, k) => (p ? [svg('path', { d: p, class: `cs-${k}` })] : [])), svg('g', { translate: 'no' }, ...left.map((l, k) => svg('text', { x: (((l.x - s.x + s.hx) / w) * cols).toFixed(1), y: (rows - ((l.y - s.y + s.hy) / d) * rows + size * 0.35).toFixed(1), 'font-size': size.toFixed(1), 'text-anchor': 'middle', class: 'rm-no' }, fmtInt(k + 1))))),
    h('figcaption', { class: 'ce-note' }, h('span', {}, '위에서 본, 다 깎은 뒤에 남은 살입니다. 수는 표의 번호입니다.'), ' ', ...looks.flatMap((t, k) => (paths[k] ? [h('span', { class: 'cs-key' }, h('span', { class: `cs-box cs-${k}`, 'aria-hidden': 'true' }), h('span', {}, t)), ' '] : []))),
  );
}
/** 나쁜 차례: 모형의 밖 0, 넣은 대로 1, 계단 2, 두껍게 3 */
const ORDER = [1, 2, 3, 0];
