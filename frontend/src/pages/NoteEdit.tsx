import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { applyPatch } from "@minne/core";
import { AlertCircle, Save } from "lucide-react";
import { useNote, usePutNote, useSpace } from "@/api/hooks";
import { errorMessage, isApiError } from "@/api/client";
import type { Note, StaleConflict } from "@/api/types";
import { isMac } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { OutlineRail, columnClass, frameClass, hasRail } from "@/components/OutlineRail";
import type { OutlineItem } from "@/lib/blocks";
import { PageSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/States";
import { NoteHeader } from "@/components/NoteHeader";

export default function NoteEditPage() {
  const { id = "" } = useParams<{ id: string }>();
  const note = useNote(id, { refetchOnMount: "always" });
  if (note.isLoading) return <PageSkeleton />;
  if (note.isError) return <ErrorState error={note.error} retry={() => note.refetch()} />;
  return <Editor key={note.data!.id} note={note.data!} />;
}

function Editor({ note }: { note: Note }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const put = usePutNote(note.id);
  const [text, setText] = useState(note.markdown);
  const [version, setVersion] = useState(note.version);
  const [conflict, setConflict] = useState<StaleConflict | null>(null);
  // Start from the saved outline so the frame matches the view the moment the editor opens.
  const [outline, setOutline] = useState<OutlineItem[]>(note.outline ?? []);
  // The header's title is an input over the note's H1: typing there rewrites the H1 line, and
  // editing the H1 in the Markdown updates it back. The Markdown stays the single source of truth;
  // `titleDraft` only holds what is typed until it parses (an empty field, mid-edit).
  const [title, setTitle] = useState<string | null>(note.title);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const onParsed = useCallback((p: { outline: OutlineItem[]; title: string | null }) => {
    setOutline(p.outline);
    setTitle(p.title);
    // A parse triggered from the Markdown textarea supersedes whatever was typed in the title field.
    if (document.activeElement instanceof HTMLTextAreaElement) setTitleDraft(null);
  }, []);
  const onTitleChange = useCallback((next: string) => {
    setTitleDraft(next);
    if (next.trim()) setText((md) => applyPatch(md, [{ op: "set_title", title: next.trim() }]).markdown);
  }, []);
  const focusBody = useCallback(() => {
    setTitleDraft(null);
    document.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  }, []);
  const space = useSpace(note.spaceId);
  const rail = hasRail(outline);
  const dirty = text !== note.markdown;

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  function save(overrideVersion?: number) {
    put.mutate(
      { version: overrideVersion ?? version, markdown: text },
      {
        onSuccess: (n) => {
          toast({ title: "Saved", description: `Version ${n.version}`, tone: "success" });
          navigate(`/notes/${n.id}`);
        },
        onError: (err) => {
          if (isApiError(err, 409) && err.body && typeof err.body === "object") {
            const b = err.body as Partial<StaleConflict>;
            setConflict({
              error: b.error ?? "stale version",
              version: Number(b.version ?? 0),
              markdown: String(b.markdown ?? ""),
            });
            return;
          }
          toast({ title: "Could not save", description: errorMessage(err), tone: "error" });
        },
      },
    );
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!put.isPending) save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // re-bound each render so it sees the latest text/version

  return (
    <div className={frameClass(rail)}>
      <article className={columnClass(rail)}>
        <NoteHeader
          note={note}
          spaceName={space.data?.name}
          title={titleDraft ?? title}
          onTitleChange={onTitleChange}
          onTitleSubmit={focusBody}
          onTitleBlur={() => setTitleDraft(null)}
          status={<span className="text-foreground/70">editing</span>}
          actions={
            <>
              <Button variant="outline" size="sm" asChild>
                <Link to={`/notes/${note.id}`}>Cancel</Link>
              </Button>
              <Button size="sm" onClick={() => save()} disabled={put.isPending || !!conflict}>
                <Save /> {put.isPending ? "Saving…" : "Save"}
                <kbd className="ml-1 hidden rounded border border-primary-foreground/30 px-1 font-mono text-[10px] opacity-80 sm:inline">
                  {isMac() ? "⌘" : "Ctrl"}S
                </kbd>
              </Button>
            </>
          }
        />

        {conflict && (
          <div className="mb-4 rounded-xl border border-tone-warning/50 bg-tone-warning/10 p-4 text-sm">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-tone-warning" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">This note changed while you were editing</div>
                <p className="mt-1 text-muted-foreground">
                  The server has version {conflict.version}; you started from version {version}. Reload to take the
                  server's text (your edits are lost), or overwrite it with yours.
                </p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-muted-foreground">
                    Show the server's current markdown
                  </summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-lg border bg-card p-3 font-mono text-xs leading-relaxed">
                    {conflict.markdown}
                  </pre>
                </details>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setText(conflict.markdown);
                      setVersion(conflict.version);
                      setConflict(null);
                    }}
                  >
                    Reload and lose my edits
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      setVersion(conflict.version);
                      setConflict(null);
                      save(conflict.version);
                    }}
                  >
                    Overwrite with mine
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConflict(null)}>
                    Keep editing
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        <MarkdownEditor value={text} onChange={setText} onParsed={onParsed} wikiSpaceId={note.spaceId} />
      </article>
      {rail && <OutlineRail outline={outline} links={false} />}
    </div>
  );
}
