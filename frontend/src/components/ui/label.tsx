import type * as React from "react";
import { cn } from "@/lib/utils";

function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: generic wrapper; callers pass htmlFor or wrap the control.
    <label data-slot="label" className={cn("text-sm font-medium leading-none text-foreground", className)} {...props} />
  );
}

export { Label };
