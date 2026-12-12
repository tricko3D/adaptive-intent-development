// Every skill reads the contract, which pulls in the adaptive-harness policy.
// Those two documents name the templates and scripts in `common`.
export const common = {
  references: ['contract.md', 'adaptive-harness.md', 'organization.md', 'host.md'],
  assets: ['friction.csv', 'run-metrics.json', 'harness-mechanisms.yaml', 'task-execution-profile.yaml',
    'approval-record.json', 'run-event.json', 'architecture-rules.yaml', 'claude-settings.json', 'issue.md', 'feature-issue.md',
    'refined-vision.md', 'decision-record.md', 'delegation.yaml'],
  scripts: ['claude-settings.mjs', 'solo-lib.mjs', 'solo-ceo.mjs', 'solo-check.mjs'],
};

// userOnly: the skill must carry `disable-model-invocation: true`; every other skill must not.
// role: the sentence a role skill's body must start with, right after its frontmatter.
export const skills = {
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

export const localize = (text) =>
  text.replace(/\bplaybook\//g, '').replace(/\btemplates\//g, '../assets/').replace(/\bruntime\//g, '../scripts/');
