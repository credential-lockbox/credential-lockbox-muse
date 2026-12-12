# Building and maintaining this Space

This document is for maintainers of the published prototype Space. It isn't install instructions.

**Installing Credential Lockbox on your Muse?** The install guide, [`SETUP.md`](SETUP.md), is the path: it has your Muse build this source as a new Space of its own, through its own artifact tools. The maintenance steps below are about the published prototype. The facts about how a Space is built and how its data is handled apply to any Space built from this source, an installed one included.

## What's here

This source is a web artifact: a TypeScript Space.

- `client/`: the React client.
- `server/src/actions.ts`: the server actions.
- `server/src/keyShapes.ts`: the table of accepted age key types (classic and post-quantum), and every key-shape check derived from it. The server actions and the page both use it; it's the same table as the core's (credential-lockbox `DESIGN.md`, "Key types").
- `server/src/schema.ts`: the schema.
- `test/`: `bun test` checks `keyShapes.ts` against a copy of the core's table (compare the two by hand when either changes) and against the core's pinned test vectors (`test/vectors/`, copied byte for byte from the core repository's `test/`). It also checks the migration journal (`drizzle/meta/_journal.json`): each entry's file exists, and each `when` is later than the one before, since drizzle skips a migration older than the newest one an install has applied.
- `drizzle/`: the Drizzle SQL migrations.
- `space.json`: the runtime, the slug, and `platformVersion`, the Space platform version the install was last built on (the platform sets it during a build; the repo copies it from the install).
- `bun.lock`: the dependency versions the platform resolved for the installed build, copied from the install. It can't be used outside the platform as it is: its `@hatch/space-sdk` entry is a file path on the platform (`/opt/hatch/...`), its workspace name is a template placeholder, and its format (`lockfileVersion` 2) needs bun 1.4.0 or later, while `package.json` pins `bun@1.3.10`. An older bun ignores it, and a plain `bun install` rewrites it. See #25.

## How a Space is built and shipped

- **The builder's web-artifact tools are the only way a Space is built, audited and shipped.** `bun run build` isn't run in a Space's workspace: it publishes nothing, and only the builder's tools do.
- **The built bundle isn't edited by hand** (`~/workspace/ts-spaces/<slug>/.space-build/` in the Space's workspace). Hand edits publish nothing either.
- **A change to the live prototype goes through its owner's Muse.** The Muse finds the Space among its existing artifacts (the slug is in `space.json`; an owner may have more than one Credential Lockbox Space) and requests the change by describing the edit. That starts a builder to make it.
- **This repository's source changes in a pull request** (new with this document), so it stays the record of what the Space is built from.
- **The maintainer's sign-off.** main's ruleset requires one approving review from an account with write access that didn't make the last push, and dismisses it when new commits are pushed. The maintainer also applies `QA Approved`, and the `QA Gate` status (`.github/workflows/qa-gate.yml`) turns green when the maintainer's account applied it last, while the current head commit was the head: after that commit's first `QA Gate` status, and after the PR's last force-push, reopen or base change. A push, open or reopen removes `QA Approved`, since that commit hasn't been approved. `QA Gate` holds back a merge only once it's a required check in main's ruleset; until then it's a signal. While the QA sessions act under the maintainer's account, neither check can tell their approval from the maintainer's.
- **CI and PR labels.** `.github/workflows/ci.yml` runs `bun test` on pull requests into main and on pushes to main. It builds and deploys nothing. It installs the dependencies without the platform SDK and without `bun.lock` (see "What's here"). `pr-labels.yml` and `pr-labels-ci.yml` move a PR's workflow labels, as in the core repository:
  - A push sets `Awaiting CI` and clears the QA and Muse verdict labels.
  - CI's result moves `Awaiting CI` to `Ready for QA` or `CI Failed`.
  - Each workflow label removes the ones it replaces; for example, `QA Active` removes `Ready for QA`.
  - `Dev Active` holds a PR back from `Ready for QA` until it's removed.
  - A pull request from a fork isn't labeled automatically: the maintainer labels it by hand.
- **A source export that reaches GitHub under the maintainer's account is pushed by the Dev bot instead,** cherry-picked onto a branch of its own. That way the maintainer isn't the last pusher, and can approve it.

## A Space's data

A Space's data lives in `~/workspace/ts-spaces/<slug>/app.db` in its workspace, and the app manages it. Records are read and changed through the artifact tools, as the Muse's own Artifacts instructions describe. `sqlite` and scripts are never run against `app.db`.

## Where this came from

This file was the Space's `AGENTS.md`, the platform's instructions to the builder in the live Space's tree. In this repository it's renamed and rewritten for maintainers: agents read a root `AGENTS.md` as standing orders, and its "don't build from this directory" contradicted the install path. Source imported from the live Space's tree leaves its `AGENTS.md` out.
