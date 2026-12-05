"use client";

import { useEffect, useState } from "react";
import type { DataAdapter } from "@/lib/data/adapter";
import { useApp } from "@/lib/app/store";
import { blobs } from "@/lib/device/db";

/** A photo or file lives on the phone until it syncs, then on the server. Look in both. */
export async function getMediaBlob(adapter: DataAdapter | null, id: string): Promise<Blob | null> {
  const local = await blobs.get(id);
  if (local) return local.blob;
  return adapter ? adapter.mediaBlob(id).catch(() => null) : null;
}

export function useMediaUrl(id: string) {
  const { adapter } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    let cancelled = false;
    getMediaBlob(adapter, id).then((b) => {
      if (!b || cancelled) return;
      u = URL.createObjectURL(b);
      setUrl(u);
    });
    return () => {
      cancelled = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [adapter, id]);
  return url;
}
