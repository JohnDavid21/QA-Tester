/**
 * Turns the plain-English steps of a test case into actions a browser can do.
 * Shared by the dashboard (to say whether a case can run by itself) and by checks/cases.spec.js (to run it).
 */

const clean = (s) => s.trim().replace(/^["'“”‘’`](.*)["'“”‘’`]$/, '$1').trim();
const KEYS = { enter: 'Enter', tab: 'Tab', escape: 'Escape', esc: 'Escape', space: 'Space', backspace: 'Backspace' };

/** Each rule: a pattern, and what to do with its parts. The first match wins, so the order matters. */
const RULES = [
  [/^(?:log ?in|sign ?in) with (.+?) and (.+)$/i, (m) => ({ do: 'loginWith', username: clean(m[1]), password: clean(m[2]) })],
  [/^(?:log ?in|sign ?in) as (?:the |an? )?(.+?)(?: user| role| account)?$/i, (m) => ({ do: 'login', role: clean(m[1]) })],
  [/^(?:open|go to|visit|navigate to|browse to)(?: the)?(?: page)? (\/\S*)$/i, (m) => ({ do: 'open', path: m[1] })],
  [/^press (?:the )?(enter|tab|escape|esc|space|backspace)(?: key)?$/i, (m) => ({ do: 'press', key: KEYS[m[1].toLowerCase()] })],
  [/^(?:fill(?: in)?|type|enter|set)(?: the)? (.+?) (?:with|as|to) (.+)$/i, (m) => ({ do: 'fill', field: clean(m[1]).replace(/ (?:field|box)$/i, ''), value: clean(m[2]) })],
  [/^(?:type|enter|write) (.+) (?:in|into)(?: the)? (.+?)(?: field| box)?$/i, (m) => ({ do: 'fill', field: clean(m[2]), value: clean(m[1]) })],
  [/^(?:select|choose|pick) (.+) (?:in|from|for)(?: the)? (.+?)(?: dropdown| list| menu| field)?$/i, (m) => ({ do: 'select', field: clean(m[2]), value: clean(m[1]) })],
  [/^(?:uncheck|untick|clear)(?: the)? (.+?)(?: checkbox| box)?$/i, (m) => ({ do: 'uncheck', field: clean(m[1]) })],
  [/^(?:check|tick)(?: the)? (.+?)(?: checkbox| box)?$/i, (m) => ({ do: 'check', field: clean(m[1]) })],
  [/^(?:click|press|tap|push)(?: on)?(?: the)? (.+?)(?: button| link| tab)?$/i, (m) => ({ do: 'click', name: clean(m[1]) })],
  [/^wait (\d+(?:\.\d+)?) ?(?:s|secs?|seconds?)$/i, (m) => ({ do: 'wait', ms: Math.min(Number(m[1]) * 1000, 30_000) })],
  // Checks
  [/^(?:i )?(?:should not|shouldn't|do not|don't|does not|doesn't|not) (?:see|show)(?: the)?(?: text)? (.+)$/i, (m) => ({ do: 'notSee', text: clean(m[1]) })],
  [/^(?:(?:i )?(?:should )?see|expect(?: to see)?|(?:the )?page (?:should )?shows?|shows?)(?: the)?(?: text)? (.+)$/i, (m) => ({ do: 'see', text: clean(m[1]) })],
  [/^(?:the )?(?:url|address)(?: should)? (?:contains?|includes?|has) (.+)$/i, (m) => ({ do: 'urlHas', text: clean(m[1]) })],
  [/^(?:(?:the )?(?:url|address|page)(?: should)? (?:is|be)|(?:i )?(?:should )?(?:be|stay|am|end up) on|(?:the )?user (?:is|stays|should be|should stay) on|(?:redirects?|goes|go) to)(?: the)?(?: page)? (\/\S*)$/i, (m) => ({ do: 'urlIs', path: m[1] })],
  [/^(?:the )?(?:page )?title(?: should)? (?:contains?|is|includes?|be) (.+)$/i, (m) => ({ do: 'title', text: clean(m[1]) })],
];
const CHECKS = new Set(['see', 'notSee', 'urlHas', 'urlIs', 'title']);

/** One action from one line, or null when the line is not understood. */
export function parseLine(raw) {
  const line = raw.trim().replace(/^(?:\d+[.)]|[-*•]|step \d+:?)\s*/i, '').replace(/[.;]$/, '').trim();
  if (!line) return undefined;
  for (const [re, make] of RULES) {
    const m = re.exec(line);
    if (m) return make(m);
  }
  return null;
}

/**
 * Reads a test case. Returns { steps } when the browser can run it, or { problem } saying which line it cannot.
 * The expected result counts as more steps, so it must be checks such as "See Order saved" or "Page is /orders".
 */
export function parseCase({ steps = '', expected = '' }) {
  const out = [];
  const read = (text, where) => {
    let n = 0;
    for (const raw of String(text).split(/\r?\n/)) {
      const step = parseLine(raw);
      if (step === undefined) continue;
      n++;
      if (!step) return `${where} ${n} is not something the browser can do by itself: "${raw.trim()}"`;
      out.push({ ...step, label: raw.trim().replace(/^(?:\d+[.)]|[-*•])\s*/, '') });
    }
  };
  const problem = read(steps, 'Step') ?? read(expected, 'Expected result line');
  if (problem) return { problem };
  if (!out.length) return { problem: 'It has no steps.' };
  if (!out.some((s) => CHECKS.has(s.do))) return { problem: 'It has no check. Add one, for example "See Welcome" or "Page is /dashboard".' };
  return { steps: out };
}

/** The phrases the browser understands, shown on the Test cases tab. */
export const PHRASES = [
  ['Log in as admin', 'Logs in with the admin login saved on the Logins tab'],
  ['Log in with user@example.com and wrong-password', 'Tries a login with these details'],
  ['Open /products', 'Opens a page of the app'],
  ['Fill Email with user@example.com', 'Types into a box, found by its label, placeholder or name. {admin.username} and {admin.password} use a saved login'],
  ['Select Large from Size', 'Chooses an option in a dropdown'],
  ['Check Remember me', 'Ticks a checkbox. Uncheck does the opposite'],
  ['Click Save', 'Clicks a button, link or text'],
  ['Press Enter', 'Presses a key: Enter, Tab, Escape, Space or Backspace'],
  ['Wait 2 seconds', 'Waits, at most 30 seconds'],
  ['See Order saved', 'Checks that the text shows on the page'],
  ['Do not see Error', 'Checks that the text is not on the page'],
  ['Page is /orders', 'Checks that this page is open'],
  ['URL contains ?page=2', 'Checks part of the address'],
  ['Title contains Shop', 'Checks the browser tab title'],
];
