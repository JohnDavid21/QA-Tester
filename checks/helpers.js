import { test, expect } from '@playwright/test';

export { test, expect };

export const project = JSON.parse(process.env.QA_PROJECT ?? '{"logins":[],"publicPages":[],"privatePages":[]}');

/** Full address of a page. Also works when the app is in a subfolder, like localhost/shop/public. */
export const url = (path) => process.env.QA_BASE_URL + path;

/** The login saved in the dashboard for a role, for example user('admin').username */
export function user(role) {
  const found = project.logins.find((l) => l.role.toLowerCase() === role.toLowerCase());
  if (!found) throw new Error(`No login saved for the role "${role}". Add it on the Logins tab.`);
  return found;
}

export const pathOf = (address) => new URL(address).pathname.replace(/\/+$/, '') || '/';
export const samePage = (page, path) => pathOf(page.url()) === pathOf(url(path));

export async function submitLogin(page, username, password) {
  await page.goto(url(project.loginPath));
  const pass = page.locator('input[type="password"]:visible').first();
  await expect(pass, 'The login page should show a password box').toBeVisible();
  const form = page.locator('form', { has: page.locator('input[type="password"]:visible') }).first();
  const scope = (await form.count()) ? form : page;
  await scope
    .locator('input:visible:not([type="password"]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"])')
    .first()
    .fill(username);
  await pass.fill(password);
  await pass.press('Enter');
}

/** Logs in with a login saved in the dashboard. */
export async function login(page, role) {
  const u = user(role);
  await submitLogin(page, u.username, u.password);
  await expect
    .poll(() => samePage(page, project.loginPath), { message: `Logging in as ${role} should leave the login page`, timeout: 12_000 })
    .toBe(false);
  await page.waitForLoadState();
}
