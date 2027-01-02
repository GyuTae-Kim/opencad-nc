/**
 * 660차: 짓기 상자의 치수표 — 상자의 칸 가운데 규격마다 달라질 것을 열로 고르고, 규격마다 한 줄에 값을 넣어 글을 하나씩 짓는다. 밀링(craft-ui.ts)과 선반(craft-turn-ui.ts)이 함께 쓴다. 셈은 src/craft-sizes.ts.
 *
 * - **규격 하나를 짓는 길은 손으로 넣는 길과 같다.** 보이지 않는 상자(Ghost)를 지금 상자의 값으로 하나 더 짓고, 사람이 적는 바로 그 칸에 표의 값을 적은 뒤, 상자가 하던 대로 짓고 다시 읽어 확인한다.
 *   칸이 받지 않는 값(0보다 커야 하는 폭에 음수)과, 적고 나서 달라진 값은 그 규격을 짓지 않는 까닭이 된다.
 * - 칸은 제 이름(data-key)과 그것이 든 데의 이름(data-in: 가공마다 바뀌지 않는 번호)을 이은 길로 알아본다. 가공을 옮겨도 따라가고, 빼면 없어졌다고 말한다.
 * - 빈 칸은 채우지 않는다. 상자나 표의 값이 바뀌면 지은 것을 모두 지운다: 옛 치수의 글을 저장할 수 없다.
 * - 661차: 칸에 다른 열의 이름을 부르는 식을 적을 수 있다(src/craft-formula.ts). 식은 적은 그대로 간직하고, 나온 값을 칸 아래와 답의 표에 함께 보인다. 열의 이름을 바꾸면 그 이름을 부르던 식도 함께 바꾼다.
 * - 662차: 깎는 법처럼 고르는 칸도 열이 된다. 상자에 나오는 이름을 글자 그대로 적은 것만 받고(화면의 말이나 한국어), 비슷한 이름으로 짐작하지 않는다.
 * - 셈: 규격의 수 × 상자 하나를 짓는 일. 하나씩 차례로 짓고, 그만둘 수 있다.
 */
import { rowIn, renamed, type Cell, type FormulaFault } from '../craft-formula';
import { colKey, csvText, deepApart, gridIn, headOf, namesOf, oddOf, rowsIn, stampOf, toolsApart, type CellFault, type NameFault, type Odd, type SizeCol, type SizeDeep, type SizeRow, type SizeTable, type SizeTool } from '../craft-sizes';
import { guessEncoding } from '../encoding';
import { formatDuration } from '../view/playback';
import { zipOf } from '../zip';
import { chooseFile } from './craft-job-ui';
import { withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { fileText, mix } from './filetext';
import { formOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { uiText } from './i18n';
import { errorParts } from './protocol';

/** 지은 것: 파일들과, 견줄 것들 */
export interface Built {
  files: { name: string; text: string }[];
  time: number;
  tools: SizeTool[];
  deep: SizeDeep[];
}
/** 보이지 않는 상자 하나 */
export interface Ghost {
  roots(): HTMLElement[];
  /** 도면의 선을 다 이을 때까지 */
  ready(): Promise<void>;
  /** 짓는다. stamp가 있으면 파일 이름과 글의 머리에 적는다. 지을 수 없으면 null이고 까닭은 out에 있다 */
  go(stamp: { name: string; lines: string[] } | null): Promise<Built | null>;
  /** 지은 글을 새 문서로 연다 */
  open(): void;
  /** 답(상자 아래에 나오는 것 그대로) */
  out: HTMLElement;
  stop(): void;
}
interface SizesHost {
  inch(): boolean;
  table(): SizeTable;
  put(t: SizeTable): void;
  roots(): HTMLElement[];
  ghost(): Ghost;
  /** 일감의 이름 */
  job(): string;
}

// ───────────────────────── 칸 ─────────────────────────

/** 칸이 든 데에 이름을 단다 */
export function marked<T extends HTMLElement>(el: T, at: string, title: string): T {
  el.setAttribute('data-in', at);
  el.setAttribute('data-title', title);
  return el;
}
interface Field {
  path: string;
  el: HTMLInputElement | HTMLSelectElement;
  /** 보이는 이름(한국어 원문) */
  title: string;
  name: string;
}
/** 일의 양: 칸의 수(든 데의 이름은 한 번만 잇는다). want가 있으면 그 이름의 칸만 */
function fieldsOf(roots: readonly HTMLElement[], want = (_key: string): boolean => true): Field[] {
  const known = new Map<Element, { at: string; title: string }>();
  const inside = (e: HTMLElement | null, root: HTMLElement): { at: string; title: string } => {
    if (!e) return { at: '', title: '' };
    const was = known.get(e);
    if (was) return was;
    const out = e === root ? { at: '', title: '' } : inside(e.parentElement, root);
    const [at, title] = [e.getAttribute('data-in'), e.getAttribute('data-title')];
    const own = { at: at === null ? out.at : `${out.at}${at}/`, title: title === null ? out.title : out.title ? `${out.title} · ${title}` : title };
    known.set(e, own);
    return own;
  };
  return roots.flatMap((root) =>
    [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[data-key], select[data-key]')].flatMap((el): Field[] => {
      const key = el.getAttribute('data-key')!;
      if (!want(key)) return [];
      const { at, title } = inside(el.parentElement, root);
      return [{ path: at + key, el, title, name: el.getAttribute('data-name')! }];
    }),
  );
}
/** 그 길들의 칸(칸의 이름에도 /가 들 수 있다: 이름으로 부르는 공구) */
const fieldsAt = (roots: readonly HTMLElement[], paths: readonly string[]): Field[] => fieldsOf(roots, (key) => paths.some((p) => p.endsWith(key))).filter((f) => paths.includes(f.path));
const numeric = (f: Field): boolean => f.el.type === 'number';
/** 고르는 칸이면 [값, 이름(한국어 원문)]들 */
const choices = (el: Field['el']): [value: string, name: string][] | null => (el instanceof HTMLSelectElement ? [...el.options].map((o) => [o.value, o.getAttribute('data-name')!]) : null);
/** 그 이름으로 고르는 값. 이름은 글자 그대로여야 한다. 둘이 같은 이름이면 고르지 않는다 */
function chosenBy(el: Field['el'], text: string): string | null {
  const hit = (choices(el) ?? []).filter(([, name]) => text === name || text === uiText(name));
  return hit.length === 1 ? hit[0]![0] : null;
}
/** 지금 적힌 값을 사람이 읽는 글로 */
const shownIn = (el: Field['el']): string => ((l) => (l ? uiText(l.find(([v]) => v === el.value)?.[1] ?? '') : el.value))(choices(el));
/** 칸의 이름을 글 마디로: 마디마다 번역층이 옮긴다 */
const wordsFor = (f: Field): string[] => [...f.title.split(' · '), f.name].flatMap((t, k) => (k ? [' · ', t] : [t]));
/** 그 칸에 사람이 적듯이 적는다. 받지 않으면 false */
function typed(el: Field['el'], text: string): boolean {
  if (el.disabled || (el instanceof HTMLInputElement && el.maxLength > 0 && text.length > el.maxLength)) return false;
  const value = choices(el) ? chosenBy(el, text) : text;
  if (value === null) return false;
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.getAttribute('aria-invalid') !== 'true';
}
/** 공구와 속도의 칸: 기준과 값이 같아도 같은 치수를 뜻하지 않는다 */
const TOOLS = new Set(['h', 'th', 'call', 'tcall', 'offset', 'dia', 'tdia', 'spin', 'tspin', 'speed', 'max', 'feed', 'tfeed', 'plunge', 'tplunge', 'flute', 'tall', 'shank', 'reach', 'angle', 'down', 'side', 'tside', 'skin', 'tskin', 'leave', 'gap', 'clear', 'safe']);

// ───────────────────────── 말 ─────────────────────────

const CELL: Record<Exclude<CellFault | FormulaFault, NamedFault>, string> = {
  empty: '빈 칸입니다. 기준의 값으로 채우지 않습니다.',
  comma: '쉼표가 소수점인지 천의 자리인지 알 수 없습니다. 소수점은 점으로 적으십시오.',
  unit: '상자와 다른 단위가 적혀 있습니다. 상자의 단위로 바꿔 적으십시오.',
  word: '수가 아닙니다.',
  shape: '식으로 읽을 수 없습니다. 다른 열의 이름과 수, + − × ÷ 와 괄호만 쓸 수 있습니다.',
  mixed: '1-1/2은 1과 2분의 1인지 1에서 2분의 1을 뺀 것인지 알 수 없습니다. 1+1/2이나 1 - 1/2처럼 적으십시오.',
  loop: '식들이 서로를 불러 값이 정해지지 않습니다.',
  zero: '0으로 나누는 식입니다.',
};
type NamedFault = 'name' | 'vague' | 'ask-empty' | 'ask-bad' | 'ask-text' | 'pick';
/** 까닭에 열의 이름이 함께 나오는 것 */
const NAMING: Record<NamedFault, (name: string) => string> = {
  name: (x) => `이 표에 없는 이름입니다: ${x}`,
  vague: (x) => `이름이 둘로 읽힙니다: ${x}. 열의 이름을 바꾸십시오.`,
  'ask-empty': (x) => `식이 부른 열의 칸이 비어 있습니다: ${x}`,
  'ask-bad': (x) => `식이 부른 열의 값을 낼 수 없습니다: ${x}`,
  'ask-text': (x) => `식이 부른 열은 수의 칸이 아닙니다: ${x}`,
  pick: (x) => `고를 수 있는 이름이 아닙니다. 이 가운데 하나를 글자 그대로 적으십시오: ${x}`,
};
const whyOf = ({ fault, name }: Extract<Cell, { ok: false }>): string => (fault in NAMING ? NAMING[fault as NamedFault](name!) : CELL[fault as Exclude<typeof fault, NamedFault>]);
const NAMED: Record<NameFault, string> = {
  none: '규격의 이름이 없습니다.',
  letters: '규격의 이름은 파일 이름과 글의 머리에 그대로 적습니다. 영문자와 숫자, - _ . + 만 써서 30자 안으로 적고, 영문자나 숫자로 시작하십시오.',
  same: '같은 이름의 규격이 또 있습니다. 대소문자만 다른 것도 같은 이름입니다.',
};
const ODD: Record<Odd, (v: string, base: string, by: string) => string> = {
  sign: (v, base) => `${v}은(는) 기준(${base})과 부호가 다릅니다.`,
  inch: (v, base) => `${v}은(는) 기준(${base})과 25.4배 차이입니다. 인치와 mm가 섞이지 않았는지 확인하십시오.`,
  far: (v, base, by) => `${v}은(는) 기준(${base})의 ${by}배입니다. 자릿수를 확인하십시오.`,
};

interface Result {
  /** 표의 몇째 줄인가(−1 = 지금 상자의 값) */
  row: number;
  built: Built | null;
  ghost: Ghost | null;
  /** 표의 잘못으로 짓지 않은 까닭 */
  whys: [col: string, why: string][];
}
const button = (text: string, act: () => void, off = false): HTMLButtonElement => {
  const b = h('button', { class: 'btn small', type: 'button', disabled: off }, text);
  b.addEventListener('click', act);
  return b;
};
/** 글 마디를 하나하나 옮겨 잇는다(표 파일에 적을 때) */
const wordsOf = (n: Node): string => (n.nodeType === Node.TEXT_NODE ? uiText(n.textContent!) : [...n.childNodes].map(wordsOf).join(n.nodeName === 'UL' ? ' / ' : ''));

export class SizesCard {
  readonly el = h('section', { class: 'pl-form cr-sizes', role: 'group', 'aria-label': '치수표' });
  private readonly told = h('p', { class: 'hint', role: 'status' });
  private readonly answer = h('div', { class: 'rs-body' });
  private readonly said = h('div', { class: 'cr-size-said' });
  private readonly adding = h('div');
  private readonly go = h('button', { class: 'btn small cr-size-go', type: 'button' });
  private results: Result[] | null = null;
  /** 짓는 차례의 번호: 값이 바뀌면 하나 올려 앞의 것을 그친다 */
  private turn = 0;
  private busy: Ghost | null = null;
  /** 더할 칸과 열(아직 더하지 않은 것) */
  private pick = '';
  private into = '';
  /** 칸을 고르는 줄을 펼쳤나. 상자의 칸을 모두 늘어놓으므로 누를 때만 짓는다 */
  private open = false;
  private drawn = false;
  private live = true;
  constructor(private readonly host: SizesHost) {
    this.go.addEventListener('click', () => {
      if (!this.busy) return void this.run();
      this.stop();
      this.told.textContent = '짓기를 그만두었습니다.';
      this.going();
    });
  }
  stop(): void {
    this.turn++;
    this.busy?.stop();
    this.busy = null;
  }
  /** 상자를 닫았다 */
  close(): void {
    this.live = false;
    this.stop();
  }
  /** 상자의 값이 바뀌었다: 지은 것을 지우고 기준의 값을 다시 적는다 */
  stale(): void {
    this.clear();
    // 치수표를 쓰지 않으면 값을 고칠 때마다 다시 그릴 것이 없다
    if (this.drawn && !this.open && !this.host.table().cols.length) return;
    this.open &&= this.el.contains(document.activeElement);
    this.draw();
  }
  private clear(): void {
    const had = this.results || this.busy;
    this.stop();
    this.results = null;
    this.answer.replaceChildren();
    this.told.textContent = had ? '값이 바뀌어 규격마다 지은 것을 지웠습니다. 다시 지으십시오.' : '';
  }
  private put(t: SizeTable): void {
    this.host.put(t);
    this.stale();
  }
  private len(v: number): string {
    return fmtNum(v, this.host.inch() ? 4 : 3);
  }

  // ───────────────────────── 표 ─────────────────────────

  draw(): void {
    this.drawn = true;
    const kept = this.el.contains(document.activeElement) ? document.activeElement!.getAttribute('aria-label') : null;
    const t = this.host.table();
    const at = this.targets(t);
    const rows: (Node | null)[] = [
      h('p', { class: 'ce-note' }, '같은 꼴에 치수만 다른 부품을 한꺼번에 짓습니다. 규격마다 달라질 칸을 고르고, 규격의 이름과 값을 한 줄에 하나씩 넣으십시오. 엑셀에서 복사해 칸에 붙여 넣을 수 있습니다.'),
      h('p', { class: 'ce-note' }, h('span', {}, '칸에는 수 대신 다른 열의 이름과 수, + − × ÷ 와 괄호로 된 식을 넣을 수 있습니다(예: 가로 ÷ 2). 나온 값도 함께 보입니다.'), ' ', h('span', {}, '도는 쪽과 구멍을 내는 법처럼 고르는 칸에는 상자에 나오는 이름을 그대로 적습니다. 컨트롤러와 홈의 꼴처럼 다른 칸까지 바꾸는 것은 열로 두지 못합니다.')),
      this.adding,
      t.cols.length ? h('p', { class: 'ce-note' }, h('b', {}, '이 표에 없는 칸은 모든 규격에서 지금 상자의 값과 같습니다.'), ' ', h('span', {}, '공구의 날의 길이나 소재의 두께처럼 함께 달라져야 하는 것이 빠지지 않았는지 보십시오.')) : null,
      t.cols.length ? this.grid(t, at) : null,
      t.cols.length ? this.said : null,
      t.cols.length
        ? h(
            'div',
            { class: 'share-actions' },
            button('규격 더하기', () => {
              const now = this.host.table();
              this.put({ ...now, rows: [...now.rows, { name: '', cells: now.cols.map(() => '') }] });
              this.el.querySelectorAll<HTMLElement>('.cr-size-name')[now.rows.length]?.focus({ preventScroll: true });
            }),
            button('CSV 열기', () => chooseFile('.csv,.tsv,.txt', (f) => void this.read(f))),
            button('CSV로 저장', () => this.save(this.host.table())),
            this.go,
          )
        : null,
      this.told,
      this.answer,
    ];
    this.adding.replaceChildren(this.adder(t));
    this.el.replaceChildren(...rows.filter((x) => x !== null));
    this.note();
    if (kept) [...this.el.querySelectorAll<HTMLElement>('input, select')].find((e) => e.getAttribute('aria-label') === kept)?.focus({ preventScroll: true });
  }
  /** 열들이 가리키는 칸(길 → 칸) */
  private targets(t: SizeTable): Map<string, Field> {
    return new Map(t.cols.length ? fieldsAt(this.host.roots(), t.cols.flatMap((c) => c.to)).map((f) => [f.path, f]) : []);
  }
  /** 칸 하나를 고친 뒤: 표는 다시 그리지 않는다(다음 칸으로 가던 초점을 잃지 않게). 잘못된 칸의 표시와 아래의 말만 고친다 */
  private edited(t: SizeTable): void {
    this.host.put(t);
    this.clear();
    this.note();
  }
  private note(): void {
    const t = this.host.table();
    const at = this.targets(t);
    const names = namesOf(t.rows);
    const mark = (el: Element | undefined, bad: boolean): void => {
      if (bad) el?.setAttribute('aria-invalid', 'true');
      else el?.removeAttribute('aria-invalid');
    };
    for (const [n, r] of t.rows.entries()) {
      const cells = this.el.querySelectorAll(`tr[data-row="${n}"] input`);
      mark(cells[0], !!r.name && !!names[n]);
      for (const [k, q] of this.values(t, r, at).entries()) {
        mark(cells[k + 1], !!r.cells[k] && !q.ok);
        cells[k + 1]!.nextElementSibling!.textContent = q.ok && q.by ? `= ${q.text}` : '';
      }
    }
    this.said.replaceChildren(...(t.cols.length ? this.notes(t, at) : []));
    this.going();
  }
  /** 짓는 동안에는 그만두는 단추다 */
  private going(): void {
    this.go.textContent = this.busy ? '그만두기' : '규격마다 짓기';
    this.go.disabled = !this.busy && !this.host.table().rows.length;
  }
  /** 열을 더하는 줄 */
  private adder(t: SizeTable): HTMLElement {
    if (!this.open)
      return h('div', { class: 'share-actions' }, button('규격마다 달라질 칸 고르기', () => {
        this.open = true;
        this.adding.replaceChildren(this.adder(this.host.table()));
        this.adding.querySelector<HTMLElement>('select')?.focus({ preventScroll: true });
      }));
    const all = fieldsOf(this.host.roots());
    const f = formOf(() => {});
    const free = all.filter((x) => !x.el.disabled && !t.cols.some((c) => c.to.includes(x.path)));
    if (!free.some((x) => x.path === this.pick)) this.pick = '';
    if (!t.cols.some((c) => c.name === this.into)) this.into = '';
    const pick = h('select', { class: 'select', 'aria-label': '규격마다 달라질 칸' }, h('option', { value: '' }, '고르십시오'), ...free.map((x) => h('option', { value: x.path }, ...wordsFor(x), ...(numeric(x) && x.el.value ? [` = ${x.el.value}`] : choices(x.el) ? [' = ', shownIn(x.el)] : []))));
    pick.value = this.pick;
    pick.addEventListener('change', () => {
      this.pick = pick.value;
      this.adding.replaceChildren(this.adder(this.host.table()));
      this.adding.querySelector<HTMLElement>('select')?.focus({ preventScroll: true });
    });
    const add = (): void => {
      const t = this.host.table();
      const x = free.find((q) => q.path === this.pick)!;
      const kind = t.cols.find((c) => c.name === this.into);
      const bare = uiText(x.name).replace(/[(（](?:mm|inch)[^()（）]*[)）]$/, '').trim();
      let name = bare;
      for (let n = 2; t.cols.some((c) => colKey(c.name) === colKey(name)); n++) name = `${bare} ${n}`;
      this.pick = this.into = '';
      this.put(kind ? { ...t, cols: t.cols.map((c) => (c === kind ? { ...c, to: [...c.to, x.path] } : c)) } : { cols: [...t.cols, { name, to: [x.path] }], rows: t.rows.map((r) => ({ ...r, cells: [...r.cells, ''] })) });
      this.open = true;
      this.draw();
      this.adding.querySelector<HTMLElement>('select')?.focus({ preventScroll: true });
    };
    // 수의 칸과 글의 칸을 한 열에 함께 두지 않는다. 고르는 칸은 고를 수 있는 이름이 하나라도 같아야 한다
    const chosen = free.find((x) => x.path === this.pick);
    const fits = (q: Field, x: Field): boolean => {
      const [a, b] = [choices(q.el), choices(x.el)];
      return numeric(q) === numeric(x) && !a === !b && (!a || a.some(([, n]) => b!.some(([, m]) => m === n)));
    };
    const like = t.cols.filter((c) => ((q) => !q || !chosen || fits(q, chosen))(all.find((x) => x.path === c.to[0])));
    return f.row(
      '열 더하기',
      h('span', {}, '열 더하기'),
      f.field('규격마다 달라질 칸', pick),
      t.cols.length ? f.field('넣을 열', f.pick('넣을 열', this.into, [['', '새 열'], ...like.map((c) => [c.name, c.name] as const)], (v) => {
        this.into = v;
      })) : null,
      button('치수표에 더하기', add, !chosen),
    );
  }
  /** 기준의 값: 열이 가리키는 칸들에 지금 적힌 것 */
  private baseOf(c: SizeCol, at: ReadonlyMap<string, Field>): string[] {
    return [...new Set(c.to.map((p) => ((f) => (f ? shownIn(f.el) : ''))(at.get(p))))];
  }
  private grid(t: SizeTable, at: ReadonlyMap<string, Field>): HTMLElement {
    const edit = (label: string, value: string, set: (v: string) => void, r: number, c: number, more: Record<string, string | null> = {}): HTMLInputElement => {
      const el = h('input', { type: 'text', class: 'num-input', 'aria-label': label, value, autocomplete: 'off', ...more });
      el.addEventListener('change', () => set(el.value.trim()));
      el.addEventListener('paste', (e) => {
        const grid = gridIn(e.clipboardData?.getData('text/plain') ?? '');
        if (r < 0 || (grid.length < 2 && (grid[0]?.length ?? 0) < 2)) return;
        e.preventDefault();
        this.paste(grid, r, c);
      });
      return el;
    };
    const drop = (label: string, act: () => void): HTMLElement => {
      const b = h('button', { class: 'btn small', type: 'button', 'aria-label': label }, '빼기');
      b.addEventListener('click', () => {
        act();
        this.el.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true });
      });
      return b;
    };
    /** 지금의 표에서 그 줄만 고친 것 */
    const rowSet = (n: number, by: (r: SizeRow) => SizeRow): SizeTable => ((now) => ({ ...now, rows: now.rows.map((q, i) => (i === n ? by(q) : q)) }))(this.host.table());
    return h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'grid ce-table', 'aria-label': '규격마다의 값' },
        h(
          'thead',
          {},
          h('tr', {}, h('th', { scope: 'col' }, '규격'), ...t.cols.map((c, k) => h('th', { scope: 'col' }, edit(`${fmtInt(k + 1)}번째 열의 이름`, c.name, (name) => {
            const now = this.host.table();
            if (!name || now.cols.some((q, i) => i !== k && colKey(q.name) === colKey(name))) {
              this.told.textContent = name ? '같은 이름의 열이 이미 있습니다.' : '열에는 이름이 있어야 합니다.';
              return this.draw();
            }
            const said = now.rows.map((r) => ({ ...r, cells: r.cells.map((x, i) => (this.number(now.cols[i]!, at) ? renamed(x, now.cols, k, name) : x)) }));
            this.edited({ cols: now.cols.map((q, i) => (i === k ? { ...q, name } : q)), rows: said });
            // 이름이 적힌 다른 데도
            for (const [n, e] of [...this.el.querySelectorAll('tr[data-row]')].entries()) {
              e.querySelectorAll('input')[k + 1]?.setAttribute('aria-label', `${fmtInt(n + 1)}번째 규격: ${name}`);
              for (const [i, x] of said[n]!.cells.entries()) e.querySelectorAll('input')[i + 1]!.value = x;
            }
            this.adding.replaceChildren(this.adder(this.host.table()));
          }, -1, k + 1), drop(`${fmtInt(k + 1)}번째 열 빼기`, () => ((now) => this.put({ cols: now.cols.filter((_, i) => i !== k), rows: now.rows.map((r) => ({ ...r, cells: r.cells.filter((_, i) => i !== k) })) }))(this.host.table())))), h('th', {}, '')),
        ),
        h(
          'tbody',
          {},
          h('tr', {}, h('th', { scope: 'row' }, '들어가는 칸'), ...t.cols.map((c) => h('td', { class: 'cr-size-to' }, ...c.to.map((p) => h('div', {}, ...(at.has(p) ? wordsFor(at.get(p)!) : [h('b', {}, '없어진 칸')]))), ...((l) => (l.length ? [h('div', { class: 'ce-note' }, h('span', {}, '적을 수 있는 이름'), ': ', h('span', { translate: 'no' }, l.join(' / ')))] : []))(this.namesFor(c, at)))), h('td', {}, '')),
          h('tr', {}, h('th', { scope: 'row' }, '기준(지금 상자의 값)'), ...t.cols.map((c) => h('td', { translate: 'no' }, this.baseOf(c, at).map((v) => v || '—').join(' / '))), h('td', {}, '')),
          ...t.rows.map((r, n) =>
            h(
              'tr',
              { 'data-row': n },
              h('td', {}, edit(`${fmtInt(n + 1)}번째 규격의 이름`, r.name, (name) => this.edited(rowSet(n, (q) => ({ ...q, name }))), n, 0, { class: 'num-input cr-size-name' })),
              ...t.cols.map((c, k) => h('td', {}, edit(`${fmtInt(n + 1)}번째 규격: ${c.name}`, r.cells[k]!, (v) => this.edited(rowSet(n, (q) => ({ ...q, cells: q.cells.map((x, j) => (j === k ? v : x)) }))), n, k + 1), h('div', { class: 'ce-note cr-size-eq', translate: 'no' }))),
              h('td', {}, drop(`${fmtInt(n + 1)}번째 규격 빼기`, () => ((now) => this.put({ ...now, rows: now.rows.filter((_, i) => i !== n) }))(this.host.table()))),
            ),
          ),
        ),
      ),
    );
  }
  private number(c: SizeCol, at: ReadonlyMap<string, Field>): boolean {
    const f = at.get(c.to[0] ?? '');
    return !f || numeric(f);
  }
  /** 고르는 칸의 열에 적을 수 있는 이름들(화면의 말로). 여러 칸을 함께 바꾸는 열이면 모두에 있는 것만 */
  private namesFor(c: SizeCol, at: ReadonlyMap<string, Field>): string[] {
    const lists = c.to.flatMap((p) => ((f) => (f ? [choices(f.el)] : []))(at.get(p)));
    return lists.every((l) => l) && lists.length ? lists[0]!.filter(([, n]) => lists.every((l) => l!.some(([, m]) => m === n))).map(([, n]) => uiText(n)) : [];
  }
  /** 그 규격의 칸마다의 값. 고르는 칸의 값은 화면에 보이는 이름이다 */
  private values(t: SizeTable, r: SizeRow, at: ReadonlyMap<string, Field>): Cell[] {
    const number = t.cols.map((c) => this.number(c, at));
    return rowIn(r.cells, t.cols, (k) => number[k]!, this.host.inch()).map((q, k): Cell => {
      const fields = t.cols[k]!.to.flatMap((p) => at.get(p) ?? []).filter((f) => choices(f.el));
      if (!q.ok || !fields.length) return q;
      const values = fields.map((f) => chosenBy(f.el, q.text));
      return values.includes(null) ? { ok: false, fault: 'pick', name: this.namesFor(t.cols[k]!, at).join(' / ') } : { ok: true, text: uiText(choices(fields[0]!.el)!.find(([v]) => v === values[0])![1]) };
    });
  }
  /** 기준에 견줘 이상한 값이면 그 말 */
  private odd(got: Cell, c: SizeCol, at: ReadonlyMap<string, Field>): string | null {
    const base = this.baseOf(c, at);
    if (!got.ok || base.length > 1 || !this.number(c, at)) return null;
    const [v, b] = [Number(got.text), Number(base[0])];
    const what = oddOf(v, b);
    return what && ODD[what](this.len(v), this.len(b), fmtNum(v / b, Math.abs(v / b) < 1 ? 3 : 1));
  }
  /** 표의 아래에 적는 것: 가리키는 칸이 없어진 열, 함께 달라져야 할 칸, 잘못 넣었을 값들 */
  private notes(t: SizeTable, at: ReadonlyMap<string, Field>): HTMLElement[] {
    const all = fieldsOf(this.host.roots());
    const chosen = new Set(t.cols.flatMap((c) => c.to));
    const item = (...c: (Node | string)[]): HTMLElement => h('li', {}, ...c);
    const own = (x: string): HTMLElement => h('b', { translate: 'no' }, x);
    const list: HTMLElement[] = [];
    for (const c of t.cols) {
      const base = this.baseOf(c, at);
      if (c.to.some((p) => !at.has(p))) list.push(item(own(c.name), ': ', h('b', {}, '이 열이 가리키던 칸이 상자에 없습니다. 열을 빼고 다시 고르십시오.')));
      else if (base.length > 1) list.push(item(own(c.name), ': ', h('span', {}, `이 열의 칸들은 기준에서 값이 서로 다릅니다(${base.map((v) => v || '—').join(' / ')}). 규격에서는 모두 같은 값이 됩니다.`)));
      const v = base.length === 1 ? Number(base[0]) : 0;
      if (!v || !this.number(c, at)) continue;
      const same = all.filter((x) => numeric(x) && !chosen.has(x.path) && !TOOLS.has(x.el.getAttribute('data-key')!) && x.el.value && Math.abs(Number(x.el.value)) === Math.abs(v));
      if (same.length) list.push(item(own(c.name), ': ', h('span', {}, '기준의 크기가 같은데 이 표에 없는 칸이 있습니다. 함께 달라져야 하면 같은 열에 더하십시오'), ': ', ...same.map((x, i) => h('span', {}, ...(i ? [', '] : []), ...wordsFor(x)))));
    }
    const values = t.rows.map((r) => this.values(t, r, at));
    for (const [n, r] of t.rows.entries()) {
      for (const [k, c] of t.cols.entries()) {
        const q = values[n]![k]!;
        const odd = q.ok ? this.odd(q, c, at) : r.cells[k] ? whyOf(q) : null;
        if (odd) list.push(item(own(r.name || `#${n + 1}`), ' · ', own(c.name), ': ', h('b', {}, odd)));
      }
      const twin = t.rows.slice(0, n).find((_, i) => values[i]!.every((c, k) => ((q) => c.ok && q.ok && c.text === q.text)(values[n]![k]!)));
      if (twin) list.push(item(own(r.name || `#${n + 1}`), ': ', h('span', {}, '값이 모두 같은 규격이 또 있습니다'), ': ', own(twin.name || '—')));
    }
    const sure = this.host.roots().some((x) => x.querySelector('[data-sure]:checked'));
    return [
      ...(sure ? [h('p', { class: 'ce-note' }, '기준에서 도면과 같다고 표시한 것은, 표의 값으로 달라진 규격에서도 확인한 것으로 봅니다. 값이 맞는지는 이 표에서 보십시오.')] : []),
      ...(list.length ? [h('ul', { class: 'rs-why' }, ...list)] : []),
    ];
  }

  // ───────────────────────── 붙여 넣기와 CSV ─────────────────────────

  /** 첫 줄에 열의 이름이 있으면 이름에 맞춰, 아니면 고른 칸에서 오른쪽 아래로. 넘치면 하나도 넣지 않는다 */
  private paste(grid: string[][], r: number, c: number): void {
    const t = this.host.table();
    const got = c ? null : rowsIn(grid, t.cols);
    if (got?.ok) return this.take(t, t.rows.slice(0, r), got);
    const wide = grid.reduce((q, x) => Math.max(q, x.length), 0) + c - 1 - t.cols.length;
    if (wide > 0) {
      this.told.textContent = `붙여 넣을 것이 표보다 넓어 하나도 넣지 않았습니다(넘치는 열: ${fmtInt(wide)}개). 첫 줄에 규격과 열의 이름을 함께 복사하면 이름에 맞춰 넣습니다.`;
      return;
    }
    const rows: SizeRow[] = t.rows.map((x) => ({ ...x, cells: [...x.cells] }));
    for (const [i, line] of grid.entries()) {
      const to = (rows[r + i] ??= { name: '', cells: t.cols.map(() => '') });
      for (const [j, v] of line.entries()) {
        if (c + j === 0) to.name = v;
        else to.cells[c + j - 1] = v;
      }
    }
    this.put({ ...t, rows });
    this.told.textContent = `붙여 넣은 줄: ${fmtInt(grid.length)}개`;
  }
  private take(t: SizeTable, before: readonly SizeRow[], got: Extract<ReturnType<typeof rowsIn>, { ok: true }>): void {
    this.put({ ...t, rows: [...before, ...got.rows] });
    const names = (l: readonly string[]): (Node | string)[] => [': ', h('b', { translate: 'no' }, l.join(', ')), '. '];
    this.told.replaceChildren(h('span', {}, `이름에 맞춰 넣은 규격: ${fmtInt(got.rows.length)}개`), ' ', ...(got.lost.length ? [h('span', {}, '이 표에 없어 읽지 않은 열'), ...names(got.lost)] : []), ...(got.none.length ? [h('span', {}, '파일에 없어 비워 둔 열'), ...names(got.none)] : []));
  }
  async read(file: File): Promise<void> {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!this.live) return;
      const t = this.host.table();
      const got = rowsIn(gridIn(new TextDecoder(guessEncoding(bytes)).decode(bytes)), t.cols);
      if (got.ok) return this.take(t, [], got);
      this.told.textContent = got.fault === 'twice' ? '같은 이름의 열이 둘이라 읽지 않았습니다.' : '첫 줄에 이 표의 열 이름이 하나도 없어 읽지 않았습니다. 「CSV로 저장」으로 받은 파일의 첫 줄을 그대로 두고 값을 채우십시오.';
    } catch (e) {
      if (!this.live) return;
      console.error(e);
      this.told.replaceChildren(mixSpan(mix`${fileText(file.name)}: 파일을 읽지 못했습니다(${errorParts(e, false)}).`));
    }
  }
  private fileName(tail: string): string {
    return `${this.host.job() || 'craft'}${tail}`;
  }
  private save(t: SizeTable): void {
    const text = csvText([[uiText('규격'), ...t.cols.map((c) => c.name)], ...t.rows.map((r) => [r.name, ...r.cells])]);
    withExport('CSV로 저장', (x) => x.saveText(this.fileName('-sizes.csv'), '.csv', new TextEncoder().encode(text), '치수표를 CSV로 저장했습니다.'));
  }

  // ───────────────────────── 짓기 ─────────────────────────

  /** 규격 하나(row가 −1이면 기준). 표의 값을 보이지 않는 상자의 같은 칸에 적는다 */
  private async one(t: SizeTable, row: number, at: ReadonlyMap<string, Field>, alive: () => boolean): Promise<Result | null> {
    const whys: Result['whys'] = [];
    const r = t.rows[row];
    const fault = r ? namesOf(t.rows)[row] : null;
    if (fault) whys.push(['', NAMED[fault]]);
    const texts = (r ? this.values(t, r, at) : []).map((got, k) => {
      if (!got.ok) whys.push([t.cols[k]!.name, whyOf(got)]);
      return got.ok ? got.text : '';
    });
    if (whys.length) return { row, built: null, ghost: null, whys };
    const g = (this.busy = this.host.ghost());
    await g.ready();
    if (!alive()) return null;
    let stamp: { name: string; lines: string[] } | null = null;
    if (r) {
      const find = (p: string): Field['el'] | undefined => fieldsAt(g.roots(), [p])[0]?.el;
      const sure = [...g.roots().flatMap((x) => [...x.querySelectorAll<HTMLInputElement>('[data-sure]')])].filter((x) => x.checked).map((x) => x.closest('[data-in]')!.getAttribute('data-in')!);
      for (const [k, c] of t.cols.entries())
        for (const p of c.to) {
          const el = find(p);
          if (!el) whys.push([c.name, '이 규격에서는 그 칸이 상자에 없습니다.']);
          else if (!typed(el, texts[k]!)) whys.push([c.name, '상자의 칸이 이 값을 받지 않습니다.']);
        }
      for (const x of g.roots().flatMap((q) => [...q.querySelectorAll<HTMLInputElement>('[data-sure]')]).filter((q) => !q.checked && sure.includes(q.closest('[data-in]')!.getAttribute('data-in')!))) {
        x.checked = true;
        x.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await g.ready();
      if (!alive()) return null;
      // 다 적은 뒤에 한 번 더: 나중에 적은 칸이 먼저 적은 것을 바꾸지 않았나
      if (!whys.length) for (const [k, c] of t.cols.entries()) if (c.to.some((p) => ((el) => !el || (choices(el) ? el.value !== chosenBy(el, texts[k]!) : this.number(c, at) && (Number(el.value) !== Number(texts[k]) || !el.value)))(find(p)))) whys.push([c.name, '상자의 칸이 이 값을 받지 않습니다.']);
      if (whys.length) {
        g.stop();
        return { row, built: null, ghost: null, whys };
      }
      stamp = { name: stampOf(r.name), lines: headOf(r.name, t.cols, t.cols.map((c) => find(c.to[0]!)!.value)) };
    }
    const built = await g.go(stamp);
    return alive() ? { row, built, ghost: g, whys } : null;
  }
  private async run(): Promise<void> {
    this.stop();
    const turn = this.turn;
    const alive = (): boolean => turn === this.turn;
    const t = this.host.table();
    const at = this.targets(t);
    this.results = null;
    this.answer.replaceChildren();
    if (t.cols.some((c) => !c.to.length || c.to.some((p) => !at.has(p)))) {
      this.told.textContent = '가리키던 칸이 없어진 열이 있어 짓지 않았습니다.';
      return;
    }
    const wrong = this.host.roots().some((x) => x.querySelector('[aria-invalid="true"]'));
    if (wrong) {
      this.told.textContent = '상자에 잘못 적은 칸이 있어 짓지 않았습니다.';
      return;
    }
    const out: Result[] = [];
    try {
      for (let n = -1; n < t.rows.length; n++) {
        const got = this.one(t, n, at, alive);
        this.told.textContent = n < 0 ? '기준을 짓는 중입니다.' : `규격을 짓는 중입니다(${fmtInt(n + 1)} / ${fmtInt(t.rows.length)}).`;
        if (n < 0) this.going();
        const x = await got;
        if (!x || !alive()) return;
        out.push(x);
      }
    } catch (e) {
      if (!alive()) return;
      console.error(e);
      this.stop();
      this.told.replaceChildren(mixSpan(mix`짓지 못했습니다: ${errorParts(e)}`));
      return this.going();
    }
    this.busy = null;
    this.results = out;
    const [good, all] = [out.filter((x) => x.row >= 0 && x.built).length, t.rows.length];
    this.told.textContent = good === all ? `규격을 모두 짓고 다시 읽어 확인했습니다(${fmtInt(all)} / ${fmtInt(all)}).` : `짓고 다시 읽어 확인한 규격은 ${fmtInt(good)} / ${fmtInt(all)}입니다. 나머지는 짓지 않았습니다.`;
    this.going();
    this.paint(t, at);
  }

  // ───────────────────────── 답 ─────────────────────────

  private paint(t: SizeTable, at: ReadonlyMap<string, Field>): void {
    const all = this.results!;
    const base = all[0]!;
    const good = all.filter((x) => x.row >= 0 && x.built);
    const nameOf = (x: Result): string => (stampOf(t.rows[x.row]?.name ?? '') || `#${x.row + 1}`);
    const cell = (...c: (Node | string)[]): HTMLElement => h('td', { class: 'num', translate: 'no' }, ...c);
    const bases = t.cols.map((c) => this.baseOf(c, at));
    const values = t.rows.map((r) => this.values(t, r, at));
    /** 기준에 견줘 이상한 값과, 관통이 기준과 달라진 데 */
    const odds = (x: Result): HTMLElement[] => (x.row < 0 ? [] : t.cols.flatMap((c, k) => ((o) => (o ? [h('p', { class: 'ud-error' }, h('b', { translate: 'no' }, c.name), ': ', h('b', {}, o))] : []))(this.odd(values[x.row]![k]!, c, at))));
    const deep = (x: Result): HTMLElement[] =>
      x.row < 0 || !x.built || !base.built
        ? []
        : deepApart(base.built.deep, x.built.deep, this.host.inch() ? 1e-4 : 2e-3).map(({ what, no: n, was, now }) => h('p', { class: 'ud-error' }, h('b', {}, what === 'open' ? `${n}번 가공은 기준에서는 바닥을 ${this.len(-was)} 남겼는데 이 규격에서는 뚫습니다.` : what === 'shut' ? `${n}번 가공은 기준에서는 바닥을 뚫었는데 이 규격에서는 ${this.len(-now)} 남습니다. 깊이나 소재의 두께를 함께 바꾸십시오.` : what === 'more' ? `${n}번 가공이 바닥 아래로 내려가는 깊이가 기준(${this.len(was)})과 다릅니다: ${this.len(now)}` : `${n}번 가공의 포켓은 기준에서는 소재 안이었는데 이 규격에서는 소재의 옆으로 ${this.len(now)} 나갑니다.`)));
    const why = (x: Result): HTMLElement[] => (x.whys.length ? [h('ul', { class: 'rs-why' }, ...x.whys.map(([col, w]) => h('li', {}, ...(col ? [h('b', { translate: 'no' }, col), ': '] : []), h('span', {}, w))))] : x.ghost ? [...x.ghost.out.children].map((e) => e.cloneNode(true) as HTMLElement).filter((e) => !e.matches('figure')) : []);
    const line = (x: Result): HTMLElement => {
      const r = t.rows[x.row];
      const alarms = x.built ? [...x.ghost!.out.querySelectorAll('.ud-error')].map((e) => e.cloneNode(true) as HTMLElement) : [];
      return h(
        'tr',
        {},
        h('th', { scope: 'row', ...(r ? { translate: 'no' } : {}) }, r ? nameOf(x) : '기준의 값'),
        // 좁은 화면에서 옆으로 굴리기 전에 보이도록 이름의 바로 다음에 둔다
        h('td', { class: 'cr-size-why' }, h('b', {}, x.built ? '지었습니다' : '짓지 않았습니다'), ...(x.built ? [...odds(x), ...deep(x), ...alarms] : why(x))),
        ...t.cols.map((_, k) => {
          const q = r && values[x.row]![k]!;
          const v = r ? (q!.ok ? q!.text : r.cells[k] || '—') : bases[k]!.map((w) => w || '—').join(' / ');
          return cell(r && (bases[k]!.length > 1 || v !== bases[k]![0]) ? h('b', {}, v) : v, ...(q?.ok && q.by ? [h('div', { class: 'ce-note' }, q.by)] : []));
        }),
        cell(x.built ? formatDuration(x.built.time) : '—'),
        h('td', { translate: 'no' }, x.built ? x.built.tools.map((q) => `${q.call} ${q.look}`.trim()).join(', ') : '—'),
      );
    };
    const { clash, only } = toolsApart(good.map((x) => ({ name: nameOf(x), tools: x.built!.tools })));
    const own = (s: string): HTMLElement => h('span', { translate: 'no' }, s);
    const zip = h('button', { class: 'btn small', type: 'button', disabled: !good.length }, '모두 압축 파일 하나로 저장');
    zip.addEventListener('click', () => this.zip(t, all, values, nameOf, (x) => [...odds(x), ...deep(x)]));
    this.answer.replaceChildren(
      ...clash.map((c) => h('p', { class: 'ud-error' }, h('b', {}, '같은 번호로 부르는 공구가 규격마다 다릅니다. 규격을 바꿀 때 공구도 갈아 끼우십시오'), ': ', own(`${c.call} — ${c.looks.map((l) => `${l.look}(${l.names.join(', ')})`).join(', ')}`))),
      ...(only.length ? [h('p', { class: 'ce-note' }, h('span', {}, '모든 규격이 쓰지는 않는 공구'), ': ', own(only.map((o) => `${o.call}(${o.names.join(', ')})`).join(', ')))] : []),
      ...(base.built ? [] : [h('p', { class: 'ce-note' }, '기준(지금 상자의 값)은 지을 수 없어, 관통이 달라진 데를 견주지 않았습니다.')]),
      h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '규격마다 지은 것' }, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '규격'), h('th', { scope: 'col' }, '결과'), ...t.cols.map((c) => h('th', { scope: 'col', class: 'num', translate: 'no' }, c.name)), h('th', { scope: 'col', class: 'num' }, '예상 시간'), h('th', { scope: 'col' }, '공구'))), h('tbody', {}, ...all.map(line)))),
      h('p', { class: 'ce-note' }, '굵은 값이 기준과 다른 것입니다. 예상 시간은 공구를 바꾸는 시간을 뺀 것입니다.'),
      h('div', { class: 'share-actions' }, zip),
      ...good.map((x) => {
        const go = h('button', { class: 'btn small', type: 'button' }, '새 문서로 열기');
        go.addEventListener('click', () => x.ghost!.open());
        return h('details', { class: 'cr-size-more' }, h('summary', {}, own(nameOf(x)), ' — ', h('span', {}, '이 규격의 그림과 답 보기')), h('div', { class: 'share-actions' }, go), x.ghost!.out);
      }),
    );
  }
  /** 지은 글과 목록을 압축 파일 하나로. 짓지 않은 규격도 까닭과 함께 목록에 적는다 */
  private zip(t: SizeTable, all: readonly Result[], values: readonly Cell[][], nameOf: (x: Result) => string, said: (x: Result) => HTMLElement[]): void {
    const enc = new TextEncoder();
    const rows = all.slice(1).map((x) => {
      const r = t.rows[x.row]!;
      const words = x.built ? [...said(x), ...x.ghost!.out.querySelectorAll('.ud-error')].map(wordsOf).join(' / ') : x.whys.length ? x.whys.map(([c, w]) => `${c ? `${c}: ` : ''}${uiText(w)}`).join(' / ') : [...x.ghost!.out.children].filter((e) => !e.matches('figure')).map(wordsOf).join(' ');
      // 식은 나온 값을 칸에, 적은 식을 끝의 칸에 적는다
      const by = values[x.row]!.flatMap((q, k) => (q.ok && q.by ? [`${t.cols[k]!.name}: ${q.by} = ${q.text}`] : []));
      return [nameOf(x), ...values[x.row]!.map((q, k) => (q.ok && q.by ? q.text : r.cells[k]!)), x.built ? x.built.files.map((f) => f.name).join(' ') : uiText('짓지 않았습니다'), x.built ? formatDuration(x.built.time) : '', x.built ? x.built.tools.map((q) => `${q.call} ${q.look}`.trim()).join(' / ') : '', [...by, words].filter((w) => w).join(' / ')];
    });
    const list = csvText([[uiText('규격'), ...t.cols.map((c) => c.name), uiText('파일'), uiText('예상 시간'), uiText('공구'), uiText('알아 둘 것')], ...rows]);
    const bytes = zipOf([...all.flatMap((x) => (x.row >= 0 && x.built ? x.built.files.map((f) => ({ name: f.name, bytes: enc.encode(f.text) })) : [])), { name: 'sizes.csv', bytes: enc.encode(list) }]);
    withExport('모두 압축 파일 하나로 저장', (x) => x.saveZip(this.fileName('-sizes.zip'), '.zip', bytes, '규격마다 지은 글과 목록을 압축 파일로 저장했습니다.'));
  }
}
