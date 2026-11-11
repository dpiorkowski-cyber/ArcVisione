import { describe, expect, it } from "vitest";
import { AsyncQueue } from "@/lib/llm/queue";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("AsyncQueue", () => {
  it("wpuszcza od razu, gdy jest miejsce", async () => {
    const q = new AsyncQueue(1);
    const positions: number[] = [];
    const release = await q.acquire({ onPosition: (p) => positions.push(p) });
    expect(q.active).toBe(1);
    expect(positions).toEqual([]);
    release();
    expect(q.active).toBe(0);
  });

  it("ustawia kolejnych w kolejce FIFO i aktualizuje pozycje", async () => {
    const q = new AsyncQueue(1);
    const first = await q.acquire();
    const posB: number[] = [];
    const posC: number[] = [];
    const order: string[] = [];
    const b = q.acquire({ onPosition: (p) => posB.push(p) }).then((r) => (order.push("b"), r));
    const c = q.acquire({ onPosition: (p) => posC.push(p) }).then((r) => (order.push("c"), r));
    expect(q.pending).toBe(2);

    first();
    const releaseB = await b;
    await tick();
    expect(order).toEqual(["b"]);
    expect(posB).toEqual([1]);
    expect(posC).toEqual([2, 1]);

    releaseB();
    (await c)();
    expect(order).toEqual(["b", "c"]);
    expect(q.active).toBe(0);
  });

  it("przerwanie usuwa z kolejki i przesuwa pozostałych", async () => {
    const q = new AsyncQueue(1);
    const first = await q.acquire();
    const ac = new AbortController();
    const posC: number[] = [];
    const b = q.acquire({ signal: ac.signal });
    const c = q.acquire({ onPosition: (p) => posC.push(p) });

    ac.abort(new Error("gone"));
    await expect(b).rejects.toThrow("gone");
    expect(q.pending).toBe(1);
    expect(posC).toEqual([2, 1]);

    first();
    (await c)();
    expect(q.active).toBe(0);
  });

  it("podwójne zwolnienie nie zwiększa pojemności", async () => {
    const q = new AsyncQueue(1);
    const release = await q.acquire();
    release();
    release();
    await q.acquire();
    const second = q.acquire();
    expect(q.pending).toBe(1);
    void second;
  });
});
