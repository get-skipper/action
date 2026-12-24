import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_LISTED = 100; // GitHub rejects comments over 65536 characters

export const marker = (sheet) => `<!-- skipper-action:${encodeURIComponent(sheet)} -->`;

// IDs come from the spreadsheet: keep them inside one code span.
const code = (id) => `\`${id.replace(/[`\r\n]+/g, ' ').slice(0, 300)}\``;

function list(title, tests) {
  if (!tests.length) return [`### ${title} (0)`, '', 'None.', ''];
  const lines = tests.slice(0, MAX_LISTED).map((t) => `- ${code(t.testId)} until ${t.disabledUntil}`);
  if (tests.length > MAX_LISTED) lines.push(`- …and ${tests.length - MAX_LISTED} more`);
  return [`### ${title} (${tests.length})`, '', ...lines, ''];
}

export function render(report, sheet, now = new Date()) {
  // "disabledUntil" covers the whole UTC day, so today + 6 is the last day ending within a week.
  const weekEnd = new Date(now.getTime() + 6 * 86_400_000).toISOString().slice(0, 10);
  const problems = report.checks.filter((c) => c.status === 'error' || c.status === 'warning');
  const lines = [marker(sheet), `## Skipper${sheet ? `: ${code(sheet)}` : ''}`, ''];
  for (const c of problems) lines.push(`- ${c.status === 'error' ? '❌' : '⚠️'} ${c.name}: ${c.status}`);
  if (problems.length) lines.push('');
  else lines.push('✅ All doctor checks passed.', '');
  if (report.errors) {
    lines.push('The test lists are unavailable because doctor reported errors. See the job log.', '');
  } else {
    const suppressed = report.suppressed ?? [];
    lines.push(...list('Expiring this week', suppressed.filter((t) => t.disabledUntil <= weekEnd)));
    lines.push(...list('Suppressed tests', suppressed));
  }
  return lines.join('\n');
}

export async function upsertComment({ api, repo, number, token, body, sheet, fetch = globalThis.fetch }) {
  const call = async (path, method = 'GET', payload) => {
    const res = await fetch(`${api}/repos/${repo}/issues/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
      body: payload && JSON.stringify(payload),
    });
    if (!res.ok) throw Object.assign(new Error(`GitHub API ${method} ${path}: HTTP ${res.status}`), { status: res.status });
    return res.json();
  };
  for (let page = 1; ; page++) {
    const comments = await call(`${number}/comments?per_page=100&page=${page}`);
    const mine = comments.find((c) => c.user?.type === 'Bot' && c.body?.startsWith(marker(sheet)));
    if (mine) return call(`comments/${mine.id}`, 'PATCH', { body });
    if (comments.length < 100) return call(`${number}/comments`, 'POST', { body });
  }
}

function runDoctor() {
  const bin = join(process.env.RUNNER_TEMP, 'skipper-doctor');
  try {
    return execFileSync(bin, ['--json', '--list-suppressed'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  } catch (err) {
    // Exit 1 means warnings or errors; the report is still on stdout.
    if (err.status === 1) return err.stdout;
    throw err;
  }
}

async function main() {
  const env = process.env;
  const report = JSON.parse(runDoctor());
  const sheet = env.SKIPPER_SHEET_NAME ?? '';
  const body = render(report, sheet);
  appendFileSync(env.GITHUB_STEP_SUMMARY, `${body}\n`);

  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const number = event.pull_request?.number;
  if (number) {
    try {
      await upsertComment({ api: env.GITHUB_API_URL, repo: env.GITHUB_REPOSITORY, number, token: env.GITHUB_TOKEN, body, sheet });
    } catch (err) {
      if (err.status !== 403) throw err;
      console.log('::warning::Cannot comment on this pull request (fork, or missing "pull-requests: write"). See the job summary.');
    }
  }
  // Warnings do not fail the job: a read-only (Viewer) account always has one.
  if (report.errors) {
    console.log(`::error::Skipper doctor found ${report.errors} error(s).`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
