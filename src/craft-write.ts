/**
 * 646차: 지은 길(craft.ts)을 컨트롤러의 글로(순수 셈). 줄을 적는 것은 남은 살 깎기와 같은 nc-write.ts다.
 *
 * - 공구를 기계 끝까지 올리고, 부르고, 원점과 회전수를 켜고, X · Y로 간 뒤에 길이 보정을 켜며 안전 높이로 내려온다. 공구가 같으면 갈지 않는다.
 * - 가공 사이는 늘 안전 높이로 건너간다. 이송으로 바꾸는 높이(near)는 그 자리의 윗면에서 잰 것이다.
 * - 구멍은 사이클로 적는다(G81 · G83, CYCLE81 · CYCLE83, CYCL DEF 200). 사이클이 없는 GRBL에서만 풀어 적는다.
 * - 653차: 탭은 이송이 주축과 맞물리는 것만 적는다(tapFault가 null인 컨트롤러). 피치가 맞물리지 않는 G84(LinuxCNC · Mach3)는 늘어나는 홀더가 있어야 하므로 쓰지 않는다.
 *
 * | 컨트롤러 | 탭 | 근거 |
 * |---|---|---|
 * | Fanuc | `M29 S` 다음 줄에 `G84 Z R F`(F = 피치 × 회전수). 기계의 설정이 강성이면 `G84`만 | B-64304EN-2의 5.2절(검색 요지에 나온 본문): M29와 G84 사이에 S나 축 이동이 있으면 알람 |
 * | Sinumerik | `CYCLE84(RTP,RFP,SDIS,DP,DPR,DTB,SDAC,MPIT,PIT,POSS,SST,SST1)` | 840D 사이클 설명서 04.00판 2-65쪽 |
 * | Heidenhain | `CYCL DEF 207`(Q200 · Q201 · Q239 · Q203 · Q204) | iTNC 530 사용 설명서 298 · 299쪽 |
 * | LinuxCNC | `G33.1 Z K` | G 코드 설명서(524차가 읽음): 끝점까지 맞물려 들어갔다 제자리로 나온다 |
 *
 * - 654차: 리머는 이송으로 들어갔다 같은 이송으로 나온다. 사이클을 설명서에서 읽은 컨트롤러만 사이클로 적고, 나머지는 G1로 들어가 G1로 나오게 풀어 적는다(어느 컨트롤러에서나 뜻이 같다).
 *
 * | 컨트롤러 | 리머 | 근거 |
 * |---|---|---|
 * | LinuxCNC | `G85 Z R F` | G 코드 설명서 G85: R까지 그 이송으로 나온 뒤 급속 |
 * | Sinumerik | `CYCLE85(RTP,RFP,SDIS,DP,DPR,DTB,FFR,RFF)` | 840D 사이클 설명서 04.00판 2-76쪽(565차가 읽음), 840D sl 조작 설명서 296쪽(525차가 읽음): RFF로 나온다 |
 * | Heidenhain | `CYCL DEF 201`(Q200 · Q201 · Q206 · Q211 · Q208 · Q203 · Q204) | TNC 410 사용 설명서 127쪽(525차가 읽음): Q208이 0이면 들어간 이송으로 나온다 |
 * | Fanuc · Haas · Mach3 · GRBL | `G1` 둘 | 제조사의 G85 쪽을 읽지 못했다 |
 * - 655차: 나사 밀링은 어느 컨트롤러에서나 헬리컬 이동(G2 · G3와 Z, Heidenhain은 CP)이다. 반 바퀴마다 한 줄이고, Z는 늘 처음에서 셈해 적으므로 반올림이 쌓이지 않는다. 공구 지름 보정은 쓰지 않는다: 길은 공구의 가운데다.
 * - 656차: 테이퍼 나사의 나선은 90도마다 한 줄이다. 줄마다 반지름이 조금씩 달라 원호의 가운데(I · J, CC)도 줄마다 다르고, 이송도 그 줄의 반지름에서 셈한 것이다.
 * - 657차: 글자 새기기는 공구를 `ENGRAVER TIP=30 FLAT=0.2`나 `BALL END MILL`로 적는다(깎기 탭이 읽는다). 번호는 글로 적혀 있다: 컨트롤러의 변수로 올리지 않으므로, 같은 글을 다시 돌리면 같은 번호가 새겨진다.
 * - 661차: 3D 모형의 황삭은 직선뿐이고, 남길 살을 주석으로 적는다. 코너 R 엔드밀은 `BULL NOSE END MILL CR=1`로 적는다(깎기 탭이 읽는다).
 * - 658차: 홈 깎기의 폭과 공차의 두 한계를 주석으로 적는다. T홈 커터는 `T SLOT CUTTER`로 적고(깎기 탭이 읽는다), 막힌 데에서 들어 올리지 말라는 말을 함께 적는다.
 * - 659차: 바이스와 클램프 가운데 무엇을 보았고 무엇을 보지 않았는지를 머리에 적는다.
 * - 프로그램 번호(O)는 넣지 않는다: 기계에 있는 다른 프로그램을 덮을 수 있다.
 *
 * 일의 양: 이동 수.
 */
import { drills, lowOf, stockShape, type CraftCut, type CraftJob, type CraftPart } from './craft';
import { doveAt, slotWidth } from './craft-slot';
import { MOVE_FEED, MOVE_RAPID, type NcDialect } from './model';
import { NcWriter, type Planned } from './nc-write';
import { PIPE } from './pipe-thread';

export const CRAFT_DIALECTS = ['fanuc', 'haas', 'siemens', 'heidenhain', 'linuxcnc', 'mach3', 'grbl'] as const;
export type CraftDialect = (typeof CRAFT_DIALECTS)[number] & NcDialect;
export interface CraftHead {
  dialect: CraftDialect;
  inch: boolean;
  /** G54 … G59. 비우면 적지 않는다(Heidenhain은 켜진 프리셋) */
  wcs: string;
  /** 절삭유(M8) */
  cool: boolean;
  /** 653차: Fanuc의 탭을 강성으로 켜는 법. m29 = 앞줄에 M29 S, set = 기계의 설정이 강성이라 G84만(사람이 고른다) */
  rigid?: 'm29' | 'set' | null;
  /** 654차: 두 번 물리면 몇째 물림인지와 뒤집는 쪽 · 영점의 자리. 원점의 줄 대신 머리에 적는다(컨트롤러 화면에 나오는 글자만) */
  say?: readonly string[];
  /** 659차: 물린 것 가운데 본 것과 보지 않은 것(craft-hold.ts holdHead) */
  note?: readonly string[];
  /** 660차: 규격의 이름과 그 치수들(craft-sizes.ts headOf). 머리의 맨 앞에 적는다 */
  size?: readonly string[];
}
/** 653차: 그 컨트롤러에 탭을 지을 수 없는 까닭(없으면 null). unread = 제조사의 설명서를 읽지 못함, loose = 이송이 주축과 맞물리지 않음, none = 탭이 없음, inch = CYCLE84의 피치가 mm뿐임, rigid = 켜는 법을 고르지 않음, digits = 피치를 적는 자리가 모자라 나사의 끝에서 0.01 mm 넘게 어긋남(1/32인치를 .0313으로) */
export type TapFault = 'unread' | 'loose' | 'none' | 'inch' | 'rigid' | 'digits';
/** long = 나사를 따라 내려가는 거리 */
export function tapFault(h: Pick<CraftHead, 'dialect' | 'inch' | 'rigid'>, pitch = 1, long = 0): TapFault | null {
  if (h.dialect === 'haas') return 'unread';
  if (h.dialect === 'mach3') return 'loose';
  if (h.dialect === 'grbl') return 'none';
  if (h.dialect === 'siemens' && h.inch) return 'inch';
  if (h.dialect === 'heidenhain' && Math.abs(Number(pitch.toFixed(4)) / pitch - 1) * long > 0.01 / (h.inch ? 25.4 : 1)) return 'digits';
  return h.dialect === 'fanuc' && !h.rigid ? 'rigid' : null;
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
const NAMES: Record<CraftPart['kind'], string> = { face: 'FACE', pocket: 'RECT POCKET', round: 'ROUND POCKET', boss: 'RECT OUTSIDE', disc: 'ROUND OUTSIDE', bolt: 'BOLT CIRCLE', grid: 'HOLE GRID', outline: 'OUTSIDE FROM DRAWING', cavity: 'POCKET FROM DRAWING', marks: 'HOLES FROM DRAWING', line: 'LINE FROM DRAWING', edge: 'CHAMFER FROM DRAWING', thread: 'THREAD MILLING', letter: 'ENGRAVING', slot: 'SLOT', tee: 'T SLOT HEAD', solid: 'ROUGHING FROM 3D MODEL', scan: 'FINISHING FROM 3D MODEL' };
const TOOLS = { spot: 'SPOT DRILL', drill: 'DRILL', peck: 'DRILL', flat: 'END MILL', tap: 'TAP', sink: 'COUNTERSINK', ream: 'REAMER' } as const;

/** 원호가 현에서 부푼 만큼 */
const flat = (a: { cx: number; cy: number; sweep: number }, x: number, y: number): number => Math.hypot(x - a.cx, y - a.cy) * (1 - Math.cos(Math.min(Math.PI, Math.abs(a.sweep)) / 2));
/** cuts는 차례로. 공구마다 M6까지 새로 부른다 */
export function writeCraft(job: CraftJob, cuts: readonly CraftCut[], h: CraftHead): CraftText {
  const [hei, sie, grbl] = [h.dialect === 'heidenhain', h.dialect === 'siemens', h.dialect === 'grbl'];
  const w = new NcWriter(hei, sie, h.inch);
  const { num, plain, at } = { num: (v: number) => w.num(v), plain: (v: number) => w.plain(v), at: (v: number) => w.at(v) };
  const put = (...l: string[]): void => w.put(...l);
  const { stock } = job;
  const box = stockShape(job);
  const [x0, y0, x1, y1] = [box.x - box.hx, box.y - box.hy, box.x + box.hx, box.y + box.hy];
  const safe = at(job.safe);
  const lift = hei ? ['L Z+0 R0 FMAX M91'] : sie ? ['SUPA G0 Z0 D0'] : grbl ? [] : h.dialect === 'linuxcnc' ? ['G53 G0 Z0.'] : ['G91 G28 Z0.', 'G90'];
  const title = [...(h.size ?? []), `STOCK X${plain(at(x0))} Y${plain(at(y0))} Z${plain(at(stock.bottom))} TO X${plain(at(x1))} Y${plain(at(y1))} Z${plain(at(stock.top))}`, ...(h.say ?? [`ORIGIN ${job.origin === 'corner' ? 'FRONT LEFT CORNER' : 'CENTER'} OF STOCK`]), 'RUN ONCE IN THE AIR FIRST', ...(h.note ?? []), ...(hei || sie ? [] : [`CONTROLLER ${h.dialect.toUpperCase()}`])];

  // ── 머리 ──
  if (hei) {
    put(`BEGIN PGM CRAFT ${h.inch ? 'INCH' : 'MM'}`, `BLK FORM 0.1 Z X${num(x0)} Y${num(y0)} Z${num(stock.bottom)}`, `BLK FORM 0.2 X${num(x1)} Y${num(y1)} Z${num(stock.top)}`);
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
      // 날의 온 각과 끝 지름은 깎기 탭이 읽는다(sim/tool.ts TIP= · FLAT=)
      const dia = `D${plain(t.dove?.size ?? t.dia)} ${drills(p.kind) ? TOOLS[p.cycle] : p.kind === 'thread' ? 'THREAD MILL' : t.dove ? `DOVETAIL CUTTER A${plain(t.dove.angle)}${t.dove.tip ? ` R${plain(t.dove.tip)}` : ''}` : t.shank ? 'T SLOT CUTTER' : t.ball ? 'BALL END MILL' : p.kind === 'letter' ? 'ENGRAVER' : t.cone ? 'CHAMFER MILL' : t.nose ? `BULL NOSE END MILL CR=${plain(t.nose)}` : 'END MILL'}${t.cone ? ` TIP=${plain(t.cone.point)}${t.cone.tip ? ` FLAT=${plain(t.cone.tip)}` : ''}` : ''}${t.name ? ` ${t.name}` : ''}`;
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
    put(w.say(`${blocks.length + 1} ${p.slot?.ring ? 'RING GROOVE' : t.dove ? 'DOVETAIL' : NAMES[p.kind]} Z${plain(at(lowOf(p, cut)))}`));
    if (p.thread) put(w.say(`${p.thread.left ? 'LEFT' : 'RIGHT'} HAND ${p.thread.side === 'in' ? 'INSIDE' : 'OUTSIDE'} - PATH OF TOOL CENTER, NO G41 G42`));
    if (p.thread?.pipe) put(w.say(cut.thread!.cone ? `${PIPE[p.thread.pipe.kind].angle} DEG PIPE THREAD - TAPER 1 IN 16, WIDE END AT Z${plain(at(cut.thread!.cone.face))}` : `${PIPE[p.thread.pipe.kind].angle} DEG PIPE THREAD - STRAIGHT`));
    if (p.slot) put(w.say(`WIDTH ${plain(slotWidth(p.slot, t.dia))}${p.slot.fit ? ` LIMITS ${plain(p.slot.size + p.slot.fit[1])} TO ${plain(p.slot.size + p.slot.fit[0])}` : ''} - TOOL CENTER PATH, NO G41 G42`));
    if (p.slot?.head?.slant) put(w.say(`WIDTH IS AT THE BOTTOM, SHARP CORNERS - ${plain(doveAt(p.slot.wide, cut.top - p.floor, p.slot.head.slant))} AT THE TOP`));
    if (p.slot?.head) put(w.say('CUTTER GOES DOWN AND UP ONLY OUTSIDE OR IN THE WIDE HOLE'));
    if (p.solid) put(w.say(`LEAVES ${plain(p.leave)} ON WALLS AND ${plain(p.under)} ON FLOORS - ${cuts.some((c) => c.scan) ? 'FINISHED BELOW' : 'FINISH WITH ANOTHER PROGRAM'}`));
    if (p.scan) put(w.say(`LINES ALONG ${p.scan.along.toUpperCase()} EVERY ${plain(at(cut.over))} - LEAVES ${plain(p.leave)}`));
    if (p.scan && p.scan.rough !== null) put(w.say(`ROUGH THE PART FIRST - AT MOST ${plain(p.scan.rough)} MAY BE LEFT ON IT`));
    if (p.letter?.nos) put(w.say(`NUMBERS ${p.letter.nos[0]} TO ${p.letter.nos[1]} ARE FIXED - RUN ONCE`));
    // 657차: 자리마다의 주석은 그 자리로 건너가는 이동 앞에
    if (cut.steps[0]?.say) put(w.say(cut.steps[0].say));
    w.go(MOVE_RAPID, w.now.x, w.now.y, safe, 0);
    w.go(MOVE_RAPID, x, y, safe, 0);
    if (cut.holes.length) block.holes = drill(w, cut, p, h, safe);
    else {
      w.go(MOVE_RAPID, x, y, at(cut.near), 0);
      for (const [n, s] of cut.steps.entries()) {
        if (n && s.say) put(w.say(s.say));
        const [u, v, z] = [at(s.x), at(s.y), at(s.z)];
        const feed = s.feed ?? (s.how === 1 ? t.plunge : t.feed);
        const { now } = w;
        if (!s.how) w.go(MOVE_RAPID, u, v, z, 0);
        else if (!s.arc || Math.hypot(u - now.x, v - now.y) <= 2 * 10 ** -w.digits || flat(s.arc, s.x, s.y) < 0.4 * 10 ** -w.digits) w.go(MOVE_FEED, u, v, z, feed);
        else if (z === now.z) w.bend(s.x, s.y, s.z, s.arc, feed);
        else if (cut.thread || ((cut.draw || cut.slot) && Math.abs(s.arc.sweep) !== Math.PI / 2)) w.coil(s.x, s.y, z, s.arc, feed);
        else {
          // 비스듬히 도는 4분의 1바퀴: 적은 자리를 적은 중심 둘레로 꼭 90도 돌리면 끝점도 적을 자리에 떨어진다.
          // 659차: Heidenhain의 CP는 끝점을 적지 않아, 90도가 아닌 나선의 뒤에서는 공구가 적을 자리에 서 있지 않다. 그때 끝점을 반올림하면 기계가 선 데와 달라진다
          const [cx, cy, d] = [at(s.arc.cx), at(s.arc.cy), Math.sign(s.arc.sweep)];
          const snap = (q: number): number => (Math.abs(at(q) - q) < 1e-6 ? at(q) : q);
          w.go(2, snap(cx - d * (now.y - cy)), snap(cy + d * (now.x - cx)), z, feed, { cx, cy, sweep: (d * Math.PI) / 2 });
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
function drill(w: NcWriter, cut: CraftCut, p: CraftPart, { dialect, rigid }: CraftHead, safe: number): [number, number] | null {
  const num = (v: number): string => w.num(v);
  const list = cut.holes.map(([x, y]) => [w.at(x), w.at(y)] as const);
  const [r, z, top] = [w.at(cut.near), w.at(p.floor), w.at(cut.top)];
  const gap = w.at(r - top);
  const peck = p.cycle === 'peck' ? w.at(p.q) : 0;
  const from = w.lines.length;
  /** 피치는 자리보다 곱게 적는다: 1인치에 28산은 0.9071428… mm다 */
  const tap = p.cycle === 'tap' ? String(Number(p.pitch!.toFixed(6))) : '';
  if (tap && dialect === 'linuxcnc') {
    for (const [x, y] of list) w.put(`G0 X${num(x)} Y${num(y)}`, `G0 Z${num(r)}`, `G33.1 Z${num(z)} K${tap}`, `G0 Z${num(safe)}`);
    const [x, y] = list[list.length - 1]!;
    w.now = { x, y, z: safe };
    return [from, w.lines.length];
  }
  const ream = p.cycle === 'ream';
  if (dialect === 'grbl' || (ream && dialect !== 'siemens' && dialect !== 'heidenhain' && dialect !== 'linuxcnc')) {
    for (const [x, y] of list) {
      w.go(MOVE_RAPID, x, y, safe, 0);
      w.go(MOVE_RAPID, x, y, r, 0);
      // 깊은 구멍: 한 번 들어갈 때마다 밖으로 나와 칩을 털고, 깎은 바닥의 gap 위까지 급속으로
      const n = peck ? Math.max(1, Math.ceil((r - z) / peck - 1e-9)) : 1;
      for (let k = 1; k <= n; k++) {
        const low = k === n ? z : w.at(r - peck * k);
        if (k > 1) w.go(MOVE_RAPID, x, y, w.at(Math.min(r, r - peck * (k - 1) + gap)), 0);
        w.go(MOVE_FEED, x, y, low, p.tool.plunge);
        if (ream) w.go(MOVE_FEED, x, y, r, p.tool.plunge);
        w.go(MOVE_RAPID, x, y, k === n ? safe : r, 0);
      }
    }
    return null;
  }
  if (dialect === 'siemens') {
    if (!tap && !ream) w.put(w.f(p.tool.plunge).trim());
    const depth = `${num(safe)},${num(top)},${num(gap)},${num(z)}`;
    // SDAC 3 = 끝난 뒤 M3, PIT = 피치(양수면 오른나사), POSS 0, SST · SST1 = 들어갈 때와 나올 때의 회전수
    if (tap) w.put(`MCALL CYCLE84(${depth},,,3,,${tap},0,${w.plain(p.tool.spin)},${w.plain(p.tool.spin)})`);
    else if (ream) w.put(`MCALL CYCLE85(${depth},,,${w.plain(p.tool.plunge)},${w.plain(p.tool.plunge)})`);
    else w.put(peck ? `MCALL CYCLE83(${depth},,,${num(peck)},0,0,0,1,1)` : `MCALL CYCLE81(${depth})`);
    for (const [x, y] of list) w.put(`X${num(x)} Y${num(y)}`);
    w.put('MCALL');
  } else if (dialect === 'heidenhain') {
    if (tap) w.put('CYCL DEF 207 RIGID TAPPING NEW ~', `Q200=${num(gap)} ;SET-UP CLEARANCE ~`, `Q201=${num(w.at(z - top))} ;DEPTH ~`, `Q239=+${w.plain(p.pitch!)} ;PITCH ~`, `Q203=${num(top)} ;SURFACE COORDINATE ~`, `Q204=${num(w.at(safe - top))} ;2ND SET-UP CLEARANCE`);
    else if (ream) w.put('CYCL DEF 201 REAMING ~', `Q200=${num(gap)} ;SET-UP CLEARANCE ~`, `Q201=${num(w.at(z - top))} ;DEPTH ~`, `Q206=${num(w.rate(p.tool.plunge))} ;FEED RATE FOR PLNGNG ~`, `Q211=+0 ;DWELL TIME AT DEPTH ~`, `Q208=+0 ;RETRACTION FEED RATE ~`, `Q203=${num(top)} ;SURFACE COORDINATE ~`, `Q204=${num(w.at(safe - top))} ;2ND SET-UP CLEARANCE`);
    else w.put('CYCL DEF 200 DRILLING ~', `Q200=${num(gap)} ;SET-UP CLEARANCE ~`, `Q201=${num(w.at(z - top))} ;DEPTH ~`, `Q206=${num(w.rate(p.tool.plunge))} ;FEED RATE FOR PLNGNG ~`, `Q202=${num(peck || w.at(top - z))} ;PLUNGING DEPTH ~`, `Q210=+0 ;DWELL TIME AT TOP ~`, `Q203=${num(top)} ;SURFACE COORDINATE ~`, `Q204=${num(w.at(safe - top))} ;2ND SET-UP CLEARANCE ~`, `Q211=+0 ;DWELL TIME AT DEPTH`);
    for (const [x, y] of list) w.put(`L X${num(x)} Y${num(y)} R0 FMAX M99`);
  } else {
    const [x, y] = list[0]!;
    // M29와 G84 사이에는 S도 축 이동도 없어야 한다
    if (tap && rigid === 'm29') w.put(`M29 S${w.plain(p.tool.spin)}`);
    w.put(`G98 ${tap ? 'G84' : ream ? 'G85' : peck ? 'G83' : 'G81'} X${num(x)} Y${num(y)} Z${num(z)} R${num(r)}${peck ? ` Q${num(peck)}` : ''}${w.f(p.tool.plunge)}`);
    for (const [u, v] of list.slice(1)) w.put(`X${num(u)} Y${num(v)}`);
    w.put('G80');
  }
  const [x, y] = list[list.length - 1]!;
  w.now = { x, y, z: safe };
  return [from, w.lines.length];
}
