/**
 * 깎기 시뮬레이션 실행기(워커 몸통 — src/worker/sim.worker.ts가 감싼다. 시험은 워커 없이 바로 쓴다).
 * 목표 자리(재생 막대)를 받으면 40 ms씩 나눠 나아가며 그 사이에 새 목표를 받는다(앞으로 감기는 이어서, 되감기는 저장점에서).
 * 목표에 닿으면, 오래 걸리면 0.25초마다 바뀐 조각 그물·옆면·바닥과 급속 사건을 보낸다.
 */
import { measureBites } from './bite';
import { SimEngine, comparePosition, type SimPosition } from './engine';
import { fixtureHits } from './fixture';
import { CutFlesh, faceCut, type FaceCut } from './flesh';
import { HeightGrid } from './grid';
import { CutLoad } from './load';
import { WALL_SLOPE, buildBottom, buildWalls, gridOrigin, takeDirtyTiles, type SimColorMode } from './mesh';
import type { SimBiteRequest, SimHits, SimRequest, SimResponse, SimSolidRequest, SimUpdate, SimWholeRequest } from './protocol';
import { readTarget } from './target-read';
import { prepareTool, type PreparedTool } from './tool';
import { TurnEngine } from './turn';
import { turnLoops } from './turn-shape';
import { narrow, widen, type CompVia } from './via';
import { wholeMesh } from './whole';

/** 급속 사건을 객체로 보내는 수(그 뒤는 SimUpdate.moreEvents) */
const EVENT_OBJECTS = 2000;

interface State {
  gen: number;
  grid: HeightGrid;
  engine: SimEngine;
  origin: [number, number, number];
  mode: SimColorMode;
  /** 벽 문턱(칸 크기에 곱할 값) */
  slope: number;
  target: SimPosition;
  computeMs: number;
  meshMs: number;
  sentBottom: boolean;
  /** 조각마다 관통해 뺀 삼각형의 서명(바뀌면 바닥을 다시 만든다 — TileArrays.holes) */
  holes: Int32Array;
  sentEvents: number;
  /** 576차: 보낸 자루·홀더 닿음(수와 마지막 깊이) */
  sentHits: string;
  lastPost: number;
  /** 지금 목표에 닿았다고 이미 알렸는지 */
  told: boolean;
  /** 607차: 그물 없이 깎는 양만 */
  quiet: boolean;
}

/** 614차: 선반 */
interface TurnState {
  gen: number;
  engine: TurnEngine;
  target: SimPosition;
  /** 윤곽을 곧은 선으로 줄일 때의 어긋남 한도 */
  tol: number;
  ms: number;
  told: number;
  /** 끝까지 깎아 안 것을 보냈나 */
  known: boolean;
  /** 마지막으로 보낸 자리 */
  sent: SimPosition | null;
}

const hitsKey = ({ hits }: SimEngine): string => `${hits.length}:${hits[hits.length - 1]?.depth}`;

export class SimRunner {
  private st: State | null = null;
  private lathe: TurnState | null = null;
  private scheduled = false;

  /** 621차: 반경 보정으로 옮긴 길과, 화면이 바란 자리(그 길의 자리와 함께) */
  private via: CompVia | null = null;
  private asked: { was: SimPosition; now: SimPosition } | null = null;

  constructor(
    private readonly send0: (msg: SimResponse, transfer: Transferable[]) => void,
    private readonly later: (run: () => void) => void = (run) => setTimeout(run, 0),
    private readonly sliceMs = 40,
  ) {}

  private post(msg: SimResponse, transfer: Transferable[]): void {
    const { via, asked } = this;
    this.send0(via ? narrow(msg, via, asked && msg.type === 'update' && comparePosition(msg.target, asked.now) === 0 ? asked.was : null) : msg, transfer);
  }

  handle(raw: SimRequest): void {
    if (!raw) return;
    if (raw.type === 'bite') return this.bite(raw);
    if (raw.type !== 'target' && raw.type !== 'mode') this.via = ('via' in raw && raw.via) || null;
    const req = this.via ? widen(raw, this.via) : raw;
    this.asked = 'target' in raw && 'target' in req ? { was: raw.target, now: req.target } : this.asked;
    if (req.type === 'whole') {
      this.merge(req);
      return;
    }
    if (req.type === 'turn') {
      this.st = null;
      try {
        this.lathe = { gen: req.gen, engine: new TurnEngine(req, req.inch), target: req.target, tol: req.inch ? 0.00004 : 0.001, ms: 0, told: performance.now(), known: false, sent: null };
        this.schedule();
      } catch (e) {
        this.post({ type: 'error', gen: req.gen, message: e instanceof Error ? e.message : String(e) }, []);
      }
      return;
    }
    if (this.lathe && req.type === 'target') {
      if (req.gen !== this.lathe.gen) return;
      this.lathe.target = req.target;
      this.schedule();
      return;
    }
    if (req.type === 'fixture') {
      this.steps(req.gen, fixtureHits(req), (at, _ms, result) => this.post({ type: 'fixture', gen: req.gen, at, ...(result ? { result } : {}) }, []));
      return;
    }
    if (req.type === 'solid') {
      void this.solid(req);
      return;
    }
    if (req.type === 'init') {
      try {
        const grid = new HeightGrid(req.grid);
        // 348차: 판재(화면이 wallSlope를 줌)는 비탈 날이 내린 마디를 표시해 문턱보다 얕은 평 끝 벽도 날카롭게(mesh.ts tileNormals)
        grid.softMarks = req.wallSlope !== undefined;
        const prepared = new Map<number, PreparedTool>();
        for (const t of req.tools) prepared.set(t.number, prepareTool(t.tool));
        const fallback = prepareTool(req.defaultTool);
        const nodes = req.grid.nx * req.grid.ny;
        const maxCheckpoints = Math.max(2, Math.min(48, Math.floor(req.checkpointBytes / Math.max(1, nodes * 5))));
        const engine = new SimEngine(req.moves, grid, (n) => prepared.get(n) ?? fallback, { rapidTol: req.rapidTol, maxCheckpoints });
        const { others } = req;
        let flesh: CutFlesh | null = null;
        if (others) {
          const moves = { ...req.moves, flags: others.flags };
          // 저장점은 고른 면이 쓰는 기억의 넷에 하나까지
          const room = req.checkpointBytes / 4 / others.ids.length;
          // 다른 면의 자루 · 홀더가 닿는지는 그 면을 볼 때 본다
          const bare = new Map([...prepared].map(([n, t]) => [n, { ...t, bodies: undefined }]));
          const none = { ...fallback, bodies: undefined };
          const cut = (id: number): FaceCut => faceCut({ ...others, moves }, id, (n) => bare.get(n) ?? none, (k) => (room >= k * 5 ? { maxCheckpoints: Math.min(16, Math.floor(room / (k * 5))) } : { checkpointWork: Infinity }));
          engine.flesh = flesh = new CutFlesh(req.moves.back ?? null, others.clip ? others.box : null, req.rapidTol, () => others.ids.map(cut), others.first);
        }
        if (req.load) engine.load = new CutLoad(req.moves, grid, (n) => prepared.get(n) ?? fallback, req.load, flesh);
        this.st = { gen: req.gen, grid, engine, origin: gridOrigin(grid), mode: req.mode, slope: req.wallSlope ?? WALL_SLOPE, target: req.target, computeMs: 0, meshMs: 0, sentBottom: false, holes: new Int32Array(grid.tilesX * grid.tilesY), sentEvents: -1, sentHits: hitsKey(engine), lastPost: 0, told: false, quiet: !!req.quiet };
        this.schedule();
      } catch (e) {
        this.st = null;
        this.post({ type: 'error', gen: req.gen, message: e instanceof Error ? e.message : String(e) }, []);
      }
      return;
    }
    const s = this.st;
    if (!s || req.gen !== s.gen) return;
    if (req.type === 'target') {
      if (comparePosition(req.target, s.target) === 0) return;
      s.target = req.target;
      s.told = false;
    } else if (req.type === 'mode') {
      if (req.mode === s.mode) return;
      s.mode = req.mode;
      s.grid.dirty.fill(1);
      s.grid.wallDirty = true;
      s.told = false;
    }
    this.schedule();
  }

  /** 610차: 모든 면을 합친다 */
  private merge(req: SimWholeRequest): void {
    this.st = null;
    const { gen } = req;
    this.steps(gen, wholeMesh(req), (at, ms, result) => {
      if (!result) return this.post({ type: 'whole', gen, at, ms }, []);
      const { parts, events, hits, load } = result;
      const made = [...(load ? [load.graph] : []), ...parts.flatMap((p) => [p.positions, p.normals, p.indices]), events.move, events.depth, hits.move, hits.part, hits.depth, hits.at];
      this.post({ type: 'whole', gen, at, ms, result }, made.map((x) => x.buffer));
    });
  }

  /** 632차: 길의 토막마다 무는 양을 잰다. 반경 보정으로 옮긴 길도 토막의 이동 번호는 프로그램의 것이다 */
  private bite(req: SimBiteRequest): void {
    this.via = null;
    const { gen } = req;
    this.steps(gen, measureBites(req), (at, _ms, result) => {
      if (!result) return this.post({ type: 'bite', gen, at }, []);
      const { move, from, to, len, area, over, chip, chipOver, angle, depth, state, down, run, skin, push, press } = result;
      this.post({ type: 'bite', gen, at, result }, [move, from, to, len, area, over, chip, chipOver, angle, depth, state, down, run, skin, push, press].map((x) => x.buffer));
    });
  }

  /** 613차: 고정구 파일을 읽는다. 빠진 것(읽지 못한 삼각형 · 끊긴 파일 · 읽지 않는 모양)이 있으면 알린다 */
  private async solid({ gen, file }: SimSolidRequest): Promise<void> {
    try {
      const f = await readTarget(await file.arrayBuffer());
      const mesh = new Float64Array(f.count * 9);
      const t = new Float64Array(9);
      for (let i = 0; i < f.count; i++) {
        f.at(i, t);
        mesh.set(t, i * 9);
      }
      const lost = f.bad + (f.file ? f.file.lost + f.file.curves + f.file.unread.length : 0);
      this.post({ type: 'solid', gen, mesh, unit: f.own ?? f.file?.unit ?? null, short: f.cut || lost > 0 }, [mesh.buffer]);
    } catch (e) {
      this.post({ type: 'error', gen, message: e instanceof Error ? e.message : String(e) }, []);
    }
  }

  /** 나눠 셈하며 0.25초마다 어디까지 왔는지 알린다(그만두기는 화면이 워커를 끝낸다) */
  private steps<T>(gen: number, it: Generator<number, T>, tell: (at: number, ms: number, result?: T) => void): void {
    const from = performance.now();
    let told = from;
    const step = (): void => {
      try {
        const t0 = performance.now();
        for (;;) {
          const r = it.next();
          const now = performance.now();
          if (r.done) {
            tell(1, now - from, r.value);
            return;
          }
          if (now - told > 250) {
            told = now;
            tell(r.value, now - from);
          }
          if (now - t0 > this.sliceMs) return this.later(step);
        }
      } catch (e) {
        this.post({ type: 'error', gen, message: e instanceof Error ? e.message : String(e) }, []);
      }
    };
    this.later(step);
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    this.later(() => this.run());
  }

  /** 614차: 처음에는 끝까지(닿은 줄과 걷어 낸 양은 프로그램 전체의 것이다), 그다음에 목표 자리까지 */
  private spin(s: TurnState): void {
    try {
      const { engine } = s;
      const t0 = performance.now();
      const goal = s.known ? s.target : { move: engine.count, frac: 0 };
      const there = engine.advance(goal, this.sliceMs);
      const now = performance.now();
      s.ms += now - t0;
      const at = Math.min(1, engine.at.move / Math.max(1, engine.count));
      if (!there) {
        if (!s.known && now - s.told > 250) {
          s.told = now;
          this.post({ type: 'turn', gen: s.gen, at, ms: s.ms }, []);
        }
        return this.schedule();
      }
      const first = !s.known;
      s.known = true;
      if (first && comparePosition(s.target, goal) < 0) {
        this.post({ type: 'turn', gen: s.gen, at: 1, ms: s.ms, facts: engine.facts }, []);
        return this.schedule();
      }
      if (!first && s.sent && comparePosition(s.sent, engine.at) === 0) return;
      const loops = turnLoops(engine.solid, s.tol);
      s.sent = engine.at;
      this.post({ type: 'turn', gen: s.gen, at: 1, ms: s.ms, ...(first ? { facts: engine.facts } : {}), loops, pos: engine.at }, loops.flatMap((l) => [l.points.buffer, l.skin.buffer]));
    } catch (e) {
      this.post({ type: 'error', gen: s.gen, message: e instanceof Error ? e.message : String(e) }, []);
      this.lathe = null;
    }
  }

  private run(): void {
    this.scheduled = false;
    if (this.lathe) return this.spin(this.lathe);
    const s = this.st;
    if (!s) return;
    try {
      const t0 = performance.now();
      const reached = s.engine.advance(s.target, this.sliceMs);
      const t1 = performance.now();
      s.computeMs += t1 - t0;
      const changed = s.grid.wallDirty || !s.sentBottom || s.grid.dirty.includes(1) || s.engine.events.length !== s.sentEvents || hitsKey(s.engine) !== s.sentHits;
      if ((reached && (!s.told || changed)) || (changed && t1 - s.lastPost > 250)) this.send(s, reached);
      if (!reached) this.schedule();
    } catch (e) {
      this.post({ type: 'error', gen: s.gen, message: e instanceof Error ? e.message : String(e) }, []);
      this.st = null;
    }
  }

  private send(s: State, reached: boolean): void {
    const t0 = performance.now();
    const tiles = s.quiet ? [] : takeDirtyTiles(s.grid, s.origin, s.mode, s.slope);
    const walls = s.grid.wallDirty && !s.quiet ? buildWalls(s.grid, s.origin, s.mode) : undefined;
    // 관통해 뺀 윗면 삼각형이 바뀐 조각이 있으면 바닥도 그 나머지로 다시(관통이 없으면 처음 한 번 — 사각형 하나)
    let holed = false;
    for (const t of tiles) {
      const k = t.ty * s.grid.tilesX + t.tx;
      if (s.holes[k] !== t.holes) {
        s.holes[k] = t.holes;
        holed = true;
      }
    }
    const bottom = s.quiet || (s.sentBottom && !holed) ? undefined : buildBottom(s.grid, s.origin);
    s.sentBottom = true;
    s.meshMs += performance.now() - t0;
    const cp = s.engine.checkpointInfo;
    // 사건은 처음 2,000개만 객체로(복제 부담), 그 뒤는 형식 배열 둘로 옮겨 넘긴다(131차 — 예전에는 버려 깎기 탭 제목 수가 적게 보였다)
    const ev = s.engine.events;
    let more: SimUpdate['moreEvents'];
    if (ev.length > EVENT_OBJECTS) {
      const n = ev.length - EVENT_OBJECTS;
      more = { move: new Int32Array(n), depth: new Float64Array(n) };
      for (let i = 0; i < n; i++) {
        more.move[i] = ev[EVENT_OBJECTS + i]!.move;
        more.depth[i] = ev[EVENT_OBJECTS + i]!.depth;
      }
    }
    const hk = hitsKey(s.engine);
    let hits: SimHits | undefined;
    if (hk !== s.sentHits) {
      const l = s.engine.hits;
      hits = { move: Int32Array.from(l, (o) => o.move), part: Uint8Array.from(l, (o) => o.part), depth: Float64Array.from(l, (o) => o.depth), at: Float64Array.from(l.flatMap((o) => [o.x, o.y, o.z])) };
      s.sentHits = hk;
    }
    // 605차: 끝까지 한 번 깎으면 걷어 낸 양을 다 안다. 한 번 보내고 놓는다 — 되감아 다시 깎는 데는 더 들지 않는다
    const { load } = s.engine;
    const loaded = load?.known === s.engine.moves.count ? load.result() : null;
    if (loaded) s.engine.load = null;
    const msg: SimUpdate = {
      type: 'update',
      gen: s.gen,
      at: s.engine.position,
      target: s.target,
      reached,
      tiles,
      ...(walls ? { walls } : {}),
      ...(bottom ? { bottom } : {}),
      events: ev.slice(0, EVENT_OBJECTS),
      ...(more ? { moreEvents: more } : {}),
      ...(hits ? { hits } : {}),
      ...(loaded ? { load: loaded } : {}),
      stats: { computeMs: s.computeMs, meshMs: s.meshMs, work: s.engine.work, checkpoints: cp.count, checkpointBytes: cp.bytes, rewinds: s.engine.rewinds },
    };
    s.sentEvents = s.engine.events.length;
    s.lastPost = performance.now();
    s.told = reached;
    const transfer: Transferable[] = [];
    for (const t of tiles) transfer.push(t.positions.buffer, t.colors.buffer, ...(t.normals ? [t.normals.buffer] : []), ...(t.indices ? [t.indices.buffer] : []));
    for (const p of [walls, bottom]) if (p) transfer.push(p.positions.buffer, p.colors.buffer, p.indices.buffer);
    if (more) transfer.push(more.move.buffer, more.depth.buffer);
    if (loaded) transfer.push(loaded.graph.buffer);
    if (hits) transfer.push(hits.move.buffer, hits.part.buffer, hits.depth.buffer, hits.at.buffer);
    this.post(msg, transfer);
  }
}
