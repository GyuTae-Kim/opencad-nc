import { describe, expect, it } from 'vitest';
import { parseKdtXml } from '../src/index';
import { translate } from '../site/i18n.mjs';

// 449차: KDT XML 외곽선 꼭짓점(<PanelOutline><Vertex><X1/><Y1/><Bulge/></Vertex>)의 값을 읽지 못하면 그 꼭짓점이 경고 없이 빠지거나
// (판 윤곽이 바뀜) 둥근 변이 경고 없이 곧은 변(Bulge 0)이 되었다. 그림은 그대로 두고(빠진 꼭짓점을 메우거나 못 읽은 Bulge를 달리 볼
// 규격 근거가 없음) 그 꼭짓점 줄에 알림만 더한다. Bulge가 없거나 빈 꼭짓점은 지금처럼 말없이 곧은 변이다.

type V = [x: string, y: string, bulge?: string];

/** 노치 판 600 × 400 × 18(오른쪽 앞 100 × 100을 따냄) — 둘째 꼭짓점에서 시작하는 변이 원호(Bulge 0.5) */
const NOTCH: V[] = [['0', '400'], ['600', '400', '0.5'], ['600', '100'], ['500', '100'], ['500', '0'], ['0', '0']];

/** 꼭짓점마다 한 줄(k번째 꼭짓점 = k + 3번 줄) */
const xml = (verts: V[]): string =>
  [
    '<KDTPanelFormat><PANEL><PanelLength>600</PanelLength><PanelWidth>400</PanelWidth><PanelThickness>18</PanelThickness>',
    '<PanelOutline>',
    ...verts.map(([x, y, b]) => `<Vertex><X1>${x}</X1><Y1>${y}</Y1>${b === undefined ? '' : `<Bulge>${b}</Bulge>`}</Vertex>`),
    '</PanelOutline></PANEL></KDTPanelFormat>',
  ].join('\n');

const edit = (k: number, v: V): V[] => NOTCH.map((o, i) => (i === k ? v : o));
const outlineWarnings = (warnings: readonly string[] | undefined): string[] => (warnings ?? []).filter((s) => s.includes('외곽선') || s.includes('<Vertex>'));
/** 판 외곽 닫힌 점열(첫 점을 끝에 한 번 더) — [x, y, 그 점에서 끝나는 변이 원호인지] */
const shape = (verts: V[]): { pts: (number | boolean)[][]; warns: string[] } => {
  const p = parseKdtXml(xml(verts));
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

describe('KDT XML 외곽선 꼭짓점을 읽지 못하면 알림(449차)', () => {
  it('대조: 여섯 꼭짓점·원호 하나를 그대로 읽고, 식(L-100)도 읽으며 외곽선 알림 0', () => {
    expect(shape(NOTCH)).toEqual({ pts: FULL, warns: [] });
    expect(shape(edit(3, ['L-100', '100']))).toEqual({ pts: FULL, warns: [] });
  });

  it('수가 아닌 X1: 그 꼭짓점은 지금처럼 빠지고(노치 모서리 하나가 사라짐) 그 줄에 알림', () => {
    expect(shape(edit(3, ['abc', '100']))).toEqual({
      pts: FULL.filter((_, i) => i !== 3),
      warns: ["6번 줄: XML: 외곽선 꼭짓점의 X1 값('abc')을 숫자로 읽을 수 없어 그 꼭짓점을 뺌"],
    });
  });

  it('빈 Y1: 그 꼭짓점은 지금처럼 빠지고 「값이 없어」 알림', () => {
    expect(shape(edit(4, ['500', '']))).toEqual({
      pts: FULL.filter((_, i) => i !== 4),
      warns: ['7번 줄: XML: 외곽선 꼭짓점의 Y1 값이 없어 그 꼭짓점을 뺌'],
    });
  });

  it('수가 아닌 Bulge: 그 변은 지금처럼 곧은 변(0)이고 그 줄에 알림, 꼭짓점이 빠지면 Bulge 알림은 겹쳐 내지 않음', () => {
    expect(shape(edit(1, ['600', '400', 'x']))).toEqual({
      pts: STRAIGHT,
      warns: ["4번 줄: XML: 외곽선 꼭짓점의 Bulge 값('x')을 숫자로 읽을 수 없어 곧은 변으로 봄"],
    });
    expect(shape(edit(3, ['abc', '100', 'x'])).warns).toEqual(["6번 줄: XML: 외곽선 꼭짓점의 X1 값('abc')을 숫자로 읽을 수 없어 그 꼭짓점을 뺌"]);
  });

  it('Bulge가 없거나 비면 말없이 곧은 변(앱 시험 표본 꼴)', () => {
    expect(shape(edit(1, ['600', '400']))).toEqual({ pts: STRAIGHT, warns: [] });
    expect(shape(edit(1, ['600', '400', '']))).toEqual({ pts: STRAIGHT, warns: [] });
  });

  it('판재 값 한도를 넘는 X1: 그 꼭짓점이 빠지고 PGI 외곽선(380차)과 같은 한도 원문으로 알림', () => {
    const { pts, warns } = shape(edit(3, ['1e99', '100']));
    expect(pts).toEqual(FULL.filter((_, i) => i !== 3));
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatch(/^6번 줄: <Vertex> X1 식 "1e99"을 계산할 수 없음 — /);
  });

  it('다른 언어: 새 알림 셋이 한국어 없이(「N번 줄: 」 머리는 앱이 따로 옮김)', () => {
    const warns = [...shape(edit(3, ['abc', '100'])).warns, ...shape(edit(4, ['500', ''])).warns, ...shape(edit(1, ['600', '400', 'x'])).warns];
    const lines = warns.map((t) => t.replace(/^\d+번 줄: /, ''));
    expect(lines).toHaveLength(3);
    for (const lang of ['en', 'ja', 'zh-CN', 'de']) for (const t of lines) expect(translate(t, lang), `${lang}: ${t}`).not.toMatch(/[가-힣]/);
    expect(translate(lines[0]!, 'en')).toBe("XML: outline vertex skipped because its X1 value ('abc') is not a number");
    expect(translate(lines[2]!, 'zh-CN')).toBe("XML：外形顶点的 Bulge 值（'x'）无法读作数字，按直边处理");
  });
});
