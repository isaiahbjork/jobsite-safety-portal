"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Mark } from "@/components/icons";
import { useApp } from "@/lib/app/store";

/** Launch screen: routes to home or sign-in once the session is known. */
export default function Launch() {
  const { status } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (status === "ready") router.replace("/home/");
    if (status === "signed-out") router.replace("/sign-in/");
  }, [status, router]);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-night">
      <Mark size={96} />
      <p className="mt-6 text-[22px] font-semibold tracking-[-0.02em] text-[#f3f0e8]">Halvard Field</p>
    </div>
  );
}
