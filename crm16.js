/* Lead-Update 1.6 – mehr aus dem CRM: Wiedervorlagen, Dashboard-Zahlen, Buchungslinks, Hot Leads,
 * Automatisierungen, „Alte Leads“, Kundendaten live, Lead-ROI pro Liste.
 * Alles bezieht sich nur auf die Person, die im CRM angemeldet ist. */

/* ====================== läuft im CRM-Tab (per chrome.scripting) ====================== */

// Dashboard: Kennzahlen für „Diesen Monat“, „7 Tage“ und „Alle“ (danach wieder die vorher gewählte Ansicht)
async function readDashboardInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const main = () => document.querySelector('main');
  const txt = () => main()?.innerText || '';
  const btn = (t) => [...(main()?.querySelectorAll('button') || [])].find((b) => b.textContent.trim() === t);
  const langBtn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  const ready = () => /GELDEINGANG|ANRUFE GETÄTIGT/.test(txt());
  for (let i = 0; i < 60 && !ready(); i++) {
    if (document.querySelector('input[type="password"]')) return { login: true };
    if (i === 12 && langBtn('DE') && !/Übersicht/.test(txt())) langBtn('DE').click();
    await sleep(250);
  }
  if (!ready()) return { error: 'Dashboard nicht geladen' };
  const num = (s) => {
    if (s == null) return null;
    let t = String(s).replace(/[€%\s]/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = parseFloat(t); return isNaN(n) ? null : n;
  };
  const LABELS = { geld: 'GELDEINGANG', mandatQuote: 'MANDAT-QUOTE', ersteMandat: 'ERSTGESPRÄCH & MANDAT', beratungMandat: 'BERATUNGSGESP. & MANDAT',
    beratungZahlung: 'BERATUNGSGESP. & ZAHLUNG', calls: 'ANRUFE GETÄTIGT', leads: 'LEADS', kosten: 'LEAD-KOSTEN GESAMT', abschluesse: 'ABSCHLÜSSE',
    mandSent: 'MANDATE VERSENDET', mandBack: 'MANDATE ZURÜCK', erst: 'ERSTGESPRÄCH', beratung: 'BERATUNGSGESPRÄCH',
    heute: 'HEUTIGE TERMINE', anstehend: 'ANSTEHENDE TERMINE', abgesagt: 'ABGESAGT', noShows: 'NO-SHOWS' };
  const parse = () => {
    const L = txt().split('\n').map((s) => s.trim()).filter(Boolean);
    const o = {};
    for (const [k, lab] of Object.entries(LABELS)) {
      const i = L.indexOf(lab); if (i < 0) continue;
      for (let j = i + 1; j < Math.min(L.length, i + 4); j++) if (/^-?[\d.,]+\s*(%|€)?$/.test(L[j])) { o[k] = num(L[j]); break; }
    }
    const m = txt().match(/(\d+)\s+Leads\s*·\s*Gesamtkosten\s*([\d.,]+)\s*€/);
    if (m) { o.leadsTotal = Number(m[1]); o.costTotal = num(m[2]); }
    const m2 = txt().match(/([\d.,]+)\s*€\s*offen\s*·\s*([\d.,]+)\s*€\s*beglichen/);
    if (m2) { o.costOpen = num(m2[1]); o.costPaid = num(m2[2]); }
    return o;
  };
  const isActive = (b) => b && /bg-(slate|blue)-(900|600|700)|text-white/.test(b.className);
  const PERIODS = [['month', 'Diesen Monat'], ['week', '7 Tage'], ['all', 'Alle']];
  const original = PERIODS.map((p) => p[1]).concat(['Heute', 'Gestern', 'Letzte 2 Wochen', 'Letzter Monat', 'Custom']).find((t) => isActive(btn(t)));
  const out = {};
  const settle = async () => { let last = '', same = 0; for (let i = 0; i < 30; i++) { await sleep(250); const t = txt(); if (t === last) { if (++same >= 3) return; } else same = 0; last = t; } };
  for (const [k, label] of PERIODS) {
    const b = btn(label); if (!b) continue;
    if (!isActive(b)) { b.click(); await sleep(400); }
    await settle();
    out[k] = parse();
  }
  if (original && original !== 'Alle' && btn(original) && original !== 'Custom') { btn(original).click(); await sleep(300); }
  return { dash: out };
}

// Wiedervorlagen-Seite: alle offenen Wiedervorlagen mit Grund und Dauer
async function readFollowupsInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const main = () => document.querySelector('main');
  const fiber = (el) => { const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$')); return k ? el[k] : null; };
  const itemOf = (el) => { let f = fiber(el); for (let i = 0; i < 4 && f; i++, f = f.return) if (f.memoizedProps && f.memoizedProps.item) return f.memoizedProps.item; return null; };
  const cards = () => [...(main()?.querySelectorAll('div.rounded-xl.border') || [])].map(itemOf).filter(Boolean);
  for (let i = 0; i < 60; i++) {
    if (document.querySelector('input[type="password"]')) return { login: true };
    if (cards().length || /Keine (offenen )?Wiedervorlagen|0 offene/i.test(main()?.innerText || '')) break;
    await sleep(250);
  }
  await sleep(400);
  const items = cards().map((it) => ({
    id: it.followUpId || it.id, type: it.type || 'followup', at: it.scheduled_at, dur: it.duration_minutes || null, notes: it.notes || '',
    leadId: it.lead && it.lead.id, name: it.lead ? `${it.lead.first_name || ''} ${it.lead.last_name || ''}`.replace(/\s+/g, ' ').trim() : '',
    status: it.lead && it.lead.status, insurer: it.lead && it.lead.insurance_company, phone: it.lead && it.lead.phone,
    who: it.assigned_user_profile && it.assigned_user_profile.full_name || '', kind: it.booking_type_name || '',
  }));
  const m = (main()?.innerText || '').match(/(\d+)\s+offene Wiedervorlagen/);
  return { items, open: m ? Number(m[1]) : items.length };
}

// Kalender: die eigenen Buchungslinks („Ihre Schnellzugriffslinks“)
async function readBookingInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const links = () => [...document.querySelectorAll('main a[href*="/book/"]')];
  for (let i = 0; i < 40 && !links().length; i++) {
    if (document.querySelector('input[type="password"]')) return { login: true };
    await sleep(250);
  }
  const seen = new Set();
  let me = '';
  try {
    const nav = document.querySelector('aside') || document.querySelector('nav');
    const p = [...(nav ? nav.querySelectorAll('p') : [])].find((x) => x.nextElementSibling && x.parentElement.previousElementSibling
      && /^[A-ZÄÖÜ]{1,2}$/.test(x.parentElement.previousElementSibling.textContent.trim()) && x.textContent.trim().length > 2);
    me = p ? p.textContent.trim() : '';
  } catch (e) {}
  return { me, booking: links().map((a) => ({ label: (a.parentElement?.innerText || '').split('\n')[0].trim() || a.pathname.split('/').pop(), url: a.href }))
    .filter((x) => !seen.has(x.url) && seen.add(x.url)) };
}

// Wiedervorlage im CRM als erledigt markieren (Haken auf der Wiedervorlagen-Seite)
async function completeFollowupInPage(followUpId) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const main = () => document.querySelector('main');
  const fiber = (el) => { const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$')); return k ? el[k] : null; };
  const itemOf = (el) => { let f = fiber(el); for (let i = 0; i < 4 && f; i++, f = f.return) if (f.memoizedProps && f.memoizedProps.item) return f.memoizedProps.item; return null; };
  const find = () => [...(main()?.querySelectorAll('div.rounded-xl.border') || [])].find((c) => { const it = itemOf(c); return it && (it.followUpId === followUpId || it.id === followUpId); });
  for (let i = 0; i < 60 && !find(); i++) {
    if (document.querySelector('input[type="password"]')) return { ok: false, msg: 'Bitte zuerst im CRM anmelden.' };
    await sleep(250);
  }
  const card = find(); if (!card) return { ok: false, msg: 'Wiedervorlage im CRM nicht gefunden – vielleicht schon erledigt.' };
  const b = card.querySelector('button[title="Als erledigt markieren"], button[title="Mark as done"]') || [...card.querySelectorAll('button')].find((x) => x.querySelector('svg.lucide-check'));
  if (!b) return { ok: false, msg: 'Haken „Als erledigt markieren“ nicht gefunden' };
  b.click();
  for (let i = 0; i < 40; i++) { await sleep(250); if (!find()) return { ok: true }; }
  return { ok: false, msg: 'Das CRM hat die Wiedervorlage nicht abgehakt' };
}

// Lead-Seite: Notizen (mit Zeitstempel), alle Kundendaten und die Automatisierungen in einem Rutsch
async function readLeadPageInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const id = location.pathname.split('/').pop();
  const head = () => [...document.querySelectorAll('main *')].find((e) => e.children.length === 0 && /^(Notizen & Kommentare|Notes & Comments)$/.test(e.textContent.trim()));
  for (let i = 0; i < 60 && !head(); i++) {
    if (document.querySelector('input[type="password"]')) return { error: 'Bitte zuerst im CRM anmelden.' };
    if (i === 10) { const t = [...document.querySelectorAll('main button')].find((b) => b.textContent.trim() === 'CRM'); if (t) t.click(); }
    await sleep(250);
  }
  const h = head(); if (!h) return { error: 'Notizen nicht gefunden' };
  let box = h; for (let i = 0; i < 6 && box.parentElement; i++) { box = box.parentElement; if (box.querySelector('textarea')) break; }
  await sleep(400);
  const items = [];
  for (const el of box.querySelectorAll('.group')) {
    const date = [...el.querySelectorAll('span')].map((x) => x.textContent.trim()).find((t) => /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/.test(t));
    if (!date) continue;
    const by = el.querySelector('span.font-semibold, span')?.textContent.trim() || '';
    const text = [...el.querySelectorAll('p')].map((p) => p.innerText.trim()).join('\n').trim();
    const tag = [...el.querySelectorAll('span')].map((x) => x.textContent.trim()).find((t) => t && t !== by && t !== date && t !== '·' && t.length < 30) || '';
    const [d, m, y, hh, mm] = date.match(/\d+/g).map(Number);
    items.push({ d: new Date(y, m - 1, d, hh, mm).getTime(), by, t: text, tag });
  }
  // Kundendaten: der Lead steckt im Zustand der Seite (React)
  let lead = null;
  try {
    const start = [...document.querySelectorAll('main button')].find((b) => /^(CRM|Kundendaten|Automatisierungen)$/.test(b.textContent.trim()));
    const k = start && Object.keys(start).find((x) => x.startsWith('__reactFiber$'));
    let f = k && start[k];
    for (let d = 0; f && d < 20 && !lead; d++, f = f.return) {
      for (let s = f.memoizedState, i = 0; s && i < 60 && !lead; s = s.next, i++) {
        const v = s.memoizedState;
        if (v && typeof v === 'object' && !Array.isArray(v) && v.id === id && 'first_name' in v) lead = v;
      }
    }
  } catch (e) {}
  const KEYS = ['status', 'is_hot_lead', 'is_client', 'list_name', 'source', 'lead_cost', 'invoice_amount', 'invoice_date', 'commission_amount',
    'monthly_savings', 'current_monthly_payment', 'new_monthly_payment', 'new_insurance_company', 'new_tariff_name', 'new_tariff_start', 'new_deductible',
    'tariff_name', 'deductible', 'insurance_company', 'insurance_number', 'date_of_birth', 'birth_place', 'insured_since', 'professional_status', 'salutation',
    'street', 'house_number', 'postal_code', 'city', 'mobile', 'phone', 'email', 'company_name', 'notes', 'user_lead_info_comment', 'short_code',
    'created_at', 'lead_registered_at', 'mandate_sent_at', 'call_attempts', 'first_name', 'last_name'];
  let slim = null;
  if (lead) { slim = { id }; for (const k of KEYS) if (lead[k] != null && lead[k] !== '') slim[k] = lead[k]; if (!slim.list_name && lead.category && lead.category.name) slim.list_name = lead.category.name; }
  // Automatisierungen: Reiter kurz öffnen und lesen
  let auto = null;
  try {
    const tab = [...document.querySelectorAll('main button')].find((b) => /^(Automatisierungen|Automations)$/.test(b.textContent.trim()));
    if (tab) {
      tab.click();
      const campSel = () => [...document.querySelectorAll('main select')].find((s) => s.options.length && s.options[0].value === '' && /Kampagne|campaign/i.test(s.options[0].textContent));
      for (let i = 0; i < 24 && !(campSel() || /System-Kampagnen/.test(document.querySelector('main').innerText)); i++) await sleep(250);
      await sleep(300);
      const t = document.querySelector('main').innerText;
      const part = (from, to) => { const a = t.indexOf(from); if (a < 0) return []; const b = to ? t.indexOf(to, a + from.length) : -1; return t.slice(a + from.length, b > a ? b : undefined).split('\n').map((x) => x.trim()).filter((x) => x && !/^Noch keine Einträge\.?$/.test(x)); };
      const s = campSel();
      auto = { campaigns: s ? [...s.options].filter((o) => o.value).map((o) => o.textContent.trim()) : [],
        reminders: part('Erinnerungen', 'System-Kampagnen').slice(0, 20), system: part('System-Kampagnen').slice(0, 30) };
    }
  } catch (e) {}
  return { items, lead: slim, auto };
}

/* ====================== läuft in der Berichtseite ====================== */
let CRMX = { ts: 0 }; // { ts, me, dash:{month,week,all}, fu:{ts,items,open}, booking:[], campaigns:[] }
let KPIH = {}; // Tageswerte „Alle“ aus dem Dashboard (für den Verlauf)
let LIVE = {}; // je Lead-ID: { ts, lead, auto }
let ARCHIVED = {}; // als „alt“ markierte Leads (bis sie aus der Liste verschwunden sind)
let LISTPRICES = {}; // Preis pro Lead je Liste (eigene Angabe)
let LASTDATA = null;
let crmxBusy = false;

async function loadCrm16Stores() {
  CRMX = window.__FIXTURE_CRMX || (await store.get('crmExtras', { ts: 0 })) || { ts: 0 };
  KPIH = (await store.get('kpiHistory', {})) || {};
  ARCHIVED = (await store.get('archived', {})) || {};
  LISTPRICES = (await store.get('listPrices', {})) || {};
  const cut = Date.now() - 3 * 864e5;
  for (const [k, v] of Object.entries(ARCHIVED)) if (v < cut) delete ARCHIVED[k];
}
const meName = () => (A && A.me && A.me.name) || CRMX.me || settings.sender || '';
// Absender für Entwürfe: eigener Eintrag, sonst der im CRM angemeldete Name
const senderName = () => settings.sender || (A && A.me && A.me.name) || CRMX.me || '';
// Leads, die gerade als „alt“ markiert wurden, sofort ausblenden
function withoutArchived(data) {
  if (!data || !data.ids || !Object.keys(ARCHIVED).length) return data;
  const keep = data.ids.map((id) => !(id && ARCHIVED[id]));
  const pick = (arr) => (arr ? arr.filter((_, i) => keep[i]) : arr);
  return { ...data, cards: pick(data.cards), ids: pick(data.ids), raws: pick(data.raws), total: data.total ? data.total - keep.filter((k) => !k).length : data.total };
}
// eingeloggten Namen übernehmen, wenn noch nichts eingetragen ist
async function adoptMe(me) {
  if (!me || !me.name) return;
  CRMX.me = me.name;
  if (!settings.sender || !settings.firstName) {
    if (!settings.sender) settings.sender = me.name;
    if (!settings.firstName) settings.firstName = me.name.split(/\s+/)[0];
    await store.set('settings', settings);
  }
}

// Kundendaten aus der Leadliste in die Detaildaten übernehmen (Geburtstage, Leitfaden, Kunden-Check funktionieren dann ohne Komplett-Backup)
const isoToDe = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : String(v || ''); };
const deNum = (n) => (n == null || n === '' ? '' : typeof n === 'number' ? n.toLocaleString('de-DE') : String(n));
function rawToFields(r) {
  const f = {};
  const put = (k, v) => { if (v != null && v !== '') f[k] = String(v); };
  put('Geburtsdatum', r.date_of_birth ? isoToDe(r.date_of_birth) : '');
  put('Geburtsort', r.birth_place); put('Versichert seit', isoToDe(r.insured_since)); put('Tarifname', r.tariff_name);
  put('Selbstbeteiligung (€)', deNum(r.deductible)); put('Monatsbeitrag (€)', deNum(r.current_monthly_payment));
  put('Neue Versicherungsgesellschaft', r.new_insurance_company); put('Neuer Tariff Name', r.new_tariff_name);
  put('Beginn neuer Tarif', r.new_tariff_start ? isoToDe(r.new_tariff_start) : ''); put('Neuer Monatsbeitrag (€)', deNum(r.new_monthly_payment));
  put('Neue Selbstbeteiligung (€)', deNum(r.new_deductible)); put('Monatliche Ersparnis (€)', deNum(r.monthly_savings));
  put('Berufsstand', r.professional_status); put('Notizen', r.notes); put('Lead-Information', r.user_lead_info_comment);
  put('Straße', r.street); put('Hausnummer', r.house_number); put('Postleitzahl', r.postal_code); put('Stadt', r.city);
  put('Versicherungsgesellschaft', r.insurance_company); put('Mobil', r.mobile);
  return f;
}
function mergeRawDetails(a) {
  if (!a) return;
  for (const l of a.leads) {
    const r = (l.id && LIVE[l.id] && LIVE[l.id].lead) || l.raw; if (!r || !l.id) continue;
    const f = rawToFields(r); if (!Object.keys(f).length) continue;
    const d = DETAILS[l.id] || (DETAILS[l.id] = { f: {}, a: [], fromList: true });
    d.f = { ...(d.f || {}), ...f };
  }
}

// Zusatzdaten aus dem CRM holen (Dashboard, Wiedervorlagen, Buchungslinks) – im Hintergrund, höchstens alle 15 Minuten
async function loadCrmExtras(force) {
  if (window.__FIXTURE || crmxBusy) return;
  if (!force && CRMX.ts && Date.now() - CRMX.ts < 15 * 60000) return;
  crmxBusy = true;
  let tab;
  const next = { ...CRMX };
  try {
    const step = async (path, func, args) => {
      if (!tab) tab = await chrome.tabs.create({ url: CRM_ORIGIN + path, active: false });
      else await chrome.tabs.update(tab.id, { url: CRM_ORIGIN + path });
      await sleep(300); await waitForTab(tab.id);
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args: args || [], world: 'MAIN' });
      return res && res.result;
    };
    // Buchungslinks zuerst: die braucht jede Mail der Aktion 2027
    const b = await step('/calendar', readBookingInPage).catch(() => null);
    if (b && b.login) return;
    if (b && b.booking && b.booking.length) { next.booking = b.booking; CRMX.booking = b.booking; }
    if (b && b.me) { next.me = b.me; CRMX.me = b.me; adoptMe({ name: b.me }); }
    const d = await step('/dashboard', readDashboardInPage).catch(() => null);
    if (d && d.login) return;
    if (d && d.dash && d.dash.all) {
      next.dash = d.dash; next.dashTs = Date.now();
      KPIH[dayKey(new Date())] = d.dash.all;
      for (const k of Object.keys(KPIH).sort().slice(0, -120)) delete KPIH[k];
      store.set('kpiHistory', KPIH);
    }
    const f = await step('/follow-ups', readFollowupsInPage).catch(() => null);
    if (f && f.items) next.fu = { ts: Date.now(), items: f.items, open: f.open };
    next.ts = Date.now();
    CRMX = next; await store.set('crmExtras', CRMX);
    if (A) renderAll();
  } finally {
    if (tab) chrome.tabs.remove(tab.id).catch(() => {});
    crmxBusy = false;
  }
}

/* ---------- 3: Buchungslinks ---------- */
// Buchungslinks sofort holen, falls noch keine da sind (z. B. Mail direkt nach dem Start geöffnet)
let bookingBusy = null;
async function ensureBooking() {
  if ((CRMX.booking || []).length || window.__FIXTURE) return;
  if (bookingBusy) return bookingBusy;
  bookingBusy = (async () => {
    let tab;
    try {
      tab = await chrome.tabs.create({ url: CRM_ORIGIN + '/calendar', active: false });
      await sleep(300); await waitForTab(tab.id);
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readBookingInPage, world: 'MAIN' });
      const b = res && res.result;
      if (b && b.booking && b.booking.length) { CRMX.booking = b.booking; await store.set('crmExtras', CRMX); }
      if (b && b.me) { CRMX.me = b.me; await adoptMe({ name: b.me }); }
    } catch (e) {} finally { if (tab) chrome.tabs.remove(tab.id).catch(() => {}); bookingBusy = null; }
  })();
  return bookingBusy;
}
function bookingUrl(part) {
  const B = CRMX.booking || []; if (!B.length) return '';
  const p = String(part || settings.bookingDefault || '').trim().toLowerCase();
  const hit = (p && (B.find((x) => x.label.toLowerCase() === p) || B.find((x) => x.label.toLowerCase().includes(p)))) || B.find((x) => /^erstgespräch$/i.test(x.label)) || B[0];
  return hit ? hit.url : '';
}
// in Standard-Entwürfe einen Satz mit dem Buchungslink einbauen
function withBooking(d, l, kind) {
  const url = settings.bookingInDrafts ? bookingUrl() : '';
  if (!url || !d || /\/book\//.test(d.body) || !['unreached', 'Termin No Show', 'Termin', 'followup'].includes(kind || tplKey(l.status))) return d;
  const line = `Wenn es Ihnen lieber ist, suchen Sie sich hier direkt einen passenden Termin aus:\n${url}`;
  const i = d.body.lastIndexOf('\n\nViele Grüße');
  return { ...d, body: i > 0 ? d.body.slice(0, i) + '\n\n' + line + d.body.slice(i) : d.body + '\n\n' + line };
}
// Beitragserhöhungs-Aktion & Rückhol-Mail: der eigene Buchungslink steht immer drin (auch bei eigenen Vorlagen ohne {buchungslink})
function withCalLink(d) {
  const url = bookingUrl();
  if (!url || !d || /\/book\//.test(d.body)) return d;
  const line = `Hier können Sie sich direkt selbst einen Termin für ein kurzes Telefonat aussuchen:\n${url}`;
  const i = d.body.lastIndexOf('\n\nViele Grüße');
  return { ...d, body: i > 0 ? d.body.slice(0, i) + '\n\n' + line + d.body.slice(i) : d.body + '\n\n' + line };
}
const bookingChip = (l) => (CRMX.booking || []).length ? `<button type="button" class="chip" data-book="${esc(l.key)}" title="Deinen Buchungslink kopieren oder per WhatsApp schicken – der Kunde bucht selbst einen Termin">🔗 Buchungslink</button>` : '';
function openBookingMenu(btn, l) {
  document.querySelectorAll('.book-menu').forEach((m) => m.remove());
  const n = waNumber(l.phone);
  const menu = document.createElement('div'); menu.className = 'book-menu';
  menu.innerHTML = (CRMX.booking || []).map((b, i) => `<div class="bm-row"><span>${esc(b.label)}</span><button type="button" class="chip" data-bm-copy="${i}">📋 Kopieren</button>${n ? `<a class="chip" target="_blank" rel="noopener" href="https://wa.me/${n}?text=${encodeURIComponent(`${salutation(l.name)}, hier können Sie sich direkt einen passenden Termin aussuchen: ${b.url}\nViele Grüße, ${senderName()}`)}">💬 WhatsApp</a>` : ''}</div>`).join('');
  btn.insertAdjacentElement('afterend', menu);
  menu.onclick = async (e) => { const c = e.target.closest('[data-bm-copy]'); if (c) { await copyText(CRMX.booking[Number(c.dataset.bmCopy)].url); toast('Buchungslink kopiert'); menu.remove(); } else if (e.target.closest('a')) setTimeout(() => menu.remove(), 100); };
  setTimeout(() => document.addEventListener('click', function off(ev) { if (!menu.contains(ev.target) && ev.target !== btn) { menu.remove(); document.removeEventListener('click', off, true); } }, true), 0);
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-book]'); if (b) { const l = leadByKey(b.dataset.book); if (l) openBookingMenu(b, l); } });
function fillBookingSettings() {
  const sel = document.querySelector('#settings select[name="bookingDefault"]'); if (!sel) return;
  const B = CRMX.booking || [];
  sel.innerHTML = '<option value="">Erstgespräch (Standard)</option>' + B.map((b) => `<option value="${esc(b.label)}">${esc(b.label)}</option>`).join('');
  const st = document.querySelector('#booking-state');
  if (st) st.textContent = B.length ? `${B.length} Links aus deinem CRM-Kalender: ${B.map((b) => b.label).join(', ')}` : 'Noch keine Links gelesen – kommt beim nächsten Aktualisieren aus dem CRM-Kalender.';
}

/* ---------- 1: Wiedervorlagen aus dem CRM ---------- */
const FU_STATUS = { new: 'Neu', not_reached: 'Nicht erreicht', reached: 'Erreicht', appointment_specialist: 'Termin', tariff_change: 'Tarifwechsel', ouw: 'OUW', no_interest: 'Kein Interesse',
  email_not_reached: 'Email nicht erreicht', wrong_number: 'Falsche Nummer', email_wrong_number: 'Email falsche Nummer', mandate_sent: 'Mandat versendet', not_optimizable: 'Nicht optimierbar' };
function myFollowups() {
  if (!CRMX.fu || !CRMX.fu.items) return null;
  const me = meName().toLowerCase();
  return CRMX.fu.items.filter((x) => !x.who || !me || x.who.toLowerCase() === me).map((x) => ({ ...x, date: new Date(x.at) })).filter((x) => !isNaN(x.date)).sort((a, b) => a.date - b.date);
}
function crmFollowCard() {
  const F = myFollowups(); if (!F) return '';
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const overdue = F.filter((x) => x.date < now), soon = F.filter((x) => x.date >= now && x.date - start < 14 * 864e5), later = F.length - overdue.length - soon.length;
  const showAll = !!crmFollowCard.all;
  const row = (x, od) => {
    const l = A.leads.find((y) => y.id === x.leadId);
    const st = l ? l.status : FU_STATUS[x.status] || '';
    const lk = l ? nameLink(l) : `<a class="lead-link" href="${CRM_LEADS}/${esc(x.leadId)}" target="_blank" rel="noopener">${esc(x.name || 'Lead')}</a>`;
    return `<li class="row compact"><div class="date-pill ${od ? 'red' : sameDay(x.date, now) ? 'green' : ''}"><b>${x.date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</b><span>${fmtHM(x.date)}</span></div>
      <div class="row-main"><div class="row-title">${lk} ${st ? badge(st) : ''}</div>
      ${x.notes ? `<div class="row-why">${esc(x.notes)}</div>` : ''}<div class="row-meta">${[x.insurer, x.dur ? x.dur + ' Min' : '', od ? `seit ${daysAgoText(Math.floor((start - new Date(x.date.getFullYear(), x.date.getMonth(), x.date.getDate())) / 864e5)).replace('vor ', '')}` : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
      <div class="row-actions">${l ? telLink(l) + guideBtn(l) + actBtn(l) : x.phone ? `<a class="chip" href="tel:${esc(x.phone)}">📞</a>` : ''}<button type="button" class="chip" data-fu-done="${esc(x.id)}" title="Im CRM als erledigt markieren">✓ Erledigt</button></div></li>`;
  };
  const lim = showAll ? 999 : 6;
  return `<section class="card">
    <div class="card-head"><h2>🔁 Wiedervorlagen aus dem CRM <span class="count">${F.length}</span></h2><a class="btn small ghost" href="${CRM_ORIGIN}/follow-ups" target="_blank" rel="noopener">Im CRM ↗</a></div>
    <p class="muted small">${overdue.length ? `<b class="red-text">${overdue.length} überfällig</b> · ` : ''}${soon.length} in den nächsten 14 Tagen${later > 0 ? ` · ${later} später` : ''} · Stand ${fmtHM(CRMX.fu.ts)} Uhr</p>
    ${overdue.length ? `<h3 class="od">Überfällig</h3><ul class="list">${overdue.slice(-lim).reverse().map((x) => row(x, true)).join('')}</ul>` : ''}
    <h3>Anstehend</h3><ul class="list">${soon.slice(0, lim).map((x) => row(x, false)).join('') || '<li class="empty">Keine in den nächsten 14 Tagen.</li>'}</ul>
    ${(overdue.length > 6 || soon.length > 6) ? `<button type="button" class="btn small ghost" data-fu-all>${showAll ? 'Weniger anzeigen' : 'Alle anzeigen'}</button>` : ''}
  </section>`;
}
async function completeFollowup(id, btn) {
  if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Wirklich erledigt?'; setTimeout(() => { if (btn.isConnected) { btn.dataset.sure = ''; btn.textContent = '✓ Erledigt'; } }, 4000); return; }
  btn.disabled = true; btn.textContent = '⏳';
  let tab;
  try {
    tab = await chrome.tabs.create({ url: CRM_ORIGIN + '/follow-ups', active: false });
    await waitForTab(tab.id);
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: completeFollowupInPage, args: [id], world: 'MAIN' });
    const r = (res && res.result) || { ok: false, msg: 'Keine Antwort vom CRM' };
    if (!r.ok) throw new Error(r.msg);
    CRMX.fu.items = CRMX.fu.items.filter((x) => x.id !== id); await store.set('crmExtras', CRMX);
    toast('✓ Wiedervorlage im CRM erledigt'); renderAll();
  } catch (e) { toast('Nicht erledigt: ' + (e.message || e)); btn.disabled = false; btn.textContent = '✓ Erledigt'; btn.dataset.sure = ''; }
  finally { if (tab) chrome.tabs.remove(tab.id).catch(() => {}); }
}
document.addEventListener('click', (e) => {
  let b;
  if ((b = e.target.closest('[data-fu-done]'))) completeFollowup(b.dataset.fuDone, b);
  else if (e.target.closest('[data-fu-all]')) { crmFollowCard.all = !crmFollowCard.all; renderAll(); }
});

/* ---------- 4: Dashboard-Zahlen ---------- */
function crmDashCard() {
  const D = CRMX.dash; if (!D || !D.all) return '';
  const per = pref.get('dashP', 'month');
  const v = D[per] || D.all;
  const n = (x, suf = '') => (x == null ? '–' : x.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + suf);
  // Verlauf: Vergleich mit dem Stand vor ~7 Tagen (Werte „Alle“)
  const days = Object.keys(KPIH).sort();
  const today = dayKey(new Date());
  const ref = days.filter((d) => d <= dayKey(new Date(Date.now() - 6 * 864e5))).pop();
  const delta = (k) => { if (!ref || !KPIH[today] || KPIH[today][k] == null || KPIH[ref][k] == null) return ''; const dd = KPIH[today][k] - KPIH[ref][k]; return dd ? `<small class="${dd > 0 ? 'up' : 'down'}">${dd > 0 ? '+' : ''}${dd.toLocaleString('de-DE')} seit ${new Date(ref).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</small>` : ''; };
  const tile = (label, val, k, cls = '') => `<div class="dk ${cls}"><span>${label}</span><b>${val}</b>${k ? delta(k) : ''}</div>`;
  return `<section class="card highlight">
    <div class="card-head"><h2>📊 Deine Zahlen aus dem CRM</h2>
      <div class="seg">${[['month', 'Monat'], ['week', '7 Tage'], ['all', 'Gesamt']].map(([k, t]) => `<button type="button" class="${per === k ? 'active' : ''}" data-dash-p="${k}">${t}</button>`).join('')}</div></div>
    <p class="muted small">Direkt aus deinem CRM-Dashboard (nur deine zugewiesenen Leads) · Stand ${fmtHM(CRMX.dashTs || CRMX.ts)} Uhr${ref ? '' : ' · Der Wochenvergleich baut sich ab heute auf.'}</p>
    <div class="dash-grid">
      ${tile('Geldeingang', v.geld != null ? eur(v.geld) : '–', per === 'all' && 'geld', 'accent')}
      ${tile('Mandat-Quote', n(v.mandatQuote, ' %'))}
      ${tile('Erstgespräch → Mandat', n(v.ersteMandat, ' %'))}
      ${tile('Beratung → Zahlung', n(v.beratungZahlung, ' %'))}
      ${tile('Anrufe getätigt', n(v.calls), per === 'all' && 'calls')}
      ${tile('Mandate versendet', n(v.mandSent), per === 'all' && 'mandSent')}
      ${tile('Mandate zurück', n(v.mandBack), per === 'all' && 'mandBack')}
      ${tile('Erstgespräche', n(v.erst), per === 'all' && 'erst')}
      ${tile('Beratungsgespräche', n(v.beratung), per === 'all' && 'beratung')}
      ${tile('Abschlüsse', n(v.abschluesse), per === 'all' && 'abschluesse')}
      ${tile('Leads', n(v.leads))}
      ${tile('Termine heute / anstehend', `${n(v.heute)} / ${n(v.anstehend)}`)}
      ${tile('Abgesagt / No-Shows', `${n(v.abgesagt)} / ${n(v.noShows)}`)}
    </div>
  </section>`;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-dash-p]'); if (b) { pref.set('dashP', b.dataset.dashP); renderGoals(A); } });

/* ---------- 5: Hot Leads ---------- */
function hotCard(a) {
  const hot = a.leads.filter((l) => l.hot && !l.closed && !l.lost).sort((x, y) => (y.score ?? 0) - (x.score ?? 0));
  if (!hot.length) return '';
  return `<section class="card hot-card"><div class="card-head"><h2>🔥 Hot Leads <span class="count">${hot.length}</span></h2><a class="btn small ghost" href="${CRM_ORIGIN}/hot-leads" target="_blank" rel="noopener">Im CRM ↗</a></div>
    <p class="muted small">Im CRM als „heiß“ markiert – stehen auch im Anruf-Modus ganz vorn.</p>
    <ul class="list">${hot.slice(0, 8).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)} ${scorePill(l.score)}</div><div class="row-meta">${leadMeta(l)}${l.lastWhen ? ' · ' + esc(l.lastWhen) : ''}</div></div>
      <div class="row-actions">${telLink(l)}${guideBtn(l)}${actBtn(l)}${waBtn(l)}${draftBtn(l)}</div></li>`).join('')}</ul></section>`;
}

/* ---------- 7: „Alte Leads“ ---------- */
function archiveCandidates(a) {
  return a.leads.filter((l) => l.id && !l.closed && !l.hot && (
    (['Falsche Nummer', 'Email falsche Nummer', 'Termin Reklamation'].includes(l.status) && (l.lastDays ?? 0) >= 14)
    || (UNREACHED.includes(l.status) && l.attempts >= 10 && (l.lastDays ?? 0) >= 30)));
}
function archiveCard(a) {
  const c = archiveCandidates(a); if (!c.length) return '';
  return `<section class="card"><h2>🗄 Reif für „Alte Leads“ <span class="count">${c.length}</span></h2>
    <p class="muted small">Falsche Nummer oder Reklamation seit 14 Tagen, oder 10× nicht erreicht und 30 Tage nichts passiert. Ein Klick markiert den Lead im CRM als alt (er wandert unter „Alte Leads“ und bleibt dort erhalten).</p>
    <ul class="list">${c.slice(0, 6).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${l.attempts} Anrufversuche · ${esc(l.lastWhen || '')}</div></div>
      <div class="row-actions"><button type="button" class="chip" data-archive="${esc(l.key)}">🗄 Alt markieren</button></div></li>`).join('')}</ul>
    ${c.length > 6 ? `<p class="muted small">… und ${c.length - 6} weitere.</p>` : ''}</section>`;
}
async function archiveLead(l, btn) {
  if (!l || !l.id) return false;
  if (btn && btn.dataset.sure !== '1') { btn.dataset.sure = '1'; const old = btn.innerHTML; btn.dataset.old = old; btn.textContent = 'Wirklich als alt markieren?'; setTimeout(() => { if (btn.isConnected && btn.dataset.sure === '1') { btn.dataset.sure = ''; btn.innerHTML = old; } }, 4000); return false; }
  if (btn) { btn.disabled = true; btn.textContent = '⏳'; }
  try {
    const r = await crmRun(l, 'archive', {});
    if (r.needsUser) { toast(r.msg); return false; }
    if (!r.ok) throw new Error(r.msg);
    ARCHIVED[l.id] = Date.now(); await store.set('archived', ARCHIVED);
    if (LASTDATA) { A = analyze(withoutArchived(LASTDATA), HISTORY); postAnalyze(A); }
    renderAll(); toast(`🗄 ${l.name} ist jetzt unter „Alte Leads“`);
    return true;
  } catch (e) { toast('Nicht geklappt: ' + (e.message || e) + ' – bitte im CRM prüfen.'); if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.old || '🗄 Alt markieren'; btn.dataset.sure = ''; } return false; }
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-archive]'); if (b) archiveLead(leadByKey(b.dataset.archive), b); });

/* ---------- 6: Automatisierungen ---------- */
const NE_MATCH = 'nicht\\s*err';
function campaignsFor(l) { return (l && l.id && LIVE[l.id] && LIVE[l.id].auto && LIVE[l.id].auto.campaigns) || CRMX.campaigns || []; }
async function startCampaign(l, name, btn) {
  if (!l || !l.id) return;
  const label = name || (campaignsFor(l).find((c) => new RegExp(NE_MATCH, 'i').test(c))) || 'Kunde nicht erreicht';
  if (!confirm(`Kampagne „${label}“ im CRM für ${l.name} starten?\n\nDas CRM verschickt dann selbst die E-Mails dieser Kampagne an ${l.email || 'den Kunden'}.`)) return;
  if (btn) { btn.disabled = true; btn.dataset.old = btn.innerHTML; btn.textContent = '⏳ Startet …'; }
  try {
    const r = await crmRun(l, 'campaign', name ? { campaign: name } : { match: NE_MATCH });
    if (r.needsUser) { toast(r.msg); return; }
    if (!r.ok) throw new Error(r.msg);
    MYNOTES[l.key] = [...(MYNOTES[l.key] || []), { d: Date.now(), t: `🤖 CRM-Kampagne „${label}“ gestartet` }]; store.set('mynotes', MYNOTES);
    toast(`🤖 Kampagne „${label}“ für ${l.name} gestartet`);
    if (LIVE[l.id]) LIVE[l.id].ts = 0;
    refreshGuideCrm(l, true);
  } catch (e) { toast('Kampagne nicht gestartet: ' + (e.message || e) + ' – bitte im CRM prüfen.'); }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.old || '🤖 Kampagne'; } }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-campaign]'); if (!b) return;
  const l = leadByKey(b.dataset.campaign); const sel = b.parentElement.querySelector('select[data-camp-sel]');
  startCampaign(l, sel ? sel.value : '', b);
});
function autoHtml(l) {
  const L = l.id && LIVE[l.id];
  if (!l.id) return '';
  const au = L && L.auto;
  const camps = campaignsFor(l);
  const lines = (arr) => (arr || []).filter((x) => !/^(Automatisch gestartet|Schritt \d+ \/ \d+)$/.test(x)).slice(0, 10).map(esc).join(' · ');
  return `<h3>🤖 Automatisierungen im CRM</h3>
    ${!au ? '<p class="muted small">⏳ wird mit den Notizen aus dem CRM geladen …</p>' : `
      ${au.system.length ? `<p class="small"><b>System-Kampagnen:</b> ${lines(au.system)}</p>` : '<p class="muted small">Noch keine System-Kampagne gelaufen.</p>'}
      ${au.reminders.length ? `<p class="small"><b>Erinnerungen:</b> ${lines(au.reminders)}</p>` : ''}`}
    ${(camps.length || !au) && l.email ? `<div class="act-row"><select data-camp-sel>${(camps.length ? camps : ['Kunde Nicht Erricht']).map((c) => `<option ${new RegExp(NE_MATCH, 'i').test(c) ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><button type="button" class="btn" data-campaign="${esc(l.key)}">▶ Kampagne starten</button></div>
      <p class="muted small">Startet die manuelle Kampagne im CRM – das CRM verschickt dann seine E-Mails an den Kunden. Vorher kommt eine Rückfrage.</p>` : ''}`;
}

/* ---------- 8: Kundendaten live ---------- */
function customerHtml(l) {
  const L = l.id && LIVE[l.id];
  const r = (L && L.lead) || l.raw;
  if (!r) return l.id ? '<h3>👤 Kundendaten</h3><p class="muted small">Kommen beim nächsten Aktualisieren direkt aus dem CRM.</p>' : '';
  const dt = (v) => { const s = isoToDe(v); return s.replace(/-/g, '.'); };
  const age = (() => { const m = String(r.date_of_birth || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Math.floor((Date.now() - new Date(+m[1], +m[2] - 1, +m[3])) / (365.25 * 864e5)) : null; })();
  const money = (v) => (v == null || v === '' ? '' : typeof v === 'number' ? eur(v) : esc(v) + ' €');
  const rows = [
    ['Anrede', r.salutation], ['Geburtsdatum', r.date_of_birth ? `${dt(r.date_of_birth)}${age ? ` (${age} Jahre)` : ''}` : ''], ['Geburtsort', r.birth_place],
    ['Adresse', [[r.street, r.house_number].filter(Boolean).join(' '), [r.postal_code, r.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')],
    ['Telefon', r.phone], ['Mobil', r.mobile], ['E-Mail', r.email], ['Firma', r.company_name], ['Beruf', r.professional_status],
    ['Gesellschaft', r.insurance_company], ['Versicherungsnr.', r.insurance_number], ['Tarif', r.tariff_name], ['Versichert seit', r.insured_since ? dt(r.insured_since) : ''],
    ['Beitrag heute', money(r.current_monthly_payment)], ['Selbstbeteiligung', money(r.deductible)],
    ['Neue Gesellschaft', r.new_insurance_company], ['Neuer Tarif', r.new_tariff_name], ['Beginn neuer Tarif', r.new_tariff_start ? dt(r.new_tariff_start) : ''],
    ['Neuer Beitrag', money(r.new_monthly_payment)], ['Neue SB', money(r.new_deductible)], ['Ersparnis / Monat', money(r.monthly_savings)],
    ['Liste', r.list_name], ['Mandat versendet', r.mandate_sent_at ? new Date(r.mandate_sent_at).toLocaleDateString('de-DE') : ''],
    ['Rechnung', r.invoice_amount ? money(r.invoice_amount) + (r.invoice_date ? ' · ' + dt(r.invoice_date) : '') : ''], ['Kurzcode', r.short_code],
  ].filter(([, v]) => v != null && v !== '');
  const extra = [r.user_lead_info_comment && !/fremd eingekaufte/i.test(r.user_lead_info_comment) ? r.user_lead_info_comment : '', r.notes].filter(Boolean);
  const when = L && L.ts ? `live aus dem CRM · ${fmtHM(L.ts)} Uhr` : 'aus der Leadliste';
  return `<h3>👤 Kundendaten <span class="muted small">${when}</span>${l.id ? ` <button type="button" class="linkish small" data-live-reload="${esc(l.key)}">neu laden</button>` : ''}</h3>
    <dl class="kd">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${k === 'Rechnung' || /Beitrag|Selbstbet|SB|Ersparnis/.test(k) ? v : esc(v)}</dd>`).join('')}</dl>
    ${extra.map((x) => `<p class="small kd-note">${esc(x)}</p>`).join('')}`;
}
function guideCrmHtml(l) {
  return `<div class="guide-grid crm16"><div class="kd-box" data-kd="${esc(l.key)}">${customerHtml(l)}</div><div class="auto-box" data-auto="${esc(l.key)}">${autoHtml(l)}${autoExtras(l)}</div></div>`;
}
const autoExtras = (l) => `<div class="row-actions">${bookingChip(l)}${l.id ? `<button type="button" class="chip" data-archive="${esc(l.key)}">🗄 Als alten Lead markieren</button>` : ''}</div>`;
function paintCrm(l) {
  if (!l) return;
  document.querySelectorAll(`[data-kd="${CSS.escape(l.key)}"]`).forEach((el) => (el.innerHTML = customerHtml(l)));
  document.querySelectorAll(`[data-auto="${CSS.escape(l.key)}"]`).forEach((el) => (el.innerHTML = autoHtml(l) + autoExtras(l)));
}
function refreshGuideCrm(l, force) {
  const paint = () => paintCrm(l);
  paint();
  if (!l.id || window.__FIXTURE) return;
  const L = LIVE[l.id];
  if (!force && L && Date.now() - L.ts < 10 * 60000) return;
  fetchNotes(l, true).then(paint).catch(() => {});
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-live-reload]'); if (!b) return;
  const l = leadByKey(b.dataset.liveReload); if (!l) return;
  b.textContent = '⏳'; refreshGuideCrm(l, true);
});

/* ---------- 9: Lead-ROI pro Liste ---------- */
function roiRows(a) {
  const g = {};
  for (const l of a.leads) {
    const r = l.raw || {};
    const name = r.list_name || l.list || '–';
    const x = g[name] ||= { list: name, n: 0, cost: 0, costKnown: 0, revenue: 0, commission: 0, won: 0, mandates: 0, reached: 0 };
    x.n++;
    if (r.lead_cost != null) { x.cost += Number(r.lead_cost) || 0; x.costKnown++; }
    x.revenue += Number(r.invoice_amount) || 0;
    x.commission += Number(r.commission_amount) || 0;
    if (l.won || r.invoice_amount) x.won++;
    if (r.mandate_sent_at || ['Mandat versendet', 'Mandat zurück'].includes(l.status)) x.mandates++;
    if (!UNREACHED.includes(l.status)) x.reached++;
  }
  return Object.values(g).map((x) => {
    const price = LISTPRICES[x.list];
    const cost = x.costKnown ? x.cost + (price ? (x.n - x.costKnown) * price : 0) : price ? x.n * price : null;
    const income = x.revenue || x.commission;
    return { ...x, price, totalCost: cost, income, profit: cost != null ? income - cost : null, perWin: cost != null && x.won ? cost / x.won : null, roi: cost ? income / cost : null };
  }).sort((p, q) => q.n - p.n);
}
function roiCard(a) {
  if (!a.leads.some((l) => l.raw)) return `<section class="card"><h2>💶 Lead-ROI pro Liste</h2><p class="muted small">Kommt beim nächsten „Aktualisieren“ – dann liest das Add-on Liste, Lead-Preis und Rechnungsbeträge direkt aus dem CRM.</p></section>`;
  const R = roiRows(a);
  const D = CRMX.dash && CRMX.dash.all;
  const sum = R.reduce((s, x) => ({ n: s.n + x.n, cost: s.cost + (x.totalCost || 0), income: s.income + x.income, won: s.won + x.won }), { n: 0, cost: 0, income: 0, won: 0 });
  return `<section class="card">
    <h2>💶 Lead-ROI pro Liste</h2>
    <p class="muted small">Was hat jede Leadliste gekostet und was hat sie gebracht? Einnahmen = Rechnungsbeträge im CRM. Wenn im CRM kein Lead-Preis steht, trag hier ein, was ein Lead aus der Liste gekostet hat${D && D.costTotal != null ? ` (laut CRM-Dashboard insgesamt ${eur(D.costTotal)} Lead-Kosten)` : ''}.</p>
    <div class="table-wrap"><table class="leads small-table">
      <thead><tr><th>Liste</th><th class="num">Leads</th><th class="num">€ / Lead</th><th class="num">Kosten</th><th class="num">Mandate</th><th class="num">Abschlüsse</th><th class="num">Einnahmen</th><th class="num">Gewinn</th><th class="num">Kosten / Abschluss</th></tr></thead>
      <tbody>${R.map((x) => `<tr><td>${esc(x.list)}</td><td class="num">${x.n}</td>
        <td class="num">${x.costKnown === x.n ? eur(x.cost / x.n) : `<input class="price-in" type="number" min="0" step="any" data-list-price="${esc(x.list)}" value="${x.price ?? ''}" placeholder="€">`}</td>
        <td class="num">${x.totalCost != null ? eur(x.totalCost) : '–'}</td><td class="num">${x.mandates}</td><td class="num">${x.won}</td><td class="num">${eur(x.income)}</td>
        <td class="num ${x.profit != null ? (x.profit >= 0 ? 'up' : 'down') : ''}">${x.profit != null ? eur(x.profit) : '–'}</td><td class="num">${x.perWin != null ? eur(x.perWin) : '–'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td><b>Gesamt</b></td><td class="num">${sum.n}</td><td></td><td class="num">${sum.cost ? eur(sum.cost) : '–'}</td><td></td><td class="num">${sum.won}</td><td class="num">${eur(sum.income)}</td><td class="num">${sum.cost ? eur(sum.income - sum.cost) : '–'}</td><td></td></tr></tfoot>
    </table></div></section>`;
}
document.addEventListener('change', async (e) => {
  const i = e.target.closest('[data-list-price]'); if (!i) return;
  const v = parseFloat(String(i.value).replace(',', '.'));
  if (v > 0) LISTPRICES[i.dataset.listPrice] = v; else delete LISTPRICES[i.dataset.listPrice];
  await store.set('listPrices', LISTPRICES); renderGoals(A);
});

if (typeof module !== 'undefined') module.exports = { readDashboardInPage, readFollowupsInPage, readBookingInPage, completeFollowupInPage, readLeadPageInPage, rawToFields, isoToDe };
// Einstellungen-Knöpfe in später gezeichneten Karten
document.addEventListener('click', (e) => { const b = e.target.closest('[data-open-settings]'); if (b && !b.onclick) openSettings(); });
