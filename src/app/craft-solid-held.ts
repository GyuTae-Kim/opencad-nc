/** 661차: 짓기 상자가 연 3D 모형의 파일(craft-solid-ui.ts의 것). 상자를 닫았다 열어도 남는다. 일감(craft-job-ui.ts)이 담고 되돌린다 */
interface HeldModel {
  name: string;
  bytes: Uint8Array;
}
let held: (HeldModel & { key: string }) | null = null;
export const heldModel = (): (HeldModel & { key: string }) | null => held;
/** key = 이름과 크기: 같은 파일인지 가린다 */
export function holdModel(f: HeldModel | null): void {
  held = f && { name: f.name, bytes: f.bytes, key: `${f.name} ${f.bytes.length}` };
}
