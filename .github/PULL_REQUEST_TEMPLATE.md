## What and why

What does this change do, and why? Link the issue it closes (`Fixes #123`) if there is one. If you
deviated from an agreed plan, say so here.

## Checklist

- [ ] `npm run build` passes
- [ ] `npm run typecheck` passes (needs core built)
- [ ] `npm run lint` passes (`npm run format` if Biome flagged anything)
- [ ] `npm test` passes (core, api, web)
- [ ] Docs updated — user-facing docs (`README.md`, `docs/`) and, if a contract changed,
      `docs/architecture.md`
- [ ] Added/updated tests for new behaviour (fast, dependency-free, no DB in unit tests)
