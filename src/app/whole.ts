/**
 * 610차: 깎기 탭의 「모든 면을 합친 모양」 — 어느 면을 합치고 무엇을 빼는지 정하고, 워커가 만든 그물과 글을 짓는다(sim.ts와 같은 늦게 받는 조각). 셈은 src/sim/whole.ts.
 *
 * 합치는 면: 공작물의 좌표에서 자리를 아는 것 — 똑바로 선 면과, 화면으로 옮기는 틀(NcFace.frame)이 있는 면(기울인 평면에 맞춘 공구, 방향 벡터, 공구 끝점 제어 안에서 멈춘 각, 「회전축 감기」를 켠 회전축).
 * 회전축만 돌린 면은 도는 중심이 글에 없어 빼고, 작업 좌표계가 다른 면은 두 좌표계 사이의 거리가 글에 없어 뺀다. 뺀 것은 수와 까닭을 적는다.
 */
import type { Mesh3d } from 'opencad-viewer3d';
import { applyAffine } from '../affine';
import { FLAG_MACHINE_EST, MOVE_RAPID } from '../model';
import { faceFlags, type FaceRow } from '../sim/face';
import { STOCK_RGB } from '../sim/mesh';
import { cutBox, defaultStock, type SimBox } from '../sim/setup';
import type { WholeResult } from '../sim/whole';
import { h } from './dom';
import { faceStock } from './faces';
import { fmtInt, fmtNum } from './format';
import type { NcPayload } from './protocol';

export interface WholePlan {
  /** 합칠 면 */
  rows: FaceRow[];
  /** 뺀 면: 회전축만 돌린 것 · 작업 좌표계가 다른 것 */
  turned: FaceRow[];
  apart: FaceRow[];
}

const sum = (rows: readonly FaceRow[]): number => rows.reduce((n, r) => n + r.cuts, 0);

/** 합칠 면이 둘보다 적으면 null */
export function wholePlan(nc: NcPayload, all: readonly FaceRow[]): WholePlan | null {
  const known = all.filter((r) => !r.id || r.face.frame);
  // 기준 좌표계: 똑바로 선 면의 첫 절삭의 것, 없으면 절삭이 가장 많은 면의 것
  const up = known.find((r) => !r.id);
  const most = known.reduce<FaceRow | null>((a, r) => (!a || r.cuts > a.cuts ? r : a), null);
  const base = up ? nc.moves.wcs[up.move] : most?.face.wcs;
  const rows = known.filter((r) => !r.id || r.face.wcs === base);
  return rows.length < 2 ? null : { rows, turned: all.filter((r) => r.id && !r.face.frame), apart: known.filter((r) => !rows.includes(r)) };
}

/**
 * 소재 상자(공작물의 좌표). 프로그램의 공작물(BLK FORM)이 있으면 그것, 없으면 똑바로 선 면의 상자(그 면이 없으면 합치는 면들의 절삭 범위에서 같은 셈)에서,
 * 옆이나 아래에서 깎는 면이 있는 쪽은 그 면만 볼 때의 윗면까지로 — 날이 내려오기 시작한 자리까지 소재로 보면 부품의 겉이 그만큼 두껍다
 */
export function wholeStock(nc: NcPayload, plan: WholePlan, maxR: number): SimBox | null {
  const faces = nc.faces!;
  const up = plan.rows.find((r) => !r.id);
  const ids = new Set(plan.rows.map((r) => r.id));
  const all = { ...nc.moves, flags: faceFlags(nc.moves.flags, faces, nc.moves.count, (id) => ids.has(id)) };
  const box = up ? faceStock({ ...nc, faces }, up, maxR).stock : defaultStock({ stock: nc.stock ?? null, cutBounds: cutBox(all, nc.arcs, 0), units: nc.units, moves: all }, maxR);
  if (!box || nc.stock) return box;
  for (const r of plan.rows) {
    const k = r.face.dir.map((v) => Math.abs(v) > 1 - 1e-9).indexOf(true);
    const own = r.id && k >= 0 ? faceStock({ ...nc, faces }, r, maxR).stock : null;
    if (!own) continue;
    const at = [0, 0, 0];
    applyAffine(Float64Array.from(r.face.frame!), [0, 0, own.max[2]], at);
    // 다른 쪽에서 깎은 깊이까지 없애는 상자가 되면 그대로 둔다
    if (r.face.dir[k]! > 0 ? at[k]! > box.min[k]! : at[k]! < box.max[k]!) box[r.face.dir[k]! > 0 ? 'max' : 'min'][k] = Math.round(at[k]! * 1e6) / 1e6;
  }
  return box;
}

/** 계산량 어림(sweepArea와 같은 뜻): 어느 쪽으로 가든 지나간 띠의 넓이 */
export function wholeArea(m: NcPayload['moves'], radiusOf: (tool: number) => number): number {
  let area = 0;
  const p = m.points;
  for (let i = 0; i < m.count; i++) {
    if (m.kind[i] === MOVE_RAPID || m.flags[i]! & FLAG_MACHINE_EST) continue;
    const r = radiusOf(m.tool[i]!);
    area += r * (2 * Math.hypot(p[i * 3 + 3]! - p[i * 3]!, p[i * 3 + 4]! - p[i * 3 + 1]!, p[i * 3 + 5]! - p[i * 3 + 2]!) + r);
  }
  return area;
}

/** 면마다의 색(여덟을 넘으면 돌아간다). 목록의 칸과 그물이 함께 쓴다 */
const FACE_RGB: readonly (readonly [number, number, number])[] = [
  [0.36, 0.6, 0.85],
  [0.93, 0.68, 0.33],
  [0.45, 0.74, 0.5],
  [0.67, 0.55, 0.85],
  [0.36, 0.74, 0.76],
  [0.85, 0.77, 0.4],
  [0.84, 0.54, 0.7],
  [0.62, 0.68, 0.45],
];
const CUT_RGB = [0.6, 0.63, 0.68] as const;
const rgbOf = (k: number, tinted: boolean): readonly [number, number, number] => (k < 0 ? STOCK_RGB : tinted ? FACE_RGB[k % FACE_RGB.length]! : CUT_RGB) as readonly [number, number, number];

/** 그물들. tinted = 면마다 다른 색으로(아니면 깎인 데는 한 색) */
export function wholeMeshes(r: WholeResult, group: string, tinted: boolean): Mesh3d[] {
  return r.parts
    .filter((p) => p.indices.length)
    .map((p) => ({ id: `sim-whole-${p.of + 1}`, name: group, group, positions: p.positions, normals: p.normals, indices: p.indices, color: [...rgbOf(p.of, tinted), 1] as Mesh3d['color'], origin: r.origin, doubleSided: false, triangleEdges: false, capGroup: 'sim-stock' }));
}

export const wholeTitle = (plan: WholePlan): string => `면 ${fmtInt(plan.rows.length)}개에서 깎은 것을 한 소재에서 모두 걷어 낸 모양입니다.`;

/** 빼놓은 것(없으면 빈 목록) */
export function wholeLeft(plan: WholePlan): string[] {
  const { turned, apart } = plan;
  return [
    ...(turned.length ? [`회전축만 돌린 면 ${fmtInt(turned.length)}개(절삭 이동 ${fmtInt(sum(turned))}개)는 뺐습니다. 부품의 어디를 깎는지는 기계의 도는 중심을 알아야 합니다. 도는 중심이 프로그램 원점이면 정보 탭에서 「회전축 감기」를 켜면 함께 합칩니다.`] : []),
    ...(apart.length ? [`작업 좌표계가 다른 면 ${fmtInt(apart.length)}개(절삭 이동 ${fmtInt(sum(apart))}개)는 뺐습니다. 두 좌표계 사이의 거리는 프로그램에 없습니다.`] : []),
  ];
}

/** 깎기 탭: 합친 면의 목록과 어림의 크기. name = 면 이름, tinted = 색을 칠했나, cell = 셈한 칸(아직이면 null) */
export function wholeNodes(plan: WholePlan, name: (r: FaceRow) => string, tinted: boolean, cell: number | null, unit: string): HTMLElement[] {
  const p = (cls: string, text: string): HTMLElement => h('p', { class: cls }, text);
  const css = (k: number): string => `background:rgb(${rgbOf(k, tinted).map((v) => Math.round(v * 255)).join(' ')})`;
  const list = h('ul', { class: 'warn-list' });
  // 면이 아주 많으면 절삭이 많은 것부터 스물만 이름을 적는다(색은 어차피 여덟)
  const most = new Set([...plan.rows].sort((a, b) => b.cuts - a.cuts).slice(0, 20));
  plan.rows.forEach((r, k) => {
    if (most.has(r)) list.append(h('li', { class: 'hint' }, h('span', { class: 'swatch', 'aria-hidden': 'true', style: css(k) }), ' ', h('span', {}, name(r)), ' · ', h('span', {}, `절삭 이동 ${fmtInt(r.cuts)}개`)));
  });
  return [
    p('sim-block', wholeTitle(plan)),
    list,
    ...(plan.rows.length > most.size ? [p('hint', `절삭이 적은 면 ${fmtInt(plan.rows.length - most.size)}개는 목록에 넣지 않았습니다.`)] : []),
    ...wholeLeft(plan).map((t) => p('sim-block', t)),
    ...(cell === null ? [] : [p('hint', `어림의 크기: 칸이 ${fmtNum(cell)} ${unit}라 벽은 칸 하나 안에서 비스듬하고, 두 면이 만나는 모서리는 ${fmtNum(cell * 2)} ${unit}까지 무디거나 어긋날 수 있습니다. 그보다 얇은 턱은 남은 살이 아닐 수 있습니다.`)]),
    p('hint', '재생 자리와 상관없이 프로그램을 끝까지 깎은 모양입니다.'),
    p('hint', '급속과 자루·홀더가 소재에 닿는지는 그 순간까지 모든 면에서 깎인 소재로 봅니다.'),
    ...(cell === null ? [] : [p('hint', `다른 면이 깎은 벽에 ${fmtNum(cell)} ${unit}보다 얕게 닿는 곳은 놓칠 수 있습니다.`)]),
  ];
}
