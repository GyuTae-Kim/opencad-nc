/**
 * G코드 사전 쪽(gcode-dictionary/index.html)의 입구: 찾기 칸·쪽 안 링크·방문 통계·광고 자리만(뷰어 코어·해석기·예제·사전 받기 없이 — 쪽 글은 빌드가 만든
 * 정적 HTML이고 언어 쪽은 빌드 번역기가 이미 옮겼다. 언어는 쪽의 언어 줄로 바꾼다. 테마는 쪽 머리의 스크립트가 NC 뷰어와 같은 저장 값으로 정한다).
 * 방문 통계는 앱(nc)으로 세고 쪽 주소·제목은 공용 설정의 도구 쪽(OPENCAD_ANALYTICS.apps.nc.pages — 「OpenCAD | G코드 사전」)을 따른다.
 * 재생 링크(../?demo=…)를 누르면 공용 방문 통계가 앱으로 가는 링크(viewer_open — target_tool nc)로 센다(주소의 검색 글·코드 조각은 보내지 않는다).
 * 광고 자리는 자주 쓰는 코드 표 아래 한 곳(제어기별 표 앞 — 읽는 흐름을 표 안에서 끊지 않게).
 */
import { initAnalytics } from 'opencad-site-kit/analytics';
import { adSlot } from 'opencad-site-kit/ads';
import { OPENCAD_ANALYTICS } from 'opencad-site-kit/presets/opencad';
import { localAnchors, mountSearch } from './search';
import './dictionary.css';

const root = document.getElementById('app');
if (root) {
  initAnalytics(OPENCAD_ANALYTICS, 'nc');
  localAnchors(root);
  mountSearch(root);
  root.querySelector('#gc-ad')?.append(adSlot());
}
