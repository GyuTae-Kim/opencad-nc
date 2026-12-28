/**
 * 유입 ④-2(공유하면 퍼지는 기능 — 공유용 HTML로 저장): 연 원본 파일을 품은 HTML 한 파일을 만들어 내려받는다. 메일·메신저로 받은 사람은 그 HTML을
 * 아무 브라우저에서 열면 OpenCAD NC 뷰어로 본다(설치 없음 — 보기 화면은 인터넷에서 앱을 불러온다, 원본 파일도 꺼낼 수 있다).
 * 만들기는 site-kit opencad-site-kit/share-html(shareHtml·shareHtmlName — 요소 원문을 품어 크다)이라 누를 때 받는 조각(app.ts saveShareHtml — 첫 화면 JS 밖,
 * 오프라인은 서비스 워커가 빌드 조각을 미리 담는다).
 * - 바이트: NcDoc.original(열 때 쥔 원본 그대로 — 예제·G코드 사전 예제·주소·고른·끌어 놓은 파일), 이름: 문서 이름 + .html(shareHtmlName 뒤 267차 safeFileName — 그림 저장과 같은 다듬기)
 * - 언어: 지금 화면 언어(번역층이 정한 언어 — 다섯 언어 밖이면 한국어), base는 주지 않는다(기본 gyutae-kim.github.io)
 * - 내려받기: 그림 저장(app.ts savePng)과 같은 꼴(임시 주소 + <a download>, 4초 뒤 거둠). 마치면 trackExport('html')와 안내 알림
 * - 오류: 빈 파일·200 MB 넘음은 그 글(site-kit ShareHtmlError code), 그 밖은 저장 실패 글(그림 저장 꼴 「…저장하지 못했습니다: 까닭」 — 날 글은 lang="en" 자리)
 * - 561차: 품는 이름에 앱이 아는 확장자가 없으면(`O5611`·`SLOT.TXT` — 앱은 내용으로 열지만 받는 쪽의 넣은 화면은 알린 확장자만 받아 「파일을 열지 못했습니다」만 보였다)
 *   그 형식의 확장자를 붙인다(shareInnerName — 바이트와 내려받기 이름은 그대로). 해석 설정을 바꿔 보던 중이면 파일에 담기지 않음을 저장 알림에 함께 적는다(notCarried)
 * 기다리는 사이 다른 파일을 열었으면(still이 거짓) 떠난 문서의 파일·알림을 버린다(350차 그림 저장 꼴). 이 함수는 거절하지 않는다(app.ts가 버리는 약속)
 */
import { trackExport } from 'opencad-site-kit/analytics';
import { shareHtml, shareHtmlName, ShareHtmlError, type ShareLanguage } from 'opencad-site-kit/share-html';
import { isPanelKind } from '../extensions';
import type { NcDoc } from './doc';
import { safeFileName } from './doc-late';
import { mixSpan, toast } from './dom';
import { mix } from './filetext';
import { isNcFileName, screenLanguage } from './format';
import { errorParts, type NcOpenOptions } from './protocol';
import { defaultSettings, settingsNeedReparse, type NcSettings } from './settings';

const LANGS: readonly string[] = ['ko', 'en', 'ja', 'zh-CN', 'de'];

/** site-kit 공유 파일 이름(원본 이름 + .html, 경로 글자 뺌)의 줄기 — 내려받기 이름은 이것을 앱의 safeFileName으로 다듬는다 */
const shareStem = (name: string): string => shareHtmlName(name).slice(0, -'.html'.length);

/** 공유 파일 이름: site-kit 규칙 뒤 앱의 내려받기 이름 다듬기(금지·제어·방향 글자·예약 이름·255바이트 — 그림 저장과 같은 267차) */
export function shareFileName(name: string): string {
  return safeFileName(shareStem(name), '.html');
}

/** 받지 못한 까닭 글(빈 파일·200 MB 넘음 — 그 밖은 null: 저장 실패 글) */
export function shareRefusal(e: unknown): string | null {
  if (!(e instanceof ShareHtmlError)) return null;
  return e.code === 'empty' ? '빈 파일은 공유용 HTML로 만들 수 없습니다.' : '200 MB보다 큰 파일은 공유용 HTML로 만들 수 없습니다.';
}

/**
 * 561차: 공유 파일이 품는 이름 — 아는 확장자가 없으면 그 형식의 것을 붙인다. 형식은 글로 먼저 가리므로(index.ts detectNcFormat) 붙여도 읽는 형식은 같다.
 * 638차부터 넣은 화면은 확장자 없는 이름도 받지만, 모르는 확장자(`SLOT.TXT`)는 여전히 받지 않는다
 */
export function shareInnerName(d: Pick<NcDoc, 'name'> & Partial<Pick<NcDoc, 'kind'>>): string {
  if (isNcFileName(d.name)) return d.name;
  return `${d.name}.${isPanelKind(d.kind) ? d.kind : d.kind === 'heidenhain' ? 'h' : 'nc'}`;
}

/** 561차: 공유 파일에 담기지 않는 해석 설정을 바꿔 보고 있는지 — 받는 쪽은 기본 설정으로 읽는다(단위를 inch로 바꿔 보던 파일이 25.4배 작게 열렸는데 알림이 없었다) */
export function notCarried(o: NcOpenOptions = {}, s: NcSettings = defaultSettings()): boolean {
  return (
    (o.dialect ?? 'auto') !== 'auto' ||
    o.units === 'inch' ||
    o.lathe !== undefined ||
    o.machMilli !== undefined ||
    o.seats !== undefined ||
    !!(o.latheSystem || o.integerUnits || o.rotary || o.jobMain) ||
    settingsNeedReparse(s, defaultSettings())
  );
}

/** 문서의 원본 파일로 공유용 HTML을 만들어 내려받는다(원본이 없으면 아무것도 하지 않음). 끝나면 true */
export async function saveShareFile(
  d: Pick<NcDoc, 'name' | 'original'> & Partial<Pick<NcDoc, 'kind' | 'ncOptions' | 'edit'>>,
  still: () => boolean = () => true,
  settings?: NcSettings,
): Promise<boolean> {
  // 615차: 줄을 고쳤으면 보고 있는 글을 담는다
  const edited = d.edit?.bytes();
  const data = edited ? new Blob([edited.bytes]) : d.original;
  if (!data) return false;
  const lang = screenLanguage();
  try {
    const blob = await shareHtml({ app: 'nc', name: shareInnerName(d), data, lang: (LANGS.includes(lang) ? lang : 'ko') as ShareLanguage });
    if (!still()) return false;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    // 267차 꼴: 내려받기 이름을 쓰는 자리는 safeFileName을 거친다(export-name267이 줄 글로 본다 — shareFileName과 같은 값)
    a.download = safeFileName(shareStem(d.name), '.html');
    a.click();
    trackExport('html');
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    if (notCarried(d.ncOptions, settings))
      toast('공유용 HTML로 저장했습니다. 바꾼 해석 설정(형식·단위·선반·기계 등)은 담기지 않아, 받는 사람에게는 기본 설정으로 열립니다.', 'info', 10_000);
    else toast('공유용 HTML로 저장했습니다.', 'info', 2500);
    return true;
  } catch (e) {
    if (!still()) return false;
    const why = shareRefusal(e);
    toast(why ?? [mixSpan(mix`공유용 HTML을 저장하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error');
    return false;
  }
}
