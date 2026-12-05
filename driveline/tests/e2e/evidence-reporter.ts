/**
 * Writes the record of a run, one folder per sheet case:
 *
 *   <evidence>/cases/<ID>/record.md        what the sheet asks, how the test was made, every step and
 *                                           check per browser, Claude's screenshot verdicts, the files
 *   <evidence>/cases/<ID>/<project>/        video.webm, trace.zip, screenshots, AI check screenshots
 *   <evidence>/summary.md                  one line per case and browser, with the Claude API cost
 *   <evidence>/sheet-update.json           Status / Actual result / Date per case, for the sheet
 *
 * The HTML report (<evidence>/report) and results.json hold the same runs in Playwright's own format.
 */
import type { FullConfig, FullResult, Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter';
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { CASES, GENERATED, SHEET } from './cases';

interface AiRecord {
  verdict: string;
  question: string;
  reason: string;
  observed: string;
  model: string;
  servedBy?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  ms?: number;
  screenshot?: string;
}

interface RunRecord {
  caseId: string;
  title: string;
  project: string;
  folder: string;
  file: string;
  status: TestResult['status'];
  ms: number;
  steps: string[];
  errors: string[];
  files: { label: string; path: string }[];
  ai: AiRecord[];
  annotations: { type: string; description?: string }[];
}

const ANSI = /\u001b\[[0-9;]*m/g;
const clean = (s: string) => s.replace(ANSI, '').trim();
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const mark = (status: string) => (status === 'passed' ? '✓' : status === 'skipped' ? '–' : '✗');

class EvidenceReporter implements Reporter {
  private runs: RunRecord[] = [];
  private folder: string;
  private started = new Date();
  private config!: FullConfig;

  constructor(options: { folder: string }) {
    this.folder = resolve(options.folder);
  }

  onBegin(config: FullConfig) {
    this.config = config;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const caseId = /^([A-Z]{3}-\d{2})/.exec(test.title)?.[1] ?? 'OTHER';
    const project = test.parent.project()?.name ?? 'default';
    const variant = test.tags.includes('@stagehand') ? '-stagehand' : '';
    const folder = join(this.folder, 'cases', caseId, project + variant);
    mkdirSync(folder, { recursive: true });

    const files: RunRecord['files'] = [];
    const ai: AiRecord[] = [];
    const aiShots: string[] = [];
    let shot = 0;
    for (const a of result.attachments) {
      let name = a.name;
      if (a.name === 'screenshot') name = `screenshot-${++shot}${extname(a.path ?? '') || '.png'}`;
      else if (a.name === 'video') name = 'video.webm';
      else if (a.name === 'trace') name = 'trace.zip';
      const target = join(folder, basename(name));
      if (a.path && existsSync(a.path)) copyFileSync(a.path, target);
      else if (a.body) writeFileSync(target, a.body);
      else continue;
      if (/^ai-check-\d+\.json$/.test(a.name) && a.body) ai.push(JSON.parse(a.body.toString()));
      if (/^ai-check-\d+-screenshot/.test(a.name)) aiShots.push(relative(join(this.folder, 'cases', caseId), target));
      files.push({ label: name, path: relative(join(this.folder, 'cases', caseId), target) });
    }
    ai.forEach((v, i) => (v.screenshot = aiShots[i]));

    const steps: string[] = [];
    let repeat = { key: '', count: 0, index: -1 };
    const walk = (list: TestStep[], depth: number) => {
      for (const s of list) {
        if (s.category !== 'test.step' && s.category !== 'expect') continue;
        const status = s.error ? 'failed' : 'passed';
        const err = s.error?.message ? ` — ${clean(s.error.message).split('\n')[0].slice(0, 220)}` : '';
        const key = `${depth}|${status}|${s.title}|${err}`;
        if (key === repeat.key && !s.steps.length) {
          // The same check again (a waiting check retrying): one line with a count instead of many.
          repeat.count++;
          steps[repeat.index] = steps[repeat.index].replace(/( × \d+)?$/, ` × ${repeat.count}`);
          continue;
        }
        steps.push(`${'  '.repeat(depth)}- ${mark(status)} ${s.title} (${secs(s.duration)})${err}`);
        repeat = { key, count: 1, index: steps.length - 1 };
        walk(s.steps, depth + 1);
      }
    };
    walk(result.steps, 0);

    this.runs.push({
      caseId,
      title: test.title,
      project: project + variant,
      folder,
      file: relative(process.cwd(), test.location.file),
      status: result.status,
      ms: result.duration,
      steps,
      errors: result.errors.map((e) => clean(e.message ?? String(e.value ?? '')).split('\n').slice(0, 6).join('\n')),
      files,
      ai,
      // Notes added while a test runs show up on both the test and the result: keep one of each.
      annotations: [...new Map(test.annotations.concat(result.annotations ?? []).map((a) => [`${a.type}\n${a.description ?? ''}`, a])).values()],
    });
  }

  onEnd(result: FullResult) {
    if (!this.runs.length) return; // nothing ran (for example --list)
    const commit = sh('git rev-parse --short HEAD');
    const runId = process.env.DL_RUN_ID ?? '';
    const target = String(this.config.metadata?.['target'] ?? '');
    const baseURL = String(this.config.metadata?.['baseURL'] ?? '');
    const date = this.started.toISOString().slice(0, 10);
    const byCase = new Map<string, RunRecord[]>();
    for (const r of this.runs) byCase.set(r.caseId, [...(byCase.get(r.caseId) ?? []), r]);

    const sheetRows: object[] = [];
    const summary: string[] = [
      `# Test run ${runId} (${target})`,
      '',
      `Site: ${baseURL} · Started ${this.started.toLocaleString('en-GB', { timeZone: 'Europe/London' })} · Took ${secs(result.duration)} · Overall: ${result.status}`,
      `Code: commit ${commit}${sh('git status --porcelain tests/e2e playwright.config.ts') ? ' (test files not committed yet)' : ''}`,
      '',
      '| Case | Browser | Result | Time | Claude checks | Claude cost |',
      '|---|---|---|---|---|---|',
    ];
    let totalCost = 0;
    let totalChecks = 0;

    for (const [id, runs] of [...byCase.entries()].sort()) {
      const c = CASES[id];
      const status = caseStatus(runs);
      const spec = runs[0]?.file ?? '';
      const specState = sh(`git status --porcelain ${spec}`) ? `not committed yet (base commit ${commit})` : `commit ${commit}`;
      const lines: string[] = [
        `# ${id} · ${c?.title ?? runs[0].title}`,
        '',
        `**Result: ${status}** · run ${runId} · ${target} (${baseURL}) · ${date}`,
        '',
        '## What the sheet asks',
        '',
        `Sheet: [${SHEET.title}](${SHEET.url}) › ${SHEET.tab}, row ${c?.row} (revision ${SHEET.revision}, read ${SHEET.readOn})`,
        `Area: ${c?.area} · Priority: ${c?.priority} · Where to run: ${c?.whereToRun} · Devices: ${c?.devices}`,
        '',
        '**Steps**',
        '',
        c?.steps ?? '',
        '',
        '**Expected result**',
        '',
        c?.expected ?? '',
        '',
        `**Test data / setup:** ${c?.setup ?? ''}`,
        ...(c?.knownIssue ? ['', `**Known issue when written:** ${c.knownIssue}`] : []),
        '',
        '## How this test was made',
        '',
        `Generated by ${GENERATED.by} on ${GENERATED.on} from ${GENERATED.from}.`,
        `Spec file: \`${spec}\` (${specState}).`,
        `Reviewed by: ${GENERATED.reviewedBy ?? 'not reviewed yet — AI-written tests need a person to review them before they count'}.`,
        '',
        '## What happened, per browser',
      ];
      for (const r of runs.sort((a, b) => a.project.localeCompare(b.project))) {
        const cost = r.ai.reduce((s, v) => s + (v.costUsd ?? 0), 0);
        totalCost += cost;
        totalChecks += r.ai.filter((v) => v.verdict !== 'skipped').length;
        const skipNote = r.annotations.find((a) => a.type === 'skip')?.description;
        lines.push('', `### ${r.project} — ${r.status} in ${secs(r.ms)}`, '');
        if (skipNote) lines.push(`Skipped: ${skipNote}`, '');
        if (r.steps.length) lines.push('Steps and checks:', '', ...r.steps, '');
        const seen = r.annotations.filter((a) => ['measured', 'found', 'note'].includes(a.type) && a.description);
        if (seen.length) lines.push('What the test measured and found:', '', ...seen.map((a) => `- ${a.type === 'found' ? 'Found: ' : a.type === 'note' ? 'Note: ' : ''}${a.description}`), '');
        if (r.errors.length) lines.push('Failure:', '', '```', ...r.errors, '```', '');
        if (r.ai.length) {
          lines.push('Claude screenshot checks:', '');
          for (const v of r.ai) {
            const tokens = v.inputTokens !== undefined ? ` · ${v.inputTokens} in / ${v.outputTokens} out tokens · $${(v.costUsd ?? 0).toFixed(4)} · ${secs(v.ms ?? 0)}` : '';
            lines.push(`- **${v.verdict.toUpperCase()}** — ${v.question}`);
            lines.push(`  - Reason: ${v.reason}${v.observed ? ` Saw: ${v.observed}` : ''}`);
            lines.push(`  - Model: ${v.servedBy ?? v.model}${tokens}${v.screenshot ? ` · [screenshot sent](${v.screenshot})` : ''}`);
          }
          lines.push('');
        }
        const guard = r.annotations.find((a) => a.type === 'live guard')?.description;
        if (guard) lines.push(`Live-site guard: ${guard} (see live-guard-blocked.txt).`, '');
        const media = r.files.filter((f) => !/^ai-check-/.test(f.label));
        if (media.length) lines.push(`Files: ${media.map((f) => `[${f.label}](${f.path})`).join(' · ')}`);
        if (r.files.some((f) => f.label === 'trace.zip')) lines.push('', `Open the trace with \`npx playwright show-trace ${relative(process.cwd(), join(r.folder, 'trace.zip'))}\`.`);
        summary.push(
          `| ${id} | ${r.project} | ${r.status} | ${secs(r.ms)} | ${r.ai.map((v) => v.verdict).join(', ') || '—'} | ${cost ? `$${cost.toFixed(4)}` : '—'} |`,
        );
      }
      const dir = join(this.folder, 'cases', id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'record.md'), lines.join('\n') + '\n');
      sheetRows.push({
        id,
        row: c?.row,
        status,
        actual: actualText(runs, relative(process.cwd(), join(dir, 'record.md'))),
        testedBy: `Playwright Test (run ${runId})`,
        date,
      });
    }
    summary.push('', `Claude screenshot checks run: ${totalChecks} · total cost $${totalCost.toFixed(4)}`);
    writeFileSync(join(this.folder, 'summary.md'), summary.join('\n') + '\n');
    writeFileSync(join(this.folder, 'sheet-update.json'), JSON.stringify(sheetRows, null, 2) + '\n');
    console.log(`\nEvidence: ${relative(process.cwd(), this.folder)} (summary.md, cases/<ID>/record.md, report/index.html)`);
  }

  printsToStdio() {
    return false;
  }
}

function caseStatus(runs: RunRecord[]): 'Pass' | 'Fail' | 'Blocked' {
  if (runs.some((r) => r.status === 'failed' || r.status === 'timedOut' || r.status === 'interrupted')) return 'Fail';
  if (runs.every((r) => r.status === 'skipped')) return 'Blocked';
  return 'Pass';
}

function actualText(runs: RunRecord[], record: string): string {
  const failed = runs.filter((r) => r.status !== 'passed' && r.status !== 'skipped');
  const passed = runs.filter((r) => r.status === 'passed').map((r) => r.project);
  const skipped = runs.filter((r) => r.status === 'skipped').map((r) => r.project);
  const parts: string[] = [];
  if (passed.length) parts.push(`Passed on ${passed.join(', ')}.`);
  for (const r of failed) parts.push(`Failed on ${r.project}: ${(r.errors[0] ?? r.status).split('\n')[0].slice(0, 180)}`);
  if (skipped.length) parts.push(`Skipped on ${skipped.join(', ')}.`);
  const ai = runs.flatMap((r) => r.ai);
  if (ai.length) {
    const counts = ai.reduce<Record<string, number>>((m, v) => ((m[v.verdict] = (m[v.verdict] ?? 0) + 1), m), {});
    parts.push(
      counts['skipped'] === ai.length
        ? 'Claude screenshot checks not run (no API key yet).'
        : `Claude screenshot checks: ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}.`,
    );
  }
  parts.push(`Evidence: ${record}`);
  return parts.join(' ');
}

function sh(cmd: string): string {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export default EvidenceReporter;
