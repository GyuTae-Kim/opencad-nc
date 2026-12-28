/**
 * 636차: 첫 제품을 재고 보정 고치기 — 깎기 탭의 단추를 누를 때 받는 조각. 치수를 찾는 셈은 src/gauge-mill.ts · src/gauge-turn.ts, 고칠 값은 src/gauge.ts.
 *
 * - 도면의 치수를 넣으면 프로그램에서 그 치수가 나오는 면을 찾는다. 같은 치수가 여럿이면 고르게 하고, 3D나 줄 목록에서 고른 줄이 깎은 치수는 따로 늘어놓는다.
 * - 고칠 값은 기계에 더할 값으로 적는다. 반경 보정을 지름으로 넣는 기계인지 모르면 두 값을 나란히 보인다.
 * - 넣은 값은 문서의 이름마다, 넣는 법은 모든 문서에 이 브라우저가 기억한다. 기계에 보내지도, 프로그램의 글을 고치지도 않는다.
 */
import './edit.css';
import { nearest, readEntries, solveGauge, type GaugeAnswer, type GaugeEntry, type GaugeReg, type GaugeResult, type GaugeSpot, type LockWhy, type SpotKind } from '../gauge';
import { millSpots } from '../gauge-mill';
import { turnSpots } from '../gauge-turn';
import { sourceLine } from '../text';
import { sliced } from './compare-ui';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { moreList, wcsLabel, withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { GAUGE_KEY, readJson, toolName } from './faces';
import { mix } from './filetext';
import { fmtInt } from './format';
import { millGauge, turnGauge } from './gauge-doc';
import { uiText } from './i18n';
import type { LoadCell } from './load-ui';
import { NUM_ANY, readNum } from './panel-info';
import { errorParts } from './protocol';
import { plain, saveValue } from './settings';
import type { SimHost, SimView } from './sim';
import { openModal } from './url-dialog';

/** 기억하는 문서의 수와 치수의 수 */
const [FILES, ROWS] = [100, 60];
const KIND: Record<SpotKind, string> = { bore: '구멍 · 원형 포켓', boss: '원형 섬', drill: '드릴 구멍', slot: '안쪽 폭(포켓 · 홈)', land: '바깥쪽 폭(섬 · 판)', step: '턱 사이', edge: '소재의 옆면에서', pitch: '구멍 사이', depth: '깊이', height: '바닥에서 높이', od: '바깥지름', 'id': '안지름', length: '길이' };
const ROUND = new Set<SpotKind>(['bore', 'boss', 'drill', 'od', 'id']);
const LOCK: Record<LockWhy, string> = {
  centre: '반경 보정을 켜지 않고(G40) 공구 중심의 길로 깎은 벽이라 D로는 바뀌지 않습니다. 공구의 지름을 맞추거나 CAM에서 여유를 고쳐 다시 내십시오.',
  nolen: '공구 길이 보정(G43 H)을 켜지 않은 줄이라 길이 보정으로는 바뀌지 않습니다.',
  drill: '드릴의 지름이 그대로 나오는 구멍이라 보정으로는 바뀌지 않습니다. 드릴의 지름과 흔들림을 보십시오.',
  bar: '보링 바가 정하는 지름이라 보정으로는 바뀌지 않습니다. 보링 헤드의 눈금으로 고치십시오.',
  off: '공구의 보정을 끈 채(T0100 · D0) 깎은 면이라 보정으로는 바뀌지 않습니다.',
  slot: '어느 칸을 고칠지 모릅니다. 이 면을 깎을 때 켜진 보정의 번호가 프로그램에 없습니다. 기계의 화면에서 켜진 번호를 보십시오.',
  same: '두 면을 같은 보정으로 깎아 보정을 고치면 함께 움직입니다. 사이의 치수를 바꾸려면 프로그램의 값을 고쳐야 합니다.',
  pitch: '구멍의 자리는 공구의 보정으로 바뀌지 않습니다.',
  raw: '깎지 않은 면입니다.',
  g44: 'G44를 쓰는 프로그램이라 길이 보정의 부호가 반대입니다. 이 앱은 셈하지 않습니다.',
};
const STATE: Record<GaugeAnswer['state'], string> = {
  set: '',
  fine: '이미 공차의 가운데에 있습니다. 그대로 두십시오.',
  keep: '치수들이 서로 다른 쪽을 말하지만 모두 공차 안입니다. 그대로 두십시오.',
  split: '치수들이 서로 다른 말을 합니다: 늘려야 하는 것과 줄여야 하는 것이 함께 있습니다. 가운데 값은 내지 않습니다. 잰 값과 공구의 휨, 앞 공구가 남긴 살부터 보십시오.',
  apart: '같은 쪽을 말하지만 한 값으로는 모두 공차에 들지 않습니다.',
  under: '보정 둘이 함께 만든 치수뿐이라 어느 쪽인지 정할 수 없습니다. 이 공구만 깎은 치수를 하나 더 재십시오.',
  stuck: '함께 든 다른 보정이 정해지지 않아 셈하지 않았습니다.',
};
/** 보정을 늘릴 때와 줄일 때 공구가 가는 쪽 */
const MOVES: Record<GaugeReg['kind'], readonly [up: string, down: string]> = {
  rad: ['공구가 벽에서 물러납니다: 포켓과 구멍은 작아지고 섬은 커집니다.', '공구가 벽으로 더 갑니다: 포켓과 구멍은 커지고 섬은 작아집니다.'],
  len: ['공구가 올라갑니다: 깊이가 얕아집니다.', '공구가 내려갑니다: 깊이가 깊어집니다.'],
  x: ['날이 X+로 갑니다: 바깥지름도 안지름도 커집니다.', '날이 X−로 갑니다: 바깥지름도 안지름도 작아집니다.'],
  z: ['깎은 면이 앞(Z+)으로 갑니다.', '깎은 면이 척 쪽(Z−)으로 갑니다.'],
  org: ['', ''],
};

interface Row {
  name: string;
  nominal: number | null;
  up: number | null;
  low: number | null;
  got: number | null;
  spot: string;
}
type Entry = 'r' | 'd' | '';
interface Saved {
  rad: Entry;
  x: Entry;
  docs: Record<string, Row[]>;
}
const numOr = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const rowOf = (v: Record<string, unknown>): Row => ({ name: String(v.name ?? '').slice(0, 60), nominal: numOr(v.nominal), up: numOr(v.up), low: numOr(v.low), got: numOr(v.got), spot: String(v.spot ?? '') });
function saved(): Saved {
  const v = readJson<Record<string, unknown>>(GAUGE_KEY, {});
  const entry = (x: unknown): Entry => (x === 'r' || x === 'd' ? x : '');
  return { rad: entry(v.rad), x: entry(v.x), docs: Object.fromEntries(Object.entries(plain(v.docs) ? v.docs : {}).flatMap(([k, l]) => (Array.isArray(l) ? [[k, l.filter(plain).slice(0, ROWS).map(rowOf)]] : []))) };
}
function remember(name: string, rows: readonly Row[], patch: Partial<Pick<Saved, 'rad' | 'x'>> = {}): void {
  const was = saved();
  const { [name]: _, ...rest } = was.docs;
  const old = Object.entries(rest);
  saveValue(GAUGE_KEY, { ...was, ...patch, docs: { ...Object.fromEntries(old.slice(Math.max(0, old.length - FILES + 1))), ...(rows.length ? { [name]: rows } : {}) } });
}
const BLANK: Row = { name: '', nominal: null, up: null, low: null, got: null, spot: '' };

/** 다 넣은 치수 하나 */
interface Full {
  row: Row;
  n: number;
  spot: GaugeSpot;
  up: number;
  low: number;
}

export function startGauge(view: SimView, app: SimHost, d: NcDoc): void {
  const nc = d.nc!;
  const inch = nc.units === 'inch';
  const u = unitLabel(d.scene.units);
  const digits = inch ? 4 : 3;
  const lathe = !!nc.lathe;
  const hei = nc.kind === 'heidenhain';
  /** 도면의 치수에서 이만큼 안의 것을 찾는다 */
  const reach = inch ? 0.02 : 0.5;
  let job: AbortController | null = null;
  let spots: { find(nominal: number | null, within: number, line?: number): GaugeSpot[]; regs: Map<string, GaugeReg> } | null = null;
  let note: Node[] = [];
  let rows: Row[] = saved().docs[d.name]?.map((r) => ({ ...r })) ?? [];
  let { rad, x } = saved();
  // Heidenhain의 DR과 Sinumerik의 반지름 마모는 반지름이고, LinuxCNC의 공구 표는 지름이다
  if (!rad && (hei || nc.dialect === 'siemens')) rad = 'r';
  if (!rad && nc.dialect === 'linuxcnc') rad = 'd';
  let done: { full: Full[]; result: GaugeResult } | null = null;

  const about = h('p', {}, '첫 제품에서 잰 치수를 도면의 치수 · 공차와 함께 넣으면, 그 면을 마지막으로 깎은 공구의 어느 보정을 얼마나 고칠지 셈합니다. 기계에는 아무것도 보내지 않고 프로그램의 글도 바꾸지 않습니다.');
  const told = h('p', { class: 'hint', role: 'status' });
  const seen = h('div', {});
  const form = h('div', { class: 'pl-form' });
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const csv = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, '측정표를 CSV로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const close = openModal({ parent: document.getElementById('app')!, title: '첫 제품 재고 보정 고치기', body: [about, told, seen, form, out], buttons: [csv, no], describe: about, first: no, onCancel: () => job?.abort() });
  const leave = (): void => {
    job?.abort();
    close();
  };
  no.addEventListener('click', leave);
  csv.addEventListener('click', () => done && withExport('측정표를 CSV로 저장', (m) => m.saveGauge(d, tables(done!.full, done!.result))));

  // ───────────────────────── 글 ─────────────────────────
  const fix = (v: number): string => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits);
  const signed = (v: number): string => `${Number(fix(v)) > 0 ? '+' : ''}${fix(v).replace('-', '−')}`;
  const nameOf = (r: Row, n: number): string => r.name || uiText(`치수 ${fmtInt(n + 1)}`);
  const own = (r: Row, n: number): HTMLElement => h('span', { translate: r.name ? 'no' : null }, nameOf(r, n));
  const at = (line: number): HTMLElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, line)));
    b.addEventListener('click', () => {
      leave();
      app.selectLine(line, undefined, true);
    });
    return b;
  };
  const toolText = (n: number): string => toolName(d, n)[0];
  const spotText = (s: GaugeSpot): string => `${uiText(KIND[s.kind])} ${ROUND.has(s.kind) ? '⌀' : ''}${fix(s.value)} · ${s.faces.map((f) => (f.tool < 0 ? uiText('소재') : `${toolText(f.tool)} ${uiText(`${fmtInt(f.line + 1)}번 줄`)}`)).join(' – ')}`;
  /** 기계에 넣는 수: 반지름을 지름으로, 지름을 반지름으로 */
  const wide = (r: GaugeReg, how: Entry): number => (r.kind === 'rad' && how === 'd' ? 2 : r.kind === 'x' && how === 'r' ? 0.5 : 1);
  const howOf = (r: GaugeReg): Entry => (r.kind === 'rad' ? rad : r.kind === 'x' ? x || 'd' : 'r');
  const regOf = (id: string): GaugeReg => spots!.regs.get(id)!;
  const HOW = { r: '반지름으로 넣음', d: '지름으로 넣음' } as const;
  /** 보정 칸의 이름 */
  const WORD: Record<GaugeReg['kind'], string> = { rad: '반경 보정', len: '길이 보정', x: '공구 보정', z: '공구 보정', org: '작업 원점' };
  const regName = (r: GaugeReg): HTMLElement => h('span', {}, h('b', { translate: 'no' }, r.name), ' ', h('span', {}, WORD[r.kind]), ...(r.tool >= 0 && !r.name.startsWith('T') ? [' · ', h('span', { translate: toolName(d, r.tool)[1] !== undefined ? 'no' : null }, toolText(r.tool))] : []));
  const value = (r: GaugeReg, v: number): HTMLElement => {
    const how = howOf(r);
    if (r.kind === 'rad' && !how) return h('span', {}, h('span', {}, `반지름으로 넣는 기계 ${signed(v)}`), ' · ', h('span', {}, `지름으로 넣는 기계 ${signed(2 * v)}`));
    return h('span', {}, h('b', { class: 'ga-value', translate: 'no' }, signed(v * wide(r, how))), ` ${u}`, ...(how && (r.kind === 'rad' || r.kind === 'x') ? [' ', h('span', { class: 'dim' }, HOW[how])] : []));
  };

  // ───────────────────────── 치수 찾기 ─────────────────────────
  async function look(): Promise<void> {
    job?.abort();
    const { signal } = (job = new AbortController());
    spots = null;
    told.textContent = '프로그램에서 잴 수 있는 면을 찾는 중입니다.';
    try {
      const got = await view.gauge(d, signal);
      if (signal.aborted) return;
      if (!got) return leave();
      told.textContent = '';
      if (typeof got === 'string') return seen.replaceChildren(h('p', { class: 'ud-error' }, got));
      const alive = (): boolean => !signal.aborted && app.doc === d;
      const found = 'turn' in got ? await sliced(turnSpots(turnGauge(nc, got.turn.loops, got.turn.rows, got.turn.sure)), alive) : await sliced(millSpots(millGauge(got.mill, wcsLabel)), alive);
      if (!found) return;
      spots = found;
      job = null;
      const sure = 'turn' in got ? got.turn.sure : got.mill.stock.sure;
      const lost = 'mill' in got && got.lost;
      const left = 'left' in found ? found.left : null;
      note = [
        ...('mill' in got && got.seat ? [h('p', { class: 'ce-note' }, h('span', {}, '여러 자리에 놓은 파일이라 이 자리의 부품 하나만 봤습니다. 다른 자리는 깎기 탭의 「고칠 자리」에서 고르십시오:'), ' ', h('b', { translate: 'no' }, got.seat))] : []),
        ...(lost ? [h('p', { class: 'ud-error' }, '반경 보정을 켠 줄에 적힌 길이 도면의 윤곽인지 공구 중심의 길인지 모릅니다. 고르지 않으면 폭과 지름이 공구 지름만큼 다르게 나옵니다.')] : []),
        ...(sure ? [] : [h('p', { class: 'ce-note' }, '소재의 크기를 어림했습니다. 깎지 않은 면에서 잰 치수(소재의 윗면에서 깊이, 옆면에서 거리)는 깎기 탭에 소재의 실제 크기를 넣으면 나옵니다.')]),
        ...(left?.tilt ? [h('p', { class: 'ce-note' }, `공구가 기운 절삭 이동 ${fmtInt(left.tilt)}개는 보지 않았습니다.`)] : []),
        ...(left?.slope ? [h('p', { class: 'ce-note' }, `볼 · 뾰족한 날이나 비스듬히 내려가는 길로 깎은 면은 찾지 않습니다(이동 ${fmtInt(left.slope)}개).`)] : []),
      ];
      fill();
      if (document.activeElement === no) (form.querySelector<HTMLElement>('.ga-row input') ?? form.querySelector<HTMLElement>('.share-actions button'))?.focus({ preventScroll: true });
    } catch (e) {
      if (signal.aborted) return;
      told.textContent = '';
      console.error(e);
      seen.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`잴 수 있는 면을 찾지 못했습니다: ${errorParts(e)}`)));
    }
  }
  /** 도면의 치수에 맞는 것. 보정과 꼴이 같은 것(같은 공구로 뚫은 구멍 넷)은 하나로 묶는다 */
  function fits(r: Row): { spot: GaugeSpot; more: number }[] {
    if (r.nominal === null || !spots) return [];
    const out: { spot: GaugeSpot; more: number; key: string }[] = [];
    for (const s of nearest(spots.find(r.nominal, reach), r.nominal, reach, 400)) {
      const key = `${s.kind} ${fix(s.value)} ${s.why} ${s.faces.map((f) => f.tool).join()} ${s.terms.map((t) => `${t.reg}${t.k}`).join()} ${s.org ? `${s.org.reg}${s.org.k}` : ''}`;
      const had = out.find((o) => o.key === key);
      if (had && had.spot.id !== r.spot && s.id !== r.spot) had.more++;
      else if (had && s.id === r.spot) [had.spot, had.more] = [s, had.more + 1];
      else if (had) had.more++;
      else out.push({ spot: s, more: 0, key });
    }
    return out.slice(0, 40);
  }
  /** 저절로 고를 것: 도면에 가장 가까운 것이 하나뿐일 때만 */
  function auto(list: readonly { spot: GaugeSpot }[], nominal: number): string {
    const far = (s: GaugeSpot): number => Math.abs(s.value - nominal);
    const [a, b] = list.filter((f, _, l) => !f.spot.faces.some((x) => x.far) || l.every((q) => q.spot.faces.some((x) => x.far)));
    return a && (!b || far(b.spot) > far(a.spot) + 10 ** -digits) ? a.spot.id : '';
  }

  // ───────────────────────── 넣기 ─────────────────────────
  const line = (label: string | Node, ...c: (Node | string)[]): HTMLElement => h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': typeof label === 'string' ? label : label.textContent }, h('span', { class: 'k' }, label), h('div', { class: 'pl-cells' }, ...c));
  const pick = (label: string, now: string, options: readonly (readonly [string, string])[], set: (v: string) => void): HTMLElement => {
    const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t]) => h('option', { value: v }, t)));
    el.value = now;
    el.addEventListener('change', () => set(el.value));
    return el;
  };
  const keep = (): void => remember(d.name, rows.filter((r) => r.nominal !== null || r.name), { rad, x });
  function fill(focus?: { row: number; field: string }): void {
    seen.replaceChildren(...note);
    const list = h('div', { class: 'ga-rows' }, ...rows.map((r, n) => rowEl(r, n)));
    const add = h('button', { class: 'btn small', type: 'button' }, '치수 더하기');
    add.addEventListener('click', () => {
      rows.push({ ...BLANK });
      fill({ row: rows.length - 1, field: 'nominal' });
      show();
    });
    form.replaceChildren(
      ...(nc.compRuns?.length && !lathe && !hei && note.some((n) => n instanceof HTMLElement && n.classList.contains('ud-error'))
        ? [line('보정을 켠 줄에 적힌 길', pick('보정을 켠 줄에 적힌 길', d.compAs ?? '', [['', '고르십시오'], ['outline', '도면의 윤곽(공구 반지름만큼 옮겨 깎음)'], ['center', '공구 중심의 길(그대로 깎음)']], (v) => {
            view.setComp(d, (v || undefined) as 'outline' | 'center' | undefined);
            void look();
          }))]
        : []),
      ...(lathe
        ? [line('X 보정을 넣는 법', pick('X 보정을 넣는 법', x || 'd', [['d', '지름으로'], ['r', '반지름으로']], (v) => again({ x: v as Entry })))]
        : hei
          ? []
          : [line('반경 보정을 넣는 법', pick('반경 보정을 넣는 법', rad, [...(rad ? [] : [['', '모름(두 값을 모두 보임)'] as const]), ['r', '반지름으로'], ['d', '지름으로']], (v) => again({ rad: v as Entry })))]),
      h('h3', { class: 'ce-head' }, '잰 치수'),
      list,
      h('p', { class: 'share-actions' }, add),
      ...offers(),
      paste(),
    );
    if (!rows.length) list.append(h('p', { class: 'hint' }, '도면의 치수를 넣으면 프로그램에서 그 치수가 나오는 면을 찾습니다.'));
    if (focus) form.querySelectorAll<HTMLElement>('.ga-row')[focus.row]?.querySelector<HTMLElement>(`[data-field="${focus.field}"]`)?.focus({ preventScroll: true });
    if (focus) document.activeElement?.scrollIntoView?.({ block: 'nearest' });
    show();
  }
  function again(patch: { rad?: Entry; x?: Entry }): void {
    ({ rad, x } = { rad, x, ...patch });
    keep();
    show();
  }
  function rowEl(r: Row, n: number): HTMLElement {
    const at1 = fmtInt(n + 1);
    const LABEL = { nominal: ['도면 치수', `도면 치수 ${at1}`], up: ['위 공차', `위 공차 ${at1}`], low: ['아래 공차', `아래 공차 ${at1}`], got: ['잰 값', `잰 값 ${at1}`] } as const;
    const el = h('div', { class: 'ga-row', role: 'group', 'aria-label': `치수 ${fmtInt(n + 1)}` });
    const says = h('p', { class: 'hint' });
    const where = h('select', { class: 'select', 'aria-label': `잰 곳 ${at1}` });
    const list = (): void => {
      const all = fits(r);
      if (r.spot && !all.some((f) => f.spot.id === r.spot)) r.spot = '';
      if (!r.spot && r.nominal !== null) r.spot = auto(all, r.nominal);
      where.replaceChildren(h('option', { value: '' }, all.length ? '잰 곳을 고르십시오' : '맞는 면 없음'), ...all.map(({ spot, more }) => h('option', { value: spot.id, 'data-i18n-skip': true }, spotText(spot) + (more ? ` ${uiText(`외 ${fmtInt(more)}곳`)}` : ''))));
      where.value = r.spot;
      where.hidden = r.nominal === null;
      const now = all.find((f) => f.spot.id === r.spot)?.spot;
      says.replaceChildren(...(r.nominal === null ? [] : !all.length ? [h('span', {}, `프로그램에서 이 치수(±${reach} ${u})가 나오는 면을 찾지 못했습니다.`)] : now?.why ? [h('span', {}, LOCK[now.why])] : !now && all.length > 1 ? [h('span', {}, `맞는 면이 ${fmtInt(all.length)}개입니다. 잰 곳을 고르십시오.`)] : []));
    };
    where.addEventListener('change', () => {
      r.spot = where.value;
      list();
      keep();
      show();
    });
    const field = (key: keyof typeof LABEL): HTMLElement => {
      const [shown, label] = LABEL[key];
      const input = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': label, 'data-field': key });
      input.value = r[key] === null ? '' : String(r[key]);
      input.addEventListener('change', () => {
        const v = readNum(input, NUM_ANY, () => true, key === 'nominal' || key === 'got' ? [0, 1e5, '0 이상의 수를 넣으십시오.'] : [-1e3, 1e3, '-1,000~1,000 사이의 수를 넣으십시오.']);
        if (v === undefined) return;
        r[key] = v;
        if (key === 'nominal') {
          r.spot = '';
          list();
        }
        // 위 공차만 적으면 ±로 본다
        if (key === 'up' && v !== null && r.low === null) {
          r.low = -Math.abs(v);
          el.querySelector<HTMLInputElement>('[data-field="low"]')!.value = String(r.low);
        }
        keep();
        show();
      });
      return h('label', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), input);
    };
    const name = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 60, 'aria-label': `치수 이름 ${at1}`, value: r.name });
    name.addEventListener('change', () => {
      r.name = name.value.trim();
      keep();
      show();
    });
    const drop = h('button', { class: 'btn small', type: 'button', 'aria-label': `치수 ${fmtInt(n + 1)} 빼기` }, '빼기');
    drop.addEventListener('click', () => {
      rows.splice(n, 1);
      keep();
      fill(rows.length ? { row: Math.min(n, rows.length - 1), field: 'nominal' } : undefined);
      if (!rows.length) form.querySelector<HTMLButtonElement>('.share-actions button')?.focus({ preventScroll: true });
    });
    list();
    el.append(h('div', { class: 'prop-row edit ga-cells' }, h('div', { class: 'pl-cells' }, h('label', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, '이름'), name), field('nominal'), field('up'), field('low'), field('got'), drop)), where, says);
    return el;
  }
  /** 프로그램에 있는 치수: 고른 줄이 깎은 것과, 지름 · 깊이(선반은 길이까지) 모두 */
  function offers(): HTMLElement[] {
    const item = (s: GaugeSpot): HTMLElement => {
      const b = h('button', { class: 'linkish', type: 'button', 'data-i18n-skip': true }, spotText(s));
      b.addEventListener('click', () => {
        rows.push({ ...BLANK, nominal: Number(fix(s.value)), spot: s.id });
        keep();
        fill({ row: rows.length - 1, field: 'up' });
      });
      return h('li', {}, b);
    };
    const list = (key: string, all: readonly GaugeSpot[]): HTMLElement[] => {
      const seenKeys = new Set<string>();
      const once = all.filter((s) => {
        const k = `${s.kind} ${fix(s.value)} ${s.faces.map((f) => f.line).join()}`;
        return !seenKeys.has(k) && !!seenKeys.add(k);
      });
      delete d.shown?.[key];
      return once.length ? (moreList(d, key, h('ul', { class: 'rs-why' }), once.length, 8, (k) => item(once[k]!)).filter(Boolean) as HTMLElement[]) : [];
    };
    const picked = d.selLine >= 0 ? list('gauge-line', spots!.find(null, 0, d.selLine).filter((s) => !s.why || s.why === 'drill')) : [];
    // 637차: 3D나 목록에서 잇달아 고른 두 줄이 함께 만든 치수
    const was = d.selWas ?? -1;
    const two = d.selLine >= 0 && was >= 0 && was !== d.selLine ? list('gauge-two', spots!.find(null, 0, d.selLine).filter((s) => s.faces.some((f) => f.line === was) && !rows.some((r) => r.spot === s.id))) : [];
    const all = list('gauge-all', spots!.find(null, 0));
    return [
      h('details', { class: 'ga-more', open: two.length > 0 || (picked.length > 0 && !rows.length) }, h('summary', {}, '프로그램에 있는 치수에서 고르기'),
        ...(two.length ? [h('h4', {}, `잇달아 고른 두 줄(${fmtInt(was + 1)}번 줄과 ${fmtInt(d.selLine + 1)}번 줄) 사이의 치수`), ...two] : []),
        ...(d.selLine >= 0 ? [h('h4', {}, `고른 줄(${fmtInt(d.selLine + 1)}번 줄)이 깎은 치수`), ...(picked.length ? picked : [h('p', { class: 'hint' }, '이 줄이 깎은 면에서 잴 수 있는 치수를 찾지 못했습니다.')])] : [h('p', { class: 'hint' }, '3D에서 벽이나 길을 눌러 줄을 고른 뒤 이 상자를 열면, 그 줄이 깎은 치수가 여기에 먼저 나옵니다. 면 둘을 잇달아 누르고 열면 그 사이의 치수가 나옵니다.')]),
        h('h4', {}, lathe ? '지름과 길이' : '지름과 깊이'),
        ...(all.length ? all : [h('p', { class: 'hint' }, '찾은 치수가 없습니다.')]),
      ),
    ];
  }
  function paste(): HTMLElement {
    const text = h('textarea', { class: 'num-input pw-table', rows: 3, 'aria-label': '붙여 넣을 표(이름, 도면 치수, 위 공차, 아래 공차, 잰 값)', spellcheck: 'false' });
    const says = h('p', { class: 'hint', role: 'status' });
    const go = h('button', { class: 'btn small', type: 'button' }, '표에서 읽기');
    go.addEventListener('click', () => {
      const { rows: got, bad } = readEntries(text.value);
      if (!got.length) {
        says.textContent = '읽은 줄이 없습니다. 한 줄에 이름, 도면 치수, 위 공차, 아래 공차, 잰 값을 쉼표나 탭으로 나눠 적으십시오.';
        return;
      }
      const free = ROWS - rows.length;
      rows = [...rows.filter((r) => r.nominal !== null || r.name), ...got.slice(0, free).map((e: GaugeEntry): Row => ({ ...e, spot: '' }))];
      keep();
      fill();
      out.scrollIntoView?.({ block: 'nearest' });
      const now = form.querySelector<HTMLElement>('.ga-more-table [role=status]')!;
      form.querySelector<HTMLDetailsElement>('.ga-more-table')!.open = true;
      now.replaceChildren(h('span', {}, `${fmtInt(Math.min(free, got.length))}줄을 읽었습니다.`), ...(bad.length ? [' ', h('span', {}, `읽지 못한 줄: ${bad.map((b) => b + 1).join(', ')}`)] : []));
      form.querySelector<HTMLElement>('.ga-more-table button')?.focus({ preventScroll: true });
    });
    return h('details', { class: 'ga-more ga-more-table' }, h('summary', {}, '표에서 붙여 넣기'), h('p', { class: 'hint' }, '한 줄에 치수 하나: 이름, 도면 치수, 위 공차, 아래 공차, 잰 값. 표 계산 프로그램에서 복사한 칸이나 CSV를 그대로 붙여 넣으면 됩니다.'), text, h('p', { class: 'share-actions' }, go), says);
  }

  // ───────────────────────── 답 ─────────────────────────
  function solve(): { full: Full[]; result: GaugeResult } {
    const full = rows.flatMap((row, n): Full[] => {
      const spot = row.nominal === null || !row.spot ? undefined : spots!.find(row.nominal, reach).find((s) => s.id === row.spot);
      return spot && row.got !== null && row.up !== null && row.low !== null && row.up >= row.low ? [{ row, n, spot, up: row.up, low: row.low }] : [];
    });
    const place = 10 ** digits;
    const result = solveGauge(
      full.map(({ row, spot, up, low }) => ({ nominal: row.nominal!, up, low, got: row.got!, terms: spot.terms, org: spot.org })),
      (id, v) => {
        const w = wide(regOf(id), howOf(regOf(id)));
        return Math.round(v * w * place) / place / w;
      },
    );
    return { full, result };
  }
  const inside = (f: Full, v: number): boolean => v >= f.row.nominal! + f.low - 1e-9 && v <= f.row.nominal! + f.up + 1e-9;
  function show(): void {
    done = null;
    csv.disabled = true;
    delete d.gauge;
    if (!spots) return out.replaceChildren();
    const wrong = rows.flatMap((r, n) => (r.up !== null && r.low !== null && r.up < r.low ? [n] : []));
    const got = solve();
    const says = wrong.map((n) => h('p', { class: 'ud-error' }, own(rows[n]!, n), ': ', h('span', {}, '위 공차가 아래 공차보다 작습니다.')));
    if (!got.full.length) return out.replaceChildren(...says);
    done = got;
    csv.disabled = false;
    const paper = h('input', { type: 'checkbox' });
    const mine = got;
    paper.addEventListener('change', () => {
      if (paper.checked) d.gauge = () => [h('h2', {}, '첫 제품의 측정표'), table(mine, null), h('h3', {}, '고칠 보정'), ...regList(mine, false), h('p', { class: 'sheet-note' }, '더할 값입니다. 마모 칸에 지금 든 값에 더하십시오.')];
      else delete d.gauge;
    });
    const written = writes();
    out.replaceChildren(
      ...says,
      h('h3', { class: 'ce-head' }, '고칠 보정'),
      ...shared(got),
      ...regList(got, true),
      ...locked(got),
      h('h3', { class: 'ce-head' }, '측정표'),
      h('div', { class: 'table-wrap' }, table(got, 'grid ce-table')),
      h('h3', { class: 'ce-head' }, '조심할 것'),
      h(
        'ul',
        { class: 'rs-why' },
        h('li', {}, '적은 값은 더할 값입니다. 기계의 마모 칸(보정 칸)에 지금 든 값에 더하십시오. 덮어쓰지 마십시오.'),
        ...(lathe ? [h('li', {}, 'X의 값은 지름의 변화입니다. 반지름으로 넣는 기계면 위에서 고르십시오.')] : [h('li', {}, '폭과 지름은 반지름의 두 배로 변합니다. 지름이 0.02 크면 반지름 보정은 0.01을 고칩니다.')]),
        ...(nc.notices.some((x) => x.kind === 'missing-program') ? [h('li', {}, '찾지 못한 부프로그램이 있습니다. 거기서 공구나 보정을 바꾸면 고칠 칸이 다릅니다. 그 파일을 함께 여십시오.')] : []),
        ...(written >= 0 ? [h('li', {}, h('span', {}, '이 프로그램은 보정 값을 스스로 적습니다. 기계에서 고친 값을 덮을 수 있습니다:'), ' ', at(written))] : []),
        h('li', {}, '치수는 공구와 소재가 휘지 않는다고 보고 셈했습니다. 한 번에 다 고치지 말고, 고친 뒤 다시 깎아 재십시오.'),
      ),
      h('label', { class: 're-check' }, paper, h('span', {}, '이 표를 작업 시트에도 싣기')),
    );
  }
  /** 프로그램이 보정 값을 적는 줄(없으면 -1) */
  function writes(): number {
    for (let l = 0; l < nc.source.lineCount; l++) if (/^[^(;]*(?:G\s*10\s*L\s*1[0-3]?(?!\d)|\$TC_DP\d|\bTOOL\s+DEF\b)/i.test(sourceLine(nc.source, l))) return l;
    return -1;
  }
  const shared = ({ full, result }: { full: Full[]; result: GaugeResult }): HTMLElement[] =>
    result.together.map((t) =>
      h('div', { class: 'ga-reg' }, h('p', {}, regName(regOf(t.reg)), ' ', value(regOf(t.reg), t.value)), h('p', { class: 'hint' }, h('span', {}, '깎지 않은 면에서 잰 치수들이 함께 밀렸습니다. 공구마다 고치는 대신 원점 하나를 옮기면 모두 공차에 듭니다. 아래 값과 함께 넣지 마십시오.'), ' ', ...names(full, t.dims))),
    );
  const names = (full: readonly Full[], dims: readonly number[]): Node[] => dims.flatMap((i, k) => [...(k ? [document.createTextNode(' · ')] : []), own(full[i]!.row, full[i]!.n)]);
  function regList({ full, result }: { full: Full[]; result: GaugeResult }, live: boolean): HTMLElement[] {
    const list = result.regs.map((a) => {
      const r = regOf(a.reg);
      const sets = a.state === 'set' && a.value !== null;
      // 이 보정이 움직이는 치수들
      const own2 = full.flatMap((f, i) => (f.spot.terms.some((t) => t.reg === a.reg) ? [{ f, i }] : []));
      const zero = sets && Math.abs(a.value!) < 0.5 * 10 ** -digits;
      return h(
        'div',
        { class: 'ga-reg' },
        h('p', {}, regName(r), ' — ', ...(sets && !zero ? [h('span', {}, '더할 값'), ' ', value(r, a.value!)] : [h('span', {}, zero ? STATE.fine : STATE[a.state])])),
        ...(a.state === 'split' && a.range ? [h('p', { class: 'hint' }, `모두 공차에 드는 값은 ${signed(a.range[0] * wide(r, howOf(r) || 'r'))} ~ ${signed(a.range[1] * wide(r, howOf(r) || 'r'))}뿐입니다.`)] : []),
        ...(a.alone !== null ? [h('p', { class: 'hint' }, h('span', {}, '이것 하나만 고친다면'), ' ', value(r, a.alone))] : []),
        ...(a.state === 'split' || a.state === 'apart' || a.state === 'keep' ? [h('ul', { class: 'rs-why' }, ...votes(full, a, r))] : []),
        ...(sets && !zero && live ? [picture(r, a.value! > 0, own2.map((o) => o.f.spot.kind))] : sets && !zero ? [h('p', { class: 'hint' }, MOVES[r.kind][a.value! > 0 ? 0 : 1])] : []),
        ...own2.flatMap(({ f, i }) => (sets && result.after[i] !== null && !inside(f, result.after[i]!) ? [h('p', { class: 'ud-error' }, own(f.row, f.n), ': ', h('span', {}, `이 값을 넣으면 공차를 벗어납니다: ${fix(result.after[i]!)}`))] : [])),
      );
    });
    return list.length ? list : [h('p', {}, '고칠 보정을 말할 수 있는 치수가 없습니다.')];
  }
  /** 치수마다 이 보정을 얼마나 고치라 하는가 */
  const votes = (full: readonly Full[], a: GaugeAnswer, r: GaugeReg): HTMLElement[] =>
    a.dims.flatMap((i) => {
      const f = full[i]!;
      const t = f.spot.terms.find((q) => q.reg === a.reg);
      return t && f.spot.terms.length === 1 ? [h('li', {}, own(f.row, f.n), ' ', h('span', { translate: 'no' }, `${fix(f.row.got!)}`), ' → ', value(r, (f.row.nominal! + (f.up + f.low) / 2 - f.row.got!) / t.k))] : [];
    });
  const locked = ({ full, result }: { full: Full[]; result: GaugeResult }): HTMLElement[] => {
    const list = full.filter((f, i) => f.spot.why && !(f.spot.org && result.together.some((t) => t.dims.includes(i))));
    return list.length ? [h('h3', { class: 'ce-head' }, '고칠 보정을 말하지 못한 치수'), h('ul', { class: 'rs-why' }, ...list.map((f) => h('li', {}, own(f.row, f.n), ' — ', h('span', {}, LOCK[f.spot.why!]), ...(f.spot.org ? [' ', h('span', {}, '작업 원점을 옮기면 바뀌지만 나머지도 함께 옮겨집니다. 같은 쪽에서 잰 치수를 하나 더 넣어 함께 밀렸는지 보십시오.')] : []))))] : [];
  };
  /** 측정표 */
  function table({ full, result }: { full: Full[]; result: GaugeResult }, look: string | null): HTMLElement {
    const num = (t: string): HTMLElement => h('th', { class: 'num' }, t);
    const cell = (...c: (Node | string)[]): HTMLElement => h('td', { class: 'num' }, ...c);
    return h(
      'table',
      { class: look, 'aria-label': '측정표' },
      h('thead', {}, h('tr', {}, h('th', {}, '치수'), num(`도면(${u})`), num('공차'), num('잰 값'), num('가운데에서'), num('예상'), h('th', {}, '고칠 보정'), h('th', {}, '면을 깎은 줄'))),
      h('tbody', {}, ...full.map((f, i) => {
        const { row, spot, up, low, n } = f;
        const after = spot.terms.length ? result.after[i]! : null;
        const mark = (v: number): HTMLElement => h(inside(f, v) ? 'span' : 'b', { class: inside(f, v) ? null : 'hole-bad' }, fix(v), ...(inside(f, v) ? [] : [' ', h('span', {}, '벗어남')]));
        return h(
          'tr',
          {},
          h('td', { class: 'wrap ga-dim' }, own(row, n), h('div', { class: 'hint' }, KIND[spot.kind])),
          cell(fix(row.nominal!)),
          cell(signed(up), ' / ', signed(low)),
          cell(mark(row.got!)),
          cell(signed(row.got! - row.nominal! - (up + low) / 2)),
          cell(after === null ? '—' : mark(after)),
          h('td', { class: 'wrap', translate: 'no' }, spot.terms.map((t) => t.reg).join(', ') || '—'),
          h('td', { class: 'wrap' }, ...spot.faces.flatMap((s, k) => [...(k ? [' – '] : []), s.line < 0 ? h('span', {}, '소재') : look ? at(s.line) : mixSpan(lineAtLabel(d, s.line))])),
        );
      })),
    );
  }
  /** 공구가 어느 쪽으로 가는지. 살은 옅은 면, 공구는 굵은 선, 가는 쪽은 화살표 */
  function picture(r: GaugeReg, up: boolean, kinds: readonly SpotKind[]): HTMLElement {
    const el = (tag: string, attrs: Record<string, string>): SVGElement => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    const outer = kinds.length > 0 && kinds.every((k) => k === 'boss' || k === 'land' || k === 'od');
    const part = (p: string): SVGElement => el('path', { d: p, class: 'ga-part' });
    const tool = (p: string): SVGElement => el('path', { d: p, class: 'ga-tool' });
    // 화살표: 자리에서 dx · dy로
    const arrow = (cx: number, cy: number, dx: number, dy: number): SVGElement => el('path', { d: `M${cx} ${cy}l${dx} ${dy}m${-dx * 0.3 - dy * 0.2} ${-dy * 0.3 - dx * 0.2}l${dx * 0.3 + dy * 0.2} ${dy * 0.3 + dx * 0.2}l${-dx * 0.3 + dy * 0.2} ${-dy * 0.3 + dx * 0.2}`, class: 'ga-move' });
    const s = up ? 1 : -1;
    const ring = (cx: number, cy: number, q: number): string => `M${cx - q} ${cy}a${q} ${q} 0 1 0 ${2 * q} 0a${q} ${q} 0 1 0 ${-2 * q} 0`;
    const art: SVGElement[] =
      r.kind === 'rad'
        ? outer
          ? [part('M45 10h50v44h-50z'), tool(ring(107, 32, 12)), arrow(107, 32, s * 24, 0)]
          : [part('M4 4h132v56h-132zM30 14v36h80v-36z'), tool(ring(98, 32, 12)), arrow(98, 32, s * -24, 0)]
        : r.kind === 'len'
          ? [part('M4 24h40v24h52v-24h40v36h-132z'), tool('M58 4v44h24v-44'), arrow(70, up ? 40 : 16, 0, up ? -24 : 24)]
          : r.kind === 'x'
            ? kinds.includes('id') && !kinds.includes('od')
              ? [part('M10 6h90v14h-90zM10 44h90v14h-90z'), tool('M136 26h-46v-6l8 6'), arrow(80, up ? 40 : 24, 0, up ? -16 : 16)]
              : [part('M10 26h90v32h-90z'), tool('M78 2l-8 24l18 -10v-14'), arrow(116, up ? 34 : 14, 0, up ? -22 : 22)]
            : [part('M10 30h40v-14h34v42h-74z'), tool('M112 6l-28 10l18 10l12 -8'), arrow(up ? 92 : 122, 46, s * 26, 0)];
    const svg = el('svg', { viewBox: '0 0 140 64' });
    svg.append(...art);
    const text = MOVES[r.kind][up ? 0 : 1];
    return h('figure', { class: 'ga-pic' }, h('div', { role: 'img', 'aria-label': text }, svg), h('figcaption', { class: 'hint', 'aria-hidden': 'true' }, text));
  }
  /** 표 둘: 치수마다, 보정마다 */
  function tables(full: readonly Full[], result: GaugeResult): LoadCell[][][] {
    const len = (v: number | null): LoadCell => (v === null ? '' : [v, digits]);
    return [
      [['치수', '종류', `도면 치수(${u})`, '위 공차', '아래 공차', '프로그램의 치수', '잰 값', '가운데에서', '예상', '고칠 보정', '줄', '판정', '비고'], ...full.map((f, i): LoadCell[] => {
        const { row, spot, up, low, n } = f;
        const after = spot.terms.length ? result.after[i]! : null;
        return [row.name ? { file: row.name } : nameOf(row, n), KIND[spot.kind], len(row.nominal), len(up), len(low), len(spot.value), len(row.got), len(row.got! - row.nominal! - (up + low) / 2), len(after), { file: spot.terms.map((t) => t.reg).join(' ') }, { line: spot.faces.find((s) => s.line >= 0)!.line }, inside(f, row.got!) ? '공차 안' : '벗어남', spot.why ? LOCK[spot.why] : ''];
      })],
      [['고칠 보정', '종류', `더할 값(${u})`, '넣는 법', '비고'], ...result.regs.map((a): LoadCell[] => {
        const r = regOf(a.reg);
        const how = howOf(r);
        return [{ file: r.name }, WORD[r.kind], len(a.state === 'set' ? a.value! * wide(r, how) : null), r.kind === 'rad' || r.kind === 'x' ? HOW[how || 'r'] : '', STATE[a.state]];
      }), ...result.together.map((t): LoadCell[] => [{ file: regOf(t.reg).name }, WORD.org, len(t.value), '', '공구마다 고치는 대신'])],
    ];
  }

  void look();
}
