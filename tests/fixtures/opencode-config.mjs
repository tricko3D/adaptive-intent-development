export const permission = {
  '*': 'deny',
  read: {
    '*': 'allow',
    '.agent-dev/ceo': 'deny',
    '.agent-dev/ceo/**': 'deny',
    '**/.agent-dev/ceo/**': 'deny',
    '.git': 'deny',
    '.git/**': 'deny',
    '**/.git': 'deny',
    '**/.git/**': 'deny',
  },
  edit: {
    '*': 'deny',
    '.agent-dev/decisions/D-*.md': 'ask',
    '.agent-dev/mission.md': 'ask',
    '.agent-dev/refined-vision.md': 'ask',
    '.agent-dev/backlog.yaml': 'ask',
    '.features/*/planned.md': 'ask',
    '.features/*/verification.md': 'ask',
    '.agent-dev/worktrees/*/**': 'ask',
    '.agent-dev/worktrees/*/.*': 'deny',
    '.agent-dev/worktrees/*/**/.*': 'deny',
    '**/AGENTS.md': 'deny',
    '**/CLAUDE.md': 'deny',
    '**/GEMINI.md': 'deny',
    '**/opencode.json': 'deny',
    '**/opencode.jsonc': 'deny',
  },
  task: { '*': 'deny', 'solo-*': 'allow' },
  skill: { '*': 'deny', 'solo-*': 'allow' },
  todowrite: 'allow',
  external_directory: 'deny',
  bash: 'deny',
};

const subagent = (tasks = {}) => ({
  mode: 'subagent',
  permission: { edit: 'deny', bash: 'deny', task: { '*': 'deny', ...tasks } },
});

export const agent = {
  'solo-cto': subagent({
    'solo-tech-lead': 'allow', 'solo-reviewer': 'allow', 'solo-qa-engineer': 'allow', 'solo-product-analyst': 'allow',
  }),
  'solo-product-manager': subagent({ 'solo-product-analyst': 'allow', 'solo-qa-lead': 'allow', 'solo-researcher': 'allow' }),
  'solo-tech-lead': subagent({ 'solo-developer': 'allow', 'solo-reviewer': 'allow', 'solo-qa-engineer': 'allow' }),
  'solo-product-analyst': subagent(),
  'solo-qa-lead': subagent(),
  'solo-developer': subagent(),
  'solo-reviewer': subagent(),
  'solo-qa-engineer': subagent(),
  'solo-researcher': subagent(),
};
