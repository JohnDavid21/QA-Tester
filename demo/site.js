// A tiny fake shop with bugs on purpose, for trying the dashboard. Nothing here is real.
import express from 'express';
const app = express();
const users = { 'admin@example.com': 'admin', 'user@example.com': 'user' };
app.use(express.urlencoded({ extended: false }));
const page = (title, body) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font-family:sans-serif"><h1>${title}</h1>${body}</body></html>`;
const role = (req) => /demo_role=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
const guard = (req, res, next) => (role(req) ? next() : res.redirect('/login'));
app.get('/', (req, res) => res.send(page('Demo shop', '<a href="/login">Log in</a>')));
// Bug 1: missing image and a script error. Bug 2: too wide for a phone.
app.get('/products', (req, res) => res.send(page('Products', '<img src="/missing.png" alt=""><div style="width:900px">Wide table</div><script>cart.open()</script>')));
app.get('/login', (req, res) => res.send(page('Log in', `<form method="post"><label>Email <input name="email" type="email"></label><label>Password <input name="password" type="password"></label><button>Log in</button></form>${req.query.e ? 'Wrong login' : ''}`)));
app.post('/login', (req, res) => {
  const r = users[req.body.email];
  if (!r || req.body.password !== 'demo-password') return res.redirect('/login?e=1');
  res.cookie('demo_role', r).redirect('/orders');
});
app.get('/orders', guard, (req, res) => res.send(page('Orders', 'No orders yet')));
// Bug 3: any logged-in user can open the admin page.
app.get('/admin', guard, (req, res) => res.send(page('Admin', 'All customers')));
app.listen(4700, '127.0.0.1', () => console.log('Demo shop: http://localhost:4700'));
