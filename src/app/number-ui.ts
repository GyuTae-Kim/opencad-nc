/**
 * 626차: 줄 번호(N)를 다시 매긴 새 파일 — 「프로그램 옮기고 돌리기」 상자의 단추(선반은 코드 탭의 단추)를 누를 때 받는 조각. 짓는 셈은 src/renumber.ts.
 * 지은 파일을 다시 읽어 이동과 공구 교환이 처음 파일과 모두 같을 때만 저장할 수 있다. 값을 고치면 지은 것을 버린다.
 */
import './edit.css';
import { checkPlaced } from '../place';
import { MOST_N, makeNumbered, type Numbered } from '../renumber';
import type { Why } from '../restart';
import { sourceLine } from '../text';
import { seatOpts } from '../seats';
import { ParseWorkerClient } from './client';
import { sliced } from './compare-ui';
import { lineAtLabel, type NcDoc } from './doc';
import { bytesOf, moreList, openJoin, openUnfold, withExport } from './doc-late';
import { h, mixSpan } from './dom';
import { mix } from './filetext';
import { fmtInt } from './format';
import { readNum, type InfoPanel } from './panel-info';
import { errorParts } from './protocol';
import { settingsOpenOptions, type NcSettings } from './settings';
import { openModal } from './url-dialog';

const SHOWN = 60;
const RANGE = [1, MOST_N, '1~99,999 사이의 정수를 넣으십시오.'] as const;
/** 넣은 값은 이 창에서만 기억한다(합치기 상자와 함께 쓴다) */
export const numbering = { start: 10, step: 10 };

/** 처음 번호와 간격의 칸 둘 */
export function numberFields(stale: () => void): HTMLElement[] {
  const field = (label: string, key: 'start' | 'step'): HTMLElement => {
    const el = h('input', { type: 'number', step: 1, inputmode: 'numeric', class: 'num-input', 'aria-label': label });
    el.value = String(numbering[key]);
    el.addEventListener('change', () => {
      const n = readNum(el, RANGE[2], (x) => Number.isInteger(x), RANGE as never);
      if (n !== undefined) numbering[key] = n ?? 10;
      if (n === null) el.value = '10';
      stale();
    });
    return h('span', { class: 'pl-num' }, h('span', { 'aria-hidden': 'true' }, label), el);
  };
  return [field('처음 번호', 'start'), field('간격', 'step')];
}
/** 「줄 번호 12개를 N10부터 N120까지 다시 매겼습니다.」 */
export const numberedText = (m: Pick<Numbered, 'count' | 'first' | 'last'>): string => `줄 번호 ${fmtInt(m.count)}개를 N${m.first}부터 N${m.last}까지 다시 매겼습니다.`;

export function startNumber(p: InfoPanel, d: NcDoc): void {
  const app = p.host as unknown as { readonly doc: NcDoc | null; readonly settings: NcSettings };
  const nc = d.nc!;
  let job: AbortController | null = null;
  let ready: Uint8Array<ArrayBuffer> | null = null;
  const out = h('div', { class: 'rs-body', tabindex: -1 });
  const go = h('button', { class: 'tbtn outline', type: 'button' }, '짓고 견주기');
  const save = h('button', { class: 'tbtn primary', type: 'button', disabled: true }, '새 파일로 저장');
  const no = h('button', { class: 'tbtn outline', type: 'button' }, '닫기');
  const cells = numberFields(() => {
    job?.abort();
    job = null;
    if (!ready && !out.childNodes.length) return;
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'ce-note' }, '값이 바뀌었습니다. 다시 지으십시오.'));
  });
  const about = h('p', {}, '줄 머리에 N이 있는 줄만 차례대로 새 번호를 받습니다. 번호가 없던 줄에는 넣지 않습니다. 번호를 가리키는 GOTO · M97 · M99 P · 선반의 G71 P Q도 함께 고치고, 다시 읽어 이동이 모두 같을 때만 저장합니다.');
  const form = h('div', { class: 'pl-form' }, h('div', { class: 'prop-row edit pl-row', role: 'group', 'aria-label': '줄 번호' }, h('span', { class: 'k' }, '줄 번호'), h('div', { class: 'pl-cells' }, ...cells)));
  // 629차: 선반에는 「옮기고 돌리기」 상자가 없어 펼치는 상자를 여기서 연다. 630차: 합치는 상자도
  const flat = h('button', { class: 'tbtn outline', type: 'button' }, '프로그램 펼치기…');
  flat.addEventListener('click', () => {
    leave();
    openUnfold(p);
  });
  const join = h('button', { class: 'tbtn outline', type: 'button' }, '여러 프로그램을 한 파일로 합치기…');
  join.addEventListener('click', () => {
    leave();
    openJoin(p);
  });
  const close = openModal({
    parent: document.getElementById('app')!,
    title: '줄 번호 다시 매기기',
    body: [about, form, h('div', { class: 'share-actions' }, go, ...(nc.lathe ? [flat, ...(nc.dialect === 'fanuc' || nc.dialect === 'iso' || nc.dialect === 'haas' ? [join] : [])] : [])), out],
    buttons: [save, no],
    describe: about,
    first: form.querySelector('input')!,
    onCancel: () => job?.abort(),
  });
  const leave = (): void => {
    job?.abort();
    close();
  };
  no.addEventListener('click', leave);
  save.addEventListener('click', () => {
    if (!ready) return;
    const bytes = ready;
    withExport('새 파일로 저장', (m) => m.saveText(d.name, `-numbered${/\.[^.]+$/.exec(d.name)?.[0] ?? ''}`, bytes, '줄 번호를 다시 매긴 프로그램을 새 파일로 저장했습니다. 프로그램 번호와 이름은 처음 파일과 같습니다.'));
    leave();
  });
  const at = (line: number): HTMLElement => mixSpan(lineAtLabel(d, line));
  const why = (w: Why): HTMLElement => h('li', {}, ...(w.line >= 0 ? [at(w.line), ' ', h('code', { translate: 'no' }, sourceLine(nc.source, w.line).trim().slice(0, 120)), ' '] : []), h('span', {}, w.text));
  const refuse = (whys: readonly Why[]): void => {
    out.replaceChildren(h('p', { class: 'ud-error' }, '새 파일은 짓지 않았습니다.'), h('ul', { class: 'rs-why' }, ...whys.map(why)));
    out.focus({ preventScroll: true });
    out.scrollIntoView?.({ block: 'nearest' });
  };
  go.addEventListener('click', () => {
    const wrong = form.querySelector<HTMLInputElement>('[aria-invalid="true"]');
    if (wrong) return wrong.focus({ preventScroll: true });
    job?.abort();
    const { signal } = (job = new AbortController());
    const alive = (): boolean => !signal.aborted;
    ready = null;
    save.disabled = true;
    out.replaceChildren(h('p', { class: 'hint' }, '짓고 다시 읽어 견주는 중입니다.'));
    void (async () => {
      const made = await sliced(makeNumbered(nc, await bytesOf(d), { ...numbering }), alive);
      if (!made || signal.aborted) return;
      if (!made.ok) return refuse(made.whys);
      const client = new ParseWorkerClient();
      signal.addEventListener('abort', () => client.dispose());
      const opts = { ...d.ncOptions, ...seatOpts(nc), ...settingsOpenOptions(app.settings), dialect: nc.dialect, lathe: !!nc.lathe, from: undefined };
      const now = (await client.open(d.name, made.made.bytes.slice().buffer, opts).finally(() => client.dispose())).nc;
      if (signal.aborted || app.doc !== d) return;
      if (!now) return refuse([{ text: '지은 파일을 읽지 못했습니다.', line: -1 }]);
      const said = await sliced(checkPlaced(nc, now, made.made), alive);
      if (!said) return;
      if ('text' in said) return refuse([said, ...(said.more ? [{ text: said.more, line: -1 }] : [])]);
      const { refs, notes, bytes } = made.made;
      out.replaceChildren(
        h('p', {}, h('b', {}, numberedText(made.made)), ' ', h('span', {}, `이동 ${fmtInt(said.moves)}개가 모두 처음 파일과 같습니다.`)),
        ...(notes.length ? [h('h3', { class: 'ce-head' }, '조심할 것'), h('ul', { class: 'rs-why' }, ...notes.map(why))] : []),
        ...(refs.length ? [h('h3', { class: 'ce-head' }, `번호를 가리키는 줄 ${fmtInt(refs.length)}개`), ...(moreList(d, 'number', h('ul', { class: 'ce-list' }), refs.length, SHOWN, (i) => {
          const r = refs[i]!;
          return h('li', {}, h('div', { class: 'ce-change pl-change' }, h('span', { class: 'ce-at' }, at(r.line)), h('del', { translate: 'no' }, sourceLine(nc.source, r.line)), h('ins', { translate: 'no' }, r.text)));
        }).filter(Boolean) as HTMLElement[])] : []),
      );
      delete d.shown?.number;
      ready = bytes;
      save.disabled = false;
      save.focus({ preventScroll: true });
      out.scrollIntoView?.({ block: 'nearest' });
    })().catch((e: unknown) => {
      if (signal.aborted) return;
      console.error(e);
      out.replaceChildren(h('p', { class: 'ud-error' }, mixSpan(mix`지은 파일을 다시 읽지 못했습니다: ${errorParts(e)}`)));
    });
  });
}
