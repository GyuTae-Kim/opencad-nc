/**
 * 618차: 정보 탭의 「기계의 이동 범위」 — 누를 때 받는 조각(셈은 src/reach.ts, 해석은 워커).
 *
 * - 기계마다 이름을 붙여 축의 범위 · G28 기준점 · 작업 원점 · 공구 길이를 이 브라우저에 기억하고(mm), 파일로 주고받는다. 앱이 정해 둔 수는 없다. 칸에는 문서의 단위로 보인다.
 * - 원점과 공구 길이는 이 프로그램이 쓰는 것만 칸을 둔다(프로그램이 스스로 값을 적은 것은 빼고).
 * - 값을 고치면 답만 다시 그린다: 칸을 다시 만들면 옮겨 가던 초점이 사라진다. 쓰는 원점이 달라졌을 때만 칸도 새로 만든다.
 */
import './edit.css';
import { reachRanges, type ReachRange, type ReachResult, type ReachSetup } from '../reach';
import { ParseWorkerClient } from './client';
import { docLate } from './core';
import { lineAtLabel, unitLabel, type NcDoc } from './doc';
import { withExport } from './doc-late';
import { h, mixSpan, putLive, toast, undoToast } from './dom';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { COORD_RANGE, NUM_ANY, pickFiles, readNum, type InfoPanel } from './panel-info';
import { errorParts } from './protocol';
import { plain, saveValue, settingsOpenOptions, storedObject, type Xyz } from './settings';

const KEY = 'opencad-nc.machines';
/** 저장한 파일의 표지 */
const FILE = 'opencad-nc-machine';
const AXES = ['X', 'Y', 'Z'] as const;
const TOP = 20;

interface Book {
  use: string;
  list: Record<string, ReachSetup>;
}
const none = (): Xyz => [null, null, null];
const xyz = (v: unknown): Xyz => (Array.isArray(v) ? ([0, 1, 2].map((k) => (typeof v[k] === 'number' && Math.abs(v[k]) <= COORD_RANGE[1] ? v[k] : null)) as Xyz) : none());
const table = (v: unknown): Record<string, Xyz> => (plain(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (k.length <= 64 ? [[k, xyz(x)]] : []))) : {});
/** 저장한 것이나 받은 파일 → 쓸 수 있는 것만 */
const machine = (v: unknown): ReachSetup => {
  const o = plain(v) ? v : {};
  return { min: xyz(o.min), max: xyz(o.max), home: xyz(o.home), origins: table(o.origins), lengths: table(o.lengths) };
};
const machines = (v: unknown): Record<string, ReachSetup> => (plain(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (k.trim() && plain(x) ? [[k.trim().slice(0, 80), machine(x)]] : []))) : {});
function read(): Book {
  let v: Record<string, unknown> | null = null;
  try {
    v = storedObject(localStorage.getItem(KEY));
  } catch {
    /* 저장소를 못 쓰면 이번 창에서만 */
  }
  const list = machines(v?.list);
  return { list, use: typeof v?.use === 'string' && Object.hasOwn(list, v.use) ? v.use : (Object.keys(list)[0] ?? '') };
}
let book: Book | null = null;
const save = (next: Book): void => {
  const was = book!;
  book = next;
  saveValue(KEY, next, was, read);
};

interface Seen {
  /** 이 결과를 낸 해석(고쳐 읽으면 다시 본다)과 값 */
  nc: NcDoc['nc'];
  key: string;
  result: ReachResult | null;
  error: unknown;
}
/** 켠 문서와 마지막 답 */
const open = new WeakMap<NcDoc, Seen>();
export const reachOn = (d: NcDoc): boolean => open.has(d);
export function startReach(d: NcDoc): void {
  open.set(d, { nc: null, key: '', result: null, error: null });
}

let client: ParseWorkerClient | null = null;

/** 묶음의 제목 밑을 채운다 */
export function renderReach(p: InfoPanel, d: NcDoc, box: HTMLElement): void {
  const nc = d.nc!;
  const seen = open.get(d)!;
  const inch = nc.units === 'inch';
  const k = inch ? 25.4 : 1;
  const u = unitLabel(d.scene.units);
  const axes = nc.lathe ? [0, 2] : [0, 1, 2];
  const { settings } = p.host;
  book ??= read();
  if (!book.use) {
    // 「기계·읽기 설정」에 넣어 둔 원점과 기준점이 있으면 거기서 시작한다
    const name = `${uiText('기계')} 1`;
    book = { use: name, list: { [name]: { ...machine({}), home: [...settings.referenceMm], origins: { G54: [...settings.offsetMm] } } } };
  }
  const now = (): ReachSetup => book!.list[book!.use]!;
  const edit = (change: (m: ReachSetup) => void): void => {
    const m = structuredClone(now());
    change(m);
    save({ use: book!.use, list: { ...book!.list, [book!.use]: m } });
    void look();
  };

  // ── 기계 고르기 ──
  const pick = h('select', { class: 'select', 'aria-label': '기계' }, ...Object.keys(book.list).map((n) => h('option', { value: n, translate: 'no' }, n)));
  pick.value = book.use;
  const again = (): void => {
    renderReach(p, d, box);
    box.querySelector('select')?.focus({ preventScroll: true });
  };
  pick.addEventListener('change', () => {
    save({ ...book!, use: pick.value });
    again();
  });
  const name = h('input', { type: 'text', class: 'num-input', maxlength: 80, 'aria-label': '기계의 이름' });
  name.value = book.use;
  name.addEventListener('change', () => {
    const to = name.value.trim();
    if (!to || Object.hasOwn(book!.list, to)) {
      name.value = book!.use;
      return;
    }
    save({ use: to, list: Object.fromEntries(Object.entries(book!.list).map(([n, m]) => [n === book!.use ? to : n, m])) });
    again();
  });
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { class: 'btn small', type: 'button' }, label);
    b.addEventListener('click', run);
    return b;
  };
  const free = (base: string): string => {
    let n = 1;
    while (Object.hasOwn(book!.list, `${base} ${n}`)) n++;
    return `${base} ${n}`;
  };
  const add = button('기계 더하기', () => {
    const to = free(uiText('기계'));
    save({ use: to, list: { ...book!.list, [to]: machine({}) } });
    again();
  });
  const drop = button('기계 지우기', () => {
    const was = book!;
    const { [was.use]: _, ...list } = was.list;
    save({ use: Object.keys(list)[0] ?? '', list });
    if (!book!.use) book = null;
    again();
    undoToast('기계를 지웠습니다.', () => {
      book ??= read();
      save({ use: was.use, list: { ...book.list, [was.use]: was.list[was.use]! } });
      if (box.isConnected) again();
    });
  });
  const out = button('기계 파일로 저장', () => withExport('기계 파일로 저장', (m) => m.saveText(book!.use, '.machine.json', new TextEncoder().encode(JSON.stringify({ [FILE]: 1, machines: { [book!.use]: now() } }, null, 2)), '기계를 파일로 저장했습니다.')));
  const load = button('기계 파일 열기…', () =>
    pickFiles(
      p,
      ([f]) =>
        void f!.text().then((t) => {
          const o = storedObject(t);
          const got = o && FILE in o ? Object.entries(machines(o.machines)) : [];
          if (!got.length) return toast('이 앱에서 저장한 기계 파일이 아닙니다.', 'error', 8000);
          // 같은 이름이 있으면 덮어쓰지 않고 다른 이름으로 더한다
          const list = { ...book!.list };
          let use = '';
          for (const [n, m] of got) list[(use = Object.hasOwn(list, n) ? free(n) : n)] = m;
          save({ use, list });
          if (box.isConnected) again();
        }, (e: unknown) => toast([mixSpan(errorParts(e))], 'error', 8000)),
      false,
      '.json',
      false,
    ),
  );

  // ── 수 칸 ──
  const show = (v: number | null | undefined): string => (typeof v === 'number' ? String(Number((v / k).toFixed(inch ? 5 : 4))) : '');
  const line = (label: string, about: HTMLElement | string, get: (m: ReachSetup) => (number | null)[] | undefined, set: (m: ReachSetup, v: Xyz) => void, on = axes): HTMLElement =>
    h(
      'div',
      { class: 'prop-row edit' },
      typeof about === 'string' ? h('span', { class: 'k' }, about) : about,
      h(
        'span',
        { class: 'xyz-input' },
        ...on.map((a) => {
          const el = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': `${label} — ${AXES[a]}`, placeholder: AXES[a]! });
          el.value = show(get(now())?.[a]);
          el.addEventListener('change', () => {
            const n = readNum(el, NUM_ANY, undefined, [COORD_RANGE[0] / k, COORD_RANGE[1] / k, COORD_RANGE[2]]);
            if (n === undefined) return;
            edit((m) => {
              const v = [...(get(m) ?? none())] as Xyz;
              v[a] = n === null ? null : n * k;
              set(m, v);
            });
          });
          return el;
        }),
      ),
    );
  const own = (text: string): HTMLElement => h('span', { class: 'k', translate: 'no' }, text);
  const fixed = [
    line('최소', `최소(${u})`, (m) => m.min, (m, v) => (m.min = v)),
    line('최대', `최대(${u})`, (m) => m.max, (m, v) => (m.max = v)),
    line('G28 기준점', `G28 기준점(${u})`, (m) => m.home, (m, v) => (m.home = v)),
  ];
  const used = h('div');
  /** 칸을 만든 원점과 길이 */
  let made = '';
  const names = (r: ReachResult): void => {
    const key = JSON.stringify([r.origins, r.lengths]);
    if (key === made) return;
    made = key;
    used.replaceChildren(
      ...(r.origins.length ? [h('h4', {}, `작업 원점의 기계 좌표(${u})`), ...r.origins.map((n) => line(n, own(n), (m) => m.origins[n], (m, v) => (m.origins[n] = v)))] : []),
      ...(r.lengths.length ? [h('h4', {}, `공구 길이 보정(${u})`), ...r.lengths.map((n) => line(n, own(n), (m) => m.lengths[n], (m, v) => (m.lengths[n] = v), nc.lathe ? axes : [2]))] : []),
      h('p', { class: 'hint' }, '기계의 원점 화면과 공구 보정 화면에 있는 지금 값을 부호까지 그대로 넣으십시오. 밖(공통) 원점이 0이 아니면 원점에 더하십시오. 비워 두면 그 자리는 모름입니다.'),
    );
  };

  // ── 답 ──
  /** 몇 줄이 넘는지 한 줄(값을 고칠 때마다 읽어 준다)과 그 밑의 표들 */
  const state = h('p', { class: 'reach-state', role: 'status' });
  const says = h('div', { class: 'reach-out' });
  const go = (l: number): HTMLButtonElement => {
    const b = h('button', { class: 'linkish', type: 'button', title: '누르면 그 줄로' }, mixSpan(lineAtLabel(d, l)));
    b.addEventListener('click', () => p.gotoWarning({ text: `reach ${l}`, line: l, lines: [l] }));
    return b;
  };
  const size = (v: number): string => fmtNum(v / k, inch ? 4 : 3);
  const dia = (a: number): string => (nc.lathe && !a ? 'Ø' : '');
  /** 프로그램이 쓰는데 넣지 않은 원점과 길이 */
  const missing = (r: ReachResult): string[] => {
    const setup = now();
    const of = (names: string[], values: Record<string, (number | null)[]>, use: 'origin' | 'length'): string[] =>
      names.flatMap((n) => axes.filter((a) => r.uses.some((x) => x[use] === n && x.axis === a) && (values[n]?.[a] ?? null) === null).map((a) => (use === 'length' && !nc.lathe ? n : `${n} ${AXES[a]}`)));
    return [...of(r.origins, setup.origins, 'origin'), ...of(r.lengths, setup.lengths, 'length'), ...axes.filter((a) => r.homeless[a] && r.unknown[a]).map((a) => `G28 ${AXES[a]}`)];
  };
  const verdict = (r: ReachResult): string => {
    const { min, max } = now();
    if (r.odd) return '이 프로그램은 매크로가 자리를 읽어 길을 바꾸므로 볼 수 없습니다.';
    if (axes.every((a) => min[a] === null && max[a] === null)) return '최소나 최대를 넣으면 범위를 넘는 줄을 찾습니다.';
    // 한 줄이 두 축에서 넘으면 목록에는 둘이지만 줄은 하나다
    if (r.overs.length) return `범위를 넘는 줄 ${fmtInt(new Set(r.overs.map((v) => v.line)).size)}개`;
    return r.blind || axes.some((a) => r.unknown[a]) ? '값을 아는 자리는 모두 범위 안입니다.' : '모두 범위 안입니다.';
  };
  const answer = (r: ReachResult): (Node | null)[] => {
    const setup = now();
    const item = (i: number): HTMLElement => {
      const v = r.overs[i]!;
      const b = h(
        'button',
        { class: 'warn-item', type: 'button', title: '누르면 그 줄로' },
        mixSpan(lineAtLabel(d, v.line), 'ln'),
        h('span', { class: 'msg' }, h('b', {}, v.side ? `${AXES[v.axis]} 최대를 ${size(v.by)} ${u} 넘음` : `${AXES[v.axis]} 최소를 ${size(v.by)} ${u} 넘음`), ' · ', h('span', {}, `기계 좌표 ${AXES[v.axis]} ${dia(v.axis)}${size(v.at)}`)),
        v.count > 1 ? h('span', { class: 'cnt' }, `모두 ${fmtInt(v.count)}번`) : null,
      );
      b.addEventListener('click', () => p.gotoWarning({ text: `reach ${v.line}`, line: v.line, lines: [v.line] }));
      return h('li', {}, b);
    };
    const cell = (line: number | undefined, text: string | Node = ''): HTMLElement => h('td', { class: 'num' }, ...(line === undefined ? ['—'] : [text, ' ', go(line)]));
    const end = (a: number, s: 0 | 1): HTMLElement => cell(r.ends[a]?.[s].line, `${dia(a)}${size(r.ends[a]?.[s].at ?? 0)}`);
    /** 넘었으면 음수를 굵게 */
    const room = (a: number, s: 0 | 1): HTMLElement => {
      const v = r.near[a]![s];
      return cell(v?.line, v && v.room < 0 ? h('b', {}, size(v.room)) : size(v?.room ?? 0));
    };
    const head = (...t: string[]): HTMLElement => h('thead', {}, h('tr', {}, ...t.map((x, i) => h('th', { class: i ? 'num' : null }, x))));
    const far = h(
      'table',
      { class: 'grid', 'aria-label': '축마다 가는 데와 여유' },
      head('축', '가장 작은 자리', '가장 큰 자리', '최소까지 여유', '최대까지 여유'),
      h('tbody', {}, ...axes.map((a) => h('tr', {}, h('td', {}, AXES[a]!), end(a, 0), end(a, 1), room(a, 0), room(a, 1)))),
    );
    const ranges = [...reachRanges(setup, r, 'origin'), ...reachRanges(setup, r, 'length')].filter((x) => Number.isFinite(x.lo) || Number.isFinite(x.hi) || x.without.length);
    const place = (x: ReachRange): HTMLElement => {
      const without = x.without.length ? [' ', h('span', { class: 'ce-note' }, `${x.without.join(' · ')} 값을 몰라 뺌`)] : [];
      const own = (x.name in setup.origins ? setup.origins : setup.lengths)[x.name]?.[x.axis] ?? null;
      const bad = own !== null && (own < x.lo - 0.005 || own > x.hi + 0.005);
      const edge = (v: number, l: number): HTMLElement => h('td', { class: 'num' }, ...(Number.isFinite(v) ? [`${dia(x.axis)}${size(v)} `, go(l)] : ['—']));
      return h(
        'tr',
        {},
        h('td', { class: 'wrap' }, h('span', { translate: 'no' }, `${x.name} ${AXES[x.axis]}`), ...without),
        ...(x.hi < x.lo - 0.005 ? [h('td', { colspan: 2, class: 'wrap' }, h('b', {}, `어디에 두어도 ${size(x.lo - x.hi)} ${u} 넘음`))] : [edge(x.lo, x.loLine), edge(x.hi, x.hiLine)]),
        h('td', { class: 'num' }, own === null ? '—' : bad ? h('b', {}, `${dia(x.axis)}${size(own)}`) : `${dia(x.axis)}${size(own)}`),
      );
    };
    const blank = missing(r);
    const comp = nc.moves.flags.some((f) => f & 3);
    return [
      ...(r.overs.length ? docLate().moreList(d, 'reach', h('ul', { class: 'warn-list' }), r.overs.length, TOP, item) : []),
      h('div', { class: 'table-wrap' }, far),
      ...(ranges.length
        ? [
            h('h4', {}, '프로그램이 다 들어가게 두는 범위'),
            h('div', { class: 'table-wrap' }, h('table', { class: 'grid', 'aria-label': '프로그램이 다 들어가게 두는 범위' }, head('값', '최소', '최대', '지금'), h('tbody', {}, ...ranges.map(place)))),
            h('p', { class: 'hint' }, '한 값만 옮기고 나머지는 지금 값 그대로일 때입니다.'),
          ]
        : []),
      ...(axes.some((a) => r.mixed[a]) ? [h('p', { class: 'hint' }, `${axes.filter((a) => r.mixed[a]).map((a) => AXES[a]).join(' · ')}은(는) G92로 원점을 옮긴 채 좌표계를 바꿔 어디에 두면 되는지 셈하지 않았습니다.`)] : []),
      ...(blank.length ? [h('p', { class: 'hint' }, `넣지 않은 값이 든 자리는 보지 않았습니다: ${blank.join(' · ')}`)] : []),
      ...(r.blind ? [h('p', { class: 'hint' }, `기울인 평면이나 공구 끝점 제어로 가는 자리 ${fmtInt(r.blind)}개는 보지 않았습니다. 회전축의 중심을 몰라 직선 축의 자리를 알 수 없습니다.`, ' ', go(r.blindLine))] : []),
      ...(comp ? [h('p', { class: 'hint' }, '반경 보정(G41 · G42)을 켠 이동은 공구의 반지름만큼 더 갈 수 있습니다. 여기에는 넣지 않았습니다.')] : []),
      h('p', { class: 'hint' }, '여유에는 기계 좌표로 적은 줄(G53 · G28 · SUPA · M91)을 넣지 않습니다. 공구를 바꾸는 팔과 고정구, 회전축의 범위는 보지 않습니다. 기계에서 처음 돌릴 때는 공운전으로 다시 확인하십시오.'),
    ];
  };
  const paint = (busy = false): void => {
    if (seen.result) names(seen.result);
    const { result: r, error } = seen;
    putLive(state, error ? mixSpan(errorParts(error, false)) : h('b', {}, r && !busy ? verdict(r) : '셈하는 중입니다.'));
    says.replaceChildren(...(r && !error && !r.odd ? answer(r).filter((n) => n !== null) : []));
  };
  const look = async (): Promise<void> => {
    const setup = now();
    const key = JSON.stringify(setup);
    if (seen.nc === nc && seen.key === key && (seen.result || seen.error)) return paint();
    Object.assign(seen, { nc, key, error: null });
    paint(true);
    client ??= new ParseWorkerClient();
    const opts = { ...d.ncOptions, ...settingsOpenOptions(settings), ...(nc.kind === 'gcode' ? { dialect: nc.dialect, lathe: !!nc.lathe, ...(nc.latheSystem ? { latheSystem: nc.latheSystem } : {}) } : {}), jobMain: undefined, reach: setup };
    try {
      const { reach } = await client.open(d.name, nc.source.bytes.slice().buffer, opts);
      if (seen.key === key && seen.nc === nc) Object.assign(seen, { result: reach! });
    } catch (e) {
      // 새 값으로 다시 보려고 멈춘 것이면 뒤의 답을 기다린다
      if (seen.key === key && seen.nc === nc) Object.assign(seen, { error: e, result: null });
    }
    if (says.isConnected && seen.key === key) paint();
  };

  box.replaceChildren(
    h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, '기계'), pick),
    h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, '기계의 이름'), name),
    h('div', { class: 'share-actions' }, add, drop, out, load),
    h('h4', {}, '움직이는 범위(기계 좌표)'),
    ...(nc.lathe ? [h('p', { class: 'hint' }, 'X는 모두 지름입니다.')] : []),
    ...fixed,
    used,
    state,
    says,
  );
  void look();
}
