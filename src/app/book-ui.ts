/**
 * 619차: 이름을 붙여 기억하는 값의 묶음을 고르고 더하고 지우고 파일로 주고받는 줄 — 기계(reach-ui.ts)와 절삭 조건의 한계(cond-ui.ts)가 같은 것을 쓴다.
 * 받은 파일에 같은 이름이 있으면 덮어쓰지 않고 다른 이름으로 더한다. 지운 것은 되돌릴 수 있다.
 */
import { docLate } from './core';
import { h, mixSpan, toast, undoToast } from './dom';
import { uiText } from './i18n';
import { errorParts } from './protocol';
import { plain, storedObject } from './settings';

export interface Book<T> {
  use: string;
  list: Record<string, T>;
}
/** 이름으로 부른 값들(저장한 것이나 받은 파일에서 쓸 수 있는 것만) */
const entries = <T>(v: unknown, one: (v: unknown) => T): Record<string, T> => (plain(v) ? Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (k.trim() && plain(x) ? [[k.trim().slice(0, 80), one(x)]] : []))) : {});
/** 이 브라우저에 기억한 것(없거나 저장소를 못 쓰면 빈 것) */
export function readBook<T>(key: string, one: (v: unknown) => T): Book<T> & { stored: Record<string, unknown> } {
  let v: Record<string, unknown> | null = null;
  try {
    v = storedObject(localStorage.getItem(key));
  } catch {
    /* 저장소를 못 쓰면 이번 창에서만 */
  }
  const list = entries(v?.list, one);
  return { list, use: typeof v?.use === 'string' && Object.hasOwn(list, v.use) ? v.use : (Object.keys(list)[0] ?? ''), stored: v ?? {} };
}

interface BookKit<T> {
  /** 새 이름의 앞(「기계 2」)과 화면의 말들 */
  word: string;
  say: Record<'name' | 'add' | 'drop' | 'dropped' | 'save' | 'saved' | 'load' | 'alien', string>;
  /** 저장한 파일의 표지와 이름의 꼬리, 값들이 든 칸 */
  mark: string;
  tail: string;
  field: string;
  get(): Book<T>;
  put(next: Book<T>): void;
  one(v: unknown): T;
  /** 다시 그린다(초점은 고르는 칸으로) */
  again(): void;
  /** 아직 그 화면인가 */
  alive(): boolean;
  /** 휴대폰 · 태블릿이면 고르기 창에서 확장자로 가리지 않는다 */
  touch: boolean;
}

/** 쓰지 않은 이름 */
function freeName(list: Record<string, unknown>, base: string): string {
  let n = 1;
  while (Object.hasOwn(list, `${base} ${n}`)) n++;
  return `${base} ${n}`;
}

const button = (label: string, run: () => void): HTMLButtonElement => {
  const b = h('button', { class: 'btn small', type: 'button' }, label);
  b.addEventListener('click', run);
  return b;
};

export function pickJson(touch: boolean, run: (f: File) => void): void {
  const input = h('input', { type: 'file', hidden: true, 'aria-hidden': 'true', tabindex: -1, accept: touch ? null : '.json' });
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.remove();
    if (f) run(f);
  });
  // iOS는 문서에 붙지 않은 칸의 고르기 결과를 놓칠 수 있다
  document.body.append(input);
  input.click();
}

/** 고르는 칸 · 이름 · 단추들 */
export function bookBar<T>(k: BookKit<T>): HTMLElement[] {
  const { say } = k;
  const { use, list } = k.get();
  const pick = h('select', { class: 'select', 'aria-label': k.word }, ...Object.keys(list).map((n) => h('option', { value: n, translate: 'no' }, n)));
  pick.value = use;
  pick.addEventListener('change', () => {
    k.put({ ...k.get(), use: pick.value });
    k.again();
  });
  const name = h('input', { type: 'text', class: 'num-input', maxlength: 80, 'aria-label': say.name });
  name.value = use;
  name.addEventListener('change', () => {
    const to = name.value.trim();
    const now = k.get();
    if (!to || Object.hasOwn(now.list, to)) {
      name.value = now.use;
      return;
    }
    k.put({ use: to, list: Object.fromEntries(Object.entries(now.list).map(([n, v]) => [n === now.use ? to : n, v])) });
    k.again();
  });
  const add = button(say.add, () => {
    const now = k.get();
    const to = freeName(now.list, uiText(k.word));
    k.put({ use: to, list: { ...now.list, [to]: k.one({}) } });
    k.again();
  });
  const drop = button(say.drop, () => {
    const was = k.get();
    const { [was.use]: gone, ...rest } = was.list;
    k.put({ use: Object.keys(rest)[0] ?? '', list: rest });
    k.again();
    undoToast(say.dropped, () => {
      k.put({ use: was.use, list: { ...k.get().list, [was.use]: gone! } });
      if (k.alive()) k.again();
    });
  });
  const save = button(say.save, () => {
    const now = k.get();
    docLate().withExport(say.save, (m) => m.saveText(now.use, k.tail, new TextEncoder().encode(JSON.stringify({ [k.mark]: 1, [k.field]: { [now.use]: now.list[now.use] } }, null, 2)), say.saved));
  });
  const load = button(say.load, () =>
    pickJson(
      k.touch,
      (f) =>
        void f.text().then((t) => {
          const o = storedObject(t);
          const got = o && k.mark in o ? Object.entries(entries(o[k.field], k.one)) : [];
          if (!got.length) return toast(say.alien, 'error', 8000);
          const next = { ...k.get().list };
          let to = '';
          for (const [n, v] of got) next[(to = Object.hasOwn(next, n) ? freeName(next, n) : n)] = v;
          k.put({ use: to, list: next });
          if (k.alive()) k.again();
        }, (e: unknown) => toast([mixSpan(errorParts(e))], 'error', 8000)),
    ),
  );
  return [h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, k.word), pick), h('div', { class: 'prop-row edit' }, h('span', { class: 'k' }, say.name), name), h('div', { class: 'share-actions' }, add, drop, save, load)];
}
