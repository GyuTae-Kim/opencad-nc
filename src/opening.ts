/**
 * 630차: 합친 파일의 끝에서 처음으로 이어지는 이음(join.ts · join-words.ts · join-lathe.ts가 함께 쓴다).
 *
 * 합친 파일은 되풀이해 돌린다. 첫 프로그램이 적지 않고 기대는 것(G54 · G90 …)을 뒤 프로그램이 다르게 켜면, 두 번째부터 첫 부품이 다른 자리나 다른 방식으로 깎인다. M30과 리셋이 무엇을 되돌리는지는
 * 기계의 설정에 달렸고, 도중에 멈춘 뒤 처음부터 돌리면 파일의 어느 상태든 남아 있을 수 있다. 그래서 끝에서 되돌리지 않고, 파일 어디서든 다르게 켜는 것이면 앱이 읽은 값을 처음에 적는다.
 */

/** 프로그램 하나를 돈 차례대로 지나며, 갈래마다 적기 앞에 쓰는지와 적은 코드들을 모은다 */
export class Rely {
  /** 적기 앞에 쓴 갈래와 그 줄 */
  readonly used = new Map<string, number>();
  readonly said = new Map<string, Set<string>>();
  /** 마지막으로 본 줄의 꼴(같은 꼴이 이어지면 다시 보지 않는다 — join.ts uses) */
  kind = '';
  /** 건너뛸 수 있는 줄(/)이 아닌 데서 적은 갈래 */
  private readonly sure = new Set<string>();
  say(group: string, code: string, skip = false): void {
    let l = this.said.get(group);
    if (!l) this.said.set(group, (l = new Set()));
    l.add(code);
    if (!skip) this.sure.add(group);
  }
  use(line: number, ...groups: string[]): void {
    for (const g of groups) if (!this.sure.has(g) && !this.used.has(g)) this.used.set(g, line);
  }
}
/** 첫 프로그램이 기대는 갈래 가운데 파일의 어디선가 다르게 켜는 것. read = 갈래마다 앱이 읽은 코드 */
export const opened = (first: Rely, all: readonly Rely[], read: readonly (readonly [group: string, code: string])[]): string[] =>
  read.flatMap(([g, code]) => (first.used.has(g) && all.some((r) => [...(r.said.get(g) ?? [])].some((c) => c !== code)) ? [code] : []));

export const N_OPENED = (codes: string): string => `처음 프로그램이 적지 않아, 앱이 읽은 대로 파일의 맨 앞에 적었습니다: ${codes}. 없으면 파일을 다시 돌릴 때 앞 번에 남은 상태로 깎습니다.`;
export const N_STAYS = (c: string): string => `뒤 프로그램이 쓴 ${c}을(를) 처음 프로그램은 적지 않습니다. 파일을 다시 돌리면 처음 프로그램에도 남을 수 있습니다. 홀로 돌릴 때와 같은지 확인하십시오.`;
export const NO_OWN_FEED = '이송(F)을 적지 않고 깎습니다. 파일을 다시 돌리면 뒤 프로그램의 이송으로 깎습니다. F를 적은 뒤에 합치십시오.';
export const NO_OWN_SPEED = '회전수(S)를 적지 않고 주축을 돌립니다. 파일을 다시 돌리면 뒤 프로그램의 회전수로 돕니다. S를 적은 뒤에 합치십시오.';
export const NO_OWN_PLACE = (axes: string): string => `${axes}의 자리를 적지 않고 깎습니다. 파일을 다시 돌리면 뒤 프로그램이 멈춘 자리에서 시작해 다른 데를 깎습니다. 이 줄 앞에 ${axes}의 절대 좌표를 적은 뒤에 합치십시오.`;
export const AGAIN_DIFFERS = '지은 파일을 이어서 다시 돌리면 이 줄이 처음과 다르게 움직입니다. 앞 번에 남은 상태나 변수의 값을 씁니다. 이 줄 앞에 그 값을 적은 뒤에 합치십시오.';
