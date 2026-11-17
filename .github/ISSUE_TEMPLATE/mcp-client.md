---
name: MCP client problem
about: A problem connecting or using Minne from an MCP client
title: ""
labels: mcp
---

## Client

- Client name and version (e.g. Claude Desktop 1.x, Claude Code, claude.ai, other):
- Transport: streamable HTTP (`/api/mcp`) / other:
- How it authenticates: personal token (`mn_…`) / OAuth (dynamic client registration) / other:

## What you expected vs. what happened

A short description of the failure (handshake, tool discovery, a tool call, sign-in, token expiry …).

## The tool call and its response

Paste the request and the response as the client saw them — the tool name, its arguments, and the
full result or error text. Redact tokens, secrets and any note content you do not want public, but
keep the structure and error messages intact.

```
tool:
arguments:
response:
```

## Steps and timing

When it started, whether it ever worked, and anything you changed just before (Minne version, provider
settings, proxy, base URL).
