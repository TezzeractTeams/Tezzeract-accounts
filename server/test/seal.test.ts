import { afterEach, describe, expect, it, vi } from "vitest";
import { seal, unseal } from "../src/util/crypto.js";

const SECRET = "a-secret-that-is-at-least-thirty-two-characters";

afterEach(() => {
  vi.useRealTimers();
});

describe("seal / unseal", () => {
  it("round-trips a value", () => {
    const sealed = seal({ token: "abc" }, SECRET, "purpose", 60);
    expect(sealed).not.toContain("abc");
    expect(unseal(sealed, SECRET, "purpose")).toEqual({ token: "abc" });
  });

  it("rejects a value sealed for another purpose or with another secret", () => {
    const sealed = seal("x", SECRET, "purpose", 60);
    expect(unseal(sealed, SECRET, "other")).toBeUndefined();
    expect(unseal(sealed, `${SECRET}!`, "purpose")).toBeUndefined();
  });

  it("rejects a tampered value", () => {
    const sealed = seal("x", SECRET, "purpose", 60);
    const bytes = Buffer.from(sealed, "base64url");
    bytes.writeUInt8(bytes.readUInt8(bytes.length - 1) ^ 1, bytes.length - 1);
    expect(unseal(bytes.toString("base64url"), SECRET, "purpose")).toBeUndefined();
    expect(unseal("garbage", SECRET, "purpose")).toBeUndefined();
  });

  it("rejects an expired value", () => {
    vi.useFakeTimers();
    const sealed = seal("x", SECRET, "purpose", 60);
    vi.advanceTimersByTime(61_000);
    expect(unseal(sealed, SECRET, "purpose")).toBeUndefined();
  });
});
