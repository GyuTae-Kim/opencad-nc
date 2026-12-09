/**
 * 유입 ④-2(공유하면 퍼지는 기능 — 공유용 HTML로 저장): 연 원본 파일을 품은 HTML 한 파일을 만들어 내려받는다. 메일·메신저로 받은 사람은 그 HTML을
 * 아무 브라우저에서 열면 OpenCAD NC 뷰어로 본다(설치 없음 — 보기 화면은 인터넷에서 앱을 불러온다, 원본 파일도 꺼낼 수 있다).
 * 만들기는 site-kit opencad-site-kit/share-html(shareHtml·shareHtmlName — 요소 원문을 품어 크다)이라 누를 때 받는 조각(app.ts saveShareHtml — 첫 화면 JS 밖,
 * 오프라인은 서비스 워커가 빌드 조각을 미리 담는다).
 * - 바이트: NcDoc.original(열 때 쥔 원본 그대로 — 예제·G코드 사전 예제·주소·고른·끌어 놓은 파일), 이름: 문서 이름 + .html(shareHtmlName 뒤 267차 safeFileName — 그림 저장과 같은 다듬기)
 * - 언어: 지금 화면 언어(번역층이 정한 언어 — 다섯 언어 밖이면 한국어), base는 주지 않는다(기본 gyutae-kim.github.io)
 * - 내려받기: 그림 저장(app.ts savePng)과 같은 꼴(임시 주소 + <a download>, 4초 뒤 거둠). 마치면 trackExport('html')와 안내 알림
 * - 오류: 빈 파일·200 MB 넘음은 그 글(site-kit ShareHtmlError code), 그 밖은 저장 실패 글(그림 저장 꼴 「…저장하지 못했습니다: 까닭」 — 날 글은 lang="en" 자리)
 * 기다리는 사이 다른 파일을 열었으면(still이 거짓) 떠난 문서의 파일·알림을 버린다(350차 그림 저장 꼴). 이 함수는 거절하지 않는다(app.ts가 버리는 약속)
 */
import { trackExport } from 'opencad-site-kit/analytics';
import { shareHtml, shareHtmlName, ShareHtmlError, type ShareLanguage } from 'opencad-site-kit/share-html';
import type { NcDoc } from './doc';
import { safeFileName } from './doc-late';
import { mixSpan, toast } from './dom';
import { mix } from './filetext';
import { screenLanguage } from './format';
import { errorParts } from './protocol';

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

/** 문서의 원본 파일로 공유용 HTML을 만들어 내려받는다(원본이 없으면 아무것도 하지 않음). 끝나면 true */
export async function saveShareFile(d: Pick<NcDoc, 'name' | 'original'>, still: () => boolean = () => true): Promise<boolean> {
  const data = d.original;
  if (!data) return false;
  const lang = screenLanguage();
  try {
    const blob = await shareHtml({ app: 'nc', name: d.name, data, lang: (LANGS.includes(lang) ? lang : 'ko') as ShareLanguage });
    if (!still()) return false;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    // 267차 꼴: 내려받기 이름을 쓰는 자리는 safeFileName을 거친다(export-name267이 줄 글로 본다 — shareFileName과 같은 값)
    a.download = safeFileName(shareStem(d.name), '.html');
    a.click();
    trackExport('html');
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('공유용 HTML로 저장했습니다.', 'info', 2500);
    return true;
  } catch (e) {
    if (!still()) return false;
    const why = shareRefusal(e);
    toast(why ?? [mixSpan(mix`공유용 HTML을 저장하지 못했습니다: ${errorParts(e, false)}`, undefined, true)], 'error');
    return false;
  }
}
