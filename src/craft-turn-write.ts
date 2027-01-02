/**
 * 647차: 지은 선반의 길(craft-turn.ts)을 컨트롤러의 글로(순수 셈).
 *
 * - 공구마다: 부르고, 공구를 바꾸는 자리로 간 뒤 가장 빠른 회전수를 막고(`G50 S` · `G96 D` · `LIMS=`) 주축을 켠다. 가공이 끝나면 늘 그 자리로 돌아온다.
 * - 단순 · 복합 사이클(G71 · G76 …)을 쓰지 않고 이동으로 적는다: 사이클은 컨트롤러와 매개변수마다 물러나는 길과 마지막 층이 다르다. 나사만 한 줄씩 동기 이동(`G32` · `G33 K`)이다.
 * - 이송은 한 바퀴에 나아가는 거리(`G99` · `G95`)다. 바뀔 때만 적는다. Fanuc과 Haas의 `G32 F`는 이송의 F와 한 모달이므로 나사 뒤에는 다시 적는다.
 * - 노즈 반지름은 길에 이미 들었다. `G41` · `G42`는 쓰지 않는다. 지름 지령인지 반지름 지령인지와 함께 머리에 적는다.
 * - 652차: 돌려 물린 부품이면 머리에 멈춤쇠의 Z를 적는다(원점은 다 깎은 길이에서 잰 것이다).
 * - 프로그램 번호(O)는 넣지 않는다: 기계에 있는 다른 프로그램을 덮을 수 있다.
 *
 * 일의 양: 이동 수.
 */
import type { TurnCraftJob, TurnCraftPart, TurnCut } from './craft-turn';
import type { NcDialect } from './model';

export const TURN_CRAFT_DIALECTS = ['fanuc', 'haas', 'siemens', 'linuxcnc'] as const;
export type TurnCraftDialect = (typeof TURN_CRAFT_DIALECTS)[number] & NcDialect;
export interface TurnCraftHead {
  dialect: TurnCraftDialect;
  inch: boolean;
  /** 지름 지령(아니면 반지름 — LinuxCNC의 G8, Sinumerik의 DIAMOF에서만) */
  diameter: boolean;
  /** G54 … G59. 비우면 적지 않는다 */
  wcs: string;
  cool: boolean;
  /** 660차: 규격의 이름과 그 치수들(craft-sizes.ts headOf). 머리의 맨 앞에 적는다 */
  size?: readonly string[];
}
/** 적으려던 이동 하나. x는 반지름 */
interface TurnPlanned {
  /** 0 급속, 1 이송, 2 나사 */
  how: 0 | 1 | 2;
  x: number;
  z: number;
  feed: number;
  arc?: { cx: number; cz: number; sweep: number };
}
export interface TurnCraftText {
  text: string;
  plan: TurnPlanned[];
  /** 가공마다: 줄의 범위 [처음, 끝)와 적으려던 이동의 범위 */
  blocks: { part: number; from: number; to: number; plan: [number, number] }[];
  changes: number;
}
const NAMES: Record<TurnCraftPart['kind'], string> = { face: 'FACE', rough: 'ROUGH', finish: 'FINISH', drill: 'DRILL', groove: 'GROOVE', thread: 'THREAD', part: 'CUT OFF' };

export function writeTurn(job: TurnCraftJob, cuts: readonly TurnCut[], h: TurnCraftHead): TurnCraftText {
  const sie = h.dialect === 'siemens';
  const lcnc = h.dialect === 'linuxcnc';
  const digits = h.inch ? 4 : 3;
  const step = 10 ** -digits;
  const by = h.diameter ? 2 : 1;
  const lines: string[] = [];
  const plan: TurnPlanned[] = [];
  const put = (...l: string[]): void => {
    for (const x of l) lines.push(x);
  };
  const say = (x: string): string => (sie ? `; ${x}` : `(${x})`);
  /** 적을 자리로 */
  const at = (v: number): number => Number(v.toFixed(digits)) + 0;
  const num = (v: number): string => ((q) => (sie || q.includes('.') ? q : `${q}.`))(String(at(v)));
  const plain = (v: number): string => String(Number(v.toFixed(4)));
  /** 이송과 리드: 자리의 끝자리로 줄이지 않는다(1인치 14산은 0.071429다) */
  const pace = (v: number): number => Number(v.toFixed(6));
  const fine = (v: number): string => ((q) => (sie || q.includes('.') ? q : `${q}.`))(String(pace(v)));
  /** 적는 X(지름이나 반지름)의 자리에서 반올림한 반지름 */
  const ex = (x: number): number => at(x * by) / by;
  const word = (x: number): string => `X${num(x * by)}`;
  let now = { x: NaN, z: NaN };
  let feed = NaN;
  const go = (how: 0 | 1 | 2, x: number, z: number, f: number, arc?: TurnPlanned['arc']): void => {
    const [u, v] = [ex(x), at(z)];
    if (u === now.x && v === now.z) return;
    const move: TurnPlanned = { how, x: u, z: v, feed: how ? pace(f) : 0 };
    const to = `${u !== now.x ? ` ${word(u)}` : ''}${v !== now.z ? ` Z${num(v)}` : ''}`;
    if (how === 2) {
      put(h.dialect === 'fanuc' || h.dialect === 'haas' ? `G32${to} F${fine(f)}` : `G33${to} K${fine(f)}`);
      feed = NaN;
    } else {
      const e = how && f !== feed ? ` F${fine(f)}` : '';
      if (how) feed = f;
      if (arc) {
        // 두 끝까지의 반지름이 가장 가까운 중심을 고른다(한 칸 가까이 어긋나면 알람을 내는 기계가 있다)
        let best = { cx: now.x + at(arc.cx - now.x), cz: at(at(now.z) + at(arc.cz - now.z)) };
        let least = Infinity;
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            const [cx, cz] = [now.x + at(arc.cx - now.x + i * step), now.z + at(arc.cz - now.z + j * step)];
            const off = 10 * Math.max(0, Math.abs(Math.hypot(now.x - cx, now.z - cz) - Math.hypot(u - cx, v - cz)) - 0.7 * step) + Math.hypot(cx - arc.cx, cz - arc.cz);
            if (off < least - 1e-12) [best, least] = [{ cx, cz }, off];
          }
        move.arc = { ...best, sweep: arc.sweep };
        put(`${arc.sweep > 0 ? 'G3' : 'G2'} ${word(u)} Z${num(v)} I${num(best.cx - now.x)} K${num(best.cz - now.z)}${e}`);
      } else put(`${how ? 'G1' : 'G0'}${to}${e}`);
    }
    plan.push(move);
    now = { x: u, z: v };
  };

  // ── 머리 ──
  const { stock } = job;
  if (!sie) put('%');
  put(
    ...(h.size ?? []).map(say),
    say(`${stock.left ? 'PART TURNED AROUND - MAX ' : 'STOCK '}D${plain(stock.outer)}${stock.inner ? ` BORE D${plain(stock.inner)}` : ''} Z${plain(at(stock.front - stock.length))} TO Z${plain(at(stock.front))}`),
    ...(stock.left ? [say(`PART STOP AT Z${plain(at(stock.front - stock.length))}`)] : []),
    say(`CHUCK JAWS AT Z${plain(at(stock.front - stock.length + stock.grip))}`),
    say(h.diameter ? 'X IS DIAMETER' : 'X IS RADIUS'),
    say('NOSE RADIUS IS IN THE PATH - NO G41 G42'),
    say('RUN ONCE IN THE AIR FIRST'),
  );
  if (!sie) put(say(`CONTROLLER ${h.dialect.toUpperCase()}`));
  if (sie) put(`${h.inch ? 'G700' : 'G710'} G18 G40 G90 G95 ${h.diameter ? 'DIAMON' : 'DIAMOF'}`);
  else if (lcnc) put(`${h.inch ? 'G20' : 'G21'} G18 G40 G80 G90 G91.1 G95 ${h.diameter ? 'G7' : 'G8'}`);
  else put(`${h.inch ? 'G20' : 'G21'} G18 G40 G80 G99`);
  if (h.wcs) put(h.wcs);

  // ── 가공 ──
  const blocks: TurnCraftText['blocks'] = [];
  const home = { x: job.safe.dia / 2, z: job.safe.z };
  let tool: TurnCraftPart['tool'] | null = null;
  let changes = 0;
  for (const cut of cuts) {
    const p = job.parts[cut.part]!;
    const t = p.tool;
    put(say(`${blocks.length + 1} ${NAMES[p.kind]}${p.kind === 'rough' || p.kind === 'finish' || p.kind === 'thread' ? (p.side === 'in' ? ' INSIDE' : ' OUTSIDE') : ''}`));
    if (tool?.call !== t.call) {
      if (tool && h.cool) put('M9');
      changes++;
      const off = t.offset ?? t.call;
      // 648차: 저장한 파일을 다시 열어도 깎기 탭이 바와 드릴의 끝을 안다(sim/turn-setup.ts가 읽는다)
      const bar = p.side === 'in' && t.bar > 0 ? ` BAR=${plain(t.bar)}` : '';
      const about = p.kind === 'drill' ? `DRILL_${plain(t.dia)} TIP=${plain(t.angle)}` : p.kind === 'groove' || p.kind === 'part' ? `GROOVE W=${plain(t.width)} R${plain(t.r)} SET AT CHUCK SIDE EDGE` : p.kind === 'thread' ? `${p.side === 'in' ? 'ID' : 'OD'} THREAD SET AT TIP CENTER${bar}` : `${p.side === 'in' && p.kind !== 'face' ? 'BORING' : t.way === 'front' ? 'OD TURN TO FRONT' : 'OD TURN'} CR=${plain(t.r)}${p.kind === 'face' ? '' : bar}`;
      if (sie) put(`T${t.call} D${off} ${say(about)}`);
      else if (lcnc) put(`T${t.call} M6 G43 H${off} ${say(`T${t.call} ${about}`)}`);
      else put(`T${String(t.call).padStart(2, '0')}${String(off).padStart(2, '0')} ${say(about)}`);
    }
    const same = tool && tool.call === t.call && tool.css === t.css && tool.speed === t.speed && tool.max === t.max;
    if (!same) {
      if (!t.css) put(`G97 S${plain(t.speed)} M3`);
      else if (sie) put(`LIMS=${plain(t.max!)}`, `G96 S${plain(t.speed)} M3`);
      else if (lcnc) put(`G96 D${plain(t.max!)} S${plain(t.speed)} M3`);
      else put(`G50 S${plain(t.max!)}`, `G96 S${plain(t.speed)} M3`);
    }
    if (h.cool && tool?.call !== t.call) put('M8');
    // Sinumerik의 G96 · G97은 이송의 단위를 바꾸지 않지만, 공구를 바꾼 뒤에는 이송을 다시 적는다
    feed = NaN;
    if (tool?.call !== t.call) now = { x: NaN, z: NaN };
    tool = t;
    const block = { part: cut.part, from: lines.length, to: 0, plan: [plan.length, 0] as [number, number] };
    go(0, home.x, home.z, 0);
    for (const m of cut.steps) go(m.how, m.x, m.z, m.how === 2 ? p.pitch : t.feed, m.arc);
    go(0, home.x, home.z, 0);
    [block.to, block.plan[1]] = [lines.length, plan.length];
    blocks.push(block);
  }
  put(...(h.cool ? ['M9'] : []), 'M5', 'M30', ...(sie ? [] : ['%']));
  return { text: `${lines.join('\r\n')}\r\n`, plan, blocks, changes };
}
