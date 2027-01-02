/** 639차: 상자의 칸 하나하나(수 · 날짜 · 켜고 끄기 · 고르기 · 글)와 그 줄. 기계에 걸 차례(queue-ui.ts)에서 떼어 내 가공비 견적(cost-ui.ts)과 함께 쓴다. changed = 값을 고친 뒤마다 */
import { h } from './dom';
import { readNum } from './panel-info';

export const COUNT = [1, 1e6, '1~1,000,000 사이의 수를 넣으십시오.'] as const;
export const MINUTES = [0, 1e5, '0~100,000 사이의 수를 넣으십시오.'] as const;
export const HOURS = [0.1, 24, '0.1~24 사이의 수를 넣으십시오.'] as const;
/** 돈(어느 통화든) */
export const MONEY = [0, 1e12, '0 이상의 수를 넣으십시오.'] as const;
/** % · 100이면 나눌 수 없다 */
export const SHARE = [0, 99, '0~99 사이의 수를 넣으십시오.'] as const;
/** 641차: 높이처럼 0이나 음수도 되는 수 */
export const ANY = [-1e6, 1e6, '수를 넣으십시오.'] as const;
/** 0보다 큰 길이 · 비중 · 수명 */
export const SIZE = [1e-6, 1e6, '0보다 큰 수를 넣으십시오.'] as const;
/** 간직한 값을 읽을 때: 정해 둔 것 가운데 하나가 아니면 or, 수가 아니거나 터무니없이 크면 비움 */
export const oneOf = <T extends string>(v: unknown, l: readonly T[], or: T): T => (l.includes(v as T) ? (v as T) : or);
export const finiteIn = (v: unknown): number | null => (typeof v === 'number' && Math.abs(v) <= 1e6 ? v : null);
type Range = typeof COUNT | typeof MINUTES | typeof HOURS | typeof MONEY | typeof SHARE | typeof SIZE | typeof ANY;
const NONNEG = '0 이상의 수를 넣으십시오.';
const POSITIVE = '0보다 큰 수를 넣으십시오.';

/** 660차: 「도면과 같습니다」라고 사람이 확인하는 칸. 치수표가 규격의 값을 적은 뒤, 기준에서 확인한 것을 다시 확인한 것으로 둔다 */
export const sureOf = (el: HTMLElement): HTMLElement => {
  el.querySelector('input')!.setAttribute('data-sure', '');
  return el;
};

/** 660차: 일감 파일이나 간직한 것에서 온 값을 채우고 아직 보지 않은 칸들 */
const unseen = new WeakMap<HTMLInputElement, () => void>();
/** 받지 않는 값이 든 칸들. 쳐 넣지 않은 값도 쳐 넣은 것과 같은 눈으로 한 번 본다(소재의 폭이 음수인 일감이 까닭 대신 오류로 그치던 것) */
export function wrongIn(roots: readonly HTMLElement[]): HTMLInputElement[] {
  return roots.flatMap((root) => {
    for (const el of root.querySelectorAll<HTMLInputElement>('input[data-key]')) {
      unseen.get(el)?.();
      unseen.delete(el);
    }
    return [...root.querySelectorAll<HTMLInputElement>('input[aria-invalid="true"]')];
  });
}

interface Form {
  field(shown: string, el: HTMLElement): HTMLElement;
  /** key = 660차: 짓기 상자의 칸의 이름. 치수표가 이 칸을 알아보고(craft-sizes-ui.ts) 규격마다 같은 칸에 적는다 */
  num(label: string, shown: string, value: number | null, range: Range, set: (n: number | null) => void, holder?: string, key?: string): HTMLElement;
  date(label: string, shown: string, value: string, set: (v: string) => void): HTMLElement;
  text(label: string, shown: string, value: string, set: (v: string) => void, holder?: string, key?: string): HTMLElement;
  check(text: Node | string, on: boolean, set: (v: boolean) => void): HTMLElement;
  /** key = 662차: 치수표가 규격마다 고를 수 있는 칸의 이름 */
  pick(label: string, value: string, options: readonly (readonly [string, string])[], set: (v: string) => void, key?: string): HTMLSelectElement;
  row(label: string, name: Node, ...c: (HTMLElement | null)[]): HTMLElement;
}
/** 칸에 이름과 보이는 글(번역층이 옮기지 않는 것)을 단다 */
function keyed(el: HTMLElement, key: string, shown: string): void {
  if (!key) return;
  el.setAttribute('data-key', key);
  el.setAttribute('data-name', shown);
}
export function formOf(changed: () => void): Form {
  const field = (shown: string, el: HTMLElement): HTMLElement => h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el);
  return {
    field,
    num(label, shown, value, range, set, holder = '', key = '') {
      const whole = range === COUNT;
      const [zero, any] = [range[0] === 0, range[0] < 0];
      const el = h('input', { type: 'number', step: whole ? 1 : 'any', min: any ? null : 0, inputmode: whole ? 'numeric' : 'decimal', class: 'num-input', 'aria-label': label, placeholder: holder });
      keyed(el, key, shown);
      el.value = value === null ? '' : String(value);
      const read = (): number | null | undefined => readNum(el, any ? range[2] : zero ? NONNEG : POSITIVE, (x) => (any || (zero ? x >= 0 : x > 0)) && (!whole || Number.isInteger(x)), range);
      el.addEventListener('change', () => {
        const n = read();
        if (n !== undefined) set(n);
        changed();
      });
      if (key && value !== null) unseen.set(el, read);
      return field(shown, el);
    },
    date(label, shown, value, set) {
      const el = h('input', { type: 'date', class: 'num-input qu-date', 'aria-label': label, value });
      el.addEventListener('change', () => {
        set(el.value);
        changed();
      });
      return field(shown, el);
    },
    text(label, shown, value, set, holder = '', key = '') {
      const el = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 60, 'aria-label': label, value, placeholder: holder });
      keyed(el, key, shown);
      el.addEventListener('change', () => {
        set(el.value.trim());
        changed();
      });
      return field(shown, el);
    },
    check(text, on, set) {
      const el = h('input', { type: 'checkbox' });
      el.checked = on;
      el.addEventListener('change', () => set(el.checked));
      return h('label', { class: 'qu-check' }, el, typeof text === 'string' ? h('span', {}, text) : text);
    },
    pick(label, value, options, set, key = '') {
      const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t]) => h('option', { value: v, ...(key ? { 'data-name': t } : {}) }, t)));
      keyed(el, key, label);
      el.value = value;
      el.addEventListener('change', () => set(el.value));
      return el;
    },
    row: (label, name, ...c) => h('div', { class: 'prop-row edit pl-row jn-row', role: 'group', 'aria-label': label }, h('span', { class: 'k' }, name), h('div', { class: 'pl-cells' }, ...c)),
  };
}
