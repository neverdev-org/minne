import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCreateNote, useSpaceTree } from "@/api/hooks";
import { errorMessage } from "@/api/client";
import { useToast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TreePicker } from "./TreePicker";

export function NewNoteDialog({
  spaceId,
  open,
  onOpenChange,
  defaultParent = null,
}: {
  spaceId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Parent preselected when opened from a note view. */
  defaultParent?: { id: string; title: string | null } | null;
}) {
  const [title, setTitle] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [parentId, setParentId] = useState<string | null>(defaultParent?.id ?? null);
  const [pickParent, setPickParent] = useState(false);
  const tree = useSpaceTree(spaceId, open && pickParent);
  const create = useCreateNote(spaceId);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      setParentId(defaultParent?.id ?? null);
      setPickParent(false);
    }
  }, [open, defaultParent?.id]);

  const parentLabel =
    parentId === null ? "Top level" : parentId === defaultParent?.id ? defaultParent?.title || "Untitled" : findTitle(tree.data, parentId) ?? "Selected page";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    const body = markdown.trim() ? markdown : t ? `# ${t}\n` : "";
    if (!t && !body) return;
    create.mutate(
      { title: t || undefined, markdown: body, parentId },
      {
        onSuccess: (note) => {
          setTitle("");
          setMarkdown("");
          onOpenChange(false);
          navigate(`/notes/${note.id}`);
        },
        onError: (err) => toast({ title: "Could not create note", description: errorMessage(err), tone: "error" }),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form className="contents" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>New note</DialogTitle>
            <DialogDescription>Markdown with component blocks. The first heading becomes the title.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="nn-title">Title</Label>
              <Input id="nn-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Weekly review" autoFocus />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="nn-md">Markdown</Label>
              <Textarea
                id="nn-md"
                value={markdown}
                onChange={(e) => setMarkdown(e.target.value)}
                placeholder={"Plain prose, or a component:\n\n```callout tone=tip\nSomething worth remembering.\n```"}
                className="min-h-40 font-mono text-[13px] leading-relaxed"
              />
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label>Parent page</Label>
                <button type="button" className="text-xs text-link underline-offset-2 hover:underline" onClick={() => setPickParent((p) => !p)}>
                  {pickParent ? "Done" : "Change"}
                </button>
              </div>
              {pickParent ? (
                <TreePicker tree={tree.data} loading={tree.isLoading} value={parentId} onChange={setParentId} />
              ) : (
                <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">{parentLabel}</div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending || (!title.trim() && !markdown.trim())}>
              {create.isPending ? "Creating…" : "Create note"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function findTitle(tree: { id: string; title: string | null; children: unknown[] }[] | undefined, id: string): string | undefined {
  if (!tree) return undefined;
  for (const n of tree) {
    if (n.id === id) return n.title || "Untitled";
    const t = findTitle(n.children as typeof tree, id);
    if (t) return t;
  }
  return undefined;
}
