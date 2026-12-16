import { afterEach, describe, expect, it, vi } from "vitest";
import { idleTimer } from "@/lib/llm/gateway";

// Timeout bezczynności: do pierwszego tokenu dłuższy limit (długi prompt, np. „continue”
// w Big Card), potem krótszy limit między tokenami.

afterEach(() => vi.useRealTimers());

describe("idleTimer", () => {
  it("do pierwszego tokenu obowiązuje dłuższy limit", () => {
    vi.useFakeTimers();
    const timer = idleTimer(1_000, 10_000);
    vi.advanceTimersByTime(5_000);
    expect(timer.signal.aborted).toBe(false);
    timer.reset();
    expect(timer.firstTokenMs()).toBe(5_000);
    vi.advanceTimersByTime(999);
    expect(timer.signal.aborted).toBe(false);
    vi.advanceTimersByTime(2);
    expect(timer.signal.aborted).toBe(true);
    timer.clear();
  });

  it("bez pierwszego tokenu przerywa po limicie pierwszego tokenu", () => {
    vi.useFakeTimers();
    const timer = idleTimer(1_000, 10_000);
    vi.advanceTimersByTime(10_001);
    expect(timer.signal.aborted).toBe(true);
    expect(timer.firstTokenMs()).toBeNull();
  });
});
