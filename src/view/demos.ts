/**
 * G코드 사전 쪽(gcode-dictionary/)의 「재생」 예제: 사전 자료 site/gcode/demos.json의 고정 프로그램(이 저장소에서 쓴 짧은 합성 프로그램 —
 * 외부 파일·저작물을 쓰지 않는다. tests/dictionary/data.test.ts가 앱과 같은 해석 길로 경고 없이 그려지는지 지킨다).
 * 앱은 ?demo=<id>를 받으면 이 조각을 받아 자료의 열쇠가 있는 예제만 연다(app.ts openDemo — 허용 목록은 이 자료의 열쇠. 주소로 프로그램 글을 받지 않는다).
 * 예제 조각은 그때 받는다(첫 화면 JS에서 뺀다 — 합성 예제 view/sample.ts와 같은 꼴).
 */
import demos from '../../site/gcode/demos.json';

/** 예제 하나: 문서 이름(확장자로 형식이 갈린다 — .nc·.h·.mpf)과 프로그램 글 */
interface NcDemo {
  name: string;
  text: string;
}

const TABLE: Readonly<Record<string, { name: string; lines: string[] }>> = demos;

/** 예제 id → 예제(자료에 없는 id면 null — Object의 내장 이름(constructor 등)도 자료의 열쇠가 아니라 null) */
export function demoProgram(id: string): NcDemo | null {
  if (!Object.prototype.hasOwnProperty.call(TABLE, id)) return null;
  const d = TABLE[id]!;
  return { name: d.name, text: `${d.lines.join('\n')}\n` };
}
