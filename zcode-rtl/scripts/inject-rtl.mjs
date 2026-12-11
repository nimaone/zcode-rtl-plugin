#!/usr/bin/env node
/*
 * ZCode RTL injector — pushes assets/zcode-rtl-fix.js into the ZCode Desktop
 * renderer through the Chrome DevTools Protocol (CDP).
 *
 * The ZCode plugin system cannot restyle the host app UI, so this rides the
 * standard Chromium debugging port instead. No app file is ever modified,
 * which is why the fix survives ZCode updates.
 *
 * Modes:
 *   (no args)         one-shot: inject into every page target, then exit
 *   --watch           stay alive; inject into new targets (app restarts, new
 *                     windows) and keep each CDP session open so the payload
 *                     also re-applies after renderer reloads
 *   --status          show port state, page targets and whether ZCode is
 *                     actually loading this plugin; inject nothing
 *   --eval "<expr>"   run a JS expression in every page target, print result
 *                     (diagnostics after an app update changed the DOM)
 *   --quiet           suppress errors when the debug port is closed (hook use)
 *   --verbose         log to stderr
 *
 * Requires the app to run with --remote-debugging-port=<port>. The user's
 * normal ZCode shortcut (Start Menu) carries the flag — a one-time patch,
 * everything after that (injection at session start) runs through the
 * plugin hook in the background. The port binds to 127.0.0.1 only, so
 * nothing outside this machine can connect.
 *
 * Port: env ZCODE_RTL_PORT, default 9222. Node >= 22 (global WebSocket+fetch).
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = String(process.env.ZCODE_RTL_PORT || 9222);
const BASE = `http://127.0.0.1:${PORT}`;
const HERE = dirname(fileURLToPath(import.meta.url));
const PAYLOAD_PATH = join(HERE, '..', 'assets', 'zcode-rtl-fix.js');

const args = process.argv.slice(2);
const WATCH = args.includes('--watch');
const STATUS = args.includes('--status');
const QUIET = args.includes('--quiet');
const VERBOSE = args.includes('--verbose');
const setIdx = args.indexOf('--set');
const SET = setIdx >= 0 ? args[setIdx + 1] : null; // 'on' | 'off'
const evalIdx = args.indexOf('--eval');
const EVAL = evalIdx >= 0 ? args[evalIdx + 1] : null;

const err = (...a) => { if (!QUIET) process.stderr.write(a.join(' ') + '\n'); };
const log = (...a) => { if (VERBOSE) process.stderr.write(a.join(' ') + '\n'); };

const isPortError = (e) => /fetch failed|ECONNREFUSED|WS |timeout/i.test(String(e.message || e));

// ZCode discards a config file that fails its schema, so one bad key silently
// disables every plugin switch in it. Mirrors readEnabled() in heartbeat.mjs.
function pluginSwitch(file) {
  if (!existsSync(file)) return { state: 'absent', enabled: null };
  let plugins;
  try {
    plugins = JSON.parse(readFileSync(file, 'utf8')).plugins || {};
  } catch {
    return { state: 'rejected', enabled: null };
  }
  if (plugins.enabled !== undefined && typeof plugins.enabled !== 'boolean') return { state: 'rejected', enabled: null };
  const hits = Object.entries(plugins.enabledPlugins || {}).filter(([k]) => k.startsWith('zcode-rtl@'));
  if (plugins.enabled === false || hits.some(([, v]) => v === false)) return { state: 'ok', enabled: false };
  return { state: 'ok', enabled: hits.length ? true : null };
}

function pluginReport() {
  const home = homedir();
  const scopes = [
    ['user', join(home, '.zcode', 'cli', 'config.json')],
    ['workspace', join(process.cwd(), '.zcode', 'config.json')],
    ['workspace', join(process.cwd(), 'zcode.json')],
  ];
  const lines = [];
  let on = null; // null: no readable config mentions the plugin
  for (const [scope, file] of scopes) {
    const s = pluginSwitch(file);
    if (s.state === 'rejected') {
      lines.push(`config ${file}: REJECTED by ZCode, so nothing in it applies (logged as config.file.invalid under ${join(home, '.zcode', 'cli', 'log')}). plugins.enabled must be a boolean; plugin switches belong in plugins.enabledPlugins`);
      continue;
    }
    if (s.state === 'absent') continue;
    if (s.enabled !== null) lines.push(`config ${file}: ${scope} scope, zcode-rtl ${s.enabled ? 'enabled' : 'disabled'}`);
    if (s.enabled !== null && on !== false) on = s.enabled;
  }
  const state = on === false ? 'disabled' : on === true ? 'enabled' : 'not enabled in any config';
  let hint = '';
  if (on !== true) hint = '. Its SessionStart hook will not run here, so RTL will not come on by itself: enable the plugin in Settings > Plugin Management, then start a new session';
  lines.push(`plugin zcode-rtl: ${state} for this workspace${hint}`);
  return lines;
}

async function listTargets() {
  const res = await fetch(`${BASE}/json/list`, { signal: AbortSignal.timeout(2000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from /json/list`);
  const list = await res.json();
  // Only real renderer pages; skip devtools frontends and workers.
  return list.filter((t) => t.type === 'page' && !/^devtools:\/\//i.test(t.url || ''));
}

let nextId = 1;
function attach(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    const timer = setTimeout(() => {
      reject(new Error('WS connect timeout'));
      try { ws.close(); } catch { /* already closed */ }
    }, 3000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        send(method, params = {}) {
          return new Promise((res2, rej2) => {
            const id = nextId++;
            pending.set(id, { res2, rej2 });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
      });
    });
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      const p = pending.get(msg.id);
      if (p) {
        pending.delete(msg.id);
        if (msg.error) p.rej2(new Error(msg.error.message || 'CDP error'));
        else p.res2(msg.result);
      }
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('WS error'));
    });
  });
}

function shortExc(r) {
  const d = r && r.exceptionDetails;
  if (!d) return null;
  return String((d.exception && d.exception.description) || d.text || 'unknown').slice(0, 400);
}

// One-shot: evaluate now, then disconnect. The in-page MutationObserver keeps
// the fix alive on streaming DOM changes; only a renderer reload drops it.
async function injectOnce(t, payload) {
  const { ws, send } = await attach(t.webSocketDebuggerUrl);
  try {
    const r = await send('Runtime.evaluate', { expression: payload, returnByValue: true });
    const exc = shortExc(r);
    if (exc) throw new Error(`payload threw: ${exc}`);
    return true;
  } finally {
    try { ws.close(); } catch { /* noop */ }
  }
}

async function evalIn(t, expr) {
  const { ws, send } = await attach(t.webSocketDebuggerUrl);
  try {
    const r = await send('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: true,
    });
    const exc = shortExc(r);
    if (exc) return `EXCEPTION: ${exc}`;
    const v = r && r.result && r.result.value;
    return typeof v === 'string' ? v : JSON.stringify(v);
  } finally {
    try { ws.close(); } catch { /* noop */ }
  }
}

// Watch: keep each session OPEN — Page.addScriptToEvaluateOnNewDocument is
// session-scoped, so an open connection keeps the payload registered across
// renderer reloads. New targets (app restart, second window) get injected too.
async function watchLoop() {
  const payload = readFileSync(PAYLOAD_PATH, 'utf8');
  const sessions = new Map(); // targetId -> ws
  for (;;) {
    try {
      const targets = await listTargets();
      for (const t of targets) {
        // /json/list names the key "id"; a second page target used to be
        // skipped forever because undefined matched the first session.
        if (sessions.has(t.id)) continue;
        try {
          const { ws, send } = await attach(t.webSocketDebuggerUrl);
          sessions.set(t.id, ws);
          ws.addEventListener('close', () => sessions.delete(t.id));
          await send('Page.addScriptToEvaluateOnNewDocument', { source: payload });
          const r = await send('Runtime.evaluate', { expression: payload, returnByValue: true });
          const exc = shortExc(r);
          if (exc) err(`[zcode-rtl] payload exception in "${t.title || t.url}": ${exc}`);
          else log(`[zcode-rtl] injected: ${t.title || t.url}`);
        } catch (e) {
          sessions.delete(t.id);
          err(`[zcode-rtl] target failed (${t.title || t.url}): ${e.message}`);
        }
      }
    } catch (e) {
      log(`[zcode-rtl] waiting for app on port ${PORT} (${e.message})`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function main() {
  if (SET) {
    // Toggle the RTL layer in-page. Instant, no app restart. The app restart
    // is only involved when the debug port itself must open (Electron reads
    // that flag only at process start) — the command file handles that case.
    if (SET !== 'on' && SET !== 'off') {
      console.log("usage: --set on|off");
      process.exitCode = 1;
      return;
    }
    let targets;
    try {
      targets = await listTargets();
      // The browser endpoint opens before the first page target is listed —
      // wait for the renderer instead of silently doing nothing.
      for (let i = 0; i < 10 && targets.length === 0; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        targets = await listTargets();
      }
    } catch (e) {
      if (SET === 'off') {
        console.log('RTL already fully off: the debug port is closed, so nothing is injected anywhere.');
      } else {
        console.log('PORT_CLOSED: to enable RTL, ZCode must be restarted with --remote-debugging-port=' + PORT + '. Run: powershell -File "<plugin>/scripts/restart-zcode.ps1"  (then start a new session or run /rtl-fix on again)');
      }
      return;
    }
    const payload = readFileSync(PAYLOAD_PATH, 'utf8');
    for (const t of targets) {
      const expr = SET === 'off'
        // v30 payload strips its styles live (no reload); older payloads
        // fall back to the reload path.
        ? "(window.__zcodeRtlSetEnabled ? (window.__zcodeRtlSetEnabled(false), 'RTL_OFF_LIVE') : (function(){try{localStorage.setItem('zcodeRtl:enabled','0')}catch(e){}; location.reload(); return 'RTL_OFF_RELOADING';})())"
        : "try{localStorage.setItem('zcodeRtl:enabled','1')}catch(e){}; 'RTL_ON'"
          + ';' + payload + '; window.__zcodeRtlProcess ? "RTL_ENABLED" : "RTL_FAILED"';
      const out = await evalIn(t, expr);
      console.log(`${SET === 'off' ? 'RTL off' : 'RTL on'}: ${t.title || t.url} -> ${out}`);
    }
    return;
  }

  if (STATUS) {
    try {
      const targets = await listTargets();
      console.log(`port ${PORT}: OPEN, ${targets.length} page target(s)`);
      for (const t of targets) console.log(`- ${t.title || '(untitled)'}  ${String(t.url).slice(0, 80)}`);
    } catch (e) {
      console.log(`port ${PORT}: CLOSED (${e.message})`);
      console.log(`port ${PORT}: CLOSED (default-off). Run /rtl-fix on to enable RTL: it will restart ZCode with the port via scripts/restart-zcode.ps1.`);
    }
    for (const line of pluginReport()) console.log(line);
    return;
  }

  if (EVAL) {
    const targets = await listTargets();
    if (!targets.length) { console.log('no page targets'); return; }
    for (const t of targets) {
      const out = await evalIn(t, EVAL);
      console.log(`--- ${t.title || t.url} ---`);
      console.log(out === undefined ? '(undefined)' : out);
    }
    return;
  }

  if (WATCH) {
    await watchLoop();
    return;
  }

  // Default: one-shot injection.
  const payload = readFileSync(PAYLOAD_PATH, 'utf8');
  const targets = await listTargets();
  if (!targets.length) {
    err(`[zcode-rtl] port ${PORT} open but no page targets`);
    process.exitCode = 1;
    return;
  }
  let ok = 0;
  for (const t of targets) {
    try {
      await injectOnce(t, payload);
      ok++;
      console.log(`RTL injected: ${t.title || t.url}`);
    } catch (e) {
      err(`[zcode-rtl] failed (${t.title || t.url}): ${e.message}`);
    }
  }
  if (!ok) process.exitCode = 1;
}

main().catch((e) => {
  if (isPortError(e)) {
    // Expected state when the app was launched without the debug flag —
    // the default (privacy) setup. With --quiet (hook use) say nothing;
    // otherwise tell the user how to turn the layer on.
    if (!QUIET) {
      console.log(`[zcode-rtl] NOT APPLIED: debug port ${PORT} is closed (default-off). Run /rtl-fix on to enable RTL (first enable restarts ZCode with the port), or /rtl-fix status for details.`);
    }
    process.exit(0);
  }
  err(`[zcode-rtl] ${e.stack || e.message || e}`);
  process.exit(1);
});
