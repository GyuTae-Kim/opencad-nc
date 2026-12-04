/**
 * 337차 (B) 시험 무게표 낡음 재발 막기(정적 — 무게표와 시험 파일 목록만 읽는다). CI 시험 조각(vitest --shard=k/5)은 tests/weighted-sequencer.ts가
 * tests/shard-weights.json(파일 → ms)로 나누고, 표에 없는 파일은 표의 가운데 값(약 0.5초)으로 본다. 336차까지 표 열쇠 240·시험 파일 296 —
 * 무게 없는 56(실제 합 62.9초, 2초 넘는 것 10)이 가운데 값으로 셈되고 무게 절반이 실제보다 커, PR 여섯 번(331~336차)의 조각별 시험 시간 합의
 * 최장-최단이 평균 31초(최장 평균 88.1초)였다. 337차에 같은 여섯 실행의 파일별 가장 긴 값으로 표를 통째로 새로 했다(CI 19차 꼴 — ci-guard 14번;
 * 하나 뺀 흉내 평균 최장 76.8초·차이 8.6초 — 표 .runtime/r337/weights-table.md, 셈 .runtime/r337/weights.jq).
 * - 무게표 열쇠는 모두 있는 시험 파일(없는 파일 무게 0)·값은 1 이상 정수·키 차례는 jq -S.
 * - 무게 없는 시험 파일은 UNWEIGHTED_MAX개 이하: 새 시험은 로컬 2초 밑이면 표에 넣지 않으므로(ci-guard 10번) 차수마다 하나둘 는다 —
 *   넘으면 최근 PR 실행 여럿(다섯~여섯)의 조각 로그로 표를 통째로 새로 한다(14번 — weights.jq 꼴, 그 뒤 이 상한 밑으로 돌아옴).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
/** 무게 없는 시험 파일 상한(337차 새로 한 뒤 2 — 이 차수 새 시험 둘) */
const UNWEIGHTED_MAX = 12;

const weights = JSON.parse(readFileSync(join(ROOT, 'tests/shard-weights.json'), 'utf8')) as Record<string, unknown>;
const testFiles = (readdirSync(join(ROOT, 'tests'), { recursive: true }) as string[])
  .map((r) => `tests/${r.split('\\').join('/')}`)
  .filter((p) => p.endsWith('.test.ts'))
  .sort();

describe('337차 (B) 시험 무게표 낡음', () => {
  it('무게표 열쇠는 모두 있는 시험 파일(없는 파일 무게 0)·값은 1 이상 정수·키 차례는 jq -S(어긴 것 전체)', () => {
    const files = new Set(testFiles);
    const keys = Object.keys(weights);
    const bad: string[] = [];
    for (const k of keys) {
      if (!files.has(k)) bad.push(`${k}: 없는 파일의 무게(지운·옮긴 시험 — 표에서 뺀다)`);
      const v = weights[k];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) bad.push(`${k}: 값 ${JSON.stringify(v)}(1 이상 정수 ms)`);
    }
    if (keys.join('\n') !== [...keys].sort().join('\n')) bad.push('키 차례가 jq -S(사전 차례)가 아님');
    expect(testFiles.length, '시험 파일 수').toBeGreaterThan(280);
    expect(bad, `무게표 어긴 것 ${bad.length}:\n${bad.join('\n')}`).toEqual([]);
  });

  it(`무게 없는 시험 파일은 ${UNWEIGHTED_MAX}개 이하 — 넘으면 CI 조각 로그로 표를 통째로 새로(ci-guard 14번)`, () => {
    const none = testFiles.filter((f) => !(f in weights));
    expect(none.length, `무게 없는 시험 파일 ${none.length}(상한 ${UNWEIGHTED_MAX} — 가운데 값으로 셈되어 조각이 기운다):\n${none.join('\n')}`).toBeLessThanOrEqual(UNWEIGHTED_MAX);
  });
});
