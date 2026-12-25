/**
 * 610차: 재는 동안 코어에 줄 붙잡기를 문서와 재생 자리에 맞춘다(app.ts syncMeasureSnap의 몸통을 옮김 — 측정 도구 조각을 받은 뒤에만 쓰여 첫 화면 JS에서 뺐다).
 */
import type { Viewer3d } from 'opencad-viewer3d';
import { playPosition, type NcDoc } from './doc';
import { toast } from './dom';
import { ncSnapOptions, panelSnapOptions } from './refine';
import { arcCenters, arcCentersNotice, type ArcCenters } from './snap';

/** 원호 중심 붙잡기 점(해석 결과마다 한 번 — 측정을 처음 켤 때 만든다) */
const centers = new WeakMap<object, ArcCenters>();
/** 지금 코어에 준 측정 붙잡기(해석 결과가 같으면 다시 주지 않고, 재생 중에는 붙잡기 한도만 바꾼다) */
interface Given {
  src: object;
  limit: number | null;
}
const given = new WeakMap<Viewer3d, Given>();

export function syncSnap(v: Viewer3d, d: NcDoc | null): void {
  const nc = d?.nc;
  const panel = d && !nc ? (d.mpr?.snap ?? null) : null;
  const had = given.get(v);
  if (!d || (!nc && !panel) || !v.measureMode) {
    if (had) v.setMeasureSnap(null);
    given.delete(v);
    return;
  }
  if (panel) {
    if (had?.src === panel) return;
    given.set(v, { src: panel, limit: null });
    v.setMeasureSnap(panelSnapOptions(panel));
    return;
  }
  if (!nc) return;
  let c = centers.get(nc);
  if (!c) {
    centers.set(nc, (c = arcCenters(nc)));
    // 547차: 늘 후보 한도(snap.ts arcCenters 20만 — 메모리)를 넘으면 문서마다 한 번 알린다(전에는 말없이 거기까지라 뒤 원호의 중심에 왜 붙지 않는지 몰랐다)
    const note = arcCentersNotice(c);
    if (note) toast(note, 'info', 6000, undefined, true);
  }
  const pos = d.playSec === null ? null : playPosition(d);
  // 재생 중에는 그린 이동까지의 중심(차례 = 처음 그린 이동 번호 < 한도). 점 목록·색인은 문서마다 한 번만 주고 한도만 바꾼다(코어 0.10.0)
  const limit = pos && pos.move >= 0 ? pos.move + 1 : null;
  if (had?.src === nc) {
    if (had.limit === limit) return;
    // 코어가 그 커서 자리의 미리 보기를 다시 구하고, 값이 바뀌면 그 그림 뒤 알린다(0.103.0 onMeasureHoverChange — measure-lock.ts가 듣고 툴팁을 맞춘다, 99차)
    v.setMeasureSnapLimit(limit);
  } else {
    const angle = (d.scene.meta as { arcAngle?: unknown } | undefined)?.arcAngle;
    v.setMeasureSnap(ncSnapOptions(nc, c, limit, typeof angle === 'number' && angle > 0 ? angle : undefined));
  }
  given.set(v, { src: nc, limit });
}
