/**
 * 641차: 남은 살을 마저 깎는 새 프로그램의 글(순수 셈 — 길은 rest.ts, 화면은 src/app/rest-ui.ts).
 *
 * 본 프로그램의 바이트는 고치지 않고 새 파일 하나를 짓는다. 공구를 올리는 줄 · 작업 좌표계 · 단위 · 길이 보정을 쓰는지 · 절삭유는 본 프로그램이 그 윤곽을 돌 때의 것 그대로다(616차 restart.ts의 상태 모으기).
 * 그 상태를 확신할 수 없으면(변수 · 모르는 코드 · 원점을 바꾸는 줄) 짓지 않고 까닭을 준다. 프로그램 번호(O)는 넣지 않는다: 본 프로그램과 같은 번호로 기계에 넣으면 본 프로그램을 덮는다.
 *
 * 지은 뒤 다시 읽어, 적으려던 이동(plan)과 하나하나 같고 공구 · 좌표계 · 길이 보정 · 회전수 · 이송이 정한 값일 때만 낸다(sameRest). 벽과 소재에 대한 확인은 rest.ts checkRest가 한다.
 *
 * 일의 양: 이동 수 + 본 프로그램의 줄 수.
 */
import { FLAG_MACHINE_EST, FLAG_START_EST, FLAG_TOOL_LENGTH, MOVE_ARC, MOVE_FEED, MOVE_RAPID } from './model';
import type { RestCut } from './rest';
import { liftOf, survey, type Kept, type RestartDoc, type Why } from './restart';
import { lineRange, sourceLine } from './text';

export interface RestTool {
  /** 공구 번호나 이름, 길이 보정 번호(비우면 공구 번호) */
  call: string;
  h: number | null;
  dia: number;
  spin: number;
  /** 옆으로 깎는 이송과 내려가는 이송(1분에) */
  feed: number;
  plunge: number;
  /** 안전 높이와, 이송으로 내려가기 시작하는 높이 */
  safe: number;
  near: number;
}
/** 적으려던 이동 하나 */
interface Planned {
  kind: number;
  x: number;
  y: number;
  z: number;
  feed: number;
  arc?: { cx: number; cy: number; sweep: number };
}
export interface RestText {
  text: string;
  plan: Planned[];
  notes: Why[];
  /** 길이 보정 번호(쓰지 않으면 null) */
  h: number | null;
}

const MANY_WCS = '작업 좌표계를 둘 이상 쓰는 프로그램입니다. 부품 하나만 깎는 프로그램에서 지으십시오.';
const NEED_H = '본 프로그램이 공구 번호와 다른 길이 보정 번호(H)를 씁니다. 새 공구의 길이 보정 번호를 넣으십시오.';
const TAKEN_H = (h: number, tool: number): string => `H${h}은(는) 본 프로그램의 T${tool}이(가) 쓰는 길이 보정 번호입니다. 새 공구의 길이를 거기 넣으면 본 프로그램이 그 길이로 깎습니다. 다른 번호를 넣으십시오.`;
const OWN_H = (tool: number, h: string): string => `본 프로그램은 T${tool}에 ${h}을(를) 씁니다. 같은 공구이니 같은 길이 보정 번호를 넣으십시오.`;
const NAME_ONLY = '이 컨트롤러에서는 공구를 번호로 부릅니다. 공구 번호를 넣으십시오.';
const NO_UNITS = '본 프로그램에 단위(G20 · G21)를 적은 줄이 없어 새 프로그램에도 적지 않았습니다. 기계의 단위를 확인하십시오.';
const NO_WCS = '본 프로그램에 작업 좌표계를 적은 줄이 없어 새 프로그램에도 적지 않았습니다. 같은 원점이 켜져 있는지 확인하십시오.';
const NO_LENGTH = '본 프로그램이 공구 길이 보정을 쓰지 않아 새 프로그램에도 없습니다. 새 공구의 끝으로 Z 원점을 다시 맞추십시오.';
const NO_LIFT = '본 프로그램에 공구를 기계 끝까지 올리는 줄이 없습니다. 공구를 충분히 올려 두고 시작하십시오.';
const BY_HAND = 'GRBL은 공구를 부르지 않습니다. 새 공구를 꽂고 그 끝으로 Z 원점을 다시 맞춘 뒤 돌리십시오.';
const OWN_LIFT = (code: string): string => `본 프로그램에 공구를 기계 끝까지 올리는 줄이 없어 「${code}」을(를) 넣었습니다. 이 기계에서 그대로 올라가는지 확인하십시오.`;
const FOREIGN = (codes: string): string => `앱이 뜻을 모르는 M 코드는 넣지 않았습니다(${codes}). 절삭유나 칩 컨베이어처럼 필요한 것이면 직접 넣으십시오.`;
const DIFFERS = '지은 글을 다시 읽으니 적으려던 길과 다릅니다.';
const STATE = '지은 글을 다시 읽으니 공구 · 원점 · 회전수 · 이송이 정한 것과 다릅니다.';
const WARNED = '지은 글을 읽으니 본 프로그램에 없던 경고가 나옵니다.';

/** 컨트롤러 화면에 나오는 글자만(괄호는 주석을 끊는다) */
const plainText = (t: string): string => t.normalize('NFKD').replace(/[^\x20-\x7e]|[();%~"]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 40);

/** 원호의 중심을 적는 법(CAM이 머리에 늘 적는다): 새 글은 제 것을 적으므로 상태에 들지 않는다 */
const CENTERS = /G\s*9[01]\.10*(?!\d)/gi;
/** 반지름과 길이 보정의 값만 적는 줄(`G10 L12 P1 R5.` · `$TC_DP6[1,1]=5`)은 새 공구와 상관없다: 비운 글로 상태를 모은다. 원점을 바꾸는 `G10 L2`는 그대로 */
const OFFSETS = /^\s*(?:N\d+\s*)?(?:(?:G90\s*)?G10\s*L1[0-3]?(?=[^\d]).*|\$TC_DP\d+\s*\[[\d\s,]+\]\s*=\s*[-+\d.]+\s*(?:;.*)?)$/i;
function* quiet(d: RestartDoc): Generator<void, RestartDoc> {
  const { source: src } = d;
  let bytes: Uint8Array | null = null;
  for (let l = 0; l < src.lineCount; l++) {
    if (l % 4000 === 3999) yield;
    const [from, end] = lineRange(src, l);
    if (end - from > 200) continue;
    const t = sourceLine(src, l);
    if (OFFSETS.test(t)) (bytes ??= src.bytes.slice()).fill(32, from, end);
    // 한 글자가 한 바이트인 줄에서만 자리를 안다
    else if (d.dialect !== 'siemens' && t.length === end - from && !t.startsWith('(')) for (const q of t.matchAll(CENTERS)) (bytes ??= src.bytes.slice()).fill(32, from + q.index, from + q.index + q[0].length);
  }
  return bytes ? { ...d, source: { ...src, bytes } } : d;
}
/** move = 윤곽을 돌기 시작하는 이동(그때의 상태를 쓴다). name = 본 프로그램의 이름 */
export function* writeRest(d: RestartDoc, move: number, cuts: readonly RestCut[], t: RestTool, name: string): Generator<void, { ok: true; made: RestText } | { ok: false; whys: Why[] }> {
  const m = d.moves;
  const [hei, sie, grbl] = [d.kind === 'heidenhain', d.dialect === 'siemens', d.dialect === 'grbl'];
  const no = (text: string, line = -1): { ok: false; whys: Why[] } => ({ ok: false, whys: [{ text, line }] });
  let kept: Kept | null = null;
  const all = yield* survey(yield* quiet(d), new Set(), {
    spot: (_i, _good, _swap, keep) => {
      if (kept && kept.move > move) return;
      const k = keep();
      if (k.move <= move) kept = k;
    },
    read: () => {},
  });
  if (all.lost) return { ok: false, whys: [all.lost] };
  const cutting = (i: number): boolean => m.kind[i] !== MOVE_RAPID && !(m.flags[i]! & FLAG_MACHINE_EST);
  let paired = true;
  /** 642차: 본 프로그램이 쓰는 길이 보정 번호 → 그 공구와 줄 */
  const lengths = new Map<number, [tool: number, line: number]>();
  for (let i = 0; i < m.count; i++) {
    const long = m.flags[i]! & FLAG_TOOL_LENGTH && m.hNum[i]! > 0;
    if (long && !lengths.has(m.hNum[i]!)) lengths.set(m.hNum[i]!, [m.tool[i]!, m.line[i]!]);
    if (!cutting(i)) continue;
    if (m.wcs[i] !== m.wcs[move]) return no(MANY_WCS, m.line[i]!);
    if (long && m.hNum[i] !== m.tool[i]) paired = false;
  }
  const s = (kept as Kept | null)?.s;
  const notes: Why[] = [];
  const digits = d.units === 'inch' ? 4 : 3;
  const at = (v: number): number => Number(v.toFixed(digits)) + 0;
  const num = (v: number): string => {
    const q = String(at(v));
    return hei ? `${v < 0 && at(v) !== 0 ? '' : '+'}${q}` : sie || q.includes('.') ? q : `${q}.`;
  };
  const plain = (v: number): string => String(Number(v.toFixed(4)));
  const number = /^\d+$/.test(t.call.trim()) ? Number(t.call.trim()) : null;
  if (number === null && !hei && !sie) return no(NAME_ONLY);
  const lines: string[] = [];
  const put = (...l: string[]): void => {
    for (const x of l) lines.push(x);
  };
  const say = (x: string): string => (hei || sie ? `; ${x}` : `(${x})`);
  const plan: Planned[] = [];
  const [safe, near] = [at(t.safe), at(t.near)];
  const cool = s ? [...s.cool.keys()] : [];
  const title = [`REST MILLING AFTER ${plainText(name) || 'MAIN PROGRAM'}`, 'RUN ONCE IN THE AIR FIRST'];
  const dia = `D${plain(t.dia)} END MILL`;
  let h: number | null = null;

  // ── 머리 ──
  const first = cuts[0]!.steps[0]!;
  const lift = all.lift;
  if (hei) {
    const id = (plainText(name).replace(/\.[A-Z0-9]+$/, '').replace(/[^A-Z0-9_-]+/g, '_') || 'PART').slice(0, 20);
    put(`BEGIN PGM ${id}_REST ${d.units === 'inch' ? 'INCH' : 'MM'}`, ...title.map(say));
    if (lift) put(lift);
    else notes.push({ text: NO_LIFT, line: -1 });
    if (s?.wcs) put(s.wcs.text);
    put(`TOOL CALL ${number ?? `"${t.call.trim().replace(/"/g, '')}"`} Z S${plain(t.spin)} ${say(dia)}`);
    // 올리는 줄이 없으면 높이를 모르니 먼저 안전 높이로 간다
    const [over, down] = [`L X${num(first.x)} Y${num(first.y)} R0 FMAX`, `L Z${num(safe)} R0 FMAX`];
    put(...(lift ? [`${over} M3`, down] : [`${down} M3`, over]), ...cool.map((c) => `L ${c}`));
  } else {
    const units = s?.units?.text;
    if (!units) notes.push({ text: NO_UNITS, line: -1 });
    if (!s?.wcs) notes.push({ text: NO_WCS, line: -1 });
    if (!sie) put('%');
    put(...title.map(say));
    if (sie) put([units, 'G90', 'G17', 'G40', 'G94'].filter(Boolean).join(' '));
    else put([units, 'G90', 'G17', 'G40', 'G80', 'G49', 'G94'].filter(Boolean).join(' '));
    if (d.dialect === 'linuxcnc' || d.dialect === 'mach3') put('G91.1');
    if (grbl) notes.push({ text: BY_HAND, line: -1 });
    else if (lift) {
      put(lift, ...(/\bG91\b/.test(lift) ? ['G90'] : []));
      if (liftOf(d) === null) notes.push({ text: OWN_LIFT(lift), line: -1 });
    }
    if (!grbl) {
      const call = sie ? (number === null ? `T="${t.call.trim().replace(/"/g, '')}"` : `T${number}`) : `T${number}`;
      if (sie) put(`${call} ${say(dia)}`, ...(s?.change ? ['M6'] : []));
      else put(`${call} M6 ${say(`T${number} ${dia}`)}`);
    } else put(say(dia));
    if (s?.wcs) put(s.wcs.text);
    put(`S${plain(t.spin)} M3`);
    const over = `G0 X${num(first.x)} Y${num(first.y)}`;
    if (grbl) put(`G0 Z${num(safe)}`, over);
    else if (sie) put(over, `G0 Z${num(safe)}${s?.length && s.length.text !== 'D0' ? ` ${s.length.text}` : ''}`);
    else if (s?.length) {
      const mine = [...lengths].filter(([, [tool]]) => tool === number).map(([v]) => v);
      if (t.h === null && !paired && !mine.length) return no(NEED_H);
      h = t.h ?? mine[0] ?? number!;
      const other = lengths.get(h);
      if (other && other[0] !== number) return no(TAKEN_H(h, other[0]), other[1]);
      if (mine.length && !mine.includes(h)) return no(OWN_H(number!, mine.map((v) => `H${v}`).join(' · ')), lengths.get(mine[0]!)![1]);
      put(over, `G43 H${h} Z${num(safe)}`);
    } else {
      notes.push({ text: NO_LENGTH, line: -1 });
      put(over, `G0 Z${num(safe)}`);
    }
    put(...cool);
  }

  if (all.asks.length) notes.push({ text: FOREIGN(all.asks.map((x) => x.code).join(', ')), line: all.asks[0]!.line });

  // ── 길 ──
  let now = { x: at(first.x), y: at(first.y), z: safe };
  const go = (kind: number, x: number, y: number, z: number, feed: number, arc?: Planned['arc']): void => {
    if (x === now.x && y === now.y && z === now.z) return;
    plan.push({ kind, x, y, z, feed, ...(arc ? { arc } : {}) });
    const [dx, dy, dz] = [x !== now.x, y !== now.y, z !== now.z];
    const f = kind === MOVE_RAPID ? '' : hei || sie ? ` F${plain(feed)}` : ` F${num(feed)}`;
    if (arc) {
      const ccw = arc.sweep > 0;
      if (hei) put(`CC X${num(arc.cx)} Y${num(arc.cy)}`, `C X${num(x)} Y${num(y)} ${ccw ? 'DR+' : 'DR-'} R0${f}`);
      else put(`${ccw ? 'G3' : 'G2'} X${num(x)} Y${num(y)} I${num(at(arc.cx) - now.x)} J${num(at(arc.cy) - now.y)}${f}`);
    } else {
      const to = `${dx ? ` X${num(x)}` : ''}${dy ? ` Y${num(y)}` : ''}${dz ? ` Z${num(z)}` : ''}`;
      put(hei ? `L${to} R0${kind === MOVE_RAPID ? ' FMAX' : f}` : `${kind === MOVE_RAPID ? 'G0' : 'G1'}${to}${f}`);
    }
    now = { x, y, z };
  };
  /** 적을 자리로 반올림한 중심. 두 끝까지의 반지름이 한 칸 가까이 어긋나면(기계가 알람을 낼 수 있다) 곁의 것 가운데 고른 것으로 */
  const middle = (from: { x: number; y: number }, [x, y]: readonly [number, number], [cx, cy]: readonly [number, number]): { cx: number; cy: number } => {
    let best = { cx: at(cx), cy: at(cy) };
    let least = Infinity;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const [u, v] = [at(at(cx) + i * 10 ** -digits), at(at(cy) + j * 10 ** -digits)];
        const off = 10 * Math.max(0, Math.abs(Math.hypot(from.x - u, from.y - v) - Math.hypot(x - u, y - v)) - 0.7 * 10 ** -digits) + Math.hypot(u - cx, v - cy);
        if (off < least - 1e-12) [best, least] = [{ cx: u, cy: v }, off];
      }
    return best;
  };
  let count = 0;
  for (const [k, c] of cuts.entries()) {
    put(say(`CORNER ${k + 1} FLOOR Z${plain(at(c.floor))}`));
    for (const q of c.steps) {
      if (++count % 4000 === 0) yield;
      const [x, y] = [at(q.x), at(q.y)];
      if (q.how === 0) {
        go(MOVE_RAPID, now.x, now.y, safe, 0);
        go(MOVE_RAPID, x, y, safe, 0);
        go(MOVE_RAPID, x, y, near, 0);
      } else if (q.how === 1) go(MOVE_FEED, x, y, at(q.z), t.plunge);
      else if (q.arc && Math.hypot(x - now.x, y - now.y) > 2 * 10 ** -digits) {
        const { cx, cy, sweep } = q.arc;
        // 반 바퀴가 넘는 원호는 나눈다(두 끝과 가운데로 하나로 정해지게)
        const n = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI - 1e-6));
        const [r, a1] = [Math.hypot(q.x - cx, q.y - cy), Math.atan2(q.y - cy, q.x - cx)];
        for (let i = 1; i <= n; i++) {
          const g = a1 - (sweep * (n - i)) / n;
          const [u, v] = i === n ? [x, y] : [at(cx + r * Math.cos(g)), at(cy + r * Math.sin(g))];
          go(MOVE_ARC, u, v, at(q.z), t.feed, { ...middle(now, [u, v], [cx, cy]), sweep: sweep / n });
        }
      } else go(MOVE_FEED, x, y, at(q.z), t.feed);
    }
    go(MOVE_RAPID, now.x, now.y, safe, 0);
  }

  // ── 끝 ──
  if (hei) put(...(cool.length ? ['L M9'] : []), 'L M5', ...(lift ? [lift] : []), 'L M30', lines[0]!.replace('BEGIN', 'END'));
  else put(...(cool.length ? ['M9'] : []), 'M5', ...(!grbl && lift ? [lift, ...(/\bG91\b/.test(lift) ? ['G90'] : [])] : []), 'M30', ...(sie ? [] : ['%']));
  const text = `${(hei ? lines.map((l, k) => `${k} ${l}`) : lines).join('\r\n')}\r\n`;
  return { ok: true, made: { text, plan, notes, h } };
}

interface ReadDoc extends RestartDoc {
  warnItems: readonly { text: string; line: number }[];
}
const bare = (t: string): string => t.replace(/[-+]?\d+(?:\.\d+)?/g, '#');
/** 공구를 기계 끝까지 올리는 줄은 본 프로그램에 없어도 넣는다: 그 높이를 어림해 그렸다는 말은 잘못이 아니다 */
const LIFTED = /기계 좌표 쪽 이동 — 작업 원점의 기계 위치를 몰라/;
/** 다시 읽은 것이 적으려던 길과 상태 그대로인가. 아니면 까닭과 새 글의 줄 */
export function sameRest(was: ReadDoc, now: ReadDoc, made: RestText, t: RestTool, move: number): Why | null {
  const m = now.moves;
  const known = new Set(was.warnItems.map((x) => bare(x.text)));
  for (const x of now.warnItems) if (!known.has(bare(x.text)) && !LIFTED.test(x.text)) return { text: WARNED, line: x.line };
  const tol = (now.units === 'inch' ? 1e-4 : 1e-3) * 0.6;
  const near = (a: number, b: number, by = tol): boolean => Math.abs(a - b) <= by;
  // 기계 끝에 가거나 거기서 오는 이동과, 첫 자리로 가는 급속은 빼고
  const own: number[] = [];
  for (let i = 0; i < m.count; i++) if (!(m.flags[i]! & (FLAG_MACHINE_EST | FLAG_START_EST))) own.push(i);
  while (own.length && m.kind[own[0]!] === MOVE_RAPID && !(near(m.points[own[0]! * 3 + 5]!, made.plan[0]!.z) && near(m.points[own[0]! * 3 + 2]!, t.safe) && near(m.points[own[0]! * 3 + 3]!, made.plan[0]!.x))) own.shift();
  if (own.length !== made.plan.length || now.units !== was.units) return { text: DIFFERS, line: own.length ? m.line[own[0]!]! : -1 };
  for (const [k, q] of made.plan.entries()) {
    const i = own[k]!;
    const line = m.line[i]!;
    const [x, y, z] = [3, 4, 5].map((a) => m.points[i * 3 + a]!) as [number, number, number];
    if (m.kind[i] !== q.kind || !near(x, q.x) || !near(y, q.y) || !near(z, q.z)) return { text: DIFFERS, line };
    if (q.arc) {
      const g = m.arc[i]!;
      if (g < 0 || now.arcs.plane[g] || !near(now.arcs.center[g * 3]!, q.arc.cx, 3 * tol) || !near(now.arcs.center[g * 3 + 1]!, q.arc.cy, 3 * tol) || Math.sign(now.arcs.sweep[g]!) !== Math.sign(q.arc.sweep) || Math.abs(now.arcs.sweep[g]!) > Math.PI * 1.05) return { text: DIFFERS, line };
    }
    if (m.wcs[i] !== was.moves.wcs[move] || Math.abs(m.spindle[i]! - t.spin) > 0.5 || (q.kind !== MOVE_RAPID && Math.abs(m.feed[i]! - q.feed) > 1e-3 * Math.max(1, q.feed))) return { text: STATE, line };
    if (made.h !== null && (m.hNum[i] !== made.h || !(m.flags[i]! & FLAG_TOOL_LENGTH))) return { text: STATE, line };
    if (/^\d+$/.test(t.call.trim()) && now.dialect !== 'grbl' && m.tool[i] !== Number(t.call.trim())) return { text: STATE, line };
  }
  return null;
}
