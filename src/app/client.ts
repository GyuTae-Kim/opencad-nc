/**
 * 해석 워커 손님: 파일 바이트를 워커로 넘기고(이전), 진행률을 받아 결과를 돌려받는다.
 * 워커는 처음 쓸 때 만들고 하나를 계속 쓴다. 워커가 죽으면 기다리던 요청을 모두 실패로 끝내고 다음에 새로 만든다.
 */
import { SANDBOXED_OPEN, workerFault, type NcOpenOptions, type ParseRequest, type ParseResponse, type ParseResult } from './protocol';

interface Pending {
  resolve: (r: ParseResult) => void;
  reject: (e: Error) => void;
  progress?: (fraction: number, stage: string) => void;
}

/**
 * 638차: 이 기기에서 읽을 이동의 한도. 이동 하나가 브라우저의 메모리 230 B쯤(3D 다듬기 꼴은 그보다 많이)을 써서, 해석기의 한도 800만까지 읽으면 2 GB 안팎이다(README 638차).
 * 메모리가 4 GB 이하인 기기와, 메모리를 알려 주지 않는 손가락 기기(iPhone · iPad)는 200만, 그 밖은 400만. 넘으면 어디까지 읽었는지 띠로 알리고 거기서 끝까지 읽을 수 있다(full)
 */
export function moveLimit(): number {
  const m = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return (m ? m <= 4 : window.matchMedia?.('(pointer: coarse)').matches) ? 2_000_000 : 4_000_000;
}

export class ParseWorkerClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();

  /** 파일 해석(data와 함께 여는 파일 extra는 이전되어 비워진다) */
  open(
    name: string,
    data: ArrayBuffer,
    nc: NcOpenOptions = {},
    progress?: (fraction: number, stage: string) => void,
    extra: { name: string; bytes: ArrayBuffer }[] = [],
  ): Promise<ParseResult> {
    // 335차(긴 작업 취소): 앞 요청이 아직 돌면 워커를 끝내고(기다리던 요청은 실패로 — 앱은 loadSeq로 조용히 버린다) 새 워커로. 앱의 열기·다시 읽기는 늘 앞 읽기를 대신한다 —
    // 전에는 덮개 밖 「다른 파일 열기」가 앞 결과만 버리고 워커는 앞 파일을 끝까지 해석했다(CPU·메모리를 쓰고 새 파일은 그 뒤에 기다림)
    if (this.pending.size) this.dispose();
    let w: Worker;
    try {
      w = this.ensure();
    } catch (e) {
      // 291차: sandbox(allow-same-origin 없음)에 넣은 틀은 출처가 null이라 워커를 만들지 못한다(Chrome SecurityError 「Failed to construct 'Worker': … origin 'null'」) —
      // 전에는 그 영어 원문이 오류 칸에 났다(열기·예제·부모가 넘긴 파일 모두). 알아듣는 한 줄로
      if ((e as Error | null)?.name === 'SecurityError') return Promise.reject(new Error(SANDBOXED_OPEN));
      return Promise.reject(e instanceof Error ? e : new Error(String(e)));
    }
    const id = ++this.seq;
    return new Promise<ParseResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, progress });
      const req: ParseRequest = { id, type: 'open', name, bytes: data, nc: nc.full ? nc : { maxMoves: moveLimit(), ...nc }, ...(extra.length ? { extra } : {}) };
      try {
        w.postMessage(req, [data, ...extra.map((f) => f.bytes)]);
      } catch (e) {
        this.pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  dispose(): void {
    this.fail(new Error('해석을 멈췄습니다'));
    this.worker?.terminate();
    this.worker = null;
  }

  /** 지금 해석을 멈춘다(워커를 끝내고 기다리던 요청은 실패로). 다음 요청에서 워커를 새로 만든다 */
  cancel(): boolean {
    const had = this.pending.size > 0;
    this.dispose();
    return had;
  }

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('../worker/parse.worker.ts', import.meta.url), { type: 'module', name: 'opencad-nc-parse' });
    w.onmessage = (ev: MessageEvent<ParseResponse>) => {
      const m = ev.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') {
        p.progress?.(m.fraction, m.stage);
        return;
      }
      this.pending.delete(m.id);
      if (m.type === 'done') p.resolve(m.result);
      else p.reject(new Error(m.message));
    };
    // 240차: 결과를 풀지 못해도(messageerror — 큰 결과를 받을 메모리가 모자람 등) 워커가 멈춘 것과 같은 길로 — 전에는 받는 자리가 없어 요청이 끝나지 않고 덮개가 남았다.
    // 끝낸 워커(취소·앞 오류)의 늦은 사건은 버린다 — 그 요청은 이미 끝냈고, 지금 워커의 요청을 실패로 만들지 않게
    w.onerror = w.onmessageerror = (ev: Event) => {
      ev.preventDefault();
      if (this.worker !== w) return;
      // 289차: 워커 파일을 받지 못함(글 없는 error — 새 판 배포 뒤 옛 탭)은 새로 고침 안내(workerFault)
      this.fail(new Error(workerFault(ev, '해석 워커가 멈췄습니다(메모리가 모자랄 수 있습니다)')));
      w.terminate();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  private fail(e: Error): void {
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) p.reject(e);
  }
}
