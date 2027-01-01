/**
 * 656차: 관용 나사의 호칭과 규격의 표(순수 셈). 깎는 길은 craft-thread.ts, 도면의 글은 callout.ts, 칸은 src/app/craft-pipe-ui.ts다.
 *
 * | 글 | 나사 |
 * |---|---|
 * | `Rc1/4` · `PT1/4` · `1/4 BSPT` | 55도, 1/16 테이퍼(ISO 7-1). 구멍에 적힌 것이므로 안 나사다 |
 * | `Rp1/4` · `PS1/4` | 55도, 곧은 안 나사(ISO 7-1). 기본 치수는 G와 같고 공차가 다르다 |
 * | `G1/4` · `PF1/4` · `1/4 BSPP` | 55도, 곧은 나사(ISO 228-1) |
 * | `NPT 1/4-18` · `1/4-18 NPT` | 60도, 1/16 테이퍼(ASME B1.20.1) |
 * | `1/4 BSP` · `NPTF` | 읽지만 정하지 않는다: 앞의 것은 곧은지 테이퍼인지 적혀 있지 않고, 뒤의 것은 산의 꼭대기와 골이 NPT와 다르다 |
 *
 * **표의 값은 저절로 쓰지 않는다**: 화면이 보이고 사람이 눌러야 칸에 들어간다. NPT는 표를 직접 읽지 못해 비워 두었다(사람이 규격에서 옮겨 적는다).
 *
 * | 값 | 근거 |
 * |---|---|
 * | 55도 나사의 산 수 · 기준 지름 · 기준 길이(ROWS) | 위키백과 「British Standard Pipe」의 표를 읽어 옮김(ISO 7-1 · ISO 228-1을 인용). 지름과 산 수는 손셈(안지름 = 기준 지름 − 1.2807 × 피치)과 맞음 |
 * | 1/16 테이퍼, 55도와 60도, 55도 산의 높이 0.6403 × 피치 | 같은 쪽 |
 * | NPT의 식 E0 = D − (0.05 D + 1.1) P, E1 = E0 + L1 ÷ 16 | 검색 요지(ASME B1.20.1을 인용한 쪽). 사람이 넣은 값을 되짚어 보이는 데에만 쓴다 |
 */
export type PipeKind = 'rc' | 'rp' | 'g' | 'npt';
/** 온 각(도)과, 깊이 1마다 지름이 줄어드는 양 */
export const PIPE: Readonly<Record<PipeKind, { angle: 55 | 60; taper: number; mark: string; standard: string }>> = {
  rc: { angle: 55, taper: 1 / 16, mark: 'Rc', standard: 'ISO 7-1' },
  rp: { angle: 55, taper: 0, mark: 'Rp', standard: 'ISO 7-1' },
  g: { angle: 55, taper: 0, mark: 'G', standard: 'ISO 228-1' },
  npt: { angle: 60, taper: 1 / 16, mark: 'NPT', standard: 'ASME B1.20.1' },
};
/** 도면의 글에서 읽은 관용 나사. kind가 null이면 어느 것인지 정하지 않는다 */
export interface PipeText {
  kind: PipeKind | null;
  /** 크기의 글(1/4 · 1-1/4) */
  size: string;
  /** 글에 적힌 1인치의 산 수 */
  tpi: number | null;
  name: string;
  /** 그 나사에 있는 크기인가: 「4-1/8 NPT」의 4는 개수다 */
  sized: boolean;
}
/** 1인치의 산 수, 기준 지름(바깥지름, mm), 기준 길이(mm) */
interface PipeRow {
  tpi: number;
  dia: number;
  gauge: number;
}
const ROWS: Readonly<Record<string, readonly [number, number, number]>> = {
  '1/16': [28, 7.723, 4], '1/8': [28, 9.728, 4], '1/4': [19, 13.157, 6], '3/8': [19, 16.662, 6.4], '1/2': [14, 20.955, 8.2], '5/8': [14, 22.911, 8.2], '3/4': [14, 26.441, 9.5], '7/8': [14, 30.201, 9.5],
  '1': [11, 33.249, 10.4], '1-1/8': [11, 37.897, 10.4], '1-1/4': [11, 41.91, 12.7], '1-1/2': [11, 47.803, 12.7], '1-3/4': [11, 53.746, 15.9], '2': [11, 59.614, 15.9], '2-1/4': [11, 65.71, 17.5], '2-1/2': [11, 75.184, 17.5],
  '2-3/4': [11, 81.534, 20.6], '3': [11, 87.884, 20.6], '3-1/2': [11, 100.33, 22.2], '4': [11, 113.03, 25.4], '5': [11, 138.43, 28.6], '6': [11, 163.83, 28.6],
};
/** 곧은 나사(G)에만 있는 크기 */
const STRAIGHT: readonly string[] = ['5/8', '7/8', '1-1/8', '1-3/4', '2-1/4', '2-3/4', '3-1/2'];
/** 표에 있는 값(없으면 null: 사람이 넣는다) */
export const pipeRow = (t: Pick<PipeText, 'kind' | 'size'>): PipeRow | null => ((q) => (q && t.kind && t.kind !== 'npt' && (t.kind === 'g' || !STRAIGHT.includes(t.size)) ? { tpi: q[0], dia: q[1], gauge: q[2] } : null))(ROWS[t.size]);

const MARKS: Readonly<Record<string, PipeKind | null>> = { RC: 'rc', PT: 'rc', BSPT: 'rc', RP: 'rp', PS: 'rp', G: 'g', PF: 'g', BSPP: 'g', NPT: 'npt', NPTF: null, BSP: null };
/** mark = 글의 부호, size = 크기의 글, tpi = 산 수의 글, ahead = 부호가 크기 앞에 있나 */
export function pipeText(mark: string, size: string, tpi: string | undefined, ahead = false): PipeText {
  const s = size.trim().replace(/\s+/g, '-');
  const n = tpi === undefined ? null : Number(tpi);
  const own = MARKS[mark] ?? null;
  const sized = s in ROWS && (own === 'g' || !STRAIGHT.includes(s));
  // 「2-1/2 NPT」는 2½인지 1/2이 두 개인지 글만으로는 모른다. 산 수가 있으면 그것이 말한다
  const vague = !ahead && sized && /^[2-9]-/.test(size.trim()) && n !== 8 && n !== 11;
  const kind = vague ? null : own;
  return { kind, size: s, tpi: n, name: kind ? `${PIPE[kind].mark}${s}${kind === 'npt' && n ? `-${n}` : ''}` : `${s}${n ? `-${n}` : ''} ${mark}`, sized: sized && !(vague && n !== null) };
}
