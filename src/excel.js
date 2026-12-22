import ExcelJS from 'exceljs';

const MAX_ROWS = 2000;
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');

/** Columns for each sheet: key, header written in the template, other header names accepted on upload. */
export const COLUMNS = {
  cases: [
    ['code', 'ID', ['id', 'code', 'testcaseid', 'caseid', 'tcid']],
    ['title', 'Test case', ['testcase', 'title', 'name', 'whatshouldwork', 'scenario', 'description']],
    ['steps', 'Steps', ['steps', 'teststeps', 'stepstorepeatit']],
    ['expected', 'Expected result', ['expectedresult', 'expected']],
    ['priority', 'Priority', ['priority']],
    ['status', 'Status', ['status', 'result']],
  ],
  bugs: [
    ['title', 'Title', ['title', 'bug', 'summary', 'bugtitle', 'name']],
    ['severity', 'Severity', ['severity', 'priority']],
    ['status', 'Status', ['status']],
    ['steps', 'Steps to repeat it', ['stepstorepeatit', 'steps', 'stepstoreproduce']],
    ['expected', 'Expected', ['expected', 'expectedresult']],
    ['actual', 'Actual', ['actual', 'actualresult']],
  ],
};

/** Sample rows, written for the demo shop (npm run demo). Replace them with your own. */
const EXAMPLES = {
  cases: [
    ['AUTH-01', 'A user can log in', '1. Open /login\n2. Fill Email with {user.username}\n3. Fill Password with {user.password}\n4. Click Log in', 'Page is /orders', 'High', 'not run'],
    ['AUTH-02', 'A wrong password is rejected', '1. Log in with user@example.com and wrong-password', 'Page is /login', 'High', 'not run'],
    ['AUTH-03', 'Saved login works', '1. Log in as user', 'Do not see Log in', 'Medium', 'not run'],
    ['SHOP-01', 'The product list shows', '1. Open /products', 'See Products', 'High', 'not run'],
    ['SHOP-02', 'The home page has a title', '1. Open /', 'Title contains Shop', 'Medium', 'not run'],
    ['ORDER-01', 'A user can see their orders', '1. Log in as user\n2. Open /orders', 'Page is /orders\nSee Orders', 'High', 'not run'],
    ['ADMIN-01', 'A user cannot open the admin page', '1. Log in as user\n2. Open /admin', 'Do not see Admin', 'High', 'not run'],
    ['CHECK-01', 'Checked by hand: the receipt email arrives', '1. Place an order\n2. Open the mailbox of user@example.com', 'A receipt email arrives within a minute', 'Low', 'not run'],
  ],
  bugs: [
    ['Product picture is missing on /products', 'Medium', 'Open', '1. Open /products\n2. Look at the third product', 'Every product shows its picture', 'A broken image icon shows'],
    ['Normal users can open /admin', 'Critical', 'Open', '1. Log in as user@example.com\n2. Open /admin', 'Access is refused', 'The admin page opens'],
    ['Home page scrolls sideways on a phone', 'Low', 'Open', '1. Open / in a window 375 px wide', 'The page fits the screen', 'The banner is wider than the screen'],
    ['JavaScript error on the home page', 'High', 'Fixed', '1. Open /\n2. Open the browser console', 'No errors', 'TypeError: Cannot read properties of null'],
  ],
};

/** Allowed values, offered as a dropdown in the template. */
const CHOICES = {
  cases: { priority: ['High', 'Medium', 'Low'], status: ['not run', 'passed', 'failed'] },
  bugs: { severity: ['Critical', 'High', 'Medium', 'Low'], status: ['Open', 'Fixed', "Won't fix"] },
};

const NOTES = {
  cases: [
    'How to fill in the test case sheet',
    'Keep the first row (the column headers). Replace the sample rows with your own, then upload the file on the Test cases tab.',
    'ID and Test case are required. The ID is letters, a dash, then a number, for example AUTH-01.',
    'A row whose ID already exists in the project updates that test case. Other rows are added.',
    'Do not write real passwords in steps. {user.username} and {user.password} use the login saved for the role "user" on the Logins tab.',
    'Priority: High, Medium or Low (empty means Medium). Status: not run, passed or failed (empty means not run).',
    'Write steps like "Open /login", "Fill Email with user@example.com", "Click Log in", and expected results like "See Welcome" or "Page is /orders". Those cases run by themselves when you press Run tests, and their status is saved.',
    'The full list of steps is under "Steps the browser understands" on the Test cases tab. A case with other wording, like CHECK-01, is checked by hand.',
    'If any row has a problem, nothing is imported and the dashboard lists the rows to fix.',
  ],
  bugs: [
    'How to fill in the bug sheet',
    'Keep the first row (the column headers). Replace the sample rows with your own, then upload the file on the Bugs tab.',
    'Title is required. Every row adds a new bug, so uploading the same file twice adds the bugs twice.',
    'Severity: Critical, High, Medium or Low (empty means Medium). Status: Open, Fixed or Won\'t fix (empty means Open).',
    'If any row has a problem, nothing is imported and the dashboard lists the rows to fix.',
  ],
};

/** A workbook with the column headers, sample rows, dropdowns and a help sheet. */
export async function template(kind) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind === 'cases' ? 'Test cases' : 'Bugs');
  const wide = ['title', 'steps', 'expected', 'actual'];
  ws.columns = COLUMNS[kind].map(([key, header]) => ({ header, key, width: wide.includes(key) ? 42 : 14 }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
  for (const r of EXAMPLES[kind]) ws.addRow(r).alignment = { wrapText: true, vertical: 'top' };
  // Dropdowns for the columns with fixed values, down to row 500.
  for (const [key, list] of Object.entries(CHOICES[kind])) {
    const col = ws.getColumn(key).letter;
    for (let i = 2; i <= 500; i++) {
      ws.getCell(`${col}${i}`).dataValidation = {
        type: 'list', allowBlank: true, formulae: [`"${list.join(',')}"`],
        showErrorMessage: true, errorTitle: 'Not allowed', error: `Choose one of: ${list.join(', ')}`,
      };
    }
  }
  const help = wb.addWorksheet('How to fill in');
  help.getColumn(1).width = 110;
  for (const line of NOTES[kind]) help.addRow([line]).alignment = { wrapText: true };
  help.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Reads the first sheet. Returns { rows } as objects keyed by column, or { error }. */
export async function readSheet(buffer, kind) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { return { error: 'That file could not be read. Upload an Excel .xlsx file.' }; }
  const ws = wb.worksheets[0];
  if (!ws) return { error: 'The file has no sheets.' };

  const where = {};
  ws.getRow(1).eachCell((cell, col) => {
    const h = norm(cell.text);
    const match = COLUMNS[kind].find(([key, , names]) => !(key in where) && names.includes(h));
    if (match) where[match[0]] = col;
  });
  const needed = kind === 'cases' ? ['code', 'title'] : ['title'];
  const missing = needed.filter((k) => !(k in where)).map((k) => COLUMNS[kind].find(([key]) => key === k)[1]);
  if (missing.length) return { error: `The first row must have the column headers. Missing: ${missing.join(', ')}. Download the template to see them.` };

  const rows = [];
  for (let i = 2; i <= ws.rowCount; i++) {
    const row = ws.getRow(i);
    const item = { line: i };
    for (const [key] of COLUMNS[kind]) item[key] = where[key] ? String(row.getCell(where[key]).text ?? '').replace(/\r\n/g, '\n').trim() : '';
    if (COLUMNS[kind].every(([key]) => !item[key])) continue; // blank row
    rows.push(item);
    if (rows.length > MAX_ROWS) return { error: `The file has more than ${MAX_ROWS} rows. Split it into smaller files.` };
  }
  if (!rows.length) return { error: 'The sheet has headers but no rows to import.' };
  return { rows };
}

/** Matches a value to one of the allowed choices, ignoring case. */
export const choose = (value, list, fallback) => (value ? list.find((x) => norm(x) === norm(value)) : fallback);
