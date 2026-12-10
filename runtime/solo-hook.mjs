#!/usr/bin/env node
// Claude Code hook for SoloFactory projects (a project with .agent-dev/ or .features/).
//   pre-tool-use: blocks agent writes to approval records (Bash commands that name them pass only
//                 when every part is an allowlisted read with no file output), blocks running `solo approve`
//                 or `solo-check approve`,
//                 requires a developer approval before a Bash command runs an interop tool whose
//                 manifest sets developer_approval_required: true, and blocks manifest edits that
//                 loosen a tool's authority without an interop-permission approval.
//   stop:         runs `solo-check validate` and asks Claude to continue if records are invalid.
// Blocking uses exit code 2 with the reason on stderr. A guard, not a sandbox: a determined
// process with unrestricted shell access can still write files the hook never sees.
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  APPROVALS_FILE, APPROVAL_USES_FILE, STATE_DIR, findApproval, isAidProject, loadApprovalUses,
  loadApprovals, parseYaml, validateProject,
} from './solo-lib.mjs';

const block = (msg) => { process.stderr.write(`SoloFactory: ${msg}\n`); process.exit(2); };
const allow = () => process.exit(0);

function readStdin() {
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

const input = readStdin();
const mode = process.argv[2];
const root = resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
if (!isAidProject(root)) allow();

const relPath = (p) => {
  const abs = isAbsolute(p) ? p : resolve(input.cwd || root, p);
  const rel = relative(root, abs);
  return rel.startsWith('..') || isAbsolute(rel) ? null : rel.split(sep).join('/');
};
const PROTECTED = [APPROVALS_FILE, APPROVAL_USES_FILE];
const isProtected = (rel) => rel !== null && PROTECTED.some((p) => rel.toLowerCase() === p.toLowerCase());
const AUTHORITY_FIELDS = ['developer_approval_required', 'permission_level', 'entrypoint', 'side_effects'];

function manifests() {
  const dir = join(root, STATE_DIR, 'interop');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => {
    const name = f.replace(/\.ya?ml$/, '');
    try { return { name, doc: parseYaml(readFileSync(join(dir, f), 'utf8'), f) }; } catch { return { name, doc: null }; }
  });
}

function resultingContent(tool, ti, current) {
  if (tool === 'Write') return ti.content ?? '';
  const apply = (text, e) => {
    if (typeof e.old_string !== 'string' || !text.includes(e.old_string)) return null;
    return e.replace_all ? text.split(e.old_string).join(e.new_string ?? '') : text.replace(e.old_string, () => e.new_string ?? '');
  };
  if (tool === 'Edit') return current === null ? null : apply(current, ti);
  if (tool === 'MultiEdit') {
    let text = current;
    for (const e of ti.edits ?? []) { if (text === null) return null; text = apply(text, e); }
    return text;
  }
  return null;
}

function checkManifestEdit(tool, ti, rel) {
  const abs = join(root, rel);
  const current = existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  const next = resultingContent(tool, ti, current);
  const name = rel.split('/').pop().replace(/\.ya?ml$/, '');
  if (next === null) return; // the edit will fail on its own; nothing to judge
  let after;
  try { after = parseYaml(next, rel); } catch (e) { block(`interop manifest ${rel} would not parse (${e.message}); authority files must stay valid.`); }
  let before = null;
  try { before = current === null ? null : parseYaml(current, rel); } catch { before = null; }
  if (after?.developer_approval_required === true) return; // gated: never a loosening
  const changed = before === null || AUTHORITY_FIELDS.some((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null));
  if (!changed) return;
  const { approvals } = loadApprovals(root);
  if (findApproval(approvals, { kind: 'interop-permission', target: name })) return;
  block(`${rel} would let "${name}" run without per-invocation approval, or change its authority (${AUTHORITY_FIELDS.join(', ')}). `
    + `Ask the developer to record an approval in their own terminal: solo-check approve --kind interop-permission --target ${name} --scope "<what changes>"`);
}

// Splits a shell command into simple commands (on unquoted ; & | and newlines), each with its
// unquoted-and-dequoted words and output redirections. Returns null for anything it does not
// model (substitutions, subshells, groups, heredocs, unbalanced quotes): callers fail closed.
function parseShell(command) {
  const segments = [];
  let words = [], redirects = [], word = '', inWord = false, quote = null;
  const endWord = () => { if (inWord) words.push(word); word = ''; inWord = false; };
  const endSegment = () => { endWord(); if (words.length || redirects.length) segments.push({ words, redirects }); words = []; redirects = []; };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote === "'") { if (c === "'") quote = null; else word += c; continue; }
    if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === '`' || (c === '$' && command[i + 1] === '(')) return null;
      else if (c === '\\' && i + 1 < command.length) word += command[++i];
      else word += c;
      continue;
    }
    if (c === "'" || c === '"') { quote = c; inWord = true; continue; }
    if (c === '\\') { if (i + 1 < command.length) { word += command[++i]; inWord = true; } continue; }
    if (c === '`' || c === '(' || c === ')' || c === '{' || c === '}') return null;
    if (c === '$' && command[i + 1] === '(') return null;
    if (c === ' ' || c === '\t') { endWord(); continue; }
    if (c === ';' || c === '\n' || c === '|' || c === '&') {
      if (c === '&' && command[i + 1] === '>') return null; // &> file
      endSegment();
      if ((c === '|' || c === '&') && command[i + 1] === c) i++;
      continue;
    }
    if (c === '<') {
      if (command[i + 1] === '<' || command[i + 1] === '(') return null; // heredoc, process substitution
      endWord(); continue; // input redirection only reads
    }
    if (c === '>') {
      if (command[i + 1] === '(') return null;
      // a bare fd number before > belongs to the redirection, not to the words
      if (inWord && /^\d+$/.test(word)) { word = ''; inWord = false; } else endWord();
      let j = i + 1;
      if (command[j] === '>' || command[j] === '|') j++;
      if (command[j] === '&') { j++; while (/\d/.test(command[j] ?? '')) j++; redirects.push('&'); i = j - 1; continue; }
      while (command[j] === ' ' || command[j] === '\t') j++;
      let k = j;
      while (k < command.length && !/[\s;&|<>()]/.test(command[k])) k++;
      const target = command.slice(j, k);
      if (!target || /['"`$\\]/.test(target)) return null;
      redirects.push(target);
      i = k - 1;
      continue;
    }
    word += c; inWord = true;
  }
  if (quote) return null;
  endSegment();
  return segments;
}

const READ_ONLY = new Set(['cat', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'cut', 'nl', 'ls', 'stat',
  'cmp', 'diff', 'md5', 'md5sum', 'shasum', 'sha1sum', 'sha256sum', 'jq', 'tr', 'column', 'echo', 'printf', 'true', 'pwd', 'cd']);
const READ_ONLY_GIT = new Set(['log', 'show', 'diff', 'status', 'blame', 'ls-files', 'grep', 'rev-parse', 'cat-file']);
const READ_ONLY_SOLO_CHECK = new Set(['validate', 'stale', 'metrics', 'hash']);
const SAFE_REDIRECTS = new Set(['/dev/null', '&']);
// The SoloFactory CLI under any of its names: solo-check(.mjs) in a skill or the plugin, solo / solo.mjs
// installed from package.json, or the package name as npx runs it.
const SOLO_PROGRAM = /(^|[\\/])(solo|solo-check|solofactory)(\.mjs|\.cmd)?$/;
// Any of those names followed, within the same simple command, by the word "approve".
const APPROVE_COMMAND = /(^|[\s;&|(`'"\\/=])(solo|solo-check|solofactory)(\.mjs|\.cmd)?\b[^;&|\n]*?(^|[\s'"])approve(?=$|[\s;&|)'"`])/;

function readOnlySegment({ words, redirects }) {
  if (redirects.some((r) => !SAFE_REDIRECTS.has(r))) return false;
  if (!words.length) return true;
  const [cmd, ...args] = words;
  const name = cmd.split('/').pop();
  if (READ_ONLY.has(name)) return true;
  if (name === 'rg') return !args.some((a) => /^--pre\b/.test(a)); // --pre runs a command
  if (name === 'sort') return !args.some((a) => /^--output|^-[a-zA-Z]*o/.test(a));
  if (name === 'uniq') return args.filter((a) => !a.startsWith('-')).length <= 1;
  // global options (-c, -C, --git-dir) are not modelled; --output writes, -O and --ext-diff run commands
  if (name === 'git') return READ_ONLY_GIT.has(args[0]) && !args.some((a) => /^(--output|--open-files-in-pager|--ext-diff|-O)/.test(a));
  const soloCheck = (a) => SOLO_PROGRAM.test(a ?? '');
  if (name === 'node') return soloCheck(args[0]) && READ_ONLY_SOLO_CHECK.has(args[1]);
  if (soloCheck(cmd)) return READ_ONLY_SOLO_CHECK.has(args[0]);
  return false;
}

/** True when every part of the command only reads: an allowlisted command with no file output. */
function isReadOnlyCommand(command) {
  const segments = parseShell(command);
  return segments !== null && segments.every(readOnlySegment);
}

function checkBash(command) {
  const lowered = command.toLowerCase();
  if (PROTECTED.some((p) => lowered.includes(p.split('/').pop())) && !isReadOnlyCommand(command)) {
    block(`commands that change ${PROTECTED.join(' or ')} are reserved for the developer. Reading them is allowed with plain `
      + `read-only commands (cat, head, tail, grep, jq, wc, diff, git log/show/diff, solo-check validate) and no output redirection.`);
  }
  if (APPROVE_COMMAND.test(command)) block('only the developer records approvals. Ask them to run "solo approve" (or "solo-check approve") in their own terminal.');
  const { approvals } = loadApprovals(root);
  const { uses } = loadApprovalUses(root);
  for (const { name, doc } of manifests()) {
    const entry = typeof doc?.entrypoint === 'string' ? doc.entrypoint.trim() : '';
    if (!entry) continue;
    const re = new RegExp(`(^|[\\s;&|(\`'"/])${entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s;&|)\`'"])`);
    if (!re.test(command)) continue;
    if (doc?.developer_approval_required === false) continue;
    // true, missing or malformed flags all require approval (fail closed)
    const a = findApproval(approvals, { kind: 'interop-invocation', target: name, uses });
    if (!a) {
      block(`interop tool "${name}" requires developer approval for each invocation. Ask the developer to run in their own terminal: `
        + `solo-check approve --kind interop-invocation --target ${name} --scope "<this invocation>"`);
    }
    appendFileSync(join(root, APPROVAL_USES_FILE), JSON.stringify({ approval_id: a.id, target: name, timestamp: new Date().toISOString(), command: command.slice(0, 500) }) + '\n');
  }
}

function preToolUse() {
  const tool = input.tool_name;
  const ti = input.tool_input ?? {};
  try {
    if (tool === 'Bash') return checkBash(String(ti.command ?? ''));
    const p = ti.file_path ?? ti.notebook_path;
    if (typeof p !== 'string') return;
    const rel = relPath(p);
    if (rel === null) return;
    if (isProtected(rel)) block(`${rel} holds developer approvals; agents cannot write it. Ask the developer to run "solo-check approve".`);
    if (/^\.agent-dev\/interop\/[^/]+\.ya?ml$/i.test(rel) && ['Write', 'Edit', 'MultiEdit'].includes(tool)) checkManifestEdit(tool, ti, rel);
  } catch (e) {
    // Fail closed for anything that touches the state folder; stay out of the way otherwise.
    const touchesState = JSON.stringify(ti).includes(STATE_DIR);
    if (touchesState) block(`hook error while checking a change to ${STATE_DIR}: ${e.message}`);
    process.stderr.write(`SoloFactory hook warning: ${e.message}\n`);
  }
}

function stop() {
  if (input.stop_hook_active) allow();
  const { errors } = validateProject(root);
  if (!errors.length) allow();
  const shown = errors.slice(0, 15).map((i) => `- ${i.file}${i.line ? `:${i.line}` : ''}: ${i.message}`).join('\n');
  block(`SoloFactory records failed validation (${errors.length} error(s)). Fix them, or report them to the developer as blocked; do not report this work as complete or verified while they stand.\n${shown}`);
}

if (mode === 'pre-tool-use') preToolUse();
else if (mode === 'stop') stop();
allow();
