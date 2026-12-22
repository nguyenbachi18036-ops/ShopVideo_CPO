# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Shopvideo Manage: a LAN web app for a video shop's jobs, staff and warehouse ("kho"). UI text, code comments and server error messages are in Vietnamese; keep new ones in Vietnamese.

## Commands

There is no `package.json`, build step, linter or test suite. The app uses only Node.js built-ins and has no dependencies.

```bash
node server.js                                   # http://localhost:3000, listens on 0.0.0.0
PORT=3001 ADMIN_PASSWORD=secret1 node server.js  # ADMIN_PASSWORD only applies when data/users.json does not exist yet
```

On first run the server creates user `admin` and prints a temporary password if `ADMIN_PASSWORD` is unset. End users start the app on Windows with `KhoiDong.bat`, which looks for a free port in 3000-3010.

Syntax checks:

```bash
node --check server.js
node -e 'new (require("vm").Script)(require("fs").readFileSync("index.html","utf8").match(/<script>([\s\S]*)<\/script>/)[1])'
```

`index.html` is read from disk on every request, so a page reload picks up changes. `server.js` changes need a restart, which also logs everyone out because sessions are in memory.

The data directory is always `data/` next to `server.js`, and it holds the shop's real data (gitignored). To try things out, copy `server.js` and `index.html` to a temporary directory and run there.

## Architecture

Two files: `server.js` (HTTP API and file storage) and `index.html` (all CSS and client JS inline, no framework).

### State is one shared document

- The whole business state is a single object, `{staff, jobs, assign, kho}`, stored in `data/state.json` as `{version, data}`. The client holds it in the global `db` and its version in `ver`.
- To change something, mutate `db`, then call `save()`. It re-renders and PUTs the **entire** document to `/api/state` with `baseVersion`. On a version mismatch the server returns 409 with the current document; the client replaces `db` and the user must redo the change.
- `poll()` refetches every 10 seconds and skips the re-render while the user is typing or dragging.
- The server only checks that the collections are arrays. Field validation and defaults are entirely client-side, and any logged-in user can PUT the whole state. Roles (`admin`, `leader`, `member`) are enforced on the server only for `/api/users`.
- A new top-level collection must be added to the initial `db`, `normDb()`, the PUT validation in `server.js`, and the startup merge of `data/them-du-lieu.json` (it rebuilds `data` from an explicit key list, which currently omits `kho`, so running that import erases warehouse data).
- Accounts are separate, in `data/users.json`, and changed through `/api/users` and `/api/password`.
- Warehouse photos are resized in the browser, uploaded to `/api/anh` and stored in `data/anh/`; state keeps only the URL. Staff avatars are instead 128px data URLs stored inside state.

### Job model: pool jobs and department copies

`db.jobs` holds two kinds of record:

- **Pool job**: `dept` is `''`. Created on the Pool job page.
- **Department job**: `dept` is one of `DEPTS`. When a department takes a pool job, `takePool()` creates a *copy* with `src` set to the pool job's id; the pool job stays. Several departments can each have a copy, at most one per department (`inRoom()`). Jobs typed directly into a department's table have no `src`.

Consequences:

- Editing `title`, `client` or `value` on a pool job propagates to its copies (`setText`, `setMoney`). Edits to a copy do not propagate back.
- Deleting a pool job deletes its copies and their assignments (`delJob`).
- A pool job's displayed state is derived from its copies' `accept` field (`poolState()`); `done` is the completion date set by `finishJob()`. Neither touches `status`, which is what the dashboard, Kanban and `analyze()` use.
- Job records are built in `addPool`, `addRow`, `takePool` and `saveJob`, so a new job field needs a default in each.

`db.assign` links `jobId` to `staffId` with `hours` per day. `analyze()` derives staff shortages, overdue jobs and per-day overload from it.

### Rendering

- `render()` rebuilds `#main` from the current view's function, which returns an HTML string. Pages are registered in `VIEWS`; UI state lives in module-level `let` variables (`view`, `deptF`, `poolOpen`, `khoOpen`, ...). `openView()` switches page and closes modals.
- The three department pages share `vDept(d)`.
- Event handlers are inline `onclick`/`onchange` attributes calling global functions, so handlers must stay global. Pass any user data through `esc()` when putting it in HTML.
- Table cells save on change. Because every render replaces the DOM, `render()` restores focus by element id, only for ids starting with `c-` (existing row) or `n-` (new row).

### Conventions that are easy to break

- `DEPTS` is defined in both `server.js` and `index.html`. The server compares names after NFC normalization (`toDept`) because Vietnamese diacritics have two encodings.
- Status, priority and acceptance values are the Vietnamese display strings themselves (`STAT`, `PRI`, `ACC`, `SCRIPT`), stored in the data. Renaming one requires migrating existing data.
- Every UI path that creates or edits a job sets `end` equal to `start`, and `hasDue()` requires `end > start`. So deadline and overdue alerts only fire for sample or imported jobs.
- Dates are local `YYYY-MM-DD` strings; use the helpers (`todayS`, `addD`, `fmtD`, ...).
- `KhoiDong.bat` detects a running instance by finding the text `shopvideo-manage` in the served page. Keep that marker in `index.html`.
