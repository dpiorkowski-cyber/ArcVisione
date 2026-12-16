import { afterEach, describe, expect, it, vi } from "vitest";
import { keepAlive, SSE_PING_MS } from "@/lib/http/sse";

// Podtrzymanie SSE: „: ping” co SSE_PING_MS, póki model milczy; po stop / zamknięciu nic.

afterEach(() => {
  vi.useRealTimers();
});

describe("keepAlive", () => {
  it("komentarz „: ping” co interwał, zatrzymany przez stop", () => {
    vi.useFakeTimers();
    const chunks: string[] = [];
    const controller = {
      enqueue: (chunk: Uint8Array) => chunks.push(new TextDecoder().decode(chunk)),
    } as unknown as ReadableStreamDefaultController<Uint8Array>;
    const stop = keepAlive(controller);
    vi.advanceTimersByTime(SSE_PING_MS * 3);
    expect(chunks).toEqual([": ping\n\n", ": ping\n\n", ": ping\n\n"]);
    stop();
    vi.advanceTimersByTime(SSE_PING_MS * 3);
    expect(chunks).toHaveLength(3);
  });

  it("zamknięty strumień: bez wyjątku i bez kolejnych prób", () => {
    vi.useFakeTimers();
    const enqueue = vi.fn(() => {
      throw new TypeError("Invalid state: Controller is already closed");
    });
    keepAlive({ enqueue } as unknown as ReadableStreamDefaultController<Uint8Array>);
    vi.advanceTimersByTime(SSE_PING_MS * 4);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
