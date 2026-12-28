/**
 * 측정 붙잡기 다듬기(3D 뷰어 코어 0.14.0·0.15.0·0.18.0 setMeasureSnap({ refine }) — 측정 도구 조각, 순수 함수).
 *
 * 장면은 원호(G2/G3·나선, 판재 윤곽 호, 반경 보정 경로의 호, 구멍 테두리)와 스플라인(G5·G5.1·G5.2/G5.3)을 짧은 직선 토막으로 그리므로
 * 코어가 고른 수직 발('perpendicular' — 첫 점에서 커서 둘레 토막으로 내린 발), 붙잡지 않은 토막 위 점('onEdge'),
 * 코어 토막 가운데 점('midpoint' — 이 앱은 코어 midpoints를 켜지 않아 오지 않지만 받으면), 두 토막의 교차점('intersection' — 0.15.0)은
 * 토막 위, 곧 곡선에서 처짐만큼 안쪽에 찍힌다. 여기서 그 토막이 놓인 곡선을 찾아 정확한 곡선 위 점으로 옮긴다(받을지는 코어가 화면 붙잡기 거리로 정한다).
 * - 곡선 찾기: NC 공구 경로 토막(선분 묶음 nc-cut-…)은 이동 번호(segmentIds)로 원호 이동이나 스플라인 조각(해석기 스플라인 표),
 *   보정 경로(nc-comp)는 그 이동의 보정 조각 가운데 토막 두 끝이 놓인 호, 판재는 붙잡기 표(`${묶음 id}#${번호}`)의 요소 가운데 토막 두 끝이
 *   놓인 호. 판 외곽선·포켓 둘레·구멍 테두리는 그물 윤곽선(위·아래 고리)이라 그물 id로 붙잡기 표의 둘레 호(outlines — 평면·나눈 각은 outlineForms)에서 찾는다.
 *   토막 두 끝이 곡선 위(장면 float32 반올림 안)가 아니면 다듬지 않는다(직선·다른 모양)
 * - 찾는 범위: 코어 점의 곡선 위 자리 둘레(원호는 양옆 토막 둘씩, 스플라인은 그 조각과 양옆 조각) — 구간 나눔으로 시작값을 고르고 뉴턴(curve.ts)
 * - 수직 발: 첫 점에서 곡선에 내린 발 가운데 코어 발에 가장 가까운 것(첫 점이 원의 축 위 — 원 중심 등 — 이면 어디나 발이라 코어 점에 가장 가까운 곡선 위 점).
 *   발이 그 범위에 없으면(곡선 끝 밖) null. 종류·토막·코어 점·첫 점으로만 정하고 커서 광선은 쓰지 않는다
 *   (코어 0.15.0의 열린 수직 발 — 첫 점에서 토막에 내린 발이 토막 밖이라 코어 점이 토막 끝 — 도 같은 식으로 풀린다)
 * - 토막 위 점: 커서 광선에 가장 가까운 곡선 위 점. 토막 가운데 점: 토막 두 끝 매개변수 가운데의 곡선 위 점
 * - 교차점(17차): 두 토막이 놓인 요소(원호·스플라인과 곧은 요소 — 직선 이동·보정 경로의 직선 조각·판재 윤곽의 직선 요소, 둘레 호를 적은 그물의 곧은 모서리,
 *   19차부터 윤곽선이 모두 곧은 그물 — 직사각형 판·홈·각진 포켓 — 의 모서리)의
 *   정확한 3D 교차점(intersect.ts). 허용치 tol = 1e-6 × (1 + 좌표 크기 + 두 토막 길이 합) — 그보다 떨어져 지나가면 null
 * - 축과 선분의 교차(20차 — 코어 0.18.0 'axisEdge', 첫 점 축과 끌어온 축): 축 직선(c.line)과 토막이 놓인 곡선(원호·스플라인 — 곧은 요소는 null)의
 *   정확한 교차점을 축 직선 위로 내린 자리(코어 acceptOnLine이 축에서 화면 반 화소 넘게 벗어난 점은 버린다). 허용치는 교차점과 같은 꼴(토막 하나).
 *   22차(코어 0.20.0): 같은 계산이 직선이 토막과 만나지 않고 그 활꼴(현과 곡선 사이)만 지나는 열린 후보(c.open — 축이 곡선 평면을 뚫는 점)와
 *   축이 아닌 잠근 선(나란함·수직·접선 — c.line.axis 없음)도 푼다. 직선의 지나는 점·방향만 읽는다
 *   35차(코어 0.33.0 refineEnds): 켠 선이 꺾은선 꼭짓점을 화면 반 화소 안으로 지날 때 코어가 그 꼭짓점의 두 토막을 같은 꼴('axisEdge'·open,
 *   point = 꼭짓점을 그 선에 내린 발)로 묻는다 — 같은 계산이 그대로 푼다(곧은 토막은 null — 끝점 그대로)
 * - 모르는 종류는 null — 코어 점 그대로
 * - 축·잠근 선이 면을 뚫는 점(21차 — 코어 0.19.0 refineFace 'axisFace', 첫 점 축·끌어온 축·잠근 선, 22차부터 기운 잠근 선도): 판재 그물의 원기둥 벽(구멍 벽·둥근 포켓 벽·
 *   판 외곽선 둥근 모서리 — 붙잡기 표의 둘레 호 위·아래 고리 한 쌍, panelWalls)을 나눈 삼각형 위 코어 점을 그 직선과 원기둥의 정확한 교차점으로(refineFaceSnap)
 * 결과는 넘긴 값(종류·점·토막·첫 점·광선)과 문서 자료로만 정해진다(코어가 같은 입력이면 다시 부르지 않는다).
 */
import type { MeasureSnapOptions, SnapRefineFaceInput, SnapRefineInput, SnapSegment } from 'opencad-viewer3d';
import { MOVE_ARC, bentArcOf, ncPathSetId } from '../model';
import type { PanelSnapTable } from '../scene';
import { closestToRay, footsFrom, nearestOn, type Curve, type V3 } from './curve';
import { dist3, intersectSides, lineSide, type Side } from './intersect';
import { g1CurvePieces } from './g1curve';
import { arcCurve, arcShape, arcWorld, compArcs, compPiecesOf, panelArcsOf, pointTol, shapeChords, shapeNearest, shapeOf, type ArcShape } from './tangent';
import { splineCurve, splineNearest, splineOfMove } from './spline';
import { moveSnapPoints, panelCenters, panelSnapPoints, type ArcCenters, type SnapMoves } from './snap';

/**
 * 측정 추론 붙잡기(코어 setMeasureSnap({ inference })): 교차점·수직 발·축 방향(0.9.0), 나란함·Shift 잠금(0.10.0).
 * 216차: 이 조각(측정 도구)만 써 measure.ts(첫 화면 조각)에서 옮겼다 — 시험은 이 모듈에서 가져온다.
 * Shift는 0.12.0부터 모서리 끝에서 그 모서리를 따라 가리킨 점 붙잡기도 그 모서리 방향으로 잠근다.
 * 0.16.0 끌어온 축(track): 마우스·펜이 점 붙잡기 위에 0.5초 머문 점(최근 셋)을 지나는 X·Y·Z축과, 첫 점 축 위에서 그 점과 나란한 자리에도 붙는다.
 * 손가락은 머무르지 않는다 — 길게 누르기는 정밀 조준(aim.ts)이 쓰므로 따로 주지 않고, 조준 십자선(펜 포인터)을 점 위에 멈추면 마우스처럼 기억한다.
 * 0.18.0 axisEdges: 첫 점 X·Y·Z축이 공구 경로·판재 윤곽·모서리선과 만나는 점(원호·스플라인이면 refine.ts가 곡선 위로 — 'axisEdge').
 * axisFaces: 첫 점 축·끌어온 축이 소재(Heidenhain BLK FORM 공작물·판·포켓·홈·구멍·깎기 시뮬레이션 소재) 그물 면을 뚫는 점
 * (판재 구멍 벽·둥근 포켓 벽·판 외곽선 둥근 모서리 같은 원기둥 벽은 refine.ts가 원기둥 위로 — refineFace 'axisFace', 그 밖의 곡면은 나눈 삼각형 위 점).
 * 0.19.0 lockEdges·lockFaces: 잠근 동안(Shift·화살표·잠금 단추) 잠근 선이 공구 경로·윤곽선과 만나는 점·소재 면을 뚫는 점(잠근 축이면 같은 다듬기로 곡선·원기둥 위).
 * 0.20.0: 나란함·수직·접선으로 잠근 선도 같은 다듬기로 곡선·원기둥 위, 축·잠근 선이 꺾은선 토막과 만나지 않고 그 활꼴만 지나면(다른 깊이의 원호·나선·스플라인을
 * 뚫는 축 등) 열린 후보로 곡선 위 교차(refine.ts — 새 선택 없이 refine을 준 앱이면 코어가 부른다)
 * 0.21.0 lockTracks: 잠근 동안 잠근 선이 끌어온 점(track — 머문 점)의 X·Y·Z축과 만나는 점, 축으로 잠갔으면 잠근 축 위 끌어온 점과 나란한 자리에도 붙는다
 * (잠근 동안 끌어온 축은 이 선택으로만 온다 — 끄면 22차까지처럼 잠근 선 위 커서 자리).
 * 0.22.0: 축·잠근 선이 원기둥 벽 삼각형을 비켜 가며 원기둥만 뚫는 자리도 refineFace('axisFace', open)로 곡면 위 교차(새 선택 없음).
 * 0.21.0 refineFace 'onFace'(붙잡지 않은 면 위 점 — 커서 광선)와 0.23.0 반투명 판 너머 고르기(throughTranslucent)는 refine.ts의 붙잡기 선택이 켠다
 */
export const MEASURE_INFERENCE = { intersections: true, perpendicular: true, axes: true, parallel: true, lock: true, track: true, axisEdges: true, axisFaces: true, lockEdges: true, lockFaces: true, lockTracks: true } as const;

/** 장면의 기본 호 나누기 각(scene.ts — 판재 장면은 늘 이것, NC 장면은 meta.arcAngle) */
const ARC_ANGLE = Math.PI / 36;

type Ends = readonly (readonly number[])[];

/** 토막 두 끝이 원호 모양 g 위에 있는지(장면 float32 반올림 안 — 그 호를 나눈 현) */
const onArc = (g: ArcShape, ends: Ends): boolean => !ends.some((e) => shapeNearest(g, e).dist > 4 * pointTol(e));

/**
 * 원호 모양 g 위에 토막 두 끝이 있으면(장면 반올림 안) 그 요소: 찾기 범위는 코어 점 둘레(양옆 토막 둘씩 — 나눈 각은 모양에 적힌 각, 없으면 maxAngle).
 * 평면 위의 고른 원호면 원(교차점을 식으로)
 */
function arcSide(g: ArcShape, ends: Ends, point: readonly number[], maxAngle: number, key: string): Side | null {
  if (!onArc(g, ends)) return null;
  const n = shapeChords(g, maxAngle);
  const f0 = shapeNearest(g, point).f;
  const s: V3 = [g.s[0]!, g.s[1]!, g.s[2]!];
  const e: V3 = [g.e[0]!, g.e[1]!, g.e[2]!];
  const side: Side = { c: arcCurve(g), lo: Math.max(0, f0 - 2 / n), hi: Math.min(1, f0 + 2 / n), key, ends: [arcWorld(g, s), arcWorld(g, e)], dist: (p) => shapeNearest(g, p).dist };
  if (Math.abs(e[g.a2] - s[g.a2]) <= 1e-9 * (1 + Math.abs(s[g.a2])) && Math.abs(g.r1 - g.r0) <= 1e-9 * (1 + g.r0)) {
    const c: V3 = [0, 0, 0];
    c[g.a0] = g.cu;
    c[g.a1] = g.cv;
    c[g.a2] = s[g.a2];
    const nv: V3 = [0, 0, 0];
    nv[g.a2] = 1;
    side.circle = { c: arcWorld(g, c), n: arcWorld(g, nv), r: g.r0 };
  }
  return side;
}

/** 곧은 요소 a → b 위에 토막 두 끝이 있으면(장면 반올림 안) 그 요소 */
function straightSide(a: V3, b: V3, ends: Ends, key: string): Side | null {
  const s = lineSide(a, b, key);
  if (!s) return null;
  for (const e of ends) if (s.dist(e) > 4 * pointTol(e)) return null;
  return s;
}

/**
 * NC 공구 경로 토막(이동 i)이 놓인 요소: 원호 이동이면 그 원호, 스플라인 조각이면 그 곡선(찾기 범위는 그 조각과 양옆 조각).
 * lines면 곧은 이동(이송·급속·드릴 — 그 이동이 그려지는 묶음의 토막)도
 */
function ncSide(nc: SnapMoves, s: SnapSegment, point: readonly number[], maxAngle: number, lines: boolean): Side | null {
  const m = nc.moves;
  const i = s.index;
  if (!(i >= 0 && i < m.count)) return null;
  if (/^nc-cut-/.test(s.id)) {
    // 575차: 나눈 원호의 조각도 그 처음 원호(열쇠는 첫 조각 — 같은 원호의 조각끼리는 같은 요소)
    const b = bentArcOf(nc.bentArcs, i);
    if (m.kind[i] === MOVE_ARC || b >= 0) {
      const g = arcShape(nc, i);
      return g && arcSide(g, s.ends, point, maxAngle, `m${b < 0 ? i : nc.bentArcs!.move[b]}`);
    }
    const k = splineOfMove(nc.splines, i);
    if (k >= 0) {
      const c = splineCurve(nc.splines!, k, m.points);
      if (!c) return null;
      const j = i - c.move;
      return {
        c,
        lo: c.piece(Math.max(0, j - 1))[0],
        hi: c.piece(Math.min(c.moves - 1, j + 1))[1],
        key: `s${k}`,
        ends: [c.at(c.lo), c.at(c.hi)],
        dist: (p) => splineNearest(c, p, m.points).dist,
      };
    }
  }
  if (!lines || m.kind[i] === MOVE_ARC || ncPathSetId(m.kind[i]!, m.flags[i]!, m.tool[i]!) !== s.id) return null;
  const p = m.points;
  const o = i * 3;
  return straightSide([p[o]!, p[o + 1]!, p[o + 2]!], [p[o + 3]!, p[o + 4]!, p[o + 5]!], s.ends, `m${i}`);
}

/** 보정 경로 토막(이동 i의 보정 조각 가운데 토막 두 끝이 놓인 호 — lines면 직선 조각도) */
function compSide(nc: SnapMoves, s: SnapSegment, point: readonly number[], maxAngle: number, lines: boolean): Side | null {
  const c = nc.comp;
  if (!c) return null;
  const [lo, hi] = compPiecesOf(c, s.index);
  const arcs = compArcs(c);
  for (let k = lo; k < hi; k++) {
    const o = k * 6;
    const g = arcs[k];
    let side: Side | null = null;
    if (g) side = arcSide(g, s.ends, point, maxAngle, `c${k}`);
    else if (lines && c.kind[k] !== 1) side = straightSide([c.points[o]!, c.points[o + 1]!, c.points[o + 2]!], [c.points[o + 3]!, c.points[o + 4]!, c.points[o + 5]!], s.ends, `c${k}`);
    if (side) return side;
  }
  return null;
}

/**
 * 판재 윤곽 토막이 놓인 요소: 선분 묶음은 붙잡기 표의 요소(paths — 호, lines면 직선 요소도) 가운데 토막 두 끝이 놓인 것,
 * 그물 윤곽선(판 외곽선·포켓 둘레·구멍 테두리)은 둘레 호(outlines). 둘레 호를 적은 그물의 다른 윤곽선과 윤곽선이 모두 곧은 그물
 * (straight — 직사각형 판, 홈·각진 포켓, 19차)의 윤곽선은 곧은 모서리라 lines면 토막 그대로. 그 밖의 그물(기울어진 구멍 등 — 곡면일 수 있다)은 null
 */
function panelSide(t: PanelSnapTable, s: SnapSegment, point: readonly number[], lines: boolean): Side | null {
  const ends = s.ends;
  if (s.kind === 'edge') {
    const arcs = panelArcsOf(t, `edge:${s.id}`);
    for (let k = 0; k < arcs.length; k++) {
      const r = arcSide(arcs[k]!, ends, point, ARC_ANGLE, `e:${s.id}:${k}`);
      if (r) return r;
    }
    return lines && (t.outlines?.has(s.id) || t.straight?.has(s.id)) ? lineSide([...ends[0]] as V3, [...ends[1]] as V3, `e:${s.id}#${s.raw}`) : null;
  }
  const key = `${s.id}#${s.index}`;
  const el = t.paths.get(key);
  if (!el) return null;
  for (let i = 0; i + 9 <= el.length; i += 9) {
    const a: V3 = [el[i]!, el[i + 1]!, el[i + 2]!];
    const b: V3 = [el[i + 3]!, el[i + 4]!, el[i + 5]!];
    const sweep = el[i + 8]!;
    let r: Side | null = null;
    if (sweep) {
      const g = shapeOf(a, b, 0, 1, 2, el[i + 6]!, el[i + 7]!, sweep);
      r = g && Number.isFinite(g.r0 + g.r1 + g.t0) ? arcSide(g, ends, point, ARC_ANGLE, `p:${key}:${i / 9}`) : null;
    } else if (lines) r = straightSide(a, b, ends, `p:${key}:${i / 9}`);
    if (r) return r;
  }
  return null;
}

/** 토막이 놓인 요소(NC 이동·보정 경로·판재 붙잡기 표). lines면 곧은 요소도(교차점), 아니면 곡선만(0.14.0 종류) */
function sideOf(s: SnapSegment, src: SnapMoves | PanelSnapTable, point: readonly number[], arcAngle: number, lines: boolean): Side | null {
  if (!('moves' in src)) return panelSide(src, s, point, lines);
  if (s.kind !== 'line') return null;
  if (s.id === 'nc-comp') return compSide(src, s, point, arcAngle, lines);
  return ncSide(src, s, point, arcAngle, lines);
}

/** 코어 교차점 → 두 요소의 정확한 교차점(intersect.ts). 허용치는 좌표 크기와 두 토막 길이로 */
function refineIntersection(c: SnapRefineInput, src: SnapMoves | PanelSnapTable, arcAngle: number): V3 | null {
  const o = c.other;
  if (!o) return null;
  const A = sideOf(c.segment, src, c.point, arcAngle, true);
  const B = A && sideOf(o, src, c.point, arcAngle, true);
  if (!A || !B) return null;
  let mag = 0;
  for (const p of [c.point, ...c.segment.ends, ...o.ends]) mag = Math.max(mag, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  const len = dist3(c.segment.ends[0], c.segment.ends[1]) + dist3(o.ends[0], o.ends[1]);
  const tol = 1e-6 * (1 + mag + len);
  // 꺾은선 교차점(넓힌 교차는 두 토막 사이 가운데)은 곡선 교차점에서 토막 길이 안쪽이다 — 그보다 먼 답은 다른 교차
  return intersectSides(A, B, c.point, tol, 1e-4 * len, len + tol);
}

/**
 * 코어 축과 선분의 교차('axisEdge' — 0.18.0, 첫 점 축 axisEdges·끌어온 축 track) → 축 직선(c.line)과 토막이 놓인 곡선(원호·나선·보정 경로 호·
 * 판재 윤곽 호·판 외곽선·포켓 둘레·구멍 테두리의 호·스플라인)의 정확한 교차점을 축 직선 위로 내린 자리(세계 축이면 지나는 점과 남은 두 좌표가 같다).
 * 축 직선은 코어 점 둘레 ±2 × (토막 길이 + tol)의 곧은 요소로 두고 교차점(intersect.ts — 직선과 원은 식, 나선·스플라인은 두 매개변수 뉴턴)과 같은 허용치로 푼다.
 * 꺾은선이 축과 만나는 토막의 곡선 조각(현과 호가 두르는 활꼴)을 축이 지나므로 곡선 교차점은 코어 점에서 토막 길이 안이다 — 그보다 멀면 null.
 * 곧은 요소(직선 이동·곧은 모서리 — 코어 점이 정확하다)·모르는 묶음·만나지 않으면(축이 곡선 평면 밖으로 tol 넘게 지나감) null.
 * 코어 0.20.0의 열린 후보(c.open — 직선이 토막과 3D로 만나지 않고 활꼴만 지난다, 코어 점 = 직선 위에서 토막에 가장 가까운 점)와 축이 아닌 잠근 선
 * (c.line.axis 없음)도 그대로 푼다: 곡선 평면을 뚫는 직선이면 lineCircle의 평면 교차·나선·스플라인은 두 매개변수 뉴턴, 평면 안에서 활꼴을 두 번 지나면 코어 점에 가까운 근.
 * 받을지(그 토막 범위 안·현에서 0.1 × 토막 길이 안)는 코어가 정한다.
 * 36차: 코어 0.33.0 refineEnds의 꼭짓점 후보는 코어 점이 꼭짓점에서 선에 내린 발이라, 선이 꼭짓점 접선과 나란히 스치면 두 근(꼭짓점 양쪽 토막 위)에서 거의 같은 거리다.
 * 가까운 근이 반올림으로 이웃 토막 쪽이면 코어가 그 토막 범위 밖이라 받지 않아 다듬기가 빠졌다(잠근 Y가 원 왼쪽 꼭짓점을 스칠 때 — 커서 쪽 토막만 묻는다).
 * 그래서 고른 근이 이 토막 범위 밖이면 토막 가운데에 가까운 근으로 다시 풀고, 그 근이 범위 안이면 그것을 준다(범위 안 근이 있던 자리는 그대로)
 */
function refineAxisEdge(c: SnapRefineInput, src: SnapMoves | PanelSnapTable, arcAngle: number): V3 | null {
  const l = c.line;
  if (!l) return null;
  const o = l.origin;
  const n = Math.hypot(l.dir[0], l.dir[1], l.dir[2]);
  if (!(n > 0) || !o.every(Number.isFinite)) return null;
  const e: V3 = [l.dir[0] / n, l.dir[1] / n, l.dir[2] / n];
  const B = sideOf(c.segment, src, c.point, arcAngle, false);
  if (!B) return null;
  let mag = 0;
  for (const p of [c.point, o, ...c.segment.ends]) mag = Math.max(mag, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  const len = dist3(c.segment.ends[0], c.segment.ends[1]);
  const tol = 1e-6 * (1 + mag + len);
  // 축 직선 위 자리 t(지나는 점 기준)와 그 점 — 세계 축이면 남은 두 좌표는 o 그대로(0 × t)
  const along = (t: number): V3 => [o[0] + e[0] * t, o[1] + e[1] * t, o[2] + e[2] * t];
  const t0 = (c.point[0] - o[0]) * e[0] + (c.point[1] - o[1]) * e[1] + (c.point[2] - o[2]) * e[2];
  const h = 2 * (len + tol);
  const A = lineSide(along(t0 - h), along(t0 + h), 'axis');
  if (!A) return null;
  let X = intersectSides(A, B, c.point, tol, tol, len + tol);
  const [a, b] = c.segment.ends;
  const g = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const gg = g[0]! * g[0]! + g[1]! * g[1]! + g[2]! * g[2]!;
  // 그 토막 범위 안(토막에 내린 자리가 두 끝 사이)
  const inSeg = (p: readonly number[]): boolean => {
    const u = ((p[0]! - a[0]) * g[0]! + (p[1]! - a[1]) * g[1]! + (p[2]! - a[2]) * g[2]!) / gg;
    return u >= -1e-9 && u <= 1 + 1e-9;
  };
  if (X && gg > 0 && !inSeg(X)) {
    const Y = intersectSides(A, B, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], tol, tol, len + tol);
    if (Y && inSeg(Y)) X = Y;
  }
  return X && along((X[0] - o[0]) * e[0] + (X[1] - o[1]) * e[1] + (X[2] - o[2]) * e[2]);
}

/**
 * 코어가 고른 점(c)을 곡선 위로 다듬은 세계 점. 다듬을 곡선이 없으면(직선·모르는 묶음·발이 곡선 밖·만나지 않는 교차) null — 코어 점 그대로.
 * src = NC 이동(원호·스플라인·보정 경로)이나 판재 붙잡기 표, arcAngle = 장면이 쓴 호 나누기 각(scene.meta.arcAngle)
 */
export function refineSnap(c: SnapRefineInput, src: SnapMoves | PanelSnapTable, arcAngle = ARC_ANGLE): V3 | null {
  // 아는 종류만 푼다 — 교차점은 두 요소를 함께, 축과 선분의 교차는 축 직선과 곡선을, 코어가 뒤에 더하는 종류는 코어 점 그대로(모서리 위 점처럼 풀지 않는다)
  const kind = c.kind as string;
  if (kind === 'intersection') return refineIntersection(c, src, arcAngle);
  if (kind === 'axisEdge') return refineAxisEdge(c, src, arcAngle);
  if (kind !== 'onEdge' && kind !== 'midpoint' && kind !== 'perpendicular') return null;
  const s = c.segment;
  const ends = s.ends;
  const t = sideOf(s, src, c.point, arcAngle, false);
  if (!t) return null;
  const { c: curve, lo, hi } = t;
  switch (kind) {
    case 'onEdge':
      return curve.at(closestToRay(curve, c.ray.origin, c.ray.dir, lo, hi).u);
    case 'midpoint': {
      const a = nearestOn(curve, ends[0], lo, hi).u;
      const b = nearestOn(curve, ends[1], lo, hi).u;
      return curve.at((a + b) / 2);
    }
    default:
      return footOn(curve, c.point, c.first, lo, hi);
  }
}

/**
 * 수직 발: 첫 점에서 곡선에 내린 발 가운데 코어 점(토막 위 발 — 열린 수직 발이면 토막 끝)에 가장 가까운 것.
 * 종류·토막·코어 점·첫 점만으로 정한다(커서 광선은 쓰지 않는다 — 코어 0.15.0이 열린 후보를 광선 없이 기억한다). 첫 점이 원의 축 위(중심 등)면
 * 곡선 위 어디나 발이라 코어 점에 가장 가까운 곡선 위 점. 발이 범위에 없으면 null
 */
function footOn(curve: Curve, point: readonly number[], first: readonly number[] | null, lo: number, hi: number): V3 | null {
  if (!first) return null;
  const ds = [lo, (lo + hi) / 2, hi].map((u) => {
    const p = curve.at(u);
    return Math.hypot(p[0] - first[0]!, p[1] - first[1]!, p[2] - first[2]!);
  });
  if (Math.max(...ds) - Math.min(...ds) <= 1e-9 * (1 + Math.max(...ds))) return curve.at(nearestOn(curve, point, lo, hi).u);
  let best: V3 | null = null;
  let bestD = Infinity;
  for (const u of footsFrom(curve, first, lo, hi)) {
    const p = curve.at(u);
    const d = Math.hypot(p[0] - point[0]!, p[1] - point[1]!, p[2] - point[2]!);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * 판재 그물 둘레의 원기둥 벽 하나(panelWalls): 둘레 호(평면 축 a0·a1, 법선 축 a2 — 기둥을 민 방향)의 중심 (cu, cv)·반지름 r·시작 각 t0·부호 있는 중심각,
 * 벽의 높이 범위(a2 좌표 lo~hi — 위·아래 고리의 높이), 장면이 그 호를 나눈 토막 하나의 반각(half)
 */
export interface PanelWall {
  a0: number;
  a1: number;
  a2: number;
  cu: number;
  cv: number;
  r: number;
  t0: number;
  sweep: number;
  lo: number;
  hi: number;
  half: number;
}

const wallCache = new WeakMap<PanelSnapTable, Map<string, PanelWall[]>>();

/**
 * 그물 id의 원기둥 벽(표·그물마다 한 번): 붙잡기 표의 둘레 호(outlines — 판 외곽선·포켓 둘레·구멍 테두리는 기둥의 위·아래 고리를 둘 다 적는다)에서
 * 평면·중심·반지름·시작 각·중심각이 같고 높이(a2)만 다른 호를 한 벽으로 묶는다(높이가 하나뿐인 호는 벽을 모른다). 호 평면 위의 고른 원호만(나선·반지름이 바뀌는 호는 뺀다).
 * 벽 사이 면(위·아랫면, 곧은 옆면)은 평면이라 여기 없다
 */
export function panelWalls(t: PanelSnapTable, id: string): PanelWall[] {
  let m = wallCache.get(t);
  if (!m) wallCache.set(t, (m = new Map()));
  let out = m.get(id);
  if (out) return out;
  const groups = new Map<string, { g: ArcShape; zs: number[] }>();
  for (const g of panelArcsOf(t, `edge:${id}`)) {
    const z = g.s[g.a2]!;
    if (Math.abs(g.e[g.a2]! - z) > pointTol(g.s) || Math.abs(g.r1 - g.r0) > pointTol(g.s) || !(g.r0 > 0)) continue;
    const key = [g.a2, g.cu, g.cv, g.r0, g.t0, g.sweep].map((x) => x.toPrecision(12)).join('|');
    const k = groups.get(key);
    if (k) k.zs.push(z);
    else groups.set(key, { g, zs: [z] });
  }
  out = [];
  for (const { g, zs } of groups.values()) {
    // 390차: 높이 수는 둘레 호 수(파일)가 정한다 — 펼침 인자(Safari 65,536개 한도)로 넘기지 않음
    // 645차: arrays.ts의 minOf·maxOf와 같은 셈(그 작은 조각이 첫 화면의 나눠 받기 목록에 따로 들지 않게)
    let [lo, hi] = [Infinity, -Infinity];
    for (const z of zs) [lo, hi] = [Math.min(lo, z), Math.max(hi, z)];
    if (!(hi - lo > pointTol(g.s))) continue;
    out.push({ a0: g.a0, a1: g.a1, a2: g.a2, cu: g.cu, cv: g.cv, r: g.r0, t0: g.t0, sweep: g.sweep, lo, hi, half: Math.abs(g.sweep) / shapeChords(g, ARC_ANGLE) / 2 });
  }
  m.set(id, out);
  return out;
}

/** 각 a가 벽의 호 안(시작 각에서 중심각 쪽으로, 허용 각 tol)인지 — 한 바퀴 원은 늘 */
function inWall(w: PanelWall, a: number, tol: number): boolean {
  const span = Math.abs(w.sweep);
  if (span >= 2 * Math.PI - 1e-9) return true;
  const TAU = 2 * Math.PI;
  let d = (((a - w.t0) * Math.sign(w.sweep)) % TAU + TAU) % TAU;
  if (d > TAU - tol) d -= TAU;
  return d >= -tol && d <= span + tol;
}

/** 두 각 사이(0~π) */
function angleGap(a: number, b: number): number {
  const TAU = 2 * Math.PI;
  const d = (((a - b) % TAU) + TAU) % TAU;
  return d > Math.PI ? TAU - d : d;
}

/** 60차: 두 법선(길이는 상관없다)이 다른 평면 방향인지 — 곡면 벽의 이웃 칸은 2 × 반각만큼 기울어 있다 */
function otherPlane(a: readonly number[], b: readonly number[]): boolean {
  const la = Math.hypot(a[0]!, a[1]!, a[2]!);
  const lb = Math.hypot(b[0]!, b[1]!, b[2]!);
  if (!(la > 0) || !(lb > 0)) return false;
  return Math.abs(a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!) < la * lb * (1 - 1e-9);
}

/**
 * 60차: 벽 w에서 법선 m(길이는 상관없다)인 평면이 코어 점 p(단면 자리 pu·pv)에서 lim 안을 지나는 그 벽의 칸(현 평면 — 기둥 축에서 r·cos(반각))이면
 * 그 칸의 가운데 각(법선을 p 쪽으로), 아니면 null. 기둥 방향 성분이 있는 평면(윗면·바닥 등)은 null
 */
function cellMid(w: PanelWall, m: readonly number[], pu: number, pv: number, lim: number): number | null {
  const ml = Math.hypot(m[0]!, m[1]!, m[2]!);
  const l = Math.hypot(m[w.a0]!, m[w.a1]!);
  if (!(ml > 0) || Math.abs(m[w.a2]!) > 1e-3 * ml || !(l > 0.5 * ml)) return null;
  let ux = m[w.a0]! / l;
  let uy = m[w.a1]! / l;
  if (ux * pu + uy * pv < 0) {
    ux = -ux;
    uy = -uy;
  }
  return Math.abs(ux * pu + uy * pv - w.r * Math.cos(w.half)) <= lim ? Math.atan2(uy, ux) : null;
}

/**
 * 축·잠근 선이 면을 뚫는 점 다듬기(코어 0.19.0 refineFace 'axisFace' — 첫 점 축·끌어온 축 axisFaces, 잠근 선 lockFaces — 0.20.0부터 축이 아닌 잠근 선도):
 * 코어 점(직선 c.line과 삼각형 평면의 교차)이 판재 그물의 원기둥 벽(panelWalls)을 나눈 삼각형 위면, 그 직선과 원기둥의 정확한 교차점 가운데 그 현 바깥쪽(활꼴 쪽)의 것.
 * - 벽 찾기: 면 법선이 기둥 방향(a2)에 수직이고(옆면), 코어 점의 높이가 벽 범위 안, 중심에서 거리가 현(r·cos 반각)과 호(r) 사이, 각이 호 안,
 *   면 법선이 그 자리 반지름 방향에서 반각 안(삼각형이 그 호를 나눈 현의 것). 윗면·아랫면(법선이 a2), 곧은 옆면, 모르는 그물(공작물·깎기 시뮬레이션 소재·
 *   기울어진 구멍)은 null — 평면이면 코어 점이 이미 정확하다
 * - 교차: 직선을 기둥 단면 평면(a0·a1)에 비추면 원과 직선의 교차(이차식 — 판별식은 r² − (중심에서 직선까지 거리)²로 셈 오차 없이)이고, 높이 a2는 그 매개변수로
 *   직선을 따라간 자리다. 세계 축은 기둥 방향과 나란하거나(그 벽을 따라가는 선 — 한 점으로 뚫지 않는다, null) 수직이라 남은 두 좌표가 지나는 점 그대로다.
 *   22차(코어 0.20.0 — 나란함·수직·접선·앱이 정한 방향으로 잠근 선, line.axis 없음): 기운 직선도 같은 식으로 풀고, 뚫는 점의 높이가 벽 범위 안이어야 한다.
 *   기둥 방향과 거의 나란한 직선(비춘 방향 길이² 1e-9 이하)은 null
 * - 고르는 것: 현은 원 안쪽이라 코어 점은 원 안이고 두 근은 그 양쪽이다. 직선은 원과 현 사이 활꼴을 지나 현에 닿으므로 참 점은 코어 점에서 바깥(그 자리
 *   반지름 방향)으로 간 근 — 다른 근은 원을 가로지른 맞은편 벽이다. 그 자리 각이 호 안(둥근 모서리 끝을 넘으면 곧은 옆면 쪽이라 null)이고 코어 점에서 반지름 안
 * 허용치는 좌표 크기의 1e-6 × 4(장면 float32 반올림 — pointTol). 여러 벽에 맞으면(구멍 여럿) 코어 점에 가장 가까운 답.
 * 코어는 받은 점이 코어 점에서 붙잡기 거리(화면) 밖이면 버린다(벽을 거의 스치는 직선)
 *
 * 25차(23차 준비분 — 코어 0.21.0 'onFace', 붙잡지 않은 그물 면 위 점, c.line = 커서 광선): 커서 광선이 원기둥 벽을 나눈 삼각형을 맞은 점(c.point)을 같은 벽 찾기·같은 교차식으로
 * 광선과 원기둥의 교차점으로 옮긴다. 고르는 근도 같다(코어 점에서 바깥쪽 — 볼록한 둥근 모서리는 광선이 먼저 닿는 앞쪽 근, 구멍·포켓처럼 오목한 벽은 맞은편 벽을 지나
 * 광선이 나가는 근이 그쪽이다). 바깥쪽 근이 둘이면(벽을 거의 스치는 광선) 광선을 따라 먼저 닿는 근, 여러 벽이면 광선 쪽 첫 근.
 * 받을지(광선 위 자리가 맞은 삼각형 가장 긴 변의 0.1배 안, 눈 뒤·가까운 면 앞이 아님)는 코어 acceptOnFace가 정한다. 평면 면·모르는 그물은 null
 *
 * 25차(코어 0.22.0 면의 열린 교차 — 'axisFace'의 open): 축·잠근 선이 벽 삼각형을 비켜 가며 그 현과 호 사이(활꼴)만 지나 원기둥을 뚫는 자리. c.point는 코어 점이 아니라
 * 선 위에서 그 삼각형 무게중심에 가장 가까운 점(힌트)이라 원기둥 밖일 수 있고(선이 호 꼭대기를 아주 얕게 스치면 무게중심 쪽 힌트가 두 근 바깥), 두 근이
 * 모두 그 현 위일 수 있다. 그래서 열린 후보만 따로 본다(그 밖의 길은 위 그대로):
 * - 벽 찾기: 현은 면 법선(반지름 방향 — 눈 쪽이면 뒤집는다)으로 찾는다. 법선 방향이 호 안이고, 힌트가 벽 높이 안·중심에서 현(r·cos 반각)과 r ÷ cos(반각 × 2) 사이·
 *   법선 방향에서 반각 × 2 안이어야 한다(무게중심은 현의 각 범위 안이고 힌트는 거기서 선을 따라 조금 비켜 있다).
 *   37차: 기둥 방향으로 긴 벽(누운 구멍)을 비스듬한 선이 스치면 힌트가 선을 따라 멀리 비켜 그 둘레 밖이라, 그때는 선이 단면에서 그 현의 가운데 각을 지나는 자리로
 *   같은 둘레·높이를 본다(힌트가 둘레 안이던 자리는 그대로)
 * - 고르는 것: 그 현의 각 범위(법선 방향 ± 반각) 안의 근 가운데 힌트에 가까운 것. 22차까지의 길(코어 점에서 바깥쪽 근)로는 힌트가 원기둥 밖이면 null이었다.
 *   커서 광선은 보지 않는다 — 코어가 결과를 커서 광선 없는 열쇠(종류·힌트·면·선·첫 점)로 기억하므로 같은 입력에는 늘 같은 답이어야 한다.
 *   그래서 두 근이 한 삼각형 위면 힌트 쪽 근 하나만 붙었다(코어 0.22.0·0.23.0).
 *   27차(코어 0.24.0 면의 열린 교차 둘째 힌트): 선이 그 삼각형 위 곡면 조각을 두 번 지날 수 있으면 코어가 그 조각의 두 끝을 힌트로 더 부른다.
 *   그 끝도 현의 각 범위 둘레(중심에서 r·cos 반각~r ÷ cos(반각 × 2), 법선 방향에서 반각 × 2 안)라 같은 길로 풀려 각 끝에 가까운 근이 따로 온다 — 두 근 모두 붙는다
 * 받을지(그 삼각형 위 곡면 조각 자리·커서 붙잡기 거리 안·가림)는 코어가 정한다
 *
 * 57차(벽을 스치는 선의 닫힌 코어 점): 선이 구멍 벽을 반지름의 0.2~2% 안쪽으로 스치면 코어는 그 선과 커서 아래 칸 평면의 교차를 다시 맞춰 화면 반 화소(코어 meetTol)
 * 안의 이웃 칸으로 받는다(0.18.0 axisFaceSnap). 그 점 X는 앞서 맞은 칸(커서 아래 칸)의 평면을 꼭짓점 너머로 늘인 자리라 받은 칸 평면 밖·원기둥 밖(ρ = r + 0.003~0.012)이어서
 * 원 안만 받던 이 길이 null을 주고 현 위 "면 위"로 남았다(56차 판재 구멍 측정 탐색 — 263,898곳 가운데 같은 칸 162곳·이웃 칸 69곳).
 * 57차는 X에서 원에 그은 접선 길이 √(ρ² − r²)가 그 현의 반 길이(r·sin 반각) 안이면 X 쪽 근을 받았다(반지름에 비춘 문턱).
 *
 * 60차(코어 0.55.0 plane·tol): 코어가 X를 구한 평면(c.plane)과 받은 자리 허용치(c.tol — 그 깊이 화면 반 화소)를 함께 넘긴다. plane이 받은 칸(c.face)의
 * 평면과 다르면 위 스침 자리다 — X는 코어 점을 구한 칸(A)의 평면을 꼭짓점 너머로 늘인 자리이고, 받은 칸(B) 위 점이 X에서 c.tol 안이다. 그런 선은 원기둥에 거의
 * 닿듯 지나 B의 현을 뚫거나, 현을 지나지 않고 A·B 꼭짓점 둘레나 한 칸의 활꼴(현과 호 사이)만 지난다(판재 구멍 측정 탐색의 스침 330곳 — 현을 뚫음 157,
 * 현 평면과의 교차가 B 바로 밖 107, 선이 B의 현과 나란함 58). 어느 꼴이든 선이 그 둘레에서 원기둥을 뚫는 점은 두 칸(A·B)의 각 범위 안 근이다.
 * 그래서 B의 현 평면에서 X가 c.tol(+ 좌표 반올림 허용 tol) 안이면(코어가 B로 받은 근거 — 아니면 이 벽의 칸이 아니다), A가 같은 벽의 칸이면(X가 그 현 평면 위) A와 B,
 * 아니면 B의 각 범위(± 반각) 안 근 가운데 X에 가까운 것을 준다. 그 탐색에서 고른 근은 X에서 c.tol의 2.8배 안(0.098 mm)이고 다른 근은 c.tol의 16배 넘게 멀다.
 * 57차 접선 길이 문턱(반지름 비율)은 뺐다 — plane이 없거나 받은 칸과 같은 평면이면 56차 길 그대로(원기둥 밖 코어 점은 받지 않는다 — 같은 평면이면 X는 받은 칸 위
 * 점에서 c.tol 안이라 처짐만큼 원기둥 밖으로 나가지 않는다). 받을지(코어 점에서 화면 붙잡기 거리 안·그 칸 조각 자리)는 코어가 정한다
 */
export function refineFaceSnap(c: SnapRefineFaceInput, t: PanelSnapTable): V3 | null {
  // 코어가 뒤에 더하는 종류는 문자열로 견줘 null(코어 점 그대로)
  const kind: string = c.kind;
  if (kind !== 'axisFace' && kind !== 'onFace') return null;
  const ray = kind === 'onFace';
  const open = !ray && !!c.open;
  const walls = panelWalls(t, c.face.id);
  if (!walls.length) return null;
  const p = c.point;
  const n = c.face.normal;
  const o = c.line.origin;
  const dl = Math.hypot(c.line.dir[0], c.line.dir[1], c.line.dir[2]);
  if (!(dl > 0) || !o.every(Number.isFinite) || !p.every(Number.isFinite)) return null;
  const d: V3 = [c.line.dir[0] / dl, c.line.dir[1] / dl, c.line.dir[2] / dl];
  const tol = 4 * pointTol(p);
  // 60차: 닫힌 'axisFace'의 코어 점을 구한 평면(코어 0.55.0 plane)이 받은 칸 평면과 다르면 스침 자리(머리글)
  const plane = !ray && !open && c.plane && otherPlane(c.plane.normal, n) ? c.plane : null;
  let best: V3 | null = null;
  // 축·잠근 선은 코어 점(열린 후보는 힌트)에 가까운 근, 커서 광선은 광선을 따라 먼저 닿는 근(광선 매개변수)
  let bestD = Infinity;
  for (const w of walls) {
    const { a0, a1, a2, r } = w;
    if (Math.abs(n[a2]) > 1e-3) continue;
    const inH = (q: readonly number[]): boolean => q[a2]! >= w.lo - tol && q[a2]! <= w.hi + tol;
    if (!open && !inH(p)) continue;
    const pu = p[a0] - w.cu;
    const pv = p[a1] - w.cv;
    const rho = Math.hypot(pu, pv);
    const nl = Math.hypot(n[a0], n[a1]);
    // 단면 평면에 비춘 직선 (ou, ov) + s(du, dv): |·|² = r² — 높이는 o[a2] + s·d[a2](세계 축이 기둥에 수직이면 d[a2] = 0이라 지나는 점 그대로)
    const ou = o[a0] - w.cu;
    const ov = o[a1] - w.cv;
    const du = d[a0];
    const dv = d[a1];
    // 열린 후보: 그 현의 가운데 각(면 법선 — 바깥쪽으로)
    let mid = 0;
    // 60차 스침: 받은 칸과 코어 점을 구한 칸(같은 벽의 칸일 때)의 가운데 각
    let mids: number[] | null = null;
    if (plane) {
      // 코어는 받은 칸 위 점이 코어 점에서 c.tol 안일 때 받는다 — 코어 점이 받은 칸 현 평면에서 c.tol(+ 좌표 반올림 허용)보다 멀면 이 벽의 칸이 아니다
      const lim = (c.tol ?? 0) + tol;
      const mb = cellMid(w, n, pu, pv, lim);
      if (mb === null || !inWall(w, mb, tol / r)) continue;
      const ma = cellMid(w, plane.normal, pu, pv, tol);
      mids = ma === null ? [mb] : [mb, ma];
    } else if (open) {
      if (!(nl > 0.5)) continue;
      mid = Math.atan2(n[a1], n[a0]) + (n[a0] * pu + n[a1] * pv < 0 ? Math.PI : 0);
      if (!inWall(w, mid, tol / r)) continue;
      // 힌트(단면 자리)가 그 현 둘레 — 현(r·cos 반각)과 r ÷ cos(반각 × 2) 사이, 법선 방향에서 반각 × 2 안
      const lensNear = (u: number, v: number): boolean => {
        const rr = Math.hypot(u, v);
        return rr <= r / Math.cos(2 * w.half) + tol && rr >= r * Math.cos(w.half) - tol && angleGap(Math.atan2(v, u), mid) <= 2 * w.half + tol / r;
      };
      if (!(inH(p) && lensNear(pu, pv))) {
        // 37차: 무게중심 쪽 힌트는 벽이 기둥 방향으로 길고(누운 구멍) 선이 기둥 방향과 비스듬하면 선을 따라 멀리 비켜 그 둘레 밖이다(코어 0.34.0이 구멍 안 아주 가까이 본
        // 벽에서 열린 후보를 넘겨도 누운 구멍은 여기서 null이었다). 그때는 선이 단면에서 그 현의 가운데 각을 지나는 자리로 같은 둘레·높이를 본다(근은 그대로 힌트에 가까운 것)
        const cm = Math.cos(mid);
        const sm = Math.sin(mid);
        const den = du * sm - dv * cm;
        if (!(Math.abs(den) > 1e-9)) continue;
        const s = (ov * cm - ou * sm) / den;
        const q: V3 = [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s];
        const qu = ou + s * du;
        const qv = ov + s * dv;
        if (!(qu * cm + qv * sm > 0) || !inH(q) || !lensNear(qu, qv)) continue;
      }
    } else {
      // 코어 점이 그 현과 호 사이·면 법선에서 반각 안
      if (rho > r + tol || rho < r * Math.cos(w.half) - tol || !inWall(w, Math.atan2(pv, pu), tol / r)) continue;
      if (!(nl > 0.5) || Math.abs(n[a0] * pu + n[a1] * pv) < nl * rho * (Math.cos(w.half) - 1e-6)) continue;
    }
    const A = du * du + dv * dv;
    const cr = ou * dv - ov * du;
    const disc = A * r * r - cr * cr;
    if (!(A > 1e-9) || disc < 0) continue;
    const B = ou * du + ov * dv;
    const sq = Math.sqrt(disc);
    for (const s of [(-B - sq) / A, (-B + sq) / A]) {
      const q: V3 = [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s];
      // 뚫는 점이 벽 높이 안, 코어 점에서 바깥쪽(반지름 방향)으로 간 근만(열린 후보는 그 현의 각 범위 안 근)
      if (q[a2] < w.lo - tol || q[a2] > w.hi + tol) continue;
      const qa = Math.atan2(q[a1] - w.cv, q[a0] - w.cu);
      if (open) {
        if (angleGap(qa, mid) > w.half + tol / r || !inWall(w, qa, tol / r)) continue;
        const k = dist3(q, p);
        if (k < bestD) {
          bestD = k;
          best = q;
        }
        continue;
      }
      // 60차 스침: 두 칸의 각 범위 안 근 가운데 코어 점에 가까운 것
      if (mids) {
        if (!mids.some((m) => angleGap(qa, m) <= w.half + tol / r) || !inWall(w, qa, tol / r)) continue;
        const k = dist3(q, p);
        if (k <= r && k < bestD) {
          bestD = k;
          best = q;
        }
        continue;
      }
      if (((q[a0] - p[a0]) * pu + (q[a1] - p[a1]) * pv) / rho < -tol) continue;
      if (!inWall(w, qa, tol / r)) continue;
      const e = dist3(q, p);
      const key = ray ? s : e;
      if (e <= r && key < bestD) {
        bestD = key;
        best = q;
      }
    }
  }
  return best;
}

/**
 * 끌어온 점 나란함·수직의 기준 선분 거르기(30차 — 코어 0.28.0 inference.trackDirs { edge }): 커서가 지나간 선분·윤곽선 s가 곧은 요소일 때만 true.
 * 원호·나선·스플라인 이동, 보정 경로의 호, 판재 윤곽의 호와 판 외곽선·포켓 둘레·구멍 테두리의 호는 짧은 현으로 나눠 그리므로 그 현을 지나면
 * 곡선과 상관없는 현의 방향이 기준이 된다(29차 탐색 — 구멍 중심을 끌어온 뒤 둘레를 훑으면 엉뚱한 방향에 붙음). 받지 않으면 코어가 앞서 받은 기준을 남긴다.
 * - NC: 공구 경로 묶음(nc-cut-·nc-drill-·nc-rapid·nc-machine — 그 이동이 그려지는 묶음일 때)은 이동 번호(segmentIds)로 — 원호 이동도 스플라인 조각도 아니면
 *   곧은 이동이다(장면은 원호 이동만 여러 토막으로 나눈다). 보정 경로(nc-comp)는 그 이동의 보정 조각 가운데 토막 두 끝이 놓인 조각이 직선일 때.
 *   그 밖의 묶음(선반 회전축)은 받지 않는다.
 *   34차: 곧은 이동이어도 G1으로 풀어 쓴 곡선 토막(CAM 곡선·회전축 감기·평면이 다른 원호를 나눈 조각 — g1curve.ts 판정)이면 받지 않는다(그 이동의 보정 경로도)
 * - 판재: 선분 묶음(윤곽 가공·가공 없는 윤곽)은 붙잡기 표의 요소 가운데 토막이 놓인 것이 직선일 때(시작 깊이 선·모서리 띠처럼 표에 없는 토막은 받지 않는다).
 *   그물 윤곽선은 그 그물 둘레 호(outlines) 위가 아니고 곧은 모서리를 아는 그물(둘레 호를 적은 그물·윤곽선이 모두 곧은 그물 straight)일 때.
 *   그 밖의 그물(앱이 모양을 모르는 것)은 받지 않는다
 * 커서가 새 선분을 지날 때마다 불리므로(바로 앞과 같은 선분은 코어가 다시 묻지 않는다) 표 찾기와 토막 두 끝의 곡선 거리만 본다
 * (곡선 토막 표는 처음 물을 때 이동 표마다 한 번 셈한다 — 이동 20만 개에 수십 ms)
 */
export function trackDirEdge(src: SnapMoves | PanelSnapTable): (s: SnapSegment) => boolean {
  if ('moves' in src) {
    const m = src.moves;
    let curve: Uint8Array | null = null;
    return (s) => {
      const i = s.index;
      if (s.kind !== 'line' || !(i >= 0 && i < m.count)) return false;
      if ((curve ??= g1CurvePieces(src))[i]) return false;
      if (s.id === 'nc-comp') {
        const c = src.comp;
        if (!c) return false;
        const [lo, hi] = compPiecesOf(c, i);
        const arcs = compArcs(c);
        for (let k = lo; k < hi; k++) {
          const g = arcs[k];
          if (g) {
            if (onArc(g, s.ends)) return false;
          } else if (c.kind[k] !== 1 && straightSide(compEnd(c.points, k, 0), compEnd(c.points, k, 3), s.ends, '')) return true;
        }
        return false;
      }
      return m.kind[i] !== MOVE_ARC && splineOfMove(src.splines, i) < 0 && bentArcOf(src.bentArcs, i) < 0 && ncPathSetId(m.kind[i]!, m.flags[i]!, m.tool[i]!) === s.id;
    };
  }
  const t = src;
  return (s) => {
    const ends = s.ends;
    if (s.kind === 'edge') {
      for (const g of panelArcsOf(t, `edge:${s.id}`)) if (onArc(g, ends)) return false;
      return !!(t.outlines?.has(s.id) || t.straight?.has(s.id));
    }
    const el = t.paths.get(`${s.id}#${s.index}`);
    if (!el) return false;
    for (let i = 0; i + 9 <= el.length; i += 9) {
      const a: V3 = [el[i]!, el[i + 1]!, el[i + 2]!];
      const b: V3 = [el[i + 3]!, el[i + 4]!, el[i + 5]!];
      const sweep = el[i + 8]!;
      if (sweep) {
        const g = shapeOf(a, b, 0, 1, 2, el[i + 6]!, el[i + 7]!, sweep);
        if (g && Number.isFinite(g.r0 + g.r1 + g.t0) && onArc(g, ends)) return false;
      } else if (straightSide(a, b, ends, '')) return true;
    }
    return false;
  };
}

/** 보정 조각 k의 시작(o = 0)·끝(o = 3) */
const compEnd = (p: Float64Array, k: number, o: number): V3 => [p[k * 6 + o]!, p[k * 6 + o + 1]!, p[k * 6 + o + 2]!];

/**
 * 앱(app.ts syncMeasureSnap)이 NC 문서를 재는 동안 코어에 주는 붙잡기 선택: 원호 중심(늘 후보 — 재생 중 한도), 고른 이동의 가운데 점·중심
 * (snap.ts moveSnapPoints), 추론 붙잡기, 곡선 위로 다듬기(refineSnap). 시험도 같은 것을 쓴다.
 * 25차(코어 0.23.0 throughTranslucent): 측정 점 고르기가 반투명 그물(공작물 상자 — 투명도 0.22)의 면을 지나 그 뒤 불투명 그물 면을 고른다.
 * 뒤에 불투명 그물이 없으면 예전처럼 공작물 면이다(깎기 시뮬레이션은 공작물 상자를 빼고 불투명 소재를 그린다).
 * 30차(코어 0.28.0 inference.trackDirs { edge }): 끌어온 점에서 지나간 곧은 경로 선분과 나란한 선·수직인 선에도 붙는다(원호·나선·스플라인을 나눈 현은 기준이 아니다 — trackDirEdge)
 * 31차(코어 0.29.0 trackDirs { meets }): 그 선이 첫 점 축·첫 점의 나란함·다른 끌어온 점의 축·커서 둘레 경로·커서 아래 소재 면과 만나는 점에도 붙는다
 * (원호·나선·스플라인 경로와 만나는 점은 refineSnap 'axisEdge'가 곡선 위로). 첫 점 나란함(0.10.0)의 기준도 같은 거르기로 곧은 경로만 받는다(inference.parallelEdge)
 * NC 문서에는 refineFace가 없어 안내 선의 면의 열린 교차(코어 0.32.0 openFaces — 34차)는 주지 않는다.
 * 34차: G1으로 풀어 쓴 곡선 토막(CAM 곡선·회전축 감기·평면이 다른 원호를 나눈 조각)도 두 기준에서 뺀다(trackDirEdge — g1curve.ts)
 * 35차(코어 0.33.0 refineEnds — 30차부터 요청): 켠 선(첫 점 축·끌어온 축·끌어온 점 안내 선·잠근 선)이 원호·나선·스플라인을 나눈 꺾은선 꼭짓점을
 * 그 깊이에서 화면 반 화소 안으로 지나면 그 꼭짓점의 두 토막도 refineSnap('axisEdge'·open)에 물어, 곡선과의 정확한 교차가 꼭짓점에서 반 화소 넘게
 * 떨어져 있으면 꼭짓점(끝점)보다 먼저 붙는다(원호 꼭대기를 스치는 축 — 23차 재현의 남은 단). 곧은 이동의 꼭짓점은 앱이 null이라 끝점 그대로다
 * 109차(코어 0.116.0 tabCycle): 마우스 미리 보기 자리에 후보(끝점·중간점·중심·교차점·축 등)가 둘 이상 겹치면 캔버스 Tab·Shift+Tab이 그 후보를 돌리고
 * 누르면 보인 후보를 찍는다. 돌리는 중 Esc는 돌리기만 푼다(측정 지우기보다 먼저 — 코어). 후보가 하나·없으면 Tab은 초점 이동 그대로다(가두지 않는다).
 * 앱 창 키 듣기는 캔버스 Tab을 받지 않고(keys.ts keyAction null), 캔버스 Esc는 측정 중이면 앱이 아무것도 하지 않아 코어가 먼저 받는다. 툴팁은 코어 미리 보기 알림으로 따라온다
 */
export function ncSnapOptions(nc: SnapMoves, centers: ArcCenters, limit: number | null = null, arcAngle?: number): MeasureSnapOptions {
  return { points: centers.points, pointsFor: (p) => moveSnapPoints(p, nc), inference: trackInference(trackDirEdge(nc)), limit, refine: (c) => refineSnap(c, nc, arcAngle), refineEnds: true, throughTranslucent: true, tabCycle: true };
}

/**
 * 추론 붙잡기: 기준 선분 거르기를 준 끌어온 점 나란함·수직과 그 선이 만나는 점(31차 — 코어 0.29.0 trackDirs { edge, meets }), 첫 점 나란함의 기준 거르기(parallelEdge).
 * 두 거르기에 같은 함수를 주면 코어가 같은 선분을 한 번만 묻는다. 첫 점 나란함의 기준이 원호·구멍 테두리를 나눈 현이면 첫 점에서 그 현과 나란한 엉뚱한 방향에 붙었다
 * (31차 탐색 — 실제 판재 구멍 중심을 첫 점으로 둘레를 훑은 3,584곳 가운데 '나란한 방향' 54곳이 모두 현 기준). 원호 접선 잠금(tangent.ts)·모서리 끝 방향 잠금은 이 기준과 따로다.
 * 32차(코어 0.30.0 meets { guides }): 두 끌어온 점의 나란한 선·수직인 선끼리 만나는 점(같은 기준 모서리로 그은 기운 사각형의 구석)에도 붙는다.
 * 정확한 직선끼리라 다듬지 않고, 첫 점을 지나는 선이 아니라 Shift·잠금 단추로 잠그지 않는다.
 * 33차(코어 0.31.0 meets { open }): 그 선이 곡선(원호·나선·스플라인 경로, 판재 윤곽 호·구멍 테두리)을 나눈 토막과 3D로 만나지 않고 그 활꼴(현과 곡선 사이)만
 * 지나는 자리 — 곡선 평면을 비스듬히 뚫는 선(두 깊이 원호와 경사 진입), 같은 평면에서 곡선에 거의 닿듯 지나는 선 — 에서도 곡선 위 교차점에 붙는다.
 * 코어가 refine을 'axisEdge'·open: true(축 이름 없는 안내 선)로 부르고 refineAxisEdge가 이미 그 꼴을 곡선 위로 푼다. 이름은 0.29.0 만나는 점과 같다('… · 모서리 위')
 * 34차(코어 0.32.0 meets { openFaces } — 판재만, faces): 그 선이 원기둥 벽(구멍·둥근 포켓 벽, 판 외곽선 둥근 모서리)을 나눈 삼각형을 비켜 가며 벽 곡면만 뚫는 자리
 * (벽에 거의 닿듯 지나는 선)에서도 원기둥 위 교차점에 붙는다. 코어가 refineFace를 'axisFace'·open: true로 부르고 refineFaceSnap이 이미 그 꼴(22차 축의 면의 열린 교차)을 푼다.
 * 이름은 0.29.0 만나는 점의 면과 같다('… · 면 위')
 * 109차(코어 0.115.0 perpendicularDirs): 첫 점에서 지나간 곧은 모서리(첫 점 나란함과 같은 기준 — 같은 거르기)에 수직인 방향에도 붙는다(SketchUp 「모서리에 수직」).
 * 코어 값은 수직 발과 같은 'perpendicular'에 perpendicularDir이 실리고, 툴팁·결과 이름은 「모서리에 수직」으로 가른다(measure-lock.ts PERPENDICULAR_DIR_LABEL).
 * Shift·화살표 ↓·잠금 단추는 그 방향으로 잠근다(잠금 이름은 수직 발과 같은 「수직 방향으로 잠금」). MEASURE_INFERENCE(앱 전체 기본 — 이 모듈 위, 216차에 measure.ts에서 옮김)가 아니라 여기서 켠다
 */
const trackInference = (edge: (s: SnapSegment) => boolean, faces = false): MeasureSnapOptions['inference'] => ({
  ...MEASURE_INFERENCE,
  parallelEdge: edge,
  perpendicularDirs: true,
  trackDirs: { edge, meets: faces ? { guides: true, open: true, openFaces: true } : { guides: true, open: true } },
});

/**
 * 판재(MPR·PGI·XML) 문서의 붙잡기 선택: 윤곽·판 외곽선의 원호 중심·원형 포켓 중심, 고른 윤곽 요소(판 외곽선·포켓 둘레·구멍 테두리의 호 포함)의
 * 가운데 점·중심, 추론 붙잡기, 호 위로 다듬기. 측정 중에는 그물 윤곽선(판·포켓·홈·구멍의 모서리 — 이미 그려 둔 선)도 고른다(edges).
 * 21차: 축이 구멍 벽·둥근 포켓 벽·판 외곽선 둥근 모서리를 뚫는 점은 원기둥 위로(refineFace — refineFaceSnap). 22차: 기운 잠근 선(코어 0.20.0)도.
 * 25차: 붙잡지 않은 커서가 원기둥 벽을 맞은 점도 원기둥 위로(코어 0.21.0 'onFace'), 측정 점 고르기가 반투명 판(투명도 0.35)을 지나
 * 그 뒤 불투명 그물(수직·수평 구멍 — 투명도 1)의 면을 고른다(코어 0.23.0 throughTranslucent — 판을 숨기지 않아도 판 너머 구멍 벽·바닥을 잰다).
 * 뒤에 불투명 그물이 없으면 예전처럼 가장 앞의 반투명 면(판)이다.
 * 27차(코어 0.24.0 setItemPickOpaque): 포켓·홈 그물은 반투명(0.75·0.85)으로 그리지만 앱이 장면마다 고르기에서 불투명으로 보게 해(app.ts applyDoc — doc.ts boardThrough)
 * 판 너머 포켓·홈 벽·윗면에서도 멈춘다. 판을 뺀 깎기 시뮬레이션 장면에서는 켜지 않아 예전처럼 겹친 그물을 지나 소재를 고른다.
 * 29차(코어 0.27.0 setItemPickThrough): 포켓·홈의 뚜껑(윗면 — doc.ts boardLid)은 지나가고 벽·바닥과 바닥에 뚫은 구멍에서 멈춘다.
 * 30차(코어 0.28.0 inference.trackDirs { edge }): 끌어온 점에서 지나간 곧은 윤곽 요소·모서리와 나란한 선·수직인 선에도 붙는다
 * (윤곽 호·판 외곽선·포켓 둘레·구멍 테두리의 호를 나눈 현은 기준이 아니다 — trackDirEdge)
 * 31차(코어 0.29.0 trackDirs { meets }): 그 선이 첫 점 축·첫 점의 나란함·다른 끌어온 점의 축·커서 둘레 윤곽선·커서 아래 그물 면과 만나는 점에도 붙는다
 * (구멍 테두리·윤곽 호는 refineSnap 'axisEdge', 구멍 벽·둥근 포켓 벽은 refineFaceSnap 'axisFace'로 곡선·원기둥 위로). 첫 점 나란함의 기준도 같은 거르기로
 * 곧은 윤곽 요소·모서리만 받는다(inference.parallelEdge)
 * 34차(코어 0.32.0 meets { openFaces }): 그 선이 원기둥 벽 삼각형을 비켜 가며 곡면만 뚫는 자리에서도 원기둥 위로(refineFaceSnap — 축의 면의 열린 교차와 같은 셈)
 * 35차(코어 0.33.0 refineEnds): 켠 선이 구멍 테두리·윤곽 호·판 외곽선 둥근 모서리를 나눈 꺾은선 꼭짓점을 반 화소 안으로 지나면 그 꼭짓점의 두 토막도
 * refineSnap에 물어 호 위 교차가 꼭짓점보다 먼저다(ncSnapOptions와 같다). 판 모서리처럼 곧은 꼭짓점은 끝점 그대로다.
 * 코어 0.33.0은 원근으로 아주 가까이 확대해 벽 칸의 꼭짓점이 눈 뒤로 넘어가도 그 칸을 면의 열린 교차 후보로 모은다(선택 없이 — 앱 할 일 없음)
 * 55차(코어 0.39.0 refineSnapToExact): 선이 구멍 벽 칸·테두리 현을 얕게 뚫는 자리에서 커서가 그물 교차 X 쪽이라 원기둥 위 교차 Q가 커서에서 붙잡기 거리 밖이면
 * 현 위 "면 위"(다듬지 않음)로 남던 자리를, X와 Q가 같은 칸·토막의 같은 교차이고 화면 30화소(붙잡기 거리의 3배) 안이면 Q로 옮긴다.
 * 판재 구멍 측정 탐색(합성 판 구멍 7개·실제 판재 구멍 14개, 263,898곳)에서 켜면 379곳이 현 위 "면 위" → 그 선의 원기둥 위 교차, 10곳이 축 위 커서 자리 → 그 선과
 * 벽의 정확한 교차(테두리 위)로 바뀌고 잃은 자리·엉뚱한 자리는 0이다. 다듬지 않은 현 위 "면 위"는 791 → 412곳(남은 곳은 모두 보통 거리, X와 Q 사이 17.3화소 안).
 * 남은 곳 가운데 408곳은 코어가 그 X로 이 refineFace(닫힌 'axisFace')를 불렀는데 refineFaceSnap이 null을 준 자리(Q가 X와 다른 칸인 221곳 포함 — 앱 쪽 남은 일),
 * 4곳만 Q를 줬는데 코어가 받지 않았다. G-code 공구 경로(ncSnapOptions)는 켜지 않는다(62차 — 합성 원호·반원·나선 288경우 23,328자리에서 끔·켬이 같고 다듬지 않은 현 위 자리가 없다)
 * 57차: 그 앱 null 가운데 231곳(같은 칸 162·다른 칸 69)은 벽을 스치는 선의 코어 점이 원기둥 밖(ρ = r + 0.003~0.012)이라 받지 않던 자리였다.
 * refineFaceSnap이 접선 길이가 현 반 길이 안인 원기둥 밖 코어 점을 받아 X 쪽 근을 주면서 같은 탐색에서 231곳 모두 현 위 "면 위" → 그 선의 원기둥 위 교차로 바뀌고
 * (잃은 자리·엉뚱한 자리 0, 그 밖에 바뀐 자리 0) 다듬지 않은 현 위 "면 위"는 412 → 181곳이다(판 윗면 25·구멍 끝면 152·코어가 받지 않은 같은 칸 짝 4)
 */
export function panelSnapOptions(t: PanelSnapTable): MeasureSnapOptions {
  return {
    points: panelCenters(t),
    pointsFor: (p) => panelSnapPoints(p, t),
    inference: trackInference(trackDirEdge(t), true),
    edges: true,
    refine: (c) => refineSnap(c, t),
    refineFace: (c) => refineFaceSnap(c, t),
    refineEnds: true,
    refineSnapToExact: true,
    throughTranslucent: true,
    // 109차(코어 0.116.0): 마우스 미리 보기 자리 후보를 Tab·Shift+Tab으로 돌리기(ncSnapOptions와 같다)
    tabCycle: true,
  };
}
