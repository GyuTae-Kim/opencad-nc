import type { Plugin } from 'vite';

/** site/gcode/codes.json의 코드 한 줄 */
export interface GcodeEntry {
  /** 줄 id(쪽 안 링크 #id) — ISO는 코드 그대로(G02), Heidenhain은 hh-, Siemens는 sie- 앞붙이 */
  id: string;
  /** 표에 보이는 코드 글 */
  code: string;
  /** 찾기 칸이 함께 보는 다른 꼴(G0·M3, G55~G59 등) */
  aliases?: string[];
  name: string;
  what: string;
  /** 제어기 차이·뷰어가 그리는 방식 */
  note?: string;
  /** 재생 예제 id(site/gcode/demos.json의 열쇠) */
  demo?: string;
}

/** site/gcode/codes.json */
export interface GcodePageData {
  count: number;
  demoCount: number;
  top: string[];
  controllers: { id: string; title: string; lead: string; groups: { id: string; title: string; codes: GcodeEntry[] }[] }[];
}

export function allCodes(data: GcodePageData): GcodeEntry[];
export function renderGcodePage(html: string, data: GcodePageData): string;
export function gcodePage(data: GcodePageData): Plugin;
