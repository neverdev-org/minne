import { useEffect, useState } from "react";
import { useMoveNote, useSpaceTree, useSpaces } from "@/api/hooks";
import { errorMessage } from "@/api/client";
import type { Note } from "@/api/types";
import { useToast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TreePicker } from "./TreePicker";

export function MoveNoteDialog({ note, open, onOpenChange }: { note: Note; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data: spaces } = useSpaces();
  const [spaceId, setSpaceId] = useState<string>(note.spaceId);
  const [parentId, setParentId] = useState<string | null>(null);
  const tree = useSpaceTree(spaceId, open);
  const move = useMoveNote(note.id);
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      setSpaceId(note.spaceId);
      setParentId(null);
    }
  }, [open, note.spaceId]);

  const unchanged = spaceId === note.spaceId && parentId === null;

  // Count how many notes will move — just the note itself plus its immediate children shown in the description.
  const childCount = note.children?.length ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move “{note.title || "Untitled"}”</DialogTitle>
          <DialogDescription>
            Pick a target space and parent page (or top level).
            {childCount > 0 && ` ${childCount} nested ${childCount === 1 ? "page moves" : "pages move"} with it.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          {/* Space picker */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Space</label>
            <select
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              value={spaceId}
              onChange={(e) => { setSpaceId(e.target.value); setParentId(null); }}
            >
              {(spaces ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.id === note.spaceId ? "(current)" : ""}
                </option>
              ))}
            </select>
          </div>
          {/* Parent picker */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Parent page (or top level)</label>
            <TreePicker tree={tree.data} loading={tree.isLoading} value={parentId} onChange={setParentId} excludeId={note.id} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={unchanged || move.isPending}
            onClick={() =>
              move.mutate(
                { parentId: parentId ?? null, spaceId: spaceId !== note.spaceId ? spaceId : undefined },
                {
                  onSuccess: () => {
                    onOpenChange(false);
                    toast({ title: "Note moved", tone: "success" });
                  },
                  onError: (err) => toast({ title: "Could not move note", description: errorMessage(err), tone: "error" }),
                },
              )
            }
          >
            {move.isPending ? "Moving…" : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
