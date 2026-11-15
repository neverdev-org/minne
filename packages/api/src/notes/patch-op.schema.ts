import { z } from "zod";

/**
 * Zod mirror of core's `PatchOp` union, shared by the REST PATCH endpoint and the
 * MCP `patch_note` tool so both reject malformed ops with the same message.
 */
export const PatchOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("append"), markdown: z.string() }),
  z.object({ op: z.literal("replace_block"), block_id: z.string().min(1), markdown: z.string() }),
  z.object({ op: z.literal("insert_after"), block_id: z.string().min(1), markdown: z.string() }),
  z.object({ op: z.literal("insert_before"), block_id: z.string().min(1), markdown: z.string() }),
  z.object({ op: z.literal("delete_block"), block_id: z.string().min(1) }),
  z.object({ op: z.literal("replace_section"), heading_id: z.string().min(1), markdown: z.string() }),
  z.object({
    op: z.literal("find_replace"),
    find: z.string().min(1),
    replace: z.string(),
    all: z.boolean().optional(),
  }),
  z.object({ op: z.literal("set_title"), title: z.string().min(1) }),
  z.object({
    op: z.literal("toggle_check"),
    block_id: z.string().min(1),
    index: z.number().int().min(0),
    checked: z.boolean(),
  }),
]);

export const PatchOpsSchema = z.array(PatchOpSchema).min(1).max(200);

export function describeZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path ? `${path} — ${issue.message}` : issue.message;
    })
    .join("; ");
}
