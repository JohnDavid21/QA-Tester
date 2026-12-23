import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SHOTS } from './src/paths.js';
import multer from 'multer';
import { all, one, run, now, tx } from './src/db.js';
import { template, readSheet, choose } from './src/excel.js';
import { runPdf, runMarkdown, bugsPdf, bugsMarkdown } from './src/report.js';
import { encrypt, hashPassword, checkPassword } from './src/crypto.js';
import { startRun, activeRun, codesOf, stopRun, stopAll, lines, parsePrivate, idsInTestFiles, runnableCases } from './src/runner.js';
import { parseCase } from './checks/steps.js';
import * as view from './src/views.js';

const PORT = Number(process.env.PORT ?? 4600);
const app = express();
app.disable('x-powered-by');

// This dashboard holds passwords, so it only answers to this computer.
app.use((req, res, next) => {
  const hosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
  if (!hosts.includes(req.headers.host)) return res.status(403).send('Open the dashboard at http://localhost:' + PORT);
  // Other local apps share "localhost", so every change must come from the dashboard's own pages.
  if (req.method !== 'GET' && req.headers.origin !== `http://${req.headers.host}`) return res.status(403).send('Request refused.');
  res.set({
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store',
  });
  next();
});
app.use(express.static(path.join(ROOT, 'public')));
app.use(express.urlencoded({ extended: false, limit: '200kb' }));

// ---- Log in ----
const sessions = new Set();
const savedPassword = () => one(`SELECT value FROM settings WHERE name='password'`)?.value;
const sidOf = (req) => /(?:^|;\s*)qa_sid=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
function openSession(res) {
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.add(sid);
  res.cookie('qa_sid', sid, { httpOnly: true, sameSite: 'strict' });
  res.redirect('/');
}
app.get('/login', (req, res) => res.send(view.signIn({ first: !savedPassword() })));
app.post('/login', async (req, res) => {
  const password = String(req.body.password ?? '');
  const saved = savedPassword();
  if (!saved) {
    if (password.length < 8) return res.status(422).send(view.signIn({ first: true, error: 'Use at least 8 characters.' }));
    run(`INSERT INTO settings (name, value) VALUES ('password', ?)`, hashPassword(password));
    return openSession(res);
  }
  if (checkPassword(password, saved)) return openSession(res);
  await new Promise((r) => setTimeout(r, 1000));
  res.status(401).send(view.signIn({ error: 'That password is not right.' }));
});
app.use((req, res, next) => (sessions.has(sidOf(req)) ? next() : res.redirect('/login')));
app.post('/logout', (req, res) => { sessions.delete(sidOf(req)); res.redirect('/login'); });

// ---- Projects ----
const text = (v) => String(v ?? '').trim();
const pick = (v, list, fallback) => (list.includes(v) ? v : fallback);

app.param('id', (req, res, next, id) => {
  req.project = one('SELECT * FROM projects WHERE id=?', Number(id) || 0);
  req.project ? next() : res.status(404).send(view.message('Not found', 'That project does not exist.'));
});
app.param('run', (req, res, next, id) => {
  req.run = one('SELECT * FROM runs WHERE id=?', Number(id) || 0);
  req.run ? next() : res.status(404).send(view.message('Not found', 'That run does not exist.'));
});

function readProject(body) {
  const p = {
    name: text(body.name), base_url: text(body.base_url).replace(/\/+$/, ''), login_path: text(body.login_path),
    public_pages: lines(text(body.public_pages)).join('\n'), private_pages: lines(text(body.private_pages)).join('\n'),
  };
  let error;
  let address;
  try { address = new URL(p.base_url); } catch { /* reported below */ }
  if (!p.name) error = 'Enter a name.';
  else if (!address || !/^https?:$/.test(address.protocol)) error = 'Enter an address that starts with http:// or https://';
  else if (address.username || address.search || address.hash) error = 'Enter only the site address, without a login, ? or #.';
  else {
    const bad = [p.login_path || '/', ...lines(p.public_pages), ...parsePrivate(p.private_pages).map((x) => x.path)].find((x) => !x.startsWith('/') || /\s/.test(x));
    if (bad) error = `Pages must start with / and have no spaces. Check: ${bad}`;
  }
  return { p, error };
}

app.get('/', (req, res) => {
  const projects = all('SELECT * FROM projects ORDER BY name').map((p) => ({
    ...p,
    runs: all('SELECT id, status FROM runs WHERE project_id=? ORDER BY id DESC LIMIT 12', p.id).reverse(),
    bugs: one(`SELECT COUNT(*) AS n FROM bugs WHERE project_id=? AND status='Open'`, p.id).n,
  }));
  res.send(view.home(projects));
});
app.get('/projects/new', (req, res) => res.send(view.projectForm({ p: { login_path: '/login', public_pages: '/' } })));
app.post('/projects', (req, res) => {
  const { p, error } = readProject(req.body);
  if (error) return res.status(422).send(view.projectForm({ p, error }));
  const base = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
  let slug = base;
  for (let i = 2; one('SELECT id FROM projects WHERE slug=?', slug); i++) slug = `${base}-${i}`;
  const { lastInsertRowid } = run('INSERT INTO projects (name,slug,base_url,login_path,public_pages,private_pages) VALUES (?,?,?,?,?,?)',
    p.name, slug, p.base_url, p.login_path, p.public_pages, p.private_pages);
  const dir = path.join(ROOT, 'tests', slug);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'checks', 'example.txt'), path.join(dir, 'example.spec.js'));
  }
  res.redirect(p.login_path ? `/projects/${lastInsertRowid}/logins` : `/projects/${lastInsertRowid}`);
});
app.get('/projects/:id', (req, res) => res.send(view.runs(req.project, all('SELECT * FROM runs WHERE project_id=? ORDER BY id DESC LIMIT 100', req.project.id))));
app.get('/projects/:id/settings', (req, res) => res.send(view.projectForm({ p: req.project })));
app.post('/projects/:id/settings', (req, res) => {
  const { p, error } = readProject(req.body);
  if (error) return res.status(422).send(view.projectForm({ p: { ...req.project, ...p }, error }));
  run('UPDATE projects SET name=?, base_url=?, login_path=?, public_pages=?, private_pages=? WHERE id=?',
    p.name, p.base_url, p.login_path, p.public_pages, p.private_pages, req.project.id);
  res.redirect(`/projects/${req.project.id}`);
});
app.post('/projects/:id/delete', (req, res) => {
  for (const r of all(`SELECT id FROM runs WHERE project_id=? AND status IN ('queued','running')`, req.project.id)) stopRun(r.id);
  const shots = all(`SELECT screenshot FROM results WHERE screenshot IS NOT NULL AND run_id IN (SELECT id FROM runs WHERE project_id=?)`, req.project.id);
  for (const s of shots) fs.rmSync(path.join(SHOTS, s.screenshot), { force: true });
  run('DELETE FROM projects WHERE id=?', req.project.id);
  res.redirect('/');
});

// ---- Logins ----
const showLogins = (p, error) => view.logins(p, all('SELECT id, role, username FROM logins WHERE project_id=? ORDER BY role', p.id), error);
app.get('/projects/:id/logins', (req, res) => res.send(showLogins(req.project)));
app.post('/projects/:id/logins', (req, res) => {
  const role = text(req.body.role), username = text(req.body.username), password = String(req.body.password ?? '');
  if (!role || !username || password.length < 4) return res.status(422).send(showLogins(req.project, 'Fill in the role, username and a password of at least 4 characters.'));
  if (/[,:]/.test(role)) return res.status(422).send(showLogins(req.project, 'A role cannot contain a comma or colon.'));
  const same = one('SELECT id FROM logins WHERE project_id=? AND lower(role)=lower(?)', req.project.id, role);
  if (same) run('UPDATE logins SET role=?, username=?, password_enc=? WHERE id=?', role, username, encrypt(password), same.id);
  else run('INSERT INTO logins (project_id,role,username,password_enc) VALUES (?,?,?,?)', req.project.id, role, username, encrypt(password));
  res.redirect(`/projects/${req.project.id}/logins`);
});

// ---- Test cases ----
const CASE_STATUS = ['not run', 'passed', 'failed'];

/**
 * Starts a run for test cases just added, uploaded or edited, when the browser can run them.
 * Returns the part of the address that tells the Test cases tab about it.
 */
function runNew(p, codes) {
  const wanted = new Set(codes);
  const count = runnableCases(p).filter((c) => wanted.has(c.code)).length;
  if (!count) return '';
  const busy = activeRun(p.id);
  if (busy) return `busy=${busy.id}`;
  return `run=${startRun(p.id)}&running=${count}`;
}
/** What to say at the top of the Test cases tab about that run. */
function runNotice(p, q) {
  const id = Number(q.run || q.busy) || 0;
  const r = id && one('SELECT * FROM runs WHERE id=? AND project_id=?', id, p.id);
  if (!r) return null;
  return { run: r, count: Number(q.running) || 0, busy: !!q.busy, going: ['queued', 'running'].includes(r.status) };
}
/** Each case with how it runs: from your own test file, by itself from its steps, or by hand (and why). */
function caseList(p) {
  const own = idsInTestFiles(p.slug);
  const active = new Map(all(`SELECT id, status, case_code FROM runs WHERE project_id=? AND case_code<>'' AND status IN ('queued','running')`, p.id).flatMap((r) => codesOf(r).map((code) => [code, r])).reverse());
  return all('SELECT * FROM cases WHERE project_id=? ORDER BY code', p.id).map((row) => {
    const c = { ...row, active: active.get(row.code) };
    if (own.has(c.code)) return { ...c, runs: 'file' };
    const { problem } = parseCase(c);
    return { ...c, runs: problem ? 'hand' : 'auto', problem };
  });
}

// ---- Filters, shared by the list and by "Delete all shown" ----
const FILTERS = {
  cases: { status: CASE_STATUS, priority: ['High', 'Medium', 'Low'], runs: ['auto', 'hand'], text: ['code', 'title', 'steps', 'expected'] },
  bugs: { status: ['Open', 'Fixed', "Won't fix"], severity: ['Critical', 'High', 'Medium', 'Low'], text: ['title', 'steps', 'expected', 'actual'] },
};
/** The filter from the address or a form: only known values are kept. */
function readFilter(kind, src) {
  const f = { q: text(src.q).slice(0, 200) };
  for (const [key, list] of Object.entries(FILTERS[kind])) if (key !== 'text' && list.includes(src[key])) f[key] = src[key];
  return f;
}
function applyFilter(kind, list, f) {
  const q = f.q.toLowerCase();
  return list.filter((x) => Object.keys(FILTERS[kind]).every((key) => key === 'text' || !f[key]
      || (key === 'runs' ? (f.runs === 'auto' ? x.runs !== 'hand' : x.runs === 'hand') : x[key] === f[key]))
    && (!q || FILTERS[kind].text.some((k) => String(x[k] ?? '').toLowerCase().includes(q)) || (kind === 'bugs' && `bug-${String(x.id).padStart(3, '0')}`.includes(q))));
}
const filterQuery = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();

function showCases(p, error, notice, f = readFilter('cases', {}), draft) {
  const list = caseList(p);
  // Counts for the status links: everything the other filters show.
  const counts = { '': 0 };
  for (const c of applyFilter('cases', list, { ...f, status: '' })) { counts['']++; counts[c.status] = (counts[c.status] ?? 0) + 1; }
  return view.cases(p, applyFilter('cases', list, f), error, notice, { f, total: list.length, counts }, draft);
}
/** The result of an Excel upload, passed back in the address after it redirects. */
const importNotice = (q) => ({
  deleted: q.deleted != null ? Number(q.deleted) || 0 : null,
  error: typeof q.import_error === 'string' ? q.import_error.slice(0, 3000) : '',
  added: q.added != null ? Number(q.added) || 0 : null, updated: Number(q.updated) || 0,
});
app.get('/projects/:id/cases', (req, res) => res.send(showCases(req.project, '', { ...importNotice(req.query), run: runNotice(req.project, req.query) }, readFilter('cases', req.query))));
app.post('/projects/:id/cases', (req, res) => {
  const b = req.body, code = text(b.code).toUpperCase(), title = text(b.title);
  if (!/^[A-Z]+-\d+$/.test(code) || !title) return res.status(422).send(showCases(req.project, 'Enter an ID like AUTH-01 and what should work.', undefined, undefined, b));
  if (one('SELECT id FROM cases WHERE project_id=? AND code=?', req.project.id, code)) return res.status(422).send(showCases(req.project, `${code} is already used. Choose another ID.`, undefined, undefined, b));
  run('INSERT INTO cases (project_id,code,title,steps,expected,priority) VALUES (?,?,?,?,?,?)',
    req.project.id, code, title, text(b.steps), text(b.expected), pick(b.priority, ['High', 'Medium', 'Low'], 'Medium'));
  res.redirect(`/projects/${req.project.id}/cases?${runNew(req.project, [code])}`);
});
app.post('/projects/:id/cases/:item/edit', (req, res) => {
  const b = req.body, id = Number(req.params.item) || 0, code = text(b.code).toUpperCase(), title = text(b.title);
  if (!one('SELECT id FROM cases WHERE id=? AND project_id=?', id, req.project.id)) return res.redirect(`/projects/${req.project.id}/cases`);
  if (!/^[A-Z]+-\d+$/.test(code) || !title) return res.status(422).send(showCases(req.project, 'Enter an ID like AUTH-01 and what should work.', undefined, undefined, { ...b, id }));
  if (one('SELECT id FROM cases WHERE project_id=? AND code=? AND id<>?', req.project.id, code, id)) return res.status(422).send(showCases(req.project, `${code} is already used. Choose another ID.`, undefined, undefined, { ...b, id }));
  run('UPDATE cases SET code=?, title=?, steps=?, expected=?, priority=?, status=? WHERE id=?',
    code, title, text(b.steps), text(b.expected), pick(b.priority, ['High', 'Medium', 'Low'], 'Medium'), pick(b.status, CASE_STATUS, 'not run'), id);
  res.redirect(`/projects/${req.project.id}/cases?${runNew(req.project, [code])}#case-${id}`);
});
// Runs the test cases the filter shows, leaving out those checked by hand.
app.post('/projects/:id/cases/run-shown', (req, res) => {
  const f = readFilter('cases', req.body);
  const codes = applyFilter('cases', caseList(req.project), f).filter((c) => c.runs !== 'hand').map((c) => c.code);
  const started = codes.length ? `run=${startRun(req.project.id, codes.join(','))}` : '';
  res.redirect(`/projects/${req.project.id}/cases?${[filterQuery(f), started].filter(Boolean).join('&')}`);
});
// Runs one test case, then goes back to the same list with the same filter.
app.post('/projects/:id/cases/:item/run', (req, res) => {
  const c = caseList(req.project).find((x) => x.id === Number(req.params.item));
  const f = filterQuery(readFilter('cases', req.body));
  const started = c && c.runs !== 'hand' ? `run=${startRun(req.project.id, c.code)}` : '';
  res.redirect(`/projects/${req.project.id}/cases?${[f, started].filter(Boolean).join('&')}${c ? `#case-${c.id}` : ''}`);
});
app.post('/projects/:id/cases/:item/status', (req, res) => {
  const id = Number(req.params.item) || 0;
  run('UPDATE cases SET status=?, checked_at=? WHERE id=? AND project_id=?', pick(req.body.status, CASE_STATUS, 'not run'), now(), id, req.project.id);
  res.redirect(`/projects/${req.project.id}/cases#case-${id}`);
});

// ---- Bugs ----
const bugList = (p) => all(`SELECT * FROM bugs WHERE project_id=? ORDER BY status='Open' DESC, id DESC`, p.id);
// The bugs that the filter shows, as a PDF or a Markdown file.
app.get('/projects/:id/bugs/report.pdf', async (req, res, next) => {
  try {
    const f = readFilter('bugs', req.query);
    res.attachment(`${req.project.slug}-bugs.pdf`).type('application/pdf').send(await bugsPdf(req.project, applyFilter('bugs', bugList(req.project), f), f));
  } catch (e) { next(e); }
});
app.get('/projects/:id/bugs/report.md', (req, res) => {
  const f = readFilter('bugs', req.query);
  res.attachment(`${req.project.slug}-bugs.md`).type('text/markdown').send(bugsMarkdown(req.project, applyFilter('bugs', bugList(req.project), f), f));
});
const resultOf = (p, id) => one('SELECT results.* FROM results JOIN runs ON runs.id=results.run_id WHERE results.id=? AND runs.project_id=?', Number(id) || 0, p.id);
app.get('/projects/:id/bugs', (req, res) => {
  const r = req.query.result && resultOf(req.project, req.query.result);
  const draft = r ? { result: r.id, title: r.title, actual: r.detail, steps: `Run #${r.run_id} on ${req.project.base_url}\nCheck: ${r.title}` } : {};
  const list = bugList(req.project), f = readFilter('bugs', req.query);
  res.send(view.bugs(req.project, applyFilter('bugs', list, f), draft, importNotice(req.query), { f, total: list.length }));
});
app.post('/projects/:id/bugs', (req, res) => {
  const b = req.body;
  if (text(b.title)) {
    run('INSERT INTO bugs (project_id,title,severity,steps,expected,actual,screenshot,created_at) VALUES (?,?,?,?,?,?,?,?)',
      req.project.id, text(b.title), pick(b.severity, ['Critical', 'High', 'Medium', 'Low'], 'Medium'), text(b.steps), text(b.expected), text(b.actual),
      resultOf(req.project, b.result)?.screenshot ?? null, now());
  }
  res.redirect(`/projects/${req.project.id}/bugs`);
});
app.post('/projects/:id/bugs/:item/status', (req, res) => {
  run('UPDATE bugs SET status=? WHERE id=? AND project_id=?', pick(req.body.status, ['Open', 'Fixed', "Won't fix"], 'Open'), Number(req.params.item) || 0, req.project.id);
  res.redirect(`/projects/${req.project.id}/bugs`);
});
// Deletes every test case or bug that the filter shows. The form sends the same filter as the list.
for (const kind of ['cases', 'bugs']) {
  app.post(`/projects/:id/${kind}/delete-all`, (req, res) => {
    const f = readFilter(kind, req.body);
    const ids = applyFilter(kind, kind === 'cases' ? caseList(req.project) : bugList(req.project), f).map((x) => x.id);
    // The form says how many it is about to delete; if the list changed meanwhile, delete nothing.
    if (String(ids.length) !== String(req.body.count)) return res.redirect(`/projects/${req.project.id}/${kind}?${filterQuery(f)}`);
    tx(() => { for (const id of ids) run(`DELETE FROM ${kind} WHERE id=? AND project_id=?`, id, req.project.id); });
    res.redirect(`/projects/${req.project.id}/${kind}?deleted=${ids.length}`);
  });
}
for (const table of ['logins', 'cases', 'bugs']) {
  app.post(`/projects/:id/${table}/:item/delete`, (req, res) => {
    run(`DELETE FROM ${table} WHERE id=? AND project_id=?`, Number(req.params.item) || 0, req.project.id);
    res.redirect(`/projects/${req.project.id}/${table}`);
  });
}

// ---- Excel upload ----
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('file');
const BUG_STATUS = ['Open', 'Fixed', "Won't fix"];

/** Checks every row first, then saves them all in one go. Returns { added, updated } or { error }. */
const importers = {
  cases(p, rows) {
    const problems = [], seen = new Set(), items = [];
    for (const r of rows) {
      const code = r.code.toUpperCase();
      const priority = choose(r.priority, ['High', 'Medium', 'Low'], 'Medium');
      const status = choose(r.status, CASE_STATUS, 'not run');
      if (!/^[A-Z]+-\d+$/.test(code)) problems.push(`Row ${r.line}: the ID "${r.code}" must be letters, a dash, then a number, like AUTH-01.`);
      else if (seen.has(code)) problems.push(`Row ${r.line}: ${code} appears twice in the file.`);
      if (!r.title) problems.push(`Row ${r.line}: the test case is empty.`);
      if (!priority) problems.push(`Row ${r.line}: priority "${r.priority}" must be High, Medium or Low.`);
      if (!status) problems.push(`Row ${r.line}: status "${r.status}" must be not run, passed or failed.`);
      seen.add(code);
      items.push({ ...r, code, priority, status });
    }
    if (problems.length) return { problems };
    return tx(() => {
      let added = 0, updated = 0;
      for (const c of items) {
        const same = one('SELECT id FROM cases WHERE project_id=? AND code=?', p.id, c.code);
        if (same) {
          run('UPDATE cases SET title=?, steps=?, expected=?, priority=?, status=? WHERE id=?', c.title, c.steps, c.expected, c.priority, c.status, same.id);
          updated++;
        } else {
          run('INSERT INTO cases (project_id,code,title,steps,expected,priority,status) VALUES (?,?,?,?,?,?,?)', p.id, c.code, c.title, c.steps, c.expected, c.priority, c.status);
          added++;
        }
      }
      return { added, updated };
    });
  },
  bugs(p, rows) {
    const problems = [], items = [];
    for (const r of rows) {
      const severity = choose(r.severity, ['Critical', 'High', 'Medium', 'Low'], 'Medium');
      const status = choose(r.status, BUG_STATUS, 'Open');
      if (!r.title) problems.push(`Row ${r.line}: the title is empty.`);
      if (!severity) problems.push(`Row ${r.line}: severity "${r.severity}" must be Critical, High, Medium or Low.`);
      if (!status) problems.push(`Row ${r.line}: status "${r.status}" must be Open, Fixed or Won't fix.`);
      items.push({ ...r, severity, status });
    }
    if (problems.length) return { problems };
    return tx(() => {
      for (const b of items) {
        run('INSERT INTO bugs (project_id,title,severity,status,steps,expected,actual,created_at) VALUES (?,?,?,?,?,?,?,?)',
          p.id, b.title, b.severity, b.status, b.steps, b.expected, b.actual, now());
      }
      return { added: items.length, updated: 0 };
    });
  },
};

for (const kind of ['cases', 'bugs']) {
  app.get(`/projects/:id/${kind}/template.xlsx`, async (req, res) => {
    res.attachment(`${kind === 'cases' ? 'test-cases' : 'bugs'}-template.xlsx`).send(await template(kind));
  });
  app.post(`/projects/:id/${kind}/import`, (req, res, next) => upload(req, res, async (err) => {
    const back = `/projects/${req.project.id}/${kind}`;
    const fail = (msg) => res.redirect(`${back}?import_error=${encodeURIComponent(msg)}#import`);
    if (err) return fail(err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 5 MB.' : 'The upload did not work. Try again.');
    if (!req.file) return fail('Choose an Excel file first.');
    if (!/\.xlsx$/i.test(req.file.originalname)) return fail('Upload an Excel .xlsx file. For an old .xls or a .csv file, open it in Excel and save it as .xlsx.');
    try {
      const sheet = await readSheet(req.file.buffer, kind);
      if (sheet.error) return fail(sheet.error);
      const out = importers[kind](req.project, sheet.rows);
      if (out.problems) {
        const shown = out.problems.slice(0, 10).join('\n');
        const more = out.problems.length > 10 ? `\n…and ${out.problems.length - 10} more.` : '';
        return fail(`Nothing was imported. Fix these rows and upload again:\n${shown}${more}`);
      }
      const started = kind === 'cases' ? runNew(req.project, sheet.rows.map((r) => r.code.toUpperCase())) : '';
      res.redirect(`${back}?added=${out.added}&updated=${out.updated}${started && '&' + started}${started ? '' : '#import'}`);
    } catch (e) { next(e); }
  }));
}

// ---- Runs ----
app.post('/projects/:id/run', (req, res) => res.redirect(`/runs/${startRun(req.project.id)}`));
app.get('/runs/:run', (req, res) => res.send(view.runPage(one('SELECT * FROM projects WHERE id=?', req.run.project_id), req.run, all('SELECT * FROM results WHERE run_id=? ORDER BY id', req.run.id))));
// A run's report, as a PDF or a Markdown file.
const reportParts = (r) => [one('SELECT * FROM projects WHERE id=?', r.project_id), r,
  all('SELECT * FROM results WHERE run_id=? ORDER BY id', r.id),
  all('SELECT * FROM cases WHERE project_id=? ORDER BY code', r.project_id).filter((c) => !r.case_code || codesOf(r).includes(c.code))];
const reportName = (p, r, ext) => `${p.slug}-run-${r.id}-report.${ext}`;
app.get('/runs/:run/report.pdf', async (req, res, next) => {
  try {
    const parts = reportParts(req.run);
    res.attachment(reportName(parts[0], req.run, 'pdf')).type('application/pdf').send(await runPdf(...parts));
  } catch (e) { next(e); }
});
app.get('/runs/:run/report.md', (req, res) => {
  const parts = reportParts(req.run);
  res.attachment(reportName(parts[0], req.run, 'md')).type('text/markdown').send(runMarkdown(...parts));
});
app.get('/runs/:run/status', (req, res) => res.json({ status: req.run.status }));
app.post('/runs/:run/stop', (req, res) => { stopRun(req.run.id); res.redirect(`/runs/${req.run.id}`); });
app.get('/screenshots/:file', (req, res) => {
  if (!/^\d+\.png$/.test(req.params.file)) return res.sendStatus(404);
  res.sendFile(req.params.file, { root: SHOTS }, (e) => { if (e && !res.headersSent) res.sendStatus(404); });
});

// ---- Report ----
app.get('/projects/:id/report.md', (req, res) => {
  const p = req.project;
  const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const last = one(`SELECT * FROM runs WHERE project_id=? AND case_code='' AND status IN ('passed','failed') ORDER BY id DESC LIMIT 1`, p.id);
  const out = [`# QA report: ${p.name}`, '', `Address: ${p.base_url}`, `Created: ${now().slice(0, 10)}`, ''];
  out.push('## Latest run', '');
  if (last) {
    out.push(`Run #${last.id}: ${last.passed} passed, ${last.failed} failed, ${last.skipped} skipped`, '', '| Check | Result |', '|---|---|');
    for (const r of all('SELECT * FROM results WHERE run_id=? ORDER BY id', last.id)) out.push(`| ${cell(r.title)} | ${r.status} |`);
  } else out.push('No finished runs yet.');
  out.push('', '## Test cases', '', '| ID | Test case | Steps | Expected | Priority | Status |', '|---|---|---|---|---|---|');
  for (const c of all('SELECT * FROM cases WHERE project_id=? ORDER BY code', p.id)) out.push(`| ${[c.code, c.title, c.steps, c.expected, c.priority, c.status].map(cell).join(' | ')} |`);
  out.push('', '## Bugs', '');
  for (const b of all('SELECT * FROM bugs WHERE project_id=? ORDER BY id', p.id)) {
    out.push(`### BUG-${String(b.id).padStart(3, '0')}: ${b.title}`, '', `Severity: ${b.severity} | Status: ${b.status}`, '', '**Steps**', '', b.steps || '-', '', `**Expected:** ${b.expected || '-'}`, '', '**Actual**', '', '```', b.actual || '-', '```', '');
  }
  res.attachment(`${p.slug}-qa-report.md`).type('text/markdown').send(out.join('\n'));
});

app.use((req, res) => res.status(404).send(view.message('Not found', 'That page does not exist.')));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send(view.message('Something went wrong', 'The details are in the terminal where the dashboard is running.'));
});

app.listen(PORT, '127.0.0.1', (err) => {
  if (err) { console.error(`Could not start on port ${PORT}: ${err.message}`); process.exit(1); }
  console.log(`QA Dashboard: http://localhost:${PORT}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopAll(); process.exit(0); });
