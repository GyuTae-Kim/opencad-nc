/**
 * 493차 — G코드 사전 쪽 찾기 결과 수 알림(src/dictionary/search.ts 상태 칸 #gc-count — role="status" aria-live="polite").
 *  가) 찾는 글을 바꿔도 상태 글이 같으면(대소문자·뒤 빈칸·같은 글 다시 넣기·없음 글 거듭) 상태 칸을 다시 쓰지 않는다 —
 *      다시 쓰면 글 마디가 갈려 화면 읽기 프로그램이 같은 결과 수·없음 글을 또 읽을 수 있다(알림 겹침)
 *  나) 대조 — 결과가 바뀌거나 빈 글로 돌아가면 한 번 쓰고, 빈 글에서 빈 글은 쓰지 않는다; 상태 글은 늘 보인 줄 수와 맞음
 *  다) 가드 — 상태 칸은 role status·aria-live polite
 * node 환경에서 jsdom 문서를 따로 만든다(page.test·fullwidth492 꼴). 기다림·가짜 시계 없음 — 바뀜 기록은 takeRecords()로 바로 센다.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { renderGcodePage, type GcodePageData } from '../../tools/gcode-page.mjs';
import { mountSearch } from '../../src/dictionary/search';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const read = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8');
const HTML = renderGcodePage(read('gcode-dictionary/index.html'), JSON.parse(read('site/gcode/codes.json')) as GcodePageData);
const NONE = '찾는 코드가 없습니다. 다른 코드나 낱말로 찾아 보세요.';

const doc = new JSDOM(HTML).window.document as Document;
mountSearch(doc.getElementById('app')!);
const input = doc.getElementById('gc-q') as HTMLInputElement;
const status = doc.getElementById('gc-count')!;
const watch = new doc.defaultView!.MutationObserver(() => {});
watch.observe(status, { childList: true, characterData: true, subtree: true });
afterAll(() => watch.disconnect());

const type = (v: string): void => {
  input.value = v;
  input.dispatchEvent(new doc.defaultView!.Event('input'));
};
/** 지금 보이는 줄 수로 셈한 상태 글 */
const expected = (q: string): string => {
  if (!q.trim()) return '';
  const n = [...doc.querySelectorAll<HTMLTableRowElement>('.gc-cat tbody tr')].filter((tr) => !tr.hidden).length;
  return n ? `찾은 코드 ${n}개` : NONE;
};
/** 앞 글을 넣고 기록을 비운 뒤 뒤 글을 넣어, 앞·뒤 상태 글과 상태 칸 바뀜 기록 수를 돌려준다 */
const step = (from: string, to: string): { before: string; writes: number; text: string; want: string } => {
  type(from);
  const before = status.textContent ?? '';
  watch.takeRecords();
  type(to);
  return { before, writes: watch.takeRecords().length, text: status.textContent ?? '', want: expected(to) };
};

describe('가) 상태 글이 같으면 상태 칸을 다시 쓰지 않는다', () => {
  const CASES: [string, string, string][] = [
    ['대소문자만 다름', 'G83', 'g83'],
    ['뒤 빈칸', 'G83', 'G83 '],
    ['같은 글 다시 넣기', 'G83', 'G83'],
    ['없음 글 거듭', 'zzzz', 'zzzzz'],
  ];
  it.each(CASES)('%s(%s → %s): 바뀜 기록 0, 상태 글 그대로', (_, from, to) => {
    const r = step(from, to);
    expect(r.text).toBe(r.want);
    expect(r.text).toBe(r.before);
    expect(r.writes).toBe(0);
  });
});

describe('나) 대조 — 결과가 바뀌거나 빈 글로 돌아가면 한 번, 빈 글에서 빈 글은 0', () => {
  const CASES: [string, string, string, number][] = [
    ['결과 바뀜', 'G8', 'G83', 1],
    ['결과에서 없음으로', 'G83', 'zzzz', 1],
    ['빈 글로 돌아감', 'G83', '', 1],
    ['빈 글에서 빈 글', '', '', 0],
    ['빈 글에서 빈칸만', '', '   ', 0],
  ];
  it.each(CASES)('%s(%s → %s): 바뀜 기록 %i', (_, from, to, writes) => {
    const r = step(from, to);
    expect(r.text).toBe(r.want);
    expect(r.writes).toBe(writes);
  });
});

describe('다) 가드 — 상태 칸', () => {
  it('role status·aria-live polite, 찾기 칸을 켠 뒤 보임', () => {
    expect([status.getAttribute('role'), status.getAttribute('aria-live')]).toEqual(['status', 'polite']);
    expect(doc.getElementById('gc-search')!.hidden).toBe(false);
  });
});
