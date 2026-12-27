/**
 * 638차: 기계에 걸 차례 짜기 — 공구 준비표의 단추를 누를 때 받는 조각(셈은 src/queue.ts).
 *
 * - 프로그램은 공구 준비표의 것(연 파일과 더한 파일)이다. 개수는 준비표의 「만들 개수」와 같은 값이다.
 * - 같은 공구인지는 준비표와 같이 본다(kit.ts idOf): 이름과 지름, 이름이 없으면 종류와 치수가 모두 같을 때. 번호밖에 모르면 프로그램마다 다른 공구로 세고, 몇 개가 그런지 말한다.
 * - 넣지 않은 칸은 앱이 정한 값으로 셈하고 그 값을 답에 적는다. 넣은 값과 늘 꽂아 두는 공구는 이 브라우저에 기억한다. 날짜는 기억하지 않는다(묵은 날짜로 셈하지 않게).
 * - 639차: 지금 꽂힌 공구는 사람이 고르거나, 찾은 차례가 다 끝난 뒤의 것을 이어받는다. 두 기계에 나눠도 되는 작업은 사람이 고른다.
 * - 값을 고치면 답을 버린다. 화면 · 종이 · CSV는 같은 셈에서 나온다.
 */
import './edit.css';
import { planQueue, clockOf, type QueueItem, type QueueMachine, type QueuePlan, type QueueRow } from '../queue';
import { sliced } from './compare-ui';
import type { NcDoc } from './doc';
import { withExport } from './doc-late';
import { h, loadDone, loadFailed } from './dom';
import { readJson } from './faces';
import { formOf, COUNT, HOURS, MINUTES } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { QUEUE, addPrograms, dropProgram, kitAgain, kitPrograms, kitSlots, toolText, type KitTool, type Program } from './kit-ui';
import type { LoadCell } from './load-ui';
import type { InfoPanel } from './panel-info';
import { plain, saveValue } from './settings';
import { openModal } from './url-dialog';

const TITLE = '기계에 걸 차례';
/** 넣지 않은 칸에 쓰는, 앱이 정한 값: 공구 하나 꽂는 분 · 부품마다 소재 바꾸는 분 · 작업 바꾸는 분 · 고정구가 같을 때 작업 바꾸는 분 · 하루에 도는 시간 */
const OWN = { swap: 3, stock: 2, change: 30, same: 10, hours: 8 } as const;
type Minutes = 'swap' | 'stock' | 'change' | 'same';

// ───────────────────────── 기억하는 값 ─────────────────────────

const KEY = 'opencad-nc.queue';
/** 늘 꽂아 두는 공구 */
interface Held {
  id: string;
  number: number;
  text: string;
}
interface Machine {
  name: string;
  slots: number | null;
  hours: number | null;
  /** 이 프로그램들이 쓰지 않는, 늘 꽂아 두는 공구의 수 */
  busy: number | null;
  held: Held[];
  /** 639차: 지금 꽂혀 있고 빼도 되는 공구, 지금 물린 고정구 */
  now: Held[];
  jig: string;
}
interface Store {
  machines: Machine[];
  swap: number | null;
  stock: number | null;
  change: number | null;
  /** 639차: 고정구가 앞 작업과 같을 때의 작업 바꾸기 */
  same: number | null;
  off: 0 | 1 | 2;
  /** 번호가 다른 같은 공구: 옮겨 꽂음 · 프로그램의 번호를 맞춰 씀 */
  match: boolean;
  /** 번호밖에 모르는 공구는 번호가 같으면 같은 공구로 */
  guess: boolean;
  goal: 'few' | 'soon';
}
const heldIn = (v: unknown): Held[] => (Array.isArray(v) ? v : []).filter(plain).flatMap((x) => (typeof x.id === 'string' && typeof x.number === 'number' && typeof x.text === 'string' ? [{ id: x.id, number: x.number, text: x.text }] : []));
const numIn = (v: unknown, lo: number, hi: number, whole = false): number | null => (typeof v === 'number' && v >= lo && v <= hi && (!whole || Number.isInteger(v)) ? v : null);
function read(): Store {
  const got = readJson<unknown>(KEY, {});
  const v = plain(got) ? got : {};
  const machines = (Array.isArray(v.machines) ? v.machines : []).filter(plain).map((m): Machine => ({
    name: typeof m.name === 'string' ? m.name.slice(0, 60) : '',
    slots: numIn(m.slots, ...([COUNT[0], COUNT[1]] as const), true),
    hours: numIn(m.hours, HOURS[0], HOURS[1]),
    busy: numIn(m.busy, 0, COUNT[1], true),
    held: heldIn(m.held),
    now: heldIn(m.now),
    jig: typeof m.jig === 'string' ? m.jig.slice(0, 60) : '',
  }));
  const min = (k: Minutes): number | null => numIn(v[k], MINUTES[0], MINUTES[1]);
  return {
    machines: machines.length ? machines : [{ name: `${uiText('기계')} 1`, slots: kitSlots(), hours: null, busy: null, held: [], now: [], jig: '' }],
    swap: min('swap'),
    stock: min('stock'),
    change: min('change'),
    same: min('same'),
    off: v.off === 0 || v.off === 1 ? v.off : 2,
    match: v.match === true,
    guess: v.guess === true,
    goal: v.goal === 'soon' ? 'soon' : 'few',
  };
}

// ───────────────────────── 물음 ─────────────────────────

/** 문서를 연 동안만 기억하는 것: 프로그램마다의 부품 하나 시간(분) · 약속한 날 · 걸 수 없다고 한 기계(몇 번째) · 나눠도 되는가 · 고정구 */
interface Own {
  min: number | null;
  due: string;
  not: Set<number>;
  /** 639차: 개수를 두 기계에 나눠도 됨 */
  split: boolean;
  /** 639차: 고정구의 이름 */
  jig: string;
}
const kept = new WeakMap<Program, Own>();
const ownOf = (x: Program): Own => {
  let o = kept.get(x);
  if (!o) kept.set(x, (o = { min: null, due: '', not: new Set(), split: false, jig: '' }));
  return o;
};
/** 기계마다 비는 날. 비우면 오늘 */
const frees = new WeakMap<NcDoc, string[]>();
const DAY = 86400000;
const dayOf = (iso: string): number | null => (/^\d{4}-\d\d-\d\d$/.test(iso) ? Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY) : null);
const isoOf = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);
const today = (): string => {
  const d = new Date();
  return isoOf(Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY));
};

/** 지은 물음과, 답을 적는 데 쓰는 이름들 */
interface Asked {
  programs: readonly Program[];
  machines: readonly Machine[];
  given: readonly QueueMachine[];
  /** 꽂는 것마다 가리키는 글과, 번호 뺀 글 */
  text: string[];
  bare: string[];
  items: readonly QueueItem[];
  /** 639차: 꽂는 것마다 기억할 꼴. 번호밖에 모르는 공구는 null */
  held: readonly (Held | null)[];
  off: 0 | 1 | 2;
  swap: number;
}
/** 공구를 가리는 이름과 번호. 번호를 맞춰 쓰면 번호를 보지 않는다 */
function itemOf(s: Store, k: number, t: KitTool): QueueItem {
  const lost = t.by === 'number' && !s.guess;
  const id = s.match ? t.key : t.id;
  return { id: lost ? `${k} ${id}` : id, number: s.match || t.number >= 100000 ? null : t.number };
}

export function startQueue(p: InfoPanel, d: NcDoc): void {
  let store = read();
  let was = store;
  let open = true;
  let job: AbortController | null = null;
  let done: { asked: Asked; plan: QueuePlan } | null = null;
  const free = frees.get(d) ?? [];
  frees.set(d, free);
  const file = (t: string): HTMLElement => h('span', { translate: 'no' }, t);
  const keep = (patch: Partial<Store>): void => {
    store = { ...store, ...patch };
    saveValue(KEY, store, was, read);
    was = store;
    stale();
  };

  // ── 상자 ──
  const jobs = h('div', { class: 'pl-form' });
  const cells = h('div', { class: 'pl-form' });
  const rules = h('div', { class: 'pl-form' });
  const out = h('div', { class: 'rs-body qu-out', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button' }, '차례 찾기');
  const print = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '인쇄');
  const csv = h('button', { class: 'tbtn outline', type: 'button', disabled: true }, 'CSV로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const add = h('button', { class: 'btn small', type: 'button' }, '다른 프로그램 더하기…');
  const more = h('button', { class: 'btn small', type: 'button' }, '기계 더하기');
  const list = (): readonly Program[] => kitPrograms(d);
  function stale(): void {
    job?.abort();
    job = null;
    if (!done && !out.childNodes.length) return;
    done = null;
    print.disabled = csv.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 차례를 다시 찾으십시오.'));
  }
  const { field, num, date, text, check, pick, row } = formOf(stale);

  function drawJobs(): void {
    jobs.replaceChildren(
      ...list().map((x, i) => {
        const says = `${fmtInt(i + 1)}번째 프로그램`;
        const own = ownOf(x);
        const drop = h('button', { class: 'btn small', type: 'button' }, '빼기');
        drop.addEventListener('click', () => {
          dropProgram(d, x);
          kitAgain(d);
          draw();
          stale();
          add.focus({ preventScroll: true });
        });
        const many = store.machines.length > 1;
        return row(
          says,
          h('span', {}, h('b', { translate: 'no' }, `${i + 1} `), file(x.name)),
          num(`${says} 만들 개수`, '개수', x.parts, COUNT, (n) => {
            x.parts = n;
            kitAgain(d);
          }, '1'),
          num(`${says} 부품 하나의 시간(분)`, '부품 하나(분)', own.min, MINUTES, (n) => (own.min = n), fmtNum(x.sec / 60, 1)),
          date(`${says} 약속한 날`, '약속한 날', own.due, (v) => (own.due = v)),
          text(`${says} 고정구`, '고정구', own.jig, (v) => (own.jig = v.slice(0, 60))),
          ...(many
            ? store.machines.map((m, k) =>
                check(file(m.name), !own.not.has(k), (v) => {
                  if (v) own.not.delete(k);
                  else own.not.add(k);
                  stale();
                }),
              )
            : []),
          many
            ? check('두 기계에 나눠도 됨', own.split, (v) => {
                own.split = v;
                stale();
              })
            : null,
          i ? drop : null,
        );
      }),
      h('div', { class: 'share-actions' }, add),
    );
  }

  /** 늘 꽂아 두는 공구나 지금 꽂힌 공구로 고를 수 있는 것: 프로그램들의 공구(번호밖에 모르면 뺌)와 전에 고른 것(방금 뺀 것도 다시 고를 수 있게) */
  const gone: Held[] = [];
  function holdable(own: readonly Held[]): Held[] {
    const by = new Map<string, Held>();
    const put = (x: Held): void => {
      if (!by.has(`${x.number} ${x.id}`)) by.set(`${x.number} ${x.id}`, x);
    };
    for (const x of [...own, ...gone]) put(x);
    for (const x of list()) for (const t of x.tools) if (t.by !== 'number' || store.guess) put({ id: t.id, number: t.number, text: toolText(t) });
    return [...by.values()].sort((a, b) => a.number - b.number);
  }
  const clashing = (a: Held, b: Held): boolean => a.number === b.number && a.number < 100000 && !store.match;
  const setMachine = (i: number, patch: Partial<Machine>): void => keep({ machines: store.machines.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const at = (i: number): Machine => store.machines[i]!;
  const opened = new Set<string>();
  function drawMachines(): void {
    cells.replaceChildren(
      ...store.machines.flatMap((m, i) => {
        const says = `${fmtInt(i + 1)}번째 기계`;
        const name = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 60, 'aria-label': `${says} 이름`, value: m.name });
        name.addEventListener('change', () => {
          setMachine(i, { name: name.value.trim() || `${uiText('기계')} ${i + 1}` });
          drawJobs();
        });
        const drop = h('button', { class: 'btn small', type: 'button' }, '빼기');
        drop.addEventListener('click', () => {
          opened.clear();
          free.splice(i, 1);
          for (const x of list()) {
            const own = ownOf(x);
            own.not = new Set([...own.not].filter((k) => k !== i).map((k) => (k > i ? k - 1 : k)));
          }
          keep({ machines: store.machines.filter((_, k) => k !== i) });
          draw();
          more.focus({ preventScroll: true });
        });
        /** 고를 수 있는 공구들. 번호가 같은 둘은 함께 꽂을 수 없으므로 뒤에 고른 것만 남긴다 */
        const chooser = (key: 'held' | 'now', word: (n: number) => string, holds: Held[]): HTMLElement => {
          const sum = h('span', {}, word(m[key].length));
          const tag = `${key} ${i}`;
          const same = (x: Held, y: Held): boolean => y.id === x.id && y.number === x.number;
          const box = h(
            'details',
            { class: 'ga-more qu-held', open: opened.has(tag) },
            h('summary', {}, sum),
            holds.length
              ? h(
                  'div',
                  { class: 'qu-tools' },
                  ...holds.map((x, n) =>
                    check(file(x.text), m[key].some((y) => same(x, y)), (v) => {
                      if (!v) gone.push(x);
                      const rest = at(i)[key].filter((y) => !same(x, y) && !(v && clashing(x, y)));
                      const now = key === 'held' && v ? at(i).now.filter((y) => !same(x, y) && !clashing(x, y)) : at(i).now;
                      setMachine(i, { now, [key]: v ? [...rest, x] : rest });
                      drawMachines();
                      cells.querySelectorAll<HTMLElement>(`[data-held="${tag}"] input`)[n]?.focus({ preventScroll: true });
                    }),
                  ),
                )
              : h('p', { class: 'ce-note' }, '이름이나 치수를 아는 공구가 없습니다.'),
          );
          box.dataset.held = tag;
          box.addEventListener('toggle', () => (box.open ? opened.add(tag) : opened.delete(tag)));
          return box;
        };
        const boxes = [
          chooser('held', (n) => `늘 꽂아 두는 공구 ${fmtInt(n)}개`, holdable(m.held)),
          chooser('now', (n) => `지금 꽂힌 공구 ${fmtInt(n)}개`, holdable([...m.now]).filter((x) => !m.held.some((y) => (y.id === x.id && y.number === x.number) || clashing(x, y)))),
        ];
        return [
          row(
            says,
            h('span', {}, says),
            field('이름', name),
            num(`${says} 공구 자리`, '공구 자리', m.slots, COUNT, (n) => setMachine(i, { slots: n }), '—'),
            num(`${says} 하루에 도는 시간`, '하루(시간)', m.hours, HOURS, (n) => setMachine(i, { hours: n }), String(OWN.hours)),
            date(`${says} 비는 날`, '비는 날', free[i] || today(), (v) => (free[i] = v)),
            num(`${says} 그 밖에 늘 꽂아 두는 공구 수`, '그 밖의 공구', m.busy, MINUTES, (n) => setMachine(i, { busy: n === null ? null : Math.round(n) }), '0'),
            text(`${says} 지금 물린 고정구`, '지금 물린 고정구', m.jig, (jig) => setMachine(i, { jig })),
            store.machines.length > 1 ? drop : null,
          ),
          ...boxes,
        ];
      }),
      h('div', { class: 'share-actions' }, more),
    );
  }
  function drawRules(): void {
    const min = (k: Minutes, label: string, shown: string): HTMLElement => num(label, shown, store[k], MINUTES, (n) => keep({ [k]: n }), String(OWN[k]));
    rules.replaceChildren(
      row('드는 시간(분)', h('span', {}, '드는 시간(분)'), min('swap', '공구 하나를 꽂는 시간(분)', '공구 하나'), min('stock', '부품마다 소재를 바꾸는 시간(분)', '부품마다 소재'), min('change', '작업을 바꾸는 시간(분)', '작업 바꾸기'), min('same', '고정구가 앞 작업과 같을 때 작업을 바꾸는 시간(분)', '고정구가 같으면')),
      row('쉬는 날', h('span', {}, '쉬는 날'), pick('쉬는 날', String(store.off), [['2', '토요일과 일요일'], ['1', '일요일'], ['0', '없음']], (v) => keep({ off: Number(v) as Store['off'] }))),
      row('먼저 볼 것', h('span', {}, '먼저 볼 것'), pick('먼저 볼 것', store.goal, [['few', '공구를 적게 갈아 끼우기'], ['soon', '빨리 끝내기']], (v) => keep({ goal: v as Store['goal'] }))),
      row('번호가 다른 같은 공구', h('span', {}, '번호가 다른 같은 공구'), pick('번호가 다른 같은 공구', store.match ? 'match' : 'move', [['move', '그 번호로 옮겨 꽂음'], ['match', '프로그램의 번호를 맞춰 고쳐 씀']], (v) => keep({ match: v === 'match' }))),
      check('번호밖에 모르는 공구는 번호가 같으면 같은 공구로 보기', store.guess, (v) => {
        keep({ guess: v });
        drawMachines();
      }),
    );
  }
  function draw(): void {
    drawJobs();
    drawMachines();
    drawRules();
  }

  const about = h('p', {}, '프로그램마다의 공구를 견줘, 약속한 날을 지키면서 공구를 가장 적게 갈아 끼우는 차례를 찾습니다. 기계의 매거진에는 늘 꽂아 두는 공구와 지금 꽂힌 공구로 고른 것만 있다고 보고 시작합니다. 넣은 값은 이 기기에만 있습니다.');
  const head = (t: string): HTMLElement => h('h3', { class: 'ce-head' }, t);
  draw();
  const close = openModal({
    parent: document.getElementById('app')!,
    title: TITLE,
    body: [about, head('프로그램'), jobs, head('기계'), cells, head('정할 것'), rules, h('div', { class: 'share-actions' }, go), out],
    buttons: [print, csv, no],
    describe: about,
    first: add,
    onCancel: () => leave(false),
    // 개수를 고치면 공구 탭의 묶음을 다시 그려, 연 단추가 새것이다
    spare: () => [document.querySelector<HTMLElement>('.kit-queue')],
  });
  function leave(shut = true): void {
    open = false;
    job?.abort();
    if (shut) close();
  }
  no.addEventListener('click', () => leave());
  add.addEventListener('click', () =>
    addPrograms({ body: out, host: p.host, doc: d } as unknown as InfoPanel, d, () => {
      if (!open) return;
      draw();
      stale();
      add.focus({ preventScroll: true });
    }),
  );
  more.addEventListener('click', () => {
    keep({ machines: [...store.machines, { name: `${uiText('기계')} ${store.machines.length + 1}`, slots: null, hours: null, busy: null, held: [], now: [], jig: '' }] });
    draw();
    more.focus({ preventScroll: true });
  });

  // ── 셈 ──
  go.addEventListener('click', () => {
    const wrong = document.querySelector<HTMLElement>('.sc-box [aria-invalid="true"]');
    if (wrong) return wrong.focus({ preventScroll: true });
    job?.abort();
    const now = (job = new AbortController());
    done = null;
    print.disabled = csv.disabled = true;
    out.replaceChildren(h('p', { class: 'hint' }, '차례를 대어 보는 중입니다.'));
    void solve(now.signal).catch((e: unknown) => {
      if (now.signal.aborted) return;
      console.error(e);
      out.replaceChildren(h('p', { class: 'ud-error' }, '차례를 찾지 못했습니다.'));
    });
  });
  async function solve(signal: AbortSignal): Promise<void> {
    const programs = list();
    const s = store;
    const items: QueueItem[] = [];
    const text: string[] = [];
    const bare: string[] = [];
    const held: (Held | null)[] = [];
    const index = new Map<string, number>();
    const put = (x: QueueItem, full: string, short: string, own: Held | null): number => {
      const k = `${x.number} ${x.id}`;
      let i = index.get(k);
      if (i === undefined) {
        index.set(k, (i = items.push(x) - 1));
        text.push(s.match ? short : full);
        bare.push(short);
        held.push(own);
      }
      return i;
    };
    const sit = (l: readonly Held[]): number[] => [...new Set(l.map((x) => put({ id: x.id, number: s.match || x.number >= 100000 ? null : x.number }, x.text, x.text.replace(NUMBERED, '') || x.text, x)))];
    const given = s.machines.map((m, k): QueueMachine => ({
      fixed: sit(m.held),
      now: sit(m.now),
      fixture: jigOf(m.jig),
      slots: m.slots === null ? Infinity : Math.max(0, m.slots - (m.busy ?? 0)),
      day: (m.hours ?? OWN.hours) * 3600,
      from: dayOf(free[k] || today())!,
    }));
    const min = (k: Minutes): number => (s[k] ?? OWN[k]) * 60;
    // 고정구가 같으면 덜 드는 만큼만 차례에 달렸다
    const base = Math.min(min('same'), min('change'));
    const refit = min('change') - base;
    const jobsOf = programs.map((x, k) => {
      const own = ownOf(x);
      const each = (own.min === null ? x.sec : own.min * 60) + min('stock');
      return {
        needs: [...new Set(x.tools.map((t) => put(itemOf(s, k, t), toolText(t), toolText(t, true), t.by === 'number' && !s.guess ? null : { id: s.match ? t.key : t.id, number: t.number, text: toolText(t) })))],
        sec: (x.parts ?? 1) * each + base,
        fixture: jigOf(own.jig),
        ...(own.split ? { split: { parts: x.parts ?? 1, each } } : {}),
        due: dayOf(own.due),
        on: s.machines.flatMap((_, i) => (own.not.has(i) ? [] : [i])),
      };
    });
    const plan = await sliced(planQueue({ items, jobs: jobsOf, machines: given, swap: min('swap'), refit, off: s.off, goal: s.goal }), () => !signal.aborted);
    if (!plan || signal.aborted || !open) return;
    const asked: Asked = { programs, machines: s.machines, given, text, bare, items, held, off: s.off, swap: min('swap') };
    done = { asked, plan };
    out.replaceChildren(...answer(asked, plan, s, true), ...carry(asked, plan));
    print.disabled = csv.disabled = !plan.rows.some((l) => l.length);
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  }
  /** 639차: 다 끝난 뒤 매거진에 남은 것을 지금 꽂힌 공구로 이어받는다 */
  function carry(a: Asked, plan: QueuePlan): HTMLElement[] {
    if (!plan.rows.some((l) => l.length)) return [];
    const b = h('button', { class: 'btn small', type: 'button' }, '끝난 뒤의 공구를 지금 꽂힌 공구로 이어받기');
    const lost = plan.ends.flat().filter((i) => !a.held[i]).length;
    b.addEventListener('click', () => {
      keep({ machines: store.machines.map((m, k) => ({ ...m, now: plan.ends[k]!.flatMap((i) => (a.held[i] && !a.given[k]!.fixed.includes(i) ? [a.held[i]!] : [])), ...(plan.rows[k]!.length ? { jig: ownOf(a.programs[plan.rows[k]!.at(-1)!.job]!).jig } : {}) })) });
      drawMachines();
      out.replaceChildren(h('p', { class: 'ce-note' }, '이어받았습니다. 끝난 프로그램은 빼고 다음 프로그램을 더한 뒤 차례를 다시 찾으십시오.'));
      out.focus({ preventScroll: true });
    });
    return [h('div', { class: 'share-actions' }, b), ...(lost ? [h('p', { class: 'ce-note' }, `번호밖에 모르는 공구 ${fmtInt(lost)}개는 이어받지 못합니다.`)] : [])];
  }
  function paper(): void {
    const now = done;
    if (!now) return;
    void import('./sheet').then(
      (m) => {
        loadDone(TITLE);
        void m.printNow(h('section', { class: 'sheet' }, h('h1', {}, TITLE), ...answer(now.asked, now.plan, store, false)), () => open && done === now);
      },
      (e: unknown) => {
        console.error(e);
        loadFailed(TITLE, paper);
      },
    );
  }
  print.addEventListener('click', paper);
  csv.addEventListener('click', () => {
    const now = done;
    if (now) withExport(QUEUE, (m) => m.saveQueue(d, queueTables(now.asked, now.plan)));
  });
}
/** 기억한 글에서 번호를 뗀다 */
const NUMBERED = /^T\d+ ?/;

// ───────────────────────── 답 ─────────────────────────

/** 꽂는 것의 번호. 이름으로 부르는 공구는 그 이름 */
const numbered = (a: Asked, i: number): string => (a.items[i]!.number === null ? a.text[i]! : `T${a.items[i]!.number}`);
/** 때: 날짜와 그날 돈 시간 */
const when = (a: Asked, k: number, sec: number, end: boolean): { day: number; sec: number } => clockOf(a.given[k]!, sec, a.off, end);
/** 「시간:분」. 날짜 옆에 적어 분 · 초로 읽히지 않게 늘 시간부터 적는다 */
const hm = (sec: number): string => {
  const min = Math.round(sec / 60);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
};
const whenText = (c: { day: number; sec: number }): string => `${isoOf(c.day).slice(5)} · ${hm(c.sec)}`;
/** 같은 고정구인지 견줄 이름 */
const jigOf = (t: string): string | null => t.normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim() || null;
/** 개수. 나눠 건 것이면 「60 / 100」 */
const partsText = (x: Program, r: QueueRow): string => (r.parts === null ? '' : `${fmtInt(r.parts)} / `) + fmtInt(x.parts ?? 1);

function answer(a: Asked, plan: QueuePlan, s: Store, screen: boolean): HTMLElement[] {
  const { programs, machines } = a;
  const file = (t: string): HTMLElement => h('span', { translate: 'no' }, t);
  const nameOf = (i: number): HTMLElement => file(`${i + 1} ${programs[i]!.name}`);
  const note = (...c: (Node | string)[]): HTMLElement => h('p', { class: screen ? 'ce-note' : 'sheet-note' }, ...c);
  const title = (...c: (Node | string)[]): HTMLElement => (screen ? h('h3', { class: 'ce-head' }, ...c) : h('h2', {}, ...c));
  const placed = plan.rows.flat().length;
  /** 고정구를 하나라도 적었나 */
  const jigs = programs.some((x) => ownOf(x).jig);
  const lines = (l: readonly number[], moved: QueueRow['moved']): Node[] =>
    l.length
      ? l.map((i) => {
          const from = moved.find(([, to]) => to === i);
          return h('div', {}, file(a.text[i]!), ...(from ? [h('div', { class: 'ce-note' }, `${numbered(a, from[0])}에서 옮김`)] : []));
        })
      : [document.createTextNode('—')];
  const table = (l: readonly QueueRow[], k: number): HTMLElement =>
    h(
      'table',
      { class: screen ? 'grid ce-table' : null, 'aria-label': machines[k]!.name, 'data-i18n-keep': 'aria-label' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '차례'), h('th', {}, '프로그램'), h('th', {}, '뺄 공구'), h('th', {}, '꽂을 공구'), h('th', {}, '시작하는 때'), h('th', {}, '끝나는 때'), h('th', {}, '약속한 날'), h('th', { class: 'num' }, '개수'))),
      h(
        'tbody',
        {},
        ...l.map((r, i) => {
          const due = ownOf(programs[r.job]!).due;
          return h(
            'tr',
            {},
            h('td', { class: 'num' }, fmtInt(i + 1)),
            h('td', { class: 'wrap', style: 'min-width:6.5em' }, nameOf(r.job), ...(jigs ? [h('div', { class: 'ce-note' }, h('span', {}, r.refit ? '고정구 바꿈' : '고정구 그대로'), ...(ownOf(programs[r.job]!).jig ? [': ', file(ownOf(programs[r.job]!).jig)] : []))] : [])),
            // 옮겨 꽂는 것은 꽂을 공구 칸에 한 번만
            h('td', { class: 'wrap', style: 'min-width:7em' }, ...lines(r.out.filter((x) => !r.moved.some(([from]) => from === x)), [])),
            h('td', { class: 'wrap', style: 'min-width:7em' }, ...lines(r.put, r.moved)),
            h('td', { translate: 'no' }, whenText(when(a, k, r.from, false))),
            h('td', { translate: 'no' }, whenText(when(a, k, r.to, true))),
            h('td', {}, due ? file(due) : '—', ...(r.late ? [h('div', {}, h('b', { class: 'qu-late' }, `${fmtInt(r.late)}일 늦음`))] : [])),
            h('td', { class: 'num' }, partsText(programs[r.job]!, r)),
          );
        }),
      ),
    );
  const bars = chart(a, plan);
  const min = (v: number): string => fmtNum(v, 2);
  const own = [
    ...(s.swap === null ? [`공구 하나 ${min(OWN.swap)}분`] : []),
    ...(s.stock === null ? [`부품마다 소재 ${min(OWN.stock)}분`] : []),
    ...(s.change === null ? [`작업 바꾸기 ${min(OWN.change)}분`] : []),
    ...(s.same === null && jigs ? [`고정구가 같으면 ${min(Math.min(OWN.same, s.change ?? OWN.change))}분`] : []),
    ...(machines.some((m) => m.hours === null) ? [`하루 ${min(OWN.hours)}시간`] : []),
    ...(programs.some((x) => x.parts === null) ? ['넣지 않은 개수 1개'] : []),
  ];
  const known = tools(a, s);
  const li = (...c: (Node | string)[]): HTMLElement => h('li', {}, ...c);
  const warn: HTMLElement[] = [
    ...plan.left.flatMap(({ job, why }) => [
      ...(why.length ? [] : [li(nameOf(job), ' ', h('b', {}, '걸 수 있는 기계를 고르지 않았습니다.'))]),
      ...why.map(({ machine, why: w }) => li(nameOf(job), ' → ', file(machines[machine]!.name), ' ', 'short' in w ? h('b', {}, `공구 자리가 ${fmtInt(w.short)}개 모자라 걸 수 없습니다.`) : h('span', {}, h('b', {}, '늘 꽂아 두는 공구와 번호나 공구가 부딪쳐 걸 수 없습니다:'), ' ', file(a.text[w.fixed]!)))),
    ]),
    ...programs.flatMap((_, i) => {
      const l = plan.rows.flat().filter((r) => r.job === i && r.parts !== null);
      return l.length ? [li(nameOf(i), ' ', h('b', {}, `개수를 ${fmtInt(l[0]!.parts!)}개와 ${fmtInt(l[1]!.parts!)}개로 나눴습니다.`), ' ', h('span', {}, '고정구도 두 벌이 듭니다.'), ...(l.some((r) => r.late) ? [' ', h('span', {}, '주문은 둘이 다 끝나야 끝난 것이므로 늦는 작업 하나로 세고, 늦은 날은 늦게 끝나는 쪽의 것입니다.')] : []))] : [];
    }),
    ...plan.twice.map((i) => li(file(a.bare[i]!), ' ', h('span', {}, '두 기계에 같은 때 꽂습니다. 한 벌뿐이면 이대로 걸 수 없습니다.'))),
    ...plan.shared.map((jig) => li(file(ownOf(programs.find((x) => jigOf(ownOf(x).jig) === jig)!).jig), ' ', h('span', {}, '두 기계에 같은 때 물리는 고정구입니다. 한 벌뿐이면 이대로 걸 수 없습니다.'))),
    ...known.clash.map(([n, l]) => li(h('b', { translate: 'no' }, `T${n}`), ' ', h('span', {}, '번호는 같고 공구가 다릅니다. 갈아 끼우는 것으로 셌습니다:'), ' ', file(l.join(', ')))),
    ...known.apart.map(([what, l]) => li(file(what), ' ', h('span', {}, s.match ? '프로그램마다 번호가 다릅니다. 걸기 전에 프로그램의 번호와 길이 보정 번호를 맞추십시오:' : '프로그램마다 번호가 다릅니다. 옮겨 꽂는 것으로 셌습니다. 프로그램의 번호를 맞추면 줄 수 있습니다:'), ' ', file(l.join(', ')))),
    ...(known.lost ? [li(h('span', {}, s.guess ? `번호밖에 모르는 공구 ${fmtInt(known.lost)}개는 번호가 같으면 같은 공구로 봤습니다. 정말 같은 공구인지 확인하십시오.` : `번호밖에 모르는 공구가 ${fmtInt(known.lost)}개 있습니다. 다른 프로그램의 것과 같은지 몰라 프로그램마다 새로 꽂는 것으로 셌습니다. 깎기 탭의 공구 표에 종류와 지름을 넣으면 가릴 수 있습니다.`))] : []),
    ...(known.size.length ? [li(h('span', {}, '이름이 없어 종류와 치수가 같은 것으로 같은 공구라고 봤습니다. 길이와 날 수가 같은지 확인하십시오:'), ' ', file(known.size.join(', ')))] : []),
    ...programs.flatMap((x, i) => [
      ...(x.nc.notices.some((n) => n.kind === 'missing-program') ? [li(nameOf(i), ' ', h('span', {}, '찾지 못한 부프로그램이 있어, 거기서 쓰는 공구와 시간이 빠졌습니다.'))] : []),
      ...(x.nc.notices.some((n) => n.kind === 'cut') ? [li(nameOf(i), ' ', h('span', {}, '이동이 많아 끝까지 읽지 않아, 그 뒤의 공구와 시간이 빠졌습니다.'))] : []),
      ...(ownOf(x).min === null && x.tools.some((t) => t.use.blind > 0) ? [li(nameOf(i), ' ', h('span', {}, '이송을 모르는 길이 있어 예상 시간이 모자랍니다. 부품 하나의 시간을 넣으십시오.'))] : []),
    ]),
    ...(machines.some((m) => m.slots === null) ? [li(h('span', {}, '공구 자리를 넣지 않은 기계는 공구가 모두 꽂힌다고 봤습니다:'), ' ', file(machines.filter((m) => m.slots === null).map((m) => m.name).join(', ')))] : []),
  ];
  return [
    ...(placed
      ? [
          h('p', {}, h('b', {}, `공구를 ${fmtInt(plan.puts)}개 꽂고, 늦는 작업은 ${fmtInt(plan.late)}개입니다.`), ' ', h('span', {}, `넣은 차례대로 걸면 ${fmtInt(plan.given.puts)}개를 꽂고 ${fmtInt(plan.given.late)}개가 늦습니다.`), ...(jigs ? [' ', h('span', {}, `고정구는 ${fmtInt(plan.rows.flat().filter((r) => r.refit).length)}번 바꿉니다.`)] : [])),
          note(plan.exact ? '걸 수 있는 차례를 모두 대어 본 답입니다.' : `차례가 너무 많아 다 대어 보지 못했습니다(대어 본 차례 ${fmtInt(plan.tried)}). 더 나은 차례가 있을 수 있습니다.`),
          ...bars,
          ...plan.rows.flatMap((l, k) => {
            const last = l.at(-1);
            return last
              ? [
                  title(file(machines[k]!.name)),
                  h('p', {}, h('span', {}, `꽂는 공구 ${fmtInt(l.reduce((n, r) => n + r.put.length, 0))}개`), ' · ', h('span', {}, `공구를 꽂는 시간 ${hm(l.reduce((n, r) => n + r.put.length, 0) * a.swap)}`), ' · ', h('span', {}, `끝나는 날 ${isoOf(when(a, k, last.to, true).day)}`)),
                  h('div', { class: screen ? 'table-wrap' : null }, table(l, k)),
                ]
              : [];
          }),
        ]
      : [h('p', { class: 'ud-error' }, '걸 수 있는 프로그램이 없습니다.')]),
    ...(warn.length ? [title('확인할 것'), h('ul', { class: screen ? 'rs-why' : null }, ...warn)] : []),
    note('시작하는 때와 끝나는 때는 날짜와 그날 돈 시간(시간:분)입니다. 넣은 값과 프로그램의 예상 시간으로 셈한 것이라 실제와 다를 수 있습니다. 하루가 끝나면 다음 도는 날에 이어서 돈다고 봤습니다.'),
    ...(programs.some((x) => ownOf(x).split) ? [note('나눠도 된다고 고른 작업은 한 번에 하나까지, 두 기계에만 나눠 봤습니다.')] : []),
    ...(own.length ? [note(h('span', {}, '넣지 않은 칸에는 앱이 정한 값을 썼습니다:'), ' ', ...own.flatMap((t, i) => [...(i ? [' · '] : []), h('span', {}, t)]))] : []),
    note('공구마다 자리 하나로 셌습니다. 큰 공구가 옆 자리까지 비워야 하는 기계면 공구 자리를 그만큼 줄여 넣으십시오.'),
    ...(jigs ? [note('고정구의 이름이 같은 작업을 이으면 고정구를 그대로 둔다고 봤습니다. 이름을 적지 않은 작업은 늘 바꾸는 것으로 셌습니다.')] : []),
    note('새로 꽂거나 옮긴 공구는 길이와 반지름 보정을 다시 넣고 확인하십시오.'),
  ];
}

/** 번호는 같고 다른 공구 · 번호는 다르고 같은 공구 · 이름 없이 치수로만 알아본 것 · 번호밖에 모르는 것 */
function tools({ programs }: Asked, s: Store): { clash: [number, string[]][]; apart: [string, string[]][]; size: string[]; lost: number } {
  const numbers = new Map<number, Map<string, string[]>>();
  const ids = new Map<string, { text: string; on: Map<number, string[]>; size: boolean; in: Set<number> }>();
  let lost = 0;
  programs.forEach((x, k) => {
    for (const t of x.tools) {
      if (t.by === 'number') {
        lost++;
        continue;
      }
      const where = `${k + 1} ${toolText(t)}`;
      if (t.number < 100000) {
        const l = numbers.get(t.number) ?? new Map<string, string[]>();
        numbers.set(t.number, l);
        l.set(t.id, [...(l.get(t.id) ?? []), where]);
      }
      const at = ids.get(t.id) ?? { text: toolText(t, true), on: new Map<number, string[]>(), size: t.by === 'size', in: new Set<number>() };
      ids.set(t.id, at);
      at.in.add(k);
      at.on.set(t.number, [...(at.on.get(t.number) ?? []), `${k + 1} T${t.number}`]);
    }
  });
  const many = [...ids.values()].filter((x) => x.in.size > 1);
  return {
    clash: s.match ? [] : [...numbers].filter(([, l]) => l.size > 1).map(([n, l]) => [n, [...l.values()].flat()]),
    apart: many.filter((x) => x.on.size > 1).map((x) => [x.text, [...x.on.values()].flat()]),
    size: many.filter((x) => x.size).map((x) => x.text),
    lost: programs.length > 1 ? lost : 0,
  };
}

/** 기계마다의 막대. 가로는 날짜이고 하루의 칸은 그날 도는 시간이다 */
function chart(a: Asked, plan: QueuePlan): HTMLElement[] {
  const spot = (k: number, sec: number, end: boolean): number => {
    const c = when(a, k, sec, end);
    return c.day + c.sec / a.given[k]!.day;
  };
  const used = plan.rows.flatMap((l, k) => (l.length ? [k] : []));
  if (!used.length) return [];
  const first = used.reduce((v, k) => Math.min(v, a.given[k]!.from), Infinity);
  const last = Math.ceil(used.reduce((v, k) => Math.max(v, spot(k, plan.rows[k]!.at(-1)!.to, true)), first + 1) - 1e-9);
  const x = (v: number): number => Math.round(((v - first) / (last - first)) * 100000) / 100;
  const el = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const box = (from: number, to: number, look: string): SVGElement => el('rect', { x: x(from), y: 3, width: Math.max(0.5, x(to) - x(from)), height: 24, class: look });
  const step = Math.ceil((last - first) / 40);
  const bar = (k: number): HTMLElement => {
    const svg = el('svg', { viewBox: '0 0 1000 30', width: '100%', height: 30, preserveAspectRatio: 'none', class: 'qu-bar', role: 'img', 'aria-label': `${a.machines[k]!.name}: ${plan.rows[k]!.map((r) => a.programs[r.job]!.name).join(' → ')}` });
    svg.dataset.i18nKeep = 'aria-label';
    for (const r of plan.rows[k]!) {
      const [from, run, to] = [spot(k, r.from, false), spot(k, r.run, false), spot(k, r.to, true)];
      svg.append(box(from, to, r.late ? 'qu-run late' : 'qu-run'));
      if (r.put.length && run > from) svg.append(box(from, Math.min(run, to), 'qu-put'));
    }
    for (let day = first; day <= last; day += step) svg.append(el('path', { d: `M${x(day)} 0V30`, class: 'qu-day' }));
    const labels = plan.rows[k]!.map((r) => {
      const [from, to] = [x(spot(k, r.from, false)), x(spot(k, r.to, true))];
      return to - from < 25 ? null : h('span', { style: `left:${(from + to) / 20}%` }, fmtInt(r.job + 1));
    });
    return h('div', { class: 'qu-line' }, h('div', { class: 'qu-name', translate: 'no' }, a.machines[k]!.name), h('div', { class: 'qu-track' }, svg as unknown as HTMLElement, h('div', { class: 'qu-nos', 'aria-hidden': 'true', translate: 'no' }, ...labels)));
  };
  const key = (look: string, text: string): HTMLElement => {
    const svg = el('svg', { viewBox: '0 0 18 12', width: 18, height: 12, 'aria-hidden': 'true' });
    svg.append(el('rect', { x: 1, y: 1, width: 16, height: 10, class: look }));
    return h('span', { class: 'qu-key' }, svg as unknown as HTMLElement, h('span', {}, text));
  };
  return [
    h('div', { class: 'qu-chart' }, ...used.map(bar), h('div', { class: 'qu-ends', translate: 'no' }, h('span', {}, isoOf(first)), h('span', {}, isoOf(last - 1)))),
    h('p', { class: 'qu-keys' }, key('qu-put', '공구 꽂기'), key('qu-run', '돌기'), key('qu-run late', '약속한 날보다 늦음'), h('span', {}, step > 1 ? `세로줄 사이는 ${fmtInt(step)}일, 막대의 수는 프로그램의 번호` : '세로줄 사이는 하루, 막대의 수는 프로그램의 번호')),
  ];
}

/** CSV의 두 표: 걸 때마다의 줄과, 걸 때마다 빼고 꽂을 공구 */
function queueTables(a: Asked, plan: QueuePlan): LoadCell[][][] {
  const rows = plan.rows.flatMap((l, k) => l.map((r, i) => ({ k, i, r })));
  const day = (c: { day: number }): LoadCell => ({ file: isoOf(c.day) });
  const lead = (k: number, i: number, r: QueueRow): LoadCell[] => [{ file: a.machines[k]!.name }, [i + 1, 0], { file: a.programs[r.job]!.name }];
  return [
    [
      ['기계', '차례', '프로그램', '개수', '시작하는 날', '그날 돈 시간(시작)', '끝나는 날', '그날 돈 시간(끝)', '꽂을 공구 수', '뺄 공구 수', '고정구', '고정구를 바꾸나', '공구와 고정구를 바꾸는 시간(분)', '도는 시간(분)', '약속한 날', '늦은 날 수'],
      ...rows.map(({ k, i, r }): LoadCell[] => {
        const x = a.programs[r.job]!;
        const [from, to] = [when(a, k, r.from, false), when(a, k, r.to, true)];
        return [...lead(k, i, r), [r.parts ?? x.parts ?? 1, 0], day(from), [from.sec / 3600, 2], day(to), [to.sec / 3600, 2], [r.put.length, 0], [r.out.length, 0], { file: ownOf(x).jig }, r.refit ? '바꿈' : '그대로', [(r.run - r.from) / 60, 1], [(r.to - r.run) / 60, 1], { file: ownOf(x).due }, r.closes ? [r.late, 0] : ''];
      }),
    ],
    [
      ['기계', '차례', '프로그램', '할 일', '공구', '옮기기 전 번호'],
      ...rows.flatMap(({ k, i, r }): LoadCell[][] => [
        ...r.out.filter((q) => !r.moved.some(([from]) => from === q)).map((q): LoadCell[] => [...lead(k, i, r), '빼기', { file: a.text[q]! }, '']),
        ...r.put.map((q): LoadCell[] => {
          const from = r.moved.find(([, to]) => to === q);
          return [...lead(k, i, r), from ? '옮겨 꽂기' : '꽂기', { file: a.text[q]! }, from ? { file: numbered(a, from[0]) } : ''];
        }),
      ]),
    ],
    ...(plan.left.length ? [[['걸 수 없는 프로그램'], ...plan.left.map(({ job }): LoadCell[] => [{ file: a.programs[job]!.name }])]] : []),
  ];
}
