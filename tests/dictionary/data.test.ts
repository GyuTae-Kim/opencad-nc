/**
 * G코드 사전(gcode-dictionary/)의 자료 site/gcode/codes.json(손으로 쓴 설명)·demos.json(재생 예제)과 해석기 지원 여부.
 *  가) 지원 여부 — 자료 갱신 모드에서만(npm run check:gcode-dictionary = 이 파일만 vitest --mode gcode-dictionary): 실린 코드마다
 *      tests/dictionary/checks.ts의 확인 프로그램(없으면 그 코드의 재생 예제)을 앱과 같은 해석 길(app/payload.ts parseForView — 워커와 같다)로 읽어
 *      ① 경고가 덧붙임에 적은 뷰어 알림(warns)과 같고(그 밖의 경고 0) ② 그 코드가 한 일이 결과에 보이며(seen) ③ 프로그램에 그 코드가 들어 있다.
 *      재생 예제는 모두 경고 없이 그려진다(알림 띠는 Siemens 판별 dialect만).
 *      평소 실행(npm test·CI)에서는 돌리지 않는다 — 리드의 차수 PR이 해석기를 바꿀 때 사전 자료 때문에 그 PR이 막히지 않게. 사전 자료나 해석기의
 *      지원 범위를 고칠 때 이 모드로 다시 본다.
 *  나) 자료 꼴(늘): id 겹침 없음·앞붙이(Heidenhain hh-·Siemens sie-·ISO는 코드 그대로)·필수 글, 요약 표·예제 참조가 자료에 있고 모든 예제가 쓰이며 수가 맞고,
 *      모든 코드에 확인 줄이 있고 확인 표에 남는 id가 없다.
 *  다) 재생 허용 목록(늘): demoProgram은 자료의 열쇠만(내장 이름·대문자·다른 꼴은 null), 예제 id는 주소 꼴(parseStartParams)을 지나고 형식(demoFormat)이 문서 이름 확장자와 같다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { demoFormat, parseStartParams } from '../../src/app/format';
import { parseForView } from '../../src/app/payload';
import type { ParseResult } from '../../src/app/protocol';
import { demoProgram } from '../../src/view/demos';
import { allCodes, type GcodeEntry, type GcodePageData } from '../../tools/gcode-page.mjs';
import { CHECKS } from './checks';

const read = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8');
const DATA: GcodePageData = JSON.parse(read('site/gcode/codes.json'));
const DEMOS: Record<string, { name: string; lines: string[] }> = JSON.parse(read('site/gcode/demos.json'));
const CODES = allCodes(DATA);
const PAGE = 'https://gyutae-kim.github.io/opencad-nc/';

/** 자료 갱신 모드(npm run check:gcode-dictionary)인가 — 이때만 해석기로 지원 여부를 엄격히 본다 */
const STRICT = import.meta.env.MODE === 'gcode-dictionary';

const ext = (id: string): string => demoFormat(id);
/** 앱과 같은 길로 읽기(빈 열기 옵션 — 고르지 않은 방언·선반은 글로 판별) */
const parse = (name: string, text: string): ParseResult => parseForView(name, new TextEncoder().encode(text), {});
/** 확인 프로그램과 그 문서 이름 */
function program(c: GcodeEntry): { name: string; text: string } | null {
  const own = CHECKS[c.id]?.program;
  if (own) return { name: `check-${c.id.toLowerCase()}.${ext(c.id)}`, text: own };
  const d = c.demo ? demoProgram(c.demo) : null;
  return d ? { name: d.name, text: d.text } : null;
}

/** seen 낱말 하나를 해석 결과에서 본다(성립하지 않으면 까닭 글) */
function seen(word: string, r: ParseResult, text: string): string | null {
  const nc = r.nc;
  if (!nc) return `${word}: G-code·Heidenhain 결과가 아님(${r.kind})`;
  const m = nc.moves;
  const idx = [...Array(m.count).keys()];
  const end = (i: number): number[] => [m.points[3 * (i + 1)]!, m.points[3 * (i + 1) + 1]!, m.points[3 * (i + 1) + 2]!];
  const lines = text.split('\n');
  const at = (t: string): number => lines.findIndex((l) => l.includes(t));
  const firstFrom = (t: string): number => {
    const l = at(t);
    return l < 0 ? -1 : idx.find((i) => m.line[i]! >= l) ?? -1;
  };
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-3;
  const [head, arg] = word.split(/=|>=|@/, 2) as [string, string | undefined];
  const ok = ((): boolean => {
    switch (true) {
      case word === 'rapid' || word === 'feed' || word === 'arc' || word === 'drill':
        return idx.some((i) => m.kind[i] === ['rapid', 'feed', 'arc', 'drill'].indexOf(word));
      case word === 'cw':
        return Array.from(nc.arcs.sweep).some((s) => s < 0);
      case word === 'ccw':
        return Array.from(nc.arcs.sweep).some((s) => s > 0);
      case word === 'inc':
        return idx.some((i) => (m.modal[i]! & 4) !== 0);
      case word === 'stock':
        return !!nc.stock;
      case head === 'plane':
        return Array.from(nc.arcs.plane).some((p) => p === +arg!);
      case head === 'units':
        return nc.units === arg;
      case head === 'kind':
        return nc.kind === arg;
      case head === 'dialect':
        return nc.dialect === arg;
      case word.startsWith('dwell>='):
        return nc.stats.dwellTime >= +word.slice(7) - 1e-6;
      case word.startsWith('flag!='): {
        const [bit, t] = word.slice(6).split('@') as [string, string];
        const i = firstFrom(t);
        return i >= 0 && (m.flags[i]! & +bit) === 0;
      }
      case head === 'flag':
        return idx.some((i) => (m.flags[i]! & +arg!) !== 0);
      case head === 'cycle':
        return idx.some((i) => m.modal[i]! >> 8 === +arg!);
      case head === 'holes':
        return nc.stats.holeCount === +arg!;
      case head === 'wcs':
        return idx.some((i) => m.wcs[i] === +arg!);
      case word === 'spindle>0':
        return idx.some((i) => m.spindle[i]! > 0);
      case word === 'spindle<0':
        return idx.some((i) => m.spindle[i]! < 0);
      case word.startsWith('spindle=0@'): {
        const i = firstFrom(word.slice(10));
        return i >= 0 && m.spindle[i] === 0;
      }
      case head === 'spindle':
        return idx.some((i) => near(m.spindle[i]!, +arg!));
      case head === 'tools':
        return nc.tools.length === +arg!;
      case head === 'tooldia':
        return nc.tools.some((t) => t.diameter !== undefined && near(t.diameter, +arg!));
      case head === 'feedrate':
        return idx.some((i) => near(m.feed[i]!, +arg!));
      case head === 'after': {
        const l = at(arg!);
        return l >= 0 && idx.some((i) => m.line[i]! > l);
      }
      case head === 'none-after': {
        const l = at(arg!);
        return l >= 0 && !idx.some((i) => m.line[i]! > l);
      }
      case word.startsWith('arcs>='):
        return nc.arcs.sweep.length >= +word.slice(6);
      case word.startsWith('feeds>='):
        return idx.filter((i) => m.kind[i] === 1).length >= +word.slice(7);
      case head === 'pt' || head === '!pt': {
        const want = arg!.split(',');
        const hit = idx.some((i) => end(i).every((v, k) => want[k] === '*' || near(v, +want[k]!)));
        return head === 'pt' ? hit : !hit;
      }
      default:
        throw new Error(`모르는 seen 낱말 ${word}`);
    }
  })();
  return ok ? null : word;
}

/**
 * 프로그램에 그 코드가 들어 있는가(표의 코드 글을 · ~로 나눈 조각·다른 꼴 가운데 하나). ISO 코드는 낱말로: G·M 코드는 뒤에 숫자가 이어지지 않게(G1이 G10에 걸리지 않게),
 * 주소 한 글자(F·S·T)는 뒤에 값이 오게
 */
function mentions(c: GcodeEntry, text: string): boolean {
  const parts = [...c.code.split(/[·~]/), ...(c.aliases ?? [])].map((p) => p.replace(/\(\)$/, '').trim()).filter(Boolean);
  if (c.id.includes('-')) return parts.some((p) => text.includes(p));
  return parts.some((p) => new RegExp(`(^|[^A-Z0-9.])${p.replace(/\./g, '\\.')}${p.length === 1 ? '(?=[-+0-9.#])' : '(?![0-9])'}`, 'm').test(text));
}

describe('가) 지원 여부 — 해석기가 실린 코드를 이해한다(npm run check:gcode-dictionary에서만)', () => {
  // 자료 갱신 모드에서만(npm run check:gcode-dictionary) — 평소 CI에서는 해석기를 바꾸는 차수 PR이 사전 자료 때문에 막히지 않게 건너뛴다
  it.runIf(STRICT)('코드마다 확인 프로그램이 덧붙임의 알림 밖 경고 없이 읽히고, 그 코드가 한 일이 결과에 보인다', () => {
    const fails: string[] = [];
    for (const c of CODES) {
      const p = program(c);
      const check = CHECKS[c.id];
      if (!p || !check) {
        fails.push(`${c.id}: 확인 프로그램 없음`);
        continue;
      }
      if (!mentions(c, p.text)) fails.push(`${c.id}: 확인 프로그램에 ${c.code}가 없음`);
      let r: ParseResult;
      try {
        r = parse(p.name, p.text);
      } catch (e) {
        fails.push(`${c.id}: 읽지 못함 — ${(e as Error).message}`);
        continue;
      }
      const warns = (r.nc?.warnItems ?? []).map((w) => w.text);
      if (JSON.stringify(warns) !== JSON.stringify(check.warns ?? [])) fails.push(`${c.id}: 경고 ${JSON.stringify(warns)} — 기대 ${JSON.stringify(check.warns ?? [])}`);
      const miss = check.seen.map((w) => seen(w, r, p.text)).filter(Boolean);
      if (miss.length) fails.push(`${c.id}: 보이지 않음 ${miss.join(', ')}`);
    }
    expect(fails, fails.join('\n')).toEqual([]);
  });

  // 자료 갱신 모드에서만(위와 같은 까닭)
  it.runIf(STRICT)('재생 예제는 모두 앱과 같은 길로 경고 없이 그려진다(알림 띠는 Siemens 판별만)', () => {
    const fails: string[] = [];
    for (const [id, d] of Object.entries(DEMOS)) {
      const r = parse(d.name, `${d.lines.join('\n')}\n`);
      const warns = (r.nc?.warnItems ?? []).map((w) => w.text);
      const notices = (r.nc?.notices ?? []).map((n) => n.kind);
      if (!r.nc || !r.nc.moves.count) fails.push(`${id}: 이동 없음`);
      if (warns.length) fails.push(`${id}: 경고 ${JSON.stringify(warns)}`);
      if (JSON.stringify(notices) !== JSON.stringify(id.startsWith('sie-') ? ['dialect'] : [])) fails.push(`${id}: 알림 띠 ${JSON.stringify(notices)}`);
      if (id.startsWith('sie-') && r.nc?.dialect !== 'siemens') fails.push(`${id}: Siemens로 읽지 않음(${r.nc?.dialect})`);
      if (id.startsWith('hh-') && r.kind !== 'heidenhain') fails.push(`${id}: Heidenhain으로 읽지 않음(${r.kind})`);
    }
    expect(fails, fails.join('\n')).toEqual([]);
  });
});

describe('나) 자료 꼴', () => {
  it('id는 겹치지 않고 제어기 앞붙이를 지키며, 코드마다 이름·하는 일이 있고 확인 표와 1:1이다', () => {
    const fails: string[] = [];
    const seenIds = new Set<string>();
    for (const ctrl of DATA.controllers)
      for (const g of ctrl.groups)
        for (const c of g.codes) {
          if (seenIds.has(c.id)) fails.push(`${c.id}: 두 번`);
          seenIds.add(c.id);
          const prefix = ctrl.id === 'iso' ? '' : `${ctrl.id}-`;
          if (prefix ? !c.id.startsWith(prefix) : c.id.includes('-')) fails.push(`${c.id}: ${ctrl.id} 앞붙이`);
          if (!/^[A-Za-z0-9.-]+$/.test(c.id)) fails.push(`${c.id}: id 글자`);
          if (!c.name || !c.what || !c.code) fails.push(`${c.id}: 빈 글`);
          if (!CHECKS[c.id]) fails.push(`${c.id}: 확인 줄 없음(tests/dictionary/checks.ts)`);
          if (!c.demo && !CHECKS[c.id]?.program) fails.push(`${c.id}: 예제도 확인 프로그램도 없음`);
        }
    for (const id of Object.keys(CHECKS)) if (!seenIds.has(id)) fails.push(`확인 표에만 있는 ${id}`);
    expect(fails).toEqual([]);
    expect(DATA.count).toBe(CODES.length);
    expect(DATA.controllers.map((c) => c.id)).toEqual(['iso', 'hh', 'sie']);
    expect(CODES.length).toBeGreaterThan(150);
  });

  it('요약 표와 예제 참조는 자료에 있고, 예제는 모두 어느 코드가 쓰며 수가 맞다', () => {
    const ids = new Set(CODES.map((c) => c.id));
    expect(DATA.top.filter((id) => !ids.has(id))).toEqual([]);
    expect(DATA.top.length).toBeGreaterThanOrEqual(20);
    // 요약 표: 리드가 고른 자주 쓰는 코드(해석기가 지원하는 것만 — 자료에 있다)
    for (const id of ['G00', 'G01', 'G02', 'G03', 'G17', 'G40', 'G41', 'G42', 'G43', 'G54', 'G80', 'G81', 'G83', 'G90', 'G91', 'M03', 'M05', 'M06', 'M08', 'M30']) expect(DATA.top, id).toContain(id);
    const used = new Set(CODES.map((c) => c.demo).filter(Boolean));
    expect(CODES.filter((c) => c.demo && !(c.demo in DEMOS)).map((c) => c.id)).toEqual([]);
    expect(Object.keys(DEMOS).filter((d) => !used.has(d))).toEqual([]);
    expect(DATA.demoCount).toBe(Object.keys(DEMOS).length);
  });
});

describe('다) 재생 허용 목록(?demo=)', () => {
  it('demoProgram은 자료의 열쇠만 연다 — 내장 이름·대문자·다른 꼴은 null', () => {
    for (const [id, d] of Object.entries(DEMOS)) expect(demoProgram(id), id).toEqual({ name: d.name, text: `${d.lines.join('\n')}\n` });
    for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'G02-G03', 'g02', '', 'nope', '../g02-g03']) expect(demoProgram(id), id).toBeNull();
  });

  it('예제 id는 주소 꼴을 지나고(대문자로 써도 같은 예제), 형식은 문서 이름 확장자와 같다', () => {
    for (const [id, d] of Object.entries(DEMOS)) {
      expect(parseStartParams(`?demo=${id}`, PAGE), id).toEqual({ kind: 'demo', id });
      expect(parseStartParams(`?DEMO=${id.toUpperCase()}`, PAGE), id).toEqual({ kind: 'demo', id });
      expect(d.name.endsWith(`.${demoFormat(id)}`), `${id} ${d.name}`).toBe(true);
      expect(d.name, id).toMatch(/^opencad-demo-[a-z0-9.-]+\.(?:nc|h|mpf)$/);
    }
  });
});
