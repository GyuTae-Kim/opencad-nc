/**
 * 621차: 깎기의 반경 보정(G41 · G42 · RL · RR) — 문서와 공구 표, 기계에 넣은 값(machine.ts), 고른 것에서 옮긴 길(src/sim/via.ts)을 한 번 지어 나눠 쓰고, 어떻게 봤는지 말한다.
 * 깎기 탭(sim.ts) · 깎은 모양 견주기(shape-setup.ts) · 이동 범위(reach-ui.ts) · 재생의 공구 표시(app.ts)가 같은 것을 쓴다.
 */
import { sourceLine, sourceText } from '../text';
import { cutBox, simToolRows, usedTools } from '../sim/setup';
import type { SimToolRow, SimToolTable } from '../sim/tool';
import { compPlan, viaOf, widenFaces, widenMoves, type CompAs, type CompPlan, type CompStep, type CompVia, type CompWhy } from '../sim/via';
import { lineOf as checkLine, type CheckLine } from './check-doc';
import { docLate } from './core';
import { jobLineOf, unitLabel, type NcDoc } from './doc';
import { h, mixSpan } from './dom';
import { TOOLS_KEY, readJson, toolName } from './faces';
import { fileList, joinMixed, mix } from './filetext';
import { fmtInt, fmtNum } from './format';
import { machineRadius } from './machine';
import type { NcPayload } from './protocol';

export interface Comp {
  key: string;
  plan: CompPlan;
  /** 옮기는 데가 없으면 null */
  via: CompVia | null;
  /** 옮길 수 없는 자리들(3D의 「보정 경로」와 같은 말) */
  warnings: string[];
}
/** 해석 결과마다 마지막에 지은 것 */
const made = new WeakMap<NcPayload, Comp>();

/** 옮긴 길. 보정을 켠 구간이 없으면 null(선반은 저마다의 셈이 있다) */
export function compOf(nc: NcPayload, rows: readonly SimToolRow[], as: CompAs | null, lineText?: (line: number) => string): Comp | null {
  if (!nc.compRuns?.length || nc.lathe) return null;
  const inch = nc.units === 'inch';
  const slots = [...new Set(nc.compRuns.flatMap((r) => r.slot ?? []))].map((s): [string, number | null] => [s, machineRadius(s, inch)]);
  const key = JSON.stringify([as, !!lineText, slots, rows.map((r) => [r.number, r.tool.kind, r.tool.diameter])]);
  const was = made.get(nc);
  if (was?.key === key) return was;
  const machine = new Map(slots);
  const plan = compPlan(nc, {
    tool: (n) => {
      const r = rows.find((x) => x.number === n);
      return { radius: r ? r.tool.diameter / 2 : inch ? 0.125 : 3, kind: r?.tool.kind ?? 'flat', sure: !!r && r.diameterFrom !== 'default' };
    },
    machine: (s) => machine.get(s) ?? null,
    as,
  });
  const now: Comp = { key, plan, via: null, warnings: [], ...viaOf(nc, plan, lineText, nc.dialect === 'siemens' ? sourceText(nc.source) : '') };
  made.set(nc, now);
  return now;
}

/** 옮긴 길로 바꾼 해석 결과: 소재 상자와 계산량을 어림하는 데 쓴다(이동 번호는 옮긴 목록의 것이다) */
export function wideNc(nc: NcPayload, via: CompVia): NcPayload {
  const m = nc.moves;
  const arcs = { center: via.arcCenter, plane: via.arcPlane, sweep: via.arcSweep };
  const { flags, tool } = widenMoves({ ...m, arcCenter: nc.arcs.center, arcPlane: nc.arcs.plane, arcSweep: nc.arcs.sweep }, via);
  const moves = { ...m, count: via.of.length, kind: via.kind, points: via.points, arc: via.arc, flags, tool, line: Uint32Array.from(via.of, (i) => m.line[i]!), wcs: Uint8Array.from(via.of, (i) => m.wcs[i]!) } as NcPayload['moves'];
  return { ...nc, moves, arcs, ...(nc.faces ? { faces: widenFaces(nc.faces, via) } : {}), ...(nc.cutBounds ? { cutBounds: cutBox(moves, arcs, 0) ?? nc.cutBounds } : {}) };
}

/** 경고 글에 끼우는 줄(payload.ts jobLineText와 같은 꼴) */
export const lineIn = (d: Pick<NcDoc, 'job'>) => (line: number): string => {
  const j = jobLineOf(d.job, line);
  return j ? `${j.file} · ${j.local}` : String(line + 1);
};
const open = (s: CompStep): boolean => s.run.slot !== undefined || !!s.run.noted || !Number.isFinite(s.run.radius);
const lost = (s: CompStep): boolean => s.why === 'ask' || s.why === 'cone';
/** 얼마를 옮길지 몰라 적힌 길로 깎은 것이 있나 */
export const compLost = (c: Comp | null): boolean => !!c?.plan.steps.some(lost);
/** 이동 범위: 기계의 값을 모르는 구간이 모두 공구 중심의 길인가 */
export function centered(d: NcDoc): boolean {
  const nc = d.nc!;
  if (!nc.compRuns?.length || nc.lathe) return false;
  const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, readJson<SimToolTable>(TOOLS_KEY, {}));
  const list = compOf(nc, rows, d.compAs ?? null, lineIn(d))!.plan.steps.filter(open);
  return list.length > 0 && list.every((s) => s.why === 'concave' || (s.why === 'chosen' && !s.radius));
}

/** 정한 까닭 */
const WHY: Record<Exclude<CompWhy, 'given' | 'machine'>, string> = {
  chosen: '직접 고름',
  table: '공구 표의 반지름은 공구의 반지름임',
  convex: '바깥 원호가 공구 반지름보다 작아 도면의 윤곽으로 봄',
  concave: '안쪽 원호가 공구 반지름보다 작아 공구 중심의 길로 봄',
  cone: '끝이 뾰족한 공구라 어느 높이의 반지름인지 모름',
  ask: '보정 값을 모름',
};
const whyOf = (s: CompStep): string => (s.why === 'given' ? s.run.source : s.why === 'machine' ? `기계에 넣은 ${s.run.slot!}` : WHY[s.why]);

/** 공구와 까닭이 같은 구간은 한 줄로 */
function lines(d: NcDoc, { steps }: CompPlan): { step: CompStep; text: Node[] }[] {
  const u = unitLabel(d.scene.units);
  const seen = new Set<string>();
  return steps.flatMap((step) => {
    const key = `${step.tool} ${step.radius} ${whyOf(step)}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const [name, named] = toolName(d, step.tool);
    return [{ step, text: [h('span', { translate: named !== undefined ? 'no' : null }, name), ': ', h('b', {}, step.radius ? `반지름 ${fmtNum(step.radius)} ${u}만큼 옮긴 길` : '적힌 길 그대로') as Node, ' (', h('span', {}, whyOf(step)), ')'].map((x) => (typeof x === 'string' ? document.createTextNode(x) : x)) }];
  });
}

const COMP_ASK = '반경 보정을 켠 이동을 적힌 길로 깎았습니다. 보정 값을 몰라, 깎은 모양이 공구 반지름만큼 다를 수 있습니다.';
/** 패널을 열지 않아도 알아야 한다 */
export const COMP_TOAST = '반경 보정 값을 몰라 적힌 길로 깎았습니다. 깎은 모양이 공구 반지름만큼 다를 수 있습니다. 어떤 길인지는 깎기 탭의 「반경 보정」에서 고르십시오.';
/** 깎기 탭의 묶음. pick = 고른 것을 넣고 다시 깎는다 */
export function compGroup(d: NcDoc, c: Comp, pick: (as: CompAs | undefined) => void, go: (line: number) => HTMLElement): HTMLElement {
  const { plan } = c;
  const asks = plan.steps.some(open);
  const list = lines(d, plan);
  const at = (why: CompWhy): number => (why === 'convex' ? plan.convex : why === 'concave' ? plan.concave : -1);
  const item = (k: number): HTMLElement => {
    const { step, text } = list[k]!;
    const line = at(step.why);
    return h('li', { class: 'hint' }, ...text, ...(line < 0 ? [] : [' ', go(line)]));
  };
  const as = h('select', { class: 'select', 'aria-label': '보정을 켠 줄에 적힌 길' }, h('option', { value: '' }, '모름(앱이 정함)'), h('option', { value: 'outline' }, '도면의 윤곽(공구 반지름만큼 옮겨 깎음)'), h('option', { value: 'center' }, '공구 중심의 길(그대로 깎음)'));
  as.value = d.compAs ?? '';
  as.addEventListener('change', () => pick((as.value || undefined) as CompAs | undefined));
  const u = unitLabel(d.scene.units);
  // 정보 탭의 조각(panel-info)을 부르지 않는다: 그 조각을 받지 못해도 깎기는 켜져야 한다(211차)
  return h(
    'section',
    { class: 'prop-group' },
    h('h3', {}, '반경 보정(G41 · G42 · RL · RR)'),
    ...(compLost(c) ? [h('p', { class: 'sim-block' }, COMP_ASK)] : []),
    ...docLate().moreList(d, 'comp', h('ul', { class: 'warn-list' }), list.length, 8, item),
    ...(asks
      ? [
          h('label', { class: 'prop-row edit', style: 'grid-template-columns: minmax(0, 1fr)' }, h('span', { class: 'k' }, '보정을 켠 줄에 적힌 길'), as),
          h('p', { class: 'hint' }, '도면의 치수가 그대로 적혀 있으면 윤곽이고 기계의 D 값은 공구 반지름입니다. CAM이 공구 반지름만큼 옮겨서 낸 프로그램이면 공구 중심의 길이고 D 값은 0이나 마모 값입니다.'),
          h('p', { class: 'hint' }, `D 값을 알면 정보 탭의 「기계의 이동 범위」에 반지름(${u})으로 넣으십시오. 깎기도 그 값을 씁니다.`),
        ]
      : []),
    ...(c.warnings.length ? [h('p', { class: 'hint' }, '옮긴 길에서 어긋나는 자리입니다. 기계가 알람으로 멈출 수 있습니다.'), ...docLate().moreList(d, 'comp-warn', h('ul', { class: 'warn-list' }), c.warnings.length, 5, (k) => h('li', { class: 'hint' }, mixSpan([c.warnings[k]!])))] : []),
  );
}
/** 작업 시트: 보정을 어떻게 보고 깎았는지 */
export function compPrint(d: NcDoc, c: Comp | null): Node[] {
  if (!c) return [];
  const list = lines(d, c.plan).slice(0, 12);
  return [h('span', {}, h('span', {}, '반경 보정을 켠 이동:'), ' ', ...list.flatMap(({ text }, i) => [i ? ' · ' : '', ...text]))];
}
/** 견주기: 얼마를 옮길지 몰라 적힌 길로 깎은 프로그램의 이동인가 */
export function compBlind(c: Comp | null, count: number): Uint8Array | null {
  if (!compLost(c)) return null;
  const out = new Uint8Array(count);
  for (const s of c!.plan.steps) if (lost(s)) out.fill(1, s.run.first, Math.min(s.run.end, count));
  return out;
}

/** 643차: 돌리기 전 확인의 한 줄(check-ui.ts): 켠 반경 보정을 어떤 반지름으로 봤고, 옮길 수 없는 데가 있는지 */
export function compCheck(d: NcDoc): CheckLine {
  const nc = d.nc!;
  const there = !!nc.compRuns?.length;
  if (!there || nc.lathe) return checkLine('comp', { there, looked: false, count: 0, seen: [], gaps: [['선반의 노즈 반경 보정은 여기서 보지 않습니다. 깎기 탭의 공구 표에서 노즈의 반지름과 날이 향한 쪽이 기계의 값과 같은지 보십시오.']] });
  const rows = simToolRows({ tools: nc.tools, units: nc.units, used: usedTools(nc.moves.tool, nc.moves.count), lineAt: (i) => sourceLine(nc.source, i), lineCount: nc.source.lineCount }, readJson<SimToolTable>(TOOLS_KEY, {}));
  const c = compOf(nc, rows, d.compAs ?? null, lineIn(d))!;
  const u = unitLabel(d.scene.units);
  const name = (s: CompStep): string => `${toolName(d, s.tool)[0]}${s.run.slot ? ` ${s.run.slot}` : ''}`;
  const [dim, told] = [c.plan.steps.filter(lost), c.plan.steps.filter((s) => !lost(s))];
  const says = new Map(told.map((s) => [`${name(s)} ${s.radius} ${s.why}`, joinMixed([[{ file: name(s) }], [s.radius ? `반지름 ${fmtNum(s.radius)} ${u}` : '적힌 길 그대로'], [whyOf(s)]])]));
  return checkLine('comp', {
    looked: told.length > 0,
    count: c.warnings.length,
    seen: [...[...says.values()].slice(0, 6), ...(says.size > 6 ? [[`… ${fmtInt(says.size - 6)}개 더`]] : [])],
    worst: c.warnings.length ? { line: -1, text: [c.warnings[0]!] } : null,
    gaps: [...(dim.length ? [mix`보정 값을 몰라 적힌 길로 본 공구: ${fileList([...new Set(dim.map(name))])}. 정보 탭의 「기계의 이동 범위」에 반지름으로 넣거나 깎기 탭의 「반경 보정」에서 고르십시오.`] : [])],
  });
}
