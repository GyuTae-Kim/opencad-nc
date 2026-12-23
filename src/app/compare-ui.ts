/**
 * 575차: 연 문서를 다른 프로그램 하나와 공구가 지나는 길로 견주는 「견주기」 탭 — 정보 탭의 버튼을 누를 때 받는 조각(첫 화면 JS 밖, panel-info.ts compareGroup).
 *
 * - 견줄 파일은 문서와 같은 읽기 설정으로 새 해석 워커에서 읽고(문서의 워커·장면은 건드리지 않는다), 읽은 뒤 워커를 끝낸다. 견주기는 src/compare.ts의
 *   제너레이터를 12 ms씩 나눠 돌린다(화면이 멈추지 않게 — 파일 크기로 거절하지 않는다)
 * - 3D 보기: 문서의 공구 경로는 옅게, 빠진 길(연 문서에만)은 굵은 주황 점선, 더해진 길(견준 파일에만)은 굵은 파란 실선 — 색을 못 갈라도 선 꼴로 갈린다.
 *   급속은 같은 꼴의 가는 선. 장면은 app.ts applyDoc이 NcDoc.compare.overlay로 덧그리고, 끄면 문서 장면을 그대로 다시 올린다
 * - 차이는 이어진 자리마다 하나(「곳」) — 앞뒤로 오가면 그 자리를 강조하고 그리로 카메라를 옮기고, 두 프로그램의 그 줄들을 함께 보인다
 * - 578차: 파일을 여럿 고르면 한 작업으로 이어(job.ts) 연 작업과 통째로 견준다 — 파일마다의 차이, 찾지 못한 부프로그램을 먼저 말한다
 * - 580차: 독립한 프로그램이 여럿이면(폴더째) 이름이 같은 짝마다 견줘 다른 것만 추린다 — 묶음 화면은 compare-set.ts(판재 여러 장과 함께 쓴다)
 * - 577차: 읽기·덧그림·오가기·탭의 틀은 CompareBase — 판재 가공(MPR·PGI·XML)끼리는 compare-panel.ts가 같은 틀로 가공을 하나하나 짝지어 견준다
 */
import type { CameraState, LineSet3d, Pick3d, Rgba, Scene3d } from 'opencad-viewer3d';
import { fitCamera } from 'opencad-viewer3d/camera';
import { DIFF_COMP, DIFF_COOLANT, DIFF_FEED, DIFF_LENGTH, DIFF_SPINDLE, DIFF_TURN, DIFF_WCS, CHANGED, MOVED, ONLY, PLACE_ROW, WHY_CARRY, WHY_MODE, WHY_START, comparePaths, plainLine, stepLine, turnText, unreadLines, whyMoved, type MoveValues, type PathCompare, type Steps } from '../compare';
import { splitNcJob } from '../job';
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_COOLANT, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, FLAG_TOOL_LENGTH, MODAL_INC, MODAL_PLANE, NC_DIALECT_NAMES, type NcTool } from '../model';
import { looseOf, strayOf, type LoosePair } from '../moved';
import { nameKey, pairNames } from '../pairing';
import { sourceLine } from '../text';
import { formatDuration } from '../view/playback';
import { ParseWorkerClient } from './client';
import { CHAIN_NOTE, openSet, setActions, type FileSet, type SetFile, type SetKind, type SetSide } from './compare-set';
import { docLate } from './core';
import { jobLineOf, lineLabel, pathOrigin, toolLabel, unitLabel, type NcDoc } from './doc';
import { fileSpan, h, mixSpan, toast } from './dom';
import { fileList, fileText, joinMixed, mix, type Mixed } from './filetext';
import { fmtFeed, fmtInt, fmtNum } from './format';
import { icon } from './icons';
import { group, pickCompareFile, row, type InfoPanel } from './panel-info';
import { errorParts, type NcJobInfo, type NcOpenOptions, type NcPayload, type ParseResult } from './protocol';
import { settingsOpenOptions } from './settings';
import { ShapeView } from './shape-ui';

/** 묶음 이름(정보 탭 「묶음(켜고 끄기)」에도 나온다)과 색(주황 ↔ 파랑 — 적록 색각에도 갈린다) */
export const GONE_GROUP = '빠진 길(연 문서에만)';
export const NEW_GROUP = '더해진 길(견준 파일에만)';
const GONE: Rgba = [0.92, 0.4, 0.02, 1];
const FRESH: Rgba = [0.08, 0.45, 0.95, 1];
/** 문서 경로를 옅게 */
const FADE = 0.28;
/** 메인 스레드를 한 번에 쥐는 시간(ms) */
const SLICE = 12;

const css = (c: Rgba): string => `rgb(${c.slice(0, 3).map((v) => Math.round(v * 255)).join(' ')})`;

/** 제너레이터를 SLICE씩 나눠 끝까지. alive가 거짓이면 그만두고 null */
export async function sliced<T>(g: Generator<void, T>, alive: () => boolean): Promise<T | null> {
  for (;;) {
    const end = performance.now() + SLICE;
    do {
      const r = g.next();
      if (r.done) return r.value;
    } while (performance.now() < end);
    await new Promise((r) => setTimeout(r));
    if (!alive()) return null;
  }
}

/** 글에 회전축 낱말(A90 · C#1 · IA+90)이나 공구 방향 벡터(A3= · TX+0.1)가 있을 만한가 — 있으면 연 문서도 각을 적으며 한 번 더 읽는다 */
function* mayTurn(bytes: Uint8Array): Generator<void, boolean> {
  for (let i = 0; i + 1 < bytes.length; i++) {
    if (!(i % (1 << 20))) yield;
    const c = bytes[i]! | 32;
    let k = i + 1;
    if (c === 116 && (bytes[k]! | 32) >= 120 && (bytes[k]! | 32) <= 122) k++;
    else if (c < 97 || c > 99) continue;
    while (bytes[k] === 32) k++;
    const v = bytes[k]!;
    // 숫자 + - . = # [ Q
    if ((v >= 48 && v <= 57) || v === 43 || v === 45 || v === 46 || v === 61 || v === 35 || v === 91 || (v | 32) === 113) return true;
  }
  return false;
}

/** 덧그릴 선분: 빠진 길·더해진 길 × 절삭·급속(판재는 급속 없음), 선분마다 자리 번호 */
export interface Part {
  pos: Float32Array;
  place: Int32Array;
  box: number[];
}

function* overlayParts(c: PathCompare, nc: [NcPayload, NcPayload], scale: number, origin: readonly number[]): Generator<void, Part[]> {
  const make = (): { chunks: Float32Array[]; out: number[]; place: number[]; box: number[]; n: number } => ({ chunks: [], out: [], place: [], box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], n: 0 });
  const parts = [make(), make(), make(), make()];
  const flush = (p: (typeof parts)[0]): void => {
    p.chunks.push(Float32Array.from(p.out));
    p.n += p.out.length;
    p.out.length = 0;
  };
  let done = 0;
  for (let k = 0; k < c.count; k++) {
    const r = k * PLACE_ROW;
    if (c.places[r] !== ONLY) continue;
    for (const side of [0, 1] as const) {
      const s = side ? c.b : c.a;
      const st = side ? c.stateB : c.stateA;
      for (let i = c.places[r + 1 + side * 2]!; i < c.places[r + 2 + side * 2]!; i++) {
        if (st[i] !== ONLY) continue;
        const p = parts[side * 2 + (s.cut[i] ? 0 : 1)]!;
        const from = p.out.length;
        stepLine(s, i, p.out, scale, origin);
        for (let q = from; q < p.out.length; q += 6) p.place.push(k);
        // 기계 원점 쪽 추정 이동은 화면 맞춤에 넣지 않는다(문서 장면과 같게)
        if (!(nc[side].moves.flags[s.first[i]!]! & FLAG_MACHINE_EST))
          for (let q = from; q < p.out.length; q++) {
            const v = p.out[q]! + origin[(q - from) % 3]!;
            const a = (q - from) % 3;
            if (v < p.box[a]!) p.box[a] = v;
            if (v > p.box[a + 3]!) p.box[a + 3] = v;
          }
        if (!(++done % 4096)) {
          parts.forEach(flush);
          yield;
        }
      }
    }
  }
  return parts.map((p) => {
    flush(p);
    const pos = new Float32Array(p.n);
    let o = 0;
    for (const q of p.chunks) {
      pos.set(q, o);
      o += q.length;
    }
    return { pos, place: Int32Array.from(p.place), box: p.box };
  });
}

const GAPS = '견주지 못한 부분';
/** 가공 시간과 주축에 대한 알림 */
const TIME_NOTE = /시간 계산에서 뺌$|주축이 멈춘 채|rpm으로 자름$|S를 회전수로 봄$/;

/** 고른 파일의 이름과 바이트 */
interface PickedFile {
  name: string;
  bytes: ArrayBuffer;
}

/** 파일마다 걸음 수와 판정마다의 걸음 수(ONLY·MOVED·CHANGED 자리). 이은 작업의 줄은 파일 차례라 앞 걸음의 파일 안이면 다시 찾지 않는다 */
function* tally(s: Steps, state: Uint8Array, line: ArrayLike<number>, job: NcJobInfo | null): Generator<void, number[][]> {
  const out = Array.from({ length: job?.files.length ?? 1 }, () => [0, 0, 0, 0]);
  const st = out.length > 1 && job!.starts.length ? job!.starts : [0];
  let f = 0;
  for (let i = 0; i < s.n; i++) {
    if (!(i % 65536)) yield;
    const l = line[s.first[i]!]!;
    if (l < st[f]! || l >= (st[f + 1] ?? Infinity)) f = jobLineOf(job, l)?.index ?? 0;
    out[f]![0]!++;
    if (state[i]) out[f]![state[i]!]!++;
  }
  return out;
}

/** 읽은 견준 파일과 그 워커(연 문서를 한 번 더 읽을 때도 쓴다) */
export interface CompareRead {
  res: ParseResult;
  /** 연 문서와 같은 읽기 설정 */
  options: NcOpenOptions;
  /** 같은 설정으로 바이트를 읽는다(그만두었으면 null) */
  open(name: string, data: ArrayBuffer, options: NcOpenOptions): Promise<ParseResult | null>;
  /** 다 읽었으면 워커를 끝낸다 */
  close(): void;
  alive(): boolean;
}

/** 견주기 하나(NcDoc.compare)의 틀 */
export abstract class CompareBase {
  private client: ParseWorkerClient | null = null;
  private run = 0;
  /** 진행 글(다 됐거나 실패면 null) */
  private busy: string | null = null;
  private error: Mixed | null = null;
  protected lines: LineSet3d[] = [];
  /** 덧그린 선 꾸러미 이름 → 선분마다의 자리 번호 */
  private readonly places = new Map<string, Int32Array>();
  private box: number[] = [];
  /** 지금 자리(−1 = 아직) */
  at = -1;
  /** 590차: 깎은 모양 견주기(결과가 있을 때) */
  protected shape: ShapeView | null = null;
  /** 자리를 오가기 전 화면과 마지막으로 옮겨 놓은 카메라(끌 때 되돌린다) */
  private before: CameraState | null = null;
  private gone: CameraState | null = null;

  constructor(
    protected readonly p: InfoPanel,
    protected readonly d: NcDoc,
    protected readonly files: readonly SetFile[],
    /** 여러 짝 가운데 하나를 보는 중이면 그 묶음(compare-set.ts) */
    protected readonly set: FileSet | null = null,
  ) {
    this.title = files[0]!.name;
  }

  /** 견준 파일의 이름(여러 파일을 이은 작업이면 주 프로그램) */
  protected title: string;
  /** 견준 쪽이 여러 파일 작업이면 그 파일들(줄 이름을 그 파일의 줄로) */
  protected otherJob: NcJobInfo | null = null;
  /** 고른 파일에서 읽을 첫 파일과 함께 이을 파일들, 주 프로그램 */
  protected pack(read: PickedFile[]): { files: PickedFile[]; jobMain?: string } {
    return { files: read.slice(0, 1) };
  }

  /** 견줄 파일을 읽을 때 더할 설정 */
  protected abstract readonly extra: NcOpenOptions;
  /** 덧그림 묶음 이름(연 문서에만·견준 파일에만) */
  protected abstract readonly groups: readonly [string, string];
  /** 견준다: 결과를 두고 덧그릴 선분과 기준점을 준다. 그만두었으면 null */
  protected abstract work(r: CompareRead): Promise<[Part[], readonly number[]] | null>;
  /** 결과를 놓는다 */
  protected abstract reset(): void;
  /** 차이 수(결과가 없으면 −1) */
  protected abstract get count(): number;
  protected abstract summary(): Mixed;
  /** 자리 k의 줄을 고른다(코드 탭·상태 막대) */
  protected abstract select(k: number): void;
  /** 고른 것을 지운다 */
  protected abstract clear(): void;
  /** 연 문서의 줄이 든 첫 자리(없으면 −1) */
  protected placeAt(_line: number, _side: 0 | 1): number {
    return -1;
  }
  /** 자리 k의 강조 선분 */
  protected abstract segments(k: number, origin: readonly number[]): number[];
  /** 옅게 할 문서 장면 */
  protected abstract fade(s: Scene3d): Scene3d;
  /** 「견주기」 묶음의 버튼 줄에 더할 것 */
  protected actions(): HTMLElement[] {
    return this.set ? setActions(this.p, this.d, this.set, this.files[0]!) : [];
  }
  /** 「견주기」 묶음의 수 줄 */
  protected abstract counts(): (HTMLElement | null)[];
  protected abstract gaps(): HTMLElement[];
  /** 590차: 깎은 모양에 닿는 것을 견주지 못했나 */
  protected blind(): boolean {
    return this.gaps().length > 0;
  }
  /** 차이 목록 앞·뒤의 묶음 */
  protected abstract more(body: HTMLElement, after: boolean): void;
  protected abstract placeLine(k: number): Mixed;
  abstract placeText(k: number): Mixed;
  /** 지금 자리 아래에 보일 것(두 파일의 줄 등) */
  protected abstract here(k: number): (HTMLElement | null)[];
  /** 견준 파일(1)·연 문서(0)의 줄 글 */
  protected abstract source(side: 0 | 1, line: number): string;

  private alive(run: number): boolean {
    return this.run === run && this.d.compare === this && this.p.doc === this.d;
  }

  /** 읽고 견준다(문서를 다시 읽으면 새 설정으로 또 — doc-late.ts replaceResult) */
  async start(): Promise<void> {
    this.drop();
    const run = this.run;
    const { d, p } = this;
    this.busy = '여는 중';
    try {
      const read: PickedFile[] = [];
      for (const f of this.files) {
        // 읽지 못하면 그 파일의 이름으로 알린다
        this.title = f.name;
        read.push({ name: f.name, bytes: await f.arrayBuffer() });
        if (!this.alive(run)) return;
      }
      const { files, jobMain } = this.pack(read);
      const [head, ...more] = files;
      this.title = jobMain ?? head!.name;
      const client = (this.client = new ParseWorkerClient());
      const { comp: _c, jobMain: _j, ...opts } = d.ncOptions;
      const options = { ...opts, ...settingsOpenOptions(p.host.settings), ...this.extra };
      const alive = (): boolean => this.alive(run);
      const open = async (name: string, bytes: ArrayBuffer, o: NcOpenOptions, rest: PickedFile[] = []): Promise<ParseResult | null> => {
        const got = await client.open(name, bytes, o, (_, stage) => this.say(run, stage), rest);
        if (alive()) return got;
        client.dispose();
        return null;
      };
      const res = await open(head!.name, head!.bytes, { ...options, ...(jobMain ? { jobMain } : {}) }, more);
      if (!res) return;
      const close = (): void => {
        client.dispose();
        this.client = null;
      };
      const done = await this.judge({ res, options, open, close, alive });
      if (!done || !alive()) return;
      this.busy = null;
      this.fill(...done);
      const v = p.host.viewer;
      const shape = (this.shape = new ShapeView(p, d, { nc: res.nc ?? null, mpr: res.mpr ?? null, scene: res.scene }, {
        gaps: () => this.blind(),
        show: (seg, origin, fly) => {
          this.at = -1;
          this.light(seg, origin, fly);
          this.paint();
        },
        redraw: () => v && p.host.applyDoc?.(d, v.getCamera()),
      }));
      if (v) p.host.applyDoc?.(d, v.getCamera());
      if (d.panelTab === 'cmp') p.render();
      else toast([mixSpan(this.summary())], 'info', 6000, { label: '견주기', run: () => this.open() }, true);
      shape.start();
      // 587차: 옮긴 가공의 줄을 눌러 열었으면 그 자리부터
      const seek = this.set?.seek;
      if (!seek) return;
      delete this.set!.seek;
      const at = this.placeAt(...seek);
      if (at >= 0) this.go(at);
    } catch (e) {
      if (!this.alive(run)) return;
      this.drop();
      this.error = mix`${fileText(this.title)}: ${errorParts(e, true, true)}`;
      if (d.panelTab === 'cmp') p.render();
      else toast([mixSpan(this.error, undefined, true)], 'error', 8000, undefined, true);
    }
  }

  private judge(r: CompareRead): Promise<[Part[], readonly number[]] | null> {
    this.otherJob = r.res.job ?? null;
    this.title = r.res.job?.main ?? this.title;
    return this.work(r);
  }

  // ── 588차: 화면 없이 견주고, 탭에 보이는 것을 그대로 종이·표에(여러 짝을 한꺼번에 — set-sheet.ts) ──

  /** 이미 읽은 두 결과를 견준다(own = 문서를 extra까지 넣어 읽은 것). 그만두었으면 거짓 */
  async settle(own: ParseResult, res: ParseResult, options: NcOpenOptions, alive: () => boolean): Promise<boolean> {
    return !!(await this.judge({ res, options, open: async () => own, close: () => {}, alive }));
  }
  get doc(): NcDoc {
    return this.d;
  }
  /** 차이마다의 글(목록의 줄 이름 · 설명) */
  *each(): Generator<void, Mixed[]> {
    const out: Mixed[] = [];
    for (let k = 0; k < this.count; k++) {
      out.push(joinMixed([this.placeLine(k), this.placeText(k)]));
      if (!(k % 256)) yield;
    }
    return out;
  }
  /** 탭의 글에서 버튼과 고른 자리의 줄을 뺀 것. 차이는 처음 most곳까지 적고 rest(남은 수)를 잇는다 */
  printed(most: number, rest: (n: number) => HTMLElement): HTMLElement[] {
    const body = h('div');
    body.append(group('견주기', ...this.pairRows(), h('p', { class: 'hint' }, mixSpan(this.summary())), ...this.counts()));
    const gaps = this.gaps();
    if (gaps.length) body.append(group(GAPS, ...gaps));
    this.more(body, false);
    if (this.count) {
      const list = h('ol');
      for (let k = 0; k < Math.min(most, this.count); k++) list.append(h('li', {}, mixSpan(this.placeLine(k), 'ln'), ' ', mixSpan(this.placeText(k), 'msg')));
      body.append(group('차이', list, this.count > most ? rest(this.count - most) : null));
    }
    this.more(body, true);
    return [...body.children] as HTMLElement[];
  }
  private pairRows(): HTMLElement[] {
    return [row('연 문서', this.d.name, true), row('견준 파일', this.title, true)];
  }

  private fill(parts: Part[], origin: readonly number[]): void {
    this.lines = [];
    this.places.clear();
    this.box = [];
    parts.forEach((q, k) => {
      if (!q.pos.length) return;
      const fresh = k > 1;
      const cut = !(k % 2);
      const name = this.groups[fresh ? 1 : 0];
      const box = q.box[0]! <= q.box[3]! ? { min: q.box.slice(0, 3) as [number, number, number], max: q.box.slice(3) as [number, number, number] } : null;
      const id = `cmp-${fresh ? 'new' : 'old'}-${cut ? 'cut' : 'rapid'}`;
      this.lines.push({
        id,
        name,
        group: name,
        positions: q.pos,
        color: fresh ? FRESH : GONE,
        dashed: !fresh,
        width: cut ? 4 : 2,
        ...(origin.some((v) => v) ? { origin: [...origin] as [number, number, number] } : {}),
        ...(box ? { fitBox: box } : { fit: false }),
      });
      this.places.set(id, q.place);
      if (box) this.box = this.box.length ? this.box.map((v, a) => (a < 3 ? Math.min(v, q.box[a]!) : Math.max(v, q.box[a]!))) : q.box;
    });
  }

  /** 도는 일을 멈추고 결과를 놓는다(문서가 바뀔 때 app.ts setDoc도) */
  drop(): void {
    this.run++;
    this.client?.dispose();
    this.client = null;
    this.busy = this.error = null;
    this.otherJob = null;
    this.reset();
    this.shape?.drop();
    this.shape = null;
    this.lines = [];
    this.places.clear();
    this.at = -1;
    delete this.d.shown?.cmp;
  }

  /** 끈다: 문서 장면 그대로(자리를 오가며 옮긴 카메라도 — 그 뒤 사용자가 돌리지 않았으면) */
  stop(): void {
    const { d, p } = this;
    const v = p.host.viewer;
    const cam = v?.getCamera() ?? null;
    const back = this.before && this.gone && cam && same(cam, this.gone) ? this.before : cam;
    const walked = this.at >= 0 || (this.shape?.at ?? -1) >= 0;
    this.drop();
    delete d.compare;
    for (const g of this.groups) d.hiddenGroups.delete(g);
    if (d.panelTab === 'cmp') d.panelTab = 'info';
    if (walked) this.clear();
    if (v) p.host.applyDoc?.(d, back);
    p.render();
  }

  private say(run: number, text: string): void {
    if (!this.alive(run)) return this.client?.dispose();
    this.stage(text);
  }

  /** 진행 글 */
  protected stage(text: string): void {
    this.busy = text;
    const el = this.d.panelTab === 'cmp' && this.p.body.querySelector('#cmp-status');
    if (el) el.textContent = text;
  }

  private open(): void {
    this.d.panelTab = 'cmp';
    this.p.host.togglePanel(true);
    this.p.render();
  }

  // ───────────────────────── 3D 보기 ─────────────────────────

  /** 문서 장면에 두 길을 덧그린다(결과가 없으면 그대로) */
  overlay(s: Scene3d): Scene3d {
    if (this.count < 0) return s;
    if (this.shape?.painted) return this.shape.paint(s);
    const b = s.bounds;
    const q = this.box;
    const f = this.fade(s);
    return {
      ...f,
      lines: [...f.lines, ...this.lines],
      ...(b && q.length ? { bounds: { min: b.min.map((v, a) => Math.min(v, q[a]!)) as typeof b.min, max: b.max.map((v, a) => Math.max(v, q[a + 3]!)) as typeof b.max } } : {}),
    };
  }

  /** 3D에서 누른 것이 덧그린 길이면 그 차이로 */
  pick(p: Pick3d): boolean {
    if (this.shape && p.id.startsWith('shape-')) {
      this.clear();
      this.d.panelTab = 'cmp';
      this.p.render();
      return this.shape.pick(p);
    }
    const k = this.places.get(p.id)?.[p.raw ?? -1];
    if (k === undefined) return false;
    this.d.panelTab = 'cmp';
    this.p.render();
    this.go(k, false);
    return true;
  }

  /** 자리 k로: 그 자리의 길을 강조하고(양쪽 모두), 줄을 고르고, 카메라를 옮긴다 */
  go(k: number, fly = true): void {
    const { d, p } = this;
    if (this.count < 1) return;
    this.at = k = (k + this.count) % this.count;
    // 칠한 소재는 길을 가린다
    this.shape?.leave();
    this.select(k);
    const origin = this.lines[0]?.origin ?? pathOrigin(d.scene) ?? [0, 0, 0];
    this.light(this.segments(k, origin), origin, fly);
    this.paint();
    // 양쪽 줄이 시트 밖이면 그 줄이 보이게만 굴린다(보이면 그대로 — 목록을 보던 자리를 지킨다)
    const nav = p.body.querySelector('.cmp-nav');
    if (!nav) return;
    const [n, b] = [nav.getBoundingClientRect(), p.body.getBoundingClientRect()];
    if (n.bottom > b.bottom || n.top < b.top - 5) nav.scrollIntoView({ block: 'start' });
  }

  /** 선분을 강조하고(없으면 지우고) 그리로 카메라를 옮긴다 */
  private light(seg: readonly number[], origin: readonly number[], fly: boolean): void {
    const v = this.p.host.viewer;
    if (!v) return;
    v.setHighlightSegments(seg.length ? Float32Array.from(seg) : null, { width: 12, hidden: 0.2, color: [1, 0.78, 0.1, 0.38], origin: [...origin] as [number, number, number] });
    if (fly && seg.length) this.fly(seg, origin);
  }

  private fly(seg: readonly number[], origin: readonly number[]): void {
    const v = this.p.host.viewer!;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    seg.forEach((x, i) => {
      const a = i % 3;
      lo[a] = Math.min(lo[a]!, x + origin[a]!);
      hi[a] = Math.max(hi[a]!, x + origin[a]!);
    });
    // 아주 작은 차이도 둘레가 보이게(전체의 1/8 밑으로 당기지 않는다)
    const all = v.fitBounds;
    const pad = Math.max(...all.max.map((m, a) => m - all.min[a]!)) / 16;
    const box = { min: lo.map((x, a) => Math.min(x, (x + hi[a]!) / 2 - pad)), max: hi.map((x, a) => Math.max(x, (lo[a]! + x) / 2 + pad)) } as typeof all;
    const cam = v.getCamera();
    this.before ??= cam;
    this.gone = fitCamera(cam, box, v.canvas.width / v.canvas.height);
    void v.flyTo(this.gone);
  }

  // ───────────────────────── 탭 ─────────────────────────

  render(body: HTMLElement): void {
    const { d, p } = this;
    const other = h('button', { class: 'btn small', type: 'button' }, '다른 파일 고르기');
    other.addEventListener('click', () => pickCompareFile(p, d));
    const off = h('button', { class: 'btn small', type: 'button' }, this.busy ? '그만두기' : '견주기 끄기');
    off.addEventListener('click', () => this.stop());
    const status = h('p', { class: 'hint', id: 'cmp-status', role: this.error ? 'alert' : 'status' }, this.error ? mixSpan(this.error, undefined, true) : this.busy ? this.busy : mixSpan(this.summary()));
    const top = group('견주기', ...this.pairRows(), status);
    if (this.count < 0) {
      top.append(h('div', { class: 'share-actions' }, this.busy ? null : other, ...this.actions(), off));
      body.append(top);
      return;
    }
    for (const el of this.counts()) if (el) top.append(el);
    top.append(h('div', { class: 'share-actions' }, other, ...this.actions(), off));
    body.append(top);
    const gaps = this.gaps();
    if (gaps.length) body.append(group(GAPS, ...gaps));
    if (this.shape) body.append(this.shape.render());
    this.more(body, false);
    if (this.count) {
      const step = (ic: 'stepBack' | 'stepFwd', label: string, by: number): HTMLButtonElement => {
        const b = h('button', { class: 'btn small icon-only walk', type: 'button', title: label, 'aria-label': label, html: icon(ic) });
        b.addEventListener('click', () => this.go(this.at < 0 ? (by > 0 ? 0 : -1) : this.at + by));
        return b;
      };
      const li = (k: number): HTMLElement => {
        const b = h('button', { class: 'warn-item', type: 'button', 'data-place': k }, mixSpan(this.placeLine(k), 'ln'), mixSpan(this.placeText(k), 'msg'));
        b.addEventListener('click', () => this.go(k));
        return h('li', {}, b);
      };
      body.append(
        h('div', { class: 'cmp-nav', role: 'group', 'aria-label': '차이 오가기' }, step('stepBack', '이전 차이', -1), step('stepFwd', '다음 차이', 1), h('span', { id: 'cmp-at', class: 'mono-dim', role: 'status' }), h('div', { id: 'cmp-here' })),
        h('div', { class: 'cmp-list' }, group('차이', ...docLate().moreList(d, 'cmp', h('ul', { class: 'warn-list' }), this.count, 100, li))),
      );
    }
    this.more(body, true);
    this.paint();
  }

  /** 지금 자리만 다시 그린다(목록·초점은 그대로) */
  private paint(): void {
    const body = this.p.body;
    const at = this.d.panelTab === 'cmp' && body.querySelector('#cmp-at');
    const here = body.querySelector('#cmp-here');
    if (!at || !here || this.count < 0) return;
    const k = this.at;
    at.textContent = k < 0 ? `차이 ${fmtInt(this.count)}곳` : `${fmtInt(k + 1)} / ${fmtInt(this.count)}`;
    here.textContent = '';
    for (const el of body.querySelectorAll('[data-place]')) {
      if (Number((el as HTMLElement).dataset.place) === k) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    }
    if (k < 0) return;
    here.append(h('p', { class: 'cmp-what' }, mixSpan(this.placeText(k))));
    for (const el of this.here(k)) if (el) here.append(el);
    body.style.setProperty('--cmp-nav', `${here.parentElement!.offsetHeight + 4}px`);
  }

  /** 한 프로그램의 줄들(처음 4줄과 남은 수) */
  protected lineList(side: 0 | 1, list: readonly number[]): HTMLElement | null {
    if (!list.length) return null;
    const ul = h('ul', { class: 'cmp-lines', 'aria-label': side ? '견준 파일' : '연 문서' });
    for (const l of list.slice(0, 4))
      ul.append(
        h('li', {}, h('span', { class: 'cmp-sign', 'aria-hidden': 'true' }, side ? '+' : '−'), mixSpan(lineLabel(side ? { job: this.otherJob } : this.d, l), 'ln'), ' ', fileSpan(this.source(side, l).trim(), 'tx')),
      );
    if (list.length > 4) ul.append(h('li', { class: 'dim' }, `… 외 ${fmtInt(list.length - 4)}줄`));
    return ul;
  }

  /** 「연 문서에만」·「견준 파일에만」 수 줄(3D 보기와 같은 색·선 꼴 견본) */
  protected legend(side: 0 | 1, n: number, label = this.groups[side]): HTMLElement | null {
    if (!n) return null;
    const r = row(label, fmtInt(n));
    const color = side ? FRESH : GONE;
    r.firstElementChild!.prepend(h('span', { class: 'cmp-key', 'aria-hidden': 'true', style: `border-top: 4px ${side ? 'solid' : 'dashed'} ${css(color)}` }));
    return r;
  }
}

/** 찾지 못한 프로그램 */
const lostOf = (nc: NcPayload): string[] => nc.notices.flatMap((n) => (n.kind === 'missing-program' ? (n.programs ?? []) : []));
/** 한도에서 멈춘 읽기 */
const cutOf = (nc: NcPayload): NcPayload['warnItems'][0] | undefined => nc.warnItems.find((w) => w.text.endsWith('나머지는 읽지 않음'));
/** 그릴 것이 없는 까닭 */
const emptyWhy = (nc: NcPayload): string => (lostOf(nc).length ? '부르는 프로그램을 찾지 못해 그릴 공구 경로가 없습니다. 주 프로그램과 부프로그램을 함께 고르십시오.' : '이 설정으로는 그릴 공구 경로가 없습니다.');
/** 다르거나 다 견주지 못한 결과의 글. 578차: 부프로그램이 없으면 그 길이 통째로 「빠짐」·「더해짐」이 된다 — 수보다 그 사실을 먼저 */
const says = (count: number, lost: number): Mixed => [!count ? '읽은 길은 같습니다. 견주지 못한 부분이 있습니다.' : lost ? `찾지 못한 프로그램이 있어 그 길을 빼고 견줬습니다. 차이 ${fmtInt(count)}곳` : `차이 ${fmtInt(count)}곳`];

/** 공구 경로(G-code·Heidenhain) 견주기 */
export class CompareView extends CompareBase {
  protected readonly extra = { turns: true };
  protected readonly groups = [GONE_GROUP, NEW_GROUP] as const;
  private other: NcPayload | null = null;
  /** 576차: 그리지 않거나 어림한 줄 가운데 한쪽에만 있는 것(연 문서·견준 파일) */
  private unread: [number[], number[]] = [[], []];
  /** 578차: 파일마다의 걸음 수(연 문서·견준 파일 — 어느 쪽이든 여러 파일 작업일 때만)와, 고르지 않아 연 문서의 것으로 읽은 파일 */
  private byFile: [number[][], number[][]] | null = null;
  private borrowed: string[] = [];
  result: PathCompare | null = null;

  protected get count(): number {
    return this.result && this.other && this.d.nc ? this.result.count : -1;
  }

  protected reset(): void {
    this.result = this.other = null;
    this.unread = [[], []];
    this.byFile = null;
  }

  /**
   * 578차: 주 프로그램은 연 문서와 이름이 같은 파일(없으면 다른 파일이 부르지 않는 것 — job.ts). 고른 것이 모두 연 작업의 부프로그램이면 나머지 파일은 연 문서의 것으로 채운다 —
   * 부프로그램 하나만 고쳐 다시 뽑은 것도 작업째 견준다(연 작업에 없는 이름이 섞이면 다른 작업이라 채우지 않는다). 주 프로그램을 골랐으면 채우지 않고, 찾지 못한 부프로그램을 말한다
   */
  protected override pack(read: PickedFile[]): { files: PickedFile[]; jobMain?: string } {
    const { d } = this;
    this.borrowed = [];
    // 583차: 묶음의 짝은 첫 파일이 주 프로그램이다(이름이 바뀐 짝도)
    if (this.set) return read.length > 1 ? { files: read, jobMain: read[0]!.name } : { files: read };
    const main = read.find((f) => nameKey(f.name) === nameKey(d.name));
    if (main || d.job?.chain) return read.length > 1 && main ? { files: read, jobMain: main.name } : { files: read };
    const got = new Set(read.map((f) => nameKey(f.name)));
    const names = new Set(d.job?.files.map(nameKey));
    const own = [...got].every((n) => names.has(n)) ? splitNcJob(d.name, d.nc!.source.bytes) : null;
    if (!own) return { files: read };
    const rest = own.filter((f) => !got.has(nameKey(f.name)));
    this.borrowed = rest.map((f) => f.name);
    return { files: [...rest.map((f) => ({ name: f.name, bytes: f.bytes.slice().buffer as ArrayBuffer })), ...read], jobMain: d.name };
  }

  protected async work({ res, options, open, close, alive }: CompareRead): Promise<[Part[], readonly number[]] | null> {
    const { d } = this;
    if (!res.nc || !d.nc) throw new Error(MISMATCH);
    // 578차: 부르기만 있는 주 프로그램 하나를 골랐으면 그릴 것이 없는 까닭은 설정이 아니라 부프로그램이다
    if (!res.nc.moves.count) throw new Error(emptyWhy(res.nc));
    this.stage('공구가 지나는 길을 견주는 중');
    // 576차: 회전축 각은 보통 열기에서 적어 두지 않는다 — 어느 쪽이든 회전축 낱말이 있을 때만 연 문서를 각과 함께 한 번 더 읽는다
    let turns: Float64Array | undefined;
    const turning = res.nc.turns || d.nc.dirs ? true : await sliced(mayTurn(d.nc.source.bytes), alive);
    if (!alive()) return close(), null;
    if (turning) {
      const own = await open(d.name, d.nc.source.bytes.slice().buffer as ArrayBuffer, { ...options, ...(d.ncOptions.jobMain ? { jobMain: d.ncOptions.jobMain } : {}) });
      if (!own) return null;
      turns = own.nc?.turns;
    }
    close();
    const nc = [d.nc, res.nc] as const;
    const c = await sliced(comparePaths({ ...d.nc, ...(turns ? { turns } : {}) }, res.nc), alive);
    if (!c) return null;
    const unread = await sliced(
      unreadLines([d.nc.warnItems, res.nc.warnItems], (side, l) => sourceLine(nc[side].source, l), !!(d.nc.seams ?? res.nc.seams)),
      alive,
    );
    if (!unread) return null;
    const scale = d.nc.units === 'inch' ? 1 / 25.4 : 1;
    const origin = pathOrigin(d.scene) ?? pathOrigin(res.scene)?.map((v) => v * (res.nc!.units === 'inch' ? 25.4 : 1) * scale) ?? [0, 0, 0];
    const parts = await sliced(overlayParts(c, [d.nc, res.nc], scale, origin), alive);
    if (!parts) return null;
    if ((d.job?.files.length ?? 0) > 1 || (this.otherJob?.files.length ?? 0) > 1) {
      const a = await sliced(tally(c.a, c.stateA, d.nc.moves.line, d.job), alive);
      const b = a && (await sliced(tally(c.b, c.stateB, res.nc.moves.line, this.otherJob), alive));
      if (!b) return null;
      this.byFile = [a, b];
    }
    this.other = res.nc;
    this.result = c;
    this.unread = unread;
    return [parts, origin];
  }

  protected select(k: number): void {
    const s0 = this.steps(k, 0)[0];
    const first = s0 === undefined ? undefined : this.result!.a.first[s0]!;
    const line = first === undefined ? -1 : this.d.nc!.moves.line[first]!;
    // 코드 탭·상태 막대도 그 줄로(강조는 그 자리 모두로 바꾼다)
    this.p.host.selectLine(line, first === undefined ? [] : [first]);
  }

  protected clear(): void {
    this.p.host.selectLine(-1, []);
  }

  protected override placeAt(line: number, side: 0 | 1): number {
    const { places, count } = this.result!;
    for (let k = 0; k < count; k++) if (places[k * PLACE_ROW] === ONLY && this.sourceRows(k, side).includes(line)) return k;
    return -1;
  }

  /** 자리 k의 길(양쪽 모두 — 차례·값만 다른 자리는 두 길이 같아 한쪽만) */
  protected segments(k: number, origin: readonly number[]): number[] {
    const c = this.result!;
    const out: number[] = [];
    const scale = this.d.nc!.units === 'inch' ? 1 / 25.4 : 1;
    for (const side of [0, 1] as const) if (!side || c.places[k * PLACE_ROW] === ONLY) for (const i of this.steps(k, side)) stepLine(side ? c.b : c.a, i, out, scale, origin);
    return out;
  }

  protected fade(s: Scene3d): Scene3d {
    return { ...s, lines: s.lines.map((l) => (/^nc-/.test(l.id) && l.color ? { ...l, color: faded(l.color) } : l)) };
  }

  protected source(side: 0 | 1, line: number): string {
    return sourceLine((side ? this.other! : this.d.nc!).source, line);
  }

  private steps(k: number, side: 0 | 1): number[] {
    const c = this.result!;
    const r = k * PLACE_ROW;
    const st = side ? c.stateB : c.stateA;
    const out: number[] = [];
    for (let i = c.places[r + 1 + side * 2]!; i < c.places[r + 2 + side * 2]!; i++) if (st[i] === c.places[r]) out.push(i);
    return out;
  }

  protected summary(): Mixed {
    const c = this.result!;
    return c.count || this.gaps().length ? says(c.count, this.lost(0).length + this.lost(1).length) : ['공구가 지나는 길이 같습니다.'];
  }

  /** 그 쪽에서 찾지 못한 프로그램 */
  private lost(side: 0 | 1): string[] {
    return lostOf(side ? this.other! : this.d.nc!);
  }

  /** 576차: 길에 들지 않아 같은지 알 수 없는 것 — 찾지 못한 프로그램, 한도에서 멈춘 읽기, 그리지 않거나 어림한 줄이 다름 */
  protected gaps(): HTMLElement[] {
    const both = [this.d.nc!, this.other!];
    const out: HTMLElement[] = [];
    const side = (k: number): string => (k ? '견준 파일' : '연 문서');
    both.forEach((nc, k) => {
      const lost = this.lost(k as 0 | 1);
      if (lost.length) out.push(h('p', { class: 'hint' }, h('span', {}, side(k)), ' · ', h('span', {}, '찾지 못한 프로그램'), ': ', mixSpan(fileList(lost))));
      if (k && lost.length) out.push(h('p', { class: 'hint' }, '「다른 파일 고르기」에서 주 프로그램과 부프로그램을 함께 고르면 이어서 읽습니다.'));
      const skipped = k ? this.otherJob?.skipped : null;
      if (skipped?.length) out.push(h('p', { class: 'hint' }, mixSpan(mix`잇지 않은 파일(형식이 다르거나 NC 프로그램이 아님): ${fileList(skipped)}`)));
      const cut = cutOf(nc);
      if (cut) out.push(h('p', { class: 'hint' }, h('span', {}, side(k)), ' · ', h('span', {}, cut.text)));
    });
    const [a, b] = this.unread;
    if (a.length || b.length) out.push(h('p', { class: 'hint' }, '그리지 않거나 어림한 줄 가운데 한쪽에만 있는 줄:'), ...[this.lineList(0, a), this.lineList(1, b)].filter((x) => x !== null));
    return out;
  }

  /** 시간과 주축에 대한 알림뿐인 줄은 깎은 모양과 상관없다 */
  protected override blind(): boolean {
    if (!this.gaps().length) return false;
    if (this.otherJob?.skipped.length) return true;
    return [this.d.nc!, this.other!].some((nc, k) => {
      if (this.lost(k as 0 | 1).length || cutOf(nc)) return true;
      const own = new Set(this.unread[k]);
      return own.size > 0 && nc.warnItems.some((w) => !TIME_NOTE.test(w.text) && w.lines.some((l) => own.has(l)));
    });
  }

  protected counts(): (HTMLElement | null)[] {
    const c = this.result!;
    const plain = (label: string, n: number): HTMLElement | null => (n ? row(label, fmtInt(n)) : null);
    return [
      this.borrowed.length ? names('연 문서의 것으로 읽은 파일', this.borrowed) : null,
      this.legend(0, c.removed),
      this.legend(1, c.added),
      plain('값만 바뀐 이동', c.changed),
      plain('차례만 다른 이동', c.moved),
      plain('세지 않은 이은 자리', c.seams.length / 4),
    ];
  }

  /** 578차: 파일마다의 차이 — 이름이 같은 짝끼리(주 프로그램은 이름이 달라도 짝), 다른 파일만 적고 같은 것은 수로 */
  private fileRows(): HTMLElement[] {
    if (!this.byFile) return [];
    const list = [this.d.job?.files ?? [this.d.name], this.otherJob?.files ?? [this.title]] as const;
    const sum = (p: number[], q: number[]): Mixed[] =>
      ([['빠진 이동', p[ONLY]!], ['더해진 이동', q[ONLY]!], ['값만 바뀐 이동', p[CHANGED]!], ['차례만 다른 이동', p[MOVED]!]] as const).filter(([, n]) => n).map(([t, n]): Mixed => [`${t} ${fmtInt(n)}`]);
    // 585차: 차례로 이은 쪽은 파일마다 모두 적는다(합친 쪽의 어느 자리에 견줬는지는 이름으로 알 수 없다). 586차: 양쪽 다 이은 것이면 같은 이름이 양쪽에 있기 쉬워 어느 쪽인지도 적는다
    if (this.d.job?.chain || this.otherJob?.chain) {
      const none = [0, 0, 0, 0];
      return this.byFile.flatMap((rows, k) =>
        rows.map((r, i) => {
          const says = k ? sum(none, r) : sum(r, none);
          if (k) for (const [t, n] of [['값만 바뀐 이동', r[CHANGED]!], ['차례만 다른 이동', r[MOVED]!]] as const) if (n) says.push([`${t} ${fmtInt(n)}`]);
          return change(this.d.job?.chain && this.otherJob?.chain ? joinMixed([[k ? '견준 파일' : '연 문서'], [fileText(list[k]![i]!)]]) : [fileText(list[k]![i]!)], says.length ? joinMixed(says) : r[0] ? '경로가 같음' : '이동 없음');
        }),
      );
    }
    const { pairs, a, b } = pairNames(list[0].slice(1), list[1].slice(1));
    const out: HTMLElement[] = [];
    const idle: string[] = [];
    let same = 0;
    for (const [x, y] of [[-1, -1], ...pairs] as [number, number][]) {
      const [p, q] = [this.byFile[0][x + 1]!, this.byFile[1][y + 1]!];
      const name = list[0][x + 1]!;
      const says = sum(p, q);
      if (says.length) out.push(change([fileText(name)], joinMixed(says)));
      else if (p[0] || q[0]) same++;
      else if (x >= 0) idle.push(name);
    }
    if (a.length) out.push(names('연 문서에만 있는 파일', a.map((i) => list[0][i + 1]!)));
    if (b.length) out.push(names('견준 파일에만 있는 파일', b.map((i) => list[1][i + 1]!)));
    if (idle.length) out.push(names('이동이 없는 파일', idle));
    if (same) out.push(row('경로가 같은 파일', fmtInt(same)));
    return out;
  }

  protected more(body: HTMLElement, after: boolean): void {
    if (!after) {
      const files = this.fileRows();
      if (files.length) body.append(group('파일', ...files));
      return;
    }
    const rows = this.sumRows();
    if (rows.length) body.append(group('범위와 시간', ...rows));
    const tools = this.toolRows();
    if (tools.length) body.append(group('공구', ...tools));
    if (this.d.job?.chain || this.otherJob?.chain) body.append(h('p', { class: 'hint' }, CHAIN_NOTE));
    body.append(
      h(
        'p',
        { class: 'hint' },
        '연 문서와 같은 읽기 설정으로 읽어 이동마다 끝점·원호·공구·작업 좌표계·이송·회전수·보정·냉각을 견줍니다. 한 직선으로 이어진 이동은 하나로 셉니다. 회전축(A·B·C)은 절삭할 때의 각을, 벡터로 적은 공구 방향은 벡터끼리(길이는 보지 않음) 견줍니다. 그 밖의 M 코드는 견주지 않습니다.',
      ),
    );
  }

  protected here(k: number): (HTMLElement | null)[] {
    return [...([0, 1] as const).map((side) => this.lineList(side, this.sourceRows(k, side))), ...this.whyRows(k).map((t) => h('p', { class: 'hint cmp-why' }, mixSpan(t)))];
  }

  /** 자리의 그 프로그램 줄들(차례대로) */
  private sourceRows(k: number, side: 0 | 1): number[] {
    const c = this.result!;
    const nc = side ? this.other! : this.d.nc!;
    const s = side ? c.b : c.a;
    const lines = new Set<number>();
    for (const i of this.steps(k, side)) for (let m = s.first[i]!; m <= s.last[i]!; m++) lines.add(nc.moves.line[m]!);
    return [...lines];
  }

  /**
   * 576차: 보이는 줄(양쪽 처음 4줄) 가운데 글이 같은 짝마다 길이 다른 까닭 — 전에는 똑같은 두 줄이 −·+로 나란히 보일 뿐이라 왜 다른지 알 수 없었다.
   * 앞에서 정한 값은 두 이동의 작업 좌표계·G90/G91·평면이 다르면 그 값까지. 같은 까닭은 한 줄로 묶는다(연 문서의 줄 번호)
   */
  private whyRows(k: number): Mixed[] {
    const c = this.result!;
    if (c.places[k * PLACE_ROW] !== ONLY) return [];
    const nc = [this.d.nc!, this.other!] as const;
    /** 줄마다 [줄, 그 줄의 첫 이동, 마지막 이동] — 걸음은 여러 줄을 하나로 이은 것일 수 있어 이동으로 잰다 */
    const first = ([0, 1] as const).map((side) => {
      const s = side ? c.b : c.a;
      const m = nc[side].moves;
      const rows: [number, number, number][] = [];
      for (const i of this.steps(k, side))
        for (let x = s.first[i]!; x <= s.last[i]!; x++) {
          const l = m.line[x]!;
          const was = rows.find((r) => r[0] === l);
          if (!was) {
            if (rows.length === 4) return rows;
            rows.push([l, x, x]);
          } else if (was[2] === x - 1) was[2] = x;
        }
      return rows;
    });
    const ends = (side: 0 | 1, x: number, y: number): number[] => {
      const p = nc[side].moves.points;
      const f = nc[side].units === 'inch' ? 25.4 : 1;
      return [x, x, x, y + 1, y + 1, y + 1].map((v, a) => p[v * 3 + (a % 3)]! * f);
    };
    const out = new Map<string, [Mixed, Mixed[]]>();
    const left = first[1]!.slice();
    for (const [la, x, x1] of first[0]!) {
      const text = sourceLine(nc[0].source, la);
      const plain = plainLine(text);
      const at = left.findIndex(([lb]) => plain && plainLine(sourceLine(nc[1].source, lb)) === plain);
      if (at < 0) continue;
      const [, y, y1] = left.splice(0, at + 1)[at]!;
      // 끝점이 모두 같은 호는 가운데가 다른 것이다(평면·중심을 재는 법 — 앞에서 정한 값). 끝점이 같은 직선은 그 줄이 아니라 이어진 다음 줄이 다르다
      const why = whyMoved(ends(0, x, x1), ends(1, y, y1), c.tol, text, !!(nc[0].moves.modal[x]! & nc[1].moves.modal[y]! & MODAL_INC)) || (nc[0].moves.arc[x]! >= 0 ? WHY_MODE : 0);
      if (!why) continue;
      const set = (m: NcPayload['moves'], v: number, dialect: string): string[] => [docLate().wcsLabel(m.wcs[v]!, dialect), m.modal[v]! & MODAL_INC ? 'G91' : 'G90', `G${17 + (m.modal[v]! & MODAL_PLANE)}`];
      const [p, q] = [set(nc[0].moves, x, nc[0].dialect), set(nc[1].moves, y, nc[1].dialect)];
      const modes = p.flatMap((v, n) => (v === q[n] ? [] : [`${v} → ${q[n]}`])).join(', ');
      const says = { [WHY_START]: '글은 같습니다. 앞 줄의 끝점이 달라져 시작점이 다릅니다.', [WHY_CARRY]: '글은 같습니다. 앞 줄의 끝점이 달라진 만큼 함께 옮겨졌습니다.', [WHY_MODE]: '글은 같습니다. 앞에서 정한 값(좌표계·G90/G91·평면 등)이 다릅니다.' }[why]!;
      const key = why + modes;
      const row = out.get(key);
      if (row) row[0] = [...row[0], ', ', ...lineLabel(this.d, la)];
      else out.set(key, [lineLabel(this.d, la), [[says], ...(why === WHY_MODE && modes ? [[fileText(modes)] as Mixed] : [])]]);
    }
    return [...out.values()].map(([at, rest]) => joinMixed([at, ...rest]));
  }

  /** 목록의 줄 이름: 연 문서의 줄(더해진 길뿐이면 견준 파일의 줄 — 앞에 +) */
  protected placeLine(k: number): Mixed {
    const c = this.result!;
    const a = this.steps(k, 0)[0];
    if (a !== undefined) return lineLabel(this.d, this.d.nc!.moves.line[c.a.first[a]!]!);
    // 「+ 줄 N」은 한 글이어야 사전 틀이 잡는다(577차)
    const [head, ...rest] = lineLabel({ job: this.otherJob }, this.other!.moves.line[c.b.first[this.steps(k, 1)[0]!]!]!);
    return typeof head === 'string' ? [`+ ${head}`, ...rest] : ['+ ', head!, ...rest];
  }

  /** 자리 하나의 설명 */
  placeText(k: number): Mixed {
    const c = this.result!;
    const r = c.places.subarray(k * PLACE_ROW, (k + 1) * PLACE_ROW);
    const side = r[5] ? 0 : 1;
    const nc = side ? this.other! : this.d.nc!;
    const s = side ? c.b : c.a;
    const tool = nc.moves.tool[s.first[this.steps(k, side)[0]!]!]!;
    const parts: Mixed[] = tool >= 0 ? [[toolLabel(nc, tool)]] : [];
    if (r[0] === ONLY) {
      if (r[5]) parts.push([`빠진 이동 ${fmtInt(r[5]!)}`]);
      if (r[6]) parts.push([`더해진 이동 ${fmtInt(r[6]!)}`]);
      // 길과 함께 회전축 각도 다르면 그 각(첫 걸음끼리)
      const [i, j] = [this.steps(k, 0)[0], this.steps(k, 1)[0]];
      if (c.a.turn && i !== undefined && j !== undefined && c.a.turn[i] !== c.b.turn![j]) parts.push([fileText(`${turnText(c, 0, i, true)} → ${turnText(c, 1, j, true)}`)]);
    } else {
      parts.push([r[0] === MOVED ? `차례만 다른 이동 ${fmtInt(r[5]!)}` : `값만 바뀐 이동 ${fmtInt(r[5]!)}`]);
      parts.push(...valueParts({ ...this.d.nc!, vals: this.d.nc!.moves }, { ...this.other!, vals: this.other!.moves }, r[7]!, r[8]!, r[9]!));
      if (r[7]! & DIFF_TURN) {
        // 처음 다른 걸음(값만 바뀐 자리는 첫 걸음, 차례만 다른 자리는 그 안에서 찾는다)
        let i = r[1]!;
        while (i < r[2]! - 1 && c.a.last[i]! < r[8]!) i++;
        parts.push([fileText(`${turnText(c, 0, i)} → ${turnText(c, 1, r[3]! + i - r[1]!)}`)]);
      }
    }
    return joinMixed(parts);
  }

  /** 「연 문서 → 견준 파일」 줄(보이는 글이 같으면 없음). 길이는 연 문서의 단위로 */
  private sumRows(): HTMLElement[] {
    const [a, b] = [this.d.nc!, this.other!];
    const u = unitLabel(this.d.scene.units);
    const k = (b.units === 'inch' ? 25.4 : 1) / (a.units === 'inch' ? 25.4 : 1);
    const out: HTMLElement[] = [];
    const put = (name: string, x: string, y: string, tail = ''): void => {
      if (x !== y) out.push(change(name, x, `${y}${tail}`));
    };
    const label = (nc: NcPayload): string => `${NC_DIALECT_NAMES[nc.dialect]} · ${nc.units}`;
    put('G-code 형식 · 단위', label(a), label(b));
    put('예상 시간', formatDuration(a.stats.time), formatDuration(b.stats.time));
    const sum = (v: number): string => fmtNum(v, u === 'in' ? 2 : 1);
    put('이송 길이', sum(a.stats.feedLength), sum(b.stats.feedLength * k), ` ${u}`);
    put('급속 길이', sum(a.stats.rapidLength), sum(b.stats.rapidLength * k), ` ${u}`);
    const [p, q] = [a.cutBounds, b.cutBounds];
    if (p && q) {
      put('가장 깊은 Z', fmtNum(p.min[2]), fmtNum(q.min[2] * k), ` ${u}`);
      ['X', 'Y', 'Z'].forEach((n, i) => put(n, `${fmtNum(p.min[i])} ~ ${fmtNum(p.max[i])}`, `${fmtNum(q.min[i]! * k)} ~ ${fmtNum(q.max[i]! * k)}`, ` ${u}`));
    }
    return out;
  }

  private toolRows(): HTMLElement[] {
    const u = unitLabel(this.d.scene.units);
    const k = (this.other!.units === 'inch' ? 25.4 : 1) / (this.d.nc!.units === 'inch' ? 25.4 : 1);
    const out: HTMLElement[] = [];
    for (const { a, b } of this.result!.tools) {
      const t = (a ?? b)!;
      const name = toolLabel(a ? this.d.nc! : this.other!, t.number) || '공구 없음';
      if (!a || !b) {
        out.push(row([name], a ? '연 문서에만' : '견준 파일에만'));
        continue;
      }
      const put = (what: string, get: (t: NcTool) => number | undefined, digits?: number): void => {
        const f = (v: number | undefined, s: number): string => (v === undefined ? '—' : fmtNum(v * s, digits));
        const [x, y] = [f(get(a), 1), f(get(b), k)];
        if (x !== y) out.push(change(joinMixed([[name], [what]]), x, `${y} ${u}`));
      };
      put('지름', (q) => q.diameter);
      put('이송 길이', (q) => q.feedLength, u === 'in' ? 2 : 1);
      put('Z 최저', (q) => q.cutMin?.[2]);
    }
    return out;
  }
}

interface Valued {
  units: 'mm' | 'inch';
  dialect: string;
  vals: MoveValues;
}
/** 다른 값: 「F300 → F350」 — 프로그램에 적은 값 그대로(코드 글이라 옮기지 않는다) */
export function valueParts(a: Valued, b: Valued, bits: number, x: number, y: number): Mixed[] {
  const unit = (nc: Valued): string => (a.units === b.units ? '' : ` ${nc.units === 'inch' ? 'in' : 'mm'}`);
  const of = (nc: Valued, i: number, bit: number): string => {
    const m = nc.vals;
    const fl = m.flags[i]!;
    const sp = m.spindle[i]!;
    if (bit === DIFF_FEED) return `F${m.feed[i]! > 0 ? fmtFeed(m.feed[i]!) : '?'}${fl & FLAG_INVERSE_TIME ? '(G93)' : fl & FLAG_PER_REV ? '(G95)' : ''}${unit(nc)}`;
    if (bit === DIFF_SPINDLE) return sp ? `S${fmtFeed(Math.abs(sp)).replace(/,/g, '')} ${sp > 0 ? 'M3' : 'M4'}` : 'M5';
    if (bit === DIFF_COMP) return fl & FLAG_COMP_LEFT ? `G41${m.dNum[i]! >= 0 ? ` D${m.dNum[i]}` : ''}` : fl & FLAG_COMP_RIGHT ? `G42${m.dNum[i]! >= 0 ? ` D${m.dNum[i]}` : ''}` : 'G40';
    if (bit === DIFF_WCS) return docLate().wcsLabel(m.wcs[i]!, nc.dialect);
    if (bit === DIFF_LENGTH) return fl & FLAG_TOOL_LENGTH ? `G43${m.hNum[i]! >= 0 ? ` H${m.hNum[i]}` : ''}` : 'G49';
    return fl & FLAG_COOLANT ? 'M8' : 'M9';
  };
  return [DIFF_WCS, DIFF_FEED, DIFF_SPINDLE, DIFF_COMP, DIFF_LENGTH, DIFF_COOLANT].filter((bit) => bits & bit).map((bit) => [fileText(`${of(a, x, bit)} → ${of(b, y, bit)}`)]);
}

/** 견줄 수 없는 꼴의 짝 */
export const MISMATCH = '공구 경로가 있는 프로그램(G-code·Heidenhain)은 그런 프로그램과, 판재 가공 파일(MPR·PGI·XML)은 판재 가공 파일과 견줍니다.';

/** 문서 색을 옅게 */
export const faded = (c: Rgba): Rgba => [c[0], c[1], c[2], c[3] * FADE];

/** 이름들의 줄 */
export const names = (label: string, list: readonly string[]): HTMLElement => change(label, fileList(list));

/** 「앞 → 뒤」 줄(뒤가 없으면 값 하나). 두 값은 칸을 따로(번역층이 칸마다 통째로 옮긴다 — 「일반 ISO · mm」) */
export function change(name: string | Mixed, x: string | Mixed, y?: string | Mixed): HTMLElement {
  const r = row(name, '');
  const v = r.lastElementChild!;
  v.removeAttribute('title');
  const cell = (t: string | Mixed): HTMLElement => (typeof t === 'string' ? h('span', {}, t) : mixSpan(t));
  v.append(cell(x));
  if (y !== undefined) v.append(' → ', cell(y));
  return r;
}

/** 같은 카메라인가(옮겨 놓은 뒤 사용자가 돌리지 않았는가) */
function same(a: CameraState, b: CameraState): boolean {
  const near = (x: number, y: number): boolean => Math.abs(x - y) <= 1e-4 * (1 + Math.abs(y));
  return near(a.distance, b.distance) && near(a.yaw, b.yaw) && near(a.pitch, b.pitch) && a.target.every((v, i) => near(v, b.target[i]!));
}

/** 580차: 프로그램 여러 개(주 프로그램과 그것이 부르는 파일이 한 줄) */
export const PROGRAMS: SetKind = {
  title: '여러 프로그램 견주기',
  hint: '프로그램이 부르는 파일까지 한 묶음으로 읽어 이름이 같은 것끼리 견주고, 남은 파일은 내용이 뚜렷이 비슷한 것끼리 짝짓습니다. 공정마다 나눈 프로그램 여럿이 다른 쪽의 프로그램 하나나 다르게 나눈 여럿과 거의 같으면 차례로 이어 견줍니다. 바꾸기 전 파일과 바뀐 뒤 파일을 저마다 한꺼번에 고르십시오.',
  heading: '다른 프로그램',
  tip: '누르면 이 프로그램을 열어 견줍니다',
  back: '프로그램 목록으로',
  next: '다음 다른 프로그램',
  differ: (n) => `다른 프로그램 ${fmtInt(n)}개`,
  same: (n) => `같은 프로그램 ${fmtInt(n)}개`,
  extra: { turns: true },
  programs: true,
  has: (r) => !!r.nc,
  async compare(x, y, alive) {
    const [a, b] = [x.nc!, y.nc!];
    for (const nc of [a, b]) if (!nc.moves.count) throw new Error(emptyWhy(nc));
    const c = await sliced(comparePaths(a, b), alive);
    const unread = c && (await sliced(unreadLines([a.warnItems, b.warnItems], (side, l) => sourceLine((side ? b : a).source, l), !!(a.seams ?? b.seams)), alive));
    if (!unread) return undefined;
    const lost = lostOf(a).length + lostOf(b).length;
    // 587차: 다른 짝의 것과 이어 볼 짝이 없는 절삭. 메모리가 모자라면 이것만 두고, 이 짝을 견준 결과는 그대로 적는다
    let loose: LoosePair = null;
    try {
      const l = [await sliced(looseOf(c, a, 0), alive), await sliced(looseOf(c, b, 1), alive)] as const;
      if (l[0] || l[1]) loose = l;
    } catch (e) {
      console.error(e);
      loose = 'lost';
    }
    return [c.count || lost || unread[0].length || unread[1].length || cutOf(a) || cutOf(b) ? says(c.count, lost) : null, c.count, c.seams.length / 4, loose];
  },
  async stray(r, alive) {
    if (!r.nc!.moves.count) throw new Error(emptyWhy(r.nc!));
    try {
      return await sliced(strayOf(r.nc!), alive);
    } catch (e) {
      console.error(e);
      return 'lost';
    }
  },
  view: (p, d, files, set) => new CompareView(p, d, files, set),
};

/** 견주기를 켠다(정보 탭 버튼 — panel-info.ts pickCompareFile) */
export const startCompare = (p: InfoPanel, d: NcDoc, after: SetSide): void =>
  begin(p, d, () => {
    // 585차: 독립한 프로그램 여럿을 함께 연 작업이면 고른 하나가 그것들을 합친 것일 수 있다(아니면 compare-set.ts가 CompareView로 되돌린다)
    const files = new Set(d.job?.chain ? [] : d.job?.files.map(nameKey));
    if (after.files.length < 2 && after.folder === undefined && (files.size < 2 || files.has(nameKey(after.files[0]?.name ?? '')))) return new CompareView(p, d, after.files);
    const { bytes } = d.nc!.source;
    const own = (): SetFile[] => ((d.job?.chain ? null : splitNcJob(d.name, bytes)) ?? [{ name: d.name, bytes }]).map((f): SetFile => ({ name: f.name, arrayBuffer: async () => f.bytes.slice().buffer as ArrayBuffer }));
    return openSet(p, d, PROGRAMS, (after.folder !== undefined && d.folder?.side) || { files: own() }, after);
  });

/** 583차: 함께 끌어 놓은 두 폴더(folder.ts — 문서는 바꾸기 전 폴더의 첫 프로그램) */
export const openFolders = (p: InfoPanel, d: NcDoc, before: SetSide, after: SetSide): void => begin(p, d, () => openSet(p, d, PROGRAMS, before, after, true));

export function begin(p: InfoPanel, d: NcDoc, make: () => NonNullable<NcDoc['compare']>): void {
  if (p.doc !== d) return;
  const was = d.compare;
  was?.drop();
  const c = (d.compare = make());
  d.panelTab = 'cmp';
  // 앞 견주기의 덧그림은 바로 거둔다
  const v = p.host.viewer;
  if (was && v) p.host.applyDoc?.(d, v.getCamera());
  void c.start();
  p.render();
}
