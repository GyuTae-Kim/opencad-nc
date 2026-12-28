/**
 * 645차: 정보 탭의 「자리마다의 원점」 — 작업 좌표계를 둘 넘게 쓰는 밀링 G-code에서, 좌표계마다의 원점이 처음 것에서 얼마나 떨어졌는지를 보이고 고친다. 고치면 그 자리로 다시 읽어 그리고, 깎기 · 고정구 · 이동 범위도 그 자리로 다시 본다.
 *
 * - 처음 값은 머리의 `(SEAT …)`이다(여러 프로그램을 합칠 때 적는다). 적히지 않은 파일은 비어 있고, 비우면 전처럼 한 자리에 겹쳐 그린다.
 * - 기계의 이동 범위에 넣은 원점과 다르면 좌표계마다 말하고, 그 원점으로 놓을 수 있다. 파일은 고치지 않는다.
 */
import './edit.css';
import { unitLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { wrote } from '../seats';
import { driftOf, driftText, measured, seatRows, spotText, tableOf, type SeatRow } from './seat-doc';
import { COORD_RANGE, NUM_ANY, readNum, type InfoPanel } from './panel-info';
import { machineOrigins } from './reach-ui';

const AXES = ['X', 'Y', 'Z'] as const;

/** 자리로 말할 것이 없으면(한 좌표계에서만 깎거나 선반 · 여러 면) 그리지 않고 거짓 */
export function renderSeats(p: InfoPanel, d: NcDoc, box: HTMLElement): boolean {
  const nc = d.nc!;
  const rows = seatRows(nc);
  if (!rows) return false;
  const inch = nc.units === 'inch';
  const digits = inch ? 4 : 3;
  const u = unitLabel(d.scene.units);
  const origins = machineOrigins();
  const { off, blank } = driftOf(rows, origins, inch);
  const read = (seats: ReturnType<typeof tableOf> | undefined): void => {
    const { seats: _, ...rest } = d.ncOptions;
    void p.host.reparse({ ...rest, ...(seats === undefined ? {} : { seats }) });
  };
  const name = (r: SeatRow): HTMLElement => h('span', { class: 'k' }, h('span', { translate: 'no' }, `${r.n ? `${r.n} · ` : ''}${r.name}`));
  const cells = rows.map((r) => [...r.at]);
  const line = (r: SeatRow, k: number): HTMLElement =>
    h(
      'div',
      { class: 'prop-row edit', role: 'group', 'aria-label': `${r.name} 원점` },
      name(r),
      k
        ? h(
            'span',
            { class: 'xyz-input' },
            ...AXES.map((axis, a) => {
              const own = wrote(r, a);
              const el = h('input', { type: 'number', step: 'any', class: 'num-input', 'aria-label': `${r.name} 원점 ${axis}(${u})`, placeholder: axis, disabled: own, 'data-key': `seat ${r.name} ${axis}` });
              const v = r.at[a] ?? null;
              el.value = v === null ? '' : String(Math.round(v * 1e5) / 1e5);
              el.addEventListener('change', () => {
                const n = readNum(el, NUM_ANY, undefined, COORD_RANGE);
                if (n === undefined) return;
                cells[k]![a] = n;
                read(tableOf(rows, cells));
              });
              return el;
            }),
          )
        : h('span', { class: 'v' }, '거리를 재는 기준'),
    );
  const note = (r: SeatRow): boolean => !!r.note && r.at.some((v, a) => !wrote(r, a) && Math.abs((v ?? 0) - r.note![a]!) > 1e-6);
  const lost = rows.filter((r) => r.at.some((v) => v === null));
  const changed = rows.filter(note);
  const real = measured(rows, origins, inch);
  const button = (text: string, run: () => void): HTMLButtonElement => {
    const b = h('button', { class: 'btn small', type: 'button' }, text);
    b.addEventListener('click', run);
    return b;
  };
  const picked = d.ncOptions.seats !== undefined;
  box.replaceChildren(
    ...rows.map(line),
    ...(lost.length ? [h('p', { class: 'sim-block' }, h('span', {}, '원점의 자리를 몰라 처음 좌표계와 겹쳐 그렸습니다. 옆 자리의 부품과 고정구에 닿는지 알 수 없습니다:'), ...lost.map((r) => h('b', { class: 'seat-name', translate: 'no' }, ` ${r.name}`)))] : []),
    ...off.map((x) => h('p', { class: 'sim-block' }, h('b', {}, mixSpan(driftText(x, u, digits))), ' ', h('span', {}, '깎기와 고정구에 닿는지는 그린 자리로 봅니다.'))),
    ...(!off.length && !blank.length && !lost.length ? [h('p', { class: 'hint' }, '기계의 이동 범위에 넣은 원점끼리의 거리와 같습니다.')] : []),
    ...changed.map((r) => h('p', { class: 'hint' }, h('span', { translate: 'no' }, r.name), ' ', h('span', {}, '파일의 머리에 적힌 값과 다릅니다:'), ' ', h('span', { translate: 'no' }, spotText(r.note!, digits)))),
    h('div', { class: 'share-actions' }, off.length && real ? button('기계에 넣은 원점으로 놓기', () => read(tableOf(rows, real.map((v, k) => v.map((x, a) => x ?? rows[k]!.at[a] ?? null))))) : null, picked ? button(rows.some((r) => r.note) ? '파일에 적힌 값으로' : '모두 비우기', () => read(undefined)) : null),
    h('p', { class: 'hint' }, `처음 좌표계의 원점에서 잰 거리(${u})입니다. 고치면 그 자리에 놓고 다시 그리고, 깎기와 이동 범위도 다시 봅니다. 파일은 바꾸지 않으며, 기계에는 원점을 따로 넣어야 합니다.`),
  );
  return true;
}
