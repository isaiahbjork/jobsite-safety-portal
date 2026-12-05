import { describe, expect, it } from "vitest";
import { packBlob, unpackBlob } from "../../src/lib/idb-blob";

describe("blob packing for IndexedDB", () => {
  it("round-trips bytes and type", async () => {
    const src = new Blob([new Uint8Array([1, 2, 3, 250])], { type: "image/jpeg" });
    const packed = await packBlob(src);
    expect(packed.bytes).toBeInstanceOf(ArrayBuffer);
    const back = unpackBlob(structuredClone(packed))!;
    expect(back.type).toBe("image/jpeg");
    expect([...new Uint8Array(await back.arrayBuffer())]).toEqual([1, 2, 3, 250]);
  });
  it("passes through stored Blobs and empty values", () => {
    const b = new Blob(["x"]);
    expect(unpackBlob(b)).toBe(b);
    expect(unpackBlob(undefined)).toBeNull();
  });
});
