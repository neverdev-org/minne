import { useMe, useSetMyWritingPreferences } from "@/api/hooks";
import { ErrorState, PageHeader } from "@/components/States";
import { PageSkeleton } from "@/components/ui/skeleton";
import { WritingPreferencesField } from "@/components/WritingPreferencesField";
import { SettingsNav } from "./SettingsConnect";

export default function WritingPage() {
  const me = useMe();
  const save = useSetMyWritingPreferences();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Writing"
        description="How your AI clients should write, structure and maintain your notes in Minne. Each space can add its own in Space settings."
      />
      <SettingsNav />
      {me.isLoading && <PageSkeleton />}
      {me.isError && <ErrorState error={me.error} retry={() => me.refetch()} />}
      {me.data && (
        <section className="rounded-xl border bg-card p-5">
          <WritingPreferencesField
            label="How I want my notes written and kept"
            value={me.data.writingPreferences}
            save={(text) => save.mutateAsync(text)}
            saving={save.isPending}
          />
        </section>
      )}
    </div>
  );
}
