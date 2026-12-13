/* Lead-Update – Auslesen und Auswerten der CRM-Leadliste.
 * extractFromPage() läuft IM CRM-Tab (per chrome.scripting injiziert).
 * Alles andere läuft in der Berichtseite. */

// ---------- läuft im CRM-Tab ----------
async function extractFromPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const findCards = () => {
    const btns = [...document.querySelectorAll('main button')].filter((b) => b.textContent.trim().startsWith('Details ansehen'));
    const cards = [];
    for (const b of btns) {
      let el = b;
      while (el && el.parentElement && !/\bgrid\b/.test(el.parentElement.className || '')) el = el.parentElement;
      if (el && el.parentElement) cards.push(el);
    }
    return cards;
  };
  // Lead-ID aus der Seite lesen (für den direkten Link ins CRM)
  const leadIdOf = (card) => {
    try {
      const b = [...card.querySelectorAll('button')].find((x) => /^(Details ansehen|View Details)/.test(x.textContent.trim())) || card;
      const fk = Object.keys(b).find((k) => k.startsWith('__reactFiber'));
      let f = fk && b[fk];
      for (let d = 0; f && d < 25; d++, f = f.return) { const l = f.memoizedProps && f.memoizedProps.lead; if (l && l.id) return String(l.id); }
    } catch (e) {}
    return null;
  };
  // Zusatzfelder des Leads aus der Seite (Hot Lead, Liste, Kundendaten, Rechnung) – nur was das Add-on braucht
  const RAW_KEYS = ['status', 'is_hot_lead', 'is_client', 'list_name', 'source', 'lead_cost', 'invoice_amount', 'invoice_date', 'commission_amount',
    'monthly_savings', 'current_monthly_payment', 'new_monthly_payment', 'new_insurance_company', 'new_tariff_name', 'new_tariff_start', 'new_deductible',
    'tariff_name', 'deductible', 'insurance_company', 'insurance_number', 'date_of_birth', 'birth_place', 'insured_since', 'professional_status', 'salutation',
    'street', 'house_number', 'postal_code', 'city', 'mobile', 'phone', 'email', 'company_name', 'notes', 'user_lead_info_comment', 'short_code',
    'created_at', 'lead_registered_at', 'mandate_sent_at', 'call_attempts', 'first_name', 'last_name'];
  const rawOf = (card) => {
    try {
      const b = [...card.querySelectorAll('button')].find((x) => /^(Details ansehen|View Details)/.test(x.textContent.trim())) || card;
      const fk = Object.keys(b).find((k) => k.startsWith('__reactFiber'));
      let f = fk && b[fk];
      for (let d = 0; f && d < 25; d++, f = f.return) {
        const l = f.memoizedProps && f.memoizedProps.lead;
        if (l && l.id) {
          const o = { id: String(l.id) };
          for (const k of RAW_KEYS) if (l[k] != null && l[k] !== '') o[k] = l[k];
          if (!o.list_name && l.category && l.category.name) o.list_name = l.category.name;
          for (const r of ['setter', 'closer']) if (l[r] && l[r].full_name) o[r] = l[r].full_name;
          return o;
        }
      }
    } catch (e) {}
    return null;
  };
  // Wer ist im CRM angemeldet? (Name unten in der Seitenleiste)
  const whoAmI = () => {
    try {
      const nav = document.querySelector('aside') || document.querySelector('nav');
      const p = [...(nav ? nav.querySelectorAll('p') : [])].find((x) => x.nextElementSibling && x.parentElement.previousElementSibling
        && /^[A-ZÄÖÜ]{1,2}$/.test(x.parentElement.previousElementSibling.textContent.trim()) && x.textContent.trim().length > 2);
      return p ? { name: p.textContent.trim(), role: p.nextElementSibling.textContent.trim() } : null;
    } catch (e) { return null; }
  };
  const isLogin = () => !!document.querySelector('input[type="password"]');
  const buttonByText = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  const iconButton = (cls) => [...document.querySelectorAll('main button')].find((b) => b.querySelector('svg.' + cls));
  const isEnglish = () => [...document.querySelectorAll('main button')].some((b) => /^View Details/.test(b.textContent.trim())) || /Leads total/i.test(document.body.innerText);
  const pageInfo = () => {
    const m = (document.querySelector('main')?.innerText || '').match(/Seite (\d+) von (\d+)/);
    return m ? [Number(m[1]), Number(m[2])] : [1, 1];
  };
  const rendered = () => { const c = findCards(); return c.length && c[0].innerText.includes('\n'); };
  // Blättern: erst weiter, wenn wirklich neue Leads angezeigt werden (Seitenzahl UND erste Lead-ID geändert)
  async function step(label) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const b = buttonByText(label);
      if (!b || b.disabled) return false;
      const before = pageInfo()[0];
      const firstId = findCards()[0] && leadIdOf(findCards()[0]);
      const first = findCards()[0]?.innerText;
      b.click();
      for (let i = 0; i < 75; i++) {
        await sleep(200);
        const c = findCards();
        const changed = c.length && (firstId ? leadIdOf(c[0]) !== firstId : c[0].innerText !== first);
        if (pageInfo()[0] !== before && changed && c[0].innerText.includes('\n')) { await sleep(150); return true; }
      }
    }
    return false;
  }
  const restore = [];
  const finish = (result) => { restore.reverse().forEach((f) => { try { f(); } catch (e) {} }); return result; };

  // Warten bis die Seite geladen ist
  for (let i = 0; i < 40; i++) {
    if (isLogin()) return { login: true };
    if (findCards().length || iconButton('lucide-layout-grid') || isEnglish()) break;
    await sleep(500);
  }
  // Englische Oberfläche → kurz auf Deutsch
  if (isEnglish() && buttonByText('DE')) {
    buttonByText('DE').click();
    restore.push(() => buttonByText('EN') && buttonByText('EN').click());
    await sleep(1200);
  }
  // Listenansicht → kurz auf Kacheln
  const listBtn = iconButton('lucide-list');
  if (listBtn && /bg-slate-900|text-white/.test(listBtn.className) && !findCards().length && iconButton('lucide-layout-grid')) {
    iconButton('lucide-layout-grid').click();
    restore.push(() => iconButton('lucide-list') && iconButton('lucide-list').click());
  }
  for (let i = 0; i < 25 && !rendered(); i++) await sleep(400);
  if (!findCards().length) return finish({ error: 'Keine Leads gefunden. Ist die Leadliste im CRM leer oder hat sich die Seite geändert?' });

  // Nach "Letzte Aktivität" sortieren
  const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'activity'));
  const setSelect = (s, v) => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, v);
    s.dispatchEvent(new Event('change', { bubbles: true }));
  };
  if (sel && sel.value !== 'activity') {
    const old = sel.value;
    const before = findCards()[0]?.innerText;
    setSelect(sel, 'activity');
    restore.push(() => setSelect(sel, old));
    for (let i = 0; i < 25; i++) {
      await sleep(300);
      const now = findCards()[0]?.innerText;
      if (now && now !== before && now.includes('\n')) break;
    }
    await sleep(600);
  }

  // Status-Zähler und Gesamtzahl
  const counts = {};
  for (const b of document.querySelectorAll('main button')) {
    const m = b.innerText.trim().match(/^([^\n]+?)\s*\n\s*(\d+)$/);
    if (m) counts[m[1].trim()] = Number(m[2]);
  }
  const totalMatch = document.body.innerText.match(/(\d+)\s+Leads gesamt/);

  // Alle Seiten durchblättern
  for (let i = 0; i < 30 && pageInfo()[0] > 1; i++) await step('Zurück');
  const cards = [], ids = [], raws = [], seenIds = new Set();
  let complete = true;
  for (let p = 0; p < 30; p++) {
    for (let i = 0; i < 15 && !rendered(); i++) await sleep(200);
    for (const c of findCards()) {
      const id = leadIdOf(c);
      if (id && seenIds.has(id)) continue; // dieselbe Seite nicht doppelt zählen
      if (id) seenIds.add(id);
      cards.push(c.innerText); ids.push(id); raws.push(rawOf(c));
    }
    if (pageInfo()[0] >= pageInfo()[1]) break;
    if (!(await step('Weiter'))) { complete = false; break; }
  }
  for (let i = 0; i < 30 && pageInfo()[0] > 1; i++) await step('Zurück');

  const total = totalMatch ? Number(totalMatch[1]) : null;
  if (total && cards.length < total - 2) complete = false;
  return finish({ cards, ids, raws, counts, total, complete, me: whoAmI() });
}

// ---------- Vollständiges Backup (läuft im CRM-Tab, dauert einige Minuten) ----------
async function fullBackupFromPage(limit) {
  // Läuft im CRM-Tab (der dafür im Vordergrund ist). Liest jeden Lead erst, wenn seine Daten sicher geladen sind.
  const main = () => document.querySelector('main');
  const progress = (done, total, note) => { try { chrome.runtime.sendMessage({ type: 'lu-progress', done, total, note }); } catch (e) {} };
  const btnText = (t, exact) => [...document.querySelectorAll('button')].find((b) => exact ? b.textContent.trim() === t : b.textContent.trim().startsWith(t));
  const icon = (c) => [...(main()?.querySelectorAll('button') || [])].find((b) => b.querySelector('svg.' + c));
  const waitFor = (fn, ms = 8000) => new Promise((resolve) => {
    let done = false, obs, iv, to;
    const end = (ok) => { if (done) return; done = true; obs && obs.disconnect(); clearInterval(iv); clearTimeout(to); resolve(ok); };
    const check = () => { if (done) return; let ok = false; try { ok = !!fn(); } catch (e) {} if (ok) end(true); };
    obs = new MutationObserver(check);
    obs.observe(document.body, { subtree: true, childList: true, characterData: true });
    iv = setInterval(check, 100);
    to = setTimeout(() => { check(); end(false); }, ms);
    check();
  });
  // wartet, bis sig() nicht leer ist und sich zweimal hintereinander nicht ändert
  const stable = async (sig, every = 150, max = 3000) => {
    const t0 = Date.now(); let last = null, same = 0;
    while (Date.now() - t0 < max) {
      let v = ''; try { v = sig(); } catch (e) {}
      if (v && v === last) { if (++same >= 2) return true; } else same = 0;
      last = v;
      await new Promise((r) => setTimeout(r, every));
    }
    return false;
  };
  const findCards = () => [...document.querySelectorAll('main button')].filter((b) => b.textContent.trim().startsWith('Details ansehen'))
    .map((b) => { let el = b; while (el && el.parentElement && !/\bgrid\b/.test(el.parentElement.className || '')) el = el.parentElement; return el; });
  const rendered = () => { const c = findCards(); return c.length && c[0].innerText.includes('\n'); };
  const pageInfo = () => { const m = (main()?.innerText || '').match(/Seite (\d+) von (\d+)/); return m ? [Number(m[1]), Number(m[2])] : [1, 1]; };
  const counter = () => { const b = icon('lucide-chevron-right'); const m = ((b && b.parentElement.innerText) || '').match(/(\d+)\s*\/\s*(\d+)/); return m ? [Number(m[1]), Number(m[2])] : [0, 0]; };
  const onList = () => location.pathname.replace(/\/$/, '') === '/leads';
  const mainText = () => main()?.innerText || '';

  // Hinweis im CRM-Tab, damit niemand dazwischenklickt
  let veil = document.getElementById('lu-backup-veil');
  if (!veil) {
    veil = document.createElement('div'); veil.id = 'lu-backup-veil';
    veil.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,.35);display:flex;align-items:flex-start;justify-content:center;padding-top:24px;font:600 15px system-ui,sans-serif';
    veil.innerHTML = '<div style="background:#fff;color:#0f172a;border-radius:12px;padding:14px 20px;box-shadow:0 10px 30px rgba(0,0,0,.25)">⬇️ Lead-Update: Komplett-Backup läuft … <span id="lu-backup-n"></span><div style="font-weight:400;font-size:13px;color:#475569;margin-top:4px">Bitte diesen Tab nicht bedienen und nicht schließen.</div></div>';
    document.body.appendChild(veil);
  }
  const showN = (d, t) => { const s = document.getElementById('lu-backup-n'); if (s) s.textContent = d + ' / ' + t; };
  const finish = (r) => { veil.remove(); return r; };

  async function nextPage() {
    const b = btnText('Weiter', true); if (!b || b.disabled) return false;
    const before = pageInfo()[0]; const first = findCards()[0]?.innerText; b.click();
    return waitFor(() => pageInfo()[0] !== before && rendered() && findCards()[0].innerText !== first, 15000);
  }
  function fields() {
    const out = {};
    for (const el of main().querySelectorAll('input, select, textarea')) {
      if (['file', 'checkbox', 'hidden', 'radio', 'search'].includes(el.type)) continue;
      let label = '', n = el;
      for (let i = 0; i < 4 && n && !label; i++) { const l = n.parentElement?.querySelector('label'); if (l && l.textContent.trim()) label = l.textContent.trim(); n = n.parentElement; }
      if (['Selbstständig', 'Angestellt', 'Ruhestand'].includes(label)) label = 'Berufsstand';
      const v = el.tagName === 'SELECT' ? (el.value ? el.selectedOptions[0]?.textContent.trim() || '' : '') : el.value;
      if (label && v && !/^—/.test(v) && !out[label]) out[label] = v.trim();
    }
    return out;
  }
  async function readKd(rec) {
    const kd = btnText('Kundendaten'); if (!kd) return;
    kd.click();
    await waitFor(() => /Persönliche Informationen/.test(mainText()), 10000);
    await stable(() => { const f = fields(); return Object.keys(f).length ? JSON.stringify(f) : ''; }, 100, 3000);
    rec.fields = fields();
  }
  async function readAk(rec) {
    const ak = btnText('Aktivitäten'); if (!ak) return;
    ak.click();
    // erst lesen, wenn die Daten wirklich zu DIESEM Lead gehören (Lead-ID steht in den Metadaten)
    await waitFor(() => /Aktivitätsverlauf/.test(mainText()) && /Lead-Metadaten/.test(mainText()) && mainText().includes(rec.id), 12000);
    await stable(() => mainText().split('Aktivitätsverlauf')[1] || '', 100, 3000);
    const t = mainText().split('Aktivitätsverlauf')[1] || '';
    const [hist, meta] = t.split('Lead-Metadaten');
    rec.activities = (hist || '').split('Kontaktstatus')[0].split('\n').map((x) => x.trim()).filter(Boolean);
    const M = (meta || '').split('\n').map((x) => x.trim()).filter(Boolean);
    rec.meta = {};
    for (let i = 0; i + 1 < M.length; i += 2) rec.meta[M[i]] = M[i + 1];
  }
  async function readDetail() {
    const rec = { id: location.pathname.split('/').pop() };
    await readAk(rec);
    await readKd(rec);
    rec.ok = !!(rec.fields && Object.keys(rec.fields).length) || !!(rec.meta && Object.keys(rec.meta).length);
    return rec;
  }

  try {
    if (!onList()) { location.href = '/leads'; return finish({ error: 'Bitte nochmal klicken – das CRM musste zur Leadliste wechseln.' }); }
    await waitFor(rendered, 15000);
    if (btnText('DE', true) && [...document.querySelectorAll('main button')].some((b) => /^View Details/.test(b.textContent.trim()))) { btnText('DE', true).click(); await waitFor(rendered, 5000); }
    const listBtn = icon('lucide-list');
    if (listBtn && /bg-slate-900|text-white/.test(listBtn.className) && !findCards().length) { icon('lucide-layout-grid').click(); await waitFor(rendered); }
    if (!findCards().length) return finish({ error: 'Keine Leads gefunden.' });

    const totalMatch = document.body.innerText.match(/(\d+)\s+Leads gesamt/);
    const total = Math.min(totalMatch ? Number(totalMatch[1]) : 9999, limit || 9999);
    const pages = pageInfo()[1];
    const records = [];
    const seen = new Set();
    for (let p = 1; p <= pages && records.length < total; p++) {
      await waitFor(rendered, 15000);
      for (let i = 1; i < p; i++) await nextPage();
      if (pageInfo()[0] !== p) break;
      const cards = findCards().map((c) => c.innerText);
      [...findCards()[0].querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Details ansehen')).click();
      await waitFor(() => !onList() && btnText('Kundendaten') && counter()[0] === 1, 15000);
      for (let k = 0; k < cards.length && records.length < total; k++) {
        const id = location.pathname.split('/').pop();
        if (!seen.has(id)) {
          seen.add(id);
          let rec;
          try { rec = await readDetail(); } catch (e) { rec = { id, error: String(e) }; }
          rec.card = cards[counter()[0] - 1] || cards[k];
          records.push(rec);
          progress(records.length, total); showN(records.length, total);
        }
        const [cur, n] = counter();
        if ((n && cur >= n) || records.length >= total) break;
        const path = location.pathname;
        icon('lucide-chevron-right')?.click();
        const moved = await waitFor(() => location.pathname !== path && btnText('Kundendaten') && (!cur || counter()[0] === cur + 1), 15000);
        if (!moved) break;
      }
      icon('lucide-arrow-left')?.click();
      await waitFor(onList, 15000);
    }
    return finish({ records, total });
  } catch (e) {
    return finish({ error: String(e && e.message || e) });
  }
}


// ---------- läuft in der Berichtseite ----------
function daysAgo(when) {
  if (!when) return null;
  const w = when.toLowerCase();
  if (/heute|gerade|minute|stunde|sekunde/.test(w)) return 0;
  if (/gestern/.test(w)) return 1;
  let m = w.match(/(\d+)\s*tag/); if (m) return Number(m[1]);
  m = w.match(/(\d+)\s*woche/); if (m) return Number(m[1]) * 7;
  m = w.match(/(\d+)\s*monat/); if (m) return Number(m[1]) * 30;
  m = w.match(/(\d+)\s*jahr/); if (m) return Number(m[1]) * 365;
  return null;
}

function parseDate(s) {
  const m = s && s.match(/(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 9), Number(m[5] || 0));
}

// Abgeschlossen (gewonnen) und verloren – Statusnamen wie im CRM
const WON = ['Tarifwechsel', 'Abgeschlossen', 'Rechnung versendet', 'Geld erhalten', 'Provisionsauszahlung', 'Neuer Versicherungsschein', 'Nachbearbeitung'];
const CLOSED = [...WON, 'OUW'];
const LOST = ['Kein Interesse', 'Kein Abschluss', 'Nicht optimierbar', 'Email NO'];
const DEAD = ['Falsche Nummer', 'Email falsche Nummer', 'Termin Reklamation', ...LOST];
const UNREACHED = ['Neu', 'Nicht erreicht', 'Email nicht erreicht', 'Falsche Nummer', 'Email falsche Nummer'];
const PIPELINE = ['Mandat versendet', 'Warte auf Angebot', 'WA 1. Erinnerung', 'WA 2. Erinnerung', 'Angebotserstellung', 'Angebot erhalten', 'Termin'];
const STATUS_BASE = {
  'Angebot erhalten': 90, 'Mandat versendet': 80, 'Warte auf Angebot': 72, 'WA 1. Erinnerung': 72, 'WA 2. Erinnerung': 70,
  'Angebotserstellung': 74, 'Termin': 70, 'Erreicht': 60, 'Termin No Show': 55, 'Neu': 40, 'Nicht erreicht': 32,
  'Email nicht erreicht': 22, 'Termin Reklamation': 12, 'Falsche Nummer': 8, 'Email falsche Nummer': 10,
};

function parseCard(text) {
  const L = text.split('\n').map((s) => s.trim()).filter(Boolean);
  const after = (label) => { const i = L.indexOf(label); return i >= 0 && i + 1 < L.length ? L[i + 1] : null; };
  const dot = L.indexOf('•');
  const lead = { name: L[0] || '?', status: dot > 0 ? L[dot - 1] : L[1] || '' };
  const mand = text.match(/Mandat vor (\d+) Tag/);
  lead.mandateDays = mand ? Number(mand[1]) : null;
  const euro = L.findIndex((l) => /€\s?[\d.,]+\s*\/mo/.test(l));
  lead.premium = euro >= 0 ? parseFloat(L[euro].replace(/[^\d.]/g, '')) : null;
  const det = L.findIndex((l) => l.startsWith('Details ansehen'));
  const insCand = euro >= 0 ? L[euro - 1] : det > 0 ? L[det - 1] : '';
  // ohne Gesellschaft steht dort sonst die E-Mail oder Telefonnummer
  lead.insurer = /@|^\+?\d[\d\s/-]{5,}$|^Hinzugefügt|^\d{1,2}$/.test(insCand || '') ? '' : normInsurer(insCand);
  lead.email = L.find((l) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l)) || '';
  lead.phone = L.find((l) => /^\+?\d[\d\s/-]{5,}$/.test(l)) || '';
  const added = L.findIndex((l) => l.startsWith('Hinzugefügt'));
  lead.added = added >= 0 ? L[added].replace('Hinzugefügt ', '') : '';
  const att = L.slice(added + 1, added + 4).find((l) => /^\d{1,2}$/.test(l));
  lead.attempts = att ? Number(att) : 0;
  lead.source = after('Quelle:') || '';
  lead.list = after('Liste:') || '';
  lead.team = after('Team:') || '';
  lead.nextAppt = parseDate(after('Nächster Termin'));
  const apptIdx = L.indexOf('Nächster Termin');
  lead.apptWith = apptIdx >= 0 && L[apptIdx + 2] && L[apptIdx + 2].startsWith('·') ? L[apptIdx + 2].replace(/^·\s*/, '') : '';
  lead.nextFollow = parseDate(after('Nächste Wiedervorlage'));
  lead.lastAct = after('Letzte Aktivität') || '';
  const laIdx = L.indexOf('Letzte Aktivität');
  lead.lastWhen = laIdx >= 0 ? L[laIdx + 2] || '' : '';
  lead.lastDays = daysAgo(lead.lastWhen);
  const lmIdx = L.indexOf('Letzte E-Mail');
  lead.lastMailDays = lmIdx >= 0 ? daysAgo(L[lmIdx + 2] || L[lmIdx + 1] || '') : null;
  const plannedFollow = lead.lastAct.match(/Wiedervorlage geplant für (\d{2}-\d{2}-\d{4} \d{2}:\d{2})/);
  if (!lead.nextFollow && plannedFollow) lead.plannedFollow = parseDate(plannedFollow[1]);
  lead.key = (lead.phone || lead.email || lead.name).toLowerCase().replace(/\s/g, '');
  lead.closed = CLOSED.includes(lead.status);
  lead.won = WON.includes(lead.status);
  lead.lost = LOST.includes(lead.status);
  lead.score = scoreLead(lead);
  return lead;
}

const INSURER_MAP = {
  'axa': 'AXA', 'dkv': 'DKV', 'sdk': 'SDK', 'lkh': 'LKH', 'ukv': 'UKV', 'bbkk': 'BBKK', 'inter': 'Inter',
  'münchner verein': 'Münchener Verein', 'münchener verein': 'Münchener Verein', 'huk-coburg': 'HUK-Coburg', 'huk coburg': 'HUK-Coburg',
  'hanse merkur': 'HanseMerkur', 'hansemerkur': 'HanseMerkur', 'signal iduna': 'Signal Iduna', 'barmenia-gothaer': 'Barmenia-Gothaer',
  'sonstigebayerische beamten krankenkasse': 'Bayerische Beamtenkrankenkasse', 'bayerische beamten krankenkasse': 'Bayerische Beamtenkrankenkasse',
};
function normInsurer(s) {
  const t = (s || '').trim().replace(/\s+/g, ' ');
  if (!t) return '';
  return INSURER_MAP[t.toLowerCase()] || t.charAt(0).toUpperCase() + t.slice(1);
}

/* Lead-Score 0–100: Wie lohnend ist es, sich JETZT um diesen Lead zu kümmern? */
function scoreLead(l) {
  if (CLOSED.includes(l.status) || LOST.includes(l.status)) return null;
  let s = STATUS_BASE[l.status] ?? 30;
  if (l.premium) s += Math.min(l.premium / 100, 15);
  if (l.lastDays !== null) {
    if (l.lastDays <= 2) s += 8;
    else if (l.lastDays <= 7) s += 4;
    else if (l.lastDays > 30) s -= 8;
  }
  if (UNREACHED.includes(l.status)) {
    if (l.attempts <= 1) s += 8;
    else s -= Math.min((l.attempts - 2) * 3, 18);
  }
  if (l.status === 'Mandat versendet' && l.mandateDays > 60) s -= 10;
  if (/angesehen/i.test(l.lastAct) && l.lastDays !== null && l.lastDays <= 2) s += 12;
  return Math.max(0, Math.min(100, Math.round(s)));
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtTime(d) { return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
function fmtDate(d) { return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }); }

/* ---- Tagesstände vergleichen ---- */
function snapshotOf(leads) {
  const o = {};
  for (const l of leads) o[l.key] = [l.status, l.attempts];
  return o;
}
function diffSnapshots(prev, cur) {
  const res = { calls: 0, called: 0, newLeads: 0, changes: [], toTermin: 0, toMandat: 0, toAngebot: 0, toClosed: 0 };
  if (!prev) return res;
  for (const [k, [st, att]] of Object.entries(cur)) {
    const p = prev[k];
    if (!p) { res.newLeads++; continue; }
    const d = att - p[1];
    if (d > 0) { res.calls += d; res.called++; }
    if (st !== p[0]) {
      res.changes.push({ key: k, from: p[0], to: st });
      if (st === 'Termin') res.toTermin++;
      if (st === 'Mandat versendet') res.toMandat++;
      if (st === 'Angebot erhalten') res.toAngebot++;
      if (CLOSED.includes(st)) res.toClosed++;
    }
  }
  return res;
}

function analyze(data, history = {}, now = new Date()) {
  // Doppelte Karten (gleiche Nummer/E-Mail) zusammenfassen – die aktuellste gewinnt
  const byKey = new Map();
  const rawLeads = data.cards.map((t, i) => {
    const l = parseCard(t); l.id = (data.ids || [])[i] || null;
    const r = (data.raws || [])[i];
    if (r && (!l.id || r.id === l.id)) {
      l.raw = r; l.hot = !!r.is_hot_lead;
      if (!l.list && r.list_name) l.list = r.list_name;
      if (l.hot && l.score != null) l.score = Math.min(100, l.score + 15);
    }
    return l;
  });
  // eigene CRM-ID hat Vorrang: zwei echte CRM-Leads mit gleicher Nummer bleiben zwei Leads (siehe Dubletten)
  for (const l of rawLeads) { const k = l.id ? 'id:' + l.id : l.key; if (!byKey.has(k)) byKey.set(k, l); }
  const leads = [...byKey.values()];
  // gleiche Nummer bei zwei CRM-Leads: der zweite bekommt einen eigenen Schlüssel (Knöpfe & Verlauf bleiben eindeutig)
  const usedKeys = new Set();
  for (const l of leads) { if (usedKeys.has(l.key) && l.id) l.key = l.key + '#' + l.id.slice(0, 8); usedKeys.add(l.key); }
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const today = dayKey(now);
  const leadByKey = Object.fromEntries(leads.map((l) => [l.key, l]));

  // Tagesvergleich
  const snap = snapshotOf(leads);
  const prevDays = Object.keys(history).filter((d) => d < today).sort();
  const baseDay = prevDays[prevDays.length - 1] || null;
  const sinceBase = diffSnapshots(baseDay ? history[baseDay].leads : null, snap);
  sinceBase.changes.forEach((c) => (c.lead = leadByKey[c.key]));

  // Wochenverlauf (letzte 7 Tage inkl. heute)
  const days = [...prevDays.filter((d) => d >= dayKey(new Date(now - 7 * 864e5))), today];
  const allDays = [...prevDays, today];
  const snapsFor = (d) => (d === today ? snap : history[d].leads);
  const week = days.map((d) => {
    const i = allDays.indexOf(d);
    const prev = i > 0 ? snapsFor(allDays[i - 1]) : null;
    return { day: d, ...diffSnapshots(prev, snapsFor(d)), hasBase: !!prev };
  });
  const weekSum = week.reduce((s, w) => ({
    calls: s.calls + w.calls, toTermin: s.toTermin + w.toTermin, toMandat: s.toMandat + w.toMandat,
    toAngebot: s.toAngebot + w.toAngebot, toClosed: s.toClosed + w.toClosed,
  }), { calls: 0, toTermin: 0, toMandat: 0, toAngebot: 0, toClosed: 0 });

  // Seit gestern (Fallback ohne Vergleichsdaten: "Letzte Aktivität" ≤ 1 Tag)
  const recent = leads.filter((l) => l.lastDays !== null && l.lastDays <= 1);
  const isCall = (l) => /^Anrufversuch|^Kommentar hinzugefügt: "n\.e\b/i.test(l.lastAct) || /^Status geändert von "Neu" zu "Nicht erreicht"/.test(l.lastAct);
  const recentCalls = recent.filter(isCall);
  const recentOther = recent.filter((l) => !isCall(l));

  // Termine & Wiedervorlagen
  const upcoming = [], overdue = [];
  for (const l of leads) {
    if (l.closed || l.lost) continue;
    if (l.nextAppt) (l.nextAppt >= startToday ? upcoming : overdue).push({ lead: l, date: l.nextAppt, kind: 'Termin' });
    const f = l.nextFollow || l.plannedFollow;
    if (f) (f >= startToday ? upcoming : overdue).push({ lead: l, date: f, kind: 'Wiedervorlage' });
  }
  upcoming.sort((a, b) => a.date - b.date);
  overdue.sort((a, b) => b.date - a.date);

  // Prioritäten mit Begründung
  const prio = [];
  for (const l of leads) {
    if (l.closed || l.lost) continue;
    let why = '', bonus = 0;
    const f = l.nextFollow || l.plannedFollow;
    if (l.status === 'Mandat versendet' && /angesehen/i.test(l.lastAct) && l.lastDays !== null && l.lastDays <= 2) { why = 'Hat die Vollmacht gerade angesehen – Interesse ist warm.'; bonus = 40; }
    else if (l.nextAppt && sameDay(l.nextAppt, now)) { why = `Termin heute um ${fmtTime(l.nextAppt)}${l.apptWith ? ' mit ' + l.apptWith : ''}.`; bonus = 35; }
    else if (l.hot) { why = 'Im CRM als Hot Lead markiert 🔥 – jetzt anrufen.'; bonus = 25; }
    else if (l.status === 'Angebot erhalten') { why = 'Angebot liegt vor – jetzt besprechen.'; bonus = 20; }
    else if (f && f < now) { why = `Wiedervorlage seit ${fmtDate(f)} fällig.`; bonus = 15; }
    else if (l.status === 'Termin No Show') { why = 'Termin verpasst – neu terminieren.'; bonus = 10; }
    else if (l.status === 'Mandat versendet' && l.mandateDays >= 30) { why = `Mandat seit ${l.mandateDays} Tagen offen – nachfassen oder abschließen.`; bonus = 0; }
    else if (['Neu', 'Nicht erreicht'].includes(l.status) && l.attempts <= 1 && l.lastDays !== null && l.lastDays >= 3) { why = `Erst ${l.attempts}× angerufen – nochmal probieren.`; bonus = -5; }
    if (why) prio.push({ lead: l, rank: (l.score || 0) + bonus, why });
  }
  prio.sort((a, b) => b.rank - a.rank);

  const cleanup = leads.filter((l) => l.status === 'Termin' && !l.nextAppt);

  // Auswertung nach Leadquelle (Liste)
  const groups = {};
  for (const l of leads) {
    const g = groups[l.list || '–'] ||= { list: l.list || '–', n: 0, reached: 0, pipeline: 0, closed: 0, attempts: 0, value: 0 };
    g.n++;
    g.attempts += l.attempts;
    if (!UNREACHED.includes(l.status)) g.reached++;
    if (PIPELINE.includes(l.status)) { g.pipeline++; g.value += (l.premium || 0) * 12; }
    if (CLOSED.includes(l.status)) g.closed++;
  }
  const sources = Object.values(groups).sort((a, b) => b.n - a.n);

  const pipeline = leads.filter((l) => PIPELINE.includes(l.status) && l.premium);
  return {
    leads, rawLeads, rawCount: rawLeads.length, total: data.total || null, snap, today, baseDay, sinceBase, week, weekSum,
    recent, recentCalls, recentOther, upcoming, overdue,
    prio: prio.slice(0, 7), cleanup, sources,
    kpi: {
      total: data.total ?? leads.length,
      activeToday: recent.length,
      upcoming: upcoming.length,
      pipelineYear: pipeline.reduce((s, l) => s + l.premium * 12, 0),
      pipelineCount: pipeline.length,
    },
    counts: data.counts || {},
  };
}

/* ---- Nachfass-Texte passend zu Status und Lead ---- */
function salutation(name) {
  const m = name.match(/^(Herr|Frau)\s+(.+)$/);
  if (!m || /^\+?\d/.test(m[2])) return 'Guten Tag';
  const parts = m[2].replace(/Dr\.\s*/g, '').trim().split(/\s+/);
  const dr = /Dr\./.test(m[2]) ? 'Dr. ' : '';
  return `Guten Tag ${m[1]} ${dr}${parts[parts.length - 1]}`;
}
function draftFor(l, sender) {
  const hi = salutation(l.name);
  const ins = l.insurer && !/^sonstige/i.test(l.insurer) ? ` bei der ${l.insurer}` : '';
  const bye = `\n\nViele Grüße\n${sender}`;
  const T = {
    'Mandat versendet': ['Kurze Rückfrage zu Ihrer Vollmacht',
      `ich wollte kurz nachhören, ob bei der Vollmacht noch Fragen offen sind. Ohne sie können wir Ihren Tarif${ins} leider nicht prüfen und die mögliche Ersparnis für Sie sichern.\n\nWenn es Ihnen lieber ist, gehen wir das in 5 Minuten gemeinsam am Telefon durch. Wann passt es Ihnen am besten?`],
    'Angebot erhalten': ['Ihr Angebot liegt vor',
      `Ihr persönliches Angebot zur Optimierung Ihres Tarifs${ins} liegt jetzt vor. Ich würde es gern kurz mit Ihnen durchgehen, damit Sie in Ruhe entscheiden können. Das dauert etwa 15 Minuten.\n\nWann passt es Ihnen in den nächsten Tagen?`],
    'Termin No Show': ['Neuer Termin?',
      `leider haben wir uns bei unserem Termin verpasst. Das kann passieren. Gern vereinbaren wir einen neuen Termin, der besser in Ihren Tag passt.\n\nAntworten Sie mir einfach mit zwei, drei Zeitfenstern, die Ihnen recht sind.`],
    'Termin': ['Unser Gespräch zu Ihrer Krankenversicherung',
      `ich möchte gern einen festen Termin für unser Gespräch zu Ihrer privaten Krankenversicherung${ins} mit Ihnen vereinbaren. Wann passt es Ihnen am besten?`],
    'Email falsche Nummer': ['Ihre Telefonnummer',
      `ich wollte Sie wegen Ihrer Anfrage zur privaten Krankenversicherung${ins} anrufen, die hinterlegte Nummer scheint aber nicht zu stimmen.\n\nMögen Sie mir kurz eine Nummer und eine gute Uhrzeit schicken? Dann melde ich mich direkt bei Ihnen.`],
    'Falsche Nummer': null,
    'Warte auf Angebot': ['Kurzes Update zu Ihrem Angebot',
      `kurzes Update: Ihr Angebot ist in Arbeit, ich melde mich, sobald es vorliegt. Falls sich bei Ihnen in der Zwischenzeit etwas geändert hat, geben Sie mir gern Bescheid.`],
  };
  T['Falsche Nummer'] = T['Email falsche Nummer'];
  T['WA 1. Erinnerung'] = T['WA 2. Erinnerung'] = T['Angebotserstellung'] = T['Warte auf Angebot'];
  const unreached = ['Kurze Rückmeldung zu Ihrer Anfrage',
    `ich habe ${l.attempts > 1 ? 'mehrfach' : ''} versucht, Sie telefonisch zu erreichen, leider ohne Erfolg. Es geht um Ihre Anfrage zur privaten Krankenversicherung${ins}: Oft lässt sich der Beitrag durch einen Tarifwechsel innerhalb der eigenen Gesellschaft senken, ohne auf wichtige Leistungen zu verzichten.\n\nWann erreiche ich Sie am besten? Eine kurze Antwort mit Uhrzeit genügt.`.replace('habe  versucht', 'habe versucht')];
  const [subject, text] = T[l.status] || unreached;
  return { subject, body: `${hi},\n\n${text}${bye}` };
}

/* ---- CSV-Export (Excel-tauglich: UTF-8 mit BOM, Semikolon) ---- */
function leadsToCsv(leads) {
  const d = (x) => (x ? x.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const num = (n) => (n == null ? '' : String(n).replace('.', ','));
  const cols = [
    ['Name', (l) => l.name], ['Status', (l) => l.status], ['Telefon', (l) => l.phone], ['E-Mail', (l) => l.email],
    ['Gesellschaft', (l) => l.insurer], ['Beitrag/Monat (€)', (l) => num(l.premium)], ['Beitrag/Jahr (€)', (l) => num(l.premium ? Math.round(l.premium * 1200) / 100 : null)],
    ['Anrufversuche', (l) => l.attempts], ['Quelle', (l) => l.source], ['Liste', (l) => l.list], ['Team', (l) => l.team],
    ['Hinzugefügt', (l) => l.added], ['Nächster Termin', (l) => d(l.nextAppt)], ['Termin mit', (l) => l.apptWith],
    ['Nächste Wiedervorlage', (l) => d(l.nextFollow || l.plannedFollow)], ['Mandat versendet vor (Tagen)', (l) => l.mandateDays ?? ''],
    ['Letzte Aktivität', (l) => l.lastAct], ['Letzte Aktivität (wann)', (l) => l.lastWhen], ['Lead-Score', (l) => l.score ?? 'abgeschlossen'],
  ];
  const cell = (v) => { const t = String(v ?? ''); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const lines = [cols.map((c) => cell(c[0])).join(';'), ...leads.map((l) => cols.map((c) => cell(c[1](l))).join(';'))];
  return '\uFEFF' + lines.join('\r\n');
}

/* ---- Vollständiges Backup als CSV: Listenfelder + Kundendaten + Aktivitätsverlauf ---- */
function activityText(lines) {
  const entries = [];
  for (const ln of lines || []) {
    if (/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/.test(ln) && entries.length) entries[entries.length - 1] += ' – ' + ln;
    else if (/^Erfasst von:/.test(ln) && entries.length) entries[entries.length - 1] += ' (' + ln.replace('Erfasst von: ', '') + ')';
    else entries.push(ln);
  }
  return entries.join('\n');
}
function fullBackupToCsv(records, listLeads) {
  // doppelt gelesene Leads (CRM-Sortierung blättert manchmal einen Lead doppelt) nur einmal behalten
  const seen = new Set();
  records = (records || []).filter((r) => { const id = r.id || (r.meta || {})['LEAD-ID']; if (!id) return true; if (seen.has(id)) return false; seen.add(id); return true; });
  // Leads aus der Liste, die beim Durchblättern nicht erwischt wurden, mit den Listenfeldern ergänzen
  const have = new Set(records.map((r) => parseCard(r.card || '').key));
  const extra = (listLeads || []).filter((l) => l.key && !have.has(l.key) && (have.add(l.key), true));
  const PREF = ['Anrede', 'Vorname', 'Nachname', 'Geburtsdatum', 'Geburtsort', 'E-Mail', 'Mobil', 'Telefon', 'Fax', 'Firmenname', 'Berufsstand',
    'Straße', 'Strasse', 'Hausnummer', 'Postleitzahl', 'Stadt', 'Bundesland', 'Versicherungsgesellschaft', 'Versichersnummer', 'Lead-Information',
    'Versichert seit', 'Monatsbeitrag (€)', 'Selbstbeteiligung (€)', 'Tarifname', 'Tarifdetails', 'Empfohlener Tarif',
    'Neue Versicherungsgesellschaft', 'Neue Versicherungsnummer', 'Neuer Tariff Name', 'Beginn neuer Tarif', 'Neuer Monatsbeitrag (€)',
    'Neue Selbstbeteiligung (€)', 'Monatliche Ersparnis (€)', 'Notizen'];
  const norm = (k) => k.toLowerCase();
  const allKeys = new Map();
  for (const r of records) for (const k of Object.keys(r.fields || {})) if (!allKeys.has(norm(k))) allKeys.set(norm(k), k);
  const fieldKeys = [...PREF.filter((k) => allKeys.has(norm(k))).map((k) => allKeys.get(norm(k))),
    ...[...allKeys.values()].filter((k) => !PREF.some((p) => norm(p) === norm(k)))];
  const META = [['Lead-ID', 'LEAD-ID'], ['Kurzcode', 'KURZCODE'], ['Erstellt', 'ERSTELLT'], ['Erstellt von', 'ERSTELLT VON'], ['Lead eingetragen', 'LEAD EINGETRAGEN'], ['Zuletzt aktualisiert', 'ZULETZT AKTUALISIERT']];
  const d = (x) => (x ? x.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const num = (n) => (n == null ? '' : String(n).replace('.', ','));
  const cell = (v) => { const t = String(v ?? ''); return /[;"\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const head = ['Name', 'Status', 'Anrufversuche', 'Gesellschaft', 'Beitrag/Monat (€)', 'Liste', 'Quelle', 'Team', 'Nächster Termin', 'Termin mit', 'Nächste Wiedervorlage', 'Mandat versendet vor (Tagen)',
    ...META.map((m) => m[0]), ...fieldKeys, 'Aktivitätsverlauf'];
  const PLACEHOLDER = /^(Noch keine Aktivität erfasst\.|Statusänderungen, Wiedervorlagen und andere Aktionen erscheinen hier\.)$/;
  const rows = records.map((r) => {
    const l = parseCard(r.card || '');
    const meta = Object.fromEntries(Object.entries(r.meta || {}).map(([k, v]) => [k.toUpperCase(), v]));
    return [l.name, l.status, l.attempts, l.insurer, num(l.premium), l.list, l.source, l.team, d(l.nextAppt), l.apptWith, d(l.nextFollow || l.plannedFollow), l.mandateDays ?? '',
      ...META.map((m) => meta[m[1]] || (m[0] === 'Lead-ID' ? r.id || '' : '')), ...fieldKeys.map((k) => (r.fields || {})[k] || ''), activityText((r.activities || []).filter((x) => !PLACEHOLDER.test(x)))];
  });
  for (const l of extra) rows.push([l.name, l.status, l.attempts, l.insurer, num(l.premium), l.list, l.source, l.team, d(l.nextAppt), l.apptWith, d(l.nextFollow || l.plannedFollow), l.mandateDays ?? '',
    ...META.map(() => ''), ...fieldKeys.map((k) => (/^e-mail$/i.test(k) ? l.email || '' : /^telefon$/i.test(k) ? l.phone || '' : '')), '(Details nicht gelesen – nur Listendaten)']);
  return '﻿' + [head, ...rows].map((row) => row.map(cell).join(';')).join('\r\n');
}

if (typeof module !== 'undefined') module.exports = { WON, LOST, CLOSED, fullBackupToCsv, activityText, fullBackupFromPage, leadsToCsv, normInsurer, UNREACHED, extractFromPage, parseCard, analyze, daysAgo, parseDate, draftFor, scoreLead, diffSnapshots, snapshotOf, dayKey };
