/**
 * 377차: 판재 가공 이름의 깊이 0 꼴(PGI depth="0" — 376차가 README 남은 일에 남긴 것, 리드가 정함).
 * - src/wangs.ts depthText는 깊이가 0이면 ''를 돌려줘, 직선 경로(line isSaw="0")·라우팅(열린 path)의 이름이 「직선 경로」·「직선 경로 Ø8」·「라우팅」·「라우팅 Ø8」
 *   + 면 꼬리(FACE_SUFFIX)가 된다. 깊이 있는 틀(「… 깊이 {0}」·「… Ø{0} × {1}」)이 맞지 않고 통째 열쇠도 없어(윗면 「라우팅」 하나만 있었음)
 *   영어·독일어 화면(정보 탭 가공 표 칸 — 이름 통째·고른 것/상태 막대·키 붙잡기 「가공 N · 이름」 mix·꺼진 가공 「 · 꺼짐」)에 통째 한국어로 나왔다.
 *   셈(README 개발 377차 문단): 꼴 넷 × 면 여섯 − 1 = 이름 23 × 길 셋 × en·de = 글 138. 다른 꼴(구멍·톱 홈 둘·포켓·원형 포켓·포켓 경로·원형 경로)은
 *   깊이 0이어도 「× 0」이 남아 있는 틀이 맞는다(0).
 * - 고침: 네 사전에 통째 열쇠 23(값 = 그 꼴의 깊이 있는 값 「… Ø{0} × {1}」에서 깊이 몫을 뺀 것 + 그 언어의 면 꼬리 — 376차 꼴).
 *   해석기 글은 작업자 스레드에서 지어 화면 언어를 몰라 uiText로 옮길 수 없다 — 이 길의 번역은 번역층의 통째 열쇠. 한국어 화면·src는 그대로(사전만).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePgi } from '../src/index';
import { translate } from '../site/i18n.mjs';

const HANGUL = /[가-힣]/;
const LANGS = ['en', 'de', 'ja', 'zh-CN'] as const;
const dict = (lang: string): Record<string, string> => JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url), 'utf8'));

/** PGI 방향(src/wangs.ts PGI_FACES) · 그 면의 이름 꼬리(FACE_SUFFIX) · 그 면 위 두 점 */
const FACES = [
  ['z-', '', [20, 20, 0], [200, 20, 0]],
  ['z+', ' (아랫면)', [20, 20, 0], [200, 20, 0]],
  ['x+', ' (왼쪽면)', [0, 50, 9], [0, 300, 9]],
  ['x-', ' (오른쪽면)', [600, 50, 9], [600, 300, 9]],
  ['y+', ' (앞면)', [50, 0, 9], [300, 0, 9]],
  ['y-', ' (뒷면)', [50, 400, 9], [300, 400, 9]],
] as const;
const at = (p: readonly number[], k: string): string => `${k}X="${p[0]}" ${k}Y="${p[1]}" ${k}Z="${p[2]}"`;
const vertex = (p: readonly number[]): string => `<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}" bulge="0"/>`;
/** 면마다 깊이 0 넷: 공구 폭 없는·있는 직선 경로, 공구 폭 없는·있는 열린 라우팅 경로 */
const PGI = `<?xml version="1.0" encoding="utf-8"?>
<pgi>
 <panel length="600" width="400" thickness="18" name="depth zero" quantity="1">
${FACES.map(([dir, , s, e]) =>
  [
    `  <line ${at(s, 'start')} ${at(e, 'end')} width="0" depth="0" direction="${dir}" isSaw="0" enable="1"/>`,
    `  <line ${at(s, 'start')} ${at(e, 'end')} width="8" depth="0" direction="${dir}" isSaw="0" enable="1"/>`,
    `  <path direction="${dir}" width="0" depth="0" close="0" enable="1">${vertex(s)}${vertex(e)}</path>`,
    `  <path direction="${dir}" width="8" depth="0" close="0" enable="1">${vertex(s)}${vertex(e)}</path>`,
  ].join('\n'),
).join('\n')}
 </panel>
</pgi>`;
const FORMS = ['직선 경로', '직선 경로 Ø8', '라우팅', '라우팅 Ø8'] as const;
const LABELS = FACES.flatMap(([, suffix]) => FORMS.map((f) => f + suffix));
/** 판재 가공 이름이 닿는 길(376차 tablename376 ops와 같음): 가공 표 칸(이름 통째)·고른 것/상태 막대·키 붙잡기(「가공 N · 이름」 mix — 글 통째)·꺼진 가공 */
const paths = (label: string): string[] => [label, `가공 3 · ${label}`, `가공 3 · ${label} · 꺼짐`];
const SIDES = [' (뒷면)', ' (아랫면)', ' (앞면)', ' (오른쪽면)', ' (왼쪽면)'] as const;

describe('판재 가공 이름 깊이 0 꼴의 번역(377차)', () => {
  it('실제 해석: 깊이 0 직선 경로·라우팅은 면 여섯에서 「직선 경로」·「직선 경로 Ø8」·「라우팅」·「라우팅 Ø8」 + 면 꼬리(24 이름)', () => {
    const p = parsePgi(PGI, { name: 'depth0.pgi' });
    expect(p.operations.map((o) => o.label)).toEqual(LABELS);
  });

  it('실제 길: 24 이름 × 길 셋을 네 언어로 옮겨 한글 0 — 고치기 전 en·de 138(윗면 「라우팅」만 있는 열쇠), 깊이 있는 꼴은 그대로', () => {
    const left: string[] = [];
    for (const label of LABELS)
      for (const text of paths(label))
        for (const l of LANGS) {
          const out = translate(text, l);
          if (HANGUL.test(out)) left.push(`${l} ${JSON.stringify(text)} → ${JSON.stringify(out)}`);
        }
    expect(left, `한글이 남은 글 ${left.length}\n${left.join('\n')}`).toEqual([]);
    expect(translate('직선 경로 Ø8 (왼쪽면)', 'en')).toBe('Straight path Ø8 (left side)');
    expect(translate('라우팅 (뒷면)', 'de')).toBe('Fräsen (Rückseite)');
    expect(translate('가공 3 · 직선 경로', 'en')).toBe('Operation 3 · Straight path');
    // 새 짧은 틀(「라우팅 Ø{0}」)이 깊이 있는 이름을 가로채지 않는다(틀은 글자 몫이 긴 것부터 맞춤)
    expect(translate('라우팅 Ø8 × 6 (왼쪽면)', 'en')).toBe('Routing Ø8 × 6 (left side)');
    expect(translate('직선 경로 Ø8 × 6', 'de')).toBe('Gerade Bahn Ø8 × 6');
  });

  it('통째 열쇠 23: 네 사전 값은 깊이 있는 값 「… Ø{0} × {1}」에서 깊이 몫을 뺀 것 + 그 언어 면 꼬리(「… Ø{0} × {1} (…면)」 값의 꼬리)', () => {
    const keys = ['직선 경로', '직선 경로 Ø{0}', '라우팅', '라우팅 Ø{0}'].flatMap((b) => [b, ...SIDES.map((s) => b + s)]).filter((k) => k !== '라우팅');
    expect(keys).toHaveLength(23);
    const left: string[] = [];
    for (const l of LANGS) {
      const d = dict(l);
      for (const name of ['직선 경로', '라우팅']) {
        const full = d[`${name} Ø{0} × {1}`]!;
        expect(full.endsWith(' Ø{0} × {1}')).toBe(true);
        const forms: [string, string][] = [
          [name, full.slice(0, -' Ø{0} × {1}'.length)],
          [`${name} Ø{0}`, full.slice(0, -' × {1}'.length)],
        ];
        for (const [base, value] of forms)
          for (const side of ['', ...SIDES]) {
            const tail = side ? d[`${name} Ø{0} × {1}${side}`]!.slice(full.length) : '';
            if (d[base + side] !== value + tail) left.push(`${l} ${base}${side}: ${JSON.stringify(d[base + side])} (기대 ${JSON.stringify(value + tail)})`);
          }
      }
    }
    expect(left, `${left.length}\n${left.join('\n')}`).toEqual([]);
  });
});
