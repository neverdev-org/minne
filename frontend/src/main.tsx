import React from "react";
import ReactDOM from "react-dom/client";
import * as Sentry from "@sentry/react";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme";
import { ToastProvider } from "@/lib/toast";
import { isApiError } from "@/api/client";
import { initSentry } from "@/lib/sentry";
import App from "./App";
import "./index.css";

void initSentry();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => {
        if (isApiError(err) && err.status >= 400 && err.status < 500) return false;
        return count < 2;
      },
      refetchOnWindowFocus: false,
      staleTime: 10_000,
    },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <TooltipProvider delayDuration={300}>
            <Sentry.ErrorBoundary
              fallback={({ error }) => (
                <div style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>
                  <h1>Something went wrong</h1>
                  <p style={{ opacity: 0.7 }}>{String((error as Error | undefined)?.message ?? error)}</p>
                  <button type="button" onClick={() => window.location.reload()}>
                    Reload
                  </button>
                </div>
              )}
            >
              <BrowserRouter>
                <App />
              </BrowserRouter>
            </Sentry.ErrorBoundary>
          </TooltipProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
