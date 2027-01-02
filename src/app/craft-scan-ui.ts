/**
 * 662차: 가공 짓기 상자의 3D 모형의 다듬기 — 칸(ScanCard), 짓지 않는 까닭, 답에 적을 것들. 길은 src/craft-scan.ts, 지은 글에서 잰 골은 src/craft-scan-check.ts, 모형을 고르고 놓는 칸과 워커는 craft-solid-ui.ts.
 *
 * - 공구 · 줄의 사이 · 남길 살 · 벗어남 · 한 번에 깎을 살은 앱이 정하지 않는다. 비우면 무엇이 비었는지 말한다.
 * - 줄의 사이와 남길 골의 높이는 하나만 받는다. 고르지 않은 것은 셈해서 답에 보인다.
 * - 황삭이 같은 일감에 있으면 그것이 남긴 살을 보고 짓고, 없으면 사람이 넣은 살까지 남았다고 본다. 그보다 두꺼운 데가 있는지는 모른다고 말한다.
 */
import type { CraftJob, CraftPart, ScanReason } from '../craft';
import type { ScanRest } from '../craft-scan-check';
import type { ScanMade } from '../craft-scan';
import { picture, type ModelPanel } from './craft-solid-ui';
import { h } from './dom';
import { ANY, COUNT, MONEY, SIZE, finiteIn, formOf, oneOf } from './form-rows';
import { fmtInt, fmtNum } from './format';
import { plain } from './settings';

type Num = number | null;
const NUMS = ['h', 'dia', 'nose', 'spin', 'feed', 'plunge', 'top', 'floor', 'step', 'high', 'leave', 'tol', 'most', 'rough', 'angle', 'x0', 'y0', 'x1', 'y1'] as const;
type Key = (typeof NUMS)[number];
export type ScanPick = Record<Key, Num> & { call: string; shape: '' | 'ball' | 'bull'; along: 'x' | 'y'; way: 'zig' | 'climb' | 'up'; link: 'along' | 'lift'; area: 'all' | 'box' };
export function scanPickIn(v: unknown): ScanPick {
  const o = plain(v) ? v : {};
  return {
    ...(Object.fromEntries(NUMS.map((k) => [k, finiteIn(o[k])])) as Record<Key, Num>),
    call: typeof o.call === 'string' ? o.call.slice(0, 32) : '',
    shape: oneOf(o.shape, ['', 'ball', 'bull'], ''),
    along: oneOf(o.along, ['x', 'y'], 'x'),
    way: oneOf(o.way, ['zig', 'climb', 'up'], 'zig'),
    link: oneOf(o.link, ['along', 'lift'], 'along'),
    area: oneOf(o.area, ['all', 'box'], 'all'),
  };
}
export interface ScanHost {
  inch(): boolean;
  dialect(): string;
  pick(): ScanPick;
  put(patch: Partial<ScanPick>): void;
  /** 이 일감에 3D 모형의 황삭이 함께 있나 */
  rough(): boolean;
  changed(): void;
  /** 칸이 늘거나 준다: 카드를 다시 그린다 */
  again(label: string): void;
}
const LABEL: Partial<Record<Key, string>> = { dia: '지름', nose: '귀의 둥근 반지름', spin: '회전수', feed: '깎는 이송', plunge: '내려가는 이송', floor: '바닥', leave: '면에 남길 살', tol: '길이 벗어나도 되는 거리', most: '한 번에 깎을 가장 두꺼운 살', rough: '앞의 황삭이 모형에 남긴 살', angle: '내려가는 이송으로 바꿀 각', x0: '네모의 왼쪽 X', y0: '네모의 앞쪽 Y', x1: '네모의 오른쪽 X', y1: '네모의 뒤쪽 Y' };
/** 그 값으로 짓는 데 꼭 넣어야 하는 칸들 */
const needs = (p: ScanPick, rough: boolean): Key[] => ['dia', ...(p.shape === 'bull' ? (['nose'] as const) : []), 'spin', 'feed', 'plunge', 'floor', 'leave', 'tol', 'most', ...(rough ? [] : (['rough'] as const)), 'angle', ...(p.area === 'box' ? (['x0', 'y0', 'x1', 'y1'] as const) : [])];

export class ScanCard {
  readonly el = h('div', { class: 'cr-cards' });
  constructor(host: ScanHost) {
    const u = host.inch() ? 'inch' : 'mm';
    const p = host.pick();
    const l = (t: string): string => `${t}(${u})`;
    const f = formOf(() => host.changed());
    const num = (key: Key, label: string, range: Parameters<typeof f.num>[3], holder = ''): HTMLElement => f.num(label, label, p[key], range, (x) => host.put({ [key]: x }), holder, key);
    const byNumber = !['siemens', 'heidenhain', 'grbl'].includes(host.dialect());
    /** redraw = 고르면 칸이 늘거나 준다 */
    const pick = <K extends 'shape' | 'along' | 'way' | 'link' | 'area'>(key: K, label: string, options: readonly (readonly [ScanPick[K], string])[], redraw = false): HTMLElement => f.field(label, f.pick(label, p[key], options, (v) => {
      host.put({ [key]: v });
      if (redraw) host.again(label);
      else host.changed();
    }, redraw ? '' : key));
    this.el.append(
      h('p', { class: 'ce-note' }, h('span', {}, '연 3D 모형의 면을 나란한 줄로 따라가며 볼이나 코너 R 엔드밀로 마저 깎습니다. 한 글에 황삭을 앞에 두면 거기서 남은 살을 보고 짓습니다.'), ' ', h('span', {}, '한 방향의 줄만 짓습니다: 줄과 나란한 벽 곁에는 줄의 사이만큼 살이 남으니, 방향을 바꾼 다듬기를 하나 더 더하십시오. 높이마다 도는 길(등고선)과 기운 각으로 범위를 고르는 것은 아직 짓지 않습니다.')),
      f.row(
        '공구',
        h('span', {}, '공구'),
        ...(host.dialect() === 'grbl' ? [] : [f.text(byNumber ? '공구 번호' : '공구 번호나 이름', byNumber ? '공구 번호' : '공구 번호나 이름', p.call, (call) => host.put({ call }), '', 'call')]),
        ...(byNumber ? [num('h', '길이 보정 번호(H)', COUNT, '공구 번호')] : []),
        pick('shape', '공구의 꼴', [['', '고르십시오'], ['ball', '볼 엔드밀'], ['bull', '코너 R 엔드밀']], true),
        num('dia', l('지름'), SIZE),
        ...(p.shape === 'bull' ? [num('nose', l('귀의 둥근 반지름'), SIZE)] : []),
        num('spin', '회전수', COUNT),
        num('feed', `깎는 이송(${u}/min)`, SIZE),
        num('plunge', `내려가는 이송(${u}/min)`, SIZE),
      ),
      f.row(
        '줄',
        h('span', {}, '줄'),
        num('step', l('줄의 사이'), SIZE, '골의 높이로 정함'),
        num('high', l('평평한 데에 남길 골의 높이'), SIZE, '줄의 사이로 정함'),
        pick('along', '줄의 방향', [['x', 'X와 나란히'], ['y', 'Y와 나란히']]),
        pick('way', '줄을 지나는 법', [['zig', '오가며'], ['climb', '하향만'], ['up', '상향만']]),
        ...(p.way === 'zig' ? [pick('link', '다음 줄로', [['along', '면을 따라 옮김'], ['lift', '들어 올려 옮김']])] : []),
      ),
      f.row(
        '깊이',
        h('span', {}, '깊이'),
        num('floor', '바닥 Z(공구 끝이 갈 가장 낮은 데)', ANY),
        num('top', '깎기 시작하는 윗면 Z', ANY, '지금 높이'),
        num('leave', l('면에 남길 살'), MONEY),
        num('tol', l('길이 모형에서 벗어나도 되는 거리'), SIZE),
        num('most', l('이보다 두껍게 남은 살은 깎지 않음'), SIZE),
        ...(host.rough() ? [] : [num('rough', l('앞의 황삭이 모형에 남긴 살(가장 두꺼운 데)'), MONEY)]),
        num('angle', '이보다 가파르게 내려가면 내려가는 이송으로(도)', SIZE),
      ),
      f.row('다듬을 범위', h('span', {}, '다듬을 범위'), pick('area', '다듬을 범위', [['all', '온 모형'], ['box', '공구의 가운데가 다닐 네모']], true), ...(p.area === 'box' ? [num('x0', '왼쪽 X', ANY), num('x1', '오른쪽 X', ANY), num('y0', '앞쪽 Y', ANY), num('y1', '뒤쪽 Y', ANY)] : [])),
    );
  }
}
/** 넣지 않은 값들 */
export function scanLacks(host: ScanHost): string[] {
  const p = host.pick();
  return [
    ...(host.dialect() === 'grbl' || p.call.trim() ? [] : ['공구 번호']),
    ...(p.shape ? [] : ['공구의 꼴']),
    ...(p.step === null && p.high === null ? ['줄의 사이나 남길 골의 높이'] : p.step !== null && p.high !== null ? ['줄의 사이와 남길 골의 높이 가운데 하나만(둘 다 넣었습니다)'] : []),
    ...needs(p, host.rough()).flatMap((k) => (p[k] === null ? [LABEL[k]!] : [])),
  ];
}
/** 셈에 넘길 가공(빈 칸이 없을 때만) */
export function scanPart(host: ScanHost, seat: NonNullable<ReturnType<ModelPanel['seat']>>, callOf: (t: string) => string): CraftPart {
  const p = host.pick();
  const named = ['siemens', 'heidenhain', 'grbl'].includes(host.dialect());
  const ball = p.shape === 'ball';
  return {
    kind: 'scan', tool: { call: callOf(p.call), h: named ? null : p.h, dia: p.dia!, spin: p.spin!, feed: p.feed!, plunge: p.plunge!, nose: ball ? p.dia! / 2 : p.nose!, ...(ball ? { ball } : {}) },
    top: p.top, floor: p.floor!, down: 0, side: 0, leave: p.leave!, under: 0, way: p.way, enter: 'ramp', angle: Math.min(89, p.angle!), cycle: 'drill',
    x: 0, y: 0, w: 0, l: 0, r: 0, turn: 0, n: 0, start: 0, nx: 0, ny: 0, px: 0, py: 0, q: 0,
    scan: { along: p.along, name: seat.name, min: seat.min, max: seat.max, from: seat.from, step: p.step, high: p.high, tol: p.tol!, most: p.most!, rough: host.rough() ? null : p.rough!, link: p.link === 'along', box: p.area === 'box' ? [p.x0!, p.y0!, p.x1!, p.y1!] : null },
  };
}

// ───────────────────────── 답 ─────────────────────────

export const SCAN_REASON: Record<ScanReason, (v: readonly string[]) => string> = {
  'scan-flat': () => '다듬기에는 귀가 둥근 공구(볼이나 코너 R)만 씁니다.',
  'scan-tol': ([a, b]) => `길이 벗어나도 되는 거리(${a})가 너무 작습니다. 글에 적는 자리의 반올림만으로 모형을 파먹을 수 있으니 ${b} 이상으로 넣으십시오.`,
  'scan-wide': ([a, b]) => `줄의 사이(${a})가 공구의 지름(${b})에 가깝습니다. 줄과 줄 사이에 깎이지 않은 살이 섭니다.`,
  'scan-high': ([a, b]) => `남길 골의 높이(${a})가 귀의 둥근 반지름(${b})에 가깝습니다. 더 작게 넣으십시오.`,
  'scan-most': ([a, b]) => `한 번에 깎을 가장 두꺼운 살(${a})이 공구의 반지름(${b})보다 두껍습니다.`,
  'scan-rough': ([a, b]) => `앞의 황삭이 남긴 살(${a})이 한 번에 깎을 가장 두꺼운 살(${b})보다 두껍습니다. 더 얇게 황삭하거나 굵은 공구로 먼저 다듬으십시오.`,
  'scan-order': () => '다듬기는 3D 모형의 황삭보다 뒤에 두십시오.',
  'scan-box': () => '다듬을 네모가 비어 있습니다: 오른쪽 X는 왼쪽 X보다, 뒤쪽 Y는 앞쪽 Y보다 커야 합니다.',
  'scan-miss': () => '다듬을 것이 없습니다: 넣은 범위에서 바닥 Z보다 높은 모형의 면에 공구가 닿지 않습니다.',
  'scan-heavy': ([a]) => `다듬을 수 있는 데가 없습니다: 남은 살이 모두 ${a}보다 두껍습니다. 황삭의 층을 얕게 하거나 더 가는 공구로 먼저 걷으십시오.`,
};

const LOOKS = ['넣은 대로', '골이 더 높음', '두껍게 남음', '모형의 밖', '다듬을 네모의 밖'] as const;
/** 나쁜 차례: 모형의 밖 0, 네모의 밖 1, 넣은 대로 2, 골이 더 높음 3, 두껍게 4 */
const ORDER = [2, 3, 4, 0, 1];
const SHOWN = 12;
/** 줄 사이에 남은 골과, 공구가 닿지 못해 두껍게 남는 데의 표와, 위에서 본 그림 */
export function scanAnswer(job: CraftJob, rest: ScanRest, no: (k: number) => string, u: string, len: (v: number) => string): HTMLElement[] {
  const cell = (t: string): HTMLElement => h('td', { class: 'num', translate: 'no' }, t);
  const head = (t: string): HTMLElement => h('th', { class: 'num', scope: 'col' }, t);
  const scans = job.parts.flatMap((p, k) => (p.scan ? [{ p, k, made: p.scan.made as ScanMade }] : []));
  const flat = scans.reduce((w, { made }) => Math.min(w, made.flat), Infinity);
  const { high } = rest;
  const rows = rest.left.slice(0, SHOWN);
  const share = rest.share * 100;
  const rough = !!high && high.h > 1.5 * flat + scans.reduce((w, { p }) => Math.max(w, p.scan!.tol), 0);
  return [
    h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '다듬은 줄' }, h('thead', {}, h('tr', {}, head('번호'), h('th', { scope: 'col' }, '줄의 방향'), head('줄의 수'), head(`줄의 사이(${u})`), head(`평평한 데의 골(${u})`))), h('tbody', {}, ...scans.map(({ p, k, made }) => h('tr', {}, cell(no(k)), h('td', {}, p.scan!.along === 'x' ? 'X와 나란히' : 'Y와 나란히'), cell(fmtInt(made.rows.length)), cell(len(made.step)), cell(len(made.flat))))))),
    ...(high
      ? [h('p', rough ? { class: 'ud-error' } : {}, h('b', {}, `다듬은 데에 남은 가장 높은 골은 ${len(high.h)}입니다(X${len(high.x)} Y${len(high.y)} Z${len(high.z)}).`), ' ', h('span', {}, '지은 글을 다시 읽어 면에 수직으로 잰 것이고, 남길 살은 뺀 것입니다.'))]
      : [h('p', { class: 'ce-note' }, '다듬은 데에 남은 골이 없습니다.')]),
    ...(rough || share >= 0.05
      ? [h('p', { class: 'ce-note' }, ...(share >= 0.05 ? [h('span', {}, `위에서 본 모형의 ${fmtNum(share, 1)}%에는 평평한 데의 골보다 높게 남습니다.`), ' '] : []), h('span', {}, '줄을 가로질러 기운 면과 줄과 나란한 벽에서 골이 높아집니다. 방향을 바꾼 다듬기를 더하거나 줄의 사이를 좁히면 줄어듭니다.'))]
      : []),
    ...(rest.left.length
      ? [
          h('p', { class: 'ud-error' }, h('b', {}, `다듬은 뒤에도 그 골보다 두껍게 남는 데가 ${fmtInt(rest.left.length)}곳 있습니다.`)),
          h('div', { class: 'table-wrap' }, h('table', { class: 'grid ce-table', 'aria-label': '두껍게 남는 데' }, h('thead', {}, h('tr', {}, head('번호'), head('X'), head('Y'), head(`가장 두꺼운 살(${u})`), head(`위에서 잰 높이(${u})`), h('th', { scope: 'col' }, '까닭'))), h('tbody', {}, ...rows.map((l, k) => h('tr', {}, cell(fmtInt(k + 1)), cell(len(l.x)), cell(len(l.y)), cell(len(l.thick)), cell(len(l.high)), h('td', {}, l.narrow ? '이 공구가 들어가지 않는 귀나 골' : '살이 두꺼워 비움')))))),
          ...(rest.left.length > SHOWN ? [h('p', { class: 'ce-note' }, `두꺼운 것부터 ${fmtInt(SHOWN)}곳만 보였습니다. 나머지는 이보다 얇습니다.`)] : []),
        ]
      : [h('p', { class: 'ce-note' }, '그 골보다 두껍게 남는 데는 없습니다.')]),
    picture(job, rest.paint, rows, LOOKS, ORDER),
  ];
}
/** 알아 둘 것들. 모형의 것(밑과 꺾임)은 따로 있다 */
export function scanNotes(job: CraftJob, rest: ScanRest, no: (k: number) => string, len: (v: number) => string): string[] {
  const rough = job.parts.find((p) => p.solid);
  return [
    ...job.parts.flatMap((p, k) => {
      if (!p.scan) return [];
      const made = p.scan.made as ScanMade;
      const n = no(k);
      return [
        `${n}번 가공은 면에 ${len(p.leave)}을(를) 남기고, 길은 거기서 ${len(p.scan.tol)}까지 떨어질 수 있습니다.`,
        ...(rough && p.leave > Math.min(rough.leave, rough.under) + 1e-9 ? [`${n}번 가공이 면에 남길 살(${len(p.leave)})이 황삭이 남긴 살(벽 ${len(rough.leave)}, 바닥 ${len(rough.under)})보다 두꺼운 데에서는 공구가 허공을 지나고 황삭의 자국이 그대로 남습니다.`] : []),
        ...(p.scan.rough === null ? [] : [`${n}번 가공은 앞의 황삭이 모형에 남긴 살이 어디서나 ${len(p.scan.rough)} 안이라고 보고 지었습니다. 황삭이 들어가지 못해 더 두껍게 남은 데가 있으면 공구가 그 살을 한 번에 먹어 부러질 수 있습니다. 앱은 그런 데를 볼 수 없습니다.`]),
        ...(made.skips.length ? [`${n}번 가공은 살이 ${len(p.scan.most)}보다 두껍게 남은 데를 비웠습니다. 더 가는 공구로 먼저 걷으십시오.`] : []),
        ...(made.lifts > 1 ? [`${n}번 가공이 도중에 들어 올렸다가 다시 내려가는 수: ${fmtInt(made.lifts - 1)}`] : []),
      ];
    }),
    ...rest.flats.map((f) => `모형의 Z${len(f.z)}에 평평한 데가 있습니다(넓이 ${len(f.area)}). 볼의 끝은 거의 돌지 않아 살을 깎지 못하고 문지릅니다. 평평한 데는 평 엔드밀로 따로 깎으십시오.`),
    '남는 골은 공구가 지난 자리로만 셈한 것입니다. 떨림과 공구의 휨, 볼의 끝이 문지르는 것이 면에 주는 영향, 모형의 삼각형이 원래의 면에서 벗어난 만큼은 들어 있지 않습니다.',
  ];
}
