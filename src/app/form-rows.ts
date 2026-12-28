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

interface Form {
  field(shown: string, el: HTMLElement): HTMLElement;
  num(label: string, shown: string, value: number | null, range: Range, set: (n: number | null) => void, holder?: string): HTMLElement;
  date(label: string, shown: string, value: string, set: (v: string) => void): HTMLElement;
  text(label: string, shown: string, value: string, set: (v: string) => void, holder?: string): HTMLElement;
  check(text: Node | string, on: boolean, set: (v: boolean) => void): HTMLElement;
  pick(label: string, value: string, options: readonly (readonly [string, string])[], set: (v: string) => void): HTMLSelectElement;
  row(label: string, name: Node, ...c: (HTMLElement | null)[]): HTMLElement;
}
export function formOf(changed: () => void): Form {
  const field = (shown: string, el: HTMLElement): HTMLElement => h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, shown), el);
  return {
    field,
    num(label, shown, value, range, set, holder = '') {
      const whole = range === COUNT;
      const [zero, any] = [range[0] === 0, range[0] < 0];
      const el = h('input', { type: 'number', step: whole ? 1 : 'any', min: any ? null : 0, inputmode: whole ? 'numeric' : 'decimal', class: 'num-input', 'aria-label': label, placeholder: holder });
      el.value = value === null ? '' : String(value);
      el.addEventListener('change', () => {
        const n = readNum(el, any ? range[2] : zero ? NONNEG : POSITIVE, (x) => (any || (zero ? x >= 0 : x > 0)) && (!whole || Number.isInteger(x)), range);
        if (n !== undefined) set(n);
        changed();
      });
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
    text(label, shown, value, set, holder = '') {
      const el = h('input', { type: 'text', class: 'num-input ga-name', maxlength: 60, 'aria-label': label, value, placeholder: holder });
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
    pick(label, value, options, set) {
      const el = h('select', { class: 'select', 'aria-label': label }, ...options.map(([v, t]) => h('option', { value: v }, t)));
      el.value = value;
      el.addEventListener('change', () => set(el.value));
      return el;
    },
    row: (label, name, ...c) => h('div', { class: 'prop-row edit pl-row jn-row', role: 'group', 'aria-label': label }, h('span', { class: 'k' }, name), h('div', { class: 'pl-cells' }, ...c)),
  };
}
