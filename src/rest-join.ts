/**
 * 642차: 남은 살을 깎는 새 프로그램(rest-write.ts)을 본 프로그램에 이어 붙인 한 파일(순수 셈 — 화면은 src/app/rest-ui.ts).
 *
 * 잇는 것과 다시 읽어 견주는 것은 「여러 프로그램을 한 파일로 합치기」의 것 그대로다(join.ts · join-words.ts): 본 프로그램을 끝까지 돈 뒤 공구를 올리고, 새 공구를 부르고, 새 프로그램의 상태를 모두 다시 적는다.
 * 본 프로그램의 줄은 바이트 그대로이고, 끝에서 처음으로 이어 다시 돌려도 같은지까지 본다. 여기서 더하는 것은 하나다: 새 프로그램의 공구 번호 · 길이 보정 번호 · 좌표계가 사용자가 넣은 것에서
 * 바뀌어야만 이을 수 있으면 잇지 않는다. 그 번호에 맞춰 공구를 꽂고 길이를 재기 때문이다.
 */
import { joinNotice, makeJoined, rerunWhy, tookOver, type Joined, type JoinPart, type JoinResult, type JoinWhy } from './join';
import { checkWords, makeJoinedWords } from './join-words';
import { checkPlaced, type PlaceDoc } from './place';
import type { Again } from './again';

const NO_CALLS = 'GRBL은 공구를 부르지 않습니다. 새 공구를 꽂고 Z 원점을 다시 맞춰야 하므로 한 파일로 잇지 않습니다.';
const NUMBERS = '새 공구의 번호나 길이 보정 번호(H)가 본 프로그램의 것과 부딪칩니다. 본 프로그램이 쓰지 않는 번호를 넣으십시오.';
const OFFSETS = '본 프로그램이 여러 작업 좌표계를 불러, 이어 붙이면 새 길의 원점이 달라집니다.';

/** 돈 차례(steps)까지 읽은 문서가 있어야 잇는 컨트롤러인가 */
export const byWords = (d: Pick<PlaceDoc, 'kind' | 'dialect'>): boolean => d.kind === 'heidenhain' || d.dialect === 'siemens';

/** call = 새 공구의 번호나 이름. 본 프로그램이 그 번호의 공구를 쓰면 같은 공구다(rest-write.ts가 지름과 H를 먼저 견준다) */
export function* chainRest(main: JoinPart, rest: JoinPart, call: string): Generator<void, JoinResult> {
  const no = (text: string): JoinResult => ({ ok: false, whys: [{ text, line: -1, part: -1 }] });
  if (main.doc.dialect === 'grbl') return no(NO_CALLS);
  const n = /^\d+$/.test(call.trim()) ? Number(call) : NaN;
  const same = new Map(main.doc.moves.tool.subarray(0, main.doc.moves.count).includes(n) ? [[`1:${n}`, `0:${n}`]] : []);
  const r = yield* (byWords(main.doc) ? makeJoinedWords : makeJoined)([main, rest], { order: 'part', wcs: [null, null], same });
  if (!r.ok) return r;
  const map = r.made.maps[1]!;
  if ([...map.t, ...map.h].some(([a, b]) => a !== b)) return no(NUMBERS);
  return [...map.wcs].some(([a, b]) => a !== b) ? no(OFFSETS) : r;
}

/** 지은 파일을 다시 읽은 것(NcOpenOptions.again으로)이 두 프로그램의 이동 그대로인가. 아니면 까닭 */
export function* checkChain(main: PlaceDoc, now: PlaceDoc & { again?: Again | null }, made: Joined): Generator<void, JoinWhy | null> {
  const said = yield* made.words ? checkWords(now, made) : checkPlaced(main, now, made, joinNotice);
  if (!('text' in said)) return rerunWhy(now, made);
  return { text: said.text, line: said.line, ...tookOver(made, said), part: said.side?.doc === main ? 0 : 1 };
}
