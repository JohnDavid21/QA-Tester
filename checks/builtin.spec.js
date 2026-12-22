import { test, expect, project, url, login, submitLogin, samePage } from './helpers.js';

const sessions = new Map();

/** Opens a page and collects what a visitor would not notice: script errors and missing files. */
async function inspect(page, path) {
  const problems = [];
  const origin = new URL(process.env.QA_BASE_URL).origin;
  page.on('pageerror', (e) => problems.push(`JavaScript error: ${e.message}`));
  page.on('response', (r) => {
    const type = r.request().resourceType();
    if (r.status() >= 400 && r.url().startsWith(origin) && ['image', 'script', 'stylesheet', 'font'].includes(type)) {
      problems.push(`Missing ${type} (${r.status()}): ${r.url().slice(origin.length)}`);
    }
  });
  const response = await page.goto(url(path));
  await page.waitForTimeout(400);
  return { status: response?.status() ?? 0, problems };
}

function expectNoProblems(path, problems) {
  if (problems.length) throw new Error(`${path} opened, but has problems:\n- ${problems.join('\n- ')}`);
}

async function expectBlocked(page, path, who) {
  const response = await page.goto(url(path));
  const refused = [401, 403, 404].includes(response?.status() ?? 0);
  // A single-page app may redirect a moment after loading, so keep looking briefly.
  await expect
    .poll(() => refused || !samePage(page, path), { message: `${who} should not be able to open ${path}`, timeout: 4_000 })
    .toBe(true);
}

/** Logs in once per role, then reuses that session. */
async function useSession(page, role) {
  if (!sessions.has(role)) {
    try {
      await login(page, role);
      sessions.set(role, await page.context().storageState());
    } catch {
      sessions.set(role, null);
    }
  }
  const state = sessions.get(role);
  test.skip(!state, `Skipped because login as ${role} did not work`);
  await page.context().addCookies(state.cookies);
  await page.addInitScript((origins) => {
    for (const { name, value } of origins.find((o) => o.origin === location.origin)?.localStorage ?? []) {
      localStorage.setItem(name, value);
    }
  }, state.origins);
}

for (const path of project.publicPages) {
  test(`Page opens: ${path}`, async ({ page }) => {
    const { status, problems } = await inspect(page, path);
    expect(status, `${path} should open without an error status`).toBeLessThan(400);
    expectNoProblems(path, problems);
  });

  test(`Fits a phone screen: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url(path));
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(extra, `${path} should not scroll sideways at 390px wide (extra pixels)`).toBeLessThanOrEqual(1);
  });
}

if (project.loginPath) {
  test('Wrong password is rejected', async ({ page }) => {
    await submitLogin(page, `nobody-${Date.now()}@example.com`, 'definitely-wrong-password');
    await page.waitForTimeout(1500);
    await expect(page.locator('input[type="password"]:visible').first(), 'The login form should still be shown').toBeVisible();
  });

  for (const { role } of project.logins) {
    test(`Login works: ${role}`, async ({ page }) => {
      await login(page, role);
    });
  }
}

for (const { path, roles } of project.privatePages) {
  test(`Guests are blocked: ${path}`, async ({ page }) => {
    await expectBlocked(page, path, 'A guest');
  });

  if (!project.loginPath) continue;
  for (const { role } of project.logins) {
    const allowed = !roles.length || roles.includes(role.toLowerCase());
    test(allowed ? `${role} can open: ${path}` : `${role} is blocked from: ${path}`, async ({ page }) => {
      await useSession(page, role);
      if (!allowed) return expectBlocked(page, path, role);
      const { status, problems } = await inspect(page, path);
      expect(status, `${path} should open for ${role}`).toBeLessThan(400);
      expect(samePage(page, path), `${role} should stay on ${path}, not be sent to ${page.url()}`).toBe(true);
      expectNoProblems(path, problems);
    });
  }
}
