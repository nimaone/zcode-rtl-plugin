/*
 * ZCode RTL fix v35: Persian RTL, English/code/tool blocks LTR.
 *
 * v35 (user report: with the plugin active the app turned very slow, above
 *   all scrolling the chat and switching between chats):
 *   MEASURED ROOT CAUSE: v34 re-ran a FULL-document pass 200 ms after every
 *   mutation batch (each streamed token, each virtualized scroll step, each
 *   chat switch), and that pass wrote an inline !important style and then
 *   read getComputedStyle/getBoundingClientRect for EVERY element, one after
 *   the other. Every read after a write is a forced style recalc, so a page
 *   with just 4 mounted messages spent ~185 ms of main-thread time per pass,
 *   with 924 elements styled (down to the SVG paths, which got a no-op).
 *   FIX, same decisions, a cheap mechanism:
 *   - all visual rules live in ONE stylesheet; JS only decides and writes a
 *     single data-zrt attribute on text leaves, and only when it changed;
 *   - tables, inputs and the user-row toolbar are static CSS rules (no
 *     layout reads at all); layout containers are never styled, so no
 *     direction can leak into flex/grid order any more;
 *   - per-element facts (display, scope) are read once and cached, and a
 *     batch is applied only after the walk, so layout is read at most once
 *     per element instead of once per write;
 *   - a mutation re-decides only what changed (the one paragraph whose text
 *     changed, the added subtrees); a full scan runs at most ~1/s and costs
 *     a few ms instead of 185.
 *   OFF removes the stylesheet and the tags; no reload either way.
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
 *   - user bubble toolbar pinned RIGHT (the row itself is already right-aligned)
 *   - sidebar (#sidebar, *sidebar*) -> COMPLETELY UNTOUCHED
 *   - rescan of only the changed subtree ~60 ms after a mutation
 */
(function zcodeRtlFixV35() {
  // v35: one stylesheet + one data attribute per text leaf. JS only DECIDES;
  // the static rules (tables, inputs, user-row toolbars) live in CSS, so a
  // rescan reads layout once per element (cached) and writes only on change.
  const LS_KEY = 'zcodeRtl:enabled';
  const STYLE_ID = 'zcode-rtl-style';
  const HTML_NS = 'http://www.w3.org/1999/xhtml';
  let enabled = true;
  try { enabled = localStorage.getItem(LS_KEY) !== '0'; } catch (e) { /* storage blocked */ }

  // An older payload may be live in this page: let it strip its own inline
  // styles and observer before v35 takes over.
  if (window.__zcodeRtlSetEnabled) {
    try { window.__zcodeRtlSetEnabled(false); } catch (e) { /* noop */ }
  }
  window.__zcodeRtlObserver = null;
  window.__zcodeRtlProcess = null;
  try { delete window.__zcodeRtlTouched; } catch (e) { /* noop */ }
  if (!enabled) {
    console.log('[ZCode RTL v35] disabled (localStorage zcodeRtl:enabled=0). Enable with window.__zcodeRtlSetEnabled(true) or /rtl-fix on.');
    return;
  }
  try { localStorage.setItem(LS_KEY, '1'); } catch (e) { /* storage blocked */ }

  const CSS = [
    'html,body{direction:ltr!important}',
    '[data-zrt="rtl"]{direction:rtl!important;text-align:right!important;unicode-bidi:embed!important}',
    '[data-zrt="list"]{direction:rtl!important;text-align:right!important;unicode-bidi:embed!important;' +
      'padding-left:0!important;padding-right:1.5em!important;margin-left:0!important;margin-right:0!important}',
    '[data-zrt="ltr"]{direction:ltr!important;text-align:left!important;unicode-bidi:embed!important}',
    '[data-zrt="table"]{direction:rtl!important;text-align:right!important;unicode-bidi:embed!important;overflow-wrap:break-word!important}',
    '[data-zrt="n"]{text-align:start!important;unicode-bidi:plaintext!important}',
    // Tables: FULLY RTL and fitted to their pane (first column at the RIGHT).
    // Cells need the rule too: the app sets text-align:left on th, which
    // beats inheriting from the table.
    'table:not(aside table,aside *),th:not(aside *),td:not(aside *){direction:rtl!important;text-align:right!important;unicode-bidi:embed!important;' +
      'overflow-wrap:break-word!important}',
    'table:not(aside table,aside *){width:100%!important;min-width:0!important;table-layout:auto!important;white-space:normal!important}',
    'th:not(aside *),td:not(aside *){white-space:normal!important;overflow-wrap:anywhere!important;word-break:normal!important}',
    // Edit/copy toolbar under the user bubble, and the edit-mode box: LTR chrome pinned right.
    '[class*="user-row" i] div:has(> button){direction:ltr!important;justify-content:flex-end!important;' +
      'margin-left:auto!important;margin-right:0!important;align-self:flex-end!important}',
    '[class*="user-row" i] div:has(:is(textarea,[contenteditable="true"])){direction:ltr!important}',
    ':is(textarea,input,[contenteditable="true"],[contenteditable=""]):not(aside *){unicode-bidi:plaintext!important;text-align:start!important}',
  ].join('\n');

  // Persian/Arabic detection: Arabic block + supplements + presentation forms.
  const PERSIAN = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

  const MSG_SEL = '[class*="message" i],[class*="Message" i],[class*="chat" i],[class*="Chat" i],' +
                  '[class*="bubble" i],[class*="Bubble" i],[class*="msg" i],[class*="Msg" i],' +
                  '[class*="conversation" i],[class*="Conversation" i],' +
                  '[class*="markdown" i],[class*="prose" i],[class*="content" i]';

  // The sidebar and other app chrome stay completely untouched (v18/v26).
  const EXCLUDE_SEL = '#sidebar,[id*="sidebar" i],aside,[class*="workspace-sidebar" i]';

  // v31: TOKEN-level code detection. A bare /code/i substring test matched
  // the host app's own name ("zcode") and stamped LTR onto <body>.
  const CODE_TOKEN = /(?:^|[\s:._/,-])code(?:$|[\s:._/,-])|code[-_]?block/i;
  function isCode(el) {
    const t = (el.tagName || '').toLowerCase();
    if (t === 'pre' || t === 'code') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    return CODE_TOKEN.test(cls);
  }

  // Tool-block chrome (summary/trigger rows) is always LTR; Persian prose in
  // the expanded body still goes through the normal ratio rule (v28/v31).
  const TOOL_MARK = '[class*="tool-summary"],[class*="reasoning"],[data-slot="collapsible-trigger"]';
  const TABLE_TAG = /^table|thead|tbody|tr|td|th$/;
  const LIST_TAG = /^ul|ol$/;

  function isPureLatin(str) {
    str = (str || '').trim();
    if (!str) return false;
    if (PERSIAN.test(str)) return false;
    const letters = str.replace(/\s/g, '');
    if (!letters) return false;
    const latin = (str.match(/[A-Za-z]/g) || []).length;
    return latin / letters.length > 0.7;
  }

  // Ratio-based direction decision (v23): >=20% Persian letters => RTL, so a
  // mostly-English block with one quoted Persian word stays LTR.
  function isPersianDominant(str) {
    const letters = (str || '').replace(/\s/g, '');
    if (!letters) return false;
    return PERSIAN.test(str) && (str.match(new RegExp(PERSIAN.source, 'g')) || []).length / letters.length >= 0.2;
  }

  // Per-element facts, read from layout once and cached. The scope flags
  // cover the element AND its ancestors and are derived from the parent, so
  // a rescan costs one cheap step per element. (el.closest(MSG_SEL) walked
  // ~40 ancestors x 10 substring selectors per element and was 60 ms alone.)
  // A full rescan starts a fresh map so class toggles that change `display`
  // are picked up.
  let META = new WeakMap(); // el -> { d, x: excluded, m: in message scope, t: tool chrome, c: code, b: table scope }
  const ROOT_STATE = { d: 'block', x: false, m: false, t: false, c: false, b: false };
  // v33: "table" must be a real class TOKEN. The transcript scroll pane
  // carries [--markdown-table-layout-*] utilities, and the old substring
  // match put every leaf of every message inside a phantom table scope.
  const TABLE_TOKEN = /(?:^|[\s:._/,-])table(?:$|[\s:._/,-])/i;
  function stateOf(el) {
    if (META.has(el)) return META.get(el);
    const chain = [];
    let n = el;
    while (n && n.namespaceURI === HTML_NS && !META.has(n)) { chain.push(n); n = n.parentElement; }
    let base = n && META.has(n) ? META.get(n) : ROOT_STATE;
    for (let i = chain.length - 1; i >= 0; i--) {
      const e = chain[i];
      const cls = typeof e.className === 'string' ? e.className : '';
      const slot = e.getAttribute('data-slot');
      base = {
        d: null,
        x: base.x || e.tagName === 'ASIDE' || /workspace-sidebar/i.test(cls) || /sidebar/i.test(e.id),
        m: base.m || /message|chat|bubble|msg|conversation|markdown|prose|content/i.test(cls),
        t: base.t || /tool-summary|reasoning/.test(cls) || slot === 'collapsible-trigger',
        c: base.c || e.tagName === 'PRE' || e.tagName === 'CODE',
        b: base.b || TABLE_TAG.test(e.tagName.toLowerCase()) ||
           (/table/i.test(cls) && TABLE_TOKEN.test(cls.replace(/\[[^\]]*\]/g, ' '))),
      };
      META.set(e, base);
    }
    return META.get(el);
  }
  function display(el) {
    if (el.namespaceURI !== HTML_NS) return 'inline'; // an <svg> inside a text leaf
    const s = stateOf(el);
    if (s.d === null) s.d = getComputedStyle(el).display;
    return s.d;
  }
  // A layout container must never take a direction: rtl on a container
  // reverses flex/grid order and once moved the whole app sidebar.
  function hasBlockChild(el) {
    const kids = el.children;
    for (let i = 0; i < kids.length; i++) {
      const d = display(kids[i]);
      if (d !== 'inline' && d !== 'contents' && d.indexOf('inline') !== 0) return true;
    }
    return false;
  }

  // Decide one element and its children. Nothing is written here: the caller
  // applies the batch afterwards, so layout is never read between two writes.
  function processEl(el, out) {
    if (!el || el.nodeType !== 1 || el.namespaceURI !== HTML_NS) return;
    const s = stateOf(el);
    if (s.x) return;
    const tag = el.tagName.toLowerCase();
    if (!s.m) { // the transcript root itself need not match the message scope
      for (const k of el.children) processEl(k, out);
      return;
    }
    if (s.t) { out.push(el, 'ltr'); return; }
    if (TABLE_TAG.test(tag)) return; // static CSS rule covers the whole table
    if (isCode(el)) { out.push(el, 'ltr'); return; }
    if (s.c) return;

    const isLayout = /flex|grid/.test(display(el));
    const blockKids = hasBlockChild(el);
    const container = (isLayout || blockKids) && !LIST_TAG.test(tag) && tag !== 'li';
    const cell = tag === 'td' || tag === 'th';
    let v = null;
    if (!container) {
      const text = el.textContent || '';
      if (!cell && !blockKids && !isLayout && s.b) v = 'table'; // div-based pseudo-cells
      else if (isPureLatin(text)) v = 'ltr';
      else if (LIST_TAG.test(tag)) v = 'list';
      else if (tag === 'li') v = 'rtl';
      else if (!isLayout) v = isPersianDominant(text) && !el.querySelector(EXCLUDE_SEL) ? 'rtl' : 'n';
    }
    if (v) out.push(el, v);
    for (const k of el.children) processEl(k, out);
  }

  function apply(out) {
    for (let i = 0; i < out.length; i += 2) {
      const el = out[i];
      if (el.getAttribute('data-zrt') !== out[i + 1]) el.setAttribute('data-zrt', out[i + 1]);
    }
  }
  function scan(root) {
    const out = [];
    META = new WeakMap();
    lastFull = Date.now();
    processEl(root || document.body, out);
    apply(out);
  }

  const dirty = new Set(); // elements whose subtree changed since the last run
  let timer = 0;
  let lastFull = 0;
  function flush() {
    timer = 0;
    const nodes = [...dirty];
    dirty.clear();
    if (!nodes.length) return;
    if (Date.now() - lastFull > 1500) { scan(); return; } // cheap safety net, at most ~1/s
    const out = [];
    for (const n of nodes) {
      if (nodes.some((a) => a !== n && a.contains(n))) continue; // covered by an ancestor
      processEl(n, out);
    }
    apply(out);
  }
  function schedule() {
    if (!timer) timer = setTimeout(flush, 60);
  }

  // Pre-v30 payloads could leave inline rtl on layout wrappers above the
  // sidebar. One-time repair; v30+ leaves nothing behind.
  function legacyRepair() {
    document.querySelectorAll('[style*="direction: rtl"],[style*="direction:rtl"]').forEach((el) => {
      if (el.closest(EXCLUDE_SEL) || el.closest(MSG_SEL)) return;
      if (el.querySelector && el.querySelector(EXCLUDE_SEL)) {
        ['direction', 'text-align', 'unicode-bidi'].forEach((k) => el.style.removeProperty(k));
      }
    });
  }

  function start() {
    let st = document.getElementById(STYLE_ID);
    if (!st) {
      st = document.createElement('style');
      st.id = STYLE_ID;
      st.textContent = CSS;
      (document.head || document.documentElement).appendChild(st);
    }
    legacyRepair();
    scan();
    window.__zcodeRtlProcess = scan;
    if (!window.__zcodeRtlObserver) {
      const obs = new MutationObserver((muts) => {
        for (const m of muts) {
          if (m.type === 'characterData') {
            if (m.target.parentElement) dirty.add(m.target.parentElement); // one paragraph re-decided
          } else {
            for (const n of m.addedNodes) if (n.nodeType === 1) dirty.add(n);
          }
        }
        if (dirty.size) schedule();
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
      window.__zcodeRtlObserver = obs;
    }
    console.log('[ZCode RTL v35] applied. Persian RTL; tool-block chrome LTR with Persian prose RTL inside; sidebar untouched.');
  }

  function stopObserver() {
    if (timer) { clearTimeout(timer); timer = 0; }
    dirty.clear();
    if (window.__zcodeRtlObserver) {
      try { window.__zcodeRtlObserver.disconnect(); } catch (e) { /* noop */ }
      window.__zcodeRtlObserver = null;
    }
  }
  function stripAll() {
    const st = document.getElementById(STYLE_ID);
    if (st) st.remove();
    document.querySelectorAll('[data-zrt]').forEach((el) => el.removeAttribute('data-zrt'));
  }

  // Diagnostic: Persian blocks still rendering LTR. Opt-in, it reads layout.
  window.__zcodeRtlDiag = function () {
    let checked = 0, suspect = 0;
    document.querySelectorAll('[data-zrt]').forEach((el) => {
      const t = (el.textContent || '').trim();
      if (!t || !PERSIAN.test(t) || el.closest('pre,code') || el.closest(EXCLUDE_SEL)) return;
      checked++;
      if (getComputedStyle(el).direction === 'ltr') {
        if (suspect < 5) console.warn('[RTL-DIAG] Persian but LTR: <' + el.tagName.toLowerCase() + '> data-zrt=' + el.getAttribute('data-zrt') + ' text="' + t.slice(0, 50) + '"');
        suspect++;
      }
    });
    console.log('[RTL-DIAG] tagged blocks checked: ' + checked + ', Persian-but-LTR suspects: ' + suspect);
    return { checked, suspect };
  };

  window.__zcodeRtlSetEnabled = function (v) {
    try { localStorage.setItem(LS_KEY, v ? '1' : '0'); } catch (e) { /* storage blocked */ }
    if (v) {
      if (!window.__zcodeRtlObserver) start();
      console.log('[ZCode RTL v35] enabled.');
    } else {
      try { stripAll(); } catch (e) { /* nothing touched */ }
      stopObserver();
      window.__zcodeRtlProcess = null;
      console.log('[ZCode RTL v35] disabled: stylesheet and tags removed, no reload.');
    }
  };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 0); });
})();
