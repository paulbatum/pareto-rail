#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BUDGET_ASSIGNMENT_PARAGRAPH, renderAssignment, renderDelegation } from './render-assignment.mjs';
import { manifestErrors, resultFromArtifacts, shouldUnblind } from './results.mjs';
import { ADAPTERS, buildStageArgs, assertSiblingSharedInputs, codexNetworkAccess, costBasisFor, dispositionFor, firstLevelOneHeading, interruptedRounds, loadRoundUsages, manifestNeedsRefresh, nextContinuationRound, reusableGateRecord, synthesizeDefinition, unpricedReasonFor, validateEntrantBaseline, validatePlan, validateRunDefinition } from './run.mjs';
import { assertMeasurable, collectSessionView, counterUnavailableReason, harnessCounters, harnessCountersForRounds, reconcileCost, reconciliationWarnings, summarizeCost } from './ccusage-cost.mjs';
import { summarizeAgyCost } from './tokscale-cost.mjs';
import { rateCardCost } from './rate-card.mjs';
import { createRecoverySnapshot, makePeriodicSnapshotter, restoreRecoverySnapshot, startPeriodicRecoverySnapshots } from './recovery-snapshot.mjs';
import { assertScrubbedBaseline, scrubbedBaselineViolations } from './baseline-policy.mjs';
import { extractUsage } from './prime-agent-cli.mjs';
import { catalogListsModel, extractUsage as extractPiUsage } from './pi-cli.mjs';
import { advertisedTierIds, selectServiceTier, rolloutServiceTiers, serviceTierArgs } from './codex-cli.mjs';
import { entrantSandboxEnabled, sandboxUnavailable, sandboxWarning } from './entrant-sandbox.mjs';
import { checkBenchmarkScope } from '../check-benchmark-scope.mjs';
import {
  BENCHMARK_SOURCE_ROOT,
  BUILT_IN_SOURCE_ROOT,
} from '../level-footprint.mjs';
import { createWorktree, derivePayload, sealEvaluatedCommit } from './admin.mjs';
import { deleteRun, pruneRun } from './manage-run.mjs';
import { compactionTruncation, emptyCompletion, sha256 } from './common.mjs';

const exec = promisify(execFile);

const hash = (character) => character.repeat(64);

assert.equal(unpricedReasonFor(['thinkingmachines/inkling:free']), null);
assert.equal(unpricedReasonFor(['stealth/ox-alpha']), null);
assert.equal(unpricedReasonFor(['stealth/union-alpha']), null);
const zeroCostSummary = (modelName) => ({ sessionCount: 1, totalTokens: 10, totalUsd: 0, models: [{ modelName, costUsd: 0 }] });
assert.throws(() => assertMeasurable(zeroCostSummary('moonshotai/kimi-k3')), /zero cost/);
assert.equal(costBasisFor(['stealth/union-alpha']), 'rate-card');
assert.equal(
  rateCardCost({ inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 }, 'stealth/union-alpha'),
  10.25,
);
assert.equal(costBasisFor(['stealth/ox-alpha']), 'rate-card');
assert.equal(costBasisFor(['thinkingmachines/inkling:free']), 'rate-card');
assert.equal(costBasisFor(['thinkingmachines/inkling']), 'metered');
assert.equal(costBasisFor(['gemini-3.6-flash'], { usesTokscale: true }), 'rate-card');
assert.equal(rateCardCost({ inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 }), 0.68);
assert.equal(costBasisFor(['meta/muse-spark-1.3-contributor']), 'rate-card');
assert.equal(unpricedReasonFor(['meta/muse-spark-1.3-contributor']), null);
assert.equal(
  rateCardCost({ inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000 }, 'meta/muse-spark-1.3-contributor'),
  5.65,
);

const rendered = renderAssignment('id={{LEVEL_ID}} title={{LEVEL_TITLE}} theme={{THEME}}', {
  levelId: 'cinder-a1b2',
  levelTitle: 'Cinder',
  theme: '# Cinder',
});
assert.equal(rendered, 'id=cinder-a1b2 title=Cinder theme=# Cinder');
assert.equal(
  renderAssignment('id={{LEVEL_ID}} title={{LEVEL_TITLE}} theme={{THEME}}', { levelId: 'cinder-a1b2', levelTitle: 'Cinder', theme: '# Cinder', budget: true }),
  `id=cinder-a1b2 title=Cinder theme=# Cinder\n\n${BUDGET_ASSIGNMENT_PARAGRAPH}`,
);
assert.throws(() => renderAssignment('{{LEVEL_ID}} {{UNKNOWN}} {{THEME}}', { levelId: 'x', levelTitle: 'X', theme: 'T' }), /Unknown template placeholder/);
assert.equal(
  renderAssignment('id={{LEVEL_ID}} dir=levels/{{LEVEL_ID}}/ title={{LEVEL_TITLE}} theme={{THEME}}', { levelId: 'cinder-a1b2', levelTitle: 'Cinder', theme: '# Cinder' }),
  'id=cinder-a1b2 dir=levels/cinder-a1b2/ title=Cinder theme=# Cinder',
);
assert.equal(
  renderAssignment('id={{LEVEL_ID}} title={{LEVEL_TITLE}} scaffold --title {{LEVEL_TITLE}} theme={{THEME}}', { levelId: 'cinder-a1b2', levelTitle: 'Cinder', theme: '# Cinder' }),
  'id=cinder-a1b2 title=Cinder scaffold --title Cinder theme=# Cinder',
);

const plan = {
  benchmarkVersion: 'v2',
  baselinePolicy: 'open',
  materialsCommit: 'c'.repeat(40),
  entrantBaseline: 'd'.repeat(40),
  runs: [{
    runId: 'run-a1b2c3d4', slotId: 'a1b2', levelId: 'cinder-a1b2', themeId: 'cinder', themePath: 'benchmark/themes/cinder.md',
    configurationId: 'codex-terra-high', recipePath: 'benchmark/recipes/codex-cli.md',
    stage: { adapter: 'codex-cli', model: 'gpt-5.6-terra', effort: 'high', timeoutSeconds: 10_800 },
  }],
};
assert.deepEqual(validatePlan(plan), []);
assert.deepEqual(validateRunDefinition({ ...plan, ...plan.runs[0], levelTitle: 'Cinder' }), []);
const overridePlan = structuredClone(plan);
overridePlan.runs[0].entrantBaseline = 'e'.repeat(40);
assert.deepEqual(validatePlan(overridePlan), []);
assert.deepEqual(validateRunDefinition({ ...overridePlan, ...overridePlan.runs[0], levelTitle: 'Cinder' }), []);
const badOverridePlan = structuredClone(overridePlan);
badOverridePlan.runs[0].entrantBaseline = 'not-a-commit';
assert.ok(validatePlan(badOverridePlan).some((error) => error.includes('plan.runs[0].entrantBaseline')));
assert.ok(validateRunDefinition({ ...badOverridePlan, ...badOverridePlan.runs[0], levelTitle: 'Cinder' }).some((error) => error.includes('run definition.entrantBaseline')));
const synthesisMaterialsCommit = (await exec('git', ['rev-parse', 'HEAD'], { cwd: process.cwd() })).stdout.trim();
const synthesisPlan = { ...plan, entrantBaseline: 'f'.repeat(40) };
const synthesisRow = {
  ...plan.runs[0],
  levelId: 'mass-driver-detailed-a1b2',
  themeId: 'mass-driver-detailed',
  themePath: 'benchmark/themes/mass-driver-detailed.md',
  recipePath: 'benchmark/recipes/codex-cli.md',
  entrantBaseline: 'e'.repeat(40),
};
const synthesizedOverride = await synthesizeDefinition(synthesisPlan, synthesisRow, synthesisMaterialsCommit);
assert.equal(synthesizedOverride.entrantBaseline, synthesisRow.entrantBaseline);
const synthesizedFallback = await synthesizeDefinition(synthesisPlan, { ...synthesisRow, entrantBaseline: undefined }, synthesisMaterialsCommit);
assert.equal(synthesizedFallback.entrantBaseline, synthesisPlan.entrantBaseline);
const actualV2Plan = JSON.parse(await fs.readFile(path.join(process.cwd(), 'benchmark/private/v2-plan.json'), 'utf8'));
assert.equal(actualV2Plan.baselinePolicy, 'open');
assert.deepEqual(validatePlan(actualV2Plan), []);
const missingBaselinePolicy = structuredClone(plan);
delete missingBaselinePolicy.baselinePolicy;
assert.ok(validatePlan(missingBaselinePolicy).some((error) => error.includes('baselinePolicy is required')));
const scrubbedPlan = structuredClone(plan);
scrubbedPlan.baselinePolicy = 'scrubbed';
assert.deepEqual(validatePlan(scrubbedPlan), []);
const invalidBaselinePolicy = structuredClone(plan);
invalidBaselinePolicy.baselinePolicy = 'sealed';
assert.ok(validatePlan(invalidBaselinePolicy).some((error) => error.includes('baselinePolicy must be "open" or "scrubbed"')));
assert.equal(codexNetworkAccess({ baselinePolicy: 'open', stage: {} }), true);
assert.equal(codexNetworkAccess({ baselinePolicy: 'scrubbed', stage: {} }), false);
assert.equal(codexNetworkAccess({ baselinePolicy: 'scrubbed', stage: { networkAccess: true } }), true);
// A harness that cannot be confined never claims a boundary: it is refused the sandbox, warned about
// at launch, and recorded as unavailable even on a scrubbed plan that would otherwise isolate it.
assert.equal(entrantSandboxEnabled({ baselinePolicy: 'scrubbed', stage: { adapter: 'prime-agent-cli' } }), false);
assert.equal(sandboxUnavailable({ stage: { adapter: 'prime-agent-cli' } }), true);
assert.match(sandboxWarning({ baselinePolicy: 'scrubbed', stage: { adapter: 'prime-agent-cli' } }), /Entrant sandbox unavailable for prime-agent-cli/);
assert.equal(sandboxWarning({ baselinePolicy: 'scrubbed', stage: { adapter: 'pi-cli' } }), null);
// Codex service tier (fast mode)
const tierPlan = (stage) => { const copy = structuredClone(plan); Object.assign(copy.runs[0].stage, stage); return copy; };
assert.deepEqual(validatePlan(tierPlan({ serviceTier: 'priority' })), []);
assert.ok(validatePlan(tierPlan({ serviceTier: '' })).some((error) => error.includes('serviceTier')));
assert.ok(validatePlan(tierPlan({ serviceTier: 5 })).some((error) => error.includes('serviceTier')));
assert.ok(validatePlan(tierPlan({ adapter: 'claude-cli', serviceTier: 'priority' })).some((error) => error.includes('only supported by the codex-cli adapter')));
const tierArgs = (stage) => buildStageArgs({ adapter: ADAPTERS['codex-cli'], definition: { baselinePolicy: 'open', stage: { adapter: 'codex-cli', model: 'm', effort: 'high', timeoutSeconds: 1, ...stage } }, worktree: { worktree: '/w' }, inputs: { renderedPath: '/p' }, stageDirectory: '/o' });
assert.ok(tierArgs({ serviceTier: 'priority' }).join(' ').includes('--service-tier priority'));
assert.ok(!tierArgs({}).includes('--service-tier'));
assert.equal(selectServiceTier('m', undefined, ['priority']), undefined);
assert.equal(selectServiceTier('m', 'priority', ['priority']), 'priority');
assert.throws(() => selectServiceTier('m', 'bogus', ['priority']), /does not advertise service tier bogus/);
assert.deepEqual(serviceTierArgs(undefined), []);
assert.deepEqual(serviceTierArgs('priority'), ['-c', 'service_tier="priority"']);
assert.deepEqual(advertisedTierIds({ service_tiers: [{ id: 'priority', name: 'Fast' }] }), ['priority']);
assert.deepEqual(advertisedTierIds({}), []);
assert.deepEqual(rolloutServiceTiers('{"type":"session_meta","payload":{}}\n{"type":"turn_context","payload":{}}\n{"type":"event_msg","payload":{"type":"thread_settings_applied","thread_settings":{"service_tier":"priority"}}}\nnot json "thread_settings_applied"\n'), ['priority']);
assert.deepEqual(rolloutServiceTiers('{"type":"event_msg","payload":{"type":"thread_settings_applied","thread_settings":{}}}\n'), [null]);
assert.deepEqual(rolloutServiceTiers(''), []);
assert.deepEqual(dispositionFor({ kind: 'benchmark', passing: false, payload: { payloadCommit: 'a'.repeat(40) } }), { status: 'unadjudicated', reasonCode: 'required-gate-failed' });
assert.deepEqual(dispositionFor({ kind: 'rehearsal', passing: true, payload: { payloadCommit: 'a'.repeat(40) } }), { status: 'rehearsal' });
const duplicateSlotPlan = structuredClone(plan);
duplicateSlotPlan.runs.push({ ...plan.runs[0], runId: 'run-b2c3d4e5' });
assert.ok(validatePlan(duplicateSlotPlan).some((error) => error.includes('slotId duplicates')));
const badLevelPlan = structuredClone(plan);
badLevelPlan.runs[0].levelId = 'wrong-level';
assert.ok(validatePlan(badLevelPlan).some((error) => error.includes('levelId must equal')));
const invalidBudgetPlan = structuredClone(plan);
invalidBudgetPlan.runs[0].stage.budget = { usd: Number.POSITIVE_INFINITY };
assert.ok(validatePlan(invalidBudgetPlan).some((error) => error.includes('budget.usd')));
const delegationPlan = structuredClone(plan);
delegationPlan.runs[0].delegation = { promptPath: 'benchmark/prompts/flexible-delegation.md', delegateModel: 'gpt-5.6-terra', delegateEffort: 'low' };
assert.deepEqual(validatePlan(delegationPlan), []);
const badDelegation = structuredClone(delegationPlan);
badDelegation.runs[0].delegation.delegateEffort = 'invalid';
assert.ok(validatePlan(badDelegation).some((error) => error.includes('delegation.delegateEffort')));

const continuationArtifacts = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-continuation-artifacts-'));
try {
  const stageDirectory = path.join(continuationArtifacts, 'stages/solo/pi');
  await fs.mkdir(stageDirectory, { recursive: true });
  await fs.writeFile(path.join(stageDirectory, 'events.jsonl'), '{}\n');
  assert.equal(await nextContinuationRound(stageDirectory), 1);
  await fs.writeFile(path.join(stageDirectory, 'events-resume-1.jsonl'), '{}\n');
  await fs.writeFile(path.join(stageDirectory, 'events-resume-2.jsonl'), '{}\n');
  assert.equal(await nextContinuationRound(stageDirectory), 3);

  await fs.writeFile(path.join(stageDirectory, 'raw-usage.json'), JSON.stringify({ round: 0 }));
  await fs.writeFile(path.join(stageDirectory, 'raw-usage-resume-1.json'), JSON.stringify({ round: 1 }));
  await fs.writeFile(path.join(stageDirectory, 'raw-usage-resume-2.json'), JSON.stringify({ round: 2 }));
  const usages = await loadRoundUsages(continuationArtifacts, { stageDir: 'stages/solo/pi' });
  assert.deepEqual(usages.map((usage) => usage.round), [0, 1, 2], 'round usage discovery does not depend on budget.json');

  // A round that dies before the harness reports usage leaves a gap. The rounds that did record
  // must survive it — dropping them would under-report the stage and lose its session identity.
  await fs.rm(path.join(stageDirectory, 'raw-usage.json'));
  await fs.rm(path.join(stageDirectory, 'raw-usage-resume-2.json'));
  await fs.writeFile(path.join(stageDirectory, 'raw-usage-resume-3.json'), JSON.stringify({ round: 3 }));
  const gapped = await loadRoundUsages(continuationArtifacts, { stageDir: 'stages/solo/pi' });
  assert.deepEqual(gapped.map((usage) => usage.round), [1, 3], 'round usage discovery survives rounds that recorded nothing');
} finally {
  await fs.rm(continuationArtifacts, { recursive: true, force: true });
}

// A stage killed mid-round records no command for it, leaving a gap below the highest recorded round.
// The stage still ran during that gap, so the manifest states the round and the times the session
// reported while it ran.
{
  const recorded = [{ round: 1, startedAt: '2026-01-01T02:00:00.000Z', finishedAt: '2026-01-01T02:30:00.000Z' }];
  const rollout = ['2026-01-01T00:05:00.000Z', '2026-01-01T00:50:00.000Z', '2026-01-01T02:10:00.000Z'];
  assert.deepEqual(interruptedRounds(recorded, rollout), [{
    round: 0,
    startedAt: '2026-01-01T00:05:00.000Z',
    lastObservedAt: '2026-01-01T00:50:00.000Z',
    evidence: 'stage rollout timestamps; the round recorded no completion',
  }], 'the interrupted round takes the session timestamps that precede the round which resumed it');

  assert.deepEqual(interruptedRounds(recorded, []), [{
    round: 0,
    evidence: 'the round recorded neither a completion nor rollout timestamps',
  }], 'a round the rollout says nothing about is still recorded as having run');

  const complete = [{ round: 0, startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T01:00:00.000Z' }];
  assert.deepEqual(interruptedRounds(complete, rollout), [], 'a stage whose rounds all recorded a command has no gap');
}

await assertContinuationOptionGuards();

async function assertContinuationOptionGuards() {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-continuation-guards-'));
  const runner = path.join(process.cwd(), 'scripts/benchmark/run.mjs');
  const piAdapter = path.join(process.cwd(), 'scripts/benchmark/pi-cli.mjs');
  const claudeAdapter = path.join(process.cwd(), 'scripts/benchmark/claude-cli.mjs');
  const primeAgentAdapter = path.join(process.cwd(), 'scripts/benchmark/prime-agent-cli.mjs');
  try {
    await assert.rejects(
      () => exec(process.execPath, [runner, '--plan', 'plan.json', '--run', 'run-a1b2c3d4', '--continue-stage', 'true'], { cwd: process.cwd() }),
      /--continue-stage is only valid with --resume/,
    );
    await assert.rejects(
      () => exec(process.execPath, [runner, '--resume', path.join(temporary, 'run-any'), '--continue-stage', 'true', '--accept-stage-output', 'true'], { cwd: process.cwd() }),
      /cannot be combined with --accept-stage-output/,
    );

    const nonPiRun = path.join(temporary, 'run-nonpi');
    await fs.mkdir(nonPiRun, { recursive: true });
    await fs.writeFile(path.join(nonPiRun, 'run-definition.json'), `${JSON.stringify({
      benchmarkVersion: 'v2',
      materialsCommit: 'a'.repeat(40),
      entrantBaseline: 'b'.repeat(40),
      runId: 'run-nonpi',
      slotId: 'a1b2',
      levelId: 'cinder-a1b2',
      themeId: 'cinder',
      themePath: 'benchmark/themes/cinder.md',
      configurationId: 'codex-terra-high',
      recipePath: 'benchmark/recipes/codex-cli.md',
      levelTitle: 'Cinder',
      stage: { adapter: 'codex-cli', model: 'model', effort: 'high', timeoutSeconds: 1 },
    }, null, 2)}\n`);
    await assert.rejects(
      () => exec(process.execPath, [runner, '--resume', nonPiRun, '--continue-stage', 'true'], { cwd: process.cwd() }),
      /--continue-stage is only valid for these stages: claude-cli, pi-cli, prime-agent-cli/,
    );

    for (const adapter of [piAdapter, claudeAdapter, primeAgentAdapter]) {
      await assert.rejects(
        () => exec(process.execPath, [adapter, '--resume-round', '1', '--budget-usd', '2'], { cwd: process.cwd() }),
        /--resume-round cannot be combined with --budget-usd/,
      );
    }

    // The Prime Agent adapter implements no entrant sandbox, so a request for one is refused rather
    // than silently ignored; the runner always passes false.
    await assert.rejects(
      () => exec(process.execPath, [
        primeAgentAdapter,
        '--worktree', process.cwd(),
        '--prompt', path.join(temporary, 'prompt.md'),
        '--out', path.join(temporary, 'prime-agent-stage'),
        '--model', 'fake-model',
        '--effort', 'low',
        '--sandbox', 'true',
      ], { cwd: process.cwd() }),
      /--sandbox true is not supported/,
    );

    const fakePi = path.join(temporary, 'fake-pi.mjs');
    await fs.writeFile(fakePi, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes('--version')) console.log('fake-pi 1');
else if (args.includes('--list-models')) console.log('fake-model');
else console.log(JSON.stringify({ type: 'session', id: 'fake-session' }));
`);
    await fs.chmod(fakePi, 0o755);
    const promptPath = path.join(temporary, 'prompt.md');
    await fs.writeFile(promptPath, 'assignment\n');
    const stageOutput = path.join(temporary, 'stage');
    await fs.mkdir(stageOutput, { recursive: true });
    await fs.writeFile(path.join(stageOutput, 'events.jsonl'), `${JSON.stringify({ type: 'session', id: 'fake-session' })}\n`);
    await fs.writeFile(path.join(stageOutput, 'events-resume-1.jsonl'), '{}\n');
    await assert.rejects(
      () => exec(process.execPath, [
        piAdapter,
        '--worktree', process.cwd(),
        '--prompt', promptPath,
        '--out', stageOutput,
        '--model', 'fake-model',
        '--effort', 'low',
        '--timeout-seconds', '1',
        '--resume-round', '1',
        '--pi-bin', fakePi,
      ], { cwd: process.cwd() }),
      /pi resume round 1 artifact events-resume-1\.jsonl already exists/,
    );

    // A Claude stage resumes by re-entering the session its interrupted round used, so the round's
    // artifacts must be clear and the session identity must come from either result.json or, when the
    // round was killed before writing that record, the session persisted in the harness home.
    const claudeStage = path.join(temporary, 'claude-stage');
    await fs.mkdir(claudeStage, { recursive: true });
    const claudeArgsFor = (stageDirectory) => [
      claudeAdapter,
      '--worktree', process.cwd(),
      '--prompt', promptPath,
      '--out', stageDirectory,
      '--model', 'fake-model',
      '--effort', 'low',
      '--timeout-seconds', '1',
      '--resume-round', '1',
    ];
    const claudeArgs = claudeArgsFor(claudeStage);
    const withoutHarnessHome = { ...process.env };
    delete withoutHarnessHome.CLAUDE_CONFIG_DIR;
    await fs.writeFile(path.join(claudeStage, 'events-resume-1.jsonl'), '{}\n');
    await assert.rejects(
      () => exec(process.execPath, claudeArgs, { cwd: process.cwd(), env: withoutHarnessHome }),
      /Claude resume round 1 artifact events-resume-1\.jsonl already exists/,
    );
    await fs.rm(path.join(claudeStage, 'events-resume-1.jsonl'));
    await assert.rejects(
      () => exec(process.execPath, claudeArgs, { cwd: process.cwd(), env: withoutHarnessHome }),
      /CLAUDE_CONFIG_DIR names no harness home/,
    );

    // A killed round writes no result.json. The session it ran survives in the harness home, and only
    // that session's transcript opens with this stage's assignment, so the adapter resumes it by name.
    const harnessHome = path.join(temporary, 'harness-home');
    const sessions = path.join(harnessHome, 'projects', '-tmp-entrant');
    await fs.mkdir(sessions, { recursive: true });
    const withHarnessHome = { ...process.env, CLAUDE_CONFIG_DIR: harnessHome };
    const emptyHomeStage = path.join(temporary, 'claude-stage-empty-home');
    await fs.mkdir(emptyHomeStage, { recursive: true });
    await assert.rejects(
      () => exec(process.execPath, claudeArgsFor(emptyHomeStage), { cwd: process.cwd(), env: withHarnessHome }),
      /left no session to resume/,
    );

    const interruptedSession = '11111111-2222-3333-4444-555555555555';
    const transcriptLine = (sessionId) => `${JSON.stringify({ type: 'queue-operation', sessionId, content: 'assignment\n' })}\n`;
    await fs.writeFile(path.join(sessions, `${interruptedSession}.jsonl`), transcriptLine(interruptedSession));
    // A delegated subagent thread lands in the same home but never carries the assignment, so it must
    // not compete with the stage's own session.
    await fs.writeFile(path.join(sessions, '99999999-8888-7777-6666-555555555555.jsonl'), transcriptLine('99999999-8888-7777-6666-555555555555').replace('assignment', 'delegated work'));
    const fakeClaude = path.join(temporary, 'fake-claude.mjs');
    await fs.writeFile(fakeClaude, `#!/usr/bin/env node
if (process.argv.includes('--version')) console.log('fake-claude 1');
`);
    await fs.chmod(fakeClaude, 0o755);
    const discoveredStage = path.join(temporary, 'claude-stage-discovered');
    await fs.mkdir(discoveredStage, { recursive: true });
    await assert.rejects(
      () => exec(process.execPath, [...claudeArgsFor(discoveredStage), '--claude-bin', fakeClaude], { cwd: process.cwd(), env: withHarnessHome }),
      /did not report a terminal result event/,
      'the fake harness produces no result event; the recorded command still shows which session was resumed',
    );
    const resumedCommand = JSON.parse(await fs.readFile(path.join(discoveredStage, 'command-resume-1.json'), 'utf8'));
    assert.ok(
      resumedCommand.arguments.includes('--resume') && resumedCommand.arguments.includes(interruptedSession),
      'the resumed round re-enters the session the interrupted round left in the harness home',
    );

    // Two sessions recording the same assignment leave no basis to choose between them.
    await fs.writeFile(path.join(sessions, '22222222-2222-3333-4444-555555555555.jsonl'), transcriptLine('22222222-2222-3333-4444-555555555555'));
    const ambiguousStage = path.join(temporary, 'claude-stage-ambiguous');
    await fs.mkdir(ambiguousStage, { recursive: true });
    await assert.rejects(
      () => exec(process.execPath, claudeArgsFor(ambiguousStage), { cwd: process.cwd(), env: withHarnessHome }),
      /Decide which one to resume/,
    );

    // A recorded result takes precedence over discovery, and must name the session it resumes.
    await fs.writeFile(path.join(claudeStage, 'result.json'), '{"result":"failed"}\n');
    await assert.rejects(
      () => exec(process.execPath, claudeArgs, { cwd: process.cwd(), env: withHarnessHome }),
      /did not report a session identifier/,
    );
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

assert.equal(firstLevelOneHeading('before\n# Derived Title  \n## detail'), 'Derived Title');
assert.equal(firstLevelOneHeading('no heading here'), undefined);
const renderingRuns = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-rendering-runs-'));
try {
  const sibling = path.join(renderingRuns, 'run-sibling');
  await fs.mkdir(sibling, { recursive: true });
  await fs.writeFile(path.join(sibling, 'run-definition.json'), JSON.stringify({ benchmarkVersion: 'v2', themeId: 'cinder', runId: 'run-sibling', entrantBaseline: 'c'.repeat(40) }));
  await fs.writeFile(path.join(sibling, 'rendered-assignment.md'), 'shared base');
  const sharedInputs = { templateSha256: sha256('template'), themeSha256: sha256('theme') };
  // Divergent theme text is a misrendered assignment and must be caught before an expensive launch.
  await fs.writeFile(path.join(sibling, 'rendered-assignment.json'), JSON.stringify({ template: { sha256: sha256('template') }, theme: { sha256: sha256('other theme') } }));
  await assert.rejects(
    () => assertSiblingSharedInputs({ benchmarkVersion: 'v2', themeId: 'cinder' }, path.join(renderingRuns, 'run-current'), sharedInputs),
    /Theme text differs from sibling/,
  );
  // A divergent template is likewise a setup error worth catching cheaply.
  await fs.writeFile(path.join(sibling, 'rendered-assignment.json'), JSON.stringify({ template: { sha256: sha256('other template') }, theme: { sha256: sha256('theme') } }));
  await assert.rejects(
    () => assertSiblingSharedInputs({ benchmarkVersion: 'v2', themeId: 'cinder' }, path.join(renderingRuns, 'run-current'), sharedInputs),
    /Assignment template differs from sibling/,
  );
  // Matching shared inputs pass even when sibling rows use different entrant baselines; the baseline is not a prompt input.
  await fs.writeFile(path.join(sibling, 'rendered-assignment.json'), JSON.stringify({ template: { sha256: sha256('template') }, theme: { sha256: sha256('theme') } }));
  await assert.doesNotReject(() => assertSiblingSharedInputs({ benchmarkVersion: 'v2', themeId: 'cinder', entrantBaseline: 'd'.repeat(40) }, path.join(renderingRuns, 'run-current'), sharedInputs));
} finally {
  await fs.rm(renderingRuns, { recursive: true, force: true });
}

const delegationAddendum = renderDelegation('Delegate to `{{DELEGATE_MODEL}}` at `{{DELEGATE_EFFORT}}`; report to {{DELEGATE_MODEL}}.', {
  delegateModel: 'opus',
  delegateEffort: 'low',
});
assert.equal(delegationAddendum, 'Delegate to `opus` at `low`; report to opus.');
assert.throws(() => renderDelegation('Delegate to {{DELEGATE_MODEL}}.', { delegateModel: 'opus', delegateEffort: 'low' }), /missing the \{\{DELEGATE_EFFORT\}\}/);
assert.throws(() => renderDelegation('{{DELEGATE_MODEL}} {{DELEGATE_EFFORT}} {{OTHER}}', { delegateModel: 'opus', delegateEffort: 'low' }), /Unknown delegation placeholder/);

// ccusage claude report: per-model cost available (parent Fable + delegated Opus).
const claudeReport = {
  sessions: [{
    sessionId: 's1',
    totalCost: 0.39,
    modelBreakdowns: [
      { modelName: 'claude-fable-5', cost: 0.334, inputTokens: 2775, outputTokens: 222, cacheReadTokens: 1000, cacheCreationTokens: 40 },
      { modelName: 'claude-opus-4-8', cost: 0.056, inputTokens: 2263, outputTokens: 29, cacheReadTokens: 500, cacheCreationTokens: 10 },
    ],
  }],
  totals: { totalCost: 0.39, inputTokens: 5038, outputTokens: 251, cacheReadTokens: 1500, cacheCreationTokens: 50, totalTokens: 6839 },
};
const claudeCost = summarizeCost('claude-cli', claudeReport);
assert.equal(claudeCost.perModelCostAvailable, true);
assert.equal(claudeCost.totalUsd, 0.39);
assert.equal(claudeCost.models.length, 2);
assert.equal(claudeCost.models.find((m) => m.modelName === 'claude-opus-4-8').costUsd, 0.056);
assert.equal(claudeCost.models.find((m) => m.modelName === 'claude-fable-5').cacheWriteTokens, 40);

// ccusage codex report: per-model tokens only (no cost), so cost lives in the run total.
const codexReport = {
  sessions: [{
    sessionId: 's2',
    costUSD: 0.025,
    models: {
      'gpt-5.6-sol': { inputTokens: 8000, outputTokens: 14, cacheReadTokens: 10000, cacheCreationTokens: 0, reasoningOutputTokens: 5 },
      'gpt-5.6-terra': { inputTokens: 5282, outputTokens: 33, cacheReadTokens: 23040, cacheCreationTokens: 0, reasoningOutputTokens: 0 },
    },
  }],
  totals: { costUSD: 0.025, inputTokens: 13282, outputTokens: 47, cacheReadTokens: 33040, cacheCreationTokens: 0, reasoningOutputTokens: 5, totalTokens: 46416 },
};
const codexCost = summarizeCost('codex-cli', codexReport);
assert.equal(codexCost.perModelCostAvailable, false);
assert.equal(codexCost.totalUsd, 0.025);
assert.equal(codexCost.models.length, 2);
assert.equal(codexCost.models.every((m) => m.costUsd === null), true);
assert.equal(codexCost.totals.reasoningTokens, 5);
assert.throws(() => summarizeCost('claude-cli', { sessions: [], totals: {} }), /totals\.totalCost was not a number/);

// ccusage pi report: Claude-shaped per-model breakdown, but ccusage labels every model `[pi] <id>`
// for display. That prefix is stripped so a manifest records the model's own id. Shape taken from a
// real `ccusage pi session --json`.
const piReport = {
  sessions: [{
    sessionId: 's3',
    totalCost: 0.009118,
    modelBreakdowns: [
      { modelName: '[pi] gpt-5.6-luna', cost: 0.009118, inputTokens: 8406, outputTokens: 76, cacheReadTokens: 2560, cacheCreationTokens: 0 },
    ],
    totalTokens: 11042,
  }],
  totals: { totalCost: 0.009118, inputTokens: 8406, outputTokens: 76, cacheReadTokens: 2560, cacheCreationTokens: 0, totalTokens: 11042 },
};
const prefixReport = (modelName) => ({
  sessions: [{ sessionId: 's4', totalCost: 1, modelBreakdowns: [{ modelName, cost: 1, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0 }] }],
  totals: { totalCost: 1, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0, totalTokens: 2 },
});
const piCost = summarizeCost('pi-cli', piReport);
assert.equal(piCost.view, 'pi');
assert.equal(piCost.perModelCostAvailable, true);
assert.equal(piCost.totalUsd, 0.009118);
assert.equal(piCost.models.length, 1);
assert.equal(piCost.models[0].modelName, 'gpt-5.6-luna');
assert.equal(piCost.models[0].costUsd, 0.009118);
assert.equal(piCost.models[0].cacheReadTokens, 2560);
// A model id that merely contains the label text keeps it; only the leading prefix is a ccusage
// artifact. The Claude and Codex views declare no prefix, so their names pass through untouched.
assert.equal(summarizeCost('pi-cli', prefixReport('vendor/[pi] odd')).models[0].modelName, 'vendor/[pi] odd');
assert.equal(claudeCost.models.some((m) => m.modelName.startsWith('[')), false);

// A headless pi or Prime Agent session ends at its first threshold compaction (filed upstream),
// leaving a half-finished entrant behind a zero exit code. Both endings are detected so the stage
// fails and the controller's same-session continuation is available instead of the truncation being
// sealed.
const assistantEnd = (message) => ({ type: 'message_end', message: { role: 'assistant', ...message } });
assert.match(compactionTruncation([
  assistantEnd({ stopReason: 'toolUse' }),
  { type: 'agent_end' },
  { type: 'compaction_start', reason: 'threshold' },
  { type: 'compaction_end', reason: 'threshold' },
]), /ended at a threshold compaction/);
assert.match(compactionTruncation([
  { type: 'agent_end' },
  assistantEnd({ stopReason: 'aborted', errorMessage: 'Request was aborted' }),
]), /aborted: Request was aborted/);
// Compaction the session recovered from and worked past is not a truncation.
assert.equal(compactionTruncation([
  { type: 'compaction_start', reason: 'threshold' },
  { type: 'compaction_end', reason: 'threshold' },
  { type: 'turn_start' },
  assistantEnd({ stopReason: 'stop' }),
  { type: 'agent_end' },
]), null);
assert.equal(compactionTruncation([assistantEnd({ stopReason: 'stop' }), { type: 'agent_end' }]), null);

// The continuation loop stops when a resumed round does no tool work, so a compaction that caught an
// entrant with nothing left to do costs one round rather than the whole backstop.
const eventLog = (events) => events.map((event) => JSON.stringify(event)).join('\n');
const usageEvent = (toolCalls) => eventLog([
  { type: 'session', id: 'session-1' },
  ...Array.from({ length: toolCalls }, () => ({ type: 'tool_execution_start', toolName: 'ipython' })),
  assistantEnd({ stopReason: 'stop', content: [{ type: 'text', text: 'Done.' }], usage: { input: 1, output: 1 }, model: 'gpt-5.6-luna' }),
  { type: 'agent_end' },
]);
assert.equal(extractUsage(usageEvent(3), 'gpt-5.6-luna').toolCalls, 3);
assert.equal(extractUsage(usageEvent(0), 'gpt-5.6-luna').toolCalls, 0);
assert.equal(extractUsage(usageEvent(0), 'gpt-5.6-luna').truncation, undefined);

// pi shares the print-mode idle wait behind that stop, so its adapter reports the same two fields and
// runs the same continuation loop. The truncation case is the shape a real kimi run ended on: the
// provider cut the assistant message off on a length stop, pi ended the agent loop, compacted, and
// settled — an exit code of zero over an entrant that never finished.
const piUsageEvent = (trailing, { stopReason = 'length' } = {}) => eventLog([
  { type: 'session', id: 'session-1' },
  { type: 'tool_execution_start', toolName: 'bash' },
  assistantEnd({ stopReason, content: [{ type: 'text', text: '' }], usage: { input: 1, output: 1 }, model: 'k3' }),
  { type: 'agent_end' },
  ...trailing,
]);
assert.equal(extractPiUsage(piUsageEvent([], { stopReason: 'stop' }), 'k3').truncation, undefined);
assert.equal(extractPiUsage(piUsageEvent([], { stopReason: 'stop' }), 'k3').toolCalls, 1);
assert.match(extractPiUsage(piUsageEvent([
  { type: 'compaction_start', reason: 'threshold' },
  { type: 'compaction_end', reason: 'threshold' },
  { type: 'agent_settled' },
]), 'k3').truncation, /ended at a threshold compaction/);

// The model declaration is written only for a model pi's catalog does not name. Matching the model
// column and nothing else keeps a longer id that merely contains a shorter one from passing for it.
const catalogText = [
  'provider      model                     context  max-out  thinking  images',
  'openrouter    meta/muse-spark-1.2       1.0M     943.7K   yes       yes',
  'openrouter    moonshotai/kimi-k3        1.0M     131.1K   yes       yes',
].join('\n');
assert.equal(catalogListsModel(catalogText, 'meta/muse-spark-1.2'), true);
assert.equal(catalogListsModel(catalogText, 'meta/muse-spark-1.3-contributor'), false);
assert.equal(catalogListsModel(catalogText, 'meta/muse-spark-1.2-contributor'), false);
assert.equal(catalogListsModel(catalogText, 'openrouter'), false, 'the provider column is not the model column');

// A length stop that pi did not follow with a compaction is a dead stage: the turn spent its whole
// output allowance, made no tool call, and pi ended the agent loop over an unfinished worktree. It is
// failed rather than resumed, so an output allowance that is wrong for the model is visible.
assert.throws(() => extractPiUsage(piUsageEvent([]), 'k3'), /truncated turn/);
assert.doesNotThrow(
  () => extractPiUsage(eventLog([
    { type: 'session', id: 'session-1' },
    { type: 'tool_execution_start', toolName: 'bash' },
    assistantEnd({ stopReason: 'length', content: [{ type: 'toolCall', name: 'bash' }], usage: { input: 1, output: 1 }, model: 'k3' }),
    { type: 'agent_end' },
  ]), 'k3'),
  'a truncated turn that still called a tool leaves pi work to continue',
);

// A turn ending with a content-free, zero-usage assistant message is the empty completion the adapter
// resumes through. The fixture holds the closing events of the run that hit it, verbatim.
const emptyCompletionEvents = await fs.readFile(path.join(process.cwd(), 'scripts/benchmark/fixtures/pi-empty-completion.jsonl'), 'utf8');
const emptyCompletionUsage = extractPiUsage(emptyCompletionEvents, 'stealth/ox-alpha');
assert.equal(emptyCompletionUsage.emptyCompletion?.responseId, 'gen-1787350197-sGCamnggljRfrVPn8P1J');
assert.equal(emptyCompletionUsage.finalMessage, '', 'an empty completion leaves no final message');
// The neighbouring shapes must not be swept up with it.
assert.equal(extractPiUsage(piUsageEvent([], { stopReason: 'stop' }), 'k3').emptyCompletion, undefined, 'a turn that produced text is not an empty completion');
assert.equal(emptyCompletion({ stopReason: 'stop', content: [], usage: { input: 100, output: 0 } }), null, 'a billed turn is not an empty completion');
assert.equal(emptyCompletion({ stopReason: 'toolUse', content: [], usage: { input: 0, output: 0 } }), null, 'a tool-use turn is not an empty completion');
assert.equal(emptyCompletion({ stopReason: 'error', content: [], usage: { input: 0, output: 0 } }), null, 'a provider error is handled as a dead stage, not a retry');

// Prime Agent persists in pi's session format and is priced through the same view, prefix and all.
const primeAgentCost = summarizeCost('prime-agent-cli', piReport);
assert.equal(primeAgentCost.view, 'pi');
assert.equal(primeAgentCost.models[0].modelName, 'gpt-5.6-luna');
// Its own counter covers the parent session only, so a delegated run has nothing to cross-check
// against and reconciliation says so rather than flagging the extra subagent spend as a discrepancy.
assert.equal(harnessCountersForRounds('prime-agent-cli', [{ normalized: { vendorFields: { modelUsage: { 'gpt-5.6-luna': { outputTokens: 76 } } } } }]), null);
const parentOnly = reconcileCost(primeAgentCost, null, { reason: counterUnavailableReason('prime-agent-cli') });
assert.equal(parentOnly.reconciliation.status, 'unavailable');
assert.match(parentOnly.reconciliation.reason, /only the parent session/);

// Delegated subagents are sessions of their own, stored outside the sessions directory the ccusage
// view reads, so every transcript in the home is collected into one directory before measuring.
const primeAgentHome = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-prime-agent-home-'));
try {
  await fs.mkdir(path.join(primeAgentHome, 'sessions'), { recursive: true });
  await fs.mkdir(path.join(primeAgentHome, 'session-artifacts/parent/sub-1'), { recursive: true });
  await fs.mkdir(path.join(primeAgentHome, 'logs'), { recursive: true });
  await fs.writeFile(path.join(primeAgentHome, 'sessions/parent.jsonl'), '{}\n');
  await fs.writeFile(path.join(primeAgentHome, 'session-artifacts/parent/sub-1/child.jsonl'), '{}\n');
  await fs.writeFile(path.join(primeAgentHome, 'session-artifacts/parent/rlm-subagents.jsonl'), '{}\n');
  await fs.writeFile(path.join(primeAgentHome, 'logs/agent.jsonl'), '{}\n');
  const view = await collectSessionView(primeAgentHome, path.join(primeAgentHome, 'cost-view'));
  const collected = (await fs.readdir(view)).sort();
  assert.equal(collected.length, 2, 'the parent and each subagent transcript are collected');
  assert.ok(collected.some((name) => name.includes('child.jsonl')));
  assert.ok(!collected.some((name) => name.includes('rlm-subagents') || name.includes('agent.jsonl')), 'the spawn registry and harness logs are not transcripts');
  // Rebuilding is idempotent, so repeated polling during a run never double-counts.
  await collectSessionView(primeAgentHome, path.join(primeAgentHome, 'cost-view'));
  assert.deepEqual((await fs.readdir(view)).sort(), collected);
} finally {
  await fs.rm(primeAgentHome, { recursive: true, force: true });
}

// tokscale prices the Antigravity CLI, which ccusage cannot see. Its report groups by client, so the
// summary keeps only the local-SQLite `antigravity-cli` rows: the `antigravity` IDE client reaches a
// home through a sync cache and can never belong to a run's isolated harness home.
const agyReport = {
  entries: [
    { client: 'antigravity-cli', model: 'gemini-3.6-flash', input: 275689, output: 15754, cacheRead: 2430391, cacheWrite: 0, reasoning: 18831, messageCount: 41, cost: 1.03747965 },
    { client: 'antigravity', model: 'gemini-3.1-pro', input: 999, output: 999, cacheRead: 0, cacheWrite: 0, reasoning: 0, messageCount: 3, cost: 9.99 },
  ],
};
const agyCost = summarizeAgyCost(agyReport);
assert.equal(agyCost.view, 'antigravity-cli');
assert.equal(agyCost.perModelCostAvailable, true);
assert.equal(agyCost.totalUsd, 1.03747965);
assert.equal(agyCost.models.length, 1);
assert.equal(agyCost.models[0].modelName, 'gemini-3.6-flash');
assert.equal(agyCost.models[0].cacheReadTokens, 2430391);
assert.equal(agyCost.models[0].reasoningTokens, 18831);
assert.equal(agyCost.totals.inputTokens, 275689);
// An empty report is a controller failure, not a free run: the stage only reaches measurement after
// the harness exited, so no rows means the home was not this run's.
assert.throws(() => summarizeAgyCost({ entries: [] }), /found no antigravity-cli usage/);
assert.throws(() => summarizeAgyCost({}), /missing its entries array/);
// tokscale reports no counter of its own to cross-check, which reconciliation must state rather than
// silently call agreement.
assert.equal(reconcileCost(agyCost, null).reconciliation.status, 'unavailable');

// The pi adapter reports its own tally in Claude's `modelUsage` shape so it reconciles unchanged.
const piCounters = harnessCounters({ normalized: { vendorFields: { modelUsage: { 'gpt-5.6-luna': { outputTokens: 76, costUSD: 0.009118 } } } } });
assert.equal(piCounters.get('gpt-5.6-luna').outputTokens, 76);
assert.equal(reconcileCost(piCost, piCounters).reconciliation.status, 'agreed');

// Resumed pi and Claude invocations report only their own API calls, so their rounds are summed;
// Codex restates the whole session each round, so its final round stands alone.
const roundOne = { normalized: { vendorFields: { modelUsage: { 'gpt-5.6-luna': { outputTokens: 40, costUSD: 0.004 } } } } };
const roundTwo = { normalized: { vendorFields: { modelUsage: { 'gpt-5.6-luna': { outputTokens: 36, costUSD: 0.005118 } } } } };
for (const adapter of ['pi-cli', 'claude-cli']) {
  const accumulated = harnessCountersForRounds(adapter, [roundOne, roundTwo]);
  assert.equal(accumulated.get('gpt-5.6-luna').outputTokens, 76, `${adapter} sums its round counters`);
  assert.equal(Number(accumulated.get('gpt-5.6-luna').costUsd.toFixed(6)), 0.009118);
}
assert.equal(harnessCountersForRounds('codex-cli', [roundOne, roundTwo]).get('gpt-5.6-luna').outputTokens, 36);

// Claude Code 2.1.280 restates the whole session in a resumed invocation's counter, above that
// invocation's own output count. The restating round replaces the earlier ones instead of adding to
// them; a round whose counter matches its own output count is still summed.
const claudeRound = (own, counted, costUSD) => ({ normalized: { outputTokens: own, vendorFields: { modelUsage: { 'claude-opus-5-5': { outputTokens: counted, costUSD } } } } });
const restated = harnessCountersForRounds('claude-cli', [claudeRound(200072, 200072, 10.675), claudeRound(161866, 361938, 32.206)]);
assert.equal(restated.get('claude-opus-5-5').outputTokens, 361938, 'a restating round replaces the earlier rounds');
assert.equal(restated.get('claude-opus-5-5').costUsd, 32.206);
const perRound = harnessCountersForRounds('claude-cli', [claudeRound(210011, 210011, 10), claudeRound(53796, 53796, 3)]);
assert.equal(perRound.get('claude-opus-5-5').outputTokens, 263807, 'a per-invocation round is still summed');

// Reconciling the replayed transcripts against the harness's own counter. Replay loses output when
// an assistant message never finalized on disk, so a counter above replay wins; a counter below
// replay cannot be explained that way, so replay stands and the run is flagged for a human.
const counterUsage = (modelUsage) => ({ normalized: { vendorFields: { modelUsage } } });
assert.equal(harnessCounters(counterUsage(undefined)), null);
assert.equal(harnessCounters({}), null);

// A model billed at two context tiers reports under two keys and is one model to the run.
const tiered = harnessCounters(counterUsage({
  'claude-opus-4-8[1m]': { outputTokens: 200, costUSD: 2 },
  'claude-opus-4-8': { outputTokens: 50, costUSD: 0.5 },
}));
assert.equal(tiered.get('claude-opus-4-8').outputTokens, 250);
assert.equal(tiered.get('claude-opus-4-8').costUsd, 2.5);

const replay = () => ({ totalUsd: 1, models: [{ modelName: 'claude-fable-5', outputTokens: 100, costUsd: 0.4 }, { modelName: 'claude-opus-4-8', outputTokens: 200, costUsd: 0.6 }] });

// Codex reports no counter: nothing to cross-check, figures untouched.
const unavailable = reconcileCost(replay(), harnessCounters(counterUsage(undefined)));
assert.equal(unavailable.reconciliation.status, 'unavailable');
assert.deepEqual(unavailable.models, replay().models);

// Both sources agree.
const agreed = reconcileCost(replay(), harnessCounters(counterUsage({
  'claude-fable-5': { outputTokens: 100, costUSD: 0.4 },
  'claude-opus-4-8': { outputTokens: 200, costUSD: 0.6 },
})));
assert.equal(agreed.reconciliation.status, 'agreed');
assert.equal(agreed.reconciliation.adjustments, undefined);
assert.equal(agreed.totalUsd, 1);
assert.equal(agreed.models.every((model) => model.usageSource === 'agreed'), true);

// Counter above replay: take the counter, and fold only its delta into the run total.
const adjusted = reconcileCost(replay(), harnessCounters(counterUsage({
  'claude-fable-5': { outputTokens: 100, costUSD: 0.4 },
  'claude-opus-4-8': { outputTokens: 250, costUSD: 0.85 },
})));
assert.equal(adjusted.reconciliation.status, 'adjusted');
assert.equal(adjusted.reconciliation.adjustments.length, 1);
assert.deepEqual(adjusted.reconciliation.adjustments[0], {
  modelName: 'claude-opus-4-8', replayOutputTokens: 200, counterOutputTokens: 250, resolution: 'took-counter', replayCostUsd: 0.6, counterCostUsd: 0.85,
});
const takenModel = adjusted.models.find((model) => model.modelName === 'claude-opus-4-8');
assert.equal(takenModel.outputTokens, 250);
assert.equal(takenModel.costUsd, 0.85);
assert.equal(takenModel.usageSource, 'harness-counter');
assert.equal(adjusted.models.find((model) => model.modelName === 'claude-fable-5').usageSource, 'agreed');
assert.equal(Number(adjusted.totalUsd.toFixed(4)), 1.25);
assert.match(reconciliationWarnings(adjusted.reconciliation)[0], /took the counter/);

// Counter below replay: the counter did not cover the whole session, so replay stands and it is flagged.
const suspect = reconcileCost(replay(), harnessCounters(counterUsage({
  'claude-fable-5': { outputTokens: 100, costUSD: 0.4 },
  'claude-opus-4-8': { outputTokens: 10, costUSD: 0.05 },
})));
assert.equal(suspect.reconciliation.status, 'suspect');
assert.equal(suspect.reconciliation.adjustments[0].resolution, 'kept-replay');
assert.equal(suspect.totalUsd, 1);
assert.equal(suspect.models.find((model) => model.modelName === 'claude-opus-4-8').outputTokens, 200);
assert.match(reconciliationWarnings(suspect.reconciliation)[0], /investigate before trusting/);

// A counter naming a model the run does not attribute (the harness's auxiliary summarizer, which
// leaves no rollout to replay) is ignored rather than added; see benchmark/README.md.
const auxiliary = reconcileCost(replay(), harnessCounters(counterUsage({
  'claude-fable-5': { outputTokens: 100, costUSD: 0.4 },
  'claude-opus-4-8': { outputTokens: 200, costUSD: 0.6 },
  'claude-haiku-4-5-20251001': { outputTokens: 13, costUSD: 0.001 },
})));
assert.equal(auxiliary.reconciliation.status, 'agreed');
assert.equal(auxiliary.models.length, 2);
assert.equal(auxiliary.totalUsd, 1);

assert.equal(shouldUnblind(), false);
assert.equal(shouldUnblind(false), false);
assert.equal(shouldUnblind(true), true);
const resultManifest = {
  schemaVersion: 2,
  benchmarkVersion: 'rehearsal',
  runId: 'rehearsal-a1b2',
  slotId: 'a1b2',
  configuration: { id: 'solo-a' },
  theme: { id: 'cinder', path: 'benchmark/examples/cinder.md', sha256: hash('a') },
  baseline: { materialsCommit: 'a'.repeat(40), entrantBaseline: { kind: 'git-commit', identifier: 'a'.repeat(40) } },
  recipe: { path: 'benchmark/recipes/solo-a.md', sha256: hash('b') },
  controller: { commit: 'c'.repeat(40) },
  timing: { startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T01:00:00.000Z', wallTimeSeconds: 3600 },
  stages: [{ model: { snapshotId: 'model-a' }, startedAt: '2026-01-01T00:10:00.000Z', finishedAt: '2026-01-01T00:20:00.000Z', wallTimeSeconds: 600 }],
  cost: { status: 'measured', totalUsd: 1.25 },
  gates: [{ id: 'typecheck', status: 'passed' }, { id: 'floor', status: 'passed' }],
  output: { levelId: 'cinder-a1b2', title: 'Cinder', evaluated: { commit: 'a'.repeat(40) }, payload: { commit: 'b'.repeat(40) } },
  disposition: { status: 'rehearsal' },
};
assert.deepEqual(manifestErrors(resultManifest), []);
const budgetManifest = structuredClone(resultManifest);
budgetManifest.stages[0].budget = {
  budgetUsd: 20,
  protocol: { noticeStepPct: 25, minimumSubmitFraction: 0.75, maxResumeRounds: 20, pollIntervalSeconds: 30, minimumResumeRemainingSeconds: 600 },
  noticeHistory: [{ pct: 25, spentUsd: 5.1, at: '2026-01-01T00:15:00.000Z' }],
  resumes: [],
  finalSpendUsd: 17,
  finalFraction: 0.85,
};
assert.deepEqual(manifestErrors(budgetManifest), []);
budgetManifest.stages[0].budget.protocol.maxResumeRounds = 3;
assert.deepEqual(manifestErrors(budgetManifest), [], 'manifests recorded under the 3-round protocol remain valid');
budgetManifest.stages[0].budget.protocol.maxResumeRounds = 20;
budgetManifest.stages[0].budget.protocol.noticeStepPct = 10;
assert.ok(manifestErrors(budgetManifest).some((error) => error.includes('budget is invalid')));
const legacyManifest = structuredClone(resultManifest);
delete legacyManifest.theme.id;
delete legacyManifest.output.title;
assert.deepEqual(manifestErrors(legacyManifest), [], 'schema-v2 legacy manifests remain recognized');
const mixedManifest = structuredClone(resultManifest);
delete mixedManifest.output.title;
assert.ok(manifestErrors(mixedManifest).some((error) => error.includes('present together')), 'mixed legacy/current metadata is rejected');
// Blind by default, even for a rehearsal: no configuration or models on the result.
const blindRehearsal = resultFromArtifacts({ directoryName: 'rehearsal-a1b2', manifest: resultManifest });
assert.equal(blindRehearsal.identity, 'blinded');
assert.equal(blindRehearsal.configuration, undefined);
assert.equal(blindRehearsal.models, undefined);
// The explicit unblind flag reveals identity.
const rehearsalResult = resultFromArtifacts({ directoryName: 'rehearsal-a1b2', manifest: resultManifest }, { unblind: true });
assert.equal(rehearsalResult.identity, 'unblinded');
assert.equal(rehearsalResult.configuration, 'solo-a');
assert.deepEqual(rehearsalResult.models, ['model-a']);
assert.equal(rehearsalResult.stageWallTimeSeconds, 600);
assert.equal(rehearsalResult.controllerWallTimeSeconds, 3600);
const eligibleManifest = { ...resultManifest, benchmarkVersion: 'v1', disposition: { status: 'playable' } };
const eligibleResult = resultFromArtifacts({ directoryName: 'run-a1b2', manifest: eligibleManifest });
assert.equal(eligibleResult.identity, 'blinded');
assert.equal(eligibleResult.configuration, undefined);
assert.equal(eligibleResult.models, undefined);
assert.equal(eligibleResult.promotionStatus, 'pending');
assert.equal(resultFromArtifacts({ directoryName: 'run-a1b2', manifest: { ...resultManifest, benchmarkVersion: 'v1' }, promotion: { status: 'completed', promotionCommit: 'c'.repeat(40) } }).promotionStatus, 'not-applicable');
assert.equal(resultFromArtifacts({ directoryName: 'run-a1b2', manifest: eligibleManifest, promotion: { status: 'completed', promotionCommit: 'c'.repeat(40) } }).promotionStatus, 'completed');
assert.equal(resultFromArtifacts({ directoryName: 'run-a1b2', manifest: eligibleManifest, promotion: { status: 'failed' } }).promotionStatus, 'failed');
// Where the entrant wrote its level does not decide promotion applicability.
const benchmarkLevelsManifest = { ...eligibleManifest, output: { ...eligibleManifest.output, sourceRoot: 'src/benchmark-levels' } };
assert.equal(resultFromArtifacts({ directoryName: 'run-a1b2', manifest: benchmarkLevelsManifest, promotion: { status: 'completed', promotionCommit: 'c'.repeat(40) } }).promotionStatus, 'completed');
assert.equal(resultFromArtifacts({ directoryName: 'run-a1b2', manifest: benchmarkLevelsManifest }).promotionStatus, 'pending');
// A disqualified entrant is never advertised as promotable, even with a playable disposition.
const disqualifiedPromotion = resultFromArtifacts({
  directoryName: 'run-a1b2',
  manifest: benchmarkLevelsManifest,
  disqualification: { schemaVersion: 1, status: 'disqualified' },
  promotion: { status: 'completed', promotionCommit: 'c'.repeat(40) },
});
assert.equal(disqualifiedPromotion.promotionStatus, 'not-applicable');
assert.equal(disqualifiedPromotion.promotionCommit, 'c'.repeat(40), 'a disqualified run still reports the promotion it received');
assert.equal(resultFromArtifacts({ directoryName: 'run-a1b2', manifest: benchmarkLevelsManifest, disqualification: { schemaVersion: 1, status: 'disqualified' } }).promotionStatus, 'not-applicable');
// A failed gate is not a DNF: the controller records it as awaiting the owner's verdict, and only an
// adjudication marker turns it into one. A `dnf` left in an older manifest is the controller's own
// reading and awaits a verdict too.
const failedGateManifest = { ...eligibleManifest, gates: [{ id: 'floor', status: 'failed' }] };
const stateOf = (extra) => resultFromArtifacts({ directoryName: 'run-a1b2', ...extra }).state;
assert.equal(stateOf({ manifest: failedGateManifest }), 'unadjudicated');
assert.equal(stateOf({ manifest: { ...eligibleManifest, disposition: { status: 'dnf' } } }), 'unadjudicated');
assert.equal(stateOf({ manifest: { ...eligibleManifest, disposition: { status: 'unadjudicated' } } }), 'unadjudicated');
assert.equal(stateOf({ manifest: failedGateManifest, adjudication: { schemaVersion: 1, verdict: 'dnf', reason: 'entrant never finished the level' } }), 'dnf');
assert.equal(stateOf({ manifest: failedGateManifest, adjudication: { schemaVersion: 1, verdict: 'infrastructure', reason: 'provider returned an empty completion' } }), 'infrastructure-failure');
// A disqualification still outranks a verdict.
assert.equal(stateOf({ manifest: failedGateManifest, adjudication: { schemaVersion: 1, verdict: 'dnf', reason: 'x' }, disqualification: { schemaVersion: 1, status: 'disqualified' } }), 'disqualified');
// A passing run is untouched by the adjudication path.
assert.equal(stateOf({ manifest: eligibleManifest }), 'completed');

// Rehearsals never enter promotion, whatever promotion.json happens to hold.
assert.equal(resultFromArtifacts({ directoryName: 'rehearsal-a1b2', manifest: resultManifest, promotion: { status: 'failed' } }).promotionStatus, 'not-applicable');
const recoveredResult = resultFromArtifacts({ directoryName: 'rehearsal-a1b2', manifest: resultManifest, recovery: { recoveredAt: '2026-01-01T01:00:00.000Z', reason: 'infrastructure-timeout' } });
assert.equal(recoveredResult.state, 'completed');
assert.equal(recoveredResult.recovered, true);
assert.equal(recoveredResult.recoveryReason, 'infrastructure-timeout');
const incidentResult = resultFromArtifacts({
  directoryName: 'run-incident',
  manifest: eligibleManifest,
  incident: { schemaVersion: 1, incident: '2026-07-baseline-contamination', auditVerdict: 'CONTAMINATED' },
  disqualification: { schemaVersion: 1, status: 'disqualified' },
});
assert.equal(incidentResult.state, 'disqualified', 'disqualification marker overrides display state');
assert.equal(incidentResult.manifestDerivedState, 'completed');
assert.equal(incidentResult.incident, '2026-07-baseline-contamination');

const snapshotRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-snapshot-repo-'));
const snapshotRun = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-snapshot-run-'));
const snapshotWorktree = `${snapshotRepo}-worktree`;
try {
  await exec('git', ['init', '-q'], { cwd: snapshotRepo });
  await exec('git', ['config', 'user.name', 'Benchmark Test'], { cwd: snapshotRepo });
  await exec('git', ['config', 'user.email', 'benchmark@example.com'], { cwd: snapshotRepo });
  await fs.writeFile(path.join(snapshotRepo, 'tracked.txt'), 'base\n');
  await exec('git', ['add', 'tracked.txt'], { cwd: snapshotRepo });
  await exec('git', ['commit', '-qm', 'base'], { cwd: snapshotRepo });
  await exec('git', ['worktree', 'add', '-qb', 'benchmark-run-test', snapshotWorktree], { cwd: snapshotRepo });
  await fs.writeFile(path.join(snapshotWorktree, 'tracked.txt'), 'changed\n');
  await fs.writeFile(path.join(snapshotWorktree, 'new.txt'), 'untracked\n');
  const snapshot = await createRecoverySnapshot({ repo: snapshotRepo, runDirectory: snapshotRun, runId: 'run-test', worktree: snapshotWorktree, checkpoint: 'stage', reason: 'synthetic failure' });
  assert.deepEqual(snapshot.changedPaths.sort(), ['new.txt', 'tracked.txt']);
  await exec('git', ['worktree', 'remove', '--force', snapshotWorktree], { cwd: snapshotRepo });
  await restoreRecoverySnapshot({ repo: snapshotRepo, runDirectory: snapshotRun, worktreeRecord: { worktree: snapshotWorktree, branch: 'benchmark-run-test' } });
  assert.equal(await fs.readFile(path.join(snapshotWorktree, 'tracked.txt'), 'utf8'), 'changed\n');
  assert.equal(await fs.readFile(path.join(snapshotWorktree, 'new.txt'), 'utf8'), 'untracked\n');
  assert.match((await exec('git', ['status', '--porcelain'], { cwd: snapshotWorktree })).stdout, /tracked\.txt/);
} finally {
  await exec('git', ['worktree', 'remove', '--force', snapshotWorktree], { cwd: snapshotRepo }).catch(() => {});
  await fs.rm(snapshotRepo, { recursive: true, force: true });
  await fs.rm(snapshotRun, { recursive: true, force: true });
}

await assertPeriodicRecoverySnapshots();
await assertIsolatedEntrantRoundTrips();
await assertPruneLayouts();

// The controller snapshots a long-running stage's worktree on an interval, so a host death without the
// failure handler still leaves a recent durable recovery point. This proves the loop fires during a
// running stage, dedupes an unchanged worktree, and never mutates the entrant's own index or files.
async function assertPeriodicRecoverySnapshots() {
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-periodic-repo-'));
  const worktree = `${repo}-worktree`;
  const runDirectory = `${repo}-run`;
  const runId = 'run-periodic';
  const refPattern = `refs/benchmark-recovery/${runId}`;
  const listRefs = async () => (await exec('git', ['for-each-ref', '--format=%(refname)', refPattern], { cwd: repo })).stdout.trim().split('\n').filter(Boolean);
  try {
    await exec('git', ['init', '-q'], { cwd: repo });
    await exec('git', ['config', 'user.name', 'Benchmark Test'], { cwd: repo });
    await exec('git', ['config', 'user.email', 'benchmark@example.com'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'tracked.txt'), 'base\n');
    await exec('git', ['add', 'tracked.txt'], { cwd: repo });
    await exec('git', ['commit', '-qm', 'base'], { cwd: repo });
    await exec('git', ['worktree', 'add', '-qb', 'benchmark-run-periodic', worktree], { cwd: repo });
    await fs.mkdir(runDirectory, { recursive: true });

    // (a) A short-interval loop stands in for the timer during a "stage" that keeps editing the worktree;
    // several distinct snapshots must land while it runs.
    const workFile = path.join(worktree, 'work.txt');
    const snapshots = startPeriodicRecoverySnapshots({ repo, runDirectory, runId, worktree, intervalMs: 25 });
    for (let i = 0; i < 4; i += 1) {
      await fs.writeFile(workFile, `progress ${i}\n`);
      await delay(60);
    }
    await snapshots.stop();
    const refsDuringStage = await listRefs();
    assert.ok(refsDuringStage.length >= 2, `expected multiple periodic snapshots during the stage, saw ${refsDuringStage.length}`);
    // stop() must halt the timer: no further refs appear after it resolves.
    await delay(80);
    assert.equal((await listRefs()).length, refsDuringStage.length, 'stop() must clear the periodic timer');

    // (b) A deduped snapshotter over an unchanged worktree creates one ref, then skips.
    const dedupeRun = `${repo}-dedupe-run`;
    await fs.mkdir(dedupeRun, { recursive: true });
    const snapshotOnce = makePeriodicSnapshotter({ repo, runDirectory: dedupeRun, runId, worktree });
    const first = await snapshotOnce();
    assert.ok(first?.ref, 'first snapshot of a changed worktree must create a ref');
    const second = await snapshotOnce();
    assert.equal(second?.deduped, true, 'an unchanged worktree must dedupe rather than create a second ref');
    assert.equal(second.snapshotTree, first.snapshotTree);
    // A real change lifts the dedupe and writes a fresh ref.
    await fs.writeFile(workFile, 'changed again\n');
    const third = await snapshotOnce();
    assert.ok(third?.ref && third.snapshotTree !== first.snapshotTree, 'a changed worktree must create a new ref');

    // (c) The entrant's own index and working files are untouched by a snapshot. Stage a file into the
    // real index, capture the index bytes and status, snapshot, and prove nothing moved.
    await fs.writeFile(path.join(worktree, 'entrant-staged.txt'), 'entrant staged this\n');
    await exec('git', ['add', 'entrant-staged.txt'], { cwd: worktree });
    // Settle the entrant's index stat cache first: an ordinary `git status` may rewrite it, and that is
    // the entrant's own doing, not the snapshot's. Capture the baseline bytes only after it has settled.
    const statusBefore = (await exec('git', ['status', '--porcelain=v1'], { cwd: worktree })).stdout;
    const indexPath = path.resolve(worktree, (await exec('git', ['rev-parse', '--git-path', 'index'], { cwd: worktree })).stdout.trim());
    const indexBefore = await fs.readFile(indexPath);
    const workBefore = await fs.readFile(workFile, 'utf8');
    await createRecoverySnapshot({ repo, runDirectory, runId, worktree, checkpoint: 'stage', reason: 'non-interference check' });
    assert.deepEqual(await fs.readFile(indexPath), indexBefore, 'snapshot must not rewrite the entrant index');
    assert.equal((await exec('git', ['status', '--porcelain=v1'], { cwd: worktree })).stdout, statusBefore, 'snapshot must not change the entrant staged state');
    assert.equal(await fs.readFile(workFile, 'utf8'), workBefore, 'snapshot must not touch entrant working files');
  } finally {
    await exec('git', ['worktree', 'remove', '--force', worktree], { cwd: repo }).catch(() => {});
    await fs.rm(repo, { recursive: true, force: true });
    await fs.rm(runDirectory, { recursive: true, force: true });
    await fs.rm(`${repo}-dedupe-run`, { recursive: true, force: true });
  }
}

async function assertIsolatedEntrantRoundTrips() {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-isolated-main-'));
  const entrant = `${repo}-entrant`;
  const payloadWorktree = `${repo}-payload`;
  const runDirectory = `${repo}-run`;
  const branch = 'benchmark-run-isolation';
  const levelId = 'synthetic-a1b2';
  try {
    await exec('git', ['init', '-q', '-b', 'main'], { cwd: repo });
    await exec('git', ['config', 'user.name', 'Benchmark Test'], { cwd: repo });
    await exec('git', ['config', 'user.email', 'benchmark@example.com'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'baseline.txt'), 'entrant baseline\n');
    await exec('git', ['add', '.'], { cwd: repo });
    await exec('git', ['commit', '-qm', 'entrant baseline'], { cwd: repo });
    const baseline = (await exec('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

    await exec('git', ['switch', '-qc', 'hidden-materials'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'sealed-marker.txt'), 'must not enter entrant repository\n');
    await exec('git', ['add', '.'], { cwd: repo });
    await exec('git', ['commit', '-qm', 'hidden marker'], { cwd: repo });
    const hiddenCommit = (await exec('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();
    const hiddenTree = (await exec('git', ['rev-parse', 'HEAD^{tree}'], { cwd: repo })).stdout.trim();
    await exec('git', ['update-ref', 'refs/private/hidden-marker', hiddenCommit], { cwd: repo });
    await exec('git', ['switch', '-q', 'main'], { cwd: repo });

    const worktree = await createWorktree({ repo, baseline, 'run-id': 'run-isolation', path: entrant, branch });
    assert.equal(worktree.layout, 'standalone');
    assert.equal((await fs.lstat(path.join(entrant, '.git'))).isDirectory(), true);
    assert.equal((await exec('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: entrant })).stdout.trim(), branch);
    assert.equal((await exec('git', ['rev-parse', 'HEAD'], { cwd: entrant })).stdout.trim(), baseline);
    assert.deepEqual((await exec('git', ['rev-list', '--all'], { cwd: entrant })).stdout.trim().split('\n').filter(Boolean), [baseline]);
    assert.deepEqual((await exec('git', ['for-each-ref', '--format=%(refname)'], { cwd: entrant })).stdout.trim().split('\n').filter(Boolean), [`refs/heads/${branch}`]);
    await assert.rejects(() => exec('git', ['cat-file', '-e', `${hiddenCommit}^{commit}`], { cwd: entrant }));
    await assert.rejects(() => exec('git', ['cat-file', '-e', `${hiddenTree}^{tree}`], { cwd: entrant }));
    await assert.rejects(() => fs.readFile(path.join(entrant, 'sealed-marker.txt'), 'utf8'));
    assert.equal((await exec('git', ['for-each-ref', '--format=%(refname)', 'refs/benchmark-baselines'], { cwd: repo })).stdout.trim(), '');

    const levelDirectory = path.join(entrant, 'src/benchmark-levels', levelId);
    await fs.mkdir(levelDirectory, { recursive: true });
    await fs.writeFile(path.join(levelDirectory, 'index.ts'), 'export const synthetic = true;\n');
    await fs.writeFile(path.join(levelDirectory, 'level.json'), `${JSON.stringify({ id: levelId, title: 'Synthetic' }, null, 2)}\n`);
    await exec('git', ['add', '.'], { cwd: entrant });
    await exec('git', ['commit', '-qm', 'entrant implementation'], { cwd: entrant });
    const entrantCommit = (await exec('git', ['rev-parse', 'HEAD'], { cwd: entrant })).stdout.trim();
    assert.notEqual(entrantCommit, baseline);
    await exec('git', ['merge-base', '--is-ancestor', baseline, 'HEAD'], { cwd: entrant });

    const sealed = await sealEvaluatedCommit({ repo, worktree: entrant, baseline, 'level-id': levelId, 'level-title': 'Synthetic' });
    assert.equal(sealed.evaluatedCommit, entrantCommit);
    assert.equal((await exec('git', ['rev-parse', `refs/heads/${branch}`], { cwd: repo })).stdout.trim(), entrantCommit);
    const payload = await derivePayload({ repo, materials: baseline, evaluated: entrantCommit, 'level-id': levelId, 'level-title': 'Synthetic', path: payloadWorktree, branch: 'benchmark-payload-isolation' });
    assert.equal((await exec('git', ['cat-file', '-t', `${payload.payloadCommit}:${`src/benchmark-levels/${levelId}`}`], { cwd: repo })).stdout.trim(), 'tree');

    await fs.mkdir(runDirectory, { recursive: true });
    await fs.writeFile(path.join(levelDirectory, 'index.ts'), 'export const synthetic = "recovered";\n');
    await fs.writeFile(path.join(levelDirectory, 'recovery.txt'), 'uncommitted recovery data\n');
    const snapshot = await createRecoverySnapshot({ repo, runDirectory, runId: 'run-isolation', worktree: entrant, checkpoint: 'stage', reason: 'synthetic isolated failure' });
    assert.deepEqual(snapshot.changedPaths.sort(), [`src/benchmark-levels/${levelId}/index.ts`, `src/benchmark-levels/${levelId}/recovery.txt`]);
    assert.equal((await exec('git', ['rev-parse', snapshot.ref], { cwd: repo })).stdout.trim(), snapshot.snapshotCommit);

    await fs.rm(entrant, { recursive: true });
    await restoreRecoverySnapshot({ repo, runDirectory, worktreeRecord: worktree });
    assert.equal((await fs.lstat(path.join(entrant, '.git'))).isDirectory(), true);
    assert.equal((await exec('git', ['write-tree'], { cwd: entrant })).stdout.trim(), snapshot.snapshotTree);
    assert.equal(await fs.readFile(path.join(levelDirectory, 'index.ts'), 'utf8'), 'export const synthetic = "recovered";\n');
    assert.equal(await fs.readFile(path.join(levelDirectory, 'recovery.txt'), 'utf8'), 'uncommitted recovery data\n');
    assert.deepEqual((await exec('git', ['for-each-ref', '--format=%(refname)'], { cwd: entrant })).stdout.trim().split('\n').filter(Boolean), [`refs/heads/${branch}`]);
    assert.equal((await exec('git', ['rev-list', '--all'], { cwd: entrant })).stdout.includes(hiddenCommit), false);
    await assert.rejects(() => exec('git', ['cat-file', '-e', `${hiddenCommit}^{commit}`], { cwd: entrant }));
  } finally {
    await exec('git', ['worktree', 'remove', '--force', payloadWorktree], { cwd: repo }).catch(() => {});
    await fs.rm(repo, { recursive: true, force: true });
    await fs.rm(entrant, { recursive: true, force: true });
    await fs.rm(payloadWorktree, { recursive: true, force: true });
    await fs.rm(runDirectory, { recursive: true, force: true });
  }
}

async function assertPruneLayouts() {
  for (const layout of ['linked', 'standalone']) {
    const repo = await fs.mkdtemp(path.join(os.tmpdir(), `pareto-rail-prune-${layout}-`));
    const checkout = `${repo}-checkout`;
    const runDirectory = `${repo}-run`;
    const runId = `run-prune-${layout}`;
    const branch = `benchmark-${layout}`;
    try {
      await exec('git', ['init', '-q', '-b', 'main'], { cwd: repo });
      await exec('git', ['config', 'user.name', 'Benchmark Test'], { cwd: repo });
      await exec('git', ['config', 'user.email', 'benchmark@example.com'], { cwd: repo });
      await fs.writeFile(path.join(repo, 'base.txt'), 'base\n');
      await exec('git', ['add', '.'], { cwd: repo });
      await exec('git', ['commit', '-qm', 'base'], { cwd: repo });
      const commit = (await exec('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();
      let worktreeRecord;
      if (layout === 'linked') {
        await exec('git', ['worktree', 'add', '-qb', branch, checkout, commit], { cwd: repo });
        worktreeRecord = { worktree: checkout, branch, baselineCommit: commit };
      } else {
        worktreeRecord = await createWorktree({ repo, baseline: commit, 'run-id': runId, path: checkout, branch });
        await exec('git', ['branch', branch, commit], { cwd: repo });
      }
      await fs.mkdir(runDirectory, { recursive: true });
      await fs.writeFile(path.join(runDirectory, 'run-definition.json'), `${JSON.stringify({ worktree: { path: checkout }, payload: { path: `${checkout}-payload`, branch: `${branch}-payload` } })}\n`);
      await fs.writeFile(path.join(runDirectory, 'worktree.json'), `${JSON.stringify(worktreeRecord)}\n`);
      await fs.writeFile(path.join(runDirectory, 'evaluated.json'), `${JSON.stringify({ evaluatedCommit: commit })}\n`);

      await pruneRun({ runId, confirmation: runId, root: repo, runDirectory });
      await assert.rejects(() => fs.lstat(checkout));
      assert.equal((await exec('git', ['rev-parse', `refs/heads/${branch}`], { cwd: repo })).stdout.trim(), commit);
      assert.equal((await exec('git', ['cat-file', '-t', commit], { cwd: repo })).stdout.trim(), 'commit');
    } finally {
      await exec('git', ['worktree', 'remove', '--force', checkout], { cwd: repo }).catch(() => {});
      await fs.rm(repo, { recursive: true, force: true });
      await fs.rm(checkout, { recursive: true, force: true });
      await fs.rm(runDirectory, { recursive: true, force: true });
    }
  }
}

// `delete` is the one command that loses a run, so each refusal is asserted alongside the happy path.
async function assertDeleteRun() {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-delete-'));
  const runId = 'run-delete-fixture';
  const levelId = 'thermal-ink-zzzz';
  const checkout = `${repo}-checkout`;
  const branch = `benchmark-run-${runId}`;
  const runDirectory = path.join(repo, 'benchmark/private/runs', runId);
  try {
    await exec('git', ['init', '-q', '-b', 'main'], { cwd: repo });
    await exec('git', ['config', 'user.name', 'Benchmark Test'], { cwd: repo });
    await exec('git', ['config', 'user.email', 'benchmark@example.com'], { cwd: repo });
    await fs.writeFile(path.join(repo, 'base.txt'), 'base\n');
    await exec('git', ['add', '.'], { cwd: repo });
    await exec('git', ['commit', '-qm', 'base'], { cwd: repo });
    const commit = (await exec('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();
    await exec('git', ['worktree', 'add', '-qb', branch, checkout, commit], { cwd: repo });
    await exec('git', ['update-ref', `refs/benchmark-recovery/${runId}/evaluated`, commit], { cwd: repo });

    await fs.mkdir(runDirectory, { recursive: true });
    const writeRecord = async (gateStatus) => {
      await fs.writeFile(path.join(runDirectory, 'run-definition.json'), `${JSON.stringify({ runId, levelId, kind: 'benchmark', worktree: { path: checkout, branch } })}\n`);
      await fs.writeFile(path.join(runDirectory, 'manifest.json'), `${JSON.stringify({ runId, gates: [{ id: 'floor', status: gateStatus }] })}\n`);
    };

    await writeRecord('failed');
    await assert.rejects(() => deleteRun({ runId, confirmation: 'wrong', root: repo }), /requires --run <run-id> --confirm/);
    await assert.rejects(() => deleteRun({ runId: 'run-absent', confirmation: 'run-absent', root: repo }), /No run record found/);

    // A promoted run is the catalog's, not the controller's, whatever its gates say.
    await fs.mkdir(path.join(repo, 'src/benchmark-levels', levelId), { recursive: true });
    await assert.rejects(() => deleteRun({ runId, confirmation: runId, root: repo }), /is promoted/);
    await fs.rm(path.join(repo, 'src/benchmark-levels', levelId), { recursive: true });

    await fs.writeFile(path.join(repo, 'benchmark/private/publication.json'), `${JSON.stringify({ themes: [], entrants: [{ levelId, runId }] })}\n`);
    await assert.rejects(() => deleteRun({ runId, confirmation: runId, root: repo }), /publication manifest still lists it/);
    await fs.rm(path.join(repo, 'benchmark/private/publication.json'));

    await fs.mkdir(path.join(repo, 'benchmark/manifests', runId), { recursive: true });
    await assert.rejects(() => deleteRun({ runId, confirmation: runId, root: repo }), /published provenance exists/);
    await fs.rm(path.join(repo, 'benchmark/manifests', runId), { recursive: true });

    // A run whose gates all passed is evidence; prune reclaims its worktrees, delete refuses it.
    await writeRecord('passed');
    await assert.rejects(() => deleteRun({ runId, confirmation: runId, root: repo }), /its state is completed, not a failed run/);

    await writeRecord('failed');
    await deleteRun({ runId, confirmation: runId, dryRun: true, root: repo });
    assert.ok(await fs.lstat(runDirectory), 'a dry run must leave the record in place');

    await deleteRun({ runId, confirmation: runId, root: repo });
    await assert.rejects(() => fs.lstat(runDirectory));
    await assert.rejects(() => fs.lstat(checkout));
    assert.equal((await exec('git', ['branch', '--list', branch], { cwd: repo })).stdout.trim(), '');
    assert.equal((await exec('git', ['for-each-ref', '--format=%(refname)', `refs/benchmark-recovery/${runId}`], { cwd: repo })).stdout.trim(), '');
    // The primary repository keeps its own history.
    assert.equal((await exec('git', ['cat-file', '-t', commit], { cwd: repo })).stdout.trim(), 'commit');
  } finally {
    await exec('git', ['worktree', 'remove', '--force', checkout], { cwd: repo }).catch(() => {});
    await fs.rm(repo, { recursive: true, force: true });
    await fs.rm(checkout, { recursive: true, force: true });
  }
}

await assertDeleteRun();

const scopeRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-directory-only-scope-'));
try {
  await fs.mkdir(path.join(scopeRepo, 'src/levels'), { recursive: true });
  await fs.mkdir(path.join(scopeRepo, 'src/benchmark-levels'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'src/levels/index.ts'), "export const levelMetadatas: LevelMetadata[] = [\n  { id: 'anchor', title: 'Anchor' },\n];\n");
  await exec('git', ['init', '-q'], { cwd: scopeRepo });
  await exec('git', ['config', 'user.name', 'Benchmark Test'], { cwd: scopeRepo });
  await exec('git', ['config', 'user.email', 'benchmark@example.com'], { cwd: scopeRepo });
  await exec('git', ['add', '.'], { cwd: scopeRepo });
  await exec('git', ['commit', '-qm', 'scope baseline'], { cwd: scopeRepo });
  await fs.mkdir(path.join(scopeRepo, 'src/benchmark-levels/synthetic-a1b2'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'src/benchmark-levels/synthetic-a1b2/index.ts'), 'synthetic\n');
  assert.deepEqual(
    await checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD' }),
    ['src/benchmark-levels/synthetic-a1b2/index.ts'],
  );
  // A level co-owns its gallery content directory; self-produced images are in scope.
  await fs.mkdir(path.join(scopeRepo, 'public/level-content/synthetic-a1b2'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'public/level-content/synthetic-a1b2/hero.avif'), 'binary\n');
  assert.deepEqual(
    await checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD' }),
    ['public/level-content/synthetic-a1b2/hero.avif', 'src/benchmark-levels/synthetic-a1b2/index.ts'],
  );
  // Refreshing a promoted level's showcase images changes only the content
  // directory. The default assertion rejects that shape because no level source
  // changed; --content-only accepts it, and still rejects an empty diff.
  await fs.rm(path.join(scopeRepo, 'src/benchmark-levels/synthetic-a1b2'), { recursive: true, force: true });
  await assert.rejects(
    () => checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD' }),
    /no assigned output directory/,
  );
  assert.deepEqual(
    await checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD', allowContentOnly: true }),
    ['public/level-content/synthetic-a1b2/hero.avif'],
  );
  await fs.rm(path.join(scopeRepo, 'public/level-content/synthetic-a1b2'), { recursive: true, force: true });
  await assert.rejects(
    () => checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD', allowContentOnly: true }),
    /no assigned output directory/,
  );
  await fs.mkdir(path.join(scopeRepo, 'src/benchmark-levels/synthetic-a1b2'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'src/benchmark-levels/synthetic-a1b2/index.ts'), 'synthetic\n');
  await fs.mkdir(path.join(scopeRepo, 'public/level-content/synthetic-a1b2'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'public/level-content/synthetic-a1b2/hero.avif'), 'binary\n');

  // Another level's content directory remains out of scope.
  await fs.mkdir(path.join(scopeRepo, 'public/level-content/other-z9z9'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'public/level-content/other-z9z9/hero.avif'), 'binary\n');
  await assert.rejects(
    () => checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD' }),
    /Out-of-scope files/,
  );
  await fs.rm(path.join(scopeRepo, 'public/level-content/other-z9z9'), { recursive: true, force: true });
  await fs.writeFile(path.join(scopeRepo, 'src/levels/index.ts'), 'unrelated\n');
  await assert.rejects(
    () => checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD' }),
    /Out-of-scope files/,
  );

  await exec('git', ['checkout', '--', 'src/levels/index.ts'], { cwd: scopeRepo });
  await fs.rm(path.join(scopeRepo, 'src/benchmark-levels/synthetic-a1b2'), { recursive: true, force: true });
  await fs.rm(path.join(scopeRepo, 'public/level-content/synthetic-a1b2'), { recursive: true, force: true });
  await fs.mkdir(path.join(scopeRepo, 'src/levels/synthetic-a1b2'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'src/levels/synthetic-a1b2/index.ts'), 'synthetic legacy\n');
  await fs.writeFile(path.join(scopeRepo, 'src/levels/index.ts'), 'derived registry\n');
  await fs.mkdir(path.join(scopeRepo, 'public/level-content/synthetic-a1b2'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'public/level-content/synthetic-a1b2/hero.avif'), 'legacy hero\n');
  assert.deepEqual(
    await checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD', builtIn: true }),
    ['public/level-content/synthetic-a1b2/hero.avif', 'src/levels/index.ts', 'src/levels/synthetic-a1b2/index.ts'],
  );
  await fs.mkdir(path.join(scopeRepo, 'public/level-content/other-z9z9'), { recursive: true });
  await fs.writeFile(path.join(scopeRepo, 'public/level-content/other-z9z9/hero.avif'), 'other\n');
  await assert.rejects(
    () => checkBenchmarkScope({ root: scopeRepo, levelId: 'synthetic-a1b2', base: 'HEAD', builtIn: true }),
    /public\/level-content\/other-z9z9\/hero\.avif/,
  );
} finally {
  await fs.rm(scopeRepo, { recursive: true, force: true });
}

assert.equal(BENCHMARK_SOURCE_ROOT, 'src/benchmark-levels');
assert.equal(BUILT_IN_SOURCE_ROOT, 'src/levels');

const legacyBaselineViolations = await scrubbedBaselineViolations({ repo: process.cwd(), baseline: '5305d89' });
assert.ok(legacyBaselineViolations.some(({ path: pathName }) => pathName === 'benchmark/'));
assert.ok(legacyBaselineViolations.some(({ path: pathName }) => pathName === 'src/benchmark-levels/hull-run-cvs3'));
assert.ok(legacyBaselineViolations.some(({ path: pathName }) => pathName === 'public/level-content/hull-run-cvs3'));
await assert.rejects(
  () => assertScrubbedBaseline({ repo: process.cwd(), baseline: '5305d89' }),
  /benchmark:cut-baseline[\s\S]*benchmark\/[\s\S]*src\/benchmark-levels\/[\s\S]*public\/level-content\//,
);
await assert.rejects(
  () => validateEntrantBaseline({ baselinePolicy: 'scrubbed', entrantBaseline: '5305d89' }),
  /baselinePolicy "scrubbed"[\s\S]*benchmark:cut-baseline/,
);
// An open policy evaluates the same guard as a scrubbed one and records what it found instead of aborting.
const openGuard = await validateEntrantBaseline({ baselinePolicy: 'open', entrantBaseline: '5305d89' });
assert.equal(openGuard.policy, 'open');
assert.ok(openGuard.violations.some(({ path: pathName }) => pathName === 'benchmark/'));
assert.ok(openGuard.violations.every(({ path: pathName, reason }) => typeof pathName === 'string' && typeof reason === 'string'));
await assertCleanOpenBaselineRecordsNothing();

// Runs recorded before the guard was written to the manifest carry no baseline.guard and stay complete.
assert.equal(resultManifest.baseline.guard, undefined);
assert.deepEqual(manifestErrors(resultManifest), []);

const adminSource = await fs.readFile(path.join(process.cwd(), 'scripts/benchmark/admin.mjs'), 'utf8');
assert.match(adminSource, /CONTROLLER_SCOPE_SCRIPT/);
assert.doesNotMatch(adminSource, /path\.resolve\(worktree, 'scripts\/check-benchmark-scope\.mjs'\)/);
await assertMissingGatesResumeFixture();

async function assertCleanOpenBaselineRecordsNothing() {
  const repository = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-open-guard-'));
  try {
    await fs.mkdir(path.join(repository, 'src/levels'), { recursive: true });
    await fs.writeFile(path.join(repository, 'src/levels/index.ts'), "export const levelMetadatas: LevelMetadata[] = [\n  { id: 'anchor', title: 'Anchor' },\n];\n");
    await fs.mkdir(path.join(repository, 'src/benchmark-levels'), { recursive: true });
    for (const file of ['index.ts', 'catalog.ts', 'types.ts', 'validation.ts']) {
      await fs.writeFile(path.join(repository, 'src/benchmark-levels', file), '// required empty-catalog scaffold\n');
    }
    await exec('git', ['init', '-q'], { cwd: repository });
    await exec('git', ['config', 'user.name', 'Benchmark Test'], { cwd: repository });
    await exec('git', ['config', 'user.email', 'benchmark@example.com'], { cwd: repository });
    await exec('git', ['add', '.'], { cwd: repository });
    await exec('git', ['commit', '-qm', 'clean open baseline'], { cwd: repository });
    const guard = await validateEntrantBaseline({ baselinePolicy: 'open', entrantBaseline: 'HEAD', repo: repository });
    assert.equal(guard.policy, 'open');
    assert.deepEqual(guard.violations, []);
  } finally {
    await fs.rm(repository, { recursive: true, force: true });
  }
}

async function assertMissingGatesResumeFixture() {
  const runDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'pareto-rail-missing-gates-'));
  const evaluatedCommit = 'a'.repeat(40);
  try {
    await fs.writeFile(path.join(runDirectory, 'controller-state.json'), `${JSON.stringify({ checkpoints: { gates: { status: 'completed' } } }, null, 2)}\n`);
    assert.equal(await reusableGateRecord(runDirectory, evaluatedCommit), null, 'a completed gates checkpoint with no gates.json must not be reusable');
    const oldManifest = { output: { evaluated: { commit: evaluatedCommit } }, gates: [{ id: 'typecheck', status: 'failed' }], disposition: { status: 'unadjudicated' } };
    const newGateRecord = { evaluatedCommit, gates: ['typecheck', 'build', 'scope', 'floor'].map((id) => ({ id, status: 'passed' })) };
    assert.equal(manifestNeedsRefresh(oldManifest, { evaluatedCommit }, null, newGateRecord), true, 'changed gate results must refresh the manifest on resume');
    assert.deepEqual(dispositionFor({ kind: 'benchmark', passing: true, payload: null }), { status: 'unadjudicated', reasonCode: 'payload-pending' });
    await fs.mkdir(path.join(runDirectory, 'gates'), { recursive: true });
    await fs.writeFile(path.join(runDirectory, 'gates/gates.json'), `${JSON.stringify(newGateRecord)}\n`);
    assert.deepEqual(await reusableGateRecord(runDirectory, evaluatedCommit), newGateRecord);
  } finally {
    await fs.rm(runDirectory, { recursive: true, force: true });
  }
}

console.log('Benchmark controller tests passed.');
