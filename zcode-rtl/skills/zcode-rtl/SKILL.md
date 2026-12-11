---
name: zcode-rtl
description: Use when the Persian/RTL layout of the ZCode chat UI is broken or stopped applying after a ZCode app update, when Persian messages render left-aligned or direction flips wrongly, or when asked to re-apply, enable/disable, install, or diagnose the ZCode RTL fix. Covers the CDP injector, the live on/off toggle, the default-off debug port, and updating the payload selectors after app updates.
---

# ZCode RTL fix (plugin edition)

The ZCode Desktop chat UI has no built-in RTL support and the plugin system
cannot restyle the host UI. This plugin ships the direction fix
(`assets/zcode-rtl-fix.js`) and injects it into the running app through the
Chromium DevTools Protocol (CDP). **No app file is modified**, so ZCode
updates never break the installation — worst case the DOM markup changes and
the payload's selectors need a tweak.

## Architecture (v0.4.0 — toggleable, debug port off by default)

- `assets/zcode-rtl-fix.js` — the payload: Persian text → RTL right-aligned,
  Latin/code → LTR, fully-RTL tables, user bubble pinned right, sidebar and
  tool-block chrome untouched, Persian prose inside tool bodies still RTL,
  MutationObserver self-heals during streaming. Idempotent.
  - Persistent switch: `localStorage["zcodeRtl:enabled"]` ('1' default).
  - `window.__zcodeRtlSetEnabled(true|false)` toggles live: enable runs
    `start()` instantly; disable removes the stylesheet and the `data-zrt`
    tags it set, no reload.
  - Mechanism (v35): one `<style id="zcode-rtl-style">` holds every visual
    rule; JS only decides per text leaf and writes `data-zrt="rtl|ltr|list|
    table|n"` when the decision changes. Scope flags are cached per element
    and a mutation re-decides only the changed subtree. Never add a
    getComputedStyle/getBoundingClientRect to a loop that also writes
    styles: v34 did that over the whole document after every mutation and
    cost ~185 ms per streamed token batch (the app felt very slow).
- `scripts/inject-rtl.mjs` — zero-dependency CDP client (Node ≥ 22).
  - `--set on|off`: live toggle (no app restart) — the main user-facing mode
  - default: one-shot inject into every page target
  - `--watch`: keep running, inject into new targets, survive renderer reloads
  - `--status`: port + target report, plus whether ZCode rejects a config
    file and whether the plugin is enabled for the current workspace
  - `--eval "<expr>"`: run JS in the page and print the result (diagnostics)
  - `--quiet` for hook use; env `ZCODE_RTL_PORT` (default 9222)
- `hooks/hooks.json` — SessionStart hook spawns `scripts/heartbeat.mjs`
  (detached, singleton via mutex port 9223, silent when the plugin toggle is
  off). The heartbeat polls `plugins.enabledPlugins` in `~/.zcode/cli/config.json`
  every ~3 s: a toggle edge syncs the in-page switch and applies/strips the
  RTL layer live (toggle ON with the port closed restarts ZCode once with the
  port — only while a ZCode process exists). Between toggle edges the in-page
  manual switch (`/rtl-fix off`) is respected.
- `scripts/autostart-heartbeat.ps1`: optional logon entry
  (`/rtl-fix autostart on|off`). The hook-spawned daemon inherits ZCode's
  kill-on-close job object and dies with the app (seen on 4.2.0), so after a
  restart RTL waits for the first message. A logon-started daemon is launched
  by the shell, outside that job. It exits by itself once the plugin is no
  longer installed.
- `scripts/restart-zcode.ps1` — on-demand helper (auto-detects ZCode.exe):
  restart WITH the port (`/rtl-fix on` when port closed) or with `-NoPort`
  (full off). The user's shortcuts stay vanilla — no permanent flag.

## State model

| State | Port 9222 | RTL layer | How to reach it |
|---|---|---|---|
| Default (privacy) | closed | off | `--set off` + `restart-zcode.ps1 -NoPort` |
| Enabled | open | on | `--set on` (first time: `restart-zcode.ps1`, then `--set on`) |
| Paused | open | off | `--set off` (instant, removes the stylesheet and tags) |

Electron reads `--remote-debugging-port` only at process start: OFF→ON (port)
costs exactly one app restart; every other transition is instant.

## Routine operations

```bash
node "<plugin>/scripts/inject-rtl.mjs" --set on     # enable (live)
node "<plugin>/scripts/inject-rtl.mjs" --set off    # pause (live)
node "<plugin>/scripts/inject-rtl.mjs" --status     # port + targets
node "<plugin>/scripts/inject-rtl.mjs" --eval "window.__zcodeRtlProcess ? 'ACTIVE' : 'ABSENT'"
powershell -NoProfile -ExecutionPolicy Bypass -File "<plugin>/scripts/autostart-heartbeat.ps1"   # heartbeat at logon; add -Off to remove
```

## After a ZCode update breaks the layout

1. `--status` → port open? If closed, `restart-zcode.ps1` first. It also says
   whether ZCode loads the plugin for this workspace (see the next section).
2. `--set on` (or `--eval` payload check) → payload alive?
3. If active but visuals are wrong, the update changed class names/markup.
   Dump representative class names with `--eval`, then update the selectors
   (`MSG_SEL`, `USER_ROW`, `ASST_ROW`, `EXCLUDE_SEL`, `TOOL_ZONE`) in
   `assets/zcode-rtl-fix.js`, bump the version comment, re-run `--set on`.
   The in-page `window.__zcodeRtlDiag()` logs remaining Persian-but-LTR
   blocks to the console.
4. Bump `version` in `.zcode-plugin/plugin.json` and refresh the plugin in
   Settings → Plugin Management so the hook uses the new payload.

## If the plugin is enabled but never loads

ZCode discards a config file that fails its schema and logs
`config.file.invalid` in `~/.zcode/cli/log/zcode-<date>.jsonl`. The plugin is
then enabled only in workspaces whose own `.zcode/config.json` lists it: no
SessionStart hook fires there, and `/rtl-fix` is not available either. Seen
on 4.2.0 with `plugins.enabled` holding a per-plugin map instead of a boolean.

1. Run `node "<plugin>/scripts/inject-rtl.mjs" --status` by hand, from the
   workspace. Its `config ...` and `plugin zcode-rtl: ...` lines say whether
   a config file is rejected and whether the plugin is enabled here.
2. A rejected file: make `plugins.enabled` a boolean or delete the key, and
   keep plugin switches in `plugins.enabledPlugins`. ZCode picks the file up
   without a restart.
3. Not enabled: switch the plugin on in Settings > Plugin Management, then
   start a new session.

## If RTL stays broken right after a plugin refresh (stale daemon)

The heartbeat is a long-lived detached singleton spawned from **whichever
cache version folder was current at that moment**
(`~/.zcode/cli/plugins/cache/zcode-rtl-plugin/zcode-rtl/<ver>/scripts`), and
it holds mutex port **9223 for its whole life**. Consequences:

- A plugin refresh does NOT replace it: the freshly spawned copy loses the
  mutex race and exits silently (`if (!acquired) process.exit(0)`), so a new
  session cannot fix it either. Restarting ZCode does not help either — the
  daemon lives outside the app's process tree.
- Before v0.6.7 the daemon delegated page work to
  `join(HERE, 'inject-rtl.mjs')`, so it kept injecting the **pre-update
  payload**. Symptom: the cache has the new version and the new payload, the
  log keeps printing `toggle on -> injecting RTL layer`, yet the page still
  shows the OLD payload's signature (e.g. `unicode-bidi: embed` on `<body>`).

Recognize it with two checks:

- Which version folder does the LIVE daemon run from? Compare
  `Get-CimInstance Win32_Process -Filter "Name='node.exe'"` (CommandLine)
  against `installPath` in `~/.zcode/cli/plugins/installed_plugins.json`.
- Has any daemon re-bound the mutex since the refresh? `tail
  ~/.zcode/rtl-heartbeat.log` — no new `watching …` line after the record's
  `updatedAt` means the stale one is still in charge.

Recover:

1. `--set off` (strips cleanly; writes `localStorage = 0`)
2. `taskkill /PID <stale-daemon> /F` to free port 9223
3. spawn `<newest>/scripts/heartbeat.mjs --daemon --workspace <active project>`
4. `--set on` — and use the **installed** copy for it, not the repo checkout:
   the daemon and the hook both work from the cache.

v0.6.7 removes the whole class of bug: `heartbeat.mjs` now resolves its
`scripts/` directory from `installed_plugins.json → installPath`
(mtime-cached, falls back to its own folder), so even a stale daemon injects
the currently installed payload, and a refresh takes effect without killing
anything.

## DOM map for future selector repairs (3.16.x → 3.17.x → 4.2.0)

**4.2.0 needed no selector change (payload v33 to v35 verified live).** Each
turn is now `div.history-message[data-slot=collapsible]`, holding
`div.group/user-row` and the assistant's `[data-slot=collapsible-content]`.
That makes every turn root a `TOOL_ZONE` match, which is harmless: the root is
pinned LTR and the leaves still take the ratio rule. Sidebar project groups use
the same collapsible slots and stay excluded through `aside`.

**Rule #1: never substring-match the host name.** `"zcode"` literally contains
`"code"`. On 3.17.1 `<body class="zcode-startup-ready">` and the transcript
container `[&>[data-zcode-chat-loading-slot]…]:-mt-2` were both caught by the
payload's `/code/i` className test and by `[class*="code" i]` — `<body>` got
`direction/text-align/unicode-bidi: ltr/left/embed !important` (and
`text-align` inherits), while the transcript container took the code branch
and returned early, so `processEl()` never reached a single Persian `<p>`.
Symptom: "payload is active, nothing changed". Code classes must be matched
at TOKEN level (`CODE_TOKEN` in the payload), never as a bare substring.
Generalize: any class list carrying the app name is unsafe for `[class*=…]`.

- The real sidebar is the `ASIDE` panel with `workspace-sidebar-*` classes.
- The flex row holding [sidebar | chat] carries an arbitrary Tailwind class
  containing "sidebar" (`[anchor-scope:--sidebar-task-list-divider…]`) —
  never match "sidebar" as a bare substring in `EXCLUDE_SEL`, it swallows
  the whole chat transcript.
- Tool blocks (terminal/thinking/edit) are shadcn collapsibles.
  - 3.16.x: `[data-slot=collapsible]` containing a `.tool-summary` or
    `.reasoning` marker.
  - 3.17.x: both markers were removed — the block chrome is
    `[data-slot=collapsible-trigger]`, and the body is
    `[data-slot=collapsible-content]` sitting as a direct child of
    `.history-message`. `[data-slot=collapsible]` alone is NOT a tool block:
    sidebar project/task rows use the same slot, so every tool rule is
    transcript-scoped (`isExcluded` + `inChat`) or the sidebar gets restyled
    by accident.
  - Either way: the zone root is pinned LTR/left; chrome rows stay LTR;
    Persian prose inside the body goes through the normal ratio rule (→ RTL).

## Notes

- The debug port binds to 127.0.0.1 only; local processes could reach it —
  acceptable on a personal machine, do not forward it. Default is OFF.
- Windows-first (the restart helper is PowerShell). On macOS/Linux: start
  ZCode with `--remote-debugging-port=9222` manually and run the injector;
  `--set on|off` works the same.
