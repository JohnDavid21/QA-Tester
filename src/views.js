import { PHRASES } from '../checks/steps.js';
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const show = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(show).join('') : v === false || v == null ? '' : esc(v));
/** Everything inserted into html`` is escaped unless it came from html`` itself. */
export const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + show(vals[i - 1]) + p));

const when = (iso) => (iso ? html`<time datetime="${iso}">${iso.slice(0, 16).replace('T', ' ')}</time>` : '–');
const words = { passed: 'Passed', failed: 'Failed', skipped: 'Skipped', error: 'Could not run', running: 'Running', queued: 'Waiting', stopped: 'Stopped', 'not run': 'Not run' };
const badge = (s) => html`<span class="badge ${s.replace(' ', '-')}">${words[s] ?? s}</span>`;
const options = (list, chosen) => list.map((o) => html`<option value="${o}" ${o === chosen ? html`selected` : ''}>${words[o] ?? o}</option>`);
const field = (label, input, hint) => html`<label class="field"><span>${label}</span>${input}${hint && html`<small>${hint}</small>`}</label>`;
const remove = (action, what) => html`<details class="remove"><summary>Delete</summary><form method="post" action="${action}"><p>${what}</p><button class="danger">Delete</button></form></details>`;

/** A form that stays folded behind its button until it is needed. */
const panel = (id, label, open, body) => html`<details class="panel" id="${id}" ${open ? html`open` : ''}><summary class="button">${label}</summary><div class="panel-body">${body}</div></details>`;

export function layout({ title, body, signedIn = true }) {
  return '<!doctype html>' + html`<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · QA Dashboard</title><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/style.css"><script src="/app.js" defer></script></head>
<body>${signedIn && html`<header class="top"><a class="brand" href="/">QA Dashboard</a><form method="post" action="/logout"><button class="plain">Log out</button></form></header>`}
<main>${body}</main></body></html>`;
}

export const signIn = ({ first, error }) => layout({
  title: first ? 'Create password' : 'Log in', signedIn: false,
  body: html`<div class="signin"><h1>${first ? 'Create your dashboard password' : 'Log in'}</h1>
${first && html`<p>This protects the test logins you save here. There is no reset, so keep it somewhere safe.</p>`}
${error && html`<p class="alert" role="alert">${error}</p>`}
<form method="post" class="stack">${field('Password', html`<input type="password" name="password" required autofocus ${first ? html`minlength="8" autocomplete="new-password"` : html`autocomplete="current-password"`}>`, first && 'At least 8 characters')}
<button class="primary">${first ? 'Create password' : 'Log in'}</button></form></div>`,
});

/** What a run of chosen test cases covers: "AUTH-01" or "3 test cases". Empty for a run of the whole project. */
const scope = (r) => (r.case_code?.includes(',') ? `${r.case_code.split(',').length} test cases` : r.case_code);
/** One small block per past run, oldest to newest. */
const history = (runs) => html`<div class="history">${runs.map((r) => html`<a href="/runs/${r.id}" class="${r.status}" aria-label="Run ${r.id}: ${words[r.status]}" title="Run ${r.id}: ${words[r.status]}"></a>`)}</div>`;

export const home = (projects) => layout({
  title: 'Projects',
  body: html`<div class="head"><h1>Projects</h1><a class="button primary" href="/projects/new">Add project</a></div>
${projects.length ? html`<ul class="rows">${projects.map((p) => html`<li><div class="grow"><a class="name" href="/projects/${p.id}">${p.name}</a><span class="mono">${p.base_url}</span></div>
${p.runs.length ? history(p.runs) : html`<span class="quiet">No runs yet</span>`}
${p.runs.length > 0 && html`<span>Last run: ${badge(p.runs.at(-1).status)}</span>`}
<span class="count">${p.bugs} open ${p.bugs === 1 ? 'bug' : 'bugs'}</span></li>`)}</ul>`
    : html`<p class="empty">Add the first app you want to test. You only need its address and a test login.</p>`}`,
});

export const projectForm = ({ p, error }) => {
  const inner = html`${error && html`<p class="alert" role="alert">${error}</p>`}
<form method="post" action="${p.id ? `/projects/${p.id}/settings` : '/projects'}" class="stack">
${field('Name', html`<input name="name" value="${p.name}" required maxlength="80">`)}
${field('Address', html`<input name="base_url" type="url" value="${p.base_url}" required placeholder="http://localhost:8000">`, 'Use a local or staging copy, not your live site.')}
${field('Login page', html`<input name="login_path" value="${p.login_path}" placeholder="/login">`, 'Leave empty if the app has no login.')}
${field('Public pages', html`<textarea name="public_pages" rows="4">${p.public_pages}</textarea>`, 'One per line, starting with /')}
${field('Pages that need a login', html`<textarea name="private_pages" rows="4" placeholder="/dashboard&#10;/admin : admin">${p.private_pages}</textarea>`, 'One per line. Add roles after a colon to limit a page, for example /admin : admin')}
<button class="primary">${p.id ? 'Save settings' : 'Add project'}</button></form>`;
  if (!p.id) return layout({ title: 'Add project', body: html`<h1>Add project</h1>${inner}` });
  return tab(p, 'settings', html`${inner}<hr>${remove(`/projects/${p.id}/delete`, 'This deletes the project with its logins, runs, test cases and bugs. Your test files stay in the tests folder.')}`);
};

function tab(p, active, body) {
  const link = (key, label) => html`<a href="/projects/${p.id}${key && '/' + key}" ${key === active ? html`aria-current="page"` : ''}>${label}</a>`;
  return layout({
    title: p.name,
    body: html`<div class="head"><div><h1>${p.name}</h1><a class="mono" href="${p.base_url}" target="_blank" rel="noreferrer">${p.base_url}</a></div>
<form method="post" action="/projects/${p.id}/run"><button class="primary">Run tests</button></form></div>
<nav class="tabs">${link('', 'Runs')}${link('logins', 'Logins')}${link('cases', 'Test cases')}${link('bugs', 'Bugs')}${link('settings', 'Settings')}</nav>${body}`,
  });
}

export const runs = (p, list) => tab(p, '', html`${list.length ? html`<div class="scroll"><table><thead><tr><th>Run</th><th>Result</th><th class="num">Passed</th><th class="num">Failed</th><th class="num">Skipped</th><th>Started</th></tr></thead>
<tbody>${list.map((r) => html`<tr><td><a href="/runs/${r.id}">#${r.id}</a>${r.case_code && html` <span class="quiet">${scope(r)} only</span>`}</td><td>${badge(r.status)}</td><td class="num">${r.passed}</td><td class="num">${r.failed}</td><td class="num">${r.skipped}</td><td>${when(r.created_at)}</td></tr>`)}</tbody></table></div>`
  : html`<p class="empty">No runs yet. Press Run tests to check the pages listed in Settings.</p>`}
<p class="after">Your own tests go in <code>tests/${p.slug}/</code>. To download a run as PDF or Markdown, open it. <a href="/projects/${p.id}/report.md">Download the whole project (Markdown)</a></p>`);

export const logins = (p, list, error) => tab(p, 'logins', html`
${error && html`<p class="alert" role="alert">${error}</p>`}
${list.length ? html`<ul class="rows">${list.map((l) => html`<li><div class="grow"><strong>${l.role}</strong><span class="mono">${l.username}</span></div>
<span class="quiet">Password saved</span>${remove(`/projects/${p.id}/logins/${l.id}/delete`, `Delete the ${l.role} login?`)}</li>`)}</ul>` : html`<p class="empty">No logins yet. Add one test account for each role in the app.</p>`}
<h2>Add or replace a login</h2><p>Use test accounts only. Passwords are encrypted and never shown again. Saving a role that already exists replaces it.</p>
<form method="post" action="/projects/${p.id}/logins" class="stack">
${field('Role', html`<input name="role" required maxlength="40" placeholder="admin">`)}
${field('Email or username', html`<input name="username" required autocomplete="off">`)}
${field('Password', html`<input name="password" type="password" required minlength="4" autocomplete="new-password">`)}
<button class="primary">Save login</button></form>`);

/** Upload form for an Excel sheet of test cases or bugs, with the result of the last upload. */
const importForm = (p, kind, n = {}) => {
  const what = kind === 'cases' ? 'test cases' : 'bugs';
  const done = n.added != null && !n.run && html`<p class="ok" role="status">Imported ${n.added} new ${n.added === 1 ? what.slice(0, -1) : what}${n.updated ? html`, updated ${n.updated}` : ''}.</p>`;
  return panel('import', 'Upload from Excel', n.error || done, html`<p>${kind === 'cases' ? 'A row with an ID that already exists updates that test case.' : 'Every row adds a new bug.'} The first row must have the column headers. <a href="/projects/${p.id}/${kind}/template.xlsx">Download the template</a></p>
${n.error && html`<p class="alert pre" role="alert">${n.error}</p>`}${done}
<form method="post" action="/projects/${p.id}/${kind}/import" enctype="multipart/form-data" class="stack">
${field('Excel file', html`<input type="file" name="file" required accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">`, '.xlsx, up to 5 MB')}
<button class="primary">Upload ${what}</button></form>`);
};

const caseFields = (c = {}) => html`${field('ID', html`<input name="code" required pattern="[A-Za-z]+-[0-9]+" placeholder="AUTH-01" value="${c.code}">`, 'Letters, a dash, then a number')}
${field('What should work', html`<input name="title" required maxlength="200" value="${c.title}">`)}
${field('Steps', html`<textarea name="steps" rows="5" placeholder="Open /login&#10;Fill Email with user@example.com&#10;Click Log in">${c.steps}</textarea>`, 'One step per line. The full list is in "Steps the browser understands", under Add a test case.')}
${field('Expected result', html`<textarea name="expected" rows="2" placeholder="Page is /dashboard&#10;See Welcome">${c.expected}</textarea>`, 'Write it as checks, like "See Welcome" or "Page is /dashboard", so it is checked by itself.')}
${field('Priority', html`<select name="priority">${options(['High', 'Medium', 'Low'], c.priority ?? 'High')}</select>`)}`;

/** Runs just this test case. While it waits or runs, a link to that run takes the button's place. */
const runOne = (p, c, f) => (c.runs === 'hand' ? ''
  : c.active ? html`<a href="/runs/${c.active.id}" data-watch="/runs/${c.active.id}/status">${badge(c.active.status)}</a>`
  : html`<form method="post" action="/projects/${p.id}/cases/${c.id}/run">${Object.entries(f).filter(([, v]) => v).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="run" aria-label="Run ${c.code}">Run</button></form>`);

const howItRuns = (c) => (c.runs === 'auto' ? html`<span class="tag auto">Runs by itself</span>`
  : c.runs === 'file' ? html`<span class="tag auto">Runs from your test file</span>`
  : html`<span class="tag">Checked by hand</span>`);

/**
 * Search and filters above a list, and a button that deletes everything the filter shows.
 * `choices` is [name, label, [[value, text], ...]] for each dropdown.
 */
const filterBar = (p, kind, { f, total }, shown, choices, runnable = 0) => {
  const what = kind === 'cases' ? ['test case', 'test cases'] : ['bug', 'bugs'];
  const word = (n) => (n === 1 ? what[0] : what[1]);
  const filtered = Object.values(f).some(Boolean);
  if (!total) return '';
  return html`<form method="get" class="filters" role="search">
<label class="field grow-f"><span>Search</span><input type="search" name="q" value="${f.q}" placeholder="${kind === 'cases' ? 'ID, title or steps' : 'Title, steps or BUG-001'}"></label>
${choices.map(([name, label, list]) => html`<label class="field"><span>${label}</span><select name="${name}" data-autofilter><option value="">All</option>${list.map(([v, t]) => html`<option value="${v}" ${f[name] === v ? html`selected` : ''}>${t}</option>`)}</select></label>`)}
<button>Search</button>${filtered && html`<a class="button plain" href="/projects/${p.id}/${kind}">Clear</a>`}</form>
<div class="listhead">${runnable > 0 && html`<form method="post" action="/projects/${p.id}/cases/run-shown">${Object.entries(f).filter(([, v]) => v).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="run">Run ${filtered ? `${runnable} shown` : `all ${runnable}`} ${word(runnable)}</button></form>`}
<span class="quiet grow-l">${filtered ? `Showing ${shown} of ${total} ${word(total)}` : `${total} ${word(total)}`}${runnable > 0 && runnable < shown && `. ${shown - runnable} checked by hand will not run.`}</span>
${kind === 'bugs' && shown > 0 && html`<span class="downloads">${['pdf', 'md'].map((ext) => html`<a class="button" href="/projects/${p.id}/bugs/report.${ext}${filtered ? '?' + new URLSearchParams(Object.entries(f).filter(([, v]) => v)) : ''}">Download ${ext === 'pdf' ? 'PDF' : 'Markdown'}</a>`)}</span>`}
${shown > 0 && html`<details class="remove"><summary>Delete all shown</summary><form method="post" action="/projects/${p.id}/${kind}/delete-all">
${Object.entries(f).filter(([, v]) => v).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<input type="hidden" name="count" value="${shown}">
<p>${filtered ? `Delete the ${shown} ${word(shown)} that match this filter?` : `Delete all ${shown} ${word(shown)} in this project?`} This cannot be undone.</p>
<button class="danger">Delete ${shown} ${word(shown)}</button></form></details>`}</div>`;
};
const deletedNote = (n, one_, many) => n?.deleted != null && html`<p class="ok" role="status">Deleted ${n.deleted} ${n.deleted === 1 ? one_ : many}.</p>`;

/** The run started for new or changed test cases. While it runs, the page reloads itself when it finishes. */
const runBanner = (n) => {
  if (!n?.run) return '';
  const { run: r, count, busy, going } = n.run, link = html`<a href="/runs/${r.id}">Run #${r.id}</a>`;
  const imported = n.added != null && html`Imported ${n.added} new test ${n.added === 1 ? 'case' : 'cases'}${n.updated ? html`, updated ${n.updated}` : ''}. `;
  if (busy) return html`<p class="ok" role="status">${imported}${link} was already running, so your changes are not in it. Press Run tests when it finishes.</p>`;
  if (going) return html`<p class="ok" role="status" data-watch="/runs/${r.id}/status">${imported}${r.status === 'queued' ? 'Waiting to run' : 'Running'} ${scope(r) || `${count} test ${count === 1 ? 'case' : 'cases'}`} in ${link}. This page updates when it finishes.</p>`;
  if (!['passed', 'failed'].includes(r.status)) return html`<p class="alert" role="status">${imported}${link}${r.case_code && ` (${scope(r)})`} ${r.status === 'stopped' ? 'was stopped' : 'could not run'}. ${r.message}</p>`;
  return html`<p class="ok" role="status">${imported}${link}${r.case_code && ` (${scope(r)})`} finished: ${r.passed} passed, ${r.failed} failed. The statuses below are saved.</p>`;
};

/** How many cases have each status. Each one is a link that shows only those. */
const tally = (p, counts, f) => html`<nav class="tally" aria-label="Show by status">${[['', 'All'], ['passed', 'Passed'], ['failed', 'Failed'], ['not run', 'Not run']].map(([s, label]) => html`<a class="${s.replace(' ', '-')}" href="/projects/${p.id}/cases?${new URLSearchParams(Object.entries({ ...f, status: s }).filter(([, x]) => x))}" ${(f.status ?? '') === s ? html`aria-current="true"` : ''}><b>${counts[s] ?? 0}</b> ${label}</a>`)}</nav>`;

const caseRow = (p, c, f, draft) => {
  const wrong = draft.id === c.id; // an edit that could not be saved: keep what was typed
  const values = wrong ? { ...c, ...draft } : c;
  return html`<li id="case-${c.id}"><div class="grow"><strong>${c.title}</strong><div class="meta"><span class="mono">${c.code}</span><span>${c.priority} priority</span>${howItRuns(c)}</div></div>
<div class="state"><form method="post" action="/projects/${p.id}/cases/${c.id}/status" class="inline" data-autosave><select name="status" class="status ${c.status.replace(' ', '-')}" aria-label="Status of ${c.code}">${options(['not run', 'passed', 'failed'], c.status)}</select><button>Set</button></form>
${c.checked_at && html`<small class="checked">${c.run_id ? html`<a href="/runs/${c.run_id}">Run #${c.run_id}</a> · ` : 'By hand · '}${when(c.checked_at)}</small>`}</div>
<div class="act">${runOne(p, c, f)}</div>
<div class="more"><details><summary>Steps</summary>${c.problem && html`<p class="quiet">Checked by hand because: ${c.problem}</p>`}
<div class="two"><div><b>Steps</b><p class="pre">${c.steps || '–'}</p></div><div><b>Expected result</b><p class="pre">${c.expected || '–'}</p></div></div></details>
<details class="edit" ${wrong ? html`open` : ''}><summary>Edit</summary><form method="post" action="/projects/${p.id}/cases/${c.id}/edit" class="stack">${caseFields(values)}
${field('Status', html`<select name="status">${options(['not run', 'passed', 'failed'], values.status)}</select>`)}
<button class="primary">Save changes</button></form></details>
${remove(`/projects/${p.id}/cases/${c.id}/delete`, `Delete ${c.code}? This cannot be undone.`)}</div></li>`;
};

export const cases = (p, list, error, notice, filter = { f: {}, total: list.length }, draft = {}) => tab(p, 'cases', html`
${error && html`<p class="alert" role="alert">${error}</p>`}${runBanner(notice)}${deletedNote(notice, 'test case', 'test cases')}
<div class="toolbar">${panel('add', 'Add a test case', (error && !draft.id) || !filter.total, html`<p>Write the steps as below and the case runs by itself each time you press Run tests.</p>
<form method="post" action="/projects/${p.id}/cases" class="stack">${caseFields(draft.id ? {} : draft)}
<button class="primary">Add test case</button></form>
<details class="help"><summary>Steps the browser understands</summary>
<p>Write one per line. Numbers like "1." at the start are fine. A case with any other kind of line is checked by hand.</p>
<div class="scroll"><table><thead><tr><th>Write</th><th>What it does</th></tr></thead><tbody>${PHRASES.map(([say, does]) => html`<tr><td class="mono">${say}</td><td>${does}</td></tr>`)}</tbody></table></div>
<p>Words in quotes are fine too: <code>Click "Log in"</code>. Each case starts in a new browser, so begin with Open or Log in. An automated test in <code>tests/${p.slug}/</code> whose name starts with the same ID runs instead of the steps.</p></details>`)}
${importForm(p, 'cases', notice)}</div>
${filter.total > 0 && tally(p, filter.counts ?? {}, filter.f)}
${filterBar(p, 'cases', filter, list.length, [
    ['status', 'Status', [['not run', 'Not run'], ['passed', 'Passed'], ['failed', 'Failed']]],
    ['priority', 'Priority', [['High', 'High'], ['Medium', 'Medium'], ['Low', 'Low']]],
    ['runs', 'How it runs', [['auto', 'By itself'], ['hand', 'By hand']]],
  ], list.filter((c) => c.runs !== 'hand').length)}
${list.length ? html`<ul class="rows cases">${list.map((c) => caseRow(p, c, filter.f, draft))}</ul>`
    : filter.total ? html`<p class="empty">No test cases match this filter.</p>` : html`<p class="empty">No test cases yet. Write down the important things this app must do.</p>`}
`);

export const bugs = (p, list, draft = {}, notice, filter = { f: {}, total: list.length }) => tab(p, 'bugs', html`
${deletedNote(notice, 'bug', 'bugs')}
<div class="toolbar">${panel('new', 'Log a bug', draft.title || draft.actual || draft.result || !filter.total, html`<form method="post" action="/projects/${p.id}/bugs" class="stack">
${draft.result && html`<input type="hidden" name="result" value="${draft.result}">`}
${field('Title', html`<input name="title" required maxlength="200" value="${draft.title}">`)}
${field('Severity', html`<select name="severity">${options(['Critical', 'High', 'Medium', 'Low'], 'Medium')}</select>`)}
${field('Steps to repeat it', html`<textarea name="steps" rows="4">${draft.steps}</textarea>`)}
${field('Expected', html`<input name="expected">`)}
${field('Actual', html`<textarea name="actual" rows="4">${draft.actual}</textarea>`)}
<button class="primary">Log bug</button></form>`)}
${importForm(p, 'bugs', notice)}</div>
${filterBar(p, 'bugs', filter, list.length, [
    ['status', 'Status', [['Open', 'Open'], ['Fixed', 'Fixed'], ["Won't fix", "Won't fix"]]],
    ['severity', 'Severity', [['Critical', 'Critical'], ['High', 'High'], ['Medium', 'Medium'], ['Low', 'Low']]],
  ])}
${list.length ? html`<ul class="rows bugs">${list.map((b) => html`<li><div class="grow"><strong>${b.title}</strong><span class="quiet">BUG-${String(b.id).padStart(3, '0')} · ${b.severity} · ${when(b.created_at)}</span>
${b.steps && html`<p class="pre">${b.steps}</p>`}${b.expected && html`<p>Expected: ${b.expected}</p>`}${b.actual && html`<p class="pre">Actual: ${b.actual}</p>`}
${b.screenshot && html`<a href="/screenshots/${b.screenshot}">View screenshot</a>`}</div>
<form method="post" action="/projects/${p.id}/bugs/${b.id}/status" class="inline" data-autosave><select name="status" aria-label="Status">${options(['Open', 'Fixed', "Won't fix"], b.status)}</select><button>Set</button></form>
${remove(`/projects/${p.id}/bugs/${b.id}/delete`, 'Delete this bug?')}</li>`)}</ul>`
    : filter.total ? html`<p class="empty">No bugs match this filter.</p>` : html`<p class="empty">No bugs logged. Add one here, or from a failed check in a run.</p>`}
`);

/** The plain reason a check failed, and the technical part that follows it (if any). */
function explain(detail) {
  const all = detail.replace(/^Error: /, '').split('\n');
  const at = all.findIndex((l) => /^\s*(expect\(|Call log:|Locator:|Expected\b|Received\b|Timeout:)/.test(l));
  return at > 0 ? { reason: all.slice(0, at).join('\n').trim(), technical: all.slice(at).join('\n').trim() } : { reason: all.join('\n') };
}
const failure = (detail) => {
  const { reason, technical } = explain(detail);
  return html`<pre class="reason">${reason}</pre>${technical && html`<details class="tech"><summary>Technical details</summary><pre>${technical}</pre></details>`}`;
};

export const runPage = (p, r, results) => {
  const busy = ['queued', 'running'].includes(r.status);
  const order = { failed: 0, skipped: 1, passed: 2 };
  return tab(p, '', html`<div class="head" ${busy ? html`data-watch="/runs/${r.id}/status"` : ''}><h2>Run #${r.id}${r.case_code && ` · ${scope(r)} only`} ${badge(r.status)}</h2>
${busy ? html`<form method="post" action="/runs/${r.id}/stop"><button>Stop</button></form>`
    : html`<div class="downloads"><a class="button" href="/runs/${r.id}/report.pdf">Download PDF</a><a class="button" href="/runs/${r.id}/report.md">Download Markdown</a></div>`}</div>
${busy ? html`<p role="status">Checking the app. This page updates when the run finishes.</p>` : results.length ? html`<div class="tally"><span class="passed"><b>${r.passed}</b> Passed</span><span class="failed"><b>${r.failed}</b> Failed</span><span><b>${r.skipped}</b> Skipped</span></div>` : ''}
${r.message && html`<pre class="alert">${r.message}</pre>`}
<ul class="rows results">${[...results].sort((a, b) => order[a.status] - order[b.status]).map((x) => html`<li><div class="grow"><strong>${x.title}</strong>
${x.status === 'skipped' && x.detail && html`<p class="quiet">${x.detail}</p>`}
${x.status === 'failed' && html`${failure(x.detail)}${x.screenshot && html`<a href="/screenshots/${x.screenshot}"><img src="/screenshots/${x.screenshot}" alt="The page when this check failed" loading="lazy"></a>`}
<a class="button" href="/projects/${p.id}/bugs?result=${x.id}#new">Log as bug</a>`}</div>
<span class="quiet num">${(x.duration / 1000).toFixed(1)}s</span>${badge(x.status)}</li>`)}</ul>`);
};

export const message = (title, text) => layout({ title, body: html`<h1>${title}</h1><p>${text}</p><p><a href="/">Back to projects</a></p>` });
