import { describe, it, expect, vi } from "vitest";
import { onActivate } from "./a11y";

describe("onActivate", () => {
  const ev = (key: string) => {
    const e = new KeyboardEvent("keydown", { key, cancelable: true });
    return e as KeyboardEvent & { currentTarget: Element };
  };

  it("feuert bei Enter und Leertaste", () => {
    const fn = vi.fn();
    const h = onActivate(fn);
    h(ev("Enter"));
    h(ev(" "));
    h(ev("Spacebar"));
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("ignoriert andere Tasten", () => {
    const fn = vi.fn();
    const h = onActivate(fn);
    h(ev("a"));
    h(ev("Tab"));
    h(ev("ArrowDown"));
    expect(fn).not.toHaveBeenCalled();
  });

  it("verhindert das Standardverhalten (Scrollen der Leertaste)", () => {
    const h = onActivate(() => {});
    const e = ev(" ");
    h(e);
    expect(e.defaultPrevented).toBe(true);
  });
});
