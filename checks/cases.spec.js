import fs from 'node:fs';
import { test, expect, url, user, login, submitLogin, samePage } from './helpers.js';

// The dashboard writes the project's test cases (already read by checks/steps.js) to this file before each run.
const cases = process.env.QA_CASES_FILE && fs.existsSync(process.env.QA_CASES_FILE)
  ? JSON.parse(fs.readFileSync(process.env.QA_CASES_FILE, 'utf8'))
  : [];

/** {admin.username} and {admin.password} become the login saved for that role. */
const fillIn = (value) => value.replace(/\{([^{}.]+)\.(username|password)\}/g, (_, role, key) => user(role)[key]);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The first kind of element that is on the page, in order of preference: a button before a heading
 * with the same words, for example. Waits a little for it to appear after the page changes.
 */
async function find(page, kinds, what) {
  const until = Date.now() + 8_000;
  while (true) {
    for (const l of kinds) if (await l.filter({ visible: true }).count()) return l.filter({ visible: true }).first();
    if (Date.now() > until) throw new Error(`Could not find ${what} on the page`);
    await page.waitForTimeout(250);
  }
}

const field = (page, name) => {
  const css = name.replace(/["\\]/g, '\\$&');
  return find(page, [page.getByLabel(name, { exact: true }), page.getByLabel(name), page.getByPlaceholder(name),
    page.getByRole('textbox', { name }), page.getByRole('combobox', { name }), page.locator(`[name="${css}"], [id="${css}"]`)], `a box called "${name}"`);
};
const box = (page, name) => find(page, [page.getByRole('checkbox', { name }), page.getByLabel(name)], `a checkbox called "${name}"`);
const clickable = (page, name) => find(page, [page.getByRole('button', { name, exact: true }), page.getByRole('link', { name, exact: true }),
  page.getByRole('button', { name }), page.getByRole('link', { name }), page.getByRole('tab', { name }), page.getByRole('menuitem', { name }),
  page.getByText(name, { exact: true }), page.getByText(name)], `"${name}" to click`);

const actions = {
  login: (page, s) => login(page, s.role),
  loginWith: async (page, s) => { await submitLogin(page, fillIn(s.username), fillIn(s.password)); await page.waitForLoadState(); },
  open: (page, s) => page.goto(url(s.path)),
  fill: async (page, s) => (await field(page, s.field)).fill(fillIn(s.value)),
  select: async (page, s) => (await field(page, s.field)).selectOption(fillIn(s.value)),
  check: async (page, s) => (await box(page, s.field)).check(),
  uncheck: async (page, s) => (await box(page, s.field)).uncheck(),
  click: async (page, s) => { await (await clickable(page, s.name)).click(); await page.waitForLoadState(); },
  press: (page, s) => page.keyboard.press(s.key),
  wait: (page, s) => page.waitForTimeout(s.ms),
  see: (page, s) => expect(page.getByText(s.text).first(), `The page should show "${s.text}"`).toBeVisible(),
  notSee: (page, s) => expect(page.getByText(s.text).filter({ visible: true }), `The page should not show "${s.text}"`).toHaveCount(0),
  urlIs: (page, s) => expect.poll(() => samePage(page, s.path), { message: `The page should be ${s.path}, but it is ${new URL(page.url()).pathname}` }).toBe(true),
  urlHas: (page, s) => expect.poll(() => page.url(), { message: `The address should contain "${s.text}"` }).toContain(s.text),
  title: (page, s) => expect(page, `The page title should contain "${s.text}"`).toHaveTitle(new RegExp(escapeRe(s.text), 'i')),
};

for (const c of cases) {
  test(`${c.code} ${c.title}`, async ({ page }) => {
    for (const [i, s] of c.steps.entries()) {
      await test.step(`${i + 1}. ${s.label}`, async () => {
        try {
          await actions[s.do](page, s);
        } catch (e) {
          e.message = `Step ${i + 1} failed: ${s.label}\n\n${e.message}`;
          throw e;
        }
      });
    }
  });
}
