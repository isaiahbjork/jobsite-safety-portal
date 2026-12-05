import Link from "next/link";
import { Mark } from "@/components/icons";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-paper px-6 text-center">
      <Mark size={56} />
      <p className="label-mono mt-8">404</p>
      <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.02em]">This page isn’t here</h1>
      <p className="mt-2 max-w-[36ch] text-[15.5px] leading-relaxed text-ink-3">The link may be old, or the page moved. Your drafts and forms on this phone are safe.</p>
      <Link href="/home/" className="press mt-8 inline-flex h-14 items-center rounded-[14px] bg-ink px-6 text-[17px] font-semibold text-white">
        Go to Home
      </Link>
    </main>
  );
}
