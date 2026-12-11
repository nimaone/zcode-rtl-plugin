/*
 * ZCode RTL fix v34: Persian RTL, English/code/tool blocks LTR.
 *
 * v34: OFF strips everything, across re-injections too. Bubble margins and
 *   the user-row toolbar bypassed TOUCHED, and each evaluation started empty.
 *
 * v33 (user report: the email-draft fenced block and the Sources paragraph
 *   below it rendered RTL in the live chat):
 *   REAL ROOT CAUSE — the v22 table-scope selector [class*="table" i] is a
 *   substring match, and the 3.17.1 transcript scroll pane itself carries
 *   [--markdown-table-layout-left-inset:16px] / …right-inset… utilities.
 *   "table" is a substring of those, so el.closest('[class*="table" i]')
 *   matched for EVERY element in the chat: every near-leaf (English
 *   paragraphs, fenced code blocks — 3.17.x renders them without <pre> —
 *   mono badges like "text"/"0.8s") took the RTL_TABLE branch
 *   (rtl/right/embed). Persian content looked correct only because
 *   RTL_TABLE ≈ RTL_FORCE, which masked the bug. v32's stale-style freeze
 *   was real but secondary; this is the actual reported defect.
 *   FIX: inTableScope() requires "table" as a real class TOKEN and strips
 *   bracketed arbitrary variants first; real <table> markup always counts.
 *   (v32's isPureLatin de-pruning is kept — it heals genuinely stale
 *   styles, live-confirmed.)
 *
 * v32 (user report: fully-English paragraphs stuck RTL mid-conversation):
 *   The isPureLatin branch RETURNED, pruning the walk at every pure-Latin
 *   container. A descendant still carrying a stale inline rtl (styled while
 *   its text streamed as Persian, or after React reused the DOM node) was
 *   never revisited: live confirmation on 0.6.7 showed "Sources:", file
 *   paths and list items frozen rtl/right inside English-only sections.
 *   The branch now forces LTR and KEEPS DESCENDING, so every later pass
 *   (~200 ms after any mutation) re-evaluates the subtree and heals stale
 *   styles. Table priority is untouched — the inTable branch still runs
 *   first, so Latin cells of RTL tables stay right-aligned.
 *   Companion fix in 0.6.8: restart-zcode.ps1 re-adds the debug-port flag
 *   to every ZCode shortcut it can write after a restart (app updates
 *   rewrite shortcuts and silently drop the flag — taskbar search and the
 *   desktop then booted without the port and needed a heartbeat restart
 *   every time).
 *
 * v31 (ZCode 3.17.1 — "the fix stopped working after the update"):
 *   ROOT CAUSE: the host app's own name contains the substring "code".
 *   3.17.1 added <body class="zcode-startup-ready"> and gave the chat
 *   transcript container the Tailwind variant
 *   [&>[data-zcode-chat-loading-slot]:not(:first-child)]:-mt-2. Both were
 *   caught by the bare /code/i className test and by [class*="code" i]:
 *   - <body> got direction:ltr + text-align:left + unicode-bidi:embed,
 *     all !important. text-align inherits, so every descendant that was
 *     never explicitly styled rendered left-aligned;
 *   - the transcript container took the code branch and RETURNED EARLY, so
 *     processEl() never descended into a single .history-message — 0 of the
 *     Persian <p>/<li> below it ever received a direction.
 *   Both now match at TOKEN level (isCode()), and the document-wide code
 *   loop is gated through isCode() too.
 *   Also: 3.17.1 dropped the .tool-summary / .reasoning marker rows, which
 *   made the tool-block LTR lock silently inert. [data-slot=
 *   collapsible-trigger] is added as the new chrome marker (old markers kept
 *   for 3.16.x), scoped by inChat() so sidebar rows sharing the same
 *   data-slot stay completely untouched.
 *
 * v30 (reload-free OFF): the payload now records every element+property it
 *   touches (TOUCHED map). Disabling via window.__zcodeRtlSetEnabled(false)
 *   removes exactly those inline styles and disconnects the observer — the
 *   page is NOT reloaded any more, so toggling OFF no longer blinks the app.
 *   A stale observer from a previous payload evaluation is disconnected and
 *   replaced at (re)inject time so the newest closure always owns cleanup.
 *
 * v29 (toggle while working, debug port off by default):
 *   - The payload now respects a persistent switch:
 *     localStorage["zcodeRtl:enabled"] ('1' default, '0' = off).
 *   - window.__zcodeRtlSetEnabled(true|false) flips it: enabling runs start()
 *     immediately (no reload), disabling reloads the renderer — a clean page
 *     with no auto re-injection stays off until re-enabled. Both are instant
 *     and need no app restart; the app restart is only needed to OPEN or
 *     CLOSE the debug port itself (Electron reads that flag at process start).
 *   - When disabled at evaluation time, the payload exits without touching
 *     anything — this is what makes "port open but RTL off" a stable state.
 *
 * v28 (user report + screenshot, confirmed live): Persian PROSE inside tool
 *   blocks (the expanded Thinking body) rendered broken-LTR because v27
 *   hard-locked the WHOLE collapsible zone. The correct split:
 *   - zone root stays LTR/left (block pinned left, layout never mirrors);
 *   - chrome rows (.tool-summary / .reasoning markers) stay LTR always;
 *   - text leaves INSIDE the zone body go through the normal ratio rule,
 *     so Persian paragraphs become RTL/right while commands stay LTR.
 *
 * v27: sidebar wrapper repair resets direction+text-align+unicode-bidi;
 *   tool zones introduced ([data-slot=collapsible] with tool-summary or
 *   reasoning marker), sidebar header drift fixed.
 *
 * v27 (two user reports on 3.16.3):
 *   - SIDEBAR HEADER LEANED RIGHT: the very first v24 pass had put
 *     RTL_FORCE (direction+text-align+embed) on the layout wrappers above
 *     the sidebar; the v25/v26 repair reset only `direction`, so a stale
 *     inline `text-align: right` kept inheriting into the excluded sidebar
 *     ("Task list" header + search icon drifted right). The repair now also
 *     resets text-align and unicode-bidi.
 *   - TOOL BLOCKS MUST NEVER BE RTL: terminal/thinking/edit sections are
 *     shadcn collapsibles ([data-slot=collapsible]) marked by a
 *     .tool-summary or .reasoning row. They now get a hard LTR lock:
 *     the zone, everything already styled inside it, and any node the
 *     observer later adds inside it (isToolZone guard).
 *
 * v26 (chat never became RTL after the 3.16.3 update — root cause found):
 *   The generic exclusion [class*="sidebar"] matched the flex ROW container
 *   that holds [sidebar | chat], because 3.16.3 gives it the arbitrary
 *   Tailwind class `[anchor-scope:--sidebar-task-list-divider…]`. The whole
 *   chat transcript sat inside that "sidebar" and was excluded from every
 *   rule — hence "the code stopped working after the update". The exclusion
 *   is now structural: the real workspace sidebar is the ASIDE panel with
 *   the workspace-sidebar-* classes; arbitrary classes that merely CONTAIN
 *   the substring "sidebar" no longer swallow the chat.
 *
 * v25 (sidebar jumped to the RIGHT on app 3.16.3):
 *   The MutationObserver passed EVERY added node to processEl(); during
 *   session restore the added nodes were high-level layout wrappers
 *   (DIV.h-full, DIV.relative.flex-1...) whose textContent holds the whole
 *   Persian chat, so they scored "Persian-dominant" and received inline
 *   direction:rtl. An rtl ancestor reverses flex order, which moved the
 *   app sidebar to the right edge. Three guards now prevent and REPAIR it:
 *   - the observer only processes nodes inside the chat scope (MSG_SEL);
 *   - no element that CONTAINS an excluded (sidebar) node may receive rtl;
 *   - every pass resets rtl on layout wrappers that contain the sidebar
 *     but sit outside the chat scope (cleans damage from older passes).
 *   Everything else is identical to v24.
 *
 * v24 (plugin edition): identical logic to the battle-tested v23 snippet,
 * plus a bootstrap wrapper so the payload also works when injected at
 * document-start (CDP Page.addScriptToEvaluateOnNewDocument): if <body>
 * does not exist yet, everything defers to DOMContentLoaded instead of
 * crashing. Idempotent — safe to inject repeatedly (watcher + hook).
 *
 * v23:
 *   - THINKING BLOCK FLIPS ON CLICK: streamed thinking is mostly English
 *     with the occasional quoted Persian phrase; the old "any Persian char
 *     => whole block RTL" rule flipped the entire block the moment one
 *     Persian word appeared. Direction is now decided by RATIO:
 *     >=20% Persian letters => RTL, mostly-Latin => explicit LTR,
 *     otherwise neutral. Genuinely Persian paragraphs are far above the
 *     threshold; mostly-English thinking text stays LTR.
 *   - EDIT-MODE BOX JUMPS LEFT: entering edit on a user message swaps the
 *     bubble for an editor box that the max-w-* heuristic never matched,
 *     so it lost the right-side pinning. fixBubbleSides() now climbs from
 *     the row's textarea/contenteditable to the row's direct child and
 *     pins that box physically right as well.
 *
 * v22: tables FIT their pane width (width:100% overriding the w-max class)
 *   with white-space:normal + overflow-wrap:anywhere on cells, so long
 *   values WRAP instead of overflowing. Zero horizontal scroll -> nothing
 *   to fight ZCode's overlay scrollbar over. The FULLY RTL column order
 *   (first column right) is untouched.
 *
 * v18: everything inside #sidebar / any "*sidebar*" class/id is skipped by
 *   EVERY rule — the RTL fix only touches the chat transcript, never the
 *   sidebar chrome. Flex/toolbars inside user rows get direction:ltr so
 *   justify-end is reliably the PHYSICAL right.
 *
 * Behavior summary:
 *   - Persian text            -> forced RTL (rtl + embed, right-aligned)
 *   - English/pure-Latin text -> explicit LTR
 *   - code blocks             -> LTR, untouched
 *   - tables                  -> FULLY RTL: first column at the RIGHT, every
 *                                cell right-aligned; Latin tokens stay intact
 *                                as embedded LTR runs; cells wrap long values
 *   - user bubble + its edit/copy toolbar pinned RIGHT, assistant bubble LEFT
 *   - sidebar (#sidebar, *sidebar*) -> COMPLETELY UNTOUCHED
 *   - debounced 200 ms rescan after streaming mutations
 */
(function zcodeRtlFixV34() {
  // Every element+property we set, so disable() can strip them without a
  // page reload (v30). Shared across injections so OFF also clears what an
  // earlier instance styled but the latest pass no longer touches.
  const TOUCHED = window.__zcodeRtlTouched || new Map();
  window.__zcodeRtlTouched = TOUCHED;
  function force(el, props) {
    if (!el || el.nodeType !== 1) return;
    let rec = TOUCHED.get(el);
    if (!rec) { rec = new Set(); TOUCHED.set(el, rec); }
    for (const k in props) {
      rec.add(k);
      el.style.setProperty(k, props[k], 'important');
    }
  }

  // Persian/Arabic detection: Arabic block + supplements + presentation forms.
  const PERSIAN = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

  // Forced RTL: `embed` (NOT `plaintext`) so the browser cannot re-resolve
  // the direction from content and override our explicit rtl.
  const RTL_FORCE = { 'direction': 'rtl', 'text-align': 'right', 'unicode-bidi': 'embed' };
  const RTL_LIST  = { 'direction': 'rtl', 'text-align': 'right', 'unicode-bidi': 'embed',
                      'padding-left': '0', 'padding-right': '1.5em',
                      'margin-left': '0', 'margin-right': '0' };
  const LTR_TEXT  = { 'direction': 'ltr', 'text-align': 'left',  'unicode-bidi': 'embed' };
  // Tables go FULLY RTL (v16 decision, kept): first column at the RIGHT,
  // everything right-aligned; Latin tokens stay intact as embedded LTR runs.
  const RTL_TABLE = { 'direction': 'rtl', 'text-align': 'right', 'unicode-bidi': 'embed',
                      'overflow-wrap': 'break-word' };
  const NEUTRAL   = { 'direction': 'auto', 'text-align': 'start', 'unicode-bidi': 'plaintext' };
  const RTL_INPUT = { 'direction': 'auto', 'text-align': 'start', 'unicode-bidi': 'plaintext' };

  const MSG_SEL = '[class*="message" i],[class*="Message" i],[class*="chat" i],[class*="Chat" i],' +
                  '[class*="bubble" i],[class*="Bubble" i],[class*="msg" i],[class*="Msg" i],' +
                  '[class*="conversation" i],[class*="Conversation" i],' +
                  '[class*="markdown" i],[class*="prose" i],[class*="content" i]';

  // Sidebar and other app chrome stay COMPLETELY untouched (v18; refined
  // v26): the RTL rules apply to the chat transcript only. The real
  // workspace sidebar on 3.16.3 is the ASIDE panel with the
  // workspace-sidebar-* width classes. The old generic [class*="sidebar"]
  // had to be dropped: arbitrary classes like
  // `[anchor-scope:--sidebar-task-list-divider…]` on the chat-bearing row
  // container made it exclude the whole transcript.
  const EXCLUDE_SEL = '#sidebar,[id*="sidebar" i],aside,[class*="workspace-sidebar" i]';
  function isExcluded(el) {
    return !!(el.closest && el.closest(EXCLUDE_SEL));
  }

  // v25: true when the element CONTAINS an excluded (sidebar) node — such
  // wrappers sit ABOVE the sidebar and must never receive rtl: an rtl
  // ancestor reverses flex order and moves the app sidebar to the right.
  function containsExcluded(el) {
    return !!(el.querySelector && el.querySelector(EXCLUDE_SEL));
  }

  // v31: TOKEN-level code detection. The old bare /code/i substring test
  // matched the host app's own name — 3.17.1 introduced <body
  // class="zcode-startup-ready"> and the transcript container
  // [&>[data-zcode-chat-loading-slot]…]:-mt-2, and "zcode" contains "code".
  // Both were then classified as code blocks: <body> received
  // direction/text-align/unicode-bidi LTR !important (and text-align
  // inherits, so every unprocessed child rendered left-aligned), while the
  // transcript container took the code branch and RETURNED EARLY, so no
  // Persian paragraph below it was ever reached. This is the reason the fix
  // "stopped working after the update".
  const CODE_TOKEN = /(?:^|[\s:._/,-])code(?:$|[\s:._/,-])|code[-_]?block/i;
  function isCode(el) {
    const t = (el.tagName || '').toLowerCase();
    if (t === 'pre' || t === 'code') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    return CODE_TOKEN.test(cls);
  }

  // v33: TOKEN-level table-scope detection. "table" must be a real class
  // token (Tailwind display utilities table/table-row/table-cell, names
  // like data-table-wrap) — NOT a substring. Arbitrary Tailwind variants in
  // [...] brackets are stripped first: the 3.17.1 transcript scroll pane
  // carries [--markdown-table-layout-*] CSS-variable utilities, so the old
  // [class*="table" i] matched the pane itself and put EVERY leaf of every
  // message inside a phantom table scope → RTL_TABLE (rtl/right/embed) on
  // all-English paragraphs, fenced code blocks (3.17.x renders them without
  // <pre>) and mono badges. Real <table> markup always counts.
  const TABLE_TOKEN = /(?:^|[\s:._/,-])table(?:$|[\s:._/,-])/i;
  function inTableScope(el) {
    if (!el.closest) return false;
    if (el.closest('table')) return true;
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      const cls = typeof n.className === 'string' ? n.className : '';
      if (!cls || !/table/i.test(cls)) continue;
      if (TABLE_TOKEN.test(cls.replace(/\[[^\]]*\]/g, ' '))) return true;
    }
    return false;
  }

  // Tool blocks (terminal / thinking / edit): the block CHROME (summary
  // rows, icons, command previews) is always left-to-right, but Persian
  // prose inside the expanded body must still be RTL (v28: v27 over-locked
  // the whole zone and scrambled streamed Persian thinking text).
  // v31: 3.17.1 removed the .tool-summary / .reasoning marker rows (both
  // match 0 elements now, so the tool lock was silently dead). The block
  // chrome is the shadcn trigger row [data-slot=collapsible-trigger]; the
  // old markers are kept so the payload still works on 3.16.x. The same
  // data-slot is also used by sidebar project/task rows, so the
  // document-wide pass below must stay inside the transcript (v18: the
  // sidebar is never touched).
  const TOOL_MARK = '[class*="tool-summary"],[class*="reasoning"],' +
                    '[data-slot="collapsible-trigger"]';
  const TOOL_ZONE = '[data-slot="collapsible"]:has(' + TOOL_MARK + ')';
  function inChat(el) {
    return !!(el.closest && el.closest(MSG_SEL));
  }
  function isToolZone(el) {
    if (!el.closest) return false;
    return !!el.closest(TOOL_MARK) || !!el.closest(TOOL_ZONE);
  }
  // One pass per process(): pin zone roots LTR/left and chrome rows hard
  // LTR. Text leaves inside the body are NOT touched here — the normal
  // ratio rule decides their direction (Persian prose -> RTL).
  function fixToolBlocks(root) {
    root = root || document;
    root.querySelectorAll(TOOL_ZONE).forEach((zone) => {
      if (isExcluded(zone) || !inChat(zone)) return; // sidebar rows share the slot
      force(zone, { 'direction': 'ltr', 'text-align': 'left' });
    });
    root.querySelectorAll(TOOL_MARK).forEach((m) => {
      if (isExcluded(m) || !inChat(m)) return;
      force(m, LTR_TEXT);
    });
  }

  // True when the text has no Persian/Arabic and is mostly Latin letters.
  function isPureLatin(str) {
    str = (str || '').trim();
    if (!str) return false;
    if (PERSIAN.test(str)) return false;
    const letters = str.replace(/\s/g, '');
    if (!letters) return false;
    const latin = (str.match(/[A-Za-z]/g) || []).length;
    return latin / letters.length > 0.7;
  }

  // Ratio-based direction decision (v23). "Any Persian char => RTL" flipped
  // whole streamed thinking blocks the moment one quoted Persian phrase
  // appeared. Real Persian paragraphs are >=20% Persian letters; mostly-
  // English thinking with an odd Persian token stays far below it.
  function persianRatio(str) {
    const letters = (str || '').replace(/\s/g, '');
    if (!letters) return 0;
    return (str.match(new RegExp(PERSIAN.source, 'g')) || []).length / letters.length;
  }
  function isPersianDominant(str) {
    return PERSIAN.test(str) && persianRatio(str) >= 0.2;
  }

  // THE MISSING FUNCTION (v16 crashed calling this): true when any child is
  // block-level, i.e. the element is a layout container, not a text leaf —
  // containers must not get leaf-level direction overrides.
  function hasBlockChild(el) {
    const kids = el.children;
    for (let i = 0; i < kids.length; i++) {
      const d = getComputedStyle(kids[i]).display;
      if (d !== 'inline' && d !== 'contents' && d.indexOf('inline') !== 0) return true;
    }
    return false;
  }

  // Tables: FIT the pane width instead of overflowing (v22).
  function markPaneChain(pane, table) {
    // Start ABOVE the table: the table and its cells keep going through the
    // normal branches (FULLY RTL); only the wrappers between the table and
    // the scroll pane (inclusive) are pinned LTR.
    let n = table.parentElement;
    while (n) {
      n.__zcodeRtlPaneChain = true;
      if (n === pane) break;
      n = n.parentElement;
    }
  }
  function fixTableScroll(root) {
    root = root || document;
    root.querySelectorAll('table').forEach((t) => {
      if (isExcluded(t)) return;
      force(t, {
        'width': '100%',
        'min-width': '0',
        'table-layout': 'auto',
        'white-space': 'normal',
      });
      t.querySelectorAll('td,th').forEach((c) => {
        force(c, {
          'white-space': 'normal',
          'overflow-wrap': 'anywhere',
          'word-break': 'normal',
        });
      });
      // The wrappers around the table keep native LTR so nothing re-flips.
      let anc = t.parentElement, depth = 0;
      while (anc && depth < 6) {
        const s = getComputedStyle(anc);
        if (s.overflowX.indexOf('auto') >= 0 || s.overflowX.indexOf('scroll') >= 0) {
          markPaneChain(anc, t);
          force(anc, { 'direction': 'ltr' });
          anc.scrollLeft = 0; // fitted table: nothing off-pane to scroll to
          break;
        }
        anc = anc.parentElement; depth++;
      }
    });
  }

  function processEl(el) {
    // One poisoned element must never abort a whole pass again (the v16
    // crash aborted everything downstream of the first bad table cell).
    try { processElInner(el); } catch (e) { /* skip broken subtree */ }
  }

  function processElInner(el) {
    if (!el || el.nodeType !== 1) return;
    if (isExcluded(el)) return; // sidebar/chrome: never touched
    // Table->scroll-pane chain: stays native LTR (v21). The generic Persian
    // rule used to rtl these wrappers on every pass (their textContent holds
    // the table's Persian), re-breaking pane scroll coordinates.
    if (el.__zcodeRtlPaneChain) {
      force(el, { 'direction': 'ltr' });
      const kids = el.children;
      for (let i = 0; i < kids.length; i++) processEl(kids[i]);
      return;
    }
    if (isCode(el)) { force(el, LTR_TEXT); return; }
    // Tool blocks (v28): the ZONE ROOT is pinned LTR/left so the block
    // never mirrors; chrome marker rows are hard LTR. Everything else
    // inside the body falls through to the normal ratio rule, so Persian
    // thinking prose becomes RTL while commands stay LTR.
    if (el.matches && el.matches(TOOL_ZONE)) {
      force(el, { 'direction': 'ltr', 'text-align': 'left' });
      const kids = el.children;
      for (let i = 0; i < kids.length; i++) processEl(kids[i]);
      return;
    }
    if (el.closest && el.closest(TOOL_MARK)) {
      force(el, LTR_TEXT);
      return;
    }

    const tag = (el.tagName || '').toLowerCase();

    // Tables: FULL RTL — structure AND cells. Column order mirrors
    // (first column at the right), which is the correct order for Persian.
    // MUST run before the isPureLatin early-return: pure-Latin cells
    // ("0.752", file names) otherwise end up direction:ltr / left-aligned
    // inside an otherwise right-aligned table.
    if (tag === 'table' || tag === 'thead' || tag === 'tbody' ||
        tag === 'tr' || tag === 'td' || tag === 'th') {
      force(el, RTL_TABLE);
      const kids = el.children;
      for (let i = 0; i < kids.length; i++) processEl(kids[i]);
      return;
    }

    const text = el.textContent || '';
    const disp = getComputedStyle(el).display;
    const isLayout = disp.indexOf('flex') >= 0 || disp.indexOf('grid') >= 0;

    // Div-based tables: ZCode may render markdown tables as div grids, so
    // the <td> branch never fires. Apply the same per-cell rule to any
    // near-leaf element inside a table scope — again BEFORE the pure-Latin
    // check, so Latin-valued pseudo-cells stay right-aligned like real ones.
    // v33: table-scope detection is TOKEN-level and bracket-aware — the old
    // [class*="table" i] substring matched the 3.17.1 transcript scroll pane
    // ITSELF ([--markdown-table-layout-*] CSS-variable utilities contain
    // "table"), so every leaf of every message (English paragraphs, fenced
    // code blocks — 3.17.x renders them without <pre> — mono badges) took
    // the RTL_TABLE branch: rtl/right/embed on all-English content.
    const inTable = !isLayout && inTableScope(el);
    if (inTable && !hasBlockChild(el)) {
      force(el, RTL_TABLE);
    } else if (isPureLatin(text)) {
      // v32: NO early return any more. The old `return` pruned the walk at
      // every pure-Latin container, so a descendant still carrying a stale
      // inline rtl (styled while its text streamed as Persian, or after
      // React reused the DOM node) was never revisited — fully-English
      // paragraphs frozen RTL mid-conversation (live-confirmed on 0.6.7).
      // Force LTR and KEEP DESCENDING: the next pass (~200 ms after any
      // mutation) re-evaluates the subtree and heals stale styles.
      force(el, LTR_TEXT);
    } else if (tag === 'ul' || tag === 'ol') {
      // Persian/mixed list goes RTL so CSS-generated markers/numbers land
      // on the right.
      force(el, RTL_LIST);
    } else if (tag === 'li') {
      force(el, RTL_FORCE);
    } else if (!isLayout) {
      // Core rule, v25 edition: RTL by RATIO (>=20% Persian letters) —
      // but NEVER on an element that contains the sidebar (layout wrapper):
      // flipping those reorders the whole app layout.
      force(el, (isPersianDominant(text) && !containsExcluded(el)) ? RTL_FORCE : NEUTRAL);
    }

    const kids = el.children;
    for (let i = 0; i < kids.length; i++) processEl(kids[i]);
  }

  // Locate the actual chat bubble inside a row: follow the chain of
  // full-width wrappers down to the first clearly-narrower box — that is the
  // bubble. Full-width bubbles return null (nothing to pin).
  function bubbleOf(row) {
    const known = row.querySelector('[class*="max-w-"]');
    if (known && known.getBoundingClientRect().width > 20) return known;
    const rw = row.getBoundingClientRect().width;
    if (!rw) return null;
    let b = row;
    while (b.firstElementChild) {
      const c = b.firstElementChild;
      const w = c.getBoundingClientRect().width;
      if (w > 20 && w < rw * 0.985) return c;
      b = c;
    }
    return null;
  }

  // Pin the user's message bubble to the RIGHT and the assistant's to the LEFT
  // using physical properties (direction-independent) so it never flips sides.
  const USER_ROW = '[class*="user-row" i]';
  const ASST_ROW = '[class*="assistant-row" i],[class*="ai-row" i],[class*="bot-row" i]';
  function fixBubbleSides(root) {
    root = root || document;
    root.querySelectorAll(USER_ROW).forEach((row) => {
      if (isExcluded(row)) return;
      if (row.getBoundingClientRect().width < 100) return; // avatar chips etc., not chat rows
      const disp = getComputedStyle(row).display;
      if ((disp.indexOf('flex') >= 0 || disp.indexOf('grid') >= 0) &&
          getComputedStyle(row).flexDirection !== 'column' &&
          getComputedStyle(row).flexDirection !== 'column-reverse') {
        // Pin direction ltr too: rows inherit rtl from the Persian message,
        // and in an rtl flex container flex-end is the PHYSICAL LEFT.
        force(row, { 'justify-content': 'flex-end', 'direction': 'ltr' });
      }
      const b = bubbleOf(row);
      if (b) force(b, { 'margin-left': 'auto', 'margin-right': '0' });
      // EDIT MODE (v23): while a user message is being edited the bubble is
      // replaced by an editor box that bubbleOf() cannot identify. Climb
      // from the row's textarea/contenteditable up to the row's direct
      // child and pin every box on that path physically right.
      const field = row.querySelector('textarea,[contenteditable="true"],[contenteditable=""]');
      if (field && !field.__zcodeRtlInputPinned) {
        let n = field;
        while (n && n !== row) {
          // editor chrome stays LTR; text dir is per-field
          force(n, n.parentElement === row
            ? { 'direction': 'ltr', 'margin-left': 'auto', 'margin-right': '0' }
            : { 'direction': 'ltr' });
          n = n.parentElement;
        }
        force(field, { 'direction': 'auto', 'text-align': 'start', 'unicode-bidi': 'plaintext' });
        field.__zcodeRtlInputPinned = true;
      }
    });
    root.querySelectorAll(ASST_ROW).forEach((row) => {
      if (isExcluded(row)) return;
      const disp = getComputedStyle(row).display;
      if ((disp.indexOf('flex') >= 0 || disp.indexOf('grid') >= 0) &&
          getComputedStyle(row).flexDirection !== 'column' &&
          getComputedStyle(row).flexDirection !== 'column-reverse') {
        force(row, { 'justify-content': 'flex-start', 'direction': 'ltr' });
      }
      const b = bubbleOf(row);
      if (b) force(b, { 'margin-right': 'auto', 'margin-left': '0' });
    });
  }

  // The edit/copy action toolbar under the user bubble: it is a flex-row
  // container, and in an LTR document its content starts at the LEFT edge.
  // Pin every button-bearing flex-row inside the user row to the right edge.
  function fixUserActions(root) {
    root = root || document;
    root.querySelectorAll(USER_ROW).forEach((row) => {
      if (isExcluded(row)) return;
      row.querySelectorAll('div').forEach((d) => {
        if (!d.querySelector('button')) return;
        const cs = getComputedStyle(d);
        if (cs.display.indexOf('flex') < 0 || cs.flexDirection !== 'row') return;
        // direction ltr is essential: these toolbars inherit rtl from the
        // Persian message, and in an rtl flex-row flex-end = physical LEFT.
        force(d, {
          'direction': 'ltr', 'justify-content': 'flex-end',
          'margin-left': 'auto', 'margin-right': '0', 'align-self': 'flex-end',
        });
      });
    });
  }

  function processMessages(root) {
    root = root || document;
    root.querySelectorAll(MSG_SEL).forEach((el) => {
      // Only process outermost matches (recursion covers the rest) and never
      // descend into code blocks or the sidebar from outside.
      if (isExcluded(el)) return;
      if (el.parentElement && el.parentElement.closest(MSG_SEL)) return;
      if (el.closest && el.closest('pre,code')) return;
      processEl(el);
    });
    root.querySelectorAll('textarea,input,[contenteditable="true"],[contenteditable=""]')
         .forEach((e) => { if (!isExcluded(e)) force(e, RTL_INPUT); });
    // v31: gated through isCode(). The raw [class*="code" i] substring
    // selector matched body.zcode-startup-ready and stamped LTR_TEXT
    // !important onto the entire document body.
    root.querySelectorAll('pre,code,[class*="code" i]')
         .forEach((e) => { if (!isExcluded(e) && isCode(e)) force(e, LTR_TEXT); });
  }

  function process(root) {
    root = root || document;
    for (const el of TOUCHED.keys()) if (!el.isConnected) TOUCHED.delete(el); // else they are retained for the life of the page
    force(root.documentElement || document.documentElement, { 'direction': 'ltr' });
    force(root.body || document.body, { 'direction': 'ltr' });
    processMessages(root);
    fixBubbleSides(root);
    fixUserActions(root);
    fixTableScroll(root);
    fixToolBlocks(root);
    // v27 REPAIR: an earlier pass (or an older payload version) may have put
    // inline rtl/right on layout wrappers that CONTAIN the sidebar while
    // sitting outside the chat scope — that reorders the app layout AND its
    // text-align:right keeps inheriting into the excluded sidebar ("Task
    // list" header drifting right). Reset direction+text-align+unicode-bidi
    // on those; chat-scoped rtl is legit and untouched.
    root.querySelectorAll('[style*="direction: rtl"],[style*="direction:rtl"],[style*="text-align: right"],[style*="text-align:right"]').forEach((el) => {
      if (isExcluded(el)) return;
      if (el.closest && el.closest(MSG_SEL)) return;
      if (containsExcluded(el)) force(el, { 'direction': 'ltr', 'text-align': 'left', 'unicode-bidi': 'normal' });
    });
  }

  // Diagnostic: any Persian block still rendering LTR after our pass?
  // inlineDir shows what WE set; computedDir shows what actually won.
  function diag() {
    const scope = '[class*="markdown" i],[class*="prose" i],[class*="message" i],[class*="content" i]';
    let checked = 0, suspect = 0;
    document.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th').forEach((el) => {
      if (!el.closest(scope) || (el.closest && el.closest('pre,code')) || isExcluded(el)) return;
      const t = (el.textContent || '').trim();
      if (!t) return;
      checked++;
      if (PERSIAN.test(t) && getComputedStyle(el).direction === 'ltr') {
        if (suspect < 5) {
          console.warn('[RTL-DIAG] Persian but LTR: <' + el.tagName.toLowerCase() +
            '> cls="' + String(el.className || '').slice(0, 60) +
            '" inlineDir=' + (el.style.direction || '(none)') +
            ' computedDir=' + getComputedStyle(el).direction +
            ' align=' + getComputedStyle(el).textAlign +
            ' text="' + t.slice(0, 50) + '"');
        }
        suspect++;
      }
    });
    console.log('[RTL-DIAG] blocks checked: ' + checked + ', Persian-but-LTR suspects: ' + suspect);
  }

  // v24: everything that touches document.body now lives in start(), which
  // waits for DOMContentLoaded when injected at document-start via CDP.
  // Repeated injections are safe: process() is idempotent and the observer
  // is guarded by window.__zcodeRtlObserver.
  function start() {
    process(document);
    diag();

    // Always re-check after streaming mutations: decisions made on partial
    // content (React node reuse mid-stream) get corrected within 200 ms.
    window.__zcodeRtlProcess = process;
    if (!window.__zcodeRtlObserver) {
      const obs = new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of m.addedNodes) {
            if (n.nodeType !== 1) continue;
            if (n.closest && (n.closest('pre,code') || isExcluded(n))) continue;
            // v25: only style nodes INSIDE the chat transcript scope. The
            // observer used to process every added node, so session-restore
            // mutations on high-level layout wrappers (which merely CONTAIN
            // the messages) scored Persian-dominant and flipped the whole
            // app layout rtl — sidebar jumped to the right edge.
            const inChatScope = (n.matches && n.matches(MSG_SEL)) ||
                                (n.closest && n.closest(MSG_SEL));
            if (inChatScope) processEl(n);
            if ((n.matches && (n.matches(USER_ROW) || n.matches(ASST_ROW))) ||
                (n.querySelector && (n.querySelector(USER_ROW) || n.querySelector(ASST_ROW)))) {
              fixBubbleSides(n);
              fixUserActions(n);
            }
          }
        }
        if (window.__zcodeRtlTimer == null) {
          window.__zcodeRtlTimer = setTimeout(() => {
            window.__zcodeRtlTimer = null;
            if (window.__zcodeRtlProcess) window.__zcodeRtlProcess(document);
          }, 200);
        }
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
      window.__zcodeRtlObserver = obs;
    }

    console.log('[ZCode RTL v34] applied. Persian RTL; tool-block chrome LTR with Persian prose RTL inside; sidebar untouched. Toggle is reload-free both ways.');
  }

  // v29: persistent on/off switch. '0' in localStorage disables the layer.
  // v30: disabling strips exactly the styles we set — no page reload.
  const LS_KEY = 'zcodeRtl:enabled';
  function rtlEnabled() {
    try { return localStorage.getItem(LS_KEY) !== '0'; } catch (e) { return true; }
  }
  function stripAll() {
    for (const [el, props] of TOUCHED) {
      try {
        for (const k of props) el.style.removeProperty(k);
        if (el.style && el.style.length === 0) el.removeAttribute('style');
        delete el.__zcodeRtlInputPinned; // lets a later enable pin the same editor again
      } catch (e) { /* detached node — ignore */ }
    }
    TOUCHED.clear();
  }
  function stopObserver() {
    if (window.__zcodeRtlObserver) {
      try { window.__zcodeRtlObserver.disconnect(); } catch (e) { /* noop */ }
      window.__zcodeRtlObserver = null;
    }
  }
  window.__zcodeRtlSetEnabled = function (v) {
    try { localStorage.setItem(LS_KEY, v ? '1' : '0'); } catch (e) { /* storage blocked */ }
    if (v) {
      if (!window.__zcodeRtlObserver) start();
      console.log('[ZCode RTL v34] enabled.');
    } else {
      try { stripAll(); } catch (e) { /* nothing touched */ }
      stopObserver();
      window.__zcodeRtlProcess = null;
      console.log('[ZCode RTL v34] disabled: styles stripped, no reload.');
    }
  };

  if (!rtlEnabled()) {
    console.log('[ZCode RTL v34] disabled (localStorage zcodeRtl:enabled=0). Enable with window.__zcodeRtlSetEnabled(true) or /rtl-fix on.');
    return;
  }

  if (document.body) {
    stopObserver(); // a previous evaluation's closure must not survive (v30)
    start();
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      setTimeout(start, 0);
    });
  }
})();
