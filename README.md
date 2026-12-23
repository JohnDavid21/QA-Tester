# QA Dashboard

Test your local and staging web apps in a real browser, keep test logins, and track bugs. It runs only on your computer.

## Install

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
npm install
npm run setup    # downloads the test browser, once
npm start
```

Open http://localhost:4600 and create your dashboard password.

## Try it with the demo shop

The demo shop has bugs on purpose. Start it in a second terminal with `npm run demo`, then add a project:

| Setting | Value |
|---|---|
| Address | `http://localhost:4700` |
| Login page | `/login` |
| Public pages | `/` and `/products` |
| Pages that need a login | `/orders` and `/admin : admin` |

Logins: `admin@example.com` (role `admin`) and `user@example.com` (role `user`). Both use the password `demo-password`.

## What Run tests checks

- Public pages open without errors, missing files or JavaScript errors
- Public pages fit a phone screen
- Each saved login works, and a wrong password is rejected
- Guests cannot open pages that need a login
- Each role opens only the pages it is allowed to

## Your own tests

Each project has a folder, `tests/<project>/`. Files ending in `.spec.js` or `.spec.ts` run with the built-in checks.

```js
import { test, expect, url, login } from '../../checks/helpers.js';

test('ORDER-01 a user can create an order', async ({ page }) => {
  await login(page, 'user');
  await page.goto(url('/orders/create'));
  // ...
});
```

Start the test's name with a test case ID, and that case updates on the dashboard. To record clicks as code: `npx playwright codegen http://localhost:8000`

## Test cases that run by themselves

Write a test case's steps and expected result in this form, whether you type it in or upload it, and it runs each time you press **Run tests**:

| Steps | Expected result |
|---|---|
| `Open /login`<br>`Fill Email with user@example.com`<br>`Fill Password with demo-password`<br>`Click Log in` | `Page is /orders`<br>`See Orders` |

- Uploading, adding or editing such a case starts a run straight away. The Test cases tab updates itself when the run finishes.
- To run just one case, press **Run** on its row. Only that case runs, without the built-in checks. If another run is going, it waits its turn. Cases marked **Checked by hand** have no Run button.
- To run a group, filter the list (for example Status: Failed, or search `AUTH`) and press **Run … shown** above it. Without a filter it runs all test cases, without the built-in checks.
- After each run, every case's status (passed or failed) is saved with a link to the run. The run shows which step failed, with a screenshot.
- Press **Edit** on a case to change it, then run again.
- The full list of steps is under **Steps the browser understands** on the Test cases tab. Also: `Log in as admin` (uses the saved login), `Select`, `Check`, `Press Enter`, `Wait 2 seconds`, `Do not see`, `URL contains`, `Title contains`.
- A case with any other wording is marked **Checked by hand**, and the page says which line to change.
- If one of your test files has a test whose name starts with the same ID, that test runs instead of the steps.

## Download a run as PDF or Markdown

Open a run and press **Download PDF** or **Download Markdown**. The report lists each test case with its steps, expected result and outcome, every failure with its reason (and screenshot in the PDF), and the built-in checks.

On the **Bugs** tab, **Download PDF** and **Download Markdown** give the bugs the filter shows (all bugs without a filter): a summary table, then each bug's steps, expected and actual result, and screenshot in the PDF.

Do not write real passwords in steps: use `{user.username}` and `{user.password}`, which fill in the login saved for that role, so passwords never appear in reports.

## Upload test cases and bugs from Excel

On the **Test cases** or **Bugs** tab, under **Upload from Excel**, choose an `.xlsx` file (up to 5 MB).

- **Download the template** on that tab, or use the copies in `templates/`. They have sample rows for the demo shop, dropdowns for priority, severity and status, and a "How to fill in" sheet.
- The first row must be the column headers. Test cases need **ID** and **Test case**. Bugs need **Title**.
- A test case whose ID already exists is updated. Every bug row is added as a new bug.
- If any row has a problem, nothing is imported and the page lists the rows to fix.
- For `.xls` or `.csv` files, open them in Excel and save them as `.xlsx` first.

## Saved passwords

- They are encrypted in `data/qa.sqlite`. The key is `data/app.key`.
- Anyone who has the whole `data` folder can unlock them. Do not share it or commit it to Git (`.gitignore` already leaves it out).
- Back up both files together. Without the key, the passwords must be entered again.
- Use test accounts only, never real customer or production logins.

## Limits

- Login must be one page with a username and password. Two-step codes, CAPTCHA and "Log in with Google" are not supported.
- It cannot see the app's database or queued jobs. Test those inside the app, for example with Pest.
- Your own tests can create real records in the app you test.

## Settings

`PORT` changes the port. `QA_DATA_DIR` moves the data folder. `QA_BROWSER_PATH` uses a different Chromium.
