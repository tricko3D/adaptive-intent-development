import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContextError, HOST_FILE, HOST_LOCK, HOST_NEXT, SOLO_VERSION, git, isGitRepository, parseYaml } from '../runtime/solo-lib.mjs';
import { SOLO_AGENT_TYPES, contentHash } from '../runtime/solo-ceo.mjs';
import { hostState } from '../runtime/solo-handover.mjs';
import { common, skills, localize } from './catalog.mjs';
import { adapters } from './index.mjs';

const sourceRoot = fileURLToPath(new URL('../', import.meta.url));
const read = (...path) => readFileSync(join(sourceRoot, ...path), 'utf8');
const readMarkdown = (...path) => {
  const match = read(...path).replaceAll('\r\n', '\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  return { ...parseYaml(match[1], path.join('/')), body: match[2].trim() };
};

const guidance = `## Guarded execution

Use the active host's session instructions for tool access. Load skills by their solo- prefix. Role briefs and capability skills never grant additional authority. Only the operator can bind a fresh session. Unbound sessions and delegated children work read-only. Report draft text or a proposed patch when an edit is unavailable.

Use the central CTO route if nesting is unavailable. Never change approved dispatch. Return WAITING ON <ID> for decisions. Formal answers use solo host present <ID> in the human terminal. The operator runs protected operations, checks and approvals separately. A chat answer, an artifact, or a proposed command is never evidence. Block any gate lacking independent evidence. Never attempt shell workarounds, gated interop, external writes or delegation of human decisions.`;

function sharedFiles() {
  const files = {};
  for (const [name, extra] of Object.entries(skills)) {
    const { description, body } = readMarkdown('skills', name, 'SKILL.md');
    const dir = `.agents/skills/solo-${name}`;
    const policy = extra.userOnly ? 'Only on explicit human request. ' : '';
    files[`${dir}/SKILL.md`] = `---
name: solo-${name}
description: ${JSON.stringify(policy + description)}
---

${guidance}

Read the [execution guide](references/host.md) before acting. Its limits apply throughout this skill.

${body}
`;
    if (extra.userOnly) files[`${dir}/agents/openai.yaml`] = 'policy:\n  allow_implicit_invocation: false\n';
    for (const [kind, src] of Object.entries({ references: 'playbook', assets: 'templates', scripts: 'runtime' })) {
      for (const file of new Set([...common[kind], ...(extra[kind] ?? [])])) {
        if (kind === 'assets' && file === 'claude-settings.json') continue;
        const raw = file === 'host.md' ? read('hosts', 'guarded-guide.md') : read(src, file);
        let content = kind === 'references' ? localize(raw) : raw;
        if (file === 'predictors.yaml') content = 'ceo: null\nexternal: null\n';
        if (file === 'mission.md') content = content.replace('| dispatch | nested |', '| dispatch | central |');
        files[`${dir}/${kind}/${file}`] = content;
      }
    }
  }
  return files;
}

export function artifacts(adapter, root, { bundled = false } = {}) {
  if (!adapter.files) throw new ContextError('Use /plugin install solo@solofactory in Claude Code');
  if (bundled && !adapter.plugin) throw new ContextError('This adapter uses a project installation');
  const shared = sharedFiles();
  const roleBody = (role) => shared[`.agents/skills/solo-${role}/SKILL.md`].split('\n---\n').slice(1).join('\n---\n').trim()
    .replace(/\]\((references|scripts|assets)\//g, `](../skills/solo-${role}/$1/`);
  const roles = SOLO_AGENT_TYPES.map((role) => {
    const { description, body } = readMarkdown('agents', role + '.md');
    const brief = role === 'researcher' ? body : bundled ? roleBody(role)
      : `Read .agents/skills/solo-${role}/SKILL.md and its references. Follow that role and return evidence to your manager. Never answer on behalf of the human.`;
    const prompt = bundled && role !== 'researcher' ? [brief, adapter.guidance] : [brief, adapter.guidance, guidance];
    return { role, description, prompt: prompt.join('\n\n') };
  });
  const hook = fileURLToPath(new URL('./hook.mjs', import.meta.url));
  if (/["`$%!\n\r]/.test(hook + process.execPath)) throw new ContextError('Install SoloFactory in a path safe for command hooks');
  const location = bundled ? 'workspace' : Buffer.from(root).toString('base64url');
  const command = (event) => `"${process.execPath}" "${hook}" ${adapter.id} ${location} ${event}`;
  const native = adapter.files({ roles, command, bundled, ceo: roleBody('ceo'), plugin: new URL('./opencode.mjs', import.meta.url).href });
  const files = { ...shared, ...native };
  if (!bundled) return files;
  return {
    'plugin.json': JSON.stringify(adapter.plugin.manifest, null, 2),
    ...Object.fromEntries(Object.entries(files).map(([name, text]) => [name.replace(/^\.agents\//, ''), text])),
  };
}

export function bundle(adapter, directory) {
  const files = artifacts(adapter, null, { bundled: true });
  mkdirSync(directory);
  for (const [name, text] of Object.entries(files)) {
    const path = join(directory, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { flag: 'wx' });
  }
  return { directory, files: Object.keys(files).length };
}

export function checkBundle(adapter, directory) {
  const files = artifacts(adapter, null, { bundled: true });
  for (const [name, text] of Object.entries(files)) {
    if (installed(directory, name) !== text) throw new ContextError(`Missing or edited plugin file: ${name}`);
  }
  return { directory, checked: Object.keys(files).length };
}

const manifest = '.agents/solofactory.json';
const selectorFiles = [HOST_FILE, HOST_LOCK, HOST_NEXT];

function localExclusions(root, names, previous = []) {
  if (!isGitRepository(root)) return { managed: [] };
  const prefix = git(root, ['rev-parse', '--show-prefix']).replace(/\n$/, '');
  if (/[\r\n]/.test(prefix)) throw new ContextError('Unsupported Git project path');
  const dir = resolve(root, git(root, ['rev-parse', '--git-common-dir']).trim());
  const before = installed(dir, 'info/exclude');
  const lines = before === null ? [] : before.split(/(?<=\n)/);
  const rule = (name) => '/' + (prefix + name).replace(/[\\?*\[\]]/g, '\\$&');
  const wanted = new Set(names);
  const managed = new Set();
  for (const name of previous) {
    const index = lines.findLastIndex((line) => line === rule(name) + '\n');
    if (index < 0) continue;
    if (wanted.has(name)) managed.add(name);
    else lines.splice(index, 1);
  }
  const found = new Set(lines.map((line) => line.replace(/\r?\n$/, '')));
  const tracked = new Set(names.length ? git(root, ['ls-files', '-z', '--', ...new Set(names.map((n) => n.split('/')[0]))]).split('\0') : []);
  for (const name of names) {
    if (tracked.has(name)) throw new ContextError(`Local host file is tracked by Git: ${name}`);
    if (found.has(rule(name))) continue;
    if (lines.length && !lines.at(-1).endsWith('\n')) lines.push('\n');
    lines.push(rule(name) + '\n');
    managed.add(name);
  }
  const data = lines.join('');
  return { managed: [...managed], change: data === (before ?? '') ? null : { file: join(dir, 'info/exclude'), data, before } };
}

function applyChanges(changes) {
  const staged = new Set();
  const applied = [];
  try {
    for (const { file, data } of changes) {
      if (data == null) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + '.solo-new', data, { flag: 'wx' });
      staged.add(file);
    }
    for (const change of changes) {
      const { file, before, data } = change;
      if (installed(dirname(file), basename(file)) !== before) throw new ContextError(`Changed during installation: ${file}`);
      if (data == null) unlinkSync(file);
      else { renameSync(file + '.solo-new', file); staged.delete(file); }
      applied.push(change);
    }
  } catch (error) {
    for (const { file, before } of applied.reverse()) {
      if (before === null) unlinkSync(file);
      else {
        writeFileSync(file + '.solo-new', before, { flag: 'wx' });
        renameSync(file + '.solo-new', file);
      }
    }
    throw error;
  } finally {
    for (const file of staged) unlinkSync(file + '.solo-new');
  }
}

export function excludeSelector(root) {
  const { change } = localExclusions(root, selectorFiles);
  if (change) applyChanges([change]);
}

function installed(root, path) {
  let file = root;
  for (const part of path.split('/')) {
    if (!part || part === '..' || part === '.' || /[\\:]/.test(part)) throw new ContextError('Invalid installation path');
    file = join(file, part);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return null;
    if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))) throw new ContextError(`Unsafe link or special file: ${path}`);
  }
  return readFileSync(file, 'utf8');
}

export function install(directory, adapter, mode = 'install') {
  const root = realpathSync(directory);
  const prior = installed(root, manifest);
  const old = JSON.parse(prior ?? '{"hosts":[],"hashes":{}}');
  const hosts = new Set(old.hosts);
  if (!adapter.files) throw new ContextError('Use Claude Code’s native plugin manager');
  if (mode === 'check' && adapter.plugin && !hosts.has(adapter.id)) return checkBundle(adapter, adapter.plugin.directory());
  if (mode === 'remove') {
    if (!hosts.delete(adapter.id)) throw new ContextError(`${adapter.id} is not installed`);
    if (hostState(root).host === adapter.id) throw new ContextError('Switch away from the active host before removal');
  } else hosts.add(adapter.id);
  const supported = adapters.filter((a) => a.files);
  const known = new Set();
  const next = {};
  for (const a of supported) {
    const files = artifacts(a, root);
    for (const name of Object.keys(files)) known.add(name);
    if (hosts.has(a.id)) Object.assign(next, files);
  }
  if ([...hosts].some((id) => !supported.some((a) => a.id === id))) throw new ContextError('Unknown installed host');
  const hashes = {};
  const changes = [];
  for (const name of new Set([...Object.keys(old.hashes), ...Object.keys(next)])) {
    if (!known.has(name)) throw new ContextError(`Unknown managed path: ${name}`);
    const value = installed(root, name);
    if (value !== null && contentHash(value) !== old.hashes[name]) throw new ContextError(`Refusing to overwrite unmanaged or edited ${name}`);
    if (Object.hasOwn(next, name)) hashes[name] = contentHash(next[name]);
    if (value !== (next[name] ?? null)) changes.push({ file: resolve(root, name), data: next[name], before: value });
  }
  if (old.excluded?.some((name) => name !== manifest && !Object.hasOwn(old.hashes, name))) throw new ContextError('Unexpected managed exclusion');
  const local = localExclusions(root, hosts.size ? [...Object.keys(hashes), manifest] : [], old.excluded);
  if (local.change) changes.push(local.change);
  if (mode === 'check') {
    if (!old.hosts.includes(adapter.id) || changes.length || old.version !== SOLO_VERSION) throw new ContextError(`Missing or stale installation: ${changes.slice(0, 3).map((c) => c.file).join(', ')}`);
    return { hosts: [...hosts], checked: Object.keys(hashes).length };
  }
  const metadata = hosts.size ? JSON.stringify({ version: SOLO_VERSION, hosts: [...hosts], hashes, excluded: local.managed }, null, 2) + '\n' : null;
  if (metadata !== prior) changes.push({ file: join(root, manifest), data: metadata, before: prior });
  applyChanges(changes);
  return { hosts: [...hosts], changed: changes.length };
}
