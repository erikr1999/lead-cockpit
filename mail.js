/* Lead-Cockpit 2.0 – E-Mail-Postfächer (Gmail, Outlook / Microsoft 365, Strato)
 * Gmail und Outlook: offizielle Anmeldung (OAuth), es wird kein Passwort gespeichert, nur ein Zugangsschlüssel für etwa 1 Stunde.
 * Strato: Ein Add-on kann kein IMAP/SMTP sprechen. Dafür braucht es einen kleinen eigenen Vermittler (Relay) mit HTTPS.
 *         Das Add-on schickt nur an diese Adresse, das Strato-Passwort liegt dort und nie im Add-on. */

const MAIL_PROV = {
  gmail: { name: 'Gmail', color: '#ea4335', letter: 'G', hint: 'Google-Anmeldung' },
  outlook: { name: 'Outlook / Microsoft 365', color: '#0078d4', letter: 'O', hint: 'Microsoft-Anmeldung' },
  strato: { name: 'Strato', color: '#f60', letter: 'S', hint: 'über deinen Vermittler (Relay)' },
};
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly';
const MS_SCOPE = 'openid email User.Read Mail.Send Mail.Read';

async function mailTokens() { return (await chrome.storage.local.get('mailTok')).mailTok || {}; }
async function mailSaveToken(id, token, sec) { const t = await mailTokens(); t[id] = { token, exp: Date.now() + (Number(sec) || 3600) * 1000 }; await chrome.storage.local.set({ mailTok: t }); }
async function mailDropToken(id) { const t = await mailTokens(); delete t[id]; await chrome.storage.local.set({ mailTok: t }); }

async function oauthFlow(base, params, interactive) {
  const q = new URLSearchParams({ ...params, response_type: 'token', redirect_uri: chrome.identity.getRedirectURL() });
  if (!interactive) q.set('prompt', 'none'); else q.set('prompt', 'select_account');
  const url = await chrome.identity.launchWebAuthFlow({ url: `${base}?${q}`, interactive: !!interactive });
  const h = new URLSearchParams(new URL(url).hash.slice(1));
  if (h.get('error')) throw new Error(h.get('error_description') || h.get('error'));
  if (!h.get('access_token')) throw new Error('Keine Freigabe erhalten.');
  return { token: h.get('access_token'), sec: h.get('expires_in') };
}

// Zugangsschlüssel holen (ohne Fenster, wenn möglich)
async function mailToken(box, interactive) {
  if (box.type === 'strato') return null;
  const t = (await mailTokens())[box.id];
  if (t && t.exp > Date.now() + 60000) return t.token;
  let r;
  if (box.type === 'gmail') {
    if (!box.clientId) throw new Error('Für Gmail fehlt die Google-Client-ID.');
    r = await oauthFlow('https://accounts.google.com/o/oauth2/v2/auth', { client_id: box.clientId, scope: GMAIL_SCOPE, include_granted_scopes: 'true', ...(box.email ? { login_hint: box.email } : {}) }, interactive);
  } else {
    if (!box.clientId) throw new Error('Für Outlook fehlt die Microsoft-Anwendungs-ID.');
    r = await oauthFlow('https://login.microsoftonline.com/common/oauth2/v2.0/authorize', { client_id: box.clientId, scope: MS_SCOPE, ...(box.email ? { login_hint: box.email } : {}) }, interactive);
  }
  await mailSaveToken(box.id, r.token, r.sec);
  return r.token;
}

async function mailFetch(box, url, opt = {}) {
  const token = await mailToken(box, false).catch(() => null);
  if (!token) throw new Error(`${MAIL_PROV[box.type].name}: bitte neu anmelden.`);
  const r = await fetch(url, { ...opt, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  if (r.status === 401) { await mailDropToken(box.id); throw new Error(`${MAIL_PROV[box.type].name}: Anmeldung abgelaufen, bitte neu anmelden.`); }
  return r;
}

// Anmelden und die eigene Adresse lesen
async function mailConnect(box) {
  if (box.type === 'strato') {
    if (!/^https:\/\//.test(box.relayUrl || '')) throw new Error('Bitte die HTTPS-Adresse deines Vermittlers eintragen.');
    const origin = new URL(box.relayUrl).origin + '/*';
    const ok = await chrome.permissions.request({ origins: [origin] });
    if (!ok) throw new Error('Ohne Freigabe für den Vermittler geht es nicht.');
    const r = await fetch(box.relayUrl.replace(/\/$/, '') + '/health', { headers: { 'X-Key': box.relayKey || '' } }).catch(() => null);
    if (!r || !r.ok) throw new Error('Der Vermittler antwortet nicht. Ist er schon eingerichtet?');
    return box.email;
  }
  await mailToken(box, true);
  if (box.type === 'gmail') { const r = await mailFetch(box, 'https://gmail.googleapis.com/gmail/v1/users/me/profile'); if (!r.ok) throw new Error(`Gmail antwortet nicht (${r.status}).`); return (await r.json()).emailAddress; }
  const r = await mailFetch(box, 'https://graph.microsoft.com/v1.0/me'); if (!r.ok) throw new Error(`Outlook antwortet nicht (${r.status}).`);
  const me = await r.json(); return me.mail || me.userPrincipalName;
}

const b64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
function mimeText(from, to, subject, body) {
  return [`From: ${from}`, `To: ${to}`, `Subject: =?UTF-8?B?${b64(subject)}?=`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(body).replace(/(.{76})/g, '$1\r\n')].join('\r\n');
}

// E-Mail senden
async function mailSend(box, to, subject, body) {
  if (box.type === 'gmail') {
    const r = await mailFetch(box, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', body: JSON.stringify({ raw: b64u(mimeText(box.email, to, subject, body)) }) });
    if (!r.ok) throw new Error(`Gmail: Senden fehlgeschlagen (${r.status}).`);
  } else if (box.type === 'outlook') {
    const r = await mailFetch(box, 'https://graph.microsoft.com/v1.0/me/sendMail', { method: 'POST', body: JSON.stringify({ message: { subject, body: { contentType: 'Text', content: body }, toRecipients: [{ emailAddress: { address: to } }] }, saveToSentItems: true }) });
    if (!r.ok) throw new Error(`Outlook: Senden fehlgeschlagen (${r.status}).`);
  } else {
    const r = await fetch(box.relayUrl.replace(/\/$/, '') + '/send', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Key': box.relayKey || '' }, body: JSON.stringify({ from: box.email, to, subject, body }) });
    if (!r.ok) throw new Error(`Strato: Senden fehlgeschlagen (${r.status}).`);
  }
}

// Antworten von Kunden finden: { email → { ts, subject, snippet } }
async function mailReplies(box, emails, days = 14) {
  const want = new Set(emails.map((e) => e.toLowerCase()));
  const out = {};
  const take = (from, ts, subject, snippet) => {
    const m = String(from || '').toLowerCase().match(/[^<\s]+@[^>\s]+/); const e = m && m[0];
    if (e && want.has(e) && (!out[e] || out[e].ts < ts)) out[e] = { ts, subject: subject || '', snippet: (snippet || '').slice(0, 160) };
  };
  if (box.type === 'gmail') {
    const list = [...want];
    for (let i = 0; i < list.length; i += 25) {
      const q = `newer_than:${days}d in:inbox from:(${list.slice(i, i + 25).join(' OR ')})`;
      const r = await mailFetch(box, `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=50&q=${encodeURIComponent(q)}`);
      if (!r.ok) throw new Error(`Gmail: Suche fehlgeschlagen (${r.status}).`);
      for (const m of ((await r.json()).messages || []).slice(0, 50)) {
        const g = await mailFetch(box, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
        if (!g.ok) continue; const j = await g.json(); const h = Object.fromEntries((j.payload?.headers || []).map((x) => [x.name, x.value]));
        take(h.From, Number(j.internalDate), h.Subject, j.snippet);
      }
    }
  } else if (box.type === 'outlook') {
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const r = await mailFetch(box, `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$top=200&$select=from,subject,bodyPreview,receivedDateTime&$filter=receivedDateTime ge ${since}`);
    if (!r.ok) throw new Error(`Outlook: Abruf fehlgeschlagen (${r.status}).`);
    for (const m of (await r.json()).value || []) take(m.from?.emailAddress?.address, Date.parse(m.receivedDateTime), m.subject, m.bodyPreview);
  } else {
    const r = await fetch(box.relayUrl.replace(/\/$/, '') + '/replies', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Key': box.relayKey || '' }, body: JSON.stringify({ days, from: [...want] }) });
    if (!r.ok) throw new Error(`Strato: Abruf fehlgeschlagen (${r.status}).`);
    for (const m of (await r.json()).messages || []) take(m.from, Number(m.ts) || Date.parse(m.date), m.subject, m.snippet);
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = { mimeText, b64u };
