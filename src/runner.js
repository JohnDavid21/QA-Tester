import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SHOTS, TMP } from './paths.js';
import { all, one, run, now } from './db.js';
import { decrypt } from './crypto.js';
import { parseCase } from '../checks/steps.js';

/** IDs your own test files already cover, like ORDER-01 in test('ORDER-01 ...'). Those cases run from your file instead. Skipped tests do not count. */
export function idsInTestFiles(slug) {
  const ids = new Set();
  const walk = (dir) => {
    for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (/\.spec\.[jt]s$/.test(e.name)) {
        for (const m of fs.readFileSync(file, 'utf8').matchAll(/\btest(?!\.(?:skip|fixme))(?:\.\w+)?\(\s*['"`]([A-Za-z]+-\d+)\b/g)) ids.add(m[1].toUpperCase());
      }
    }
  };
  walk(path.join(ROOT, 'tests', slug));
  return ids;
}

/** The test cases of a project whose steps the browser can follow by itself. */
export function runnableCases(project) {
  const own = idsInTestFiles(project.slug);
  return all('SELECT * FROM cases WHERE project_id=? ORDER BY code', project.id)
    .filter((c) => !own.has(c.code))
    .map((c) => ({ code: c.code, title: c.title, steps: parseCase(c).steps }))
    .filter((c) => c.steps);
}

const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
let current = null; // { id, child, stopped }

// Runs left over from a previous session can never finish.
run(`UPDATE runs SET status='stopped', message='The dashboard was closed during this run.', finished_at=? WHERE status IN ('queued','running')`, now());
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true, mode: 0o700 });

export const lines = (text) => text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

export function parsePrivate(text) {
  return lines(text).map((line) => {
    const [page, roles = ''] = line.split(/\s+:\s*/);
    return { path: page, roles: roles.split(',').map((r) => r.trim().toLowerCase()).filter(Boolean) };
  });
}

export function startRun(projectId) {
  const busy = one(`SELECT id FROM runs WHERE project_id=? AND status IN ('queued','running')`, projectId);
  if (busy) return busy.id;
  const id = Number(run('INSERT INTO runs (project_id, created_at) VALUES (?,?)', projectId, now()).lastInsertRowid);
  next();
  return id;
}

export function stopRun(id) {
  if (current?.id === id) {
    current.stopped = true;
    current.child.kill();
  } else {
    run(`UPDATE runs SET status='stopped', finished_at=? WHERE id=? AND status='queued'`, now(), id);
  }
}

export function stopAll() {
  current?.child.kill();
}

function next() {
  if (current) return;
  const job = one(`SELECT * FROM runs WHERE status='queued' ORDER BY id LIMIT 1`);
  if (!job) return;
  const finish = (status, message = '') =>
    run('UPDATE runs SET status=?, message=?, finished_at=? WHERE id=?', status, message, now(), job.id);

  const p = one('SELECT * FROM projects WHERE id=?', job.project_id);
  let logins;
  try {
    logins = all('SELECT * FROM logins WHERE project_id=? ORDER BY id', p.id).map((l) => ({
      role: l.role, username: l.username, password: decrypt(l.password_enc),
    }));
  } catch {
    finish('error', 'The saved passwords could not be unlocked. data/app.key has changed, so enter the passwords again on the Logins tab.');
    return next();
  }

  const outputDir = path.join(TMP, `run-${job.id}`);
  const reportFile = path.join(TMP, `run-${job.id}.json`);
  const casesFile = path.join(TMP, `run-${job.id}-cases.json`);
  fs.writeFileSync(casesFile, JSON.stringify(runnableCases(p)), { mode: 0o600 });
  const child = spawn(process.execPath, [cli, 'test'], {
    cwd: ROOT,
    env: {
      ...process.env,
      QA_SLUG: p.slug,
      QA_BASE_URL: p.base_url,
      QA_OUTPUT_DIR: outputDir,
      QA_REPORT_FILE: reportFile,
      QA_CASES_FILE: casesFile,
      QA_PROJECT: JSON.stringify({
        loginPath: p.login_path, publicPages: lines(p.public_pages), privatePages: parsePrivate(p.private_pages), logins,
      }),
    },
  });
  current = { id: job.id, child, stopped: false };
  run(`UPDATE runs SET status='running' WHERE id=?`, job.id);

  let log = '';
  const keep = (d) => { log = (log + d).slice(-20_000); };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('error', keep);

  // Saved passwords must never end up in stored results.
  const clean = (text) => {
    let out = String(text ?? '').replace(/\u001b\[[0-9;]*m/g, '');
    for (const l of logins) out = out.replaceAll(l.password, '••••••').replaceAll(JSON.stringify(l.password).slice(1, -1), '••••••');
    return out.slice(0, 6000);
  };

  child.on('close', () => {
    try {
      if (!one('SELECT id FROM runs WHERE id=?', job.id)) return; // project deleted meanwhile
      if (current.stopped) return finish('stopped', 'You stopped this run.');
      if (!fs.existsSync(reportFile)) return finish('error', clean(log) || 'Playwright did not start. Run "npm run setup" and try again.');
      save(job, JSON.parse(fs.readFileSync(reportFile, 'utf8')), clean, finish);
    } catch (e) {
      finish('error', clean(e.stack));
    } finally {
      fs.rmSync(outputDir, { recursive: true, force: true });
      fs.rmSync(reportFile, { force: true });
      fs.rmSync(casesFile, { force: true });
      current = null;
      next();
    }
  });
}

/** Built-in checks explain themselves, so leave out the code around the failure. Your own tests keep it. */
function readable(message, file) {
  if (!/(builtin|cases)\.spec\.js$/.test(file)) return message;
  return message.replace(/\u001b\[[0-9;]*m/g, '').split('\n').filter((l) => !/^\s*(>?\s*\d* \||at )/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function save(job, report, clean, finish) {
  const count = { passed: 0, failed: 0, skipped: 0 };
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      const t = spec.tests[0];
      const r = t?.results.at(-1);
      const status = !r || r.status === 'skipped' ? 'skipped' : spec.ok ? 'passed' : 'failed';
      count[status]++;
      const why = t?.annotations?.find((a) => a.type === 'skip')?.description ?? '';
      const detail = status === 'failed' ? (r.errors ?? []).map((e) => readable(e.message, spec.file)).join('\n\n') : why;
      let screenshot = null;
      const shot = r?.attachments?.find((a) => a.contentType === 'image/png' && a.path && fs.existsSync(a.path));
      const { lastInsertRowid } = run(
        'INSERT INTO results (run_id,title,status,duration,detail) VALUES (?,?,?,?,?)',
        job.id, clean(spec.title), status, Math.round(r?.duration ?? 0), clean(detail));
      if (shot) {
        screenshot = `${lastInsertRowid}.png`;
        fs.copyFileSync(shot.path, path.join(SHOTS, screenshot));
        run('UPDATE results SET screenshot=? WHERE id=?', screenshot, lastInsertRowid);
      }
      const code = spec.title.match(/^([A-Za-z]+-\d+)\b/)?.[1].toUpperCase();
      if (code && status !== 'skipped') {
        run('UPDATE cases SET status=?, checked_at=?, run_id=? WHERE project_id=? AND code=?', status, now(), job.id, job.project_id, code);
      }
    }
    (suite.suites ?? []).forEach(walk);
  };
  (report.suites ?? []).forEach(walk);
  run('UPDATE runs SET passed=?, failed=?, skipped=? WHERE id=?', count.passed, count.failed, count.skipped, job.id);
  const errors = (report.errors ?? []).map((e) => clean(e.message)).join('\n\n');
  if (errors) finish('error', errors);
  else if (!count.passed && !count.failed) finish('error', 'No checks ran. Add at least one page in Settings, or a test case with steps.');
  else finish(count.failed ? 'failed' : 'passed');
}
