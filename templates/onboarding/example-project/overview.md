# Overview

Example: rename or delete this. Overview of a made-up project: a small website for a local book club.

## What it is

A single page with the next meeting, the current book and a sign-up form. Kept small on purpose.

## Plan

```timeline id=tl-plan
items:
  - title: Pick hosting
    status: done
  - title: First version of the page
    body: meeting, current book, sign-up form
    status: current
  - title: Share with the club
    status: upcoming
```

## Decisions made here

```decision id=d-host
question: Where do we host the site?
options:
  - id: static
    label: Static hosting
    note: free, nothing to maintain
  - id: vps
    label: A small server
    note: more control, more upkeep
chosen: static
rationale: One page with no backend does not need a server.
```

```decision id=d-signup
question: How do people sign up?
options:
  - id: form
    label: A hosted form
  - id: email
    label: Email the organiser
    note: ruled out, gets lost in an inbox
chosen: form
rationale: Answers land in one list the organiser can share.
```

See also [[Example project/Decisions|Decisions]] and [[Example project/Parked|Parked]].
