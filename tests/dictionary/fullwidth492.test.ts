/**
 * 492차 — G코드 사전 쪽 찾기 칸의 전각 글자(중국어·일본어 입력기의 전각 모드 꼴, src/dictionary/search.ts).
 *  가) 진짜 쪽(빌드가 채운 한국어 쪽 HTML): 대소문자·전각 코드(Ｇ０１·８３·ＣＹＣＬＥ８１)가 반각 대문자 찾기와 같은 줄·같은 상태 글
 *  나) 짜 만든 작은 쪽: 줄 글의 전각·반각 괄호를 다른 꼴 괄호로 찾아도 그 줄
 *  다) 가드 — 특수 글자(괄호·대괄호·역빗금·별표)는 예외 없이, 상태 글은 보인 줄 수와 맞음
 * node 환경에서 jsdom 문서를 따로 만든다(page.test 꼴). 기다림·가짜 시계 없음.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderGcodePage, type GcodePageData } from '../../tools/gcode-page.mjs';
import { mountSearch } from '../../src/dictionary/search';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const read = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8');
const HTML = renderGcodePage(read('gcode-dictionary/index.html'), JSON.parse(read('site/gcode/codes.json')) as GcodePageData);
const IDEO_SPACE = String.fromCharCode(0x3000);
const NONE = '찾는 코드가 없습니다. 다른 코드나 낱말로 찾아 보세요.';

/** 쪽 하나에 찾기 칸을 켜고, 입력하면 보인 줄 id·상태 글을 돌려준다(상태 칸은 입력 전에 표시 글로 — 찾기가 중간에 던지면 그대로 남아 드러난다) */
function page(html: string): { type: (v: string) => { shown: string[]; status: string } } {
  const doc = new JSDOM(html).window.document as Document;
  mountSearch(doc.getElementById('app')!);
  const input = doc.getElementById('gc-q') as HTMLInputElement;
  const status = doc.getElementById('gc-count')!;
  return {
    type: (v) => {
      status.textContent = '(입력 전)';
      input.value = v;
      input.dispatchEvent(new doc.defaultView!.Event('input'));
      const shown = [...doc.querySelectorAll<HTMLTableRowElement>('.gc-cat tbody tr')].filter((tr) => !tr.hidden).map((tr) => tr.id);
      return { shown, status: status.textContent ?? '' };
    },
  };
}

const ko = page(HTML);

describe('가) 진짜 쪽 — 반각 대문자 찾기와 같은 줄·같은 상태 글', () => {
  const CASES: [string, string, string][] = [
    ['대소문자 — 작은 글자', 'g01', 'G01'],
    ['대소문자 — 섞음', 'cYcLe83', 'CYCLE83'],
    ['전각 대문자', 'Ｇ０１', 'G01'],
    ['전각 작은 글자', 'ｇ８３', 'G83'],
    ['전각 숫자만', '８３', '83'],
    ['전각 지멘스 사이클', 'ＣＹＣＬＥ８１', 'CYCLE81'],
    ['전각 빈칸 낀 전각 코드', `${IDEO_SPACE}Ｇ０２${IDEO_SPACE}`, 'G02'],
  ];
  it.each(CASES)('%s: %s = %s', (_label, other, base) => {
    const want = ko.type(base);
    expect(want.shown.length, '반각 대조가 줄을 찾음').toBeGreaterThan(0);
    expect(want.status).toBe(`찾은 코드 ${want.shown.length}개`);
    expect(ko.type(other)).toEqual(want);
  });
});

describe('나) 짜 만든 작은 쪽 — 줄 글의 괄호를 다른 꼴로 찾아도 그 줄', () => {
  const MINI = `<!doctype html><body><div id="app">
<div id="gc-search" role="search" hidden><input id="gc-q" type="search"><p id="gc-count" role="status"></p></div>
<p id="gc-msg-found" hidden>찾은 코드 {0}개</p><p id="gc-msg-none" hidden>${NONE}</p>
<section class="gc-ctrl" id="ctrl-a"><section class="gc-cat" id="cat-a"><table><tbody>
<tr id="r-zh"><th><code>G83</code></th><td>深孔钻削循环（啄式）</td><td></td></tr>
<tr id="r-ko"><th><code>G73</code></th><td>펙 드릴링 사이클(깊은 구멍)</td><td></td></tr>
</tbody></table></section></section></div></body>`;
  const mini = page(MINI);
  const PAREN: [string, string, string[]][] = [
    ['줄 글 전각 괄호를 반각 괄호로', '(啄', ['r-zh']],
    ['줄 글 전각 괄호를 전각 괄호로(대조)', '（啄', ['r-zh']],
    ['줄 글 반각 괄호를 전각 괄호로', '（깊', ['r-ko']],
    ['줄 글 반각 괄호를 반각 괄호로(대조)', '(깊', ['r-ko']],
  ];
  it.each(PAREN)('%s: %s', (_label, q, ids) => {
    expect(mini.type(q)).toEqual({ shown: ids, status: `찾은 코드 ${ids.length}개` });
  });
});

describe('다) 가드 — 특수 글자', () => {
  const SPECIAL = ['(', '[', '\\', '*', '((', '[[', '\\\\', '**', 'G('];
  it.each(SPECIAL)('%s — 예외 없이 끝까지, 상태 글은 보인 줄 수와 맞음', (q) => {
    const got = ko.type(q);
    expect(got.status).toBe(got.shown.length ? `찾은 코드 ${got.shown.length}개` : NONE);
  });
});
