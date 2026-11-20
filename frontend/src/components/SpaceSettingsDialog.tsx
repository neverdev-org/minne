import { useSetSpaceWritingPreferences } from "@/api/hooks";
import type { Space } from "@/api/types";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WritingPreferencesField } from "@/components/WritingPreferencesField";

/**
 * Space settings (owner only). A plain dialog (bottom sheet on phones) with one section per
 * setting; writing preferences for now, room for name and members later.
 */
export function SpaceSettingsDialog({
  space,
  open,
  onOpenChange,
}: {
  space: Space;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const setPreferences = useSetSpaceWritingPreferences(space.id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Space settings</DialogTitle>
          <DialogDescription className="truncate">{space.name}</DialogDescription>
        </DialogHeader>
        <section>
          <WritingPreferencesField
            label="How notes in this space should be written and kept"
            value={space.writingPreferences}
            save={(text) => setPreferences.mutateAsync(text)}
            saving={setPreferences.isPending}
          />
        </section>
      </DialogContent>
    </Dialog>
  );
}
