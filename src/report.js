import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { SHOTS } from './paths.js';
import { html } from './views.js';

const shot = (file) => {
  const full = file && path.join(SHOTS, file);
  return full && fs.existsSync(full) ? `data:image/png;base64,${fs.readFileSync(full).toString('base64')}` : null;
};
const day = (iso) => (iso ? iso.slice(0, 16).replace('T', ' ') + ' UTC' : '–');
const WORD = { passed: 'Passed', failed: 'Failed', skipped: 'Skipped' };

/** Sorts a run's results into test cases, other checks and failures. */
function split(results, cases) {
  const byCode = new Map(cases.map((c) => [c.code, c]));
  const rows = results.map((x) => ({ ...x, code: x.title.match(/^([A-Za-z]+-\d+)\b/)?.[1].toUpperCase() }));
  // One row per test case. A skipped test with the same ID (like a test.skip in your own file) does not replace a real result.
  const best = new Map();
  for (const x of rows) if (x.code && byCode.has(x.code) && (!best.has(x.code) || best.get(x.code).status === 'skipped')) best.set(x.code, x);
  const caseRows = [...best.values()];
  return {
    byCode, caseRows,
    other: rows.filter((x) => !caseRows.includes(x)),
    failed: rows.filter((x) => x.status === 'failed'),
    notRun: cases.filter((c) => !caseRows.some((x) => x.code === c.code)),
  };
}

/** The same report as Markdown. Screenshots are named, since a .md file cannot hold them. */
export function runMarkdown(p, r, results, cases) {
  const { byCode, caseRows, other, failed, notRun } = split(results, cases);
  const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>') || '-';
  const out = [
    `# Test run report: ${p.name}`, '',
    `- Run: #${r.id}`, `- Address: ${p.base_url}`, `- Started: ${day(r.created_at)}`, `- Finished: ${day(r.finished_at)}`,
    `- Result: ${WORD[r.status] ?? r.status} (${r.passed} passed, ${r.failed} failed, ${r.skipped} skipped)`,
    `- Test cases in this run: ${caseRows.length} of ${cases.length}`, '',
  ];
  if (r.message) out.push('```', r.message, '```', '');
  out.push('## Test cases', '');
  if (caseRows.length) {
    out.push('| ID | Test case | Steps | Expected | Priority | Result |', '|---|---|---|---|---|---|');
    for (const x of caseRows) {
      const c = byCode.get(x.code);
      out.push(`| ${[c.code, c.title, c.steps, c.expected, c.priority, WORD[x.status] ?? x.status].map(cell).join(' | ')} |`);
    }
  } else out.push('No test cases ran in this run.');
  if (notRun.length) out.push('', `Not in this run (checked by hand or added later): ${notRun.map((c) => c.code).join(', ')}`);
  if (failed.length) {
    out.push('', '## Failures', '');
    for (const x of failed) {
      out.push(`### ${x.title}`, '', '```', x.detail || '-', '```', '');
      if (x.screenshot) out.push(`Screenshot: http://localhost:${process.env.PORT ?? 4600}/screenshots/${x.screenshot}`, '');
    }
  }
  if (other.length) {
    out.push('', '## Other checks', '', '| Check | Result |', '|---|---|');
    for (const x of other) out.push(`| ${cell(x.title)} | ${WORD[x.status] ?? x.status} |`);
  }
  return out.join('\n') + '\n';
}

/** The page that becomes the PDF: summary, test cases of this run, failures with screenshots, then built-in checks. */
function reportHtml(p, r, results, cases) {
  const { byCode, caseRows, other, failed, notRun } = split(results, cases);
  const mark = (s) => html`<span class="st ${s}">${WORD[s] ?? s}</span>`;

  return '<!doctype html>' + html`<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; } body { font: 10.5pt/1.45 "Segoe UI", system-ui, sans-serif; color: #17212b; margin: 0; }
  h1 { font-size: 19pt; margin: 0 0 4px; } h2 { font-size: 13pt; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #1f4e79; color: #1f4e79; }
  .meta { color: #566472; margin: 0 0 14px; } .meta b { color: #17212b; }
  .tiles { display: flex; gap: 10px; margin: 12px 0; } .tile { flex: 1; border: 1px solid #d6dde4; border-radius: 6px; padding: 8px 12px; }
  .tile b { display: block; font-size: 17pt; } .tile.p b { color: #1b7a4b; } .tile.f b { color: #b3261e; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #d6dde4; }
  th { font-size: 9pt; color: #566472; background: #f4f6f8; } tr { break-inside: avoid; }
  .mono { font-family: Consolas, monospace; font-size: 9pt; white-space: nowrap; } h2 { break-after: avoid; } .pre { white-space: pre-wrap; } .q { color: #566472; font-size: 9pt; }
  .st { font-weight: 700; white-space: nowrap; } .st.passed { color: #1b7a4b; } .st.failed { color: #b3261e; } .st.skipped { color: #566472; }
  .fail { break-inside: avoid; border: 1px solid #e3b4b0; border-left: 4px solid #b3261e; border-radius: 6px; padding: 8px 12px; margin: 0 0 12px; }
  .fail pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 8.5pt/1.4 Consolas, monospace; background: #f4f6f8; padding: 8px; border-radius: 4px; margin: 6px 0; }
  .fail img { max-width: 100%; max-height: 200px; object-fit: cover; object-position: top left; border: 1px solid #d6dde4; border-radius: 4px; display: block; margin-top: 6px; }
  </style></head><body>
<h1>Test run report: ${p.name}</h1>
<p class="meta">Run <b>#${r.id}</b> · Address <b>${p.base_url}</b> · Started <b>${day(r.created_at)}</b> · Finished <b>${day(r.finished_at)}</b> · Result <b>${WORD[r.status] ?? r.status}</b></p>
<div class="tiles"><div class="tile p"><b>${r.passed}</b>passed</div><div class="tile f"><b>${r.failed}</b>failed</div><div class="tile"><b>${r.skipped}</b>skipped</div>
<div class="tile"><b>${caseRows.length} of ${cases.length}</b>test cases in this run</div></div>
${r.message && html`<div class="fail"><pre>${r.message}</pre></div>`}

<h2>Test cases</h2>
${caseRows.length ? html`<table><thead><tr><th>ID</th><th>Test case</th><th>Steps</th><th>Expected</th><th>Priority</th><th>Result</th></tr></thead><tbody>
${caseRows.map((x) => { const c = byCode.get(x.code); return html`<tr><td class="mono">${c.code}</td><td>${c.title}</td><td class="pre">${c.steps}</td><td class="pre">${c.expected}</td><td>${c.priority}</td><td>${mark(x.status)}<div class="q">${(x.duration / 1000).toFixed(1)}s</div></td></tr>`; })}
</tbody></table>` : html`<p class="q">No test cases ran in this run.</p>`}
${notRun.length > 0 && html`<p class="q">Not in this run (checked by hand or added later): ${notRun.map((c) => c.code).join(', ')}</p>`}

${failed.length > 0 && html`<h2>Failures</h2>${failed.map((x) => html`<div class="fail"><b>${x.title}</b><pre>${x.detail}</pre>${shot(x.screenshot) && html`<img src="${shot(x.screenshot)}" alt="">`}</div>`)}`}

${other.length > 0 && html`<h2>Other checks</h2><table><thead><tr><th>Check</th><th>Result</th></tr></thead><tbody>
${other.map((x) => html`<tr><td>${x.title}${x.status === 'skipped' && x.detail && html`<div class="q">${x.detail}</div>`}</td><td>${mark(x.status)}</td></tr>`)}</tbody></table>`}
</body></html>`;
}

/** Renders a report page to an A4 PDF with the same Chromium the tests use. */
async function toPdf(page_html, footer) {
  const browser = await chromium.launch(process.env.QA_BROWSER_PATH ? { executablePath: process.env.QA_BROWSER_PATH } : {});
  try {
    const page = await browser.newPage();
    // The report is built here and has no links to load, so it never reaches the network.
    await page.route('**/*', (route) => route.abort());
    await page.setContent(page_html, { waitUntil: 'load' });
    return await page.pdf({
      format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '12mm', right: '12mm' },
      displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="font-size:8px;color:#566472;width:100%;padding:0 12mm;display:flex;justify-content:space-between"><span>${String(html`${footer}`)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
    });
  } finally {
    await browser.close();
  }
}

export const runPdf = (p, r, results, cases) => toPdf(reportHtml(p, r, results, cases), `QA Dashboard · Run #${r.id}`);

// ---- Bugs ----
const bugId = (b) => `BUG-${String(b.id).padStart(3, '0')}`;
const SEV = { Critical: 0, High: 1, Medium: 2, Low: 3 };
/** Open bugs first, then by severity, newest first. */
const ordered = (bugs) => [...bugs].sort((a, b) => (a.status !== 'Open') - (b.status !== 'Open') || SEV[a.severity] - SEV[b.severity] || b.id - a.id);
const filterText = (f) => Object.entries(f).filter(([, v]) => v).map(([k, v]) => (k === 'q' ? `search "${v}"` : `${k} ${v}`)).join(', ');

export function bugsMarkdown(p, list, f) {
  const bugs = ordered(list);
  const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>') || '-';
  const count = (s) => bugs.filter((b) => b.status === s).length;
  const out = [`# Bug report: ${p.name}`, '', `- Address: ${p.base_url}`, `- Created: ${day(new Date().toISOString())}`,
    `- Bugs: ${bugs.length} (${count('Open')} open, ${count('Fixed')} fixed, ${count("Won't fix")} won't fix)`];
  if (filterText(f)) out.push(`- Filter: ${filterText(f)}`);
  out.push('', '| ID | Title | Severity | Status | Logged |', '|---|---|---|---|---|');
  for (const b of bugs) out.push(`| ${[bugId(b), b.title, b.severity, b.status, day(b.created_at)].map(cell).join(' | ')} |`);
  for (const b of bugs) {
    out.push('', `## ${bugId(b)}: ${b.title}`, '', `Severity: ${b.severity} | Status: ${b.status} | Logged: ${day(b.created_at)}`, '',
      '**Steps to repeat it**', '', b.steps || '-', '', `**Expected:** ${b.expected || '-'}`, '', '**Actual**', '', '```', b.actual || '-', '```');
    if (b.screenshot) out.push('', `Screenshot: http://localhost:${process.env.PORT ?? 4600}/screenshots/${b.screenshot}`);
  }
  return out.join('\n') + '\n';
}

function bugsHtml(p, list, f) {
  const bugs = ordered(list);
  const count = (s) => bugs.filter((b) => b.status === s).length;
  return '<!doctype html>' + html`<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; } body { font: 10.5pt/1.45 "Segoe UI", system-ui, sans-serif; color: #17212b; margin: 0; }
  h1 { font-size: 19pt; margin: 0 0 4px; } h2 { font-size: 13pt; margin: 22px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #1f4e79; color: #1f4e79; break-after: avoid; }
  .meta { color: #566472; margin: 0 0 14px; } .meta b { color: #17212b; }
  .tiles { display: flex; gap: 10px; margin: 12px 0; } .tile { flex: 1; border: 1px solid #d6dde4; border-radius: 6px; padding: 8px 12px; } .tile b { display: block; font-size: 17pt; }
  .tile.o b { color: #b3261e; } .tile.x b { color: #1b7a4b; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #d6dde4; }
  th { font-size: 9pt; color: #566472; background: #f4f6f8; } tr { break-inside: avoid; } .mono { font-family: Consolas, monospace; font-size: 9pt; white-space: nowrap; }
  .sev { font-weight: 700; } .sev.Critical { color: #8c1d18; } .sev.High { color: #b3261e; } .sev.Medium { color: #8a5a00; } .sev.Low { color: #566472; }
  .bug { break-inside: avoid; border: 1px solid #d6dde4; border-left: 4px solid #1f4e79; border-radius: 6px; padding: 10px 14px; margin: 0 0 12px; }
  .bug.Open { border-left-color: #b3261e; } .bug h3 { margin: 0 0 2px; font-size: 11.5pt; } .q { color: #566472; font-size: 9pt; } .label { font-weight: 700; margin: 8px 0 2px; }
  .pre { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; } pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 8.5pt/1.4 Consolas, monospace; background: #f4f6f8; padding: 8px; border-radius: 4px; margin: 0; }
  img { max-width: 100%; max-height: 220px; object-fit: cover; object-position: top left; border: 1px solid #d6dde4; border-radius: 4px; display: block; margin-top: 8px; }
  </style></head><body>
<h1>Bug report: ${p.name}</h1>
<p class="meta">Address <b>${p.base_url}</b> · Created <b>${day(new Date().toISOString())}</b>${filterText(f) && html` · Filter <b>${filterText(f)}</b>`}</p>
<div class="tiles"><div class="tile"><b>${bugs.length}</b>bugs</div><div class="tile o"><b>${count('Open')}</b>open</div><div class="tile x"><b>${count('Fixed')}</b>fixed</div><div class="tile"><b>${count("Won't fix")}</b>won't fix</div></div>
${bugs.length ? html`<h2>Summary</h2><table><thead><tr><th>ID</th><th>Title</th><th>Severity</th><th>Status</th><th>Logged</th></tr></thead><tbody>
${bugs.map((b) => html`<tr><td class="mono">${bugId(b)}</td><td>${b.title}</td><td><span class="sev ${b.severity}">${b.severity}</span></td><td>${b.status}</td><td class="q">${day(b.created_at)}</td></tr>`)}</tbody></table>
<h2>Details</h2>${bugs.map((b) => html`<div class="bug ${b.status}"><h3>${bugId(b)}: ${b.title}</h3><div class="q"><span class="sev ${b.severity}">${b.severity}</span> · ${b.status} · Logged ${day(b.created_at)}</div>
${b.steps && html`<div class="label">Steps to repeat it</div><p class="pre">${b.steps}</p>`}${b.expected && html`<div class="label">Expected</div><p class="pre">${b.expected}</p>`}
${b.actual && html`<div class="label">Actual</div><pre>${b.actual}</pre>`}${shot(b.screenshot) && html`<img src="${shot(b.screenshot)}" alt="">`}</div>`)}`
    : html`<p class="q">No bugs match.</p>`}
</body></html>`;
}

export const bugsPdf = (p, bugs, f) => toPdf(bugsHtml(p, bugs, f), `QA Dashboard · Bugs · ${p.name}`);
