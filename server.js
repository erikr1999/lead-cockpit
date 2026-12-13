// Strato-Vermittler (Relay) für Lead-Cockpit 2.0
// Läuft auf einem eigenen kleinen Server mit HTTPS (z. B. hinter Caddy oder nginx).
// Das Strato-Passwort steht nur hier in den Umgebungsvariablen, nie im Add-on.
// Start: npm i express nodemailer imapflow && RELAY_KEY=... MAIL_USER=... MAIL_PASS=... node server.js
const express = require('express');
const nodemailer = require('nodemailer');
const { ImapFlow } = require('imapflow');

const { RELAY_KEY, MAIL_USER, MAIL_PASS, PORT = 8787 } = process.env;
if (!RELAY_KEY || !MAIL_USER || !MAIL_PASS) { console.error('RELAY_KEY, MAIL_USER und MAIL_PASS setzen.'); process.exit(1); }

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*'); res.set('Access-Control-Allow-Headers', 'Content-Type, X-Key');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  if (req.get('X-Key') !== RELAY_KEY) return res.sendStatus(401);
  next();
});

const smtp = nodemailer.createTransport({ host: 'smtp.strato.de', port: 465, secure: true, auth: { user: MAIL_USER, pass: MAIL_PASS } });

app.get('/health', (req, res) => res.json({ ok: true, user: MAIL_USER }));

app.post('/send', async (req, res) => {
  const { to, subject, body } = req.body || {};
  if (!to || !subject) return res.status(400).json({ error: 'to und subject fehlen' });
  try {
    await smtp.sendMail({ from: MAIL_USER, to, subject, text: body || '' });
    res.json({ ok: true });
  } catch (e) { res.status(502).json({ error: String(e.message || e) }); }
});

app.post('/replies', async (req, res) => {
  const days = Math.min(60, Number(req.body?.days) || 14);
  const want = new Set((req.body?.from || []).map((x) => String(x).toLowerCase()));
  const client = new ImapFlow({ host: 'imap.strato.de', port: 993, secure: true, auth: { user: MAIL_USER, pass: MAIL_PASS }, logger: false });
  const messages = [];
  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const since = new Date(Date.now() - days * 864e5);
      for await (const m of client.fetch({ since }, { envelope: true, internalDate: true })) {
        const from = (m.envelope.from && m.envelope.from[0] && m.envelope.from[0].address || '').toLowerCase();
        if (want.has(from)) messages.push({ from, ts: +m.internalDate, subject: m.envelope.subject || '', snippet: '' });
      }
    } finally { lock.release(); }
    await client.logout();
    res.json({ messages });
  } catch (e) { res.status(502).json({ error: String(e.message || e) }); }
});

app.listen(PORT, () => console.log('Strato-Relay läuft auf Port', PORT));
