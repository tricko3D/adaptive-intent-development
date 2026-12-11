#!/usr/bin/env node
// Skills are installed one folder at a time, so each carries its own copy of the
// shared files. Edit playbook/, templates/ and runtime/, then run: node scripts/sync.mjs
// `node scripts/sync.mjs --check` writes nothing and fails if anything is stale or broken.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { SOLO_VERSION, BASE_CLAUDE_SETTINGS, MIN_NODE_MAJOR, TRACKER_TEMPLATE_VERSION, parseYaml } from '../runtime/solo-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

// Every skill reads the contract, which pulls in the adaptive-harness policy.
// Those two documents name the templates and scripts in `common`.
const common = {
  references: ['contract.md', 'adaptive-harness.md', 'organization.md'],
  assets: ['friction.csv', 'run-metrics.json', 'harness-mechanisms.yaml', 'task-execution-profile.yaml',
    'approval-record.json', 'run-event.json', 'architecture-rules.yaml', 'claude-settings.json', 'issue.md', 'feature-issue.md',
    'refined-vision.md', 'decision-record.md', 'delegation.yaml'],
  scripts: ['solo-lib.mjs', 'solo-ceo.mjs', 'solo-check.mjs'],
};

// userOnly: the skill must carry `disable-model-invocation: true`; every other skill must not.
// role: the sentence a role skill's body must start with, right after its frontmatter.
const skills = {
  'setup': { userOnly: true, assets: ['predictors.yaml', 'issue-tracker-local.md', 'issue-tracker-github.md', 'issue-tracker-gitlab.md', 'domain.md'] },
  'ceo': { role: 'You are the CEO.', references: ['operation.md'], assets: ['refined-vision.md', 'decision-record.md', 'delegation.yaml', 'predictors.yaml', 'mission.md', 'backlog.yaml', 'contract.md'] },
  'product-manager': { role: 'You are the Product Manager.', references: ['operation.md'], assets: ['refined-vision.md', 'decision-record.md', 'mission.md', 'backlog.yaml', 'contract.md', 'feature-index.md'] },
  'product-analyst': { role: 'You are a Product Analyst.', assets: ['decision-record.md', 'planned-feature-spec.md', 'verified-feature-spec.md', 'feature-index.md', 'run-config.yaml'] },
  'qa-lead': { role: 'You are the QA Lead.', assets: ['decision-record.md', 'verification-strategy.md', 'replay-manifest.yaml'] },
  'cto': { role: 'You are the CTO.', references: ['operation.md'], assets: ['decision-record.md', 'mission.md', 'backlog.yaml', 'contract.md'] },
  'tech-lead': { role: 'You are a Tech Lead.', references: ['rationalizations.md', 'build.md', 'operation.md'], assets: ['decision-record.md', 'run-plan.yaml', 'run-config.yaml', 'replay-manifest.yaml', 'mission.md', 'backlog.yaml', 'contract.md'] },
  'developer': { role: 'You are a Developer.', references: ['rationalizations.md', 'build.md'], assets: ['run-config.yaml', 'replay-manifest.yaml'] },
  'reviewer': { role: 'You are an independent Reviewer.', references: ['rationalizations.md'] },
  'qa-engineer': { role: 'You are a QA Engineer.', assets: ['replay-manifest.yaml'] },
  'accept': { assets: ['run-plan.yaml', 'decision-record.md'] },
  'tdd': { references: ['rationalizations.md'] },
  'maintain-feature-map': { assets: ['feature-index.md', 'verified-feature-spec.md'] },
  'interop-tools': { assets: ['interop-tool.yaml'] },
  'platform-engineer': { role: 'You are a Platform Engineer.', userOnly: true },
  'audit-harness': { userOnly: true },
};

// Backticked hyphenated words in SKILL.md that are not skill names.
const notSkills = new Set(['solo-check', 'approval-status', 'long-running', 'timed-out', 'in-progress', 'disable-model-invocation', 'interop-invocation',
  'interop-permission', 'run-config', 'architecture-rules', 'measured-value', 'review-candidate', 'retired-mechanism', 'draft-only', 'follow-up', 'sync-issues', 'claude-settings',
  'objective-work', 'awaiting-human', 'human-judgment', 'agent-builds', 'access-request', 'human-decision', 'human-avoidable',
  'human-mechanical', 'environment-limitation', 'capability-request', 'friction-resolved', 'merge_to_integration', 'draft_refinement',
  'refinement-candidates', 'human-intent', 'human-defect-report', 'human-correction', 'human-experiment', 'next-id', 'open-packet', 'draft-mission',
  'refined-vision', 'decision-record', 'agent-commits', 'non-delegable', 'preference-recall', 'preference-application', 'judgment-generalization', 'insufficient-evidence']);

const ROLE_SECTIONS = ['Mission and responsibilities', 'Delegated authority', 'Outside your authority', 'Inputs and outputs',
  'Delegation and reporting', 'Escalation', 'Evidence and completion', 'Rationalizations and failure modes'];

const sources = { assets: 'templates', scripts: 'runtime', references: 'playbook' };
const errors = [];

// Repo-root paths become paths relative to the skill's references/ folder.
const localize = (text) =>
  text.replace(/\bplaybook\//g, '').replace(/\btemplates\//g, '../assets/').replace(/\bruntime\//g, '../scripts/');

const linkTargets = (text) => [...text.matchAll(/\]\(([^)\s]+)\)/g)]
  .map((m) => m[1])
  .filter((t) => !/^[a-z][a-z0-9+.-]*:/i.test(t) && !t.startsWith('#'))
  .map((t) => decodeURI(t.split('#')[0]));

const checkLinks = (text, fromDir, label) => {
  for (const t of linkTargets(text)) if (!existsSync(join(fromDir, t))) errors.push(`${label}: broken link ${t}`);
};

for (const f of ['package.json', '.claude-plugin/plugin.json']) {
  const v = JSON.parse(readFileSync(join(root, f), 'utf8')).version;
  if (v !== SOLO_VERSION) errors.push(`${f}: version ${v} differs from SOLO_VERSION ${SOLO_VERSION} in runtime/solo-lib.mjs`);
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (pkg.engines?.node !== `>=${MIN_NODE_MAJOR}`) errors.push(`package.json: engines.node must be ">=${MIN_NODE_MAJOR}" to match MIN_NODE_MAJOR in runtime/solo-lib.mjs`);
for (const f of [...Object.values(pkg.bin ?? {}), ...(pkg.files ?? [])]) {
  if (!existsSync(join(root, f))) errors.push(`package.json names missing file ${f}`);
}

// Templates must parse, so agents start from valid records.
for (const f of readdirSync(join(root, 'templates'))) {
  const text = readFileSync(join(root, 'templates', f), 'utf8');
  try {
    if (f.endsWith('.json')) JSON.parse(text);
    else if (f.endsWith('.yaml')) parseYaml(text, `templates/${f}`);
    else if (f.endsWith('.csv') && text.trim().split('\n').length !== 1) throw new Error('a CSV template holds only its header line');
  } catch (e) { errors.push(`templates/${f}: ${e.message}`); }
}

if (!isDeepStrictEqual(JSON.parse(readFileSync(join(root, 'templates/claude-settings.json'), 'utf8')), BASE_CLAUDE_SETTINGS)) {
  errors.push('templates/claude-settings.json differs from BASE_CLAUDE_SETTINGS in runtime/solo-lib.mjs');
}
for (const f of readdirSync(join(root, 'templates')).filter((n) => n.startsWith('issue-tracker-'))) {
  if (!readFileSync(join(root, 'templates', f), 'utf8').includes(`\nTemplate version: ${TRACKER_TEMPLATE_VERSION}\n`)) {
    errors.push(`templates/${f}: needs "Template version: ${TRACKER_TEMPLATE_VERSION}" to match TRACKER_TEMPLATE_VERSION in runtime/solo-lib.mjs`);
  }
}

// Paths that playbook documents name must exist in the repository.
for (const f of readdirSync(join(root, 'playbook'))) {
  const text = readFileSync(join(root, 'playbook', f), 'utf8');
  for (const [, p] of text.matchAll(/`((?:playbook|templates|runtime)\/[^`\s]+)`/g)) {
    if (!existsSync(join(root, p))) errors.push(`playbook/${f}: names missing file ${p}`);
  }
  checkLinks(text, join(root, 'playbook'), `playbook/${f}`);
}

const found = readdirSync(join(root, 'skills'), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);
for (const name of found) if (!skills[name]) errors.push(`skills/${name} is not listed in scripts/sync.mjs`);

for (const [name, extra] of Object.entries(skills)) {
  const dir = join(root, 'skills', name);

  for (const [kind, source] of Object.entries(sources)) {
    const files = [...new Set([...(common[kind] ?? []), ...(extra[kind] ?? [])])];
    const out = join(dir, kind);
    if (!check) {
      rmSync(out, { recursive: true, force: true });
      mkdirSync(out, { recursive: true });
    } else if (existsSync(out)) {
      for (const f of readdirSync(out)) if (!files.includes(f)) errors.push(`unexpected skills/${name}/${kind}/${f}`);
    }
    for (const file of files) {
      let text = readFileSync(join(root, source, file), 'utf8');
      if (kind === 'references') text = localize(text);
      const target = join(out, file);
      if (!check) writeFileSync(target, text);
      else if (!existsSync(target) || readFileSync(target, 'utf8') !== text) errors.push(`stale skills/${name}/${kind}/${file}`);
      if (kind === 'references') {
        checkLinks(text, out, `skills/${name}/references/${file}`);
        for (const [, p] of text.matchAll(/`(\.\.\/(?:assets|scripts)\/[^`\s]+)`/g)) {
          if (!existsSync(join(out, p))) errors.push(`skills/${name}/references/${file}: names missing file ${p}`);
        }
      }
    }
  }

  const body = readFileSync(join(dir, 'SKILL.md'), 'utf8').replace(/\r\n?/g, '\n');
  const fm = body.match(/^---\n([\s\S]*?)\n---\n/);
  let meta = null;
  if (!fm) errors.push(`skills/${name}: SKILL.md must start with a --- frontmatter block`);
  else {
    try { meta = parseYaml(fm[1], `skills/${name}/SKILL.md frontmatter`); } catch (e) { errors.push(e.message); }
  }
  if (meta) {
    if (meta.name !== name) errors.push(`skills/${name}: frontmatter name must match the folder`);
    if (typeof meta.description !== 'string' || !meta.description.trim()) errors.push(`skills/${name}: missing description`);
    const flag = meta['disable-model-invocation'] === true;
    if (extra.userOnly && !flag) errors.push(`skills/${name}: must set disable-model-invocation: true (user-invoked only)`);
    if (!extra.userOnly && flag) errors.push(`skills/${name}: sets disable-model-invocation but is listed as model-invocable`);
  }
  if (extra.role && fm) {
    const rest = body.slice(fm[0].length).replace(/^\n+/, '');
    if (!rest.startsWith(extra.role)) errors.push(`skills/${name}: the body must start, right after the frontmatter, with "${extra.role}"`);
    for (const s of ROLE_SECTIONS) if (!new RegExp(`^## ${s}$`, 'm').test(body)) errors.push(`skills/${name}: role skill lacks a "## ${s}" section`);
  }
  if (/\b(playbook|templates|runtime)\//.test(body)) errors.push(`skills/${name}: SKILL.md points outside its own folder`);
  checkLinks(body, dir, `skills/${name}`);
  for (const [, p] of body.matchAll(/`((?:references|assets|scripts)\/[^`\s]+)`/g)) {
    if (!existsSync(join(dir, p))) errors.push(`skills/${name}: names missing file ${p}`);
  }
  for (const [, cmd] of body.matchAll(/`\/([a-z][a-z0-9-]*)[^`]*`/g)) {
    if (!skills[cmd]) errors.push(`skills/${name}: names unknown skill /${cmd}`);
  }
  for (const [, word] of body.matchAll(/`([a-z][a-z0-9]*(?:-[a-z0-9]+)+)`/g)) {
    if (!skills[word] && !notSkills.has(word)) errors.push(`skills/${name}: \`${word}\` is not a skill in this library (add it to notSkills in scripts/sync.mjs if it is not meant to be one)`);
  }
}

const agentsDir = join(root, 'agents');
const agentNames = new Set(['cto', 'product-manager', 'product-analyst', 'qa-lead', 'tech-lead', 'developer', 'reviewer', 'qa-engineer', 'researcher']);
const foundAgents = existsSync(agentsDir) ? readdirSync(agentsDir).filter((f) => f.endsWith('.md')) : [];
for (const n of agentNames) if (!foundAgents.includes(`${n}.md`)) errors.push(`agents/${n}.md is missing; the organization's tree needs it`);
for (const f of foundAgents) {
  const name = f.replace(/\.md$/, '');
  if (!agentNames.has(name)) errors.push(`agents/${f} is not a role in the organization's tree`);
  const text = readFileSync(join(agentsDir, f), 'utf8').replace(/\r\n?/g, '\n');
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  let meta = null;
  if (!fm) { errors.push(`agents/${f}: must start with a --- frontmatter block`); continue; }
  try { meta = parseYaml(fm[1], `agents/${f} frontmatter`); } catch (e) { errors.push(e.message); continue; }
  if (meta?.name !== name) errors.push(`agents/${f}: frontmatter name must match the file name`);
  if (typeof meta?.description !== 'string' || !meta.description.trim()) errors.push(`agents/${f}: missing description`);
  for (const s of Array.isArray(meta?.skills) ? meta.skills : []) {
    if (!skills[s]) errors.push(`agents/${f}: preloads unknown skill ${s}`);
    else if (skills[s].userOnly) errors.push(`agents/${f}: preloads ${s}, which is user-invoked only, so Claude Code would skip it`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`${Object.keys(skills).length} skills ${check ? 'checked' : 'synced'}`);
