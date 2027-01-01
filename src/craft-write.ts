/**
 * 646차: 지은 길(craft.ts)을 컨트롤러의 글로(순수 셈). 줄을 적는 것은 남은 살 깎기와 같은 nc-write.ts다.
 *
 * - 공구를 기계 끝까지 올리고, 부르고, 원점과 회전수를 켜고, X · Y로 간 뒤에 길이 보정을 켜며 안전 높이로 내려온다. 공구가 같으면 갈지 않는다.
 * - 가공 사이는 늘 안전 높이로 건너간다. 이송으로 바꾸는 높이(near)는 그 자리의 윗면에서 잰 것이다.
 * - 구멍은 사이클로 적는다(G81 · G83, CYCLE81 · CYCLE83, CYCL DEF 200). 사이클이 없는 GRBL에서만 풀어 적는다.
 * - 프로그램 번호(O)는 넣지 않는다: 기계에 있는 다른 프로그램을 덮을 수 있다.
 *
 * 일의 양: 이동 수.
 */
import { drills, lowOf, type CraftCut, type CraftJob, type CraftPart } from './craft';
import { MOVE_FEED, MOVE_RAPID, type NcDialect } from './model';
import { NcWriter, type Planned } from './nc-write';

export const CRAFT_DIALECTS = ['fanuc', 'haas', 'siemens', 'heidenhain', 'linuxcnc', 'mach3', 'grbl'] as const;
export type CraftDialect = (typeof CRAFT_DIALECTS)[number] & NcDialect;
export interface CraftHead {
  dialect: CraftDialect;
  inch: boolean;
  /** G54 … G59. 비우면 적지 않는다(Heidenhain은 켜진 프리셋) */
  wcs: string;
  /** 절삭유(M8) */
  cool: boolean;
}
/** 가공 하나의 글: 줄의 범위 [처음, 끝)와 적으려던 이동의 범위 */
interface CraftBlock {
  part: number;
  from: number;
  to: number;
  plan: [number, number];
  /** 구멍의 사이클 줄 [처음, 끝) */
  holes: [number, number] | null;
}
export interface CraftText {
  text: string;
  plan: Planned[];
  blocks: CraftBlock[];
  /** 공구를 갈아 끼우는 수 */
  changes: number;
}
const NAMES: Record<CraftPart['kind'], string> = { face: 'FACE', pocket: 'RECT POCKET', round: 'ROUND POCKET', boss: 'RECT OUTSIDE', disc: 'ROUND OUTSIDE', bolt: 'BOLT CIRCLE', grid: 'HOLE GRID', outline: 'OUTSIDE FROM DRAWING', cavity: 'POCKET FROM DRAWING', marks: 'HOLES FROM DRAWING', line: 'LINE FROM DRAWING', edge: 'CHAMFER FROM DRAWING' };
const TOOLS = { spot: 'SPOT DRILL', drill: 'DRILL', peck: 'DRILL' } as const;

/** 원호가 현에서 부푼 만큼 */
const flat = (a: { cx: number; cy: number; sweep: number }, x: number, y: number): number => Math.hypot(x - a.cx, y - a.cy) * (1 - Math.cos(Math.min(Math.PI, Math.abs(a.sweep)) / 2));
/** cuts는 차례로. 공구마다 M6까지 새로 부른다 */
export function writeCraft(job: CraftJob, cuts: readonly CraftCut[], h: CraftHead): CraftText {
  const [hei, sie, grbl] = [h.dialect === 'heidenhain', h.dialect === 'siemens', h.dialect === 'grbl'];
  const w = new NcWriter(hei, sie, h.inch);
  const { num, plain, at } = { num: (v: number) => w.num(v), plain: (v: number) => w.plain(v), at: (v: number) => w.at(v) };
  const put = (...l: string[]): void => w.put(...l);
  const { stock } = job;
  const c = job.origin === 'corner' ? 0 : -0.5;
  const safe = at(job.safe);
  const lift = hei ? ['L Z+0 R0 FMAX M91'] : sie ? ['SUPA G0 Z0 D0'] : grbl ? [] : h.dialect === 'linuxcnc' ? ['G53 G0 Z0.'] : ['G91 G28 Z0.', 'G90'];
  const title = [`STOCK X${plain(at(stock.x * c))} Y${plain(at(stock.y * c))} Z${plain(at(stock.bottom))} TO X${plain(at(stock.x * (c + 1)))} Y${plain(at(stock.y * (c + 1)))} Z${plain(at(stock.top))}`, `ORIGIN ${job.origin === 'corner' ? 'FRONT LEFT CORNER' : 'CENTER'} OF STOCK`, 'RUN ONCE IN THE AIR FIRST', ...(hei || sie ? [] : [`CONTROLLER ${h.dialect.toUpperCase()}`])];

  // ── 머리 ──
  if (hei) {
    put(`BEGIN PGM CRAFT ${h.inch ? 'INCH' : 'MM'}`, `BLK FORM 0.1 Z X${num(stock.x * c)} Y${num(stock.y * c)} Z${num(stock.bottom)}`, `BLK FORM 0.2 X${num(stock.x * (c + 1))} Y${num(stock.y * (c + 1))} Z${num(stock.top)}`);
    put(...title.map((t) => w.say(t)), ...lift);
  } else {
    if (!sie) put('%');
    put(...title.map((t) => w.say(t)));
    put(sie ? `${h.inch ? 'G700' : 'G710'} G90 G17 G40 G94` : `${h.inch ? 'G20' : 'G21'} G90 G17 G40 ${grbl ? '' : 'G80 '}G49 G94`);
    if (h.dialect === 'linuxcnc' || h.dialect === 'mach3') put('G91.1');
    put(...lift);
  }

  // ── 가공 ──
  const blocks: CraftBlock[] = [];
  let tool: CraftPart['tool'] | null = null;
  let changes = 0;
  for (const cut of cuts) {
    const p = job.parts[cut.part]!;
    const t = p.tool;
    const [x, y] = [at(cut.x), at(cut.y)];
    const fresh = tool?.call !== t.call;
    if (fresh && tool) {
      // 앞 공구를 물리고 갈아 끼운다
      if (hei) put(...(h.cool ? ['L M9'] : []), 'L M5', ...lift);
      else put(...(h.cool ? ['M9'] : []), 'M5', ...lift);
    }
    if (fresh) {
      changes++;
      // 날의 온 각은 깎기 탭이 읽는다(sim/tool.ts TIP=). 끝 지름은 사람이 공구를 고를 때 본다
      const dia = `D${plain(t.dia)} ${drills(p.kind) ? TOOLS[p.cycle] : t.cone ? `CHAMFER MILL TIP=${plain(t.cone.point)}${t.cone.tip ? ` FLAT=${plain(t.cone.tip)}` : ''}` : 'END MILL'}`;
      const number = /^\d+$/.test(t.call);
      if (hei) {
        put(`TOOL CALL ${number ? Number(t.call) : `"${t.call}"`} Z S${plain(t.spin)} ${w.say(dia)}`, `L X${num(x)} Y${num(y)} R0 FMAX M3`, `L Z${num(safe)} R0 FMAX${h.cool ? ' M8' : ''}`);
      } else {
        if (grbl) put(w.say(dia));
        else if (sie) put(`${number ? `T${Number(t.call)}` : `T="${t.call}"`} ${w.say(dia)}`, 'M6');
        else put(`T${Number(t.call)} M6 ${w.say(`T${Number(t.call)} ${dia}`)}`);
        if (h.wcs) put(h.wcs);
        put(`S${plain(t.spin)} M3`);
        if (grbl) put(`G0 Z${num(safe)}`, `G0 X${num(x)} Y${num(y)}`);
        else if (sie) put(`G0 X${num(x)} Y${num(y)}`, `G0 Z${num(safe)} D1`);
        else put(`G0 X${num(x)} Y${num(y)}`, `G43 H${t.h ?? Number(t.call)} Z${num(safe)}`);
        if (h.cool) put('M8');
      }
      w.now = { x, y, z: safe };
    } else if (tool!.spin !== t.spin) put(hei ? `TOOL CALL S${plain(t.spin)}` : `S${plain(t.spin)}`);
    tool = t;
    const block: CraftBlock = { part: cut.part, from: w.lines.length, to: 0, plan: [w.plan.length, 0], holes: null };
    put(w.say(`${blocks.length + 1} ${NAMES[p.kind]} Z${plain(at(lowOf(p, cut)))}`));
    w.go(MOVE_RAPID, w.now.x, w.now.y, safe, 0);
    w.go(MOVE_RAPID, x, y, safe, 0);
    if (cut.holes.length) block.holes = drill(w, cut, p, h.dialect, safe);
    else {
      w.go(MOVE_RAPID, x, y, at(cut.near), 0);
      for (const s of cut.steps) {
        const [u, v, z] = [at(s.x), at(s.y), at(s.z)];
        const feed = s.how === 1 ? t.plunge : t.feed;
        const { now } = w;
        if (!s.how) w.go(MOVE_RAPID, u, v, z, 0);
        else if (!s.arc || Math.hypot(u - now.x, v - now.y) <= 2 * 10 ** -w.digits || flat(s.arc, s.x, s.y) < 0.4 * 10 ** -w.digits) w.go(MOVE_FEED, u, v, z, feed);
        else if (z === now.z) w.bend(s.x, s.y, s.z, s.arc, feed);
        else if (cut.draw && Math.abs(s.arc.sweep) !== Math.PI / 2) w.coil(s.x, s.y, z, s.arc, feed);
        else {
          // 비스듬히 도는 4분의 1바퀴: 적은 자리를 적은 중심 둘레로 꼭 90도 돌리면 끝점도 적을 자리에 떨어진다
          const [cx, cy, d] = [at(s.arc.cx), at(s.arc.cy), Math.sign(s.arc.sweep)];
          w.go(2, at(cx - d * (now.y - cy)), at(cy + d * (now.x - cx)), z, feed, { cx, cy, sweep: (d * Math.PI) / 2 });
        }
      }
    }
    w.go(MOVE_RAPID, w.now.x, w.now.y, safe, 0);
    [block.to, block.plan[1]] = [w.lines.length, w.plan.length];
    blocks.push(block);
  }

  // ── 끝 ──
  if (hei) put(...(h.cool ? ['L M9'] : []), 'L M5', ...lift, 'L M30', w.lines[0]!.replace('BEGIN', 'END'));
  else put(...(h.cool ? ['M9'] : []), 'M5', ...lift, 'M30', ...(sie ? [] : ['%']));
  // Heidenhain: 앞줄이 ~로 끝나면 한 블록의 이어진 줄이라 번호가 없다
  let n = -1;
  const rows = hei ? w.lines.map((l, k) => (k && w.lines[k - 1]!.endsWith('~') ? `  ${l}` : `${++n} ${l}`)) : w.lines;
  return { text: `${rows.join('\r\n')}\r\n`, plan: w.plan, blocks, changes };
}

/** 구멍들. 공구는 첫 구멍의 위 안전 높이에 있다. 사이클 줄의 범위를 돌려준다(GRBL은 풀어 적어 null) */
function drill(w: NcWriter, cut: CraftCut, p: CraftPart, dialect: CraftDialect, safe: number): [number, number] | null {
  const num = (v: number): string => w.num(v);
  const list = cut.holes.map(([x, y]) => [w.at(x), w.at(y)] as const);
  const [r, z, top] = [w.at(cut.near), w.at(p.floor), w.at(cut.top)];
  const gap = w.at(r - top);
  const peck = p.cycle === 'peck' ? w.at(p.q) : 0;
  const from = w.lines.length;
  if (dialect === 'grbl') {
    for (const [x, y] of list) {
      w.go(MOVE_RAPID, x, y, safe, 0);
      w.go(MOVE_RAPID, x, y, r, 0);
      // 깊은 구멍: 한 번 들어갈 때마다 밖으로 나와 칩을 털고, 깎은 바닥의 gap 위까지 급속으로
      const n = peck ? Math.max(1, Math.ceil((r - z) / peck - 1e-9)) : 1;
      for (let k = 1; k <= n; k++) {
        const low = k === n ? z : w.at(r - peck * k);
        if (k > 1) w.go(MOVE_RAPID, x, y, w.at(Math.min(r, r - peck * (k - 1) + gap)), 0);
        w.go(MOVE_FEED, x, y, low, p.tool.plunge);
        w.go(MOVE_RAPID, x, y, k === n ? safe : r, 0);
      }
    }
    return null;
  }
  if (dialect === 'siemens') {
    w.put(w.f(p.tool.plunge).trim());
    const depth = `${num(safe)},${num(top)},${num(gap)},${num(z)}`;
    w.put(peck ? `MCALL CYCLE83(${depth},,,${num(peck)},0,0,0,1,1)` : `MCALL CYCLE81(${depth})`);
    for (const [x, y] of list) w.put(`X${num(x)} Y${num(y)}`);
    w.put('MCALL');
  } else if (dialect === 'heidenhain') {
    w.put('CYCL DEF 200 DRILLING ~', `Q200=${num(gap)} ;SET-UP CLEARANCE ~`, `Q201=${num(w.at(z - top))} ;DEPTH ~`, `Q206=${num(w.rate(p.tool.plunge))} ;FEED RATE FOR PLNGNG ~`, `Q202=${num(peck || w.at(top - z))} ;PLUNGING DEPTH ~`, `Q210=+0 ;DWELL TIME AT TOP ~`, `Q203=${num(top)} ;SURFACE COORDINATE ~`, `Q204=${num(w.at(safe - top))} ;2ND SET-UP CLEARANCE ~`, `Q211=+0 ;DWELL TIME AT DEPTH`);
    for (const [x, y] of list) w.put(`L X${num(x)} Y${num(y)} R0 FMAX M99`);
  } else {
    const [x, y] = list[0]!;
    w.put(`G98 ${peck ? 'G83' : 'G81'} X${num(x)} Y${num(y)} Z${num(z)} R${num(r)}${peck ? ` Q${num(peck)}` : ''}${w.f(p.tool.plunge)}`);
    for (const [u, v] of list.slice(1)) w.put(`X${num(u)} Y${num(v)}`);
    w.put('G80');
  }
  const [x, y] = list[list.length - 1]!;
  w.now = { x, y, z: safe };
  return [from, w.lines.length];
}
