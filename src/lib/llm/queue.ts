// Kolejka FIFO z ograniczoną liczbą równoległych zadań (semafor).
// Jedna instancja na proces dla lokalnego GPU (patrz gateway.ts).

export type Release = () => void;

interface Waiter {
  resolve: (release: Release) => void;
  reject: (reason: unknown) => void;
  onPosition?: (position: number) => void;
}

export class AsyncQueue {
  private running = 0;
  private readonly waiting: Waiter[] = [];

  constructor(private readonly capacity: number) {
    if (capacity < 1) throw new Error("capacity >= 1");
  }

  /** Liczba zadań czekających (bez aktualnie wykonywanych). */
  get pending(): number {
    return this.waiting.length;
  }

  get active(): number {
    return this.running;
  }

  /**
   * Czeka na wolne miejsce. `onPosition` dostaje pozycję w kolejce (1 = następny)
   * przy każdej zmianie; nie jest wołane, gdy miejsce jest od razu.
   * Przerwanie `signal` usuwa zadanie z kolejki.
   */
  acquire(
    options: { signal?: AbortSignal; onPosition?: (position: number) => void } = {},
  ): Promise<Release> {
    const { signal, onPosition } = options;
    return new Promise<Release>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);

      if (this.running < this.capacity && this.waiting.length === 0) {
        this.running++;
        return resolve(this.makeRelease());
      }

      const waiter: Waiter = { resolve, reject, onPosition };
      this.waiting.push(waiter);
      onPosition?.(this.waiting.length);

      signal?.addEventListener(
        "abort",
        () => {
          const index = this.waiting.indexOf(waiter);
          if (index === -1) return;
          this.waiting.splice(index, 1);
          this.notifyPositions(index);
          reject(signal.reason);
        },
        { once: true },
      );
    });
  }

  private makeRelease(): Release {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.running--;
      this.next();
    };
  }

  private next() {
    if (this.running >= this.capacity) return;
    const waiter = this.waiting.shift();
    if (!waiter) return;
    this.running++;
    waiter.resolve(this.makeRelease());
    this.notifyPositions(0);
  }

  private notifyPositions(from: number) {
    for (let i = from; i < this.waiting.length; i++) this.waiting[i].onPosition?.(i + 1);
  }
}
