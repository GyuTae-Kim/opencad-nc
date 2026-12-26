/**
 * 630차: 합친 파일을 끝에서 처음으로 이어 다시 돌려도 같은가. 파일 하나로는 끝 → 처음의 이음이 보이지 않는다: 첫 프로그램이 G54를 적지 않고 뒤 프로그램이 G55로 끝나면, 리셋이 좌표계를 되돌리지 않는
 * 기계에서는 다음 번의 첫 부품이 둘째 부품의 자리에서 깎인다.
 *
 * 해석기가 끝난 상태 그대로 처음부터 한 번 더 돈 것(GcodeOptions.again)을 받아, 둘째로 돈 이동이 처음 돈 것과 하나하나 같은지 본다. 일의 양: 이동 수.
 */
import { FLAG_COMP_LEFT, FLAG_COMP_RIGHT, FLAG_MACHINE, FLAG_MACHINE_EST, FLAG_START_EST, FLAG_TOOL_LENGTH, MODAL_CSS, MOVE_ARC, MOVE_RAPID, type NcProgram } from './model';

/** 처음과 달라진 줄(-1 = 모름)과 무엇이 */
export interface Again {
  line: number;
  what: string;
}
const PARKED = FLAG_MACHINE | FLAG_MACHINE_EST;
const COMP = FLAG_COMP_LEFT | FLAG_COMP_RIGHT;

/** 다시 돌린 것이 같으면 null */
export function againDiffers(p: Pick<NcProgram, 'moves' | 'arcs' | 'css' | 'threads' | 'units' | 'again'>): Again | null {
  const { moves: m, arcs, css = [], threads = [] } = p;
  const at = p.again ?? 0;
  if (!at) return { line: -1, what: '다시 돌리기' };
  /** 처음 돈 것의 이동 수(둘 사이에 빈 이동 하나) */
  const count = at - 1;
  const tol = p.units === 'inch' ? 1e-7 : 1e-6;
  /** 이동마다 켜진 주속 · 한도를 차례로 읽는다 */
  const cssOf = (): ((i: number) => number) => {
    let k = -3;
    return (i) => {
      while (k + 3 < css.length && css[k + 3]! <= i) k += 3;
      return k;
    };
  };
  const [cssA, cssB] = [cssOf(), cssOf()];
  const inThread = (): ((i: number) => boolean) => {
    let k = 0;
    return (i) => {
      while (k < threads.length && threads[k + 1]! <= i) k += 2;
      return k < threads.length && threads[k]! <= i;
    };
  };
  const [threadA, threadB] = [inThread(), inThread()];
  for (let i = 0; i < count; i++) {
    const j = at + i;
    const diff = (what: string): Again => ({ line: m.line[i]!, what });
    if (j >= m.count) return diff('이동 수');
    if (m.line[i] !== m.line[j]) return { line: Math.min(m.line[i]!, m.line[j]!), what: '차례' };
    const kind = m.kind[i]!;
    if (kind !== m.kind[j]) return diff('이동 종류');
    const [fa, fb] = [m.flags[i]!, m.flags[j]!];
    if ((fa ^ fb) & (PARKED | FLAG_START_EST)) return diff('기계 좌표');
    // 기계 끝으로 보낸 이동은 켜 둔 것에 따라 달라지지 않는다
    if (fa & PARKED) continue;
    if (m.wcs[i] !== m.wcs[j]) return diff('작업 좌표계');
    const [a, b] = [i * 3, j * 3];
    const far = (k: number): boolean => Math.abs(m.points[a + k]! - m.points[b + k]!) > tol;
    // 처음 다가간 자리는 첫 이동의 출발점에만 있다(해석기는 어디서 오는지 모르는 급속을 이동으로 세지 않는다)
    if (!i && !(fa & FLAG_START_EST) && (far(0) || far(1) || far(2))) return diff('출발점');
    if (far(3) || far(4) || far(5)) return diff('끝점');
    if (kind === MOVE_RAPID) continue;
    if (m.tool[i] !== m.tool[j]) return diff('공구');
    if (Math.abs(m.feed[i]! - m.feed[j]!) > 1e-6 * Math.max(1, Math.abs(m.feed[i]!))) return diff('이송');
    if (fa !== fb || m.modal[i] !== m.modal[j]) return diff('상태');
    if (fa & FLAG_TOOL_LENGTH && m.hNum[i] !== m.hNum[j]) return diff('길이 보정');
    if (fa & COMP && m.dNum[i] !== m.dNum[j]) return diff('반경 보정');
    if (m.modal[i]! & MODAL_CSS) {
      const [u, v] = [cssA(i), cssB(j)];
      // 처음 프로그램에 한도가 없으면 뒤 프로그램의 것이 남는다: 지울 코드가 없어 조심할 것으로 말한다
      if ((css[u + 1] ?? 0) !== (css[v + 1] ?? 0) || (css[u + 2] && css[u + 2] !== css[v + 2]) || Math.sign(m.spindle[i]!) !== Math.sign(m.spindle[j]!)) return diff('주축');
    } else if (m.spindle[i] !== m.spindle[j]) return diff('주축');
    if (threadA(i) !== threadB(j)) return diff('나사');
    const [g, h] = [m.arc[i]!, m.arc[j]!];
    if (kind === MOVE_ARC && g >= 0 && h >= 0 && (arcs.plane[g] !== arcs.plane[h] || Math.abs(arcs.sweep[g]! - arcs.sweep[h]!) > 1e-6 || [0, 1, 2].some((k) => Math.abs(arcs.center[g * 3 + k]! - arcs.center[h * 3 + k]!) > tol))) return diff('원호');
  }
  return m.count === at + count ? null : { line: m.line[at + count] ?? -1, what: '이동 수' };
}
