import { BiomeMap } from './BiomeMap';
import { generateChunk, type ChunkPayload, type ChunkRequest } from './ChunkGen';

interface Job {
  request: ChunkRequest;
  resolve: (payload: ChunkPayload) => void;
  reject: (error: Error) => void;
}

interface WorkerReply {
  id: number;
  payload?: ChunkPayload;
  error?: string;
}

/**
 * Small pool of terrain workers with a FIFO queue. Falls back to
 * generating on the main thread if Workers are unavailable.
 */
export class TerrainWorkerPool {
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly queue: Job[] = [];
  private readonly running = new Map<number, Job>();
  private readonly busy = new Map<Worker, number>();
  private fallbackMap: BiomeMap | null = null;
  private nextId = 1;

  constructor(size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))) {
    try {
      for (let i = 0; i < size; i++) {
        const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent<WorkerReply>) => this.onReply(worker, e.data);
        worker.onerror = (e) => {
          e.preventDefault();
          this.failWorker(worker, new Error(e.message || 'terrain worker error'));
        };
        this.workers.push(worker);
        this.idle.push(worker);
      }
    } catch (err) {
      console.warn('[TerrainWorkerPool] Workers unavailable, generating on main thread.', err);
      this.workers.length = 0;
      this.idle.length = 0;
    }
  }

  get pending(): number {
    return this.queue.length + this.running.size;
  }

  request(seed: number, cx: number, cz: number): Promise<ChunkPayload> {
    return new Promise((resolve, reject) => {
      const request: ChunkRequest = { id: this.nextId++, seed, cx, cz };
      if (this.workers.length === 0) {
        // Fallback: yield to the event loop, then generate synchronously.
        setTimeout(() => {
          try {
            this.fallbackMap ??= new BiomeMap(seed);
            resolve(generateChunk(this.fallbackMap, seed, cx, cz));
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        }, 0);
        return;
      }
      this.queue.push({ request, resolve, reject });
      this.pump();
    });
  }

  dispose(): void {
    for (const worker of this.workers) worker.terminate();
    this.workers.length = 0;
    this.idle.length = 0;
    const error = new Error('pool disposed');
    for (const job of [...this.queue, ...this.running.values()]) job.reject(error);
    this.queue.length = 0;
    this.running.clear();
  }

  private pump(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const worker = this.idle.pop() as Worker;
      const job = this.queue.shift() as Job;
      this.running.set(job.request.id, job);
      this.busy.set(worker, job.request.id);
      worker.postMessage(job.request);
    }
  }

  private onReply(worker: Worker, reply: WorkerReply): void {
    const job = this.running.get(reply.id);
    this.running.delete(reply.id);
    this.busy.delete(worker);
    this.idle.push(worker);
    if (job) {
      if (reply.payload) job.resolve(reply.payload);
      else job.reject(new Error(reply.error ?? 'terrain generation failed'));
    }
    this.pump();
  }

  private failWorker(worker: Worker, error: Error): void {
    const id = this.busy.get(worker);
    if (id !== undefined) {
      this.running.get(id)?.reject(error);
      this.running.delete(id);
      this.busy.delete(worker);
      this.idle.push(worker);
    }
    this.pump();
  }
}
