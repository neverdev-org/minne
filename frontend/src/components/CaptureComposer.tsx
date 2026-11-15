import {
  forwardRef,
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, Maximize2, Pencil, Send } from "lucide-react";
import { useCreateNote, useSpaces } from "@/api/hooks";
import { errorMessage } from "@/api/client";
import type { Note } from "@/api/types";
import { cn, isMac } from "@/lib/utils";
import { useToast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { WikiSuggestionList, activeWikiToken, useWikiSuggestions } from "@/components/WikiAutocomplete";

const SPACE_KEY = "minne.capture.space";
const DRAFT_KEY = "minne.capture.draft";

export interface CaptureComposerHandle {
  focus: () => void;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private mode: the draft simply does not survive the tab
  }
}

/**
 * Quick capture for the home page: one line for a thought, expand to add a body.
 * The target space is remembered per browser; `[[` title completion works in the
 * body. Components are deliberately not offered here — the full editor is one
 * click away and carries the text over.
 */
export const CaptureComposer = forwardRef<
  CaptureComposerHandle,
  { onSaved: (note: Note, spaceName: string) => void; onOpenChange?: (open: boolean) => void }
>(function CaptureComposer({ onSaved, onOpenChange }, ref) {
  const spaces = useSpaces();
  const { toast } = useToast();
  const targets = useMemo(() => (spaces.data ?? []).filter((s) => s.role !== "viewer"), [spaces.data]);

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [spaceId, setSpaceId] = useState<string | null>(null);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  // Draft survives a collapse or a reload of the page, in this browser only.
  const [draftLoaded, setDraftLoaded] = useState(false);
  useEffect(() => {
    try {
      const draft = readStorage(DRAFT_KEY);
      if (draft) {
        const d = JSON.parse(draft) as { title?: string; body?: string };
        setTitle(d.title ?? "");
        setBody(d.body ?? "");
      }
    } catch {
      // corrupt draft: start empty
    }
    setDraftLoaded(true);
  }, []);
  useEffect(() => {
    if (!draftLoaded) return;
    writeStorage(DRAFT_KEY, title.trim() || body.trim() ? JSON.stringify({ title, body }) : null);
  }, [draftLoaded, title, body]);

  // The remembered space, else the default (oldest owned — the list is ordered by creation).
  useEffect(() => {
    if (!spaces.data?.length) return;
    setSpaceId((cur) => {
      if (cur && spaces.data.some((s) => s.id === cur && s.role !== "viewer")) return cur;
      const remembered = readStorage(SPACE_KEY);
      if (remembered) {
        const s = spaces.data.find((x) => x.id === remembered && x.role !== "viewer");
        if (s) return s.id;
      }
      return (spaces.data.find((s) => s.role === "owner") ?? spaces.data[0]).id;
    });
  }, [spaces.data]);

  const space = targets.find((s) => s.id === spaceId);
  const create = useCreateNote(spaceId ?? undefined);

  // Wiki completion in the body, scoped to the chosen space.
  const taRef = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<[number, number] | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const token = useMemo(() => (caret === null ? null : activeWikiToken(body, caret)), [body, caret]);
  const deferredQuery = useDeferredValue(token?.query ?? "");
  const suggestions = useWikiSuggestions(
    open ? (spaceId ?? undefined) : undefined,
    token && deferredQuery === token.query ? deferredQuery : "",
  );
  const wikiOpen =
    open && !!token && token.query === deferredQuery && dismissed !== token.query && suggestions.items.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset the highlighted suggestion when the query changes
  useEffect(() => setActive(0), [token?.query]);
  useEffect(() => {
    if (!token) setDismissed(null);
  }, [token]);

  const pickWiki = useCallback(
    (inner: string) => {
      const at = taRef.current?.selectionStart ?? caret;
      const tok = at === null ? null : activeWikiToken(body, at);
      if (!tok || at === null) return;
      const next = `${body.slice(0, tok.start)}[[${inner}${body.slice(at)}`;
      pendingSelection.current = [tok.start + 2 + inner.length, tok.start + 2 + inner.length];
      setDismissed(null);
      setBody(next);
    },
    [body, caret],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each committed text change
  useLayoutEffect(() => {
    const sel = pendingSelection.current;
    const el = taRef.current;
    if (!sel || !el) return;
    pendingSelection.current = null;
    el.focus();
    el.setSelectionRange(sel[0], sel[1]);
  }, [body]);

  // Grow with the text, from six rows up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever the text changes
  useLayoutEffect(() => {
    const el = taRef.current;
    if (!el || !open) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, el.offsetHeight || 0, 132)}px`;
  }, [body, open]);

  // Clicking out with nothing typed puts the lid back on; with text it stays open.
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (boxRef.current?.contains(e.target as Node)) return;
      if (!title.trim() && !body.trim()) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, title, body]);

  useImperativeHandle(ref, () => ({
    focus: () => {
      setOpen(true);
      titleInputRef.current?.focus();
    },
  }));
  const titleInputRef = useRef<HTMLInputElement>(null);

  const dirty = title.trim() !== "" || body.trim() !== "";
  const save = useCallback(() => {
    const t = title.trim();
    const b = body.trim();
    if (!dirty || !spaceId || create.isPending) return;
    const markdown = t ? `# ${t}\n${b ? `\n${b}\n` : ""}` : `${b}\n`;
    create.mutate(
      { title: t || undefined, markdown },
      {
        onSuccess: (note) => {
          setTitle("");
          setBody("");
          setOpen(false);
          onSaved(note, space?.name ?? "your notes");
        },
        onError: (err) => toast({ title: "Could not save", description: errorMessage(err), tone: "error" }),
      },
    );
  }, [title, body, dirty, spaceId, create, space?.name, onSaved, toast]);

  const fullEditorUrl = `/spaces/${spaceId ?? ""}/new${
    title || body ? `?${new URLSearchParams({ ...(title ? { title } : {}), ...(body ? { body } : {}) })}` : ""
  }`;

  const collapseOnEscape = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (wikiOpen) {
      setDismissed(token?.query ?? "");
      return;
    }
    setOpen(false); // the draft stays in state and localStorage: Escape never eats text
    (document.activeElement as HTMLElement | null)?.blur();
  };

  if (!spaces.data) return null;
  if (!spaceId || targets.length === 0) {
    return (
      <div className="mb-6 rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
        No space to write to yet — create one from the sidebar first.
      </div>
    );
  }

  // One input in both states: it is the focused element when the box opens, so focus (and the
  // phone keyboard, which only appears for a focus inside a tap) is never lost to a remount.
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape bubbling up from the inputs inside collapses the box.
    <div
      ref={boxRef}
      onKeyDown={collapseOnEscape}
      className={cn(
        "mb-6 rounded-xl border bg-card transition-shadow",
        open
          ? "p-3 shadow-md"
          : "flex h-12 items-center gap-2.5 px-3.5 shadow-sm focus-within:border-ring focus-within:shadow",
      )}
    >
      {!open && <Pencil className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
      <input
        ref={titleInputRef}
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !body.trim()) {
            e.preventDefault();
            save();
          }
        }}
        placeholder={open ? "Title" : "Jot something down…"}
        aria-label={open ? "Note title" : "Quick note"}
        className={cn(
          "min-w-0 flex-1 bg-transparent outline-none placeholder:font-normal placeholder:text-muted-foreground",
          open ? "w-full text-base font-medium" : "text-sm",
        )}
      />
      {!open && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            titleInputRef.current?.focus();
          }}
          className="shrink-0 rounded-full border bg-muted/40 px-2.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
          title="Where this note goes"
        >
          {space?.name ?? "Space"}
        </button>
      )}
      {open && (
        <>
          <div className="relative mt-1">
            <textarea
              ref={taRef}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart)}
              onClick={() => setCaret(taRef.current?.selectionStart ?? null)}
              onBlur={() => setCaret(null)}
              onKeyDown={(e) => {
                if (wikiOpen) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActive((i) => (i + 1) % suggestions.items.length);
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActive((i) => (i - 1 + suggestions.items.length) % suggestions.items.length);
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    const item = suggestions.items[active];
                    if (item) pickWiki(item.inner);
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setDismissed(token?.query ?? "");
                    return;
                  }
                }
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  save();
                }
              }}
              placeholder={"More lines… Enter on the title saves a one-liner; ⌘/Ctrl+Enter saves this."}
              aria-label="Note body"
              rows={6}
              spellCheck={false}
              autoCapitalize="sentences"
              className="w-full resize-none bg-transparent pt-1 text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
            />
            {wikiOpen && (
              <WikiSuggestionList
                items={suggestions.items}
                active={active}
                onPick={(item) => pickWiki(item.inner)}
                onHover={setActive}
              />
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2.5">
            <div className="relative">
              <select
                value={spaceId}
                onChange={(e) => {
                  setSpaceId(e.target.value);
                  writeStorage(SPACE_KEY, e.target.value);
                }}
                aria-label="Save to space"
                className="h-8 appearance-none rounded-lg border bg-muted/30 pl-2.5 pr-7 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:border-ring"
              >
                {targets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
            </div>
            <Button variant="ghost" size="sm" asChild className="h-8 text-xs text-muted-foreground">
              <Link to={fullEditorUrl}>
                <Maximize2 /> Full editor
              </Link>
            </Button>
            <div className="flex-1" />
            <Button size="sm" className="h-8" onClick={save} disabled={!dirty || create.isPending}>
              {create.isPending ? <Send className="animate-pulse" /> : <Check />}
              Save
              <kbd className="ml-1 hidden rounded border border-border px-1 font-mono text-[10px] text-muted-foreground sm:inline">
                {isMac() ? "⌘" : "Ctrl"}↵
              </kbd>
            </Button>
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Plain lines only here — components and nesting live in the{" "}
            <Link to={fullEditorUrl} className="text-link underline-offset-2 hover:underline">
              full editor
            </Link>
            .
          </p>
        </>
      )}
    </div>
  );
});
