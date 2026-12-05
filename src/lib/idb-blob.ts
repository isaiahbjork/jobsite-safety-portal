// Safari won't store Blob or File objects in IndexedDB in private browsing (and some WebKit
// builds refuse them outright: "Error preparing Blob/File data to be stored in object store").
// So photos and files are stored as bytes plus a type, and rebuilt into a Blob on read.
// Reads still accept a plain Blob, for records written before this change.

export interface PackedBlob {
  packed: 1;
  type: string;
  bytes: ArrayBuffer;
}

export async function packBlob(b: Blob): Promise<PackedBlob> {
  return { packed: 1, type: b.type, bytes: await b.arrayBuffer() };
}

export function unpackBlob(v: Blob | PackedBlob | null | undefined): Blob | null {
  if (!v) return null;
  if (typeof Blob !== "undefined" && v instanceof Blob) return v;
  const p = v as PackedBlob;
  return p.packed === 1 ? new Blob([p.bytes], { type: p.type }) : null;
}
