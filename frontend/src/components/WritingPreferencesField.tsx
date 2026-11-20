import { useEffect, useId, useState } from "react";
import { errorMessage } from "@/api/client";
import { cn } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Same cap as the API (WRITING_PREFERENCES_MAX): about 150 words. */
export const WRITING_PREFERENCES_MAX = 1000;

export const WRITING_PREFERENCES_PLACEHOLDER =
  "Write in Swedish. Start every note with a one-line summary.\nDecisions always as a decision block, including what was ruled out.";

export const WRITING_PREFERENCES_HINT =
  "Sent to your AI clients the next time they connect. Only you can change this; models can't.";

/**
 * Textarea + counter + Save for a writing-preferences text (global or per space). `save`
 * resolves when stored; the field resets its dirty state to whatever the server kept.
 */
export function WritingPreferencesField({
  label,
  value,
  save,
  saving,
  onSaved,
}: {
  label: string;
  value: string | null | undefined;
  save: (text: string) => Promise<unknown>;
  saving: boolean;
  onSaved?: () => void;
}) {
  const id = useId();
  const { toast } = useToast();
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);

  const length = text.trim().length;
  const over = length > WRITING_PREFERENCES_MAX;
  const dirty = text.trim() !== (value ?? "").trim();

  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (over || !dirty) return;
        save(text.trim())
          .then(() => {
            toast({ title: "Saved", description: "Your AI clients pick this up the next time they connect." });
            onSaved?.();
          })
          .catch((err) => toast({ title: "Could not save", description: errorMessage(err), tone: "error" }));
      }}
    >
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={WRITING_PREFERENCES_PLACEHOLDER}
        rows={6}
        aria-describedby={`${id}-hint ${id}-count`}
        aria-invalid={over || undefined}
      />
      <div className="flex items-start justify-between gap-3 text-xs text-muted-foreground">
        <p id={`${id}-hint`}>{WRITING_PREFERENCES_HINT}</p>
        <span id={`${id}-count`} className={cn("shrink-0 tabular-nums", over && "font-medium text-destructive")}>
          {length}/{WRITING_PREFERENCES_MAX}
        </span>
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={saving || over || !dirty}>
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
