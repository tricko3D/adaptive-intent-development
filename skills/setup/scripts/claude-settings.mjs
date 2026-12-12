import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  APPROVALS_FILE, APPROVAL_USES_FILE, HOOK_WRITTEN_FILES, APPEND_ONLY_FILES, HOST_FILE, HOST_LOCK, HOST_NEXT, ParseError, isPlainObject, isTrackerWrite, readIssueTracker,
} from './solo-lib.mjs';

export const CLAUDE_SETTINGS_FILE = '.claude/settings.json';
export const SYNC_ISSUES_COMMAND = 'solo sync-issues';
export const TRACKER_CLI_COMMANDS = {
  github: ['gh repo view', 'gh label list', 'gh label create', 'gh issue list', 'gh issue view', 'gh issue create', 'gh issue edit', 'gh issue comment', 'gh issue close'],
  gitlab: ['glab repo view', 'glab label list', 'glab label create', 'glab issue list', 'glab issue view', 'glab issue create', 'glab issue update', 'glab issue note', 'glab issue close'],
};

/** Commands Claude Code's sandbox must run outside it so the tracker CLI can use the human's login; writes only under autonomous filing. */
export function trackerSandboxExclusions(kind, filing) {
  const commands = (TRACKER_CLI_COMMANDS[kind] ?? []).filter((c) => filing === 'autonomous' || !isTrackerWrite(c));
  if (kind === 'github') commands.push(SYNC_ISSUES_COMMAND);
  return commands.map((c) => `${c} *`);
}

const SANDBOX_DENY_WRITE = [APPROVALS_FILE, APPROVAL_USES_FILE, ...HOOK_WRITTEN_FILES, HOST_FILE, HOST_LOCK, HOST_NEXT];
export const OPERATION_WORKTREE_COMMANDS = ['solo operation assign', 'solo operation commit', 'solo operation integrate', 'solo operation base'];
export const OUTSIDE_SANDBOX_HELP = 'A worktree command leaves the sandbox only as a command of its own, starting with "solo operation": no "cd" before it, nothing chained or piped, no "$(...)" or backticks. '
  + 'It finds the project and the item\'s worktree from any folder inside the project; write a multi-line message directly inside the quotes. '
  + 'Written that way and still refused, the project settings lack the command ("solo claude-settings" prints them).';
export const BASE_CLAUDE_SETTINGS = {
  permissions: { deny: [...SANDBOX_DENY_WRITE, ...APPEND_ONLY_FILES].map((f) => `Edit(/${f})`) },
  sandbox: {
    enabled: true,
    allowUnsandboxedCommands: false,
    excludedCommands: OPERATION_WORKTREE_COMMANDS.map((c) => `${c} *`),
    filesystem: { denyWrite: SANDBOX_DENY_WRITE },
  },
};

/** The Claude Code settings a SoloFactory project needs, given its tracker, filing policy and whether verification runs local servers. */
export function soloClaudeSettings({ tracker = null, filing = null, localServers = false } = {}) {
  const settings = structuredClone(BASE_CLAUDE_SETTINGS);
  const excluded = trackerSandboxExclusions(tracker, filing);
  settings.sandbox.excludedCommands = [...settings.sandbox.excludedCommands, ...excluded];
  if (localServers) settings.sandbox.network = { allowLocalBinding: true };
  return settings;
}


/**
 * Merge `required` into `existing` settings: keeps every existing key, appends missing list entries,
 * and sets required scalars, reporting each existing value it replaced.
 */
export function mergeClaudeSettings(existing, required) {
  const changed = [];
  const merge = (have, want, path) => {
    const out = { ...have };
    for (const [k, v] of Object.entries(want)) {
      const at = path ? `${path}.${k}` : k;
      if (!(k in out)) out[k] = structuredClone(v);
      else if (Array.isArray(v) && Array.isArray(out[k])) out[k] = [...out[k], ...v.filter((x) => !out[k].includes(x))];
      else if (isPlainObject(v) && isPlainObject(out[k])) out[k] = merge(out[k], v, at);
      else if (JSON.stringify(out[k]) !== JSON.stringify(v)) { changed.push({ key: at, from: out[k], to: v }); out[k] = structuredClone(v); }
    }
    return out;
  };
  if (!isPlainObject(existing)) throw new ParseError(`${CLAUDE_SETTINGS_FILE} must hold a JSON object`);
  return { settings: merge(existing, required, ''), changed };
}

export function projectClaudeSettings(root, { localServers = false } = {}) {
  const tracker = readIssueTracker(root);
  const required = soloClaudeSettings({ tracker: tracker.kind?.value ?? null, filing: tracker.filing?.value ?? null, localServers });
  const file = join(root, CLAUDE_SETTINGS_FILE);
  let existing = {};
  if (existsSync(file)) {
    try { existing = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new ParseError(`${CLAUDE_SETTINGS_FILE} is not valid JSON: ${e.message}`); }
  }
  return { file: CLAUDE_SETTINGS_FILE, exists: existsSync(file), ...mergeClaudeSettings(existing, required) };
}
