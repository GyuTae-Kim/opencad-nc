import { describe, expect, it } from 'vitest';
import { parsePgi } from '../src/index';
import { translate } from '../site/i18n.mjs';

// 450차: PGI 판 외곽선 꼭짓점(<outlines><outline x y bulge/>)의 값을 읽지 못하면 그 꼭짓점이 경고 없이 빠지거나(판 윤곽이 바뀜)
// 둥근 변이 경고 없이 곧은 변(bulge 0)이 되었다(판재 값 한도 넘음만 380차부터 알림). 449차 KDT XML 외곽선과 같은 원문 틀로
// 그 꼭짓점 줄에 알림만 더하고 그림은 그대로 둔다. bulge가 없거나 빈 꼭짓점은 지금처럼 말없이 곧은 변이다.

type V = [x: string | undefined, y: string | undefined, bulge?: string];

/** 노치 판 600 × 400 × 18(오른쪽 앞 100 × 100을 따냄) — 둘째 꼭짓점에서 시작하는 변이 원호(bulge 0.5) */
const NOTCH: V[] = [['0', '400'], ['600', '400', '0.5'], ['600', '100'], ['500', '100'], ['500', '0'], ['0', '0']];

const attr = (k: string, v: string | undefined): string => (v === undefined ? '' : ` ${k}="${v}"`);
/** 꼭짓점마다 한 줄(k번째 꼭짓점 = k + 5번 줄) */
const pgi = (verts: V[]): string =>
  [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<pgi>',
    ' <panel length="600" width="400" thickness="18" name="p" quantity="1">',
    '  <outlines>',
    ...verts.map(([x, y, b]) => `   <outline${attr('x', x)}${attr('y', y)}${attr('bulge', b)}/>`),
    '  </outlines>',
    ' </panel>',
    '</pgi>',
  ].join('\n');

const edit = (k: number, v: V): V[] => NOTCH.map((o, i) => (i === k ? v : o));
const outlineWarnings = (warnings: readonly string[] | undefined): string[] => (warnings ?? []).filter((s) => s.includes('외곽선') || s.includes('<outline>'));
/** 판 외곽 닫힌 점열(첫 점을 끝에 한 번 더) — [x, y, 그 점에서 끝나는 변이 원호인지] */
const shape = (verts: V[]): { pts: (number | boolean)[][]; warns: string[] } => {
  const p = parsePgi(pgi(verts));
  return { pts: (p.workpiece!.outline ?? []).map((q) => [q.x, q.y, !!q.arc]), warns: outlineWarnings(p.warnings) };
};

/** 여섯 꼭짓점 모두 읽었을 때 — (600, 400) → (600, 100) 변이 원호 */
const FULL = [
  [0, 400, false],
  [600, 400, false],
  [600, 100, true],
  [500, 100, false],
  [500, 0, false],
  [0, 0, false],
  [0, 400, false],
];
const STRAIGHT = FULL.map((q, i) => (i === 2 ? [600, 100, false] : q));

describe('PGI 외곽선 꼭짓점을 읽지 못하면 알림(450차)', () => {
  it('대조: 여섯 꼭짓점·원호 하나를 그대로 읽고, 식(L-100)도 읽으며 외곽선 알림 0', () => {
    expect(shape(NOTCH)).toEqual({ pts: FULL, warns: [] });
    expect(shape(edit(3, ['L-100', '100']))).toEqual({ pts: FULL, warns: [] });
  });

  it('수가 아닌 x: 그 꼭짓점은 지금처럼 빠지고(노치 모서리 하나가 사라짐) 그 줄에 알림', () => {
    expect(shape(edit(3, ['abc', '100']))).toEqual({
      pts: FULL.filter((_, i) => i !== 3),
      warns: ["8번 줄: PGI: 외곽선 꼭짓점의 x 값('abc')을 숫자로 읽을 수 없어 그 꼭짓점을 뺌"],
    });
  });

  it('빈 y·y 없음: 그 꼭짓점은 지금처럼 빠지고 「값이 없어」 알림', () => {
    for (const y of ['', undefined]) {
      expect(shape(edit(4, ['500', y])), String(y)).toEqual({
        pts: FULL.filter((_, i) => i !== 4),
        warns: ['9번 줄: PGI: 외곽선 꼭짓점의 y 값이 없어 그 꼭짓점을 뺌'],
      });
    }
  });

  it('수가 아닌 bulge: 그 변은 지금처럼 곧은 변(0)이고 그 줄에 알림, 꼭짓점이 빠지면 bulge 알림은 겹쳐 내지 않음', () => {
    expect(shape(edit(1, ['600', '400', 'x']))).toEqual({
      pts: STRAIGHT,
      warns: ["6번 줄: PGI: 외곽선 꼭짓점의 bulge 값('x')을 숫자로 읽을 수 없어 곧은 변으로 봄"],
    });
    expect(shape(edit(3, ['abc', '100', 'x'])).warns).toEqual(["8번 줄: PGI: 외곽선 꼭짓점의 x 값('abc')을 숫자로 읽을 수 없어 그 꼭짓점을 뺌"]);
  });

  it('bulge가 없거나 비면 말없이 곧은 변', () => {
    expect(shape(edit(1, ['600', '400']))).toEqual({ pts: STRAIGHT, warns: [] });
    expect(shape(edit(1, ['600', '400', '']))).toEqual({ pts: STRAIGHT, warns: [] });
  });

  it('판재 값 한도를 넘는 x: 그 꼭짓점이 빠지고 380차 한도 원문 알림 하나만(새 알림과 겹치지 않음)', () => {
    const { pts, warns } = shape(edit(3, ['1e99', '100']));
    expect(pts).toEqual(FULL.filter((_, i) => i !== 3));
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatch(/^8번 줄: <outline> x 식 "1e99"을 계산할 수 없음 — /);
  });

  it('다른 언어: 새 알림 셋이 한국어 없이(「N번 줄: 」 머리는 앱이 따로 옮김)', () => {
    const warns = [...shape(edit(3, ['abc', '100'])).warns, ...shape(edit(4, ['500', ''])).warns, ...shape(edit(1, ['600', '400', 'x'])).warns];
    const lines = warns.map((t) => t.replace(/^\d+번 줄: /, ''));
    expect(lines).toHaveLength(3);
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) for (const t of lines) expect(translate(t, lang), `${lang}: ${t}`).not.toMatch(/[가-힣]/);
    expect(translate(lines[0]!, 'en')).toBe("PGI: outline vertex skipped because its x value ('abc') is not a number");
    expect(translate(lines[2]!, 'zh-CN')).toBe("PGI：外形顶点的 bulge 值（'x'）无法读作数字，按直边处理");
  });
});
