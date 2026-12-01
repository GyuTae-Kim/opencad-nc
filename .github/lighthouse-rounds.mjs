// 휴대폰 로딩 비교(.github/workflows/mobile-validation.yml)의 lighthouse 여섯 번(기준·후보 × 세 번)을
// node 한 프로세스에서 lighthouse Node API로 차례로 돌린다(CI 6차).
// 명령줄 lighthouse는 번마다 node 시작·모듈 읽기를 새로 했다(번마다 시작 간격 약 10초 가운데 lighthouse 안 시간은 약 4.5초).
// 설정(--only-categories·--disable-full-page-screenshot)·Chrome 플래그·차례(기준 → 후보)·보고서 이름(<variant>-<round>.report.json·html)은
// 명령줄 때와 같고, Chrome은 번마다 새 프로필로 띄우고 끈다 — 재는 조건·세 번 가운데 값은 그대로다.
// 쓰임: lighthouse·chrome-launcher를 설치한 폴더에 복사해 `node <그 폴더>/lighthouse-rounds.mjs <출력 폴더> [baseline|candidate]`
// 271차(SKP 285차와 같은 꼴): 둘째 인자(재는 쪽)를 주면 그쪽만 세 번 잰다 — main 배포가 기준만 재 커밋 열쇠로 남기고(deploy.yml baseline-reports),
// PR은 그 보고서가 셋 다 있으면 후보만 잰다(mobile-validation.yml). 빼면 전처럼 기준·후보 여섯 번이고, 설정·플래그·번마다 새 프로필·번 차례(1 → 3)는 그대로다
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

const [out, only] = process.argv.slice(2);
if (!out || (only !== undefined && only !== 'baseline' && only !== 'candidate')) throw new Error('usage: node lighthouse-rounds.mjs <output directory> [baseline|candidate]');
const targets = [
  ['baseline', 'http://127.0.0.1:4320/'],
  ['candidate', 'http://127.0.0.1:4321/'],
].filter(([variant]) => only === undefined || variant === only);
const chromeFlags = ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'];
const flags = {
  output: ['json', 'html'],
  onlyCategories: ['performance', 'accessibility', 'seo'],
  disableFullPageScreenshot: true,
  logLevel: 'silent',
};

for (const round of [1, 2, 3]) {
  for (const [variant, url] of targets) {
    const name = `${variant}-${round}`;
    const started = performance.now();
    const chrome = await chromeLauncher.launch({ chromeFlags, logLevel: 'silent' });
    const launched = performance.now();
    let ran = launched;
    try {
      const result = await lighthouse(url, { ...flags, port: chrome.port });
      ran = performance.now();
      if (!result) throw new Error(`${name}: lighthouse gave no result`);
      const error = result.lhr.runtimeError;
      if (error) throw new Error(`${name}: ${error.code} ${error.message}`);
      const [json, html] = result.report;
      await writeFile(join(out, `${name}.report.json`), json);
      await writeFile(join(out, `${name}.report.html`), html);
    } finally {
      await chrome.kill();
    }
    const done = performance.now();
    const ms = (a, b) => Math.round(b - a);
    console.log(`${name}: chrome ${ms(started, launched)} ms · lighthouse ${ms(launched, ran)} ms · write+close ${ms(ran, done)} ms`);
  }
}
// 265차(SKP 280차가 찾음): 여섯 번을 다 재고 보고서를 쓰고(writeFile 기다림) Chrome을 끈 뒤에도 남은 연결 유지 소켓·시계가 node 이벤트 고리를 붙잡아
// 다음 단계까지 약 4.4초를 더 기다렸다. 쓰기·끄기는 모두 기다렸고 실패는 위에서 throw로 먼저 끝나므로(0이 아닌 끝) 여기서 바로 끝낸다
process.exit(0);
