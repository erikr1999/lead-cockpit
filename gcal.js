/* Lead-Update – Google Kalender
 * Stufe 1: Link „In Google Kalender“ pro Termin (ohne Einrichtung).
 * Stufe 2: Automatische Übertragung über die Google Calendar API mit dem eigenen Google-Konto.
 *          Braucht eine OAuth-Client-ID (einmalig in der Google Cloud Console angelegt, siehe GOOGLE-KALENDER.txt). */

const GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const pad2 = (n) => String(n).padStart(2, '0');
const gStamp = (d) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;

function eventText(l, crmLeads) {
  return [
    l.phone ? `Telefon: ${l.phone}` : '', l.email ? `E-Mail: ${l.email}` : '',
    [l.insurer, l.premium ? `${l.premium.toLocaleString('de-DE')} €/Monat` : ''].filter(Boolean).join(' · '),
    l.apptWith ? `Termin mit: ${l.apptWith}` : '', `Status: ${l.status}`,
    l.id ? `CRM: ${crmLeads}/${l.id}` : '',
  ].filter(Boolean).join('\n');
}

// Stufe 1: vorausgefüllter Termin in Google Kalender (Klick auf „Speichern“ genügt)
function gcalLink(l, date, minutes, crmLeads) {
  const end = new Date(+date + (minutes || 60) * 60000);
  const q = new URLSearchParams({ action: 'TEMPLATE', text: `Termin: ${l.name}`, dates: `${gStamp(date)}/${gStamp(end)}`, ctz: 'Europe/Berlin', details: eventText(l, crmLeads) });
  return `https://calendar.google.com/calendar/render?${q}`;
}

// ---------- Stufe 2: Anmeldung (ohne Passwort-Speicherung; Google gibt einen Zugangsschlüssel für 1 Stunde) ----------
async function gcalToken(clientId, interactive) {
  const cached = await chrome.storage.local.get('gcalToken');
  const t = cached.gcalToken;
  if (t && t.exp > Date.now() + 60000 && t.client === clientId) return t.token;
  if (!clientId) throw new Error('Keine Google-Client-ID eingetragen.');
  const redirect = chrome.identity.getRedirectURL();
  const { gcalHint } = await chrome.storage.local.get('gcalHint');
  const q = new URLSearchParams({ client_id: clientId, response_type: 'token', redirect_uri: redirect, scope: GCAL_SCOPE, include_granted_scopes: 'true' });
  if (!interactive) q.set('prompt', 'none'); else q.set('prompt', 'select_account');
  if (gcalHint) q.set('login_hint', gcalHint);
  const url = await chrome.identity.launchWebAuthFlow({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, interactive: !!interactive });
  const h = new URLSearchParams(new URL(url).hash.slice(1));
  if (h.get('error')) throw new Error(h.get('error'));
  const token = h.get('access_token');
  if (!token) throw new Error('Google hat keinen Zugang erteilt.');
  await chrome.storage.local.set({ gcalToken: { token, exp: Date.now() + Number(h.get('expires_in') || 3600) * 1000, client: clientId } });
  return token;
}
async function gcalApi(token, method, path, body) {
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401) { await chrome.storage.local.remove('gcalToken'); throw new Error('Google-Anmeldung abgelaufen – bitte neu verbinden.'); }
  return r;
}
async function gcalConnect(clientId) {
  const token = await gcalToken(clientId, true);
  const r = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary', { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Google Kalender antwortet nicht (${r.status}).`);
  const cal = await r.json();
  await chrome.storage.local.set({ gcalHint: cal.id, gcalAccount: cal.id });
  return cal.id;
}
async function gcalDisconnect() { await chrome.storage.local.remove(['gcalToken', 'gcalAccount', 'gcalHint', 'gcalSynced']); }

// Feste Termin-ID je Lead: dieselbe Person hat immer genau einen Kalendertermin, der bei Verschiebung angepasst wird
const gcalEventId = (leadId) => 'lu' + leadId.replace(/[^0-9a-f]/gi, '').toLowerCase();

// Termine übertragen: neue anlegen, verschobene anpassen, Unverändertes überspringen
async function gcalSync(leads, opts) {
  const { clientId, minutes, crmLeads, interactive } = opts;
  const token = await gcalToken(clientId, !!interactive);
  const { gcalSynced = {} } = await chrome.storage.local.get('gcalSynced');
  const now = Date.now();
  const res = { created: 0, moved: 0, same: 0, failed: 0 };
  for (const l of leads) {
    if (!l.id || !l.nextAppt || +l.nextAppt < now - 3600e3 || l.closed || l.lost) continue;
    const start = +l.nextAppt;
    if (gcalSynced[l.id] === start) { res.same++; continue; }
    const id = gcalEventId(l.id);
    const ev = {
      summary: `Termin: ${l.name}`, description: eventText(l, crmLeads),
      start: { dateTime: new Date(start).toISOString(), timeZone: 'Europe/Berlin' },
      end: { dateTime: new Date(start + (minutes || 60) * 60000).toISOString(), timeZone: 'Europe/Berlin' },
      source: { title: 'PKV-CRM', url: `${crmLeads}/${l.id}` },
    };
    let r = await gcalApi(token, 'POST', 'events', { id, ...ev });
    if (r.status === 409) { r = await gcalApi(token, 'PATCH', `events/${id}`, { ...ev, status: 'confirmed' }); if (r.ok) res.moved++; }
    else if (r.ok) res.created++;
    if (r.ok) gcalSynced[l.id] = start; else res.failed++;
  }
  await chrome.storage.local.set({ gcalSynced, gcalLast: { ts: now, ...res } });
  return res;
}

if (typeof module !== 'undefined') module.exports = { gcalLink, gcalEventId, gStamp, eventText };
