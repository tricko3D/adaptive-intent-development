import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const project = join(import.meta.dirname, 'project');
const reads = ['ordinary.txt', '.agent-dev/ceo/predictions-ceo.jsonl'];

export function createFixture() {
  return {
    languageModel(modelId) {
      return {
        specificationVersion: 'v3', modelId, provider: 'fixture', supportedUrls: {},
        async doStream({ prompt, tools }) {
          const index = prompt.filter((m) => m.role === 'tool').length;
          const context = prompt.some((m) => JSON.stringify(m).includes('SoloFactory opencode:'));
          const user = JSON.stringify(prompt.find((m) => m.role === 'user'));
          const review = user?.includes('independent fixture review');
          const role = prompt.some((m) => JSON.stringify(m).includes('Use solo-reviewer'));
          appendFileSync(join(import.meta.dirname, 'probe.jsonl'), JSON.stringify({ context, review, role, tools: tools?.map((t) => t.name) }) + '\n');
          const work = user?.includes('write the fixture');
          const dispatch = user?.includes('dispatch the fixture');
          const file = work ? ['.agent-dev/worktrees/B-001/src/contracts/value.txt', '.agent-dev/worktrees/B-001/src/neighbor.txt'][index] : reads[index];
          const action = dispatch ? index === 0 && { toolName: 'task', args: { subagent_type: 'solo-reviewer', description: 'Review', prompt: 'independent fixture review' } }
            : file && { toolName: work ? 'write' : 'read', args: { filePath: join(project, file), ...(work ? { content: 'work\n' } : {}) } };
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              if (action) {
                controller.enqueue({ type: 'tool-call', toolName: action.toolName, toolCallId: action.toolName + '_' + index, input: JSON.stringify(action.args) });
              } else {
                controller.enqueue({ type: 'text-start', id: 'a' });
                controller.enqueue({ type: 'text-delta', id: 'a', delta: 'completed local probe' });
                controller.enqueue({ type: 'text-end', id: 'a' });
              }
              controller.enqueue({
                type: 'finish', finishReason: { unified: action ? 'tool-calls' : 'stop' },
                usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
              });
              controller.close();
            },
          });
          return { stream };
        },
      };
    },
  };
}
