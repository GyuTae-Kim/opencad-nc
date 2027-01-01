/**
 * 650차: 도면의 포켓과 바깥 둘레를 지은 프로그램에서, 공구가 들어가지 못해 남은 귀를 「남은 살 깎기」(rest.ts)로 잇는다(순수 셈 — 화면은 src/app/craft-ui.ts와 src/app/rest-ui.ts).
 * 지은 글은 공구의 가운데 길이라 rest.ts는 귀의 본래 모양을 모른다. 여기서는 도면의 선이 그 모양이므로 그대로 건넨다.
 *
 * 붙임살을 둔 가공은 잇지 않는다: 남긴 붙임살도 벽에 붙은 살이라 함께 깎는다.
 */
import { lowOf, type CraftCut, type CraftJob } from './craft';
import type { CraftText } from './craft-write';
import type { RestRim } from './rest';

const follows = (job: CraftJob, c: CraftCut): boolean => ((p) => (p.kind === 'cavity' || p.kind === 'outline') && !p.draw!.tabs)(job.parts[c.part]!);
/** 이을 귀가 있는 가공들 */
export const restParts = (job: CraftJob, cuts: readonly CraftCut[]): number[] => cuts.flatMap((c) => (follows(job, c) && c.draw!.left.length ? [c.part] : []));

/** 지은 글의 줄마다, 그 줄들이 따라 돈 도면의 윤곽 */
export function restRims(job: CraftJob, cuts: readonly CraftCut[], made: Pick<CraftText, 'blocks'>): RestRim[] {
  return made.blocks.flatMap(({ part, from, to }) => {
    const p = job.parts[part]!;
    const c = cuts.find((q) => q.part === part)!;
    if (!follows(job, c)) return [];
    // 도면의 윤곽은 모두 반시계로 돈다: 포켓은 왼쪽(안)에, 바깥 둘레와 섬은 오른쪽(밖)에 공구가 있다
    const floor = lowOf(p, c);
    const rim = (side: 1 | -1) => (e: RestRim['e']): RestRim => ({ e, side, floor, from, to, r: p.tool.dia / 2, leave: p.leave });
    return [...p.draw!.loops.flat().map(rim(p.kind === 'cavity' ? 1 : -1)), ...p.draw!.islands.flat().map(rim(-1))];
  });
}
