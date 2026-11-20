import type { Block, OutlineItem } from "@/lib/blocks";

export interface User {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
  /** How the user wants notes written and kept (sent to MCP clients at connect). */
  writingPreferences?: string | null;
  /** Enabled sign-in methods on this server (dev, github, oidc). */
  authProviders: string[];
}

export interface SignInProvider {
  id: "github" | "oidc" | string;
  name: string;
}

export interface SignInProviders {
  /** True when the dev provider is on: visiting any page signs you in as the dev user. */
  dev: boolean;
  providers: SignInProvider[];
}

/** An external login attached to the current account. */
export interface Identity {
  id: string;
  provider: string;
  providerName: string;
  issuer: string;
  login: string | null;
  email: string | null;
  createdAt: string;
}

export interface Space {
  id: string;
  name: string;
  slug?: string;
  description?: string | null;
  createdAt?: string;
  /** Present on GET /spaces/:id ("Space + counts"). */
  noteCount?: number;
  threadCount?: number;
  counts?: { notes?: number; threads?: number };
  role?: "owner" | "editor" | "viewer";
  /** How notes in this space should be written and kept; only returned to the owner. */
  writingPreferences?: string | null;
}

/** POST /notes/:id/move */
export interface MoveResult {
  note: Note;
  moved: string[];
  fromSpace: string;
  toSpace: string;
  collisions: { title: string; siblingId: string }[];
  warnings: string[];
}

export interface NoteSummary {
  id: string;
  spaceId?: string;
  title: string | null;
  parentId?: string | null;
  position?: number;
  updatedAt: string;
  updatedByClient: string | null;
  version: number;
  snippet?: string | null;
}

export interface NoteTreeNode {
  id: string;
  title: string | null;
  parentId: string | null;
  position: number;
  updatedAt: string;
  children: NoteTreeNode[];
}

export interface NoteRef {
  id: string;
  title: string | null;
}

export interface NoteLink {
  /** Text inside `[[…]]` as written. */
  rawTarget: string;
  /** `[[Target|label]]` display override. */
  label?: string | null;
  /** Current title of the resolved target; null when unresolved or the space is hidden from the reader. */
  title?: string | null;
  noteId?: string | null;
  /** Block the `#anchor` resolved to in the target note. */
  blockId?: string | null;
  /** Why the link is unresolved; null when resolved. */
  reason?: "not_found" | "ambiguous" | null;
  /** False for cross-space links the reader cannot see: render as plain text. */
  visible?: boolean;
}

/** One incoming link: the linking note and the block/line holding the link. */
export interface NoteBacklink {
  noteId: string;
  title: string;
  /** Block of the linking note that holds the link ("" for prose). */
  blockId?: string;
  rawTarget?: string;
  context?: string;
}

export interface NoteChild extends NoteRef {
  updatedAt?: string;
}

export interface Note {
  id: string;
  spaceId: string;
  parentId: string | null;
  position: number;
  title: string | null;
  markdown: string;
  blocks: Block[];
  outline: OutlineItem[];
  version: number;
  backlinks: NoteBacklink[];
  backlinksTotal?: number;
  links: NoteLink[];
  linksTotal?: number;
  breadcrumbs?: NoteRef[];
  children?: NoteChild[];
  errors?: { blockId: string; message: string }[];
  updatedAt: string;
  updatedByClient: string | null;
  createdAt?: string;
}

export interface NoteVersion {
  id: string;
  noteId: string;
  version: number;
  diff: string;
  clientId: string | null;
  threadId?: string | null;
  userId?: string;
  createdAt: string;
}

export type ThreadAction = "created" | "patched" | "moved" | "read";

export interface ThreadNoteEntry {
  noteId: string;
  title?: string | null;
  action: ThreadAction;
  at: string;
}

export interface Thread {
  id: string;
  spaceId: string;
  clientId: string | null;
  clientName: string | null;
  title: string | null;
  /** False when the title is derived ("<client> · <date>") rather than set via save_thread. */
  named?: boolean;
  summary: string | null;
  decisions: string[] | null;
  startedAt: string;
  lastWriteAt: string;
  /** Note summaries touched by the thread (list + detail). */
  notes?: (NoteSummary & { action?: ThreadAction; at?: string; actions?: { action: ThreadAction; at: string }[] })[];
  /** Per-note actions (detail). */
  actions?: ThreadNoteEntry[];
}

export interface SearchHit {
  noteId: string;
  title: string | null;
  blockId: string | null;
  snippet: string;
  /** Relative to the best hit (1). */
  score: number;
  rank: number;
  matchedBy: ("fulltext" | "semantic")[];
}

export interface RecentPayload {
  threads: Thread[];
  notes: NoteSummary[];
}

export type ActivityKind = "created" | "patched" | "moved" | "deleted";

/** One merged line of GET /api/activity: one actor's writes to one note on one day. */
export interface ActivityEvent {
  id: string;
  /** Latest time in the merged group (ISO); the page regroups by local day from this. */
  at: string;
  /** YYYY-MM-DD as the server saw it (UTC). */
  day: string;
  kind: ActivityKind;
  note: { id: string; title: string; spaceId: string; spaceName: string } | null;
  actor:
    | { kind: "client"; clientId: string; clientName: string }
    | { kind: "web"; userId: string; displayName: string };
  count: number;
  threadIds: string[];
}

export interface ActivityPage {
  events: ActivityEvent[];
  next: string | null;
}

export interface ApiToken {
  id: string;
  name: string;
  kind: "pat" | "oauth";
  clientId?: string | null;
  clientName?: string | null;
  expiresAt?: string | null;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

export interface CreatedToken {
  token: ApiToken;
  plaintext: string;
}

export interface Share {
  id: string;
  noteId?: string;
  url?: string;
  oneTime: boolean;
  expiresAt?: string | null;
  usedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

/** Payload of GET /api/share/:token — a note render payload (subset of Note). */
export interface SharedNote {
  id?: string;
  title: string | null;
  blocks: Block[];
  outline?: OutlineItem[];
  updatedAt?: string;
  updatedByClient?: string | null;
  version?: number;
  /** Single-use link: this view is the only one it will ever give. */
  oneTime?: boolean;
  expiresAt?: string | null;
}

export interface OAuthRequest {
  id: string;
  clientName: string;
  redirectOrigin: string;
  scopes?: string[];
  expiresAt?: string;
}

export interface OAuthDecision {
  redirectTo: string;
}

export interface StaleConflict {
  error: string;
  version: number;
  markdown: string;
}

export type InviteStatus = "active" | "used" | "expired" | "revoked";

export interface Invite {
  id: string;
  note: string | null;
  email: string | null;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revokedAt: string | null;
  createdAt: string;
  status: InviteStatus;
  createdBy: { id: string; username: string; displayName: string | null } | null;
  usedBy: Array<{ id: string; username: string; displayName: string | null; usedAt: string }>;
}

export interface CreatedInvite {
  invite: Invite;
  token: string;
  url: string;
}

/** GET /api/invites/lookup/:token — what the public invite page may show. */
export interface PublicInvite {
  status: InviteStatus | "invalid";
  invitedBy: string | null;
  emailLocked: boolean;
  expiresAt: string | null;
}

export interface AdminUser {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  authProvider: string;
  isAdmin: boolean;
  disabledAt: string | null;
  createdAt: string;
}
