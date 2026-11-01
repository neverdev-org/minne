import { useQueryClient } from "@tanstack/react-query";
import { Github, RefreshCw } from "lucide-react";
import { keys } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function SignInPage({ returnTo }: { returnTo?: string }) {
  const qc = useQueryClient();
  const isMock = import.meta.env.VITE_MOCK === "1";
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-md">
        <CardContent className="py-8">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">M</span>
            <span className="text-lg font-semibold tracking-tight">Minne</span>
          </div>
          <h1 className="mt-5 text-xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            You are not signed in. In development (<code className="font-mono text-xs">AUTH_MODE=dev</code>) the API signs you in automatically with a fixed user on the first request; if you see this page, the API may not be running on port 4301 or the session cookie was not set.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">GitHub sign-in is planned for the hosted mode and is not available yet.</p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button onClick={() => qc.invalidateQueries({ queryKey: keys.me })}>
              <RefreshCw /> Try again
            </Button>
            <Button variant="outline" disabled title="Not available yet">
              <Github /> Sign in with GitHub
            </Button>
          </div>
          {returnTo && returnTo !== "/" && <p className="mt-4 text-xs text-muted-foreground">You will be returned to {returnTo}.</p>}
          {isMock && <p className="mt-4 text-xs text-muted-foreground">Mock mode is on; this page should not appear.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
