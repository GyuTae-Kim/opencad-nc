/**
 * 397차: 참조를 `findIndex`로 찾고 못 찾으면(`< 0`) 기본 차례로 돌리는 자리 — 396차(MPR EA·EE 요소 번호가 윤곽에 없으면
 * 경고 없이 윤곽 처음·끝으로 그리던 것)와 같은 꼴을 src 전체에서 셌다. src의 `findIndex(` 13곳(572차에 M140 낱말 찾기 하나) 가운데 파일이 가리킨 참조
 * (MPR 윤곽 요소 번호·Heidenhain CALL PGM 이름·Siemens 홈 바닥 요소)를 찾는 넷은 못 찾으면 모두 경고가 뒤따르고,
 * 나머지 여덟은 파일 참조가 아니다(낱말 찾기·셈한 기하·화면 초점·화면이 고른 이름) — 고칠 것 0.
 * 새 `findIndex(` 자리가 생기면 이 표에 들어와 「경고가 뒤따르는가 / 왜 참조가 아닌가」 판단을 받도록 정적 셈으로 굳힌다.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Site = { file: string; call: string; warn?: true; why?: string };
type Src = { path: string; text: string };

/** src의 `findIndex(` 자리 표 — warn = 못 찾으면 AHEAD줄 안에 경고, why = 파일 참조가 아닌 까닭 */
const SITES: readonly Site[] = [
  { file: 'mpr.ts', call: 'c.elements.findIndex((x) => x.index === ea[1])', warn: true },
  { file: 'mpr.ts', call: 'c.elements.findIndex((x) => x.index === ee[1])', warn: true },
  { file: 'heidenhain.ts', call: 'p.findIndex((s, k) => k !== cur && s.names.includes(want))', warn: true },
  { file: 'siemens.ts', call: 'els.findIndex((el) => onBase(el, dg))', warn: true },
  { file: 'heidenhain.ts', call: 'T.findIndex((x) => /^REP/i.test(x))', why: 'REP 낱말 찾기 — 없으면 반복 0(394차가 읽지 못한 값만 알림)' },
  { file: 'heidenhain.ts', call: 'T.findIndex((w) => /^M140$/i.test(w))', why: 'M140 낱말 찾기(572차) — 없으면 블록을 그대로 돌려줌' },
  { file: 'siemens.ts', call: 'rough.findIndex((el) => onBase(el, nb))', why: '셈한 거친 윤곽의 바닥 요소 — 없으면 옆면 한 번에 깎기만 건너뜀' },
  { file: 'mesh.ts', call: 'idx.findIndex((i1, k) => Math.abs(cross(', why: '삼각 나누기의 일직선 꼭짓점 — 기하 셈' },
  { file: 'chain.ts', call: 'progs.findIndex((p) => p.moves.count)', why: '이은 프로그램 가운데 처음 움직이는 것(646차) — 없으면 첫 급속의 줄을 적지 않음' },
  { file: 'craft.ts', call: 'list.findIndex(([x, y]) => inside(stock, x, y) < r - 1e-6)', why: '소재 밖으로 나가는 첫 구멍(646차) — 없으면 모두 안에 있음' },
  { file: 'job.ts', call: 'info.findIndex((x) => x.f.name === main)', why: '화면이 고른 주 프로그램 이름 — 없으면 부르기 셈으로 고름' },
  { file: 'model.ts', call: 'all.findIndex((c) => (DIA_KEY.test(c.before)', why: '공구 주석의 D=·DIA 수 찾기(576차) — 없으면 다른 꼴로 읽음' },
  { file: 'panel-compare.ts', call: 'path.findIndex((p) => p.arc)', why: '판재 견주기 — 앞 줄에서 찾은 호의 자리(577차 — 호가 없으면 부르지 않음)' },
  { file: 'craft.ts', call: 'spots.findIndex(([x, y]) => inside(stock, x, y) < t.root / 2 - 1e-6)', why: '소재 밖으로 나가는 첫 나사(655차) — 없으면 모두 안에 있음' },
  { file: 'craft.ts', call: 'job.parts.findIndex((p) => p.solid)', why: '3D 모형의 황삭이 몇째 가공인가(661차) — 없으면 첫 다듬기를 봄' },
  { file: 'craft.ts', call: 'job.parts.findIndex((p) => p.scan)', why: '황삭이 없을 때 첫 다듬기가 몇째 가공인가(662차) — 그것도 없으면 다른 가공을 막지 않음' },
  { file: 'craft-solid.ts', call: 'm.pts.findIndex((p) => p[0] === out.x && p[1] === out.y)', why: '비스듬히 내려온 자리가 가장자리의 몇째 점인가(661차) — 토막의 끝까지 가므로 늘 있음' },
  { file: 'craft-solid.ts', call: 'away0.findIndex((a, k) => a && !away0[(k + 1) % n])', why: '소재에 닿기 바로 앞의 점(661차) — 없으면 모두 닿거나 모두 닿지 않음' },
  { file: 'craft-solid-check.ts', call: 'offs.d.findIndex((d) => d >= q.rough.r)', why: '가까운 차례로 늘어놓은 이웃 가운데 공구 밖의 첫째(661차) — 없으면 모두 공구 안' },
  { file: 'app/craft-ui.ts', call: 'spec.parts.findIndex((p) => p.solid || p.scan)', why: '3D 모형으로 깎는 첫 가공이 몇째인가(661차, 662차 다듬기) — 없으면 모형의 셈을 부르지 않음' },
  { file: 'craft-line.ts', call: 'c.of.findIndex((w) => !w.near)', why: '고리에서 고른 쪽이 아닌 첫 토막(649차) — 없으면 온 고리가 고른 쪽이라 닫힌 길로 둠' },
  { file: 'craft-draw.ts', call: 'pts.findIndex((p) => p.t <= over)', why: '공구가 닿는 첫 점(648차) — 하나도 없으면 공구가 들어가지 않는 윤곽이라 짓지 않음' },
  { file: 'outline.ts', call: 'got.findIndex((q) => q.c === v.c)', why: '한 선의 두 끝 가운데 가까운 것만 남기기(648차) — 없으면 새로 담음' },
  { file: 'app/compare-ui.ts', call: 'left.findIndex(([lb]) => plain && plainLine(', why: '견주기에서 글이 같은 줄 찾기(576차) — 없으면 까닭 줄이 없음' },
  { file: 'app/compare-panel.ts', call: 'c.places.findIndex((p) => p.type === (side ? ADDED : GONE)', why: '옮긴 가공의 줄을 눌러 연 판에서 그 줄이 든 자리(593차 — 없으면 처음 다른 곳부터)' },
  { file: 'app/compare-set.ts', call: 'list.findIndex((r) => r.b[0] === now)', why: '판·프로그램 여러 개 견주기 — 지금 보는 것의 차례(578차 — 없으면 첫 것부터)' },
  { file: 'app/shape-setup.ts', call: '[0, 1, 2].findIndex((c) => Math.abs(Math.abs(g.m[', why: '목표 모양을 세울 STL의 축(592차) — 축과 나란하지 않으면 알림을 내지 않음' },
  { file: 'app/shape-setup.ts', call: 'dir.findIndex((v) => Math.abs(v) > 1 - 1e-9)', why: '물림이 깎는 방향과 나란한 축(599차) — 없으면 비스듬한 물림이라 견주지 않고 그렇게 말함' },
  { file: 'sim/flip.ts', call: 'KINDS.findIndex((q) => q.more === p.more && q.side === p.side)', why: '자리의 갈래(592차) — 자리는 그 표의 갈래로만 만들어 늘 있음' },
  { file: 'part-name.ts', call: 'l[0]?.slice(0, depth[s]).findIndex((p) => p.some(real)', why: '폴더 이름에서 부품을 말하는 위 폴더 찾기(598차) — 없으면 그 폴더들은 아무것도 가리지 않음' },
  { file: 'part-name.ts', call: '[p.findIndex(real), p.findIndex(firm)]', why: '파일 이름에서 부품의 말과 공정의 말 찾기(598차) — 부품의 말이 없으면 묻지 않음' },
  { file: 'part-name.ts', call: 'const end = p.findIndex(firm);', why: '이름 조각에서 공정의 말 찾기(598차) — 없으면 조각의 모든 말을 봄' },
  { file: 'holes.ts', call: 'twin[0].steps.findIndex((x, i) => nameOf(x) !== names[k]![i])', why: '꼭 하나 다른 묶음에서 그 다른 단계 찾기(626차) — 앞에서 하나 다른 것만 골라 늘 있음' },
  { file: 'join-lathe-words.ts', call: "x.tokens.findIndex((t) => t.c === 'TRANS')", why: '줄에서 TRANS 낱말 찾기(633차) — 없으면 줄을 그대로 돌려줌' },
  { file: 'join-lathe-words.ts', call: 'all.findIndex((i) => SECTION.test(r.L.text(i)))', why: '끝난 뒤의 줄에서 부프로그램의 머리 찾기(633차) — 없으면 모두 주 프로그램의 줄' },
  { file: 'app/panel-late.ts', call: 'hits.findIndex((l) => l > cur)', why: '코드 찾기 다음 맞음 — 끝이면 처음으로 돎' },
  { file: 'app/app.ts', call: '[...this.recentList.children].findIndex((li) => li.contains(document.activeElement))', why: '최근 목록 초점 자리' },
  { file: 'app/app.ts', call: 'this.recentMetas.findIndex(([, e]) => e.id === id)', why: '최근 목록 초점 옮기기' },
  { file: 'app/notices.ts', call: '[...bar.children].findIndex((r) => r.contains(had))', why: '알림 줄 초점 지키기' },
];

/** 경고로 치는 부름 — `w.add(`·`missingProgram(`(다른 파일 프로그램 못 찾음)·Siemens `shapeBad()`(알람 61603 경고) */
const WARN = /\bw\.add\(|\bmissingProgram\(|\bshapeBad\(\)/;
const AHEAD = 4;

const SRC = new URL('../src/', import.meta.url);
function walk(rel: string): string[] {
  return readdirSync(new URL(rel, SRC), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(`${rel}${d.name}/`) : d.name.endsWith('.ts') ? [`${rel}${d.name}`] : [],
  );
}
const read = (path: string): string => readFileSync(new URL(path, SRC), 'utf8');

/** 자리마다 표와 맞춘다 — 표에 없는 자리·경고가 뒤따르지 않는 경고 자리·src에 없는 표 줄 */
function audit(files: readonly Src[], sites: readonly Site[]): { unlisted: string[]; noWarn: string[]; stale: string[] } {
  const seen = new Set<Site>();
  const unlisted: string[] = [];
  const noWarn: string[] = [];
  for (const f of files) {
    const lines = f.text.split('\n');
    lines.forEach((s, i) => {
      if (!s.includes('findIndex(')) return;
      const at = `${f.path}:${i + 1}`;
      const site = sites.find((x) => x.file === f.path && s.includes(x.call));
      if (!site) {
        unlisted.push(`${at} ${s.trim()}`);
        return;
      }
      seen.add(site);
      if (site.warn && !lines.slice(i, i + 1 + AHEAD).some((l) => WARN.test(l))) noWarn.push(at);
    });
  }
  const stale = sites.filter((x) => !seen.has(x)).map((x) => `${x.file} ${x.call}`);
  return { unlisted, noWarn, stale };
}

describe('397차 정적 가드 — 참조를 findIndex로 못 찾으면 경고 없이 기본 차례로 돌리는 자리 0', () => {
  it('src의 findIndex( 서른아홉은 모두 표에 있고(새 자리 0·낡은 표 줄 0), 파일 참조 넷은 못 찾으면 넷째 줄 안에 경고', () => {
    const files = walk('').map((path) => ({ path, text: read(path) }));
    expect(files.map((f) => f.path)).toContain('app/panel.ts');
    expect(audit(files, SITES)).toEqual({ unlisted: [], noWarn: [], stale: [] });
    const count = files.reduce((n, f) => n + f.text.split('\n').filter((s) => s.includes('findIndex(')).length, 0);
    expect(count).toBe(39);
    expect(SITES.filter((x) => x.warn)).toHaveLength(4);
    for (const x of SITES) expect(Boolean(x.warn) !== Boolean(x.why), x.call).toBe(true);
  });

  it('경고로 치는 Siemens shapeBad()는 해석 경고(알람 61603)다', () => {
    expect(read('siemens.ts')).toContain("const shapeBad = (): void => this.w.add(`${C}: 홈 모양이 맞지 않음(알람 61603) — 그리지 않음`, line);");
  });

  it('가드가 396차 고치기 전 꼴(경고 없이 처음으로)과 표에 없는 새 기본 차례 자리를 잡는다', () => {
    const before396 = ['    const i = c.elements.findIndex((x) => x.index === ea[1]);', '    if (i >= 0) i0 = i;', '  }', '  let i1 = c.elements.length - 1;', '  const raw = (eeRaw ?? \'\').trim();'].join('\n');
    const fresh = ['  const k = tools.findIndex((t) => t.number === ref);', '  return k < 0 ? 0 : k;'].join('\n');
    const r = audit(
      [
        { path: 'mpr.ts', text: before396 },
        { path: 'gcode.ts', text: fresh },
      ],
      SITES,
    );
    expect(r.noWarn).toEqual(['mpr.ts:1']);
    expect(r.unlisted).toEqual(['gcode.ts:1 const k = tools.findIndex((t) => t.number === ref);']);
  });
});
