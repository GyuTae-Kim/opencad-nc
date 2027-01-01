/**
 * 656차: 가공 짓기 상자의 둘째 물림에서, 도면의 숨은선으로 그린 닫힌 윤곽을 모아 보이고 고른 것을 포켓으로 넣는 칸. 어느 면의 선인지와 쓸 수 없는 까닭은 src/back-lines.ts, 가공의 칸은 craft-ui.ts다.
 *
 * - 저절로 넣지 않는다: 숨은선은 구멍의 옆면이나 안에 든 홈일 수도 있다. 깊이는 도면의 평면에 없으므로 사람이 넣는다.
 * - 닫히지 않은 숨은선은 많을 수 있어 까닭마다 여섯까지 적고 나머지는 수만 말한다.
 */
import type { BackLine } from '../back-lines';
import { h } from './dom';
import { formOf } from './form-rows';
import { fmtInt, fmtNum } from './format';

interface BackHost {
  inch(): boolean;
  rows(): readonly BackLine[];
  /** 이미 둘째 물림의 포켓에 든 윤곽인가 */
  used(id: string): boolean;
  /** 고른 윤곽들(차례대로)을 포켓 하나로 */
  add(rows: readonly BackLine[]): void;
}
const SHOWN = 6;
const WHY: Record<NonNullable<BackLine['why']>, string> = {
  touch: '닫히지 않았습니다. 두 끝이 앞면의 윤곽에 닿아 있어, 그 윤곽과 겹친 변은 실선에 가려 그려지지 않은 것으로 보입니다. CAD에서 그 변까지 이어 닫힌 윤곽으로 그리면 고를 수 있습니다.',
  open: '닫히지 않았습니다. 구멍의 옆이나 안에 든 홈의 선일 수 있습니다.',
  cross: '스스로 가로질러 안팎을 정할 수 없습니다.',
  same: '앞면의 윤곽과 똑같이 겹칩니다. 끝까지 뚫린 것인지 양쪽에서 판 것인지 선만으로는 알 수 없습니다. 뒤에서도 팔 것이면 「도면의 포켓」을 더하고 이 번호를 적으십시오.',
  mix: '실선과 이어져 닫힙니다. 어느 면의 것인지 알 수 없습니다. 뒤에서 팔 것이면 「도면의 포켓」을 더하고 이 번호를 적으십시오.',
};
export class BackCard {
  readonly el = h('section', { class: 'cr-card pl-form', role: 'group', 'aria-label': '도면의 숨은선' });
  private readonly picked = new Set<string>();
  constructor(private readonly host: BackHost) {
    this.draw();
  }
  draw(): void {
    const rows = this.host.rows();
    this.el.hidden = !rows.length;
    const kept = this.el.contains(document.activeElement) ? document.activeElement!.getAttribute('data-id') : null;
    const len = (v: number): string => fmtNum(v, this.host.inch() ? 4 : 3);
    const size = (r: BackLine): string => (r.circle ? `⌀${len(r.box[2] - r.box[0])}` : `${len(r.box[2] - r.box[0])} × ${len(r.box[3] - r.box[1])}`);
    const f = formOf(() => {});
    const shut = rows.filter((r) => !r.why);
    for (const id of [...this.picked]) if (!shut.some((r) => r.id === id) || this.host.used(id)) this.picked.delete(id);
    const put = h('button', { class: 'btn small', type: 'button', disabled: !this.picked.size, 'data-id': '+' }, '고른 윤곽을 둘째 물림의 포켓으로');
    put.addEventListener('click', () => {
      const l = shut.filter((r) => this.picked.has(r.id));
      this.picked.clear();
      this.host.add(l);
    });
    const one = (r: BackLine): HTMLElement => {
      const on = this.host.used(r.id);
      const box = f.check(h('span', {}, h('b', { translate: 'no' }, `${fmtInt(r.no)}: ${size(r)}`), ' ', h('span', { translate: 'no' }, `(${r.layer})`)), on || this.picked.has(r.id), (x) => {
        if (x) this.picked.add(r.id);
        else this.picked.delete(r.id);
        put.disabled = !this.picked.size;
      });
      const input = box.querySelector('input')!;
      input.disabled = on;
      input.setAttribute('data-id', r.id);
      return h(
        'li',
        {},
        box,
        ...(on ? [' ', h('span', { class: 'ce-note' }, '이미 둘째 물림의 포켓에 넣었습니다.')] : []),
        ...(r.circle ? [' ', h('span', { class: 'ce-note' }, '원입니다. 드릴로 낼 구멍이면 「도면의 구멍 묶음」을 쓰십시오.')] : []),
        ...(r.isles.length ? [' ', h('span', { class: 'ce-note' }, `안의 숨은선 윤곽 ${fmtInt(r.isles.length)}개는 남길 섬으로 함께 넣습니다.`)] : []),
        ...(r.over.length ? [' ', h('span', { class: 'ce-note' }, `위에서 보아 앞면의 ${r.over.map(fmtInt).join(' · ')}번과 겹칩니다. 두 깊이를 더한 것이 완성 두께보다 얕아야 합니다.`)] : []),
      );
    };
    /** 쓸 수 없는 것: 까닭마다 번호들 */
    const kinds = (Object.keys(WHY) as NonNullable<BackLine['why']>[]).flatMap((k) => ((l) => (l.length ? [[k, l] as const] : []))(rows.filter((r) => r.why === k)));
    const off = kinds.map(([k, l]) => h('li', {}, h('b', { translate: 'no' }, l.slice(0, SHOWN).map((r) => (k === 'touch' ? `${fmtInt(r.no)} (→ ${fmtInt(r.at[0]!)})` : k === 'open' ? `${fmtInt(r.no)} (X${len(r.at[0]!)} Y${len(r.at[1]!)})` : fmtInt(r.no))).join(', ')), ...(l.length > SHOWN ? [' ', h('span', {}, `그 밖에 ${fmtInt(l.length - SHOWN)}곳`)] : []), ': ', h('span', {}, WHY[k])));
    this.el.replaceChildren(
      h('div', { class: 'cr-title' }, h('h4', {}, '도면의 숨은선')),
      h('p', { class: 'ce-note' }, shut.length ? '숨은선으로 그린 닫힌 윤곽은 대개 뒷면의 것입니다. 뒤에서 팔 것을 고르십시오. 저절로 넣지 않습니다. 깊이는 도면을 보고 넣으십시오.' : '숨은선으로 그린 닫힌 윤곽이 없습니다.'),
      ...(shut.length ? [h('ul', { class: 'rs-why' }, ...shut.map(one)), h('div', { class: 'share-actions' }, put)] : []),
      ...(off.length ? [h('p', { class: 'ce-note' }, '고를 수 없는 숨은선(번호와 까닭)'), h('ul', { class: 'rs-why' }, ...off)] : []),
    );
    if (kept) [...this.el.querySelectorAll<HTMLElement>('[data-id]:not(:disabled)')].find((e) => e.getAttribute('data-id') === kept)?.focus({ preventScroll: true });
  }
}
