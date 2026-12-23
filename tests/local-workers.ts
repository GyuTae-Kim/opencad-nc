/**
 * 585차: 개발 컴퓨터에서 시험을 돌릴 때 vitest 일꾼은 하나만 띄운다(정하지 않으면 코어 수만큼 떠서 다른 일을 멈춰 세운다). CI는 그대로 둔다.
 * vite 설정에 바로 적지 않는 까닭: 그 글은 빌드도 읽으므로 환경 값을 두지 않는다(빌드 재현성 감사).
 */
export const localWorkers: { maxWorkers?: number } = process.env.CI ? {} : { maxWorkers: 1 };
