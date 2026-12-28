/**
 * 585차: 차례로 돌리는 프로그램들을 하나로 잇는다. 한 부품을 공정마다 나눈 파일(OP10 · OP20 · OP30)과 그것을 하나로 합친 프로그램을 견주는 데 쓴다(app/compare-set.ts).
 *
 * 함께 연 파일(job.ts)은 주 프로그램 하나가 나머지를 부르는 것이라 주 프로그램이 끝나면 멈춘다. 여기서는 프로그램마다 따로 읽어(저마다의 머리·꼬리와 M30 그대로)
 * 이동을 차례로 잇는다. 이은 글은 바이트 하나다: 둘째 프로그램부터 앞에 JOB_NEXT_MARK 줄을, 맨 끝에 첫 프로그램의 이름을 적은 JOB_CHAIN_MARK 줄을 넣는다.
 * 글이 스스로 말하므로 다시 읽기·최근 문서·공유용 HTML에서도 같은 것으로 읽힌다. 프로그램이 부르는 파일은 job.ts의 표지로 그 프로그램 뒤에 붙는다.
 *
 * 프로그램 사이에 남는 것(emitter.ts NcEnd): 공구의 자리·주축의 공구·회전축의 각·작업 원점 값·변수. 모달(G90/G91·평면·이송·보정·사이클·G52·G68)은 새로 시작한다.
 * 그래서 합친 글에 앞 공정의 G91이 남아 있거나 되풀이된 머리를 지우며 G55까지 지운 것이 견주기에 드러난다.
 */
import { applyAffine, invertAffine } from './affine';
import type { NcCarry } from './emitter';
import { detectGcodeDialect, jobFileLines } from './gcode';
import { bodyOf, combineNcJob, markLine, type JobKind, type NcJobFile } from './job';
import { arcLength, BREAK_PROGRAM, BREAK_ROW, FLAG_INVERSE_TIME, FLAG_MACHINE_EST, FLAG_PER_REV, JOB_CHAIN_MARK, JOB_FILE_MARK, JOB_NEXT_MARK, jobMarkName, MOVE_ARC, MOVE_RAPID, type NcFace, type NcWidth, type NcMoves, type NcNotice, type NcProgram, type NcTool, type NcWarningItem } from './model';
import { applyPace, undoPace } from './pace';
import { detectionHead, makeSource, type NcSource } from './text';

/** 이은 글 하나로. parts = 프로그램마다 [주 프로그램 파일, 그것이 부르는 파일 …]을 돌리는 차례대로 */
export function chainBytes(parts: readonly (readonly NcJobFile[])[], kindOf: (name: string, bytes: Uint8Array) => JobKind | null): Uint8Array {
  const [first] = parts[0]!;
  const kind = (f: NcJobFile): JobKind => kindOf(f.name, f.bytes) ?? 'gcode';
  const want = kind(first!);
  for (const p of parts) if (kind(p[0]!) !== want) throw new Error('형식이 다른 프로그램은 차례로 잇지 못합니다.');
  const semicolon = want === 'heidenhain' || detectGcodeDialect(detectionHead(new TextDecoder('latin1').decode(first!.bytes.subarray(0, 65536))), first!.name) === 'siemens';
  const enc = new TextEncoder();
  const out: Uint8Array[] = [];
  parts.forEach((p, k) => {
    if (k) out.push(enc.encode(markLine(p[0]!.name, semicolon, JOB_NEXT_MARK)));
    const b = p.length > 1 ? combineNcJob([...p], kindOf, p[0]!.name).bytes : p[0]!.bytes;
    out.push(k ? bodyOf(b) : b);
    if (b.length && b[b.length - 1] !== 10) out.push(enc.encode('\n'));
  });
  out.push(enc.encode(markLine(first!.name, semicolon, JOB_CHAIN_MARK)));
  const all = new Uint8Array(out.reduce((n, b) => n + b.length, 0));
  let o = 0;
  for (const b of out) {
    all.set(b, o);
    o += b.length;
  }
  return all;
}

/** 이은 글의 파일들: 이름, 시작하는 줄(첫 파일은 0, 나머지는 표지 줄), 새 프로그램이 시작하는 파일의 차례 */
export interface ChainFiles {
  files: string[];
  starts: number[];
  heads: number[];
  /** 마지막 표지 줄 */
  tail: number;
}

/** 차례로 이은 글이면 그 파일들(아니면 null). 마지막 줄만 보고 가르므로 보통 파일은 훑지 않는다 */
export function chainOf(input: NcSource | Uint8Array): ChainFiles | null {
  const bytes = 'bytes' in input ? input.bytes : input;
  let end = bytes.length;
  while (end && bytes[end - 1]! <= 32) end--;
  const from = Math.max(bytes.lastIndexOf(10, end - 1), bytes.lastIndexOf(13, end - 1)) + 1;
  if (!end || end - from > 4096) return null;
  const m = new RegExp(`^\\s*[(;] ?${JOB_CHAIN_MARK} (.*?)\\)?$`).exec(new TextDecoder().decode(bytes.subarray(from, end)));
  if (!m) return null;
  const src = 'bytes' in input ? input : makeSource(input);
  let tail = src.lineCount - 1;
  while (src.lineStart[tail]! > from) tail--;
  const next = jobFileLines(src, JOB_NEXT_MARK) ?? new Map<number, string>();
  const rows = [...next, ...(jobFileLines(src, JOB_FILE_MARK) ?? [])].sort((a, b) => a[0] - b[0]);
  return { files: [jobMarkName(m[1]!.trim()), ...rows.map((r) => r[1])], starts: [0, ...rows.map((r) => r[0])], heads: [0, ...rows.flatMap((r, i) => (next.has(r[0]) ? [i + 1] : []))], tail };
}

/** 이은 글을 프로그램마다 읽어 하나로. read = 그 글을 읽는 해석기 */
export function parseChain(src: NcSource, c: ChainFiles, read: (part: NcSource, carry: NcCarry, used: number) => NcProgram): NcProgram {
  const carry: NcCarry = { whole: src };
  // 638차: 이동 한도는 프로그램마다가 아니라 이은 것 모두에
  let used = 0;
  const from = c.heads.map((k) => (k ? c.starts[k]! + 1 : 0));
  const progs = from.map((l, k) => {
    const to = k + 1 < from.length ? from[k + 1]! - 1 : c.tail;
    const p = read(makeSource(src.bytes.subarray(src.lineStart[l], src.lineStart[to])), carry, used);
    used += p.moves.count;
    return p;
  });
  return joinPrograms(progs, from, src);
}

/** 형식 배열들을 잇는다. add = 조각마다 값에 더할 수(-1 같은 없음 표지는 그대로) */
function cat<T extends Uint8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array>(list: readonly T[], add?: readonly number[]): T {
  const out = new (list[0]!.constructor as new (n: number) => T)(list.reduce((n, a) => n + a.length, 0));
  let o = 0;
  list.forEach((a, k) => {
    out.set(a as never, o);
    if (add?.[k]) for (let i = 0; i < a.length; i++) if (a[i]! >= 0) out[o + i]! += add[k]!;
    o += a.length;
  });
  return out;
}

/** 앞에서부터의 합(첫 값 0) */
const offsets = (n: readonly number[]): number[] => n.map((_, k) => n.slice(0, k).reduce((s, v) => s + v, 0));

function joinPrograms(progs: readonly NcProgram[], line: readonly number[], src: NcSource): NcProgram {
  const head = progs[0]!;
  liftSafe(progs);
  const at = offsets(progs.map((p) => p.moves.count));
  const count = progs.reduce((n, p) => n + p.moves.count, 0);
  const m = <K extends Exclude<keyof NcMoves, 'count' | 'points'>>(k: K, add?: readonly number[]): NcMoves[K] => cat(progs.map((p) => p.moves[k]) as never, add) as NcMoves[K];
  // 점은 하나 더 많다: 프로그램마다 앞 프로그램이 끝난 점에서 출발하므로(emitter.ts resume) 그 첫 점은 넣지 않는다
  const moving = progs.filter((p) => p.moves.count);
  const points = moving.length ? cat([moving[0]!.moves.points.subarray(0, 3), ...moving.map((p) => p.moves.points.subarray(3))]) : head.moves.points;
  const moves: NcMoves = {
    count,
    kind: m('kind'),
    points,
    line: m('line', line),
    tool: m('tool'),
    feed: m('feed'),
    spindle: m('spindle'),
    arc: m('arc', offsets(progs.map((p) => p.arcs.count))),
    flags: m('flags'),
    wcs: m('wcs'),
    time: m('time'),
    modal: m('modal'),
    hNum: m('hNum'),
    dNum: m('dNum'),
  };
  const h = progs.map((p) => p.holes);
  const out: NcProgram = {
    ...head,
    source: src,
    moves,
    arcs: { count: progs.reduce((n, p) => n + p.arcs.count, 0), center: cat(progs.map((p) => p.arcs.center)), plane: cat(progs.map((p) => p.arcs.plane)), sweep: cat(progs.map((p) => p.arcs.sweep)) },
    holes: {
      count: h.reduce((n, x) => n + x.count, 0),
      top: cat(h.map((x) => x.top)),
      bottom: cat(h.map((x) => x.bottom)),
      line: cat(h.map((x) => x.line), line),
      tool: cat(h.map((x) => x.tool)),
      cycle: cat(h.map((x) => x.cycle)),
      move: cat(h.map((x) => x.move), at),
    },
    stats: { ...head.stats },
    tools: joinTools(progs, line),
    seams: at.slice(1),
  };
  for (const k of ['moveCount', 'rapidLength', 'feedLength', 'arcCount', 'holeCount', 'toolChanges', 'time', 'rapidTime', 'feedTime', 'dwellTime', 'toolChangeTime', 'blocks'] as const) out.stats[k] = progs.reduce((n, p) => n + p.stats[k], 0);
  for (const k of ['bounds', 'feedBounds'] as const) {
    const b = progs.flatMap((p) => (p[k] ? [p[k]] : []));
    const far = (side: 'min' | 'max', a: number): number => b.reduce((v, x) => Math[side](v, x[side][a]!), b[0]![side][a]!);
    if (b.length) out[k] = { min: [far('min', 0), far('min', 1), far('min', 2)], max: [far('max', 0), far('max', 1), far('max', 2)] };
  }
  delete out.seats;
  delete out.entry;
  const first = progs.findIndex((p) => p.moves.count);
  if (first >= 0 && progs[first]!.entry !== undefined) out.entry = progs[first]!.entry! + line[first]!;
  const stock = progs.find((p) => p.stock)?.stock;
  if (stock) out.stock = stock;
  if (progs.some((p) => p.rotaryAxes)) out.rotaryAxes = true;
  if (head.pace) {
    // 608차: 폭은 프로그램마다 넣은 폭에서 시작하고, 같은 폭은 하나로 모은다
    const widths = new Map<string, NcWidth>();
    progs.forEach((p, k) => {
      const list = p.pace!.widths;
      for (const w of list.length ? list : [{ line: -1, dev: -1, cut: 0, rapid: 0, time: p.stats.time }]) {
        const key = `${w.dev} ${w.cut} ${w.rapid}`;
        const was = widths.get(key);
        if (was) was.time += w.time;
        else widths.set(key, { ...w, line: w.line < 0 ? -1 : w.line + line[k]! });
      }
    });
    out.pace = {
      accel: head.pace.accel,
      corner: head.pace.corner,
      extra: cat(progs.map((p) => p.pace!.extra)),
      added: progs.reduce((n, p) => n + p.pace!.added, 0),
      left: progs.reduce((n, p) => n + p.pace!.left, 0),
      widths: progs.some((p) => p.pace!.widths.length) ? [...widths.values()] : [],
      unread: progs.flatMap((p, k) => p.pace!.unread.map((l) => l + line[k]!)),
    };
  }
  const turning = progs.flatMap((p, k) => (p.turning ? { ...p.turning, slow: p.turning.slow.map((v, i) => (i % 2 ? v : v + line[k]!)), peakLine: p.turning.peakLine + line[k]! } : []));
  if (turning.length)
    out.turning = turning.reduce((a, b) => {
      const top = b.peak > a.peak ? b : a;
      return { rapid: a.rapid || b.rapid, time: a.time + b.time, fast: a.fast + b.fast, dim: a.dim + b.dim, held: a.held + b.held, slow: a.slow.concat(b.slow), peak: top.peak, peakLine: top.peakLine };
    });
  const list = <T>(of: (p: NcProgram, k: number) => readonly T[]): T[] => progs.flatMap((p, k) => [...of(p, k)]);
  const runs = list((p, k) => (p.compRuns ?? []).map((r) => ({ ...r, first: r.first + at[k]!, end: r.end + at[k]!, line: r.line + line[k]! })));
  if (runs.length) out.compRuns = runs;
  const lengths = list((p, k) => (p.hLengths ?? []).map((v, i) => (i % 3 ? v : v + at[k]!)));
  if (lengths.length) out.hLengths = lengths;
  const offs = list((p, k) => (p.offs ?? []).map((v, i) => (i % 2 ? v : v + at[k]!)));
  if (offs.length) out.offs = offs;
  const threads = list((p, k) => (p.threads ?? []).map((v) => v + at[k]!));
  if (threads.length) out.threads = threads;
  const grooves = list((p, k) => (p.grooves ?? []).map((v, i) => (i % 6 < 2 ? v + at[k]! : v)));
  if (grooves.length) out.grooves = grooves;
  const css = list((p, k) => (p.css ?? []).map((v, i) => (i % 3 ? v : v + at[k]!)));
  if (css.length) out.css = css;
  const taps = list((p, k) => (p.taps ?? []).map((v, i) => (i % 3 ? v : v + at[k]!)));
  if (taps.length) out.taps = taps;
  if (progs.some((p) => p.turns)) out.turns = cat(progs.map((p, k) => (p.turns ?? new Float64Array(0)).map((v, i) => (i % 5 ? v : v + at[k]!))));
  // 596차: 이은 자리도 나눌 만한 자리다. 원점 기록은 프로그램마다 처음 값에서 시작한다
  const inch = head.units === 'inch' ? 1 : 0;
  out.breaks = {
    at: list((p, k) => [...(k ? [BREAK_PROGRAM, line[k]!, at[k]!, -1, -1] : []), ...(p.breaks?.at ?? []).map((v, i) => (i % BREAK_ROW === 1 || (i % BREAK_ROW === 3 && v >= 0) ? v + line[k]! : i % BREAK_ROW === 2 || (i % BREAK_ROW === 4 && v >= 0) ? v + at[k]! : v))]),
    base: list((p, k) => [...(k ? [at[k]!, 0, 0, 0, inch] : []), ...(p.breaks?.base ?? []).map((v, i) => (i % BREAK_ROW ? v : v + at[k]!))]),
    next: [],
  };
  // 공작물을 처음에 한 번만 적은 프로그램에는 기록이 없다(heidenhain.ts) — 이으면 그것도 그 프로그램의 것이다
  const stocks = list((p, k) => (p.breaks?.stock ?? (p.stock ? [0, ...p.stock.min, ...p.stock.max] : [])).map((v, i) => (i % 7 ? v : v + at[k]!)));
  if (stocks.length) out.breaks.stock = stocks;
  if (progs.length < 2 && !progs[0]!.breaks) delete out.breaks;
  joinTables(out, progs, at);
  joinFaces(out, progs, at);
  joinNotes(out, progs, line);
  return out;
}

/** 공구는 번호로 합친다(지름·이름은 먼저 적은 것 — 해석기의 toolInfo와 같게) */
function joinTools(progs: readonly NcProgram[], line: readonly number[]): NcTool[] {
  const all = new Map<number, NcTool>();
  progs.forEach((p, k) => {
    for (const t of p.tools) {
      const u: NcTool = { ...t, firstLine: t.firstLine < 0 ? -1 : t.firstLine + line[k]!, ...(t.minZLine === undefined ? {} : { minZLine: t.minZLine + line[k]! }) };
      const was = all.get(t.number);
      if (!was) {
        all.set(t.number, u);
        continue;
      }
      for (const n of ['moveCount', 'feedLength', 'rapidLength', 'time'] as const) was[n] += u[n];
      if (was.firstLine < 0) was.firstLine = u.firstLine;
      was.diameter ??= u.diameter;
      was.name ??= u.name;
      if (!u.cutMin || !u.cutMax) continue;
      if (!was.cutMin || u.cutMin[2] < was.cutMin[2]) was.minZLine = u.minZLine;
      was.cutMin = u.cutMin.map((v, a) => Math.min(v, was.cutMin?.[a] ?? v)) as [number, number, number];
      was.cutMax = u.cutMax.map((v, a) => Math.max(v, was.cutMax?.[a] ?? v)) as [number, number, number];
    }
  });
  for (const t of all.values()) for (const k of ['diameter', 'name', 'minZLine'] as const) if (t[k] === undefined) delete t[k];
  return [...all.values()].sort((a, b) => (a.firstLine < 0 ? 1e15 : a.firstLine) - (b.firstLine < 0 ? 1e15 : b.firstLine) || a.number - b.number);
}

/** 곡선·꺾인 원호·공구 방향의 표 */
function joinTables(out: NcProgram, progs: readonly NcProgram[], at: readonly number[]): void {
  const some = <K extends 'splines' | 'bentArcs' | 'dirs'>(k: K): [NonNullable<NcProgram[K]>[], number[]] => {
    const have = progs.flatMap((p, i) => (p[k] ? [i] : []));
    return [have.map((i) => progs[i]![k]!), have.map((i) => at[i]!)];
  };
  const [sp, sat] = some('splines');
  if (sp.length) {
    const start = (k: 'ctrlStart' | 'knotStart' | 'paramStart', n: number[]): Uint32Array => cat([...sp.map((s) => s[k].subarray(0, s.count)), Uint32Array.of(0)], [...offsets(n), n.reduce((a, b) => a + b, 0)]);
    out.splines = {
      count: sp.reduce((n, s) => n + s.count, 0),
      move: cat(sp.map((s) => s.move), sat),
      moves: cat(sp.map((s) => s.moves)),
      degree: cat(sp.map((s) => s.degree)),
      ctrlStart: start('ctrlStart', sp.map((s) => s.weight.length)),
      knotStart: start('knotStart', sp.map((s) => s.knots.length)),
      paramStart: start('paramStart', sp.map((s) => s.param.length)),
      ctrl: cat(sp.map((s) => s.ctrl)),
      weight: cat(sp.map((s) => s.weight)),
      knots: cat(sp.map((s) => s.knots)),
      param: cat(sp.map((s) => s.param)),
    };
  }
  const [bent, bat] = some('bentArcs');
  if (bent.length)
    out.bentArcs = {
      count: bent.reduce((n, b) => n + b.count, 0),
      move: cat(bent.map((b) => b.move), bat),
      moves: cat(bent.map((b) => b.moves)),
      center: cat(bent.map((b) => b.center)),
      normal: cat(bent.map((b) => b.normal)),
      sweep: cat(bent.map((b) => b.sweep)),
    };
  const [dirs, dat] = some('dirs');
  if (dirs.length) {
    const kin = dirs.find((d) => d.kin)?.kin;
    out.dirs = {
      count: dirs.reduce((n, d) => n + d.count, 0),
      move: cat(dirs.map((d) => d.move), dat),
      end: cat(dirs.map((d) => d.end), dat),
      dir: cat(dirs.map((d) => d.dir)),
      ...(kin ? { kin } : {}),
      ...(dirs.some((d) => d.ang) ? { ang: cat(dirs.map((d) => d.ang ?? new Float64Array(d.count * 3).fill(NaN))) } : {}),
      ...(dirs.some((d) => d.why) ? { why: cat(dirs.map((d) => d.why ?? new Uint8Array(d.count))) } : {}),
    };
  }
}

/** 면(faces.ts): 방향이나 각과 작업 좌표계가 같은 면은 하나로 */
function joinFaces(out: NcProgram, progs: readonly NcProgram[], at: readonly number[]): void {
  if (!progs.some((p) => p.faces)) return;
  const list: NcFace[] = [];
  const ids = new Map<string, number>();
  const move: number[] = [];
  const face: number[] = [];
  const up: NcFace = { dir: [0, 0, 1], wcs: -1, top: 0 };
  progs.forEach((p, k) => {
    const f = p.faces ?? { move: [0], face: [0], list: [up] };
    const to = f.list.map((x, i) => {
      const key = i ? [x.wcs, ...(x.turn ?? x.dir).map((v) => Math.round(v * 1e5) + 0), x.turn ? 't' : ''].join() : '';
      let id = ids.get(key);
      if (id === undefined) {
        ids.set(key, (id = list.length));
        list.push({ ...x });
      } else if (x.frame && list[id]!.frame) {
        const inv = invertAffine(Float64Array.from(list[id]!.frame!));
        const o = [0, 0, 0];
        if (inv) applyAffine(inv, x.frame.slice(9), o);
        list[id]!.top = Math.max(list[id]!.top, o[2]! + x.top);
      }
      return id;
    });
    for (let i = 0; i < f.move.length; i++) {
      const id = f.face[i]! < 0 ? -1 : to[f.face[i]!]!;
      if (face[face.length - 1] === id) continue;
      move.push(f.move[i]! + at[k]!);
      face.push(id);
    }
  });
  const loose = progs.flatMap((p, k) => (p.faces?.loose ? [p.faces.loose.map((v, i) => (i % 5 ? v : v + at[k]!))] : []));
  out.faces = { move: Int32Array.from(move), face: Int32Array.from(face), list, ...(loose.length ? { loose: cat(loose) } : {}) };
}

/**
 * 추정 안전 높이(G28·G53 — emitter.ts fixMachine)는 프로그램마다 제 가장 높은 곳에서 정했다: 모두 가장 높은 것으로 맞춘다(하나로 합친 글을 읽은 것과 같게). 길이와 시간도 그만큼.
 * 추정 높이는 그 프로그램의 어느 점보다 여유만큼 높으므로 값으로 알아본다
 */
function liftSafe(progs: readonly NcProgram[]): void {
  // 안전 높이로 옮기는 축: 밀링은 Z, 선반은 X·Z
  for (const a of progs[0]!.lathe ? [0, 2] : [2]) {
    const margin = progs[0]!.units === 'inch' ? 1 : 25;
    const tops = progs.map((p) => {
      let top = p.bounds?.max[a] ?? -Infinity;
      for (let i = 0; i < p.holes.count; i++) top = Math.max(top, p.holes.top[i * 3 + a]!);
      return Number.isFinite(top) ? top + margin : margin;
    });
    const to = tops.reduce((x, y) => Math.max(x, y));
    progs.forEach((p, k) => {
      if (to - tops[k]! < 1e-9 || !p.moves.flags.some((f) => f & FLAG_MACHINE_EST)) return;
      undoPace(p);
      const { moves: m, arcs, stats } = p;
      const q = m.points;
      const tools = new Map(p.tools.map((t) => [t.number, t]));
      const len = (i: number): number => {
        const o = i * 3;
        const g = m.arc[i]!;
        return m.kind[i] === MOVE_ARC && g >= 0
          ? arcLength(q.subarray(o, o + 3), q.subarray(o + 3, o + 6), arcs.center.subarray(g * 3, g * 3 + 3), arcs.plane[g]!, arcs.sweep[g]!)
          : Math.hypot(q[o + 3]! - q[o]!, q[o + 4]! - q[o + 1]!, q[o + 5]! - q[o + 2]!);
      };
      const was = tops[k]!;
      let from = Math.abs(q[a]! - was) < 1e-9;
      for (let i = 0; i < m.count; i++) {
        const end = Math.abs(q[i * 3 + 3 + a]! - was) < 1e-9;
        if (from || end) {
          // 출발점은 앞 이동에서 이미 옮겼다(첫 이동은 여기서) — 옮기기 전 길이는 옛 값으로 잰다
          if (from) q[i * 3 + a] = was;
          const old = len(i);
          if (from) q[i * 3 + a] = to;
          if (end) q[i * 3 + 3 + a] = to;
          const d = len(i) - old;
          const rapid = m.kind[i] === MOVE_RAPID;
          const rate = rapid ? stats.rapidFeed : m.flags[i]! & FLAG_INVERSE_TIME ? 0 : m.feed[i]! * (m.flags[i]! & FLAG_PER_REV ? Math.abs(m.spindle[i]!) : 1);
          const dt = rate > 0 ? (d / rate) * 60 : 0;
          stats[rapid ? 'rapidLength' : 'feedLength'] += d;
          stats[rapid ? 'rapidTime' : 'feedTime'] += dt;
          stats.time += dt;
          m.time[i]! += dt;
          const t = tools.get(m.tool[i]!);
          if (t) {
            t[rapid ? 'rapidLength' : 'feedLength'] += d;
            t.time += dt;
          }
        }
        from = end;
      }
      applyPace(p);
    });
  }
}

/** 경고와 알림: 줄은 이은 글의 줄로, 같은 글은 하나로 */
function joinNotes(out: NcProgram, progs: readonly NcProgram[], line: readonly number[]): void {
  const all = new Map<string, NcWarningItem>();
  progs.forEach((p, k) => {
    for (const w of p.warningItems ?? []) {
      const lines = w.lines.map((l) => l + line[k]!);
      const was = all.get(w.text);
      if (!was) all.set(w.text, { ...w, line: w.line < 0 ? -1 : w.line + line[k]!, lines });
      else {
        was.count += w.count;
        was.lines = was.lines.concat(lines);
      }
    }
  });
  out.warningItems = [...all.values()];
  out.warnings = out.warningItems.map((w) => `${w.line < 0 ? '' : `${w.line + 1}번 줄: `}${w.text}${w.count > 1 ? ` (모두 ${w.count}번)` : ''}`);
  const at = offsets(progs.map((p) => p.moves.count));
  const notices = new Map<string, NcNotice>();
  for (const [k, p] of progs.entries())
    for (const n of p.notices ?? []) {
      const was = notices.get(n.kind + (n.dialect ?? ''));
      if (!was) notices.set(n.kind + (n.dialect ?? ''), { ...n, ...(n.cut ? { cut: { moves: at[k]! + n.cut.moves, line: line[k]! + n.cut.line, lines: out.source.lineCount } } : {}) });
      else if (n.programs) was.programs = [...new Set([...(was.programs ?? []), ...n.programs])];
    }
  if (notices.size) out.notices = [...notices.values()];
  else delete out.notices;
}
