// @vitest-environment jsdom
/**
 * 650차: 선반 상자의 「도면에서 읽기」 — 단면의 선과 축과 척을 사람이 고르는 것, 읽은 치수가 도면과 같다고 표시해야 짓는 것, 깎지 않는 데와 귀에 남는 살을 말하는 것, 네 언어.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as late from '../../src/app/notices';

vi.mock('../../src/app/core', async (importOriginal) => ({ ...(await importOriginal<object>()), docLate: () => late }));

import { translate } from '../../site/i18n.mjs';
import { startCraft } from '../../src/app/craft-ui';
import { parseForView } from '../../src/app/payload';

class ParseWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage({ id, name, bytes, nc }: { id: number; name: string; bytes: ArrayBuffer; nc: never }): void {
    queueMicrotask(() => this.onmessage?.({ data: { id, type: 'done', result: parseForView(name, new Uint8Array(bytes), nc) } } as never));
  }
  terminate(): void {}
}
const opened: string[] = [];
const box = (): HTMLElement => document.querySelector<HTMLElement>('.ud-box')!;
const field = (label: string, root: HTMLElement = box()): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[aria-label="${label}"], select[aria-label="${label}"]`)!;
const put = (label: string, v: string, root: HTMLElement = box()): void => {
  const el = field(label, root);
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const card = (name: string): HTMLElement => [...box().querySelectorAll<HTMLElement>('.cr-card')].find((c) => c.getAttribute('aria-label') === name)!;
const button = (t: string): HTMLButtonElement => [...box().querySelectorAll('button')].find((b) => b.textContent === t)!;
const body = (): string => box().querySelector('.rs-body')!.textContent!;
const section = (): string => card('도면의 단면').textContent!;
const sure = (): HTMLInputElement => card('도면의 단면').querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const rows = (label: string): string[] => [...box().querySelectorAll(`table[aria-label="${label}"] tbody tr`)].map((r) => [...r.children].map((c) => c.textContent).join('|'));
const left = (root: HTMLElement): string[] => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out: string[] = [];
  while (walk.nextNode()) if (!walk.currentNode.parentElement!.closest('[translate="no"]')) out.push(walk.currentNode.textContent!);
  for (const x of root.querySelectorAll('[aria-label]')) out.push(x.getAttribute('aria-label')!);
  return [...new Set(out.filter((x) => /[가-힣]/.test(x)))].flatMap((x) => ['en', 'de', 'ja', 'zh-CN'].flatMap((l) => (/[가-힣]/.test(translate(x, l, true)) ? [`${l}: ${x}`] : [])));
};
/** 반쪽 단면 하나(척이 왼쪽, 축은 Y0). 앞에서부터: 모따기 1 · 테이퍼 ⌀20 → ⌀26 · 여유 홈 · R5의 오목한 귀 · ⌀36 */
const PTS: [number, number, number?][] = [[0, 0], [60, 0], [60, 9], [59, 10], [40, 13], [38, 13], [38, 12], [35, 12], [35, 13], [30, 13, -Math.tan(Math.PI / 8)], [25, 18], [0, 18]];
const SHAFT = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', 0, 'LWPOLYLINE', 8, 'CUT', 90, PTS.length, 70, 1, ...PTS.flatMap(([x, y, b]) => [10, x, 20, y, ...(b ? [42, b] : [])]), 0, 'ENDSEC', 0, 'EOF'].join('\n');

beforeAll(async () => {
  vi.stubGlobal('Worker', ParseWorker);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  localStorage.clear();
  document.body.innerHTML = '<div id="app"><main></main></div>';
  startCraft({ openBuffer: (_, data) => void opened.push(new TextDecoder().decode(data)) });
  put('기계', 'lathe');
  for (const [k, v] of [['컨트롤러', 'fanuc'], ['소재의 바깥지름', '40'], ['소재의 안지름(봉이면 0)', '0'], ['지금 앞면의 Z', '1'], ['소재의 길이', '110'], ['척이 무는 길이', '40'], ['소재에서 뗄 거리', '1'], ['척의 조에서 뗄 거리', '2'], ['공구를 바꾸는 자리의 지름 X', '80'], ['공구를 바꾸는 자리의 Z', '50'], ['다 깎은 앞면의 Z', '0'], ['모양을 넣는 법', 'sheet']] as const) put(k, v);
  const tool = [['회전수', '1000'], ['이송', '0.2']] as const;
  for (const [kind, name, vals] of [['앞면 깎기', '1번 가공: 앞면 깎기', [['공구 번호', '1'], ['날 끝 반지름', '0.8'], ...tool, ['깎을 앞면 Z', '0'], ['한 번에 깎는 깊이', '1']]], ['바깥 황삭', '2번 가공: 바깥 황삭', [['한 번에 깎는 깊이', '2'], ['정삭으로 남길 살', '0.3']]], ['바깥 정삭', '3번 가공: 바깥 정삭', [['공구 번호', '2'], ['날 끝 반지름', '0.4'], ['한 번에 깎아도 되는 두께', '1']]]] as const) {
    button(kind).click();
    for (const [k, v] of vals) put(k, v, card(name));
  }
});
afterAll(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

it('도면을 열고 고를 것을 모두 골라야 읽고, 읽은 치수가 도면과 같다고 표시해야 짓는다. 그 밖의 값이 바뀌면 표시가 풀린다', async () => {
  expect(body()).toBe('넣지 않은 값이 있어 짓지 않았습니다.도면의 단면: 도면');
  button('도면(DXF) 열기').click();
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const bytes = new TextEncoder().encode(SHAFT);
  Object.defineProperty(input, 'files', { value: [Object.assign(new File([bytes], 'shaft.dxf'), { arrayBuffer: () => Promise.resolve(bytes.slice().buffer) })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(field('바깥으로 읽을 선의 번호').disabled).toBe(false), { interval: 5 });
  expect([body(), rows('도면에서 이은 윤곽'), box().querySelector('.cr-sheet')!.textContent!.includes('작업 원점'), left(box())]).toEqual(['넣지 않은 값이 있어 짓지 않았습니다.도면의 단면: 읽을 선, 척이 있는 쪽, 그린 단면, 축의 자리, 세로 치수', ['1|60 × 18|CUT|가장 바깥'], false, []]);
  for (const [k, v] of [['바깥으로 읽을 선의 번호', '1'], ['척이 있는 쪽', 'left'], ['그린 단면', 'half'], ['축의 자리', 'low'], ['세로 치수', 'dia']] as const) put(k, v);
  // 지름으로 늘여 그렸다고 하면 원호를 읽지 않는다
  expect([section().includes('늘인 원호는 본래의 반지름을 알 수 없어'), body()]).toEqual([true, '도면의 단면을 읽지 못해 짓지 않았습니다.']);
  put('세로 치수', 'rad');
  expect([section().includes('읽은 단면: 가장 굵은 지름 ⌀36, 길이 60(mm)'), section().includes('자리와 깊이(반지름으로): Z-22 ~ Z-25 (1)'), sure().checked, body(), left(box())]).toEqual([true, true, false, '넣지 않은 값이 있어 짓지 않았습니다.도면의 단면: 읽은 치수가 도면과 같다는 표시', []]);
  sure().click();
  await vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), { interval: 5 });
  // 척 쪽을 뒤집으면 지름과 길이는 같아도 모양이 달라 표시가 풀린다
  put('척이 있는 쪽', 'right');
  expect([section().includes('가장 굵은 지름 ⌀36, 길이 60(mm)'), sure().checked, button('새 문서로 열기').disabled]).toEqual([true, false, true]);
  put('척이 있는 쪽', 'left');
  put('축의 자리', 'own');
  put('축이 놓인 도면의 Y', '1');
  // 축의 자리를 잘못 넣으면 지름이 달라지고, 앞의 표시는 쓰지 않는다
  expect([section().includes('축의 양쪽에 선이 있습니다(한쪽은 ⌀34, 다른 쪽은 ⌀2까지)'), button('새 문서로 열기').disabled]).toEqual([true, true]);
  put('축이 놓인 도면의 Y', '-1');
  expect([section().includes('가장 굵은 지름 ⌀38, 길이 60'), sure().checked, button('새 문서로 열기').disabled]).toEqual([true, false, true]);
  put('축의 자리', 'low');
  await vi.waitFor(() => expect(button('새 문서로 열기').disabled).toBe(false), { interval: 5 });
});

it('여유 홈 자리에 바깥 홈을 더해 그 바닥까지 깎으면, 살이 남는다는 말이 없어진다', async () => {
  button('바깥 홈').click();
  for (const [k, v] of [['공구 번호', '3'], ['날 귀의 반지름', '0'], ['날의 폭', '2'], ['회전수', '800'], ['이송', '0.08'], ['척 쪽 벽의 Z', '-25'], ['홈의 폭', '3'], ['홈 바닥의 지름', '25'], ['한 번에 들어가는 깊이', '0']] as const) put(k, v, card('4번 가공: 바깥 홈'));
  const said = (): string => (button('새 문서로 열기').disabled ? '' : [rows('도면의 치수와 다시 읽어 잰 치수')[2]!.split('|').at(-1), body().includes('바깥에 깎지 못하고 남는 데가 있습니다. 자리와 두께(반지름으로): Z-22 ~ Z-25 (1)')].join(' '));
  // 홈의 가운데가 걸린 토막은 도면의 겉이 아니라 홈의 바닥이므로 견주지 않는다
  await vi.waitFor(() => expect(said()).toBe('— true'), { interval: 5 });
  put('홈 바닥의 지름', '24', card('4번 가공: 바깥 홈'));
  await vi.waitFor(() => expect(said()).toBe('— false'), { interval: 5 });
  card('4번 가공: 바깥 홈').querySelector<HTMLButtonElement>('.cr-out')!.click();
  await vi.waitFor(() => expect(said()).toBe('⌀26 true'), { interval: 5 });
});

it('651차: 꼭지각에서 셈한 뒷날의 각은 보이기만 하고 단추로 넣는다. 날의 꼴을 다 넣으면 여유 홈까지 깎고 남는 자리를 말하며, 셈보다 큰 각은 받지 않는다', async () => {
  const [rough, fine] = ['2번 가공: 바깥 황삭', '3번 가공: 바깥 정삭'];
  const shape = (name: string, vals: Record<string, string>): void => Object.entries(vals).forEach(([k, v]) => put(k, v, card(name)));
  const rest = (): string => (button('새 문서로 열기').disabled ? '' : body().split('새 프로그램')[0]!);
  shape(rough, { '앞날의 각': '93', '인서트의 꼭지각': '35' });
  expect([card(rough).textContent!.includes('꼭지각에서 셈한 뒷날의 각은 52도입니다.'), field('뒷날의 각', card(rough)).value, left(box())]).toEqual([true, '', []]);
  [...card(rough).querySelectorAll('button')].find((b) => b.textContent === '이 각으로 넣기')!.click();
  expect([field('뒷날의 각', card(rough)).value, document.activeElement?.getAttribute('aria-label')]).toEqual(['52', '뒷날의 각']);
  // 하나라도 비면 메워 두고, 무엇이 비었는지 말한다
  await vi.waitFor(() => expect(rest()).toContain('2번 가공: 날의 꼴이 비어 있어 들어갔다 나오는 데를 메워 두고 깎았습니다. 빈 칸: 뒷날과 살 사이에 둘 각, 날의 쓸 수 있는 길이'), { interval: 5 });
  shape(rough, { '뒷날과 살 사이에 둘 각': '3', '날의 쓸 수 있는 길이': '16' });
  shape(fine, { '앞날의 각': '93', '뒷날의 각': '52', '뒷날과 살 사이에 둘 각': '3', '날의 쓸 수 있는 길이': '16' });
  // 깊이 1의 벽에서 49도로 내려가며 0.869만큼 살이 남는다
  await vi.waitFor(() => expect(rest()).toContain('자리와 두께(반지름으로): Z-22 ~ Z-22.869 (1)'), { interval: 5 });
  expect([rest().includes('날의 꼴이 비어'), body().includes('두 변과 홀더가 그때 남은 살에 닿지 않는지 다시 읽어 봤습니다.'), rows('도면의 치수와 다시 읽어 잰 치수').filter((r) => r.includes('도면보다 높게 남긴 데')).length, left(box())]).toEqual([false, true, 1, []]);
  shape(fine, { '인서트의 꼭지각': '55' });
  expect([body(), button('새 문서로 열기').disabled, left(box())]).toEqual(['이 값으로는 짓지 않습니다.3번 가공: 뒷날의 각(52도)이 앞날의 각과 인서트의 꼭지각에서 셈한 것(32도)보다 큽니다. 그대로 지으면 날의 등이 살에 닿습니다.', true, []]);
  for (const name of [rough, fine]) shape(name, { '인서트의 꼭지각': '', '앞날의 각': '', '뒷날의 각': '', '뒷날과 살 사이에 둘 각': '', '날의 쓸 수 있는 길이': '' });
  await vi.waitFor(() => expect(rest()).toContain('Z-22 ~ Z-25 (1)'), { interval: 5 });
});

it('지은 글을 다시 읽어 잰 지름을 도면의 것과 나란히 보이고, 귀에 더 남는 살과 깎지 않은 데를 말하고, 그 글을 연다', () => {
  expect(rows('도면의 치수와 다시 읽어 잰 치수')).toEqual(['바깥 모양|테이퍼|Z0 ~ Z-1|⌀18.2 → ⌀19.8|⌀18.201 → ⌀19.801', '바깥 모양|테이퍼|Z-1 ~ Z-20|⌀20.6 → ⌀25.4|⌀20.6 → ⌀25.4', '바깥 모양|곧은 데|Z-20 ~ Z-30|⌀26|⌀26', '바깥 모양|원호|Z-30 ~ Z-35|⌀26.05 → ⌀31.641|⌀26.051 → ⌀31.643', '바깥 모양|곧은 데|Z-35 ~ Z-60|⌀36|⌀36']);
  expect([body().includes('바깥의 오목한 귀에서 날 끝의 반지름이 들어가지 못해 더 남는 살(두께): Z-60 ⌀36 (0.166)'), body().includes('2번 가공: 날의 꼴이 비어 있어 들어갔다 나오는 데를 메워 두고 깎았습니다. 빈 칸: 앞날의 각, 뒷날의 각, 뒷날과 살 사이에 둘 각, 날의 쓸 수 있는 길이'), left(box())]).toEqual([true, true, []]);
  button('새 문서로 열기').click();
  expect([opened.length, opened[0]!.match(/^G2 X\S+ Z\S+ I\S+ K\S+/gm)]).toEqual([1, ['G2 X34.4 Z-34.7 I3.9 K0.', 'G2 X35.2 Z-35. I4.6 K0.']]);
});
