"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilterRow, SearchInput, SelectInput, TextInput, errText, useConfirm } from "@/components/admin/kit";
import { Icon } from "@/components/icons";
import { Screen } from "@/components/shell";
import { Button, Empty, FieldShell, PageHeader, Pill, Sheet, Spinner, cx, fmtBytes, fmtDate } from "@/components/ui";
import { useApp } from "@/lib/app/store";
import { DOC_CATEGORIES, type DocCategory, type LibraryDocument } from "@/lib/data/types";

const CATEGORY_LABEL: Record<DocCategory, string> = {
  manual: "Safety manual",
  sds: "Safety data sheets",
  policy: "Policies",
  emergency: "Emergency procedures",
  training: "Training and quick cards",
};

const SHORT_LABEL: Record<DocCategory, string> = { manual: "Manual", sds: "SDS", policy: "Policies", emergency: "Emergency", training: "Training" };

export default function LibraryPage() {
  return (
    <Suspense fallback={null}>
      <Library />
    </Suspense>
  );
}

function Library() {
  const { adapter, tiles, toast, employeeName } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const canManage = tiles.includes("library_admin");
  const manage = canManage && params.get("manage") === "1";
  const [docs, setDocs] = useState<LibraryDocument[] | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [opening, setOpening] = useState<string | null>(null);
  const [editing, setEditing] = useState<LibraryDocument | "new" | null>(null);
  const [history, setHistory] = useState<LibraryDocument | null>(null);
  const confirm = useConfirm();

  const load = useCallback(async () => {
    if (!adapter) return;
    setDocs(await adapter.listDocuments());
  }, [adapter]);
  useEffect(() => {
    void load();
  }, [load]);

  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (docs ?? []).filter((d) => (cat === "all" || d.category === cat) && (!n || `${d.title} ${d.description} ${d.fileName}`.toLowerCase().includes(n)));
  }, [docs, q, cat]);
  const groups = DOC_CATEGORIES.map((c) => [c, list.filter((d) => d.category === c)] as const).filter(([, l]) => l.length);

  async function open(doc: LibraryDocument, download: boolean) {
    if (!adapter) return;
    // Open the tab synchronously so Safari doesn't block it as a popup.
    const win = download ? null : window.open("", "_blank");
    setOpening(doc.id);
    try {
      const blob = await adapter.documentBlob(doc);
      const url = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = doc.fileName;
        a.click();
      } else if (win) win.location.href = url;
      else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      win?.close();
      toast(errText(e, "Couldn’t open the file"), "bad");
    } finally {
      setOpening(null);
    }
  }

  async function move(doc: LibraryDocument, dir: -1 | 1) {
    if (!adapter || !docs) return;
    const same = docs.filter((d) => d.category === doc.category);
    const i = same.findIndex((d) => d.id === doc.id);
    const other = same[i + dir];
    if (!other) return;
    try {
      await adapter.updateDocument(doc.id, { sortOrder: other.sortOrder });
      await adapter.updateDocument(other.id, { sortOrder: doc.sortOrder });
      await load();
    } catch (e) {
      toast(errText(e), "bad");
    }
  }

  function remove(doc: LibraryDocument) {
    confirm.ask("Remove document?", <>“{doc.title}” and its {doc.history.length + 1} version{doc.history.length ? "s" : ""} will be removed for everyone.</>, "Remove", async () => {
      try {
        await adapter!.deleteDocument(doc.id);
        await load();
        toast("Document removed", "ok");
      } catch (e) {
        toast(errText(e), "bad");
      }
    });
  }

  const setManage = (on: boolean) => router.replace(on ? "/library/?manage=1" : "/library/");

  return (
    <Screen title={manage ? "Manage library" : "Safety library"} wide back={manage ? () => setManage(false) : undefined}>
      <PageHeader
        eyebrow={docs ? `${docs.length} documents` : "Library"}
        title={manage ? "Manage library" : "Safety library"}
        actions={
          canManage ? (
            manage ? (
              <Button variant="primary" icon="upload" onClick={() => setEditing("new")} data-testid="upload-doc">
                Upload document
              </Button>
            ) : (
              <Button icon="edit" onClick={() => setManage(true)} data-testid="manage-library">
                Manage
              </Button>
            )
          ) : undefined
        }
      >
        {manage ? "Upload, replace, reorder and remove. Replacing a file keeps the earlier versions on record." : "The company safety manual, SDS sheets, policies and emergency procedures. Open any of them on site."}
      </PageHeader>

      <div className="space-y-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search documents" label="Search documents" />
        <FilterRow
          value={cat}
          onChange={setCat}
          label="Category"
          options={[{ value: "all", label: "All" }, ...DOC_CATEGORIES.filter((c) => docs?.some((d) => d.category === c)).map((c) => ({ value: c, label: SHORT_LABEL[c] }))]}
        />
      </div>

      {docs === null ? (
        <div className="mt-8 space-y-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-12" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <Empty icon="library" title={docs.length ? "Nothing matches" : "No documents yet"}>
          {docs.length ? "Try another word or category." : canManage ? "Upload the safety manual to get started." : "Your safety team hasn’t added any yet."}
        </Empty>
      ) : (
        groups.map(([c, items]) => (
          <section key={c} className="mt-9" aria-labelledby={`cat-${c}`}>
            <h2 id={`cat-${c}`} className="label-mono pb-2">
              {CATEGORY_LABEL[c]}
            </h2>
            <ul className="divide-y divide-hair border-y border-hair">
              {items.map((d, i) => (
                <li key={d.id} className={cx("flex min-h-[72px] items-center gap-3 py-3", manage && "flex-wrap sm:flex-nowrap")} data-testid="doc-row">
                  <button onClick={() => open(d, false)} className="group flex min-w-0 flex-1 items-center gap-3.5 text-left" aria-label={`Open ${d.title}`}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-ink/[0.05] text-ink-2">
                      {opening === d.id ? <Spinner /> : <Icon name={d.mimeType === "application/pdf" ? "pdf" : "file"} size={22} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] leading-snug font-semibold group-hover:underline group-hover:decoration-hair-2 group-hover:underline-offset-4">{d.title}</span>
                      <span className="mt-0.5 block truncate text-[13.5px] text-ink-3">
                        {manage ? d.fileName : d.description}
                      </span>
                    </span>
                    <span className="tnum hidden w-[170px] shrink-0 text-right text-[13.5px] text-ink-3 lg:block">
                      v{d.version} · {fmtDate(d.updatedAt, { month: "short", day: "numeric", year: "numeric" })}
                      {d.size ? ` · ${fmtBytes(d.size)}` : ""}
                    </span>
                  </button>
                  {manage ? (
                    <div className="-mt-2 flex w-full shrink-0 items-center justify-end pb-1 sm:mt-0 sm:w-auto sm:pb-0">
                      <span className="flex">
                        <ActionIcon icon="chev-u" label={`Move ${d.title} up`} onClick={() => move(d, -1)} disabled={i === 0} />
                        <ActionIcon icon="chev-d" label={`Move ${d.title} down`} onClick={() => move(d, 1)} disabled={i === items.length - 1} />
                      </span>
                      <ActionIcon icon="edit" label={`Edit ${d.title}`} onClick={() => setEditing(d)} />
                      <ActionIcon icon="history" label={`Versions of ${d.title}`} onClick={() => setHistory(d)} />
                      <ActionIcon icon="trash" label={`Remove ${d.title}`} onClick={() => remove(d)} danger />
                    </div>
                  ) : (
                    <ActionIcon icon="download" label={`Download ${d.title}`} onClick={() => open(d, true)} />
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <DocEditor doc={editing} onClose={() => setEditing(null)} onSaved={load} nextOrder={(docs?.reduce((m, d) => Math.max(m, d.sortOrder), 0) ?? 0) + 1} />
      <Sheet open={!!history} onClose={() => setHistory(null)} title="Version history">
        {history && (
          <>
            <p className="pb-3 text-[15px] text-ink-3">{history.title}</p>
            <ol className="divide-y divide-hair border-y border-hair">
              {[{ version: history.version, fileName: history.fileName, updatedAt: history.updatedAt, updatedBy: history.updatedBy }, ...[...history.history].reverse()].map((h, i) => (
                <li key={h.version} className="flex items-center gap-3 py-3">
                  <span className="w-9 font-mono text-[13px] font-medium text-ink-3">v{h.version}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{h.fileName}</span>
                    <span className="block text-[13.5px] text-ink-3">
                      {fmtDate(h.updatedAt, { month: "short", day: "numeric", year: "numeric" })} · {employeeName(h.updatedBy)}
                    </span>
                  </span>
                  {i === 0 && <Pill tone="ok">Current</Pill>}
                </li>
              ))}
            </ol>
          </>
        )}
      </Sheet>
      {confirm.node}
    </Screen>
  );
}

function ActionIcon({ icon, label, onClick, disabled, danger }: { icon: string; label: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cx(
        "press flex h-11 w-11 items-center justify-center rounded-full text-ink-3 disabled:opacity-25",
        danger ? "hover:bg-bad-wash hover:text-bad" : "hover:bg-ink/[0.05] hover:text-ink",
      )}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}

function DocEditor({ doc, onClose, onSaved, nextOrder }: { doc: LibraryDocument | "new" | null; onClose: () => void; onSaved: () => Promise<void>; nextOrder: number }) {
  const { adapter, toast } = useApp();
  const isNew = doc === "new";
  const existing = doc && doc !== "new" ? doc : null;
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocCategory>("policy");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [prev, setPrev] = useState(doc);
  const input = useRef<HTMLInputElement>(null);
  if (doc !== prev) {
    setPrev(doc);
    setTitle(existing?.title ?? "");
    setCategory(existing?.category ?? "policy");
    setDescription(existing?.description ?? "");
    setFile(null);
  }

  async function save() {
    if (!adapter) return;
    if (!title.trim()) return toast("Add a title", "bad");
    if (isNew && !file) return toast("Choose a file to upload", "bad");
    setBusy(true);
    try {
      if (isNew && file) {
        await adapter.uploadDocument({ title: title.trim(), category, description: description.trim(), sortOrder: nextOrder }, file);
        toast("Document uploaded", "ok");
      } else if (existing) {
        await adapter.updateDocument(existing.id, { title: title.trim(), category, description: description.trim() });
        if (file) await adapter.replaceDocument(existing.id, file);
        toast(file ? `Replaced with version ${existing.version + 1}` : "Document saved", "ok");
      }
      await onSaved();
      onClose();
    } catch (e) {
      toast(errText(e), "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={!!doc}
      onClose={onClose}
      title={isNew ? "Upload document" : "Edit document"}
      footer={
        <Button variant="primary" size="lg" block onClick={save} loading={busy} data-testid="save-doc">
          {isNew ? "Upload" : file ? "Save and replace file" : "Save"}
        </Button>
      }
    >
      <div className="space-y-5 pt-1">
        <TextInput label="Title" value={title} onChange={setTitle} required placeholder="e.g. Silica exposure control plan" id="doc-title" />
        <SelectInput label="Category" value={category} onChange={(v) => setCategory(v as DocCategory)} options={DOC_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
        <FieldShell label="Description" htmlFor="doc-desc">
          <textarea id="doc-desc" className="field" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One line crews will see under the title" />
        </FieldShell>
        <div>
          <div className="mb-2 text-[15px] font-medium">
            {isNew ? "File" : "Replace file"}
            {isNew && <span className="ml-1 text-accent-ink">*</span>}
          </div>
          <input ref={input} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg" className="sr-only" data-testid="doc-file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="press flex min-h-[64px] w-full items-center gap-3 rounded-[12px] border border-dashed border-hair-2 bg-surface px-4 text-left hover:border-ink-4"
          >
            <Icon name={file ? "file" : "upload"} size={22} className="text-ink-3" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15.5px] font-medium">{file ? file.name : existing ? `Current: ${existing.fileName}` : "Choose a PDF or document"}</span>
              <span className="block text-[13.5px] text-ink-3">{file ? fmtBytes(file.size) : existing ? `Version ${existing.version}. A new file becomes version ${existing.version + 1}.` : "PDF, Word, Excel or an image"}</span>
            </span>
          </button>
        </div>
      </div>
    </Sheet>
  );
}
