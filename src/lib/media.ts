// Camera photos are compressed on the phone before they are stored or sent:
// longest edge 1600 px, JPEG at 0.72. A 4 MB iPhone photo lands around 250-400 KB.

import type { Attachment } from "./data/types";
import { blobs } from "./device/db";
import { uuid } from "./sync/engine";

export const PHOTO_MAX_EDGE = 1600;
export const PHOTO_QUALITY = 0.72;
export const FILE_MAX_BYTES = 15 * 1024 * 1024;

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall back to <img> (older Safari, HEIC) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function compressPhoto(file: Blob, maxEdge = PHOTO_MAX_EDGE, quality = PHOTO_QUALITY) {
  const img = await decode(file);
  const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img.source, 0, 0, width, height);
  img.close?.();
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn’t read that photo"))), "image/jpeg", quality));
  return { blob, width, height };
}

/** Store a captured photo or file on the device and describe it for the form. */
export async function addAttachment(file: File, fieldId: string, kind: "photo" | "file"): Promise<Attachment> {
  const id = `att-${uuid()}`;
  const takenAt = new Date(file.lastModified || Date.now()).toISOString();
  if (kind === "photo" && file.type.startsWith("image/")) {
    const { blob, width, height } = await compressPhoto(file);
    const name = file.name.replace(/\.\w+$/, "") + ".jpg";
    await blobs.put({ id, blob, name, mimeType: "image/jpeg", size: blob.size, width, height, createdAt: new Date().toISOString() });
    return { id, fieldId, kind, name, mimeType: "image/jpeg", size: blob.size, width, height, takenAt };
  }
  if (file.size > FILE_MAX_BYTES) throw new Error("Files can be up to 15 MB");
  await blobs.put({ id, blob: file, name: file.name, mimeType: file.type || "application/octet-stream", size: file.size, createdAt: new Date().toISOString() });
  return { id, fieldId, kind: "file", name: file.name, mimeType: file.type || "application/octet-stream", size: file.size, takenAt };
}
