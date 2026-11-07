import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { parseWikilink } from "@minne/core";
import { AlertCircle, ArrowRightLeft, ChevronRight, CornerDownRight, FileText, Hash, Link2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { keys, useDeleteNote, useNote, usePatchNote, useSpace } from "@/api/hooks";
import { errorMessage, isApiError } from "@/api/client";
import type { Note, NoteBacklink, NoteLink } from "@/api/types";
import type { Block, ChecklistItem } from "@/lib/blocks";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { BlockRenderer } from "@/components/blocks/BlockRenderer";
import { OutlineRail, columnClass, frameClass, hasRail } from "@/components/OutlineRail";
import { ClientBadge } from "@/components/ClientBadge";
import { WikilinksProvider } from "@/components/WikiLink";
import { ErrorState, EmptyState } from "@/components/States";
import { MoveNoteDialog } from "@/components/MoveNoteDialog";
import { ShareMenu } from "@/components/ShareDialog";
import { Button } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export default function NotePage() {
  const { id = "" } = useParams<{ id: string }>();
  const note = useNote(id);
  if (note.isLoading) return <PageSkeleton />;
  if (note.isError) {
    if (isApiError(note.error, 404)) return <EmptyState icon={FileText} title="Note not found" description="It may have been deleted." action={<Button asChild variant="outline" size="sm"><Link to="/">Back to recent</Link></Button>} />;
    return <ErrorState error={note.error} retry={() => note.refetch()} />;
  }
  // Keyed so per-note state (pending toggles, dialogs, memoised handlers) resets on navigation.
  return <NoteView key={note.data!.id} note={note.data!} />;
}

function NoteView({ note }: { note: Note }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const space = useSpace(note.spaceId);
  const patch = usePatchNote(note.id);
  const del = useDeleteNote();
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const [move, setMove] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Scroll to #block-id once the content is there, and highlight it briefly.
  useEffect(() => {
    const hash = location.hash.replace(/^#/, "");
    if (!hash) return;
    const el = document.getElementById(hash);
    if (!el) return;
    el.scrollIntoView({ block: "start", behavior: "smooth" });
    el.classList.add("ring-2", "ring-ring/50", "rounded-xl");
    const t = setTimeout(() => el.classList.remove("ring-2", "ring-ring/50", "rounded-xl"), 1800);
    return () => clearTimeout(t);
  }, [location.hash, note.id, note.version]);

  const onToggleCheck = (blockId: string, index: number, checked: boolean) => {
    const current = qc.getQueryData<Note>(keys.note(note.id));
    if (!current) return;
    qc.setQueryData(keys.note(note.id), { ...current, blocks: toggleInBlocks(current.blocks, blockId, index, checked) });
    setPending((s) => new Set(s).add(blockId));
    patch.mutate(
      { version: current.version, ops: [{ op: "toggle_check", block_id: blockId, index, checked }] },
      {
        onError: (err) => {
          qc.setQueryData(keys.note(note.id), current);
          if (isApiError(err, 409)) {
            toast({
              title: "This note changed elsewhere",
              description: "Reload it to see the latest version, then tick again.",
              tone: "error",
              action: { label: "Reload note", onClick: () => qc.invalidateQueries({ queryKey: keys.note(note.id) }) },
            });
          } else {
            toast({ title: "Could not update checklist", description: errorMessage(err), tone: "error" });
          }
        },
        onSettled: () =>
          setPending((s) => {
            const n = new Set(s);
            n.delete(blockId);
            return n;
          }),
      },
    );
  };

  const actions = useMemo(() => ({ onToggleCheck, pending }), [pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const outline = note.outline ?? [];
  const showRail = hasRail(outline);
  const children = note.children ?? [];
  // The page header already shows the title; don't render the leading H1 block twice.
  const first = note.blocks[0];
  const bodyBlocks = first && first.type === "heading" && first.depth === 1 ? note.blocks.slice(1) : note.blocks;
  const backlinks = note.backlinks ?? [];
  const links = note.links ?? [];
  // Wikilinks inside the note resolve through this map (see Markdown.tsx / WikiLink.tsx).
  const wikilinks = useMemo(
    () => ({
      spaceId: note.spaceId,
      byRaw: new Map(links.map((l) => [l.rawTarget, l])),
      onCreate: (title: string) => navigate(`/spaces/${note.spaceId}/new?title=${encodeURIComponent(title)}`),
    }),
    [note.spaceId, links, navigate],
  );

  return (
    <WikilinksProvider value={wikilinks}>
    <div className={frameClass(showRail)}>
      <article className={columnClass(showRail)}>
        {/* Breadcrumbs */}
        <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
          <Link to={`/spaces/${note.spaceId}`} className="hover:text-foreground">
            {space.data?.name ?? "Space"}
          </Link>
          {(note.breadcrumbs ?? []).map((b) => (
            <span key={b.id} className="flex items-center gap-1">
              <ChevronRight className="size-3.5" />
              <Link to={`/notes/${b.id}`} className="max-w-48 truncate hover:text-foreground">
                {b.title || "Untitled"}
              </Link>
            </span>
          ))}
        </nav>

        {/* Header */}
        <header className="mb-6">
          <div className="flex items-start justify-between gap-4">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight">{note.title || "Untitled"}</h1>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
                <Link to={`/notes/${note.id}/edit`}>
                  <Pencil /> Edit markdown
                </Link>
              </Button>
              <ShareMenu noteId={note.id} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon-sm" aria-label="More">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => navigate(`/notes/${note.id}/edit`)} className="sm:hidden">
                    <Pencil /> Edit markdown
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => navigate(`/spaces/${note.spaceId}/new?parent=${note.id}`)}>
                    <Plus /> New page inside
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMove(true)}>
                    <ArrowRightLeft /> Move…
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => navigator.clipboard?.writeText(note.id).then(() => toast({ title: "Note id copied" }))}>
                    <Hash /> Copy note id
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onSelect={() => setConfirmDelete(true)}>
                    <Trash2 /> Delete note
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <ClientBadge client={note.updatedByClient} />
            <Tooltip>
              <TooltipTrigger asChild>
                <span>updated {timeAgo(note.updatedAt)}</span>
              </TooltipTrigger>
              <TooltipContent>{formatDateTime(note.updatedAt)}</TooltipContent>
            </Tooltip>
            <span>v{note.version}</span>
            <span className="font-mono">{note.id.length > 12 ? note.id.slice(0, 8) + "…" : note.id}</span>
          </div>
        </header>

        {note.errors && note.errors.length > 0 && (
          <div className="mb-5 flex gap-2 rounded-lg border border-tone-warning/40 bg-tone-warning/10 px-3.5 py-2.5 text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-tone-warning" />
            <div>
              {note.errors.length} {note.errors.length === 1 ? "block has" : "blocks have"} invalid components; shown as raw code below.
            </div>
          </div>
        )}

        {/* Content */}
        {note.blocks.length === 0 ? (
          <EmptyState icon={FileText} title="This note is empty" action={<Button asChild size="sm" variant="outline"><Link to={`/notes/${note.id}/edit`}>Write something</Link></Button>} />
        ) : (
          <BlockRenderer blocks={bodyBlocks} actions={actions} />
        )}

        {/* Pages inside */}
        {children.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Pages inside</h2>
            <ul className="divide-y rounded-xl border bg-card">
              {children.map((c) => (
                <li key={c.id}>
                  <Link to={`/notes/${c.id}`} className="flex items-center gap-2.5 px-3.5 py-2.5 text-sm hover:bg-muted/50">
                    <CornerDownRight className="size-4 text-muted-foreground" />
                    <span className="flex-1 truncate font-medium">{c.title || "Untitled"}</span>
                    {c.updatedAt && <span className="text-xs text-muted-foreground">{timeAgo(c.updatedAt)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Links */}
        {(backlinks.length > 0 || links.length > 0) && (
          <section className="mt-10 grid gap-6 sm:grid-cols-2">
            <BacklinksPanel links={backlinks} total={note.backlinksTotal ?? backlinks.length} />
            <OutgoingPanel links={links} total={note.linksTotal ?? links.length} onCreate={wikilinks.onCreate} />
          </section>
        )}

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
          <span>
            Hover a block to see its id; models patch blocks by id. Created {note.createdAt ? formatDateTime(note.createdAt) : "—"}.
          </span>
          <Button asChild variant="ghost" size="xs">
            <Link to={`/notes/${note.id}/edit`}>
              <Pencil /> Edit markdown
            </Link>
          </Button>
        </footer>
      </article>

      {showRail && <OutlineRail outline={outline} activeHash={location.hash} />}

      <MoveNoteDialog note={note} open={move} onOpenChange={setMove} />
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{note.title || "Untitled"}”?</DialogTitle>
            <DialogDescription>
              This cannot be undone. {children.length > 0 && `${children.length} nested ${children.length === 1 ? "page moves" : "pages move"} up to the parent.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={del.isPending}
              onClick={() =>
                del.mutate(
                  { id: note.id, spaceId: note.spaceId, parentId: note.parentId },
                  {
                    onSuccess: () => {
                      toast({ title: "Note deleted" });
                      navigate(note.parentId ? `/notes/${note.parentId}` : `/spaces/${note.spaceId}`, { replace: true });
                    },
                    onError: (err) => toast({ title: "Could not delete", description: errorMessage(err), tone: "error" }),
                  },
                )
              }
            >
              {del.isPending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </WikilinksProvider>
  );
}

function displayLinkText(l: NoteLink): string {
  const wl = parseWikilink(l.rawTarget);
  return l.label ?? l.title ?? wl.target;
}

function OutgoingPanel({ links, total, onCreate }: { links: NoteLink[]; total: number; onCreate: (title: string) => void }) {
  return (
    <div>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Links to</h2>
      {links.length === 0 ? (
        <div className="text-sm text-muted-foreground">No outgoing links</div>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {links.map((l, i) => {
            const wl = parseWikilink(l.rawTarget);
            const display = displayLinkText(l);
            return (
              <li key={`${l.rawTarget}-${i}`} className="flex items-baseline gap-2">
                <Link2 className="size-3.5 shrink-0 translate-y-0.5 text-muted-foreground" />
                {l.noteId ? (
                  <Link to={`/notes/${l.noteId}${l.blockId ? `#${l.blockId}` : ""}`} className="truncate text-link hover:underline">
                    {display}
                  </Link>
                ) : l.visible === false ? (
                  <span className="truncate text-muted-foreground">{display}</span>
                ) : l.reason === "ambiguous" ? (
                  <span className="truncate text-muted-foreground underline decoration-dashed underline-offset-4" title="Several notes share this title">
                    {display}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="wiki-unresolved truncate text-left"
                    title="No note with this title yet — click to create it"
                    onClick={() => onCreate(wl.path[wl.path.length - 1] ?? wl.target)}
                  >
                    {display}
                  </button>
                )}
              </li>
            );
          })}
          {total > links.length && <li className="text-xs text-muted-foreground">…and {total - links.length} more</li>}
        </ul>
      )}
    </div>
  );
}

function BacklinksPanel({ links, total }: { links: NoteBacklink[]; total: number }) {
  return (
    <div>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Linked from</h2>
      {links.length === 0 ? (
        <div className="text-sm text-muted-foreground">No backlinks</div>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {links.map((b) => (
            <li key={b.noteId} className="min-w-0">
              <div className="flex items-baseline gap-2">
                <CornerDownRight className="size-3.5 shrink-0 translate-y-0.5 text-muted-foreground" />
                <Link to={`/notes/${b.noteId}${b.blockId ? `#${b.blockId}` : ""}`} className="truncate font-medium text-link hover:underline">
                  {b.title || "Untitled"}
                </Link>
              </div>
              {b.context && <div className="mt-0.5 truncate pl-5 text-xs text-muted-foreground" title={b.context}>{b.context}</div>}
            </li>
          ))}
          {total > links.length && <li className="text-xs text-muted-foreground">…and {total - links.length} more</li>}
        </ul>
      )}
    </div>
  );
}

function toggleInBlocks(blocks: Block[], blockId: string, index: number, checked: boolean): Block[] {
  return blocks.map((b) => {
    if (b.type !== "component") return b;
    if (b.id === blockId && b.props && Array.isArray(b.props.items)) {
      const items = (b.props.items as ChecklistItem[]).map((it, i) => (i === index ? { ...it, checked } : it));
      return { ...b, props: { ...b.props, items } };
    }
    if (b.children) return { ...b, children: toggleInBlocks(b.children, blockId, index, checked) };
    return b;
  });
}
