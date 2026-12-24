/** 591차: 견주기 탭을 쓰는 것들(프로그램 · 판재 · 묶음 · 목표 모양)이 함께 쓰는 틀 — 켜기와, 자리로 가는 강조 · 카메라 */
import type { CameraState } from 'opencad-viewer3d';
import { cameraBasis, dirToAngles, fitCamera } from 'opencad-viewer3d/camera';
import type { NcDoc } from './doc';
import type { InfoPanel } from './panel-info';

export function begin(p: InfoPanel, d: NcDoc, make: () => NonNullable<NcDoc['compare']>): void {
  if (p.doc !== d) return;
  const was = d.compare;
  was?.drop();
  const c = (d.compare = make());
  d.panelTab = 'cmp';
  // 앞 견주기의 덧그림은 바로 거둔다
  const v = p.host.viewer;
  if (was && v) p.host.applyDoc?.(d, v.getCamera());
  void c.start();
  p.render();
}

function same(a: CameraState, b: CameraState): boolean {
  const near = (x: number, y: number): boolean => Math.abs(x - y) <= 1e-4 * (1 + Math.abs(y));
  return near(a.distance, b.distance) && near(a.yaw, b.yaw) && near(a.pitch, b.pitch) && a.target.every((v, i) => near(v, b.target[i]!));
}

export class Spot {
  /** 자리를 오가기 전 화면과 마지막으로 옮겨 놓은 카메라(끌 때 되돌린다) */
  private before: CameraState | null = null;
  private gone: CameraState | null = null;
  constructor(private readonly p: InfoPanel) {}

  /** 선분을 강조하고(없으면 지우고) 그리로 카메라를 옮긴다. from = 그쪽에서 보아야 보이는 자리(592차: 아랫면이면 아래에서). lean = 600차: 그 방향에서 이만큼(탄젠트)까지만 비스듬히 */
  light(seg: readonly number[], origin: readonly number[], fly: boolean, from?: readonly number[] | null, lean?: number): void {
    const v = this.p.host.viewer;
    if (!v) return;
    v.setHighlightSegments(seg.length ? Float32Array.from(seg) : null, { width: 12, hidden: 0.2, color: [1, 0.78, 0.1, 0.38], origin: [...origin] as [number, number, number] });
    if (fly && seg.length) this.fly(seg, origin, from, lean);
  }

  private fly(seg: readonly number[], origin: readonly number[], from?: readonly number[] | null, lean?: number): void {
    const v = this.p.host.viewer!;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    seg.forEach((x, i) => {
      const a = i % 3;
      lo[a] = Math.min(lo[a]!, x + origin[a]!);
      hi[a] = Math.max(hi[a]!, x + origin[a]!);
    });
    // 아주 작은 차이도 둘레가 보이게(전체의 1/8 밑으로 당기지 않는다)
    const all = v.fitBounds;
    const pad = Math.max(...all.max.map((m, a) => m - all.min[a]!)) / 16;
    const box = { min: lo.map((x, a) => Math.min(x, (x + hi[a]!) / 2 - pad)), max: hi.map((x, a) => Math.max(x, (lo[a]! + x) / 2 + pad)) } as typeof all;
    let cam = v.getCamera();
    this.before ??= cam;
    if (from) {
      const { back } = cameraBasis(cam);
      const d = back.reduce((s, x, a) => s + x * from[a]!, 0);
      const aside = back.map((x, a) => x - d * from[a]!);
      const off = Math.hypot(aside[0]!, aside[1]!, aside[2]!);
      // 옆으로 돌린 쪽은 그대로 두고, 깊은 자리의 바닥이 보일 만큼만 비스듬히
      if (lean !== undefined && off > lean * d) cam = { ...cam, ...dirToAngles(from.map((x, a) => x + (lean * aside[a]!) / Math.max(off, 1e-9)) as typeof back) };
      // 면의 뒤쪽이거나 거의 옆이면 보는 방향을 그 면에 비춰 넘긴다(옆으로 돌린 것은 그대로)
      else if (lean === undefined && d < 0.2) cam = { ...cam, ...dirToAngles(back.map((x, a) => x + (Math.max(0.5, -d) - d) * from[a]!) as typeof back) };
    }
    this.gone = fitCamera(cam, box, v.canvas.width / v.canvas.height);
    void v.flyTo(this.gone);
  }

  /** 끈 뒤의 화면: 자리를 오가며 옮긴 카메라면(그 뒤 사용자가 돌리지 않았으면) 그 전으로 */
  back(): CameraState | null {
    const cam = this.p.host.viewer?.getCamera() ?? null;
    return this.before && this.gone && cam && same(cam, this.gone) ? this.before : cam;
  }
}
