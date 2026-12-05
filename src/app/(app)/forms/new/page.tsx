"use client";

// Deep link for home-screen shortcuts: /forms/new/?t=daily-report starts that form on the current project.

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { Screen } from "@/components/shell";
import { Spinner } from "@/components/ui";
import { beginForm } from "@/lib/app/drafts";
import { useApp } from "@/lib/app/store";
import { findTemplate } from "@/lib/forms/templates";

export default function NewFormPage() {
  return (
    <Suspense fallback={null}>
      <NewForm />
    </Suspense>
  );
}

function NewForm() {
  const t = useSearchParams().get("t") ?? "";
  const { me, dir, project, adapter } = useApp();
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !me || !dir) return;
    const template = findTemplate(t);
    if (!template || !project || (template.roles && !template.roles.some((r) => me.roles.includes(r)))) {
      router.replace("/forms/");
      return;
    }
    started.current = true;
    beginForm(adapter, template.id, project, me, dir.employees).then((d) => router.replace(`/forms/fill/?d=${d.id}`));
  }, [t, me, dir, project, router]);
  return (
    <Screen title="New form">
      <div className="flex justify-center py-24 text-ink-4">
        <Spinner />
      </div>
    </Screen>
  );
}
