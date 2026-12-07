/**
 * 파일이 크기를 정하는 배열을 펼침 인자로 넘기지 않는 도우미(390차).
 *
 * `out.push(...list)`·`Math.max(...arr)`·`Math.min(...arr)`·`words.splice(0, n, ...keep)`는 배열 원소마다 인자 하나라,
 * 원소 수가 엔진 한도(Safari 65,536 · V8 약 12만~25만 — 호출 쌓기 크기)를 넘으면 RangeError로 해석·그리기가 멈춘다.
 * 프로그램 글·외곽선·윤곽·호 수처럼 파일이 크기를 정하는 배열은 여기 도우미로 돌린다(고정 길이 — 점 셋·넷 — 는 그대로 둔다:
 * tests/spreadargs390.test.ts가 남은 펼침 자리를 허용 목록과 대조한다).
 */

/** `Math.max(...a)`와 같은 값(빈 배열 -Infinity, NaN이 있으면 NaN, +0 > -0) — 인자 한도 없음 */
export function maxOf(a: ArrayLike<number>): number {
  let m = -Infinity;
  for (let i = 0; i < a.length; i++) m = Math.max(m, a[i]!);
  return m;
}

/** `Math.min(...a)`와 같은 값(빈 배열 Infinity, NaN이 있으면 NaN, -0 < +0) — 인자 한도 없음 */
export function minOf(a: ArrayLike<number>): number {
  let m = Infinity;
  for (let i = 0; i < a.length; i++) m = Math.min(m, a[i]!);
  return m;
}

/** `out.push(...items)`와 같은 결과(차례 그대로 뒤에 붙임) — 인자 한도 없음. out을 돌려준다 */
export function pushAll<T>(out: T[], items: Iterable<T>): T[] {
  for (const x of items) out.push(x);
  return out;
}
