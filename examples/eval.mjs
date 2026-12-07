import { runAgent } from './agent.mjs';
import { createResponder, mockRespond } from './cli.mjs';

// 只给评估器看标准答案；模型只收到 question。
const cases = [
  { question: '请假找谁审批？', sources: ['leave-2026'] },
  { question: '报销要交哪些材料？', sources: ['expense-2026'] },
  { question: '请假和报销分别找谁？', sources: ['leave-2026', 'expense-2026'] },
  { question: '火星驻地有交通补贴吗？', sources: [] },
  { question: '休假申请找谁签字？', sources: ['leave-2026'] },
];

async function evaluate(mode) {
  let passed = 0;
  for (const { question, sources } of cases) {
    const respond = mode === '--mock' ? mockRespond : createResponder({
      apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL,
      signal: AbortSignal.timeout(60_000),
    });
    const startedAt = performance.now();
    const { status, text, trace } = await runAgent({ question, respond });
    const elapsedMs = Math.round(performance.now() - startedAt);
    const modelCalls = trace.filter(event => event.status);
    const searches = trace.filter(event => event.tool === 'search_docs' && event.ok);
    const retrieved = new Set(searches.flatMap(event => event.sourceIds));
    const cited = new Set(Array.from(text.matchAll(/\[([^\]\n]+)\]/g), match => match[1]));
    const checks = {
      answered: status === 'answered',
      searched: searches.length > 0,
      foundEvidence: sources.every(id => retrieved.has(id)),
      citedExpected: cited.size === sources.length && sources.every(id => cited.has(id)),
      citedRetrieved: [...cited].every(id => retrieved.has(id)),
    };
    const failed = Object.keys(checks).filter(key => !checks[key]);
    if (failed.length === 0) passed += 1;
    console.log(JSON.stringify({
      question, status, expected: sources, retrieved: [...retrieved], cited: [...cited],
      failed, text, elapsedMs, modelCalls: modelCalls.length,
      usageByTurn: modelCalls.map(event => event.usage),
    }));
  }
  console.log(`证据检查通过 ${passed}/${cases.length}（${mode.slice(2)}）`);
  if (passed !== cases.length) process.exitCode = 1;
}

const [mode = '--mock'] = process.argv.slice(2);
if (mode === '--mock' || mode === '--live') {
  evaluate(mode).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
} else {
  console.error('Usage: node examples/eval.mjs [--mock|--live]');
  process.exitCode = 1;
}
