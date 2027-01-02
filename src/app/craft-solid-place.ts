/** 661차: 3D 모형을 작업 좌표로 놓기 — 위로 올 면과 90° 돌림(shape-setup.ts의 것), 사람이 고른 단위, 모형의 왼쪽 앞 귀와 가장 높은 데가 올 자리 */
import type { StlLook, TargetUnit } from '../sim/target';
import { poseOf } from './shape-setup';

const MM: Readonly<Record<TargetUnit, number>> = { mm: 1, inch: 25.4, cm: 10, m: 1000, micron: 0.001, ft: 304.8 };
/** 파일의 수에 곱하면 새 프로그램의 단위가 된다 */
export const scaleOf = (unit: TargetUnit, inch: boolean): number => (unit === (inch ? 'inch' : 'mm') ? 1 : MM[unit] / (inch ? 25.4 : 1));
/** 돌린 뒤의 X · Y · Z를 모형의 좌표로 적은 행 셋 */
export const turnRows = (up: number, spin: number): number[] => poseOf({ up, turn: spin });
/** 모형의 수 → 작업 좌표(3 × 3과 옮김). at = 왼쪽 앞 귀의 X · Y와 가장 높은 데의 Z */
export function seatSolid(look: Pick<StlLook, 'min' | 'max'>, rows: readonly number[], scale: number, at: readonly [number, number, number]): { m: number[]; min: number[]; max: number[] } {
  const shift = [at[0] - scale * look.min[0]!, at[1] - scale * look.min[1]!, at[2] - scale * look.max[2]!];
  return { m: [...rows.map((v) => v * scale), ...shift], min: look.min.map((v, k) => v * scale + shift[k]!), max: look.max.map((v, k) => v * scale + shift[k]!) };
}
