/**
 * 621차: 찾아 바꾸기 상자 — 줄 고치기의 조각(edit-ui.ts)과 함께 받는다. 바꿀 자리의 셈은 src/replace.ts.
 *
 * 치면 바뀔 줄을 앞뒤로 나란히 보이고, 고른 줄만 한 번에 바꾼다(되돌리기도 한 번). 줄은 나눠 훑으므로 큰 파일에서도 칸이 멈추지 않는다.
 * 낱말이 달라 뺀 것(X1을 찾을 때의 X10)과 주석 안이라 뺀 것은 수와 함께 적는다: 놓친 것이 있는지 바꾸기 전에 알아야 한다.
 */
import { eachText, lineCount, lineText, setLines, type EditBase, type Pieces } from '../edit';
import { replaceSpots, replaceText, type ReplaceAsk } from '../replace';
import { sliced } from './compare-ui';
import { lineAtLabel, type NcDoc } from './doc';
import { moreList } from './doc-late';
import { h, mixSpan, putLive } from './dom';
import { fmtInt } from './format';
import { composing } from './keys';
import { openModal } from './url-dialog';

const TITLE = '찾아 바꾸기';
/** 치기를 멈춘 뒤 훑기까지(ms), 처음 보이는 줄의 수, 낱말이 다른 것을 적는 수 */
const WAIT = 200;
const FIRST = 100;
const NEAR = 6;

interface ReplaceDesk {
  d: NcDoc;
  base: EditBase;
  /** 지금 글 */
  now: Pieces;
  /** 처음에 찾을 글 */
  find: string;
  /** 이 줄들(지금 글의 번호, 오름차순)에서만. 없으면 모든 줄 */
  only: readonly number[] | null;
  /** 바꾼 글과 바뀐 첫 줄, 줄 수 */
  apply(next: Pieces, first: number, count: number): void;
  spare: () => (HTMLElement | null | undefined)[];
}

/** 고른 것은 이 창에서만 기억한다 */
const kept = { word: true, notes: false };

export function openReplace(o: ReplaceDesk): void {
  const { d, base, now } = o;
  const input = (label: string, value: string): [HTMLElement, HTMLInputElement] => {
    const el = h('input', { class: 'ud-input re-input', type: 'text', value, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', translate: 'no' });
    return [h('label', { class: 're-field' }, h('span', {}, label), el), el];
  };
  const [findRow, find] = input('찾을 글', o.find);
  const [toRow, to] = input('바꿀 글', '');
  const box = (label: string, on: boolean): [HTMLElement, HTMLInputElement] => {
    const el = h('input', { type: 'checkbox', checked: on });
    return [h('label', { class: 're-check' }, el, h('span', {}, label)), el];
  };
  const [wordRow, word] = box('낱말로 찾기(X1을 찾을 때 X10 · X1.5는 뺌)', kept.word);
  const [notesRow, notes] = box('주석 안도 바꾸기', kept.notes);
  const [onlyRow, only] = box(`점검이 짚은 줄 ${fmtInt(o.only?.length ?? 0)}개에서만`, !!o.only);
  const [allRow, all] = box('모두 고르기', true);
  const say = h('div', { class: 're-say', role: 'status' });
  const out = h('div', { class: 're-out' });
  const go = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '고른 줄 바꾸기');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  allRow.hidden = true;

  let turn = 0;
  let timer = 0;
  /** 지금 보이는 것: 물은 것, 바뀔 줄(오름차순), 뺀 줄 */
  let ask: ReplaceAsk | null = null;
  let rows: number[] = [];
  const off = new Set<number>();
  const asked = (): ReplaceAsk => ({ find: find.value, to: to.value, word: word.checked, notes: notes.checked, dialect: d.nc!.dialect });

  const count = (): void => {
    const n = rows.length - off.size;
    go.textContent = rows.length ? `고른 줄 ${fmtInt(n)}개 바꾸기` : '고른 줄 바꾸기';
    go.disabled = !n;
    all.checked = !off.size;
    all.indeterminate = !!off.size && !!n;
  };
  /** 글을 바뀌는 자리만 굵게 나눈다 */
  const parts = (text: string, at: readonly number[], swap: string | null): (Node | string)[] => {
    const list: (Node | string)[] = [];
    let from = 0;
    for (let k = 0; k < at.length; k += 2) {
      const b = swap ?? text.slice(at[k], at[k + 1]);
      list.push(text.slice(from, at[k]));
      if (b) list.push(h('b', {}, b));
      from = at[k + 1]!;
    }
    return [...list, text.slice(from)];
  };
  const row = (i: number): HTMLElement => {
    const line = rows[i]!;
    const text = lineText(base, now, line);
    const { at } = replaceSpots(text, ask!);
    const el = h('input', { type: 'checkbox', checked: !off.has(line) });
    el.addEventListener('change', () => {
      if (el.checked) off.delete(line);
      else off.add(line);
      count();
    });
    return h('li', {}, h('label', { class: 'ce-change re-row' }, el, h('span', { class: 're-text' }, h('span', { class: 'ce-at' }, mixSpan(lineAtLabel(d, line))), h('del', { translate: 'no' }, ...parts(text, at, null)), h('ins', { translate: 'no' }, ...parts(text, at, ask!.to)))));
  };
  const draw = (): void => {
    delete d.shown?.replace;
    out.replaceChildren(...(moreList(d, 'replace', h('ul', { class: 'ce-list' }), rows.length, FIRST, row).filter(Boolean) as HTMLElement[]));
    allRow.hidden = !rows.length;
    count();
  };

  const scan = async (): Promise<void> => {
    clearTimeout(timer);
    const mine = ++turn;
    const a = asked();
    const inside = o.only && only.checked ? o.only : null;
    kept.word = a.word;
    kept.notes = a.notes;
    const found: number[] = [];
    let [spots, noted, same, seen] = [0, 0, 0, 0];
    const near = new Map<string, number>();
    const see = (line: number, text: string): void => {
      if (inside) {
        while (seen < inside.length && inside[seen]! < line) seen++;
        if (inside[seen] !== line) return;
      }
      const s = replaceSpots(text, a);
      for (const x of s.near) near.set(x, (near.get(x) ?? 0) + 1);
      noted += s.noted;
      if (!s.at.length) return;
      if (replaceText(text, s.at, a.to) === text) same++;
      else {
        spots += s.at.length / 2;
        found.push(line);
      }
    };
    const done = a.find ? await sliced(eachText(base, now, see), () => mine === turn) : undefined;
    if (mine !== turn || done === null) return;
    ask = a;
    rows = found;
    off.clear();
    const top = [...near].sort((x, y) => y[1] - x[1]);
    putLive(
      say,
      ...(!a.find
        ? [h('p', {}, '찾을 글을 넣으면 바뀔 줄을 먼저 보입니다.')]
        : [
            h('p', {}, found.length ? `줄 ${fmtInt(found.length)}개에서 ${fmtInt(spots)}곳이 바뀝니다.` : same ? '바꿀 글이 지금 글과 같습니다.' : '바꿀 줄이 없습니다.'),
            ...(found.length && !a.to ? [h('p', {}, '바꿀 글이 비어 있어 찾은 글을 지웁니다.')] : []),
            ...(top.length ? [h('p', { class: 'ce-note' }, h('span', {}, '낱말이 달라 뺀 것:'), ' ', h('span', { translate: 'no' }, top.slice(0, NEAR).map(([w, n]) => `${w} × ${fmtInt(n)}`).join(' · ')), ...(top.length > NEAR ? [' ', h('span', {}, `… ${fmtInt(top.length - NEAR)}개 더`)] : []))] : []),
            ...(noted ? [h('p', { class: 'ce-note' }, `주석 안이라 뺀 것: ${fmtInt(noted)}곳`)] : []),
          ]),
    );
    draw();
  };
  const later = (): void => {
    turn++;
    // 옛 목록으로 바꾸지 않게
    go.disabled = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => void scan(), WAIT);
  };

  const close = openModal({
    parent: document.getElementById('app')!,
    title: TITLE,
    body: [findRow, toRow, wordRow, notesRow, ...(o.only ? [onlyRow] : []), say, allRow, out],
    buttons: [go, no],
    first: find,
    onCancel: () => stop(),
    spare: o.spare,
  });
  const stop = (): void => {
    turn++;
    clearTimeout(timer);
  };
  const shut = (): void => {
    stop();
    close();
  };
  for (const el of [find, to]) el.addEventListener('input', later);
  for (const el of [word, notes, only]) el.addEventListener('change', () => void scan());
  find.addEventListener('keydown', (e) => {
    if (composing(e) || e.key !== 'Enter') return;
    e.preventDefault();
    to.focus({ preventScroll: true });
    to.select();
  });
  to.addEventListener('keydown', (e) => {
    if (composing(e) || e.key !== 'Enter') return;
    e.preventDefault();
    // 보고 나서 누르도록 버튼으로만 간다
    void scan().then(() => go.disabled || go.focus({ preventScroll: true }));
  });
  all.addEventListener('change', () => {
    off.clear();
    if (!all.checked) for (const l of rows) off.add(l);
    draw();
  });
  no.addEventListener('click', shut);
  go.addEventListener('click', () => {
    const a = ask!;
    const lines = rows.filter((l) => !off.has(l));
    const mine = ++turn;
    go.disabled = true;
    void sliced(setLines(base, now, lines, (t) => replaceText(t, replaceSpots(t, a).at, a.to)), () => mine === turn).then((next) => {
      if (!next || mine !== turn) return;
      shut();
      o.apply(next, Math.min(lines[0]!, lineCount(next) - 1), lines.length);
    });
  });
  find.select();
  void scan();
}
