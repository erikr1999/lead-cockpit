/* Lead-Update – Berichtseite */
const CRM_ORIGIN = 'https://pkv-crm.foxwebpages.com';
const CRM_LEADS = CRM_ORIGIN + '/leads';
const DEFAULTS = { firstName: '', sender: '', callsPerDay: 30, apptsPerWeek: 5, mandatesPerWeek: 3,
  autoReport: true, autoTime: '08:00', remind: true, remindMin: 15, staleDays: 14, commission: 0,
  gcalClientId: '', gcalAuto: true, gcalMinutes: 60, prep: true, prepMin: 10, evening: true, eveningTime: '18:00',
  // 1.5
  nfGaps: '2,5,10', pauseAfter: 6, pauseDays: 14, winbackDays: 180, offerWait: 3, offerTalk: 2,
  noteSnippets: 'Mailbox\nRückruf nach 17 Uhr gewünscht\nHat gerade keine Zeit, ruft zurück\nUnterlagen per Mail geschickt\nWartet auf das Erhöhungsschreiben\nIst mit dem aktuellen Tarif zufrieden',
  workStart: '08:30', workEnd: '18:00', lunch: '12:30', minPerCall: 4,
  watch: true, watchMin: 30, quietWeekend: true, quietFrom: '19:00', quietTo: '07:30', backupRemind: true, lockMin: 15,
  // 1.6
  bookingDefault: '', bookingInDrafts: true,
  // 1.7
  density: 'comfort' };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => n == null ? '' : n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Name als Link: öffnet den Lead direkt im CRM in einem neuen Tab
const nameLink = (l) => l && l.id && /^[0-9a-f-]{36}$/i.test(l.id)
  ? `<a class="lead-link" href="${CRM_LEADS}/${l.id}" target="_blank" rel="noopener" title="Im CRM öffnen">${esc(l.name)}</a>${l.hot ? ' <span class="hot" title="Hot Lead im CRM">🔥</span>' : ''}`
  : esc(l && l.name);

/* ---------- Speicher (lokal in diesem Chrome) ---------- */
const mem = {};
const store = {
  async get(k, def) {
    try { if (chrome?.storage?.local) { const r = await chrome.storage.local.get(k); return r[k] ?? def; } } catch (e) {}
    return mem[k] ?? def;
  },
  async set(k, v) {
    try { if (chrome?.storage?.local) return await chrome.storage.local.set({ [k]: v }); } catch (e) {}
    mem[k] = v;
  },
};
const pref = {
  get(k, d) { try { const v = localStorage.getItem('lu.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('lu.' + k, JSON.stringify(v)); } catch (e) {} },
};

let settings = { ...DEFAULTS };
let A = null; // aktuelle Auswertung
let DETAILS = {}; // Detaildaten aus dem letzten Komplett-Backup (nach Lead-ID)
let DISMISSED = {}; // erledigte Empfehlungs-Erinnerungen
let TPL = { email: {}, wa: {}, objections: null }; // eigene Vorlagen
let MAILED = {}; // Nachfass-Mails (Zeitpunkt je Lead)

function showState(html, isError) {
  document.querySelectorAll('.view').forEach((v) => (v.hidden = true));
  $('#tabs').hidden = true;
  const st = $('#state');
  st.hidden = false;
  st.classList.toggle('error', !!isError);
  st.innerHTML = html;
}
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
}

// Text in die Zwischenablage (mit Ersatzweg, falls Chrome die Zwischenablage gerade sperrt)
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) {} ta.remove(); }
}

/* ---------- Daten aus dem CRM holen ---------- */
async function waitForTab(tabId) {
  for (let i = 0; i < 60; i++) {
    const t = await chrome.tabs.get(tabId);
    if (t.status === 'complete') return t;
    await sleep(500);
  }
  throw new Error('Das CRM hat zu lange zum Laden gebraucht.');
}
async function loadData() {
  if (window.__FIXTURE) return window.__FIXTURE; // nur für Tests
  let created = false;
  const open = await chrome.tabs.query({ url: CRM_ORIGIN + '/*' });
  let tab = open.find((t) => { try { return new URL(t.url).pathname.replace(/\/$/, '') === '/leads'; } catch { return false; } });
  if (!tab) { tab = await chrome.tabs.create({ url: CRM_LEADS, active: false }); created = true; }
  await waitForTab(tab.id);
  try {
    let [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractFromPage, world: 'MAIN' });
    // Nicht alle Seiten gelesen? Chrome bremst Hintergrund-Tabs – dann den CRM-Tab kurz nach vorne holen und noch einmal lesen
    if (res && res.result && res.result.complete === false) {
      const me = await chrome.tabs.getCurrent().catch(() => null);
      try {
        await chrome.tabs.update(tab.id, { active: true });
        [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractFromPage, world: 'MAIN' });
      } finally { if (me) await chrome.tabs.update(me.id, { active: true }).catch(() => {}); }
    }
    return res.result;
  } finally {
    if (created) {
      const r = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => !!document.querySelector('input[type="password"]') }).catch(() => null);
      if (!(r && r[0] && r[0].result)) chrome.tabs.remove(tab.id).catch(() => {});
    }
  }
}

/* ---------- Bausteine ---------- */
const STATUS_TONE = {
  'Angebot erhalten': 'green', 'Tarifwechsel': 'green', 'OUW': 'green', 'Erreicht': 'green', 'Termin': 'blue',
  'Mandat versendet': 'violet', 'Warte auf Angebot': 'amber', 'WA 1. Erinnerung': 'amber', 'WA 2. Erinnerung': 'amber',
  'Angebotserstellung': 'amber', 'Termin No Show': 'amber', 'Termin Reklamation': 'grey', 'Falsche Nummer': 'grey',
  'Email falsche Nummer': 'grey', 'Nicht erreicht': 'grey', 'Email nicht erreicht': 'grey', 'Neu': 'grey',
};
const badge = (s) => `<span class="badge ${STATUS_TONE[s] || 'grey'}">${esc(s)}</span>`;
const scorePill = (n) => n == null ? '<span class="score done" title="Abgeschlossen">✓</span>'
  : `<span class="score ${n >= 70 ? 'hot' : n >= 45 ? 'warm' : 'cold'}" title="Lead-Score">${n}</span>`;
const telLink = (l, full) => l.phone ? `<a class="chip call" href="tel:${esc(l.phone.replace(/\s/g, ''))}" title="${esc(l.phone)} anrufen">📞 ${full ? esc(l.phone) : 'Anrufen'}</a>` : '';
const draftBtn = (l) => l.email ? `<button class="chip" data-draft="${esc(l.key)}" title="Passenden E-Mail-Entwurf öffnen">✉️ Entwurf</button>` : '';
const actBtn = (l) => l.id ? `<button class="chip icon" data-act-lead="${esc(l.key)}" title="Ein-Klick-Aktion im CRM (nicht erreicht, Wiedervorlage, Status, Notiz)">⚡</button>` : '';
const waBtn = (l) => { const n = waNumber(l.phone); if (!n) return ''; const t = fillTpl(TPL.wa[tplKey(l.status)] || WA_DEFAULT[tplKey(l.status)] || WA_DEFAULT.unreached, l, senderName() || settings.firstName); return `<a class="chip icon" href="https://wa.me/${n}?text=${encodeURIComponent(t)}" target="_blank" rel="noopener" title="WhatsApp-Nachricht mit Vorlage">💬</a>`; };
const guideBtn = (l) => `<button class="chip icon" data-guide="${esc(l.key)}" title="Gesprächsleitfaden für diesen Lead">📋</button>`;
const leadMeta = (l) => [l.insurer, l.premium ? eur(l.premium) + '/Monat' : ''].filter(Boolean).map(esc).join(' · ');
const progress = (label, cur, goal, sub) => {
  const pct = goal ? Math.min(100, Math.round((cur / goal) * 100)) : 0;
  return `<div class="goal"><div class="goal-head"><span>${label}</span><b>${cur} / ${goal}</b></div>
    <div class="bar big"><span class="bar-fill ${pct >= 100 ? 'green' : 'blue'}" style="width:${Math.max(pct, 2)}%"></span></div>
    ${sub ? `<div class="goal-sub muted">${sub}</div>` : ''}</div>`;
};

/* ---------- Ansicht: Tagesbericht ---------- */
function renderToday(a) {
  const k = a.kpi;
  const callsToday = a.baseDay ? a.sinceBase.calls : null;
  const kpis = `
    <section class="kpis">
      <div class="kpi"><span class="kpi-label">Leads gesamt</span><span class="kpi-value">${k.total}</span></div>
      <div class="kpi"><span class="kpi-label">Anrufe seit letztem Stand</span><span class="kpi-value">${callsToday ?? '–'}</span></div>
      <div class="kpi"><span class="kpi-label">Kommende Termine &amp; Wiedervorlagen</span><span class="kpi-value">${k.upcoming}</span></div>
      <div class="kpi accent"><span class="kpi-label">Pipeline (Jahresbeitrag, ${k.pipelineCount} Leads)</span><span class="kpi-value">${eur(k.pipelineYear)}</span></div>
    </section>`;

  const prio = a.prio.length ? a.prio.map((p, i) => `
      <li class="row">
        <span class="rank">${i + 1}</span>
        <div class="row-main">
          <div class="row-title">${nameLink(p.lead)} ${badge(p.lead.status)} ${scorePill(p.lead.score)}</div>
          <div class="row-why">${esc(p.why)}</div>
          <div class="row-meta">${leadMeta(p.lead)}</div>
        </div>
        <div class="row-actions">${telLink(p.lead)}${guideBtn(p.lead)}${actBtn(p.lead)}${waBtn(p.lead)}${draftBtn(p.lead)}</div>
      </li>`).join('') : '<li class="empty">Heute nichts Dringendes. 🎉</li>';

  let recent;
  if (a.baseDay) {
    const s = a.sinceBase;
    const base = new Date(a.baseDay).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'numeric' });
    const changes = s.changes.filter((c) => c.lead).map((c) => `
      <li class="row compact"><div class="row-main">
        <div class="row-title">${nameLink(c.lead)} <span class="muted small">${esc(c.from)} →</span> ${badge(c.to)}</div>
        <div class="row-meta">${leadMeta(c.lead)}</div></div>
        <div class="row-actions">${telLink(c.lead)}</div></li>`).join('');
    recent = `<p class="muted small">Vergleich mit deinem Stand von ${esc(base)}:</p>
      <div class="mini-kpis">
        <div><b>${s.calls}</b><span>Anrufversuche</span></div>
        <div><b>${s.changes.length}</b><span>Statuswechsel</span></div>
        <div><b>${s.newLeads}</b><span>neue Leads</span></div>
        <div><b>${s.toTermin}</b><span>neue Termine</span></div>
      </div>
      <ul class="list">${changes || '<li class="empty">Keine Statuswechsel.</li>'}</ul>`;
  } else {
    const other = a.recentOther.map((l) => `
      <li class="row compact"><div class="row-main">
        <div class="row-title">${nameLink(l)} ${badge(l.status)} <span class="when">${esc(l.lastWhen)}</span></div>
        <div class="row-why">${esc(l.lastAct)}</div></div></li>`).join('');
    const calls = a.recentCalls.length ? `<li class="row compact note">📞 ${a.recentCalls.length} Anrufversuche ohne Erfolg (z. B. ${a.recentCalls.slice(0, 3).map(nameLink).join(', ')})</li>` : '';
    recent = `<p class="muted small">Ab morgen siehst du hier den genauen Vergleich mit dem Vortag (heute wird der erste Stand gespeichert).</p>
      <ul class="list">${(other + calls) || '<li class="empty">In den letzten 24 Stunden ist nichts passiert.</li>'}</ul>`;
  }

  const dateRow = (e, overdue) => `
      <li class="row compact">
        <div class="date-pill ${overdue ? 'red' : ''}"><b>${e.date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</b><span>${e.date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span></div>
        <div class="row-main">
          <div class="row-title">${nameLink(e.lead)} <span class="kind">${e.kind}</span></div>
          <div class="row-meta">${leadMeta(e.lead)}${e.lead.apptWith && e.kind === 'Termin' ? ' · mit ' + esc(e.lead.apptWith) : ''}</div>
        </div>
        <div class="row-actions">${telLink(e.lead)}${e.kind === 'Termin' && !overdue ? `<a class="chip icon" href="${gcalLink(e.lead, e.date, settings.gcalMinutes, CRM_LEADS)}" target="_blank" rel="noopener" title="In Google Kalender eintragen">📅</a>` : ''}${e.kind === 'Termin' && !overdue ? confirmBtn(e.lead) : ''}${guideBtn(e.lead)}${actBtn(e.lead)}</div>
      </li>`;
  const crmFu = !!myFollowups(); // Wiedervorlagen kommen dann vollständig aus dem CRM (eigene Karte)
  const keepE = (e) => !(crmFu && e.kind === 'Wiedervorlage');
  const upcoming = a.upcoming.filter(keepE).slice(0, 8).map((e) => dateRow(e, false)).join('') || '<li class="empty">Keine Termine eingetragen.</li>';
  const overdue = a.overdue.filter(keepE).slice(0, 8).map((e) => dateRow(e, true)).join('');

  const goals = `
    <section class="card">
      <h2>🏁 Deine Ziele</h2>
      ${progress('Anrufe heute', a.baseDay ? a.sinceBase.calls : 0, settings.callsPerDay, a.baseDay ? '' : 'Zählt ab morgen (Vergleich mit dem Vortag).')}
      ${progress('Termine diese Woche', a.weekSum.toTermin, settings.apptsPerWeek)}
      ${progress('Mandate diese Woche', a.weekSum.toMandat, settings.mandatesPerWeek)}
    </section>`;

  const cleanup = a.cleanup.length ? `
    <section class="card">
      <h2>🧹 Aufräumen</h2>
      <p class="muted small">Diese Leads stehen auf „Termin“, haben aber keinen Termin eingetragen:</p>
      <div class="chips">${a.cleanup.map((l) => `<span class="chip plain">${nameLink(l)}</span>`).join('')}</div>
    </section>` : '';

  $('#view-today').innerHTML = `
    ${eveningCard(a)}
    ${weekCard(a)}
    ${kpis}
    <div class="grid">
      <div class="col">
        <section class="card highlight"><div class="card-head"><h2>🎯 Heute zuerst</h2><button class="btn small primary" data-callmode>📞 Anruf-Modus starten</button></div><p class="muted small">Sortiert nach Lead-Score und Dringlichkeit. Im Anruf-Modus gehst du Lead für Lead durch und trägst das Ergebnis mit einem Klick ins CRM ein.</p><ol class="list">${prio}</ol></section>
        <section class="card"><h2>🔄 Was seit gestern passiert ist</h2>${recent}</section>
      </div>
      <div class="col">
        ${planCard(a)}
        ${goals}
        ${hotCard(a)}
        <section class="card"><h2>📅 ${crmFu ? 'Termine' : 'Termine &amp; Wiedervorlagen'}</h2><ul class="list">${upcoming}</ul>${overdue ? `<h3 class="od">Überfällig</h3><ul class="list">${overdue}</ul>` : ''}</section>
        ${crmFollowCard()}
        ${cleanup}
        ${archiveCard(a)}
        ${plusTodayCards(a)}
        ${todayExtras(a)}
      </div>
    </div>`;
  groupToday($('#view-today'));
}

/* ---------- Ansicht: Alle Leads (Filter + Sortierung) ---------- */
const COLS = [
  { k: 'name', t: 'Name', v: (l) => l.name.toLowerCase() },
  { k: 'status', t: 'Status', v: (l) => l.status },
  { k: 'attempts', t: 'Anrufe', v: (l) => l.attempts, num: true },
  { k: 'lastDays', t: 'Letzter Kontakt', v: (l) => l.lastDays ?? 9999, num: true },
  { k: 'insurer', t: 'Gesellschaft', v: (l) => l.insurer.toLowerCase() },
  { k: 'premium', t: 'Beitrag', v: (l) => l.premium ?? -1, num: true },
  { k: 'score', t: 'Score', v: (l) => l.score ?? -1, num: true },
  { k: 'value', t: 'Wert', v: (l) => l.value ?? 0, num: true },
  { k: 'list', t: 'Liste', v: (l) => l.list.toLowerCase() },
];
const PRESETS = [
  { id: 'fewest', t: '📞 Wenigste Anrufe', sort: ['attempts', 1], open: true },
  { id: 'most', t: 'Meiste Anrufe', sort: ['attempts', -1], open: true },
  { id: 'score', t: '🔥 Höchster Score', sort: ['score', -1], open: true },
  { id: 'stale', t: '⏳ Lange nicht kontaktiert', sort: ['lastDays', -1], open: true },
  { id: 'premium', t: '💶 Höchster Beitrag', sort: ['premium', -1], open: true },
  { id: 'value', t: '💎 Höchster Wert', sort: ['value', -1], open: true },
];
let F = pref.get('filters', { q: '', status: '', insurer: '', team: '', premium: '', never: false, open: true, sort: ['attempts', 1] });
F.team = ''; // Team-Filter entfernt (nur die angemeldete Person zählt)

function filteredLeads() {
  const q = F.q.trim().toLowerCase();
  const [minP, maxP] = (F.premium || '').split('-').map((x) => (x === '' || x == null ? null : Number(x)));
  return A.leads.filter((l) => {
    if (F.open && (l.closed || l.lost || ['Falsche Nummer', 'Email falsche Nummer'].includes(l.status))) return false;
    if (F.status && l.status !== F.status) return false;
    if (F.insurer && l.insurer !== F.insurer) return false;
    if (F.team && !l.team.split(',').map((s) => s.trim()).includes(F.team)) return false;
    if (F.never && !UNREACHED.includes(l.status)) return false;
    if (F.hot && !l.hot) return false;
    if (F.premium === 'none' && l.premium) return false;
    if (F.premium && F.premium !== 'none') {
      if (!l.premium) return false;
      if (minP != null && l.premium < minP) return false;
      if (maxP != null && l.premium >= maxP) return false;
    }
    if (q && !`${l.name} ${l.phone} ${l.email} ${l.insurer} ${l.list}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((x, y) => {
    const col = COLS.find((c) => c.k === F.sort[0]) || COLS[2];
    const a = col.v(x), b = col.v(y);
    const r = a < b ? -1 : a > b ? 1 : 0;
    return r * F.sort[1] || (y.score ?? -1) - (x.score ?? -1);
  });
}

function opts(values, sel, all) {
  return `<option value="">${all}</option>` + values.map(([v, n]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(v)} (${n})</option>`).join('');
}
function countBy(fn) {
  const m = {};
  for (const l of A.leads) for (const v of [].concat(fn(l))) if (v) m[v] = (m[v] || 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function renderLeads() {
  const insurers = countBy((l) => l.insurer);
  const statuses = countBy((l) => l.status);
  const rows = filteredLeads();
  const head = COLS.map((c) => `<th data-sort="${c.k}" class="${c.num ? 'num' : ''} ${F.sort[0] === c.k ? 'sorted' : ''}">${c.t}${F.sort[0] === c.k ? (F.sort[1] > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('');
  const body = rows.slice(0, 400).map((l) => `
    <tr>
      <td><div class="cell-name">${nameLink(l)}</div><div class="cell-sub">${esc(l.added ? 'hinzugefügt ' + l.added.toLowerCase() : '')}</div></td>
      <td>${badge(l.status)}</td>
      <td class="num"><span class="calls ${l.attempts === 0 ? 'zero' : l.attempts <= 2 ? 'low' : l.attempts >= 5 ? 'high' : ''}">${l.attempts}</span></td>
      <td class="num">${esc(l.lastWhen || '–')}</td>
      <td>${esc(l.insurer)}</td>
      <td class="num">${l.premium ? eur(l.premium) : '–'}</td>
      <td class="num">${scorePill(l.score)}</td>
      <td class="num" title="Erwarteter Wert: Abschlusschance × Beitrag${settings.commission ? ' × Provision' : ' × 12 Monate'}">${l.value ? eur(l.value) : '–'}</td>
      <td class="cell-sub">${esc(l.list)}</td>
      <td class="actions">${telLink(l)}${guideBtn(l)}${actBtn(l)}${waBtn(l)}${draftBtn(l)}</td>
    </tr>`).join('');

  $('#view-leads').innerHTML = `
    <section class="card">
      <div class="presets">${PRESETS.map((p) => `<button class="preset ${F.sort[0] === p.sort[0] && F.sort[1] === p.sort[1] ? 'active' : ''}" data-preset="${p.id}">${p.t}</button>`).join('')}</div>
      <div class="filters">
        <input type="search" id="f-q" placeholder="Name, Telefon, E-Mail suchen …" value="${esc(F.q)}">
        <select id="f-insurer">${opts(insurers, F.insurer, 'Alle Gesellschaften')}</select>
        <select id="f-status">${opts(statuses, F.status, 'Alle Status')}</select>
        <select id="f-premium">
          ${[['', 'Jeder Beitrag'], ['0-600', 'unter 600 €'], ['600-900', '600–900 €'], ['900-1200', '900–1.200 €'], ['1200-', 'ab 1.200 €'], ['none', 'Beitrag unbekannt']]
            .map(([v, t]) => `<option value="${v}" ${F.premium === v ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <label class="check"><input type="checkbox" id="f-never" ${F.never ? 'checked' : ''}> Nie erreicht</label>
        <label class="check"><input type="checkbox" id="f-hot" ${F.hot ? 'checked' : ''}> 🔥 Nur Hot Leads</label>
        <label class="check"><input type="checkbox" id="f-open" ${F.open ? 'checked' : ''}> Nur offene</label>
        <button class="btn small ghost" id="f-reset">Zurücksetzen</button>
        <button class="btn small ghost" id="export-filtered" title="Die aktuell gefilterte Liste als CSV speichern">⬇️ Auswahl als CSV</button>
      </div>
      <p class="muted small result-line">${rows.length} von ${A.leads.length} Leads${rows.length > 400 ? ' (die ersten 400 angezeigt)' : ''} · Spaltenkopf anklicken zum Sortieren</p>
      <div class="table-wrap"><table class="leads"><thead><tr>${head}<th></th></tr></thead><tbody>${body || '<tr><td colspan="10" class="empty">Keine Leads für diese Filter.</td></tr>'}</tbody></table></div>
    </section>`;

  const upd = (patch) => { Object.assign(F, patch); pref.set('filters', F); renderLeads(); };
  $('#f-q').addEventListener('input', (e) => { F.q = e.target.value; pref.set('filters', F); clearTimeout(window.__qt); window.__qt = setTimeout(() => { renderLeads(); const i = $('#f-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); });
  $('#f-insurer').onchange = (e) => upd({ insurer: e.target.value });
  $('#f-status').onchange = (e) => upd({ status: e.target.value });
  $('#f-premium').onchange = (e) => upd({ premium: e.target.value });
  $('#f-never').onchange = (e) => upd({ never: e.target.checked });
  $('#f-hot').onchange = (e) => upd({ hot: e.target.checked });
  $('#f-open').onchange = (e) => upd({ open: e.target.checked });
  $('#f-reset').onclick = () => upd({ q: '', status: '', insurer: '', team: '', premium: '', never: false, hot: false, open: true, sort: ['attempts', 1] });
  document.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => { const p = PRESETS.find((x) => x.id === b.dataset.preset); upd({ sort: p.sort, open: p.open }); }));
  document.querySelectorAll('th[data-sort]').forEach((th) => (th.onclick = () => {
    const k = th.dataset.sort;
    const col = COLS.find((c) => c.k === k);
    upd({ sort: [k, F.sort[0] === k ? -F.sort[1] : col.num && k !== 'attempts' ? -1 : 1] });
  }));
}

/* ---------- Ansicht: Ziele & Auswertung ---------- */
function renderGoals(a) {
  const w = a.week;
  const maxCalls = Math.max(1, ...w.map((d) => d.calls), settings.callsPerDay);
  const chart = w.map((d) => {
    const day = new Date(d.day);
    const h = d.hasBase ? Math.max(3, (d.calls / maxCalls) * 100) : 0;
    return `<div class="col-bar" title="${d.calls} Anrufe">
      <span class="col-n">${d.hasBase ? d.calls : ''}</span>
      <span class="col-track"><span class="col-fill ${d.calls >= settings.callsPerDay ? 'green' : 'blue'}" style="height:${h}%"></span></span>
      <span class="col-day">${day.toLocaleDateString('de-DE', { weekday: 'short' })}</span></div>`;
  }).join('');
  const goalLine = `<div class="goal-line" style="bottom:calc(${(settings.callsPerDay / maxCalls) * 100}% * .82 + 34px)"><span>Ziel ${settings.callsPerDay}</span></div>`;
  const hasHistory = w.some((d) => d.hasBase);

  const src = a.sources.map((g) => `
    <tr>
      <td>${esc(g.list)}</td>
      <td class="num">${g.n}</td>
      <td class="num"><div class="mini-bar"><span style="width:${Math.round((g.reached / g.n) * 100)}%"></span></div>${Math.round((g.reached / g.n) * 100)} %</td>
      <td class="num">${(g.attempts / g.n).toFixed(1)}</td>
      <td class="num">${g.pipeline}</td>
      <td class="num">${g.closed}</td>
      <td class="num">${eur(g.value)}</td>
    </tr>`).join('');

  const order = ['Neu', 'Nicht erreicht', 'Email nicht erreicht', 'Termin', 'Mandat versendet', 'Warte auf Angebot', 'Angebot erhalten', 'Tarifwechsel'];
  const max = Math.max(1, ...Object.entries(a.counts).filter(([s]) => s !== 'Alle').map(([, n]) => n));
  const funnel = Object.entries(a.counts).filter(([s]) => s !== 'Alle')
    .sort((x, y) => (order.indexOf(x[0]) + 1 || 99) - (order.indexOf(y[0]) + 1 || 99))
    .map(([s, n]) => `<div class="bar-row"><span class="bar-label">${esc(s)}</span><span class="bar"><span class="bar-fill ${STATUS_TONE[s] || 'grey'}" style="width:${Math.max(2, (n / max) * 100)}%"></span></span><span class="bar-n">${n}</span></div>`).join('');

  $('#view-goals').innerHTML = `
    ${crmDashCard()}
    <div class="grid">
      <div class="col">
        <section class="card">
          <h2>📈 Diese Woche</h2>
          ${hasHistory ? '' : '<p class="muted small">Die Wochenquote baut sich ab heute auf: Jedes Mal, wenn du den Bericht öffnest, wird der Stand gespeichert und mit dem Vortag verglichen.</p>'}
          <div class="mini-kpis">
            <div><b>${a.weekSum.calls}</b><span>Anrufversuche</span></div>
            <div><b>${a.weekSum.toTermin}</b><span>neue Termine</span></div>
            <div><b>${a.weekSum.toMandat}</b><span>Mandate versendet</span></div>
            <div><b>${a.weekSum.toAngebot + a.weekSum.toClosed}</b><span>Angebote / Abschlüsse</span></div>
          </div>
          <div class="col-chart">${goalLine}${chart}</div>
        </section>
        <section class="card">
          <h2>🏁 Ziele</h2>
          ${progress('Anrufe heute', a.baseDay ? a.sinceBase.calls : 0, settings.callsPerDay)}
          ${progress('Termine diese Woche', a.weekSum.toTermin, settings.apptsPerWeek)}
          ${progress('Mandate diese Woche', a.weekSum.toMandat, settings.mandatesPerWeek)}
          <button class="btn small ghost" data-open-settings>Ziele ändern</button>
        </section>
      </div>
      <div class="col">
        <section class="card">
          <h2>🧭 Auswertung nach Leadquelle</h2>
          <p class="muted small">Welche Leadliste bringt am meisten? „Erreicht“ = Lead ist über „Neu / nicht erreicht / falsche Nummer“ hinausgekommen.</p>
          <div class="table-wrap"><table class="leads small-table">
            <thead><tr><th>Liste</th><th class="num">Leads</th><th class="num">Erreicht</th><th class="num">Ø Anrufe</th><th class="num">Pipeline</th><th class="num">Abschluss</th><th class="num">Wert/Jahr</th></tr></thead>
            <tbody>${src}</tbody></table></div>
        </section>
        ${roiCard(a)}
        <section class="card"><h2>📊 Status-Übersicht</h2><div class="bars">${funnel}</div></section>
      </div>
    </div>
    ${goalsExtras(a)}
    ${goalsPlus(a)}`;
  document.querySelectorAll('[data-open-settings]').forEach((b) => (b.onclick = openSettings));
}

/* ---------- Entwurf-Dialog ---------- */
function openDraft(key, custom, kind) {
  const l = A.leads.find((x) => x.key === key);
  if (!l) return;
  // ohne Buchungslink erst kurz die Links aus dem CRM-Kalender holen
  // (höchstens alle 10 Minuten versuchen, falls im CRM gar keine Links angelegt sind)
  if (!(CRMX.booking || []).length && !window.__FIXTURE && !openDraft.tried && Date.now() - (openDraft.lastTry || 0) > 10 * 60000) {
    openDraft.tried = true; openDraft.lastTry = Date.now(); toast('Buchungslink wird aus dem CRM geholt …');
    ensureBooking().finally(() => { openDraft(key, custom, kind); openDraft.tried = false; });
    return;
  }
  const d0 = custom ? custom(l, senderName() || '[Dein Name]') : emailDraft(l, senderName() || '[Dein Name]');
  // eigene Vorlagen bleiben unverändert (dort gibt es den Platzhalter {buchungslink})
  const own = custom ? kind === 'followup' && TPL.email.followup && (TPL.email.followup.s || TPL.email.followup.b) : TPL.email[tplKey(l.status)] && (TPL.email[tplKey(l.status)].s || TPL.email[tplKey(l.status)].b);
  const d = (!custom || kind) && !own ? withBooking(d0, l, kind) : d0;
  $('#draft-title').textContent = `Entwurf für ${l.name}`;
  $('#draft-sub').textContent = `${l.status}${l.insurer ? ' · ' + l.insurer : ''} · an ${l.email}`;
  $('#draft-subject').value = d.subject;
  $('#draft-body').value = d.body;
  if (!(CRMX.booking || []).length && !window.__FIXTURE && (kind === 'inc' || kind === 'winback')) toast('Kein Buchungslink gefunden. Bitte im CRM unter „Kalender“ prüfen und auf „Aktualisieren“ klicken.');
  const sync = () => { $('#draft-mail').href = `mailto:${l.email}?subject=${encodeURIComponent($('#draft-subject').value)}&body=${encodeURIComponent($('#draft-body').value)}`; };
  sync();
  $('#draft-subject').oninput = sync; $('#draft-body').oninput = sync;
  const mark = () => { MAILED[l.key] = Date.now(); store.set('mailed', MAILED); };
  $('#draft-mail').onclick = mark; $('#draft-copy').dataset.key = l.key;
  draftContext(l, custom, kind);
  if ($('#draft').open) $('#draft').close();
  $('#draft').showModal();
}
$('#draft-copy').onclick = async () => { await copyText($('#draft-body').value); const k = $('#draft-copy').dataset.key; if (k) { MAILED[k] = Date.now(); store.set('mailed', MAILED); } toast('Text kopiert'); };
document.addEventListener('click', (e) => { const b = e.target.closest('[data-draft]'); if (b) openDraft(b.dataset.draft); });

/* ---------- Einstellungen ---------- */
function openSettings() {
  const f = $('#settings form');
  fillBookingSettings();
  for (const [k, v] of Object.entries(settings)) { const el = f.elements[k]; if (!el) continue; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; }
  showBackupDir(); showGcal();
  $('#settings').showModal();
}
$('#open-settings').onclick = openSettings;
$('#settings').addEventListener('close', async () => {
  if ($('#settings').returnValue !== 'save') return;
  const f = $('#settings form');
  for (const k of Object.keys(DEFAULTS)) {
    const el = f.elements[k]; if (!el) continue;
    if (typeof DEFAULTS[k] === 'boolean') settings[k] = el.checked;
    else settings[k] = typeof DEFAULTS[k] === 'number' ? Math.max(0, Number(el.value) || 0) : (el.value.trim() || DEFAULTS[k]);
  }
  await store.set('settings', settings);
  try { chrome.runtime.sendMessage({ type: 'lu-settings' }); } catch (e) {}
  toast('Gespeichert');
  if (A) renderAll();
});

/* ---------- CSV-Backup ---------- */
/* Backup-Ordner: wird in den Einstellungen gewählt (File System Access), sonst Download-Ordner */
const idb = (mode, fn) => new Promise((res, rej) => {
  const o = indexedDB.open('lead-update', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('kv');
  o.onerror = () => rej(o.error);
  o.onsuccess = () => { const tx = o.result.transaction('kv', mode); const r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); };
});
const getBackupDir = () => idb('readonly', (st) => st.get('backupDir')).catch(() => null);
const setBackupDir = (h) => idb('readwrite', (st) => (h ? st.put(h, 'backupDir') : st.delete('backupDir')));
async function dirPermission(h, ask) {
  if (!h) return false;
  const o = { mode: 'readwrite' };
  try {
    if ((await h.queryPermission(o)) === 'granted') return true;
    return ask ? (await h.requestPermission(o)) === 'granted' : false;
  } catch (e) { return false; }
}
// beim Klick aufrufen (Chrome fragt die Erlaubnis nur direkt nach einem Klick ab)
async function prepareBackupDir() { const h = await getBackupDir(); if (h) await dirPermission(h, true); }
async function saveBlob(text, label) {
  const now = new Date();
  const stamp = `${dayKey(now)}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
  const name = `${label}_${stamp}.csv`;
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const h = await getBackupDir();
  if (h && (await dirPermission(h, false))) {
    try {
      const fh = await h.getFileHandle(name, { create: true });
      const w = await fh.createWritable(); await w.write(blob); await w.close();
      return `im Ordner „${h.name}“`;
    } catch (e) { console.warn('Ordner nicht beschreibbar, nutze Download', e); }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return h ? 'im Download-Ordner (kein Zugriff auf den gewählten Ordner)' : 'im Download-Ordner';
}
async function downloadCsv(leads, label) {
  await prepareBackupDir();
  const where = await saveBlob(leadsToCsv(leads), label);
  toast(`${leads.length} Leads gespeichert ${where}`);
}
async function showBackupDir() {
  const h = await getBackupDir();
  $('#backup-dir-name').textContent = h ? h.name : 'Download-Ordner (Standard)';
  $('#backup-dir-reset').hidden = !h;
}
$('#backup-dir-pick').onclick = async () => {
  if (!window.showDirectoryPicker) { toast('Dieses Chrome kann keinen Ordner wählen – Dateien landen im Download-Ordner.'); return; }
  try {
    const h = await window.showDirectoryPicker({ id: 'lead-backup', mode: 'readwrite', startIn: 'documents' });
    await setBackupDir(h); await showBackupDir(); toast(`Backups gehen jetzt nach „${h.name}“`);
  } catch (e) { if (e && e.name !== 'AbortError') toast('Diesen Ordner erlaubt Chrome nicht. Bitte einen Unterordner wählen, z. B. in Dokumente.'); }
};
$('#backup-dir-reset').onclick = async () => { await setBackupDir(null); await showBackupDir(); toast('Backups gehen wieder in den Download-Ordner'); };
let backupRunning = false;
$('#backup').onclick = () => {
  $('#backup-eta').textContent = Math.max(1, Math.round(((A?.rawLeads.length || 300) * 1.8) / 60));
  getBackupDir().then((h) => { $('#backup-where').textContent = h ? `im Ordner „${h.name}“` : 'in deinem Download-Ordner'; });
  showDailyBackups();
  $('#backup-dlg').showModal();
};
$('#backup-quick').onclick = () => { if (A) downloadCsv(A.rawLeads, 'Leads-Backup'); };
$('#backup-dlg').addEventListener('cancel', (e) => { if (backupRunning) e.preventDefault(); });
$('#backup-close').addEventListener('click', (e) => { if (backupRunning) { e.preventDefault(); toast('Backup läuft noch …'); } });
try {
  chrome.runtime.onMessage.addListener((m) => {
    if (m?.type === 'lu-guide') { if (A) openGuide(m.key); return; }
    if (m?.type === 'lu-backup') { $('#backup').click(); return; }
    if (m?.type === 'lu-evening') { if (A) { window.__evening = true; renderAll(); showTab('today'); document.querySelector('.evening')?.scrollIntoView({ behavior: 'smooth' }); } return; }
    if (m?.type !== 'lu-progress') return;
    const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
    $('#backup-bar').style.width = Math.max(2, pct) + '%';
    $('#backup-count').textContent = `${m.done} / ${m.total}`;
    const left = Math.round(((m.total - m.done) * 1.8) / 60);
    $('#backup-note').textContent = left > 0 ? `Noch etwa ${left} Min.` : 'Gleich fertig …';
  });
} catch (e) {}
$('#backup-full').onclick = async () => {
  if (backupRunning) return;
  backupRunning = true;
  $('#backup-full').disabled = $('#backup-quick').disabled = true;
  $('#backup-progress').hidden = false;
  $('#backup-note').textContent = 'Starte …';
  await prepareBackupDir();
  try {
    const open = await chrome.tabs.query({ url: CRM_ORIGIN + '/*' });
    let tab = open.find((t) => { try { return new URL(t.url).pathname.replace(/\/$/, '') === '/leads'; } catch { return false; } });
    if (!tab) { tab = await chrome.tabs.create({ url: CRM_LEADS, active: false }); }
    await waitForTab(tab.id);
    // CRM-Tab nach vorne holen: Chrome bremst Hintergrund-Tabs aus, dann würden Details fehlen
    const me = await chrome.tabs.getCurrent();
    await chrome.tabs.update(tab.id, { active: true });
    try { await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) {}
    let res;
    try {
      [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: fullBackupFromPage });
    } finally {
      if (me) { try { await chrome.tabs.update(me.id, { active: true }); await chrome.windows.update(me.windowId, { focused: true }); } catch (e) {} }
    }
    const r = (res && res.result) || {};
    if (r.error) throw new Error(r.error);
    const csv = fullBackupToCsv(r.records, A ? A.rawLeads : []);
    const where = await saveBlob(csv, 'Leads-Komplett-Backup');
    const full = r.records.filter((x) => x.ok).length;
    DETAILS = compactDetails(r.records);
    await store.set('details', DETAILS); await store.set('detailsTs', Date.now());
    if (A) renderAll();
    $('#backup-note').textContent = `Fertig: ${csv.split('\r\n').length - 1} Leads gespeichert ${where}, davon ${full} mit allen Details ✓`;
    $('#backup-bar').style.width = '100%';
    $('#backup-bar').classList.replace('blue', 'green');
    toast('Komplett-Backup gespeichert');
  } catch (e) {
    $('#backup-note').textContent = 'Fehler: ' + (e.message || e);
  } finally {
    backupRunning = false;
    $('#backup-full').disabled = $('#backup-quick').disabled = false;
  }
};
document.addEventListener('click', (e) => { if (e.target.closest('#export-filtered') && A) downloadCsv(filteredLeads(), 'Leads-Auswahl'); });

/* ---------- Tabs ---------- */
let currentTab = pref.get('tab', 'today');
function showTab(t) {
  currentTab = t; pref.set('tab', t);
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== 'view-' + t));
}
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

function renderAll() {
  mergeRawDetails(A); applyDensity();
  const now = new Date();
  const h = now.getHours();
  const hello = h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
  $('#greeting').textContent = settings.firstName ? `${hello}, ${settings.firstName}` : `${hello}!`;
  $('#subtitle').textContent = `Lead-Update · ${now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })} · Stand ${now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr · ${A.leads.length} Leads ausgewertet`;
  const partial = A.total && A.leads.length < A.total - 5 && A.rawCount < A.total - 2;
  $('#banner').innerHTML = partial ? `<div class="banner">⚠️ Es wurden nur ${A.rawCount} von ${A.total} Leads aus dem CRM gelesen. Bitte auf „Aktualisieren“ klicken und den CRM-Tab währenddessen nicht wechseln.</div>` : settings.sender ? '' : `<div class="banner">👋 Trag kurz deinen Namen ein – er erscheint in der Begrüßung und unter deinen E-Mail-Entwürfen. <button class="btn small primary" data-open-settings>Jetzt eintragen</button></div>`;
  document.querySelectorAll('[data-open-settings]').forEach((b) => (b.onclick = openSettings));
  renderToday(A);
  renderLeads();
  renderGoals(A);
  renderChances(A);
  $('#state').hidden = true;
  $('#tabs').hidden = false;
  $('#qsearch').hidden = false;
  $('#backup').hidden = false;
  showTab(currentTab);
}

async function run() {
  $('#reload').disabled = true;
  let fromCache = false;
  try {
    settings = { ...DEFAULTS, ...(await store.get('settings', {})) };
    if (!run.locked) { run.locked = true; await lockInit(); }
    TPL = { email: {}, wa: {}, objections: null, ...(await store.get('templates', {})) };
    MAILED = await store.get('mailed', {});
    await loadPlusStores();
    await loadCrm16Stores();
    // Schneller Start: letzten Stand sofort zeigen, dann im Hintergrund aktualisieren
    const cache = !window.__FIXTURE && !A && await store.get('lastData', null);
    if (cache && cache.data && cache.data.cards) {
      HISTORY = await store.get('history', {});
      DETAILS = await store.get('details', {}); DISMISSED = await store.get('dismissed', {});
      LASTDATA = cache.data;
      A = analyze(withoutArchived(cache.data), HISTORY); A.me = cache.data.me || null; postAnalyze(A); renderAll(); fromCache = true;
      setRefreshing(`Stand von ${new Date(cache.ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr · wird aktualisiert …`);
    } else {
      showState('<div class="spinner"></div><p>Ich lese gerade alle Leads aus deinem CRM … (dauert etwa 10 Sekunden)</p>');
    }
    const data = await loadData();
    if (data.login) {
      showState(`<p class="big">🔒 Bitte zuerst im CRM anmelden</p><p>Melde dich mit deinem eigenen Zugang im CRM an und klicke danach auf „Aktualisieren“.</p><p><a class="btn primary" href="${CRM_LEADS}" target="_blank" rel="noopener">CRM öffnen</a></p>`, true);
      return;
    }
    if (data.error) throw new Error(data.error);
    if (!window.__FIXTURE) store.set('lastData', { ts: Date.now(), data });
    const history = window.__FIXTURE_HISTORY || await store.get('history', {});
    HISTORY = history;
    // aus der Liste verschwundene „alte“ Leads nicht mehr merken
    if (data.ids) { const now = new Set(data.ids); let ch = false; for (const id of Object.keys(ARCHIVED)) if (!now.has(id)) { delete ARCHIVED[id]; ch = true; } if (ch) store.set('archived', ARCHIVED); }
    LASTDATA = data;
    await adoptMe(data.me);
    A = analyze(withoutArchived(data), history); A.me = data.me || null;
    DETAILS = window.__FIXTURE_DETAILS || await store.get('details', {});
    postAnalyze(A);
    DETAILS = window.__FIXTURE_DETAILS || await store.get('details', {});
    DISMISSED = await store.get('dismissed', {});
    // Heutigen Stand speichern (max. 45 Tage Verlauf)
    history[A.today] = { ts: Date.now(), leads: A.snap };
    for (const d of Object.keys(history).sort().slice(0, -45)) delete history[d];
    await store.set('history', history);
    renderAll();
    setRefreshing('');
    await saveReminders();
    runGcalSync(false);
    dailyMiniBackup();
    loadCrmExtras((run.count = (run.count || 0) + 1) > 1).catch(() => {});
    const gq = new URLSearchParams(location.search).get('guide');
    if (gq) openGuide(gq);
    if (/[?&]backup\b/.test(location.search)) $('#backup').click();
    if (/[?&]auto\b/.test(location.search)) {
      const due = A.upcoming.filter((e) => sameDay(e.date, new Date())).length;
      try { chrome.runtime.sendMessage({ type: 'lu-report-done', text: `${A.prio.length} Leads zuerst anrufen · ${due} Termine/Wiedervorlagen heute · ${A.overdue.length} überfällig` }); } catch (e) {}
    }
  } catch (e) {
    const msg = /error page|Cannot access|No tab/i.test(String(e.message || e))
      ? 'Das CRM konnte nicht geladen werden. Prüfe deine Internetverbindung und klicke auf „Aktualisieren“.'
      : (e.message || e);
    if (fromCache) { setRefreshing('⚠️ Aktualisieren hat nicht geklappt – du siehst den letzten Stand.'); toast(String(msg)); }
    else showState(`<p class="big">Das hat nicht geklappt</p><p>${esc(msg)}</p>`, true);
  } finally {
    $('#reload').disabled = false;
  }
}

/* ====================== v1.3: Zusatzfunktionen ====================== */
const leadByKey = (k) => A && A.leads.find((x) => x.key === k);
const fmtD = (d) => d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const noDetails = () => `<p class="muted small">Dafür braucht es die Kundendaten aus einem <button class="linkish" data-open-backup>Komplett-Backup</button> (einmal machen, danach automatisch genutzt).</p>`;

function todayExtras(a) {
  const stale = staleLeads(a.leads, settings.staleDays || 14);
  const dates = upcomingDates(a.leads, DETAILS, 14);
  const refs = referralCandidates(a.leads, window.__FIXTURE_HISTORY || HISTORY, a.today, DISMISSED);
  const hasDet = Object.keys(DETAILS).length > 0;
  const fups = followups(a.leads);
  return `
    ${fups.length ? `<section class="card">
      <h2>✉️ Heute E-Mail schicken <span class="count">${fups.length}</span></h2>
      <p class="muted small">Mindestens 3× nicht erreicht und in den letzten 7 Tagen keine E-Mail bekommen. Der Entwurf ist fertig.</p>
      <ul class="list">${fups.slice(0, 6).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${l.attempts} Anrufversuche${l.lastMailDays != null ? ' · letzte E-Mail vor ' + l.lastMailDays + ' Tagen' : ''}</div></div>
        <div class="row-actions"><button class="chip" data-fup="${esc(l.key)}">✉️ Nachfass-Mail</button>${waBtn(l)}</div></li>`).join('')}</ul>
    </section>` : ''}
    <section class="card">
      <h2>⏳ Liegengeblieben <span class="count">${stale.length}</span></h2>
      <p class="muted small">Offene Leads ohne Kontakt seit mindestens ${settings.staleDays} Tagen (in den Einstellungen änderbar). Die wertvollsten zuerst.</p>
      <ul class="list">${stale.slice(0, 6).map((l) => `
        <li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)} <span class="when">${esc(l.lastWhen)}</span></div>
        <div class="row-meta">${leadMeta(l)}</div></div><div class="row-actions">${telLink(l)}${actBtn(l)}</div></li>`).join('') || '<li class="empty">Nichts liegengeblieben. 👍</li>'}</ul>
      ${stale.length > 6 ? `<button class="btn small ghost" data-goto-stale>Alle ${stale.length} anzeigen</button>` : ''}
    </section>
    <section class="card">
      <h2>🎂 Geburtstage &amp; Jahrestage</h2>
      ${hasDet ? `<ul class="list">${dates.slice(0, 8).map((e) => `
        <li class="row compact"><div class="date-pill ${sameDay(e.when, new Date()) ? 'green' : ''}"><b>${e.when.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</b><span>${e.kind === 'Geburtstag' ? '🎂' : '🎉'}</span></div>
        <div class="row-main"><div class="row-title">${nameLink(e.lead)}</div><div class="row-meta">${esc(e.kind)} · ${esc(e.label)}</div></div>
        <div class="row-actions">${e.lead.email ? `<button class="chip" data-greet="${esc(e.lead.key)}" data-kind="${e.kind}">✉️ Glückwunsch</button>` : telLink(e.lead)}</div></li>`).join('') || '<li class="empty">In den nächsten 14 Tagen keine.</li>'}</ul>${dates.length > 8 ? `<p class="muted small">… und ${dates.length - 8} weitere in den nächsten 14 Tagen.</p>` : ''}` : noDetails()}
    </section>
    ${refs.length ? `<section class="card">
      <h2>🤝 Empfehlung anfragen</h2>
      <p class="muted small">Frisch abgeschlossen – der beste Moment, um nach Empfehlungen zu fragen.</p>
      <ul class="list">${refs.map((r) => `
        <li class="row compact"><div class="row-main"><div class="row-title">${nameLink(r.lead)} ${badge(r.lead.status)}</div><div class="row-meta">${r.since ? 'abgeschlossen am ' + new Date(r.since).toLocaleDateString('de-DE') : esc(r.lead.lastWhen)}</div></div>
        <div class="row-actions">${r.lead.email ? `<button class="chip" data-ref="${esc(r.lead.key)}">✉️ Empfehlung</button>` : telLink(r.lead)}<button class="chip icon" data-ref-done="${esc(r.lead.key)}" title="Erledigt">✓</button></div></li>`).join('')}</ul>
    </section>` : ''}`;
}

function renderChances(a) {
  const learned = learnWinRates(a.leads, DETAILS);
  const fc = forecast(a.leads, settings.commission, learned);
  const checks = customerChecks(a.leads, DETAILS);
  const dups = findDuplicates(a.rawLeads);
  $('#view-chances').innerHTML = `
    <div class="grid">
      <div class="col">
        <section class="card highlight">
          <h2>🔮 Abschluss-Prognose</h2>
          <p class="muted small">${fc.learned ? `Gelernt aus deinem eigenen Verlauf (${fc.decided} entschiedene Leads): So oft wurden Leads aus diesem Status später abgeschlossen.` : `Schätzung mit Standardwerten je Status (z. B. Angebot erhalten 45 %, Mandat versendet 20 %, Termin 15 %). Nach einem Komplett-Backup lernt die Prognose aus deinen eigenen Abschlüssen.`}</p>
          <div class="mini-kpis">
            <div><b>${fc.expected.toFixed(1).replace('.', ',')}</b><span>erwartete Abschlüsse</span></div>
            <div><b>${eur(fc.monthly)}</b><span>Beitragsvolumen / Monat</span></div>
            <div><b>${eur(fc.yearly)}</b><span>Beitragsvolumen / Jahr</span></div>
            <div><b>${fc.commission != null ? eur(fc.commission) : '–'}</b><span>${fc.commission != null ? 'erwartete Provision' : '<button class="linkish" data-open-settings>Provision eintragen</button>'}</span></div>
          </div>
          <h3>Die wertvollsten Chancen</h3>
          <ul class="list">${fc.top.map((t) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(t.lead)} ${badge(t.lead.status)}</div><div class="row-meta">${leadMeta(t.lead)} · ${Math.round(t.p * 100)} % Chance</div></div><div class="row-actions">${telLink(t.lead)}${guideBtn(t.lead)}</div></li>`).join('') || '<li class="empty">Keine offenen Chancen mit Beitrag.</li>'}</ul>
        </section>
        <section class="card">
          <h2>🛡️ Bestandskunden-Check <span class="count">${checks.length}</span></h2>
          <p class="muted small">Abgeschlossene Kunden mit Anlass für einen Anruf: Jahresgespräch, Beitragsentlastung, Selbstbeteiligung, Zusatzversicherung.</p>
          ${Object.keys(DETAILS).length ? '' : noDetails()}
          <ul class="list">${checks.slice(0, 12).map((c) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(c.lead)} ${badge(c.lead.status)}</div>${c.why.map((w) => `<div class="row-why">• ${esc(w)}</div>`).join('')}</div><div class="row-actions">${telLink(c.lead)}</div></li>`).join('') || '<li class="empty">Gerade kein Anlass.</li>'}</ul>
        </section>
      </div>
      <div class="col">
        <section class="card">
          <h2>👯 Dubletten <span class="count">${dups.length}</span></h2>
          <p class="muted small">Leads mit gleicher Telefonnummer oder E-Mail. Im CRM zusammenführen oder einen davon löschen.</p>
          <ul class="list">${dups.slice(0, 30).map((g) => `<li class="row compact"><div class="row-main"><div class="row-title">${esc(g.by)}: ${esc(g.value)}</div>
            ${g.leads.map((l) => `<div class="row-meta">${nameLink(l)} · ${esc(l.status)} · ${esc(l.added ? 'hinzugefügt ' + l.added.toLowerCase() : '')}${l.list ? ' · ' + esc(l.list) : ''}</div>`).join('')}</div></li>`).join('') || '<li class="empty">Keine Dubletten gefunden. 👍</li>'}</ul>
        </section>
      </div>
    </div>
    ${chancesPlus(a)}`;
  bindCommon(); bindChancesPlus();
}

function goalsExtras(a) {
  const bt = bestCallTimes(DETAILS);
  const maxR = Math.max(0.01, ...bt.hours.map((h) => h.rate));
  const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  return `
    <div class="grid">
      <div class="col">
        <section class="card">
          <h2>🗓️ Monatsrückblick</h2>
          <p class="muted small">Zusammenfassung des Monats zum Ausdrucken oder als PDF speichern (im Druckfenster „Als PDF speichern“ wählen).</p>
          <div class="row-actions"><button class="btn small" data-month="0">Dieser Monat als PDF</button><button class="btn small ghost" data-month="-1">Letzter Monat</button></div>
        </section>
      </div>
      <div class="col">
        <section class="card">
          <h2>⏰ Beste Anrufzeit</h2>
          ${bt.total ? `<p class="muted small">Aus ${bt.total} Anrufen im Verlauf: Zu welcher Uhrzeit wurden Leads am ehesten erreicht?${bt.best.length ? ` <b>Am besten: ${bt.best.map((b) => b.k + '–' + (b.k + 1) + ' Uhr').join(', ')}</b>` : ''}</p>
          <div class="hour-chart">${bt.hours.map((h) => `<div class="hour" title="${h.k} Uhr: ${h.hits} erreicht / ${h.tries} Versuche"><span class="hour-track"><span class="hour-fill ${bt.best.some((b) => b.k === h.k) ? 'green' : ''}" style="height:${Math.max(3, (h.rate / maxR) * 100)}%"></span></span><span class="hour-n">${h.tries >= 3 ? Math.round(h.rate * 100) + '%' : ''}</span><span class="hour-k">${h.k}</span></div>`).join('')}</div>
          <div class="chips wd">${bt.days.map((d) => `<span class="chip plain" title="${d.hits} erreicht / ${d.tries} Versuche">${WD[d.k]} ${d.tries >= 3 ? Math.round(d.rate * 100) + ' %' : '–'}</span>`).join('')}</div>` : (Object.keys(DETAILS).length ? '<p class="muted small">Noch zu wenige Anrufe im Verlauf.</p>' : noDetails())}
        </section>
      </div>
    </div>`;
}

/* ---------- Gesprächsleitfaden ---------- */
function openGuide(key) {
  const l = leadByKey(key); if (!l) return;
  const g = callGuide(l, l.id ? DETAILS[l.id] : null);
  if (TPL.objections && TPL.objections.length) g.objections = TPL.objections;
  $('#guide-title').innerHTML = `📋 ${esc(l.name)} ${badge(l.status)}`;
  const P = guidePlus(l, true);
  const tab = pref.get('gtab', 'talk');
  const T = [['talk', '🗣️ Gespräch'], ['kunde', '👤 Kundendaten'], ['notes', '🗒️ Notizen & Verlauf'], ['close', '✅ Abschluss']];
  $('#guide-body').innerHTML = `
    <div class="gtabs" role="tablist">${T.map(([k, t]) => `<button type="button" class="gtab ${k === tab ? 'active' : ''}" data-gtab="${k}" role="tab">${t}</button>`).join('')}</div>
    <div class="gpanel" data-gp="talk" ${tab === 'talk' ? '' : 'hidden'}>
      <div class="guide-goal"><b>Ziel des Anrufs:</b> ${esc(g.goal)}</div>
      <div class="guide-grid">
        <div><h3>Fakten</h3><ul>${g.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          ${g.notes.length ? `<h3>Notizen</h3><ul>${g.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</div>
        <div><h3>Bisheriger Verlauf</h3><ul>${g.history.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>
      </div>
      <h3>Einstieg</h3><p class="guide-quote">„${esc(g.opener[0])}“</p>
      <details><summary>Typische Einwände</summary><ul>${g.objections.map(([o, a]) => `<li><b>${esc(o)}:</b> ${esc(a)}</li>`).join('')}</ul></details>
      <div class="row-actions guide-actions">${telLink(l, true)}${actBtn(l)}${draftBtn(l)}${confirmBtn(l)}${bookingChip(l)}${l.id ? `<a class="chip" href="${CRM_LEADS}/${l.id}" target="_blank" rel="noopener">↗ Im CRM öffnen</a>` : ''}</div>
    </div>
    <div class="gpanel" data-gp="kunde" ${tab === 'kunde' ? '' : 'hidden'}><div class="kd-box" data-kd="${esc(l.key)}">${customerHtml(l)}</div>${P.sav}</div>
    <div class="gpanel" data-gp="notes" ${tab === 'notes' ? '' : 'hidden'}>${P.notes}</div>
    <div class="gpanel" data-gp="close" ${tab === 'close' ? '' : 'hidden'}>${P.chk}<div class="auto-box" data-auto="${esc(l.key)}">${autoHtml(l)}${autoExtras(l)}</div></div>`;
  document.querySelectorAll('#guide-body [data-gtab]').forEach((b) => (b.onclick = () => {
    pref.set('gtab', b.dataset.gtab);
    document.querySelectorAll('#guide-body [data-gtab]').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('#guide-body [data-gp]').forEach((p) => (p.hidden = p.dataset.gp !== b.dataset.gtab));
  }));
  bindGuidePlus(l);
  if (!$('#guide-dlg').open) $('#guide-dlg').showModal();
}

/* ---------- Ein-Klick-Aktionen ins CRM ---------- */
const CRM_STATUSES = ['Neu', 'Erreicht', 'Nicht erreicht', 'Mandat versendet', 'Mandat zurück', 'Termin', 'Nicht optimierbar', 'Kein Interesse', 'Kein Abschluss', 'Email NO', 'Abgeschlossen', 'OUW', 'Falsche Nummer', 'Email nicht erreicht', 'Email falsche Nummer', 'Termin Reklamation', 'Ersatztermin', 'Termin No Show', 'Unterlagen angefordert', 'Angebotsvorbereitung', 'Bestandsübertragung', 'Preisanfrage', 'Warte auf Angebot', 'WA 1. Erinnerung', 'WA 2. Erinnerung', 'WA 3. Erinnerung', 'Angebot erhalten', 'Angebotserstellung', 'Termin vereinbart', 'Beratungstermin', 'Rechnung versendet', 'Geld erhalten', 'Tarifwechsel', 'Nachbearbeitung', 'Provisionsauszahlung', 'Neuer Versicherungsschein'];
let actLead = null, actBusy = false;
function openActions(key) {
  const l = leadByKey(key); if (!l || !l.id) return;
  actLead = l;
  $('#act-title').textContent = `⚡ ${l.name}`;
  $('#act-sub').textContent = `${l.status} · ${l.attempts} Anrufversuche – wird direkt in deinem CRM eingetragen.`;
  $('#act-status').innerHTML = CRM_STATUSES.map((s) => `<option ${s === l.status ? 'selected' : ''}>${esc(s)}</option>`).join('');
  $('#act-comment').value = '';
  $('#act-open').href = `${CRM_LEADS}/${l.id}`;
  $('#act-result').hidden = true;
  renderSnips(); showNotes(l, $('#act-notes'));
  $('#act-archive').dataset.sure = ''; $('#act-archive').disabled = false; $('#act-archive').innerHTML = '🗄 Als alten Lead markieren<small>Lead wandert im CRM unter „Alte Leads“</small>';
  $('#act-campaign').hidden = !l.email;
  $('#act-dlg').showModal();
}
async function runAction(action) {
  if (actBusy || !actLead) return;
  const prevStatus = actLead.status;
  const payload = action === 'status' ? { status: $('#act-status').value } : action === 'comment' ? { comment: $('#act-comment').value } : {};
  if (action === 'comment' && !payload.comment.trim()) { toast('Bitte zuerst eine Notiz eingeben'); return; }
  actBusy = true;
  document.querySelectorAll('#act-dlg [data-act]').forEach((b) => (b.disabled = true));
  const out = $('#act-result'); out.hidden = false; out.className = 'act-result'; out.textContent = '⏳ Wird im CRM eingetragen …';
  let tab, keep = false;
  try {
    tab = await chrome.tabs.create({ url: `${CRM_LEADS}/${actLead.id}`, active: false });
    await waitForTab(tab.id);
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: crmActionInPage, args: [action, payload], world: 'MAIN' });
    const r = res.result || { ok: false, msg: 'Keine Antwort vom CRM' };
    if (r.needsUser) { keep = true; chrome.tabs.update(tab.id, { active: true }); }
    if (!r.ok) throw new Error(r.msg + (r.done && r.done.length ? ` (erledigt: ${r.done.join(', ')})` : ''));
    out.className = 'act-result ok'; out.textContent = '✓ ' + r.done.join(' · ');
    if (action === 'comment' || action === 'notReached') { noteAdded(actLead, payload.comment || 'n.e'); $('#act-comment').value = ''; showNotes(actLead, $('#act-notes')); }
    if (r.attempts != null) actLead.attempts = r.attempts;
    if (r.status) actLead.status = r.status;
    setUndo(actLead, prevStatus, r.status);
    actLead.lastWhen = 'gerade eben'; actLead.lastDays = 0;
    actLead.score = scoreLead(actLead);
    renderAll();
  } catch (e) {
    out.className = 'act-result err'; out.textContent = '⚠️ ' + (e.message || e) + ' – bitte im CRM prüfen.';
  } finally {
    if (tab && !keep) chrome.tabs.remove(tab.id).catch(() => {});
    actBusy = false;
    document.querySelectorAll('#act-dlg [data-act]').forEach((b) => (b.disabled = false));
  }
}
document.querySelectorAll('#act-dlg [data-act]').forEach((b) => (b.onclick = () => runAction(b.dataset.act)));
$('#act-campaign').onclick = (e) => startCampaign(actLead, '', e.currentTarget);
$('#act-archive').onclick = async (e) => { if (await archiveLead(actLead, e.currentTarget)) $('#act-dlg').close(); };

/* ---------- Schnellsuche ---------- */
function quickSearch(q) {
  const box = $('#qs-results');
  q = q.trim().toLowerCase();
  if (!q || !A) { box.hidden = true; return; }
  const digits = q.replace(/\D/g, '');
  const hits = A.leads.filter((l) => `${l.name} ${l.email}`.toLowerCase().includes(q) || (digits.length >= 3 && l.phone.replace(/\D/g, '').includes(digits))).slice(0, 8);
  box.innerHTML = hits.map((l) => `<div class="qs-item"><div><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${esc(l.phone)}${l.email ? ' · ' + esc(l.email) : ''}${l.insurer ? ' · ' + esc(l.insurer) : ''}</div></div>
    <div class="row-actions">${telLink(l)}${guideBtn(l)}${actBtn(l)}${waBtn(l)}${draftBtn(l)}</div></div>`).join('') || '<div class="qs-item muted">Kein Lead gefunden.</div>';
  box.hidden = false;
}
$('#qs').addEventListener('input', (e) => quickSearch(e.target.value));
$('#qs').addEventListener('focus', (e) => quickSearch(e.target.value));
$('#qs').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.target.value = ''; quickSearch(''); e.target.blur(); } });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#qs').focus(); $('#qs').select(); } });
document.addEventListener('click', (e) => { if (!e.target.closest('#qsearch')) $('#qs-results').hidden = true; });

/* ---------- Monatsrückblick (Drucken / PDF) ---------- */
function printMonth(offset) {
  const now = new Date();
  const m = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const mk = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
  const hist = window.__FIXTURE_HISTORY || HISTORY;
  const st = monthStats(hist, A.snap, A.today, mk);
  const fc = forecast(A.leads, settings.commission, learnWinRates(A.leads, DETAILS));
  const title = m.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const goalM = { calls: settings.callsPerDay * 21, termin: settings.apptsPerWeek * 4, mandat: settings.mandatesPerWeek * 4 };
  $('#print-view').innerHTML = `
    <h1>Monatsrückblick ${esc(title)}</h1>
    <p class="muted">${esc(settings.sender || settings.firstName || '')} · erstellt am ${now.toLocaleDateString('de-DE')} · ${st.days} Tage mit gespeichertem Stand${st.days < 15 ? ' (Werte erst ab dem ersten gespeicherten Tag)' : ''}</p>
    <table class="pt"><tr><th></th><th>Ergebnis</th><th>Ziel (ca.)</th></tr>
      <tr><td>Anrufversuche</td><td>${st.calls}</td><td>${goalM.calls}</td></tr>
      <tr><td>Neue Termine</td><td>${st.termin}</td><td>${goalM.termin}</td></tr>
      <tr><td>Mandate versendet</td><td>${st.mandat}</td><td>${goalM.mandat}</td></tr>
      <tr><td>Angebote erhalten</td><td>${st.angebot}</td><td>–</td></tr>
      <tr><td>Abschlüsse</td><td>${st.won}</td><td>–</td></tr></table>
    <h2>Pipeline heute</h2>
    <p>${A.kpi.pipelineCount} Leads in der Pipeline · Jahresbeitrag ${eur(A.kpi.pipelineYear)} · erwartete Abschlüsse ${fc.expected.toFixed(1).replace('.', ',')} (Beitragsvolumen ${eur(fc.monthly)}/Monat${fc.commission != null ? ', Provision ca. ' + eur(fc.commission) : ''})</p>
    <h2>Leadquellen</h2>
    <table class="pt"><tr><th>Liste</th><th>Leads</th><th>Erreicht</th><th>Pipeline</th><th>Abschluss</th></tr>
      ${A.sources.map((g) => `<tr><td>${esc(g.list)}</td><td>${g.n}</td><td>${Math.round((g.reached / g.n) * 100)} %</td><td>${g.pipeline}</td><td>${g.closed}</td></tr>`).join('')}</table>
    <h2>Status-Übersicht</h2>
    <table class="pt">${Object.entries(A.counts).filter(([s]) => s !== 'Alle').map(([s, n]) => `<tr><td>${esc(s)}</td><td>${n}</td></tr>`).join('')}</table>`;
  document.title = `Monatsrückblick ${title}`;
  setTimeout(() => { window.print(); document.title = 'Lead-Update'; }, 50);
}

/* ---------- Erinnerungen für den Hintergrund speichern ---------- */
async function saveReminders() {
  if (!A || window.__FIXTURE) return;
  const now = Date.now(), soon = now + 8 * 864e5, old = now - 30 * 864e5;
  // überfällige Wiedervorlagen nur der letzten 30 Tage (sonst zeigt das Symbol dauerhaft eine hohe Zahl)
  const items = [...A.upcoming, ...A.overdue.filter((e) => e.kind === 'Wiedervorlage' && +e.date >= old)]
    .filter((e) => +e.date <= soon)
    .map((e) => ({ key: e.lead.key, id: e.lead.id, name: e.lead.name, kind: e.kind, at: +e.date, with: e.lead.apptWith || '', phone: e.lead.phone || '' }));
  await store.set('reminders', { ts: now, items });
  try { chrome.runtime.sendMessage({ type: 'lu-reminders' }); } catch (e) {}
}


/* ---------- Google Kalender ---------- */
async function showGcal() {
  try { $('#gcal-redirect').textContent = chrome.identity.getRedirectURL(); } catch (e) { $('#gcal-redirect').textContent = '(nur in der Erweiterung sichtbar)'; }
  const st = await store.get('gcalAccount', null), last = await store.get('gcalLast', null);
  $('#gcal-state').textContent = st
    ? `Verbunden mit ${st}.${last ? ` Zuletzt übertragen: ${new Date(last.ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (${last.created} neu, ${last.moved} verschoben${last.failed ? ', ' + last.failed + ' Fehler' : ''}).` : ''}`
    : 'Nicht verbunden. Ohne Verbindung gibt es bei jedem Termin den Knopf „📅“ zum Eintragen per Klick.';
  $('#gcal-connect').hidden = !!st; $('#gcal-sync').hidden = $('#gcal-disconnect').hidden = !st;
}
async function runGcalSync(interactive) {
  if (!A || window.__FIXTURE) return null;
  const acc = await store.get('gcalAccount', null);
  if (!acc || !settings.gcalClientId || (!interactive && !settings.gcalAuto)) return null;
  try {
    const r = await gcalSync(A.leads, { clientId: settings.gcalClientId, minutes: settings.gcalMinutes, crmLeads: CRM_LEADS, interactive });
    if (r.created || r.moved) toast(`📅 Google Kalender: ${r.created} neu, ${r.moved} verschoben`);
    return r;
  } catch (e) {
    if (interactive) toast('Google Kalender: ' + (e.message || e));
    else console.warn('Kalender-Übertragung', e);
    return null;
  }
}
$('#gcal-connect').onclick = async () => {
  const id = $('#settings form').elements.gcalClientId.value.trim();
  if (!id) { toast('Bitte zuerst die Google-Client-ID eintragen (siehe GOOGLE-KALENDER.txt).'); return; }
  settings.gcalClientId = id; await store.set('settings', settings);
  try { const acc = await gcalConnect(id); toast(`Verbunden mit ${acc}`); await showGcal(); await runGcalSync(true); await showGcal(); }
  catch (e) { toast('Verbindung fehlgeschlagen: ' + (e.message || e)); }
};
$('#gcal-sync').onclick = async () => { const r = await runGcalSync(true); if (r) toast(`📅 ${r.created} neu, ${r.moved} verschoben, ${r.same} unverändert`); await showGcal(); };
$('#gcal-disconnect').onclick = async () => { await gcalDisconnect(); await showGcal(); toast('Google Kalender getrennt'); };

/* ---------- gemeinsame Klicks ---------- */
let HISTORY = {};
function bindCommon() { document.querySelectorAll('[data-open-settings]').forEach((b) => (b.onclick = openSettings)); }
document.addEventListener('click', async (e) => {
  const t = e.target;
  let b;
  if ((b = t.closest('[data-guide]'))) openGuide(b.dataset.guide);
  else if ((b = t.closest('[data-act-lead]'))) openActions(b.dataset.actLead);
  else if ((b = t.closest('[data-greet]'))) { const kind = b.dataset.kind; openDraft(b.dataset.greet, kind === 'Geburtstag' ? tplOr('birthday', (l, s) => greetingDraft({ lead: l, kind }, s)) : (l, s) => greetingDraft({ lead: l, kind }, s)); }
  else if ((b = t.closest('[data-ref]'))) openDraft(b.dataset.ref, tplOr('referral', referralDraft));
  else if ((b = t.closest('[data-ref-done]'))) { DISMISSED[b.dataset.refDone] = Date.now(); await store.set('dismissed', DISMISSED); renderAll(); }
  else if ((b = t.closest('[data-month]'))) printMonth(Number(b.dataset.month));
  else if (t.closest('[data-open-backup]')) $('#backup').click();
  else if (t.closest('[data-goto-stale]')) { Object.assign(F, { q: '', status: '', insurer: '', team: '', premium: '', never: false, open: true, sort: ['lastDays', -1] }); pref.set('filters', F); renderLeads(); showTab('leads'); }
});

/* ====================== v1.4 ====================== */
/* ---------- E-Mail-Vorlagen (eigene Texte haben Vorrang) ---------- */
function emailDraft(l, sender) {
  const t = TPL.email[tplKey(l.status)];
  if (t && (t.s || t.b)) return { subject: fillTpl(t.s, l, sender), body: fillTpl(t.b, l, sender) };
  return draftFor(l, sender);
}
const tplOr = (key, fn) => (l, sender) => { const t = TPL.email[key]; return t && (t.s || t.b) ? { subject: fillTpl(t.s, l, sender), body: fillTpl(t.b, l, sender) } : fn(l, sender); };
// Standardtext einer Vorlage mit Platzhaltern (zum Bearbeiten)
function defaultTpl(kind, key) {
  const fake = { name: 'Herr Max Musterxyz', status: key === 'unreached' ? 'Nicht erreicht' : key, insurer: 'GESXY', attempts: 3, premium: 777 };
  const toPh = (t) => String(t).replace(/Guten Tag Herr Musterxyz/g, '{anrede}').replace(/GESXY/g, '{gesellschaft}').replace(/SENDERXY/g, '{absender}').replace(/777 €/g, '{beitrag}').replace(/\b3×/g, '{anrufe}×');
  if (kind === 'wa') return WA_DEFAULT[key] || WA_DEFAULT.unreached;
  if (key === 'confirm') { const d0 = confirmDraft(fake, 'SENDERXY', '{termin}'); return { s: toPh(d0.subject), b: toPh(d0.body) }; }
  if (key === 'increase' || key === 'winback') {
    const d0 = (key === 'increase' ? increaseDraft : winbackDraft)(fake, 'SENDERXY'), sent = increaseSentence(fake);
    return { s: toPh(d0.subject.replace(/^GESXY: /, '')), b: toPh(d0.body.replace(sent, '{erhoehung}').replace(/Zur Einordnung:[^\n]*/, '{mehrkosten}')) };
  }
  const d = key === 'followup' ? followupDraft(fake, 'SENDERXY') : key === 'referral' ? referralDraft(fake, 'SENDERXY')
    : key === 'birthday' ? greetingDraft({ lead: fake, kind: 'Geburtstag' }, 'SENDERXY') : draftFor(fake, 'SENDERXY');
  return { s: toPh(d.subject), b: toPh(d.body) };
}

/* ---------- Nachfass-Vorschläge ---------- */
function followups(leads) {
  const week = Date.now() - 7 * 864e5;
  return leads.filter((l) => ['Neu', 'Nicht erreicht', 'Email nicht erreicht'].includes(l.status) && l.attempts >= 3 && l.email
    && (l.lastMailDays == null || l.lastMailDays >= 7) && !(MAILED[l.key] > week))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

/* ---------- Tagesabschluss ---------- */
function eveningCard(a) {
  const ev = window.__evening || /[?&]evening\b/.test(location.search);
  if (!ev && new Date().getHours() < 17) return '';
  const per = dayCalls(window.__FIXTURE_HISTORY || HISTORY, a.snap, a.today);
  const t = a.baseDay ? a.sinceBase : { calls: 0, toTermin: 0, toMandat: 0, changes: [] };
  const goal = settings.callsPerDay || 1;
  const st = streak(per, goal, a.today);
  const pct = Math.min(100, Math.round((t.calls / goal) * 100));
  const msg = !a.baseDay ? 'Ab morgen siehst du hier deinen Tagesvergleich.' : pct >= 100 ? 'Ziel geschafft – stark! 🎉' : pct >= 70 ? 'Fast geschafft – morgen knackst du es.' : 'Morgen ist ein neuer Tag. Die Liste unten hilft beim Start.';
  return `<section class="card evening">
    <div class="card-head"><h2>🌙 Dein Tagesabschluss</h2>${st ? `<span class="streak" title="Tage in Folge mit erreichtem Anrufziel">🔥 ${st} Tag${st > 1 ? 'e' : ''} in Folge</span>` : ''}</div>
    <div class="mini-kpis">
      <div><b>${t.calls} / ${goal}</b><span>Anrufe</span></div>
      <div><b>${t.toTermin}</b><span>neue Termine</span></div>
      <div><b>${t.toMandat}</b><span>Mandate</span></div>
      <div><b>${t.changes.length}</b><span>Statuswechsel</span></div>
    </div>
    <div class="bar big"><span class="bar-fill ${pct >= 100 ? 'green' : 'blue'}" style="width:${Math.max(pct, 2)}%"></span></div>
    <p class="muted small">${msg} Morgen zuerst: ${a.prio.slice(0, 3).map((p) => nameLink(p.lead)).join(', ') || '–'}</p>
  </section>`;
}

/* ---------- Aktualisierungs-Hinweis (schneller Start) ---------- */
function setRefreshing(t) {
  let el = $('#refreshing');
  if (!el) { el = document.createElement('span'); el.id = 'refreshing'; el.className = 'refreshing'; $('#subtitle').after(el); }
  el.textContent = t; el.hidden = !t;
}

/* ---------- Mini-Backup bei jedem Öffnen (einmal pro Tag) ---------- */
async function dailyMiniBackup() {
  if (!A || window.__FIXTURE) return;
  const day = A.today;
  const csv = leadsToCsv(A.rawLeads);
  const all = await store.get('dailyBackups', {});
  all[day] = csv;
  for (const d of Object.keys(all).sort().slice(0, -7)) delete all[d];
  await store.set('dailyBackups', all);
  const h = await getBackupDir();
  if (h && (await dirPermission(h, false))) {
    try { const fh = await h.getFileHandle(`Leads-Tagesbackup_${day}.csv`, { create: true }); const w = await fh.createWritable(); await w.write(new Blob([csv], { type: 'text/csv;charset=utf-8' })); await w.close(); } catch (e) { console.warn(e); }
  }
}
async function showDailyBackups() {
  const all = await store.get('dailyBackups', {});
  const days = Object.keys(all).sort().reverse();
  $('#daily-list').innerHTML = days.length ? days.map((d) => `<button type="button" class="chip" data-daily="${d}">⬇️ ${new Date(d).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}</button>`).join('') : '<span class="muted small">Noch keins – wird ab jetzt bei jedem Öffnen angelegt.</span>';
}

/* ---------- Diktat (Spracherkennung von Chrome) ---------- */
let rec = null;
function dictate(input, btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Diktat wird von diesem Chrome nicht unterstützt.'); return; }
  if (rec) { rec.stop(); return; }
  rec = new SR(); rec.lang = 'de-DE'; rec.interimResults = true; rec.continuous = true;
  const base = input.value ? input.value.trim() + ' ' : '';
  rec.onresult = (e) => { let t = ''; for (const r of e.results) t += r[0].transcript; input.value = base + t.trim(); input.dispatchEvent(new Event('input')); };
  rec.onerror = (e) => { toast(e.error === 'not-allowed' ? 'Bitte das Mikrofon für Lead-Update erlauben (Symbol in der Adresszeile).' : 'Diktat: ' + e.error); };
  rec.onend = () => { rec = null; btn.classList.remove('rec'); btn.textContent = '🎤'; };
  rec.start(); btn.classList.add('rec'); btn.textContent = '⏹';
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-dictate]'); if (b) dictate($('#' + b.dataset.dictate), b); });

/* ---------- Anruf-Modus ---------- */
let CQ = [], CI = 0, callBusy = false;
// Reihenfolge: wichtige Leads zuerst, innerhalb davon wer jetzt am ehesten rangeht (Verlauf aus dem Komplett-Backup)
let FIT = {};
function callQueue() {
  const hour = new Date().getHours(), global = bestCallTimes(DETAILS);
  FIT = {};
  const fit = (l) => (FIT[l.key] ||= leadTimeFit(l.id ? DETAILS[l.id] : null, global, hour));
  const prioKeys = A.prio.map((p) => p.lead.key);
  // Termine heute bleiben oben, sonst zählt Priorität + Uhrzeit
  const prio = A.prio.filter((p) => p.lead.phone).map((p) => ({ l: p.lead, r: p.rank + (/^Termin heute/.test(p.why) ? 100 : 0) + fit(p.lead).adj }))
    .sort((a, b) => b.r - a.r).map((x) => x.l);
  // geparkte Leads (Pause / Nachfass-Plan noch nicht fällig) bleiben draußen, fällige Nachfass-Anrufe rücken nach vorn
  const nfBoost = (l) => (nfOf(l)?.due ? 10 : 0);
  const rest = A.leads.filter((l) => l.phone && !l.closed && !l.lost && !DEAD.includes(l.status) && !prioKeys.includes(l.key) && l.lastDays !== 0 && !held(l))
    .sort((a, b) => ((b.score ?? 0) + fit(b).adj + nfBoost(b)) - ((a.score ?? 0) + fit(a).adj + nfBoost(a)));
  return [...prio, ...rest].slice(0, Math.max(10, settings.callsPerDay || 30));
}
function openCallMode() {
  CQ = callQueue(); CI = 0;
  if (!CQ.length) { toast('Keine Leads zum Anrufen gefunden.'); return; }
  renderCall(); $('#call-dlg').showModal();
}
function renderCall() {
  if (rec) rec.stop(); // Diktat gehört zum vorherigen Lead
  const l = CQ[CI];
  if (!l) { $('#call-body').innerHTML = `<div class="call-done"><p class="big">🎉 Liste durch!</p><p class="muted">${CQ.length} Leads bearbeitet.</p></div>`; $('#call-actions').hidden = true; return; }
  $('#call-actions').hidden = false;
  const g = callGuide(l, l.id ? DETAILS[l.id] : null);
  $('#call-progress').textContent = `${CI + 1} / ${CQ.length}`;
  $('#call-bar').style.width = Math.round((CI / CQ.length) * 100) + '%';
  $('#call-body').innerHTML = `
    <div class="call-head"><div><div class="call-name">${nameLink(l)}</div><div>${badge(l.status)} ${scorePill(l.score)} <span class="muted small">${l.attempts} Anrufversuche · ${esc(l.lastWhen || '')}</span></div></div>
      <a class="btn primary call-tel" href="tel:${esc(l.phone.replace(/\s/g, ''))}">📞 ${esc(l.phone)}</a></div>
    <div class="guide-goal"><b>Ziel:</b> ${esc(g.goal)}<br><span class="muted">„${esc(g.opener[0])}“</span></div>
    ${FIT[l.key]?.hint ? `<p class="call-time">🕐 ${esc(FIT[l.key].hint)}</p>` : ''}
    <ul class="call-facts">${g.facts.slice(0, 5).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
    <div class="crm-notes" data-notes="${esc(l.key)}"></div>
    <div class="call-timer-row"><button type="button" class="chip" id="call-timer" title="Gesprächszeit messen (Taste T). Die Dauer landet nur in deinen eigenen Notizen hier im Add-on, nicht im CRM.">⏱ Timer starten</button>${myNotesLine(l)}</div>
    <div class="act-row"><input id="call-note" placeholder="Notiz fürs CRM (optional) …"><button type="button" class="btn icon-btn" data-dictate="call-note" title="Notiz einsprechen">🎤</button></div>
    <div class="snips" data-snips="call-note"></div>
    <div class="row-actions"><button type="button" class="chip" id="call-note-save" title="Nur die Notiz ins CRM schreiben, ohne Ergebnis und ohne Anrufversuch">💾 Notiz jetzt ins CRM</button></div>
    <div class="row-actions guide-actions">${waBtn(l)}${draftBtn(l)}${bookingChip(l)}${l.id ? `<a class="chip" href="${CRM_LEADS}/${l.id}" target="_blank" rel="noopener">↗ Im CRM öffnen</a>` : ''}</div>
    <p id="call-result" class="act-result" hidden></p>`;
  renderSnips(); timerReset();
  showNotes(l, $('#call-body [data-notes]'));
  if (CQ[CI + 1]) setTimeout(() => fetchNotes(CQ[CI + 1]).catch(() => {}), 1500); // nächsten Lead schon vorladen
}
async function crmRun(l, action, payload) {
  let tab, keep = false;
  try {
    tab = await chrome.tabs.create({ url: `${CRM_LEADS}/${l.id}`, active: false });
    await waitForTab(tab.id);
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: crmActionInPage, args: [action, payload], world: 'MAIN' });
    const r = res.result || { ok: false, msg: 'Keine Antwort vom CRM' };
    if (r.needsUser) { keep = true; chrome.tabs.update(tab.id, { active: true }); } // CRM will weitere Angaben (z. B. Termindatum)
    return r;
  } finally { if (tab && !keep) chrome.tabs.remove(tab.id).catch(() => {}); }
}
async function callResult(kind) {
  const l = CQ[CI]; if (!l || callBusy) return;
  if (kind === 'skip') { CI++; renderCall(); return; }
  if (!l.id) { toast('Für diesen Lead fehlt die CRM-Verbindung – bitte im CRM eintragen.'); CI++; renderCall(); return; }
  const note = ($('#call-note')?.value || '').trim();
  logCallTime(l, kind);
  const steps = kind === 'notReached' ? [{ a: 'call' }, { a: 'comment', comment: note || 'n.e' }, { a: 'statusIfNew', status: 'Nicht erreicht' }]
    : kind === 'reached' ? [{ a: 'call' }, { a: 'status', status: 'Erreicht' }, { a: 'comment', comment: note }]
    : kind === 'termin' ? [{ a: 'call' }, { a: 'status', status: 'Termin vereinbart' }, { a: 'comment', comment: note }]
    : kind === 'later' ? [{ a: 'call' }, { a: 'comment', comment: note || 'Rückruf gewünscht' }, { a: 'followTomorrow' }]
    : [{ a: 'call' }, { a: 'status', status: 'Kein Interesse' }, { a: 'comment', comment: note }];
  callBusy = true; document.querySelectorAll('#call-actions button').forEach((b) => (b.disabled = true));
  const out = $('#call-result'); out.hidden = false; out.className = 'act-result'; out.textContent = '⏳ Wird im CRM eingetragen …';
  try {
    const prevStatus = l.status;
    const r = await crmRun(l, 'multi', { steps });
    if (r.needsUser) { out.className = 'act-result err'; out.textContent = `⚠️ ${r.msg}. ${r.done?.length ? 'Schon erledigt: ' + r.done.join(' · ') + '. ' : ''}Danach hier auf „Überspringen“.`; return; }
    if (!r.ok) throw new Error(r.msg);
    if (r.attempts != null) l.attempts = r.attempts; if (r.status) l.status = r.status;
    setUndo(l, prevStatus, r.status);
    l.lastWhen = 'gerade eben'; l.lastDays = 0; l.score = scoreLead(l);
    toast(`✓ ${l.name}: ${r.done.join(' · ')}`);
    const sent = steps.find((x) => x.a === 'comment' && String(x.comment || '').trim()); if (sent) noteAdded(l, sent.comment);
    if (kind === 'termin' && l.id) chrome.tabs.create({ url: `${CRM_LEADS}/${l.id}`, active: true }); // Datum im CRM eintragen
    CI++; renderCall();
    if (kind === 'termin') { const o = $('#call-result'); if (o) { o.hidden = false; o.className = 'act-result ok'; o.innerHTML = `✓ Termin mit ${esc(l.name)} eingetragen. ${confirmBtn(l, true)}`; } }
  } catch (e) {
    out.className = 'act-result err'; out.textContent = '⚠️ ' + (e.message || e) + ' – bitte im CRM prüfen.';
  } finally { callBusy = false; document.querySelectorAll('#call-actions button').forEach((b) => (b.disabled = false)); }
}
document.querySelectorAll('#call-actions [data-res]').forEach((b) => (b.onclick = () => callResult(b.dataset.res)));
// Tastenkürzel im Anruf-Modus (nicht beim Tippen in der Notiz)
const CALL_KEYS = { 1: 'notReached', 2: 'reached', 3: 'termin', 4: 'later', 5: 'noInterest', ArrowRight: 'skip' };
document.addEventListener('keydown', (e) => {
  if (!$('#call-dlg').open || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if ($('#guide-dlg').open || $('#draft')?.open) return; // ein anderes Fenster liegt darüber
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (typing) { if (e.key === 'Escape' || (e.key === 'Enter' && document.activeElement.id === 'call-note')) { e.preventDefault(); document.activeElement.blur(); } return; }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (CALL_KEYS[k]) { e.preventDefault(); if (!$('#call-actions').hidden) callResult(CALL_KEYS[k]); }
  else if (k === 'ArrowLeft' && CI > 0 && !callBusy) { e.preventDefault(); CI--; renderCall(); }
  else if (k === 'n') { e.preventDefault(); $('#call-note')?.focus(); }
  else if (k === 'd') { e.preventDefault(); $('#call-body [data-dictate]')?.click(); }
  else if (k === 'w') { e.preventDefault(); $('#call-body a[href^="https://wa.me"]')?.click(); }
  else if (k === 'z' && undoActive()) { e.preventDefault(); doUndo(); }
  else if (k === 't') { e.preventDefault(); timerToggle(); }
});
$('#call-dlg').addEventListener('close', () => { if (A) renderAll(); });

/* ---------- Vorlagen bearbeiten: siehe v17.js ---------- */

/* ---------- Dark Mode ---------- */
const THEMES = ['auto', 'light', 'dark'];
function applyTheme(t) {
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  $('#theme').textContent = t === 'dark' ? '🌙' : t === 'light' ? '☀️' : '🌓';
  $('#theme').title = `Darstellung: ${t === 'dark' ? 'Dunkel' : t === 'light' ? 'Hell' : 'Automatisch (wie das System)'} – klicken zum Wechseln`;
}
applyTheme(pref.get('theme', 'auto'));
$('#theme').onclick = () => { const t = THEMES[(THEMES.indexOf(pref.get('theme', 'auto')) + 1) % 3]; pref.set('theme', t); applyTheme(t); };

document.addEventListener('click', async (e) => {
  const t = e.target; let b;
  if (t.closest('[data-callmode]')) openCallMode();
  else if ((b = t.closest('[data-fup]'))) openDraft(b.dataset.fup, tplOr('followup', followupDraft), 'followup');
  else if (t.closest('#open-templates')) openTemplates();
  else if ((b = t.closest('[data-daily]'))) { const all = await store.get('dailyBackups', {}); const csv = all[b.dataset.daily]; if (csv) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `Leads-Tagesbackup_${b.dataset.daily}.csv`; document.body.appendChild(a); a.click(); a.remove(); } }
});


/* ====================== v1.5 ====================== */
let MYNOTES = {}, CHECKS = {}, UNPAUSED = {}, INCR = null, DETAILS_TS = 0;
async function loadPlusStores() {
  MYNOTES = await store.get('mynotes', {}); CHECKS = await store.get('checklists', {}); UNPAUSED = await store.get('unpaused', {});
  INCR = await store.get('increases', null); DETAILS_TS = await store.get('detailsTs', 0);
}
const nfOf = (l) => nfState(l, settings.nfGaps);
// Lead ist gerade „geparkt“: Pause nach vielen Fehlversuchen oder Nachfass-Plan noch nicht fällig
const held = (l) => isPaused(l, settings, UNPAUSED) || (() => { const n = nfOf(l); return !!(n && !n.due); })();
const winP = (a) => { const learned = learnWinRates(a.leads, DETAILS); return learned.decided >= 5 ? learned.rates : WIN_P; };
function postAnalyze(a) {
  const P = winP(a);
  for (const l of a.leads) l.value = leadValue(l, P, settings.commission);
  // „Erst 1× angerufen – nochmal probieren“ nur, wenn der Nachfass-Plan es erlaubt (eine fällige CRM-Wiedervorlage hat immer Vorrang)
  a.prio = a.prio.filter((p) => !(/^Erst /.test(p.why) && held(p.lead)));
}
const fmtHM = (t) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const daysAgoText = (d) => (d <= 0 ? 'heute' : d === 1 ? 'gestern' : `vor ${d} Tagen`);

/* ---------- Eigene Notizen (nur im Add-on, nicht im CRM) ---------- */
async function addMyNote(key, t) {
  if (!t || !t.trim()) return;
  (MYNOTES[key] ||= []).unshift({ d: Date.now(), t: t.trim() });
  MYNOTES[key] = MYNOTES[key].slice(0, 100);
  await store.set('mynotes', MYNOTES);
}
const myNotesLine = (l) => {
  const n = (MYNOTES[l.key] || []);
  return n.length ? `<button type="button" class="linkish small" data-guide="${esc(l.key)}" title="Deine eigenen Notizen (nur hier im Add-on)">📝 ${n.length} eigene Notiz${n.length > 1 ? 'en' : ''}: ${esc(n[0].t.slice(0, 60))}</button>` : '';
};

/* ---------- Gesprächs-Timer (Dauer nur in den eigenen Notizen) ---------- */
const TIMER = { start: 0, elapsed: 0, iv: null };
const mmss = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function timerPaint() {
  const b = $('#call-timer'); if (!b) return;
  const ms = TIMER.elapsed + (TIMER.start ? Date.now() - TIMER.start : 0);
  b.textContent = TIMER.start ? `⏱ ${mmss(ms)} – stoppen` : ms ? `⏱ ${mmss(ms)} (gestoppt)` : '⏱ Timer starten';
  b.classList.toggle('rec', !!TIMER.start);
}
function timerToggle() {
  if (TIMER.start) { TIMER.elapsed += Date.now() - TIMER.start; TIMER.start = 0; clearInterval(TIMER.iv); }
  else { TIMER.start = Date.now(); clearInterval(TIMER.iv); TIMER.iv = setInterval(timerPaint, 1000); }
  timerPaint();
}
function timerReset() { clearInterval(TIMER.iv); TIMER.start = 0; TIMER.elapsed = 0; timerPaint(); }
const RES_LABEL = { notReached: 'nicht erreicht', reached: 'erreicht', termin: 'Termin vereinbart', later: 'Rückruf morgen', noInterest: 'kein Interesse' };
function logCallTime(l, kind) {
  const ms = TIMER.elapsed + (TIMER.start ? Date.now() - TIMER.start : 0);
  if (ms >= 10000) addMyNote(l.key, `📞 Gespräch ${mmss(ms)} Min. · ${RES_LABEL[kind] || kind}`);
  timerReset();
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#call-timer')) { e.preventDefault(); timerToggle(); }
  else if (e.target.closest('.call-tel') && !TIMER.start) timerToggle(); // beim Wählen automatisch starten
});

/* ---------- Notiz-Bausteine ---------- */
const snippets = () => String(settings.noteSnippets || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12);
function renderSnips() {
  document.querySelectorAll('[data-snips]').forEach((box) => {
    box.innerHTML = snippets().map((t) => `<button type="button" class="chip snip" data-snip="${esc(t)}">${esc(t)}</button>`).join('');
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-snip]'); if (!b) return;
  const inp = $('#' + b.closest('[data-snips]').dataset.snips); if (!inp) return;
  inp.value = inp.value.trim() ? inp.value.trim().replace(/[.;,]?$/, '; ') + b.dataset.snip : b.dataset.snip;
  inp.dispatchEvent(new Event('input')); inp.focus();
});

/* ---------- Tagesplan ---------- */
function planBlocks(a) {
  const now = new Date();
  const appts = a.upcoming.filter((e) => e.kind === 'Termin' && sameDay(e.date, now));
  const done = a.baseDay ? a.sinceBase.calls : 0;
  const best = bestCallTimes(DETAILS).best.map((b) => b.k);
  return dayPlan({ now, start: settings.workStart, end: settings.workEnd, lunch: settings.lunch, appts, apptMin: settings.gcalMinutes || 60, calls: Math.max(0, (settings.callsPerDay || 0) - done), minPerCall: settings.minPerCall || 4, bestHours: best });
}
function gcalBlockLink(title, s, e, details) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${gStamp(new Date(s))}/${gStamp(new Date(e))}`, ctz: 'Europe/Berlin', details: details || '' });
  return `https://calendar.google.com/calendar/render?${q}`;
}
function planCard(a) {
  const d = new Date().getDay();
  if (d === 0 || d === 6) return '';
  const p = planBlocks(a);
  const icon = { calls: '📞', appt: '📅', lunch: '🍽️', admin: '✉️' };
  const label = (b) => b.kind === 'calls' ? `Anrufblock · ca. ${b.n} Anrufe${b.best ? ' · gute Erreichbarkeit' : ''}`
    : b.kind === 'appt' ? `Termin: ${nameLink(b.lead)}` : b.kind === 'lunch' ? 'Mittagspause' : 'E-Mails, Angebote &amp; Nacharbeit';
  const rows = p.blocks.map((b) => `<li class="plan-row ${b.kind}"><span class="plan-time">${fmtHM(b.s)}–${fmtHM(b.e)}</span><span class="plan-what">${icon[b.kind]} ${label(b)}</span>
    ${b.kind === 'calls' ? `<span class="row-actions"><a class="chip icon" href="${gcalBlockLink('📞 Anrufblock', b.s, b.e, `Ca. ${b.n} Anrufe – Anruf-Modus in Lead-Update starten`)}" target="_blank" rel="noopener" title="Block in Google Kalender eintragen">📅</a></span>` : ''}</li>`).join('');
  return `<section class="card plan">
    <div class="card-head"><h2>🗓️ Dein Tagesplan</h2>${p.blocks.some((b) => b.kind === 'calls') ? '<button class="btn small primary" data-callmode>📞 Anruf-Modus</button>' : ''}</div>
    ${p.blocks.length ? `<ul class="plan-list">${rows}</ul><p class="muted small">Noch ${p.need} Anrufe bis zum Tagesziel, ${p.planned} davon eingeplant. Arbeitszeit und Minuten pro Anruf änderst du in den Einstellungen.</p>`
      : `<p class="muted small">Feierabend für heute 🎉 Morgen geht es um ${esc(settings.workStart)} Uhr weiter.</p>`}
  </section>`;
}

/* ---------- Wochenplanung (montags oben, sonst über „Ziele“) ---------- */
let showWeek = false;
function weekCard(a) {
  const now = new Date();
  if (!(now.getDay() === 1 || showWeek || /[?&]week\b/.test(location.search))) return '';
  const days = weekPlan(a, settings.nfGaps, now);
  const offers = offerReminders(a.leads, window.__FIXTURE_HISTORY || HISTORY, DETAILS, settings.offerWait, settings.offerTalk);
  const fc = forecast(a.leads, settings.commission, learnWinRates(a.leads, DETAILS));
  const cols = days.map((d) => `<div class="wk-day ${sameDay(d.date, now) ? 'today' : ''}">
      <div class="wk-head">${d.date.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}</div>
      <div class="wk-n"><b>${d.appts.length}</b> Termine</div>
      ${d.appts.slice(0, 3).map((e) => `<div class="wk-item">${fmtHM(e.date)} ${nameLink(e.lead)}</div>`).join('')}${d.appts.length > 3 ? `<div class="wk-item muted">+ ${d.appts.length - 3} weitere</div>` : ''}
      <div class="wk-n"><b>${d.follows.length}</b> Wiedervorlagen</div>
      <div class="wk-n"><b>${d.nf}</b> Nachfass-Anrufe</div>
    </div>`).join('');
  return `<section class="card week">
    <div class="card-head"><h2>📆 Deine Woche</h2>${now.getDay() === 1 ? '' : '<button class="btn small ghost" data-week-close>Ausblenden</button>'}</div>
    <div class="mini-kpis">
      <div><b>${(settings.callsPerDay || 0) * 5}</b><span>Anrufe (Ziel)</span></div>
      <div><b>${a.weekSum.toTermin} / ${settings.apptsPerWeek}</b><span>Termine</span></div>
      <div><b>${a.weekSum.toMandat} / ${settings.mandatesPerWeek}</b><span>Mandate</span></div>
      <div><b>${offers.length}</b><span>Angebote nachhaken</span></div>
    </div>
    <div class="wk-grid">${cols}</div>
    ${fc.top.length ? `<p class="muted small">Diese Woche besonders wichtig: ${fc.top.slice(0, 4).map((t) => nameLink(t.lead)).join(', ')}</p>` : ''}
  </section>`;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-week-open]')) { showWeek = true; renderAll(); showTab('today'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else if (e.target.closest('[data-week-close]')) { showWeek = false; renderAll(); }
});

/* ---------- Zusatz-Karten im Tagesbericht ---------- */
function plusTodayCards(a) {
  const out = [];
  const age = DETAILS_TS ? Math.floor((Date.now() - DETAILS_TS) / 864e5) : null;
  if (!window.__FIXTURE && (age == null || age >= 7)) out.push(`<section class="card note-card">💾 ${age == null ? 'Noch kein Komplett-Backup gemacht.' : `Letztes Komplett-Backup ${daysAgoText(age)}.`} Einmal pro Woche sichert alle Notizen und verbessert Leitfaden, Prognose und Uhrzeiten. <button class="btn small" data-open-backup>Jetzt sichern</button></section>`);
  const due = a.leads.filter((l) => l.phone && !isPaused(l, settings, UNPAUSED) && nfOf(l)?.due && l.attempts > 0).sort((x, y) => (y.score ?? 0) - (x.score ?? 0));
  const waiting = a.leads.filter((l) => { const n = nfOf(l); return n && !n.due; }).length;
  out.push(`<section class="card">
    <div class="card-head"><h2>🔁 Heute wieder anrufen <span class="count">${due.length}</span></h2>${due.length ? '<button class="btn small" data-callmode>📞 Anruf-Modus</button>' : ''}</div>
    <p class="muted small">Nachfass-Plan: nach „nicht erreicht“ wieder anrufen nach ${esc(parseGaps(settings.nfGaps).join(' / '))} Tagen. ${waiting} Leads warten noch, sie tauchen am richtigen Tag automatisch hier und im Anruf-Modus auf.</p>
    <ul class="list">${due.slice(0, 6).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${l.attempts}× versucht · zuletzt ${esc(l.lastWhen || '')}</div></div><div class="row-actions">${telLink(l)}${actBtn(l)}</div></li>`).join('') || '<li class="empty">Heute ist niemand fällig.</li>'}</ul>
  </section>`);
  const offers = offerReminders(a.leads, window.__FIXTURE_HISTORY || HISTORY, DETAILS, settings.offerWait, settings.offerTalk);
  if (offers.length) out.push(`<section class="card">
    <h2>📄 Angebote nachhaken <span class="count">${offers.length}</span></h2>
    <ul class="list">${offers.slice(0, 6).map((o) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(o.lead)} ${badge(o.lead.status)}</div><div class="row-why">${esc(o.what)}</div></div><div class="row-actions">${telLink(o.lead)}${guideBtn(o.lead)}${draftBtn(o.lead)}</div></li>`).join('')}</ul>
  </section>`);
  const paused = a.leads.filter((l) => isPaused(l, settings, UNPAUSED)).sort((x, y) => (y.premium || 0) - (x.premium || 0));
  if (paused.length) out.push(`<section class="card">
    <h2>⏸ Pausiert <span class="count">${paused.length}</span></h2>
    <p class="muted small">Mindestens ${settings.pauseAfter}× nicht erreicht: ${settings.pauseDays} Tage Pause im Anruf-Modus. Jetzt lieber eine E-Mail schicken.</p>
    <ul class="list">${paused.slice(0, 5).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${l.attempts}× versucht · Pause noch ${Math.max(1, settings.pauseDays - l.lastDays)} Tage</div></div>
      <div class="row-actions">${l.email ? `<button class="chip" data-fup="${esc(l.key)}">✉️ Mail</button>` : ''}${waBtn(l)}<button class="chip" data-unpause="${esc(l.key)}" title="Pause beenden">▶</button></div></li>`).join('')}</ul>
  </section>`);
  return out.join('');
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-unpause]'); if (!b) return;
  UNPAUSED[b.dataset.unpause] = Date.now(); await store.set('unpaused', UNPAUSED); renderAll(); toast('Pause beendet');
});

/* ---------- Kunden & Chancen: Rückhol-Liste und Beitragserhöhungs-Aktion ---------- */
const INC_SOURCES = [
  ['PKV-Verband via buerger-geld.org (29.10.2026)', 'https://www.buerger-geld.org/news/krankenversicherung/pkv-beitragserhoehung-2027-plus-von-134-prozent-grosse-kluft-zwischen-anbietern/'],
  ['pkv-beitragsbrief.de (28.10.2026)', 'https://pkv-beitragsbrief.de/beitragserhoehungen/'],
  ['kvoptimal.de (2.12.2026)', 'https://kvoptimal.de/blog/beitragsanpassung/pkv-beitragserhoehung-2027/'],
];
function incCandidates(a, ins, scope) {
  return a.leads.filter((l) => l.email && (!ins || l.insurer === ins) && !['Falsche Nummer', 'Email falsche Nummer', 'Email NO'].includes(l.status)
    && (scope === 'all' ? true : scope === 'lost' ? WINBACK.includes(l.status) : scope === 'won' ? l.won : !l.closed && !l.lost))
    .sort((x, y) => (y.premium || 0) - (x.premium || 0));
}
function chancesPlus(a) {
  const wb = winbackLeads(a.leads, settings.winbackDays || 180, DISMISSED);
  const ins = pref.get('incIns', ''), scope = pref.get('incScope2', 'all');
  const insurers = countBy((l) => (l.email ? l.insurer : ''));
  const list = incCandidates(a, ins, scope);
  const week = Date.now() - 14 * 864e5;
  const custom = INCR ? Object.entries(INCR).map(([k, v]) => `${k} | ${v.pct}`).join('\n') : '';
  return `<div class="grid">
    <div class="col">
      <section class="card highlight">
        <h2>📈 Beitragserhöhungs-Aktion 2027</h2>
        <p class="muted small">Zum 1.1.2027 steigen die Beiträge für gut die Hälfte aller Privatversicherten, im Schnitt um 13,4 % (PKV-Verband). Wähle eine Gesellschaft: Jede Mail nennt, was über deren Erhöhung bekannt ist, rechnet die Mehrkosten vor und bietet die Tarifoptimierung nach § 204 VVG an.</p>
        <p class="small">${bookingUrl() ? `🔗 In jeder Mail steht dein persönlicher Buchungslink, damit sich der Kunde sofort selbst einträgt: <a href="${esc(bookingUrl())}" target="_blank" rel="noopener">${esc(decodeURIComponent(bookingUrl().replace(/^https?:\/\//, '')))}</a> <button type="button" class="linkish small" data-open-settings>anderen Link wählen</button>` : '<span class="muted">🔗 Dein Buchungslink wird beim nächsten Aktualisieren aus deinem CRM-Kalender gelesen und dann automatisch in jede Mail eingefügt.</span>'}</p>
        <div class="filters">
          <select id="inc-ins"><option value="">Alle Gesellschaften</option>${insurers.map(([v, n]) => `<option value="${esc(v)}" ${v === ins ? 'selected' : ''}>${esc(v)} (${n})</option>`).join('')}</select>
          <select id="inc-scope">${[['all', 'Alle mit E-Mail'], ['open', 'Offene Leads'], ['lost', 'Frühere Absagen'], ['won', 'Bestandskunden']].map(([v, t]) => `<option value="${v}" ${v === scope ? 'selected' : ''}>${t} (${incCandidates(a, ins, v).length})</option>`).join('')}</select>
        </div>
        ${ins ? `<div class="inc-info">${esc(increaseSentence({ insurer: ins }, INCR))}</div>` : ''}
        <p class="muted small">${list.length} Empfänger von ${a.leads.length} Leads. Nicht dabei: ${a.leads.filter((l) => !l.email).length} ohne E-Mail-Adresse im CRM und ${a.leads.filter((l) => l.email && ['Falsche Nummer', 'Email falsche Nummer', 'Email NO'].includes(l.status)).length} mit „falsche Nummer“ bzw. „Email NO“${scope === 'all' ? '' : ', dazu alle, die nicht zur gewählten Gruppe passen'}. Bereits angeschrieben (14 Tage): ${list.filter((l) => MAILED['inc|' + l.key] > week).length}</p>
        ${list.length ? `<div class="seq-start"><button type="button" class="btn primary" data-inc-seq>▶ Der Reihe nach abarbeiten <span class="count">${list.filter((l) => !(MAILED['inc|' + l.key] > week)).length} offen</span></button><span class="muted small">Mail öffnen, senden, „Weiter“ – bis alle angeschrieben sind.</span></div>` : ''}
        <ul class="list">${list.slice(0, 40).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)} ${MAILED['inc|' + l.key] > week ? '<span class="badge green">✓ angeschrieben</span>' : ''}</div><div class="row-meta">${leadMeta(l)}</div></div>
          <div class="row-actions"><button class="chip" data-inc="${esc(l.key)}">✉️ Mail</button>${telLink(l)}</div></li>`).join('') || '<li class="empty">Keine Leads mit E-Mail für diese Auswahl.</li>'}</ul>
        ${list.length > 40 ? `<p class="muted small">… und ${list.length - 40} weitere. Tipp: Gesellschaft auswählen.</p>` : ''}
        <details class="inc-edit"><summary>Werte je Gesellschaft anpassen (z. B. wenn die Schreiben da sind)</summary>
          <p class="muted small">Eine Zeile pro Gesellschaft, z. B. <code>AXA | 9,5 %</code>. Diese Werte ersetzen die recherchierten. Stand der Recherche: 5.12.2026. Quellen: ${INC_SOURCES.map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>`).join(', ')}.</p>
          <textarea id="inc-custom" rows="4" placeholder="AXA | 9,5 %">${esc(custom)}</textarea>
          <div class="row-actions"><button type="button" class="btn small" id="inc-save">Speichern</button></div>
        </details>
      </section>
    </div>
    <div class="col">
      <section class="card">
        <h2>♻️ Rückhol-Liste <span class="count">${wb.length}</span></h2>
        <p class="muted small">Frühere Absagen („Kein Interesse“, „Kein Abschluss“, „Nicht optimierbar“), letzter Kontakt vor mindestens ${settings.winbackDays} Tagen. Die Beitragserhöhung zum Januar ist ein guter Anlass.</p>
        <ul class="list">${wb.slice(0, 12).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${leadMeta(l)} · ${esc(l.lastWhen || '')}</div></div>
          <div class="row-actions">${telLink(l)}${l.email ? `<button class="chip" data-wb="${esc(l.key)}">✉️ Mail</button>` : ''}<button class="chip icon" data-wb-done="${esc(l.key)}" title="Erledigt – für ${settings.winbackDays} Tage ausblenden">✓</button></div></li>`).join('') || '<li class="empty">Gerade niemand zum Zurückholen.</li>'}</ul>
      </section>
    </div>
  </div>`;
}
function bindChancesPlus() {
  const ri = $('#inc-ins'), rs = $('#inc-scope');
  if (ri) ri.onchange = () => { pref.set('incIns', ri.value); renderChances(A); };
  if (rs) rs.onchange = () => { pref.set('incScope2', rs.value); renderChances(A); };
  const sv = $('#inc-save');
  if (sv) sv.onclick = async () => {
    const o = {};
    for (const ln of $('#inc-custom').value.split('\n')) { const [k, v] = ln.split('|').map((x) => (x || '').trim()); if (k && v) o[k] = { kind: 'custom', pct: /%/.test(v) ? v : v + ' %', n: parseFloat(v.replace(',', '.')) || null }; }
    INCR = Object.keys(o).length ? o : null; await store.set('increases', INCR); renderChances(A); toast('Werte gespeichert');
  };
}
const incTpl = (l, s) => { const t = TPL.email.increase; return withCalLink(t && (t.s || t.b) ? { subject: fillTpl(t.s, l, s), body: fillTpl(t.b, l, s) } : increaseDraft(l, s, INCR)); };
document.addEventListener('click', async (e) => {
  let b;
  if ((b = e.target.closest('[data-inc]'))) {
    const k = b.dataset.inc; openDraft(k, incTpl, 'inc');
    const m = () => { MAILED['inc|' + k] = Date.now(); store.set('mailed', MAILED); };
    $('#draft-mail').addEventListener('click', m); $('#draft-copy').addEventListener('click', m);
    // beim Schließen wieder abmelden, damit ein später geöffneter Entwurf nicht diesem Lead zugerechnet wird
    $('#draft').addEventListener('close', () => { $('#draft-mail').removeEventListener('click', m); $('#draft-copy').removeEventListener('click', m); if (MAILED['inc|' + k]) renderChances(A); }, { once: true });
  }
  else if ((b = e.target.closest('[data-wb]'))) { const f = tplOr('winback', winbackDraft); openDraft(b.dataset.wb, (l, s) => withCalLink(f(l, s)), 'winback'); }
  else if ((b = e.target.closest('[data-wb-done]'))) { DISMISSED['wb|' + b.dataset.wbDone] = Date.now(); await store.set('dismissed', DISMISSED); renderChances(A); }
});

/* ---------- Ziele: Provisions-Übersicht ---------- */
function goalsPlus(a) {
  const c = commissionByMonth(a.leads, DETAILS, window.__FIXTURE_HISTORY || HISTORY, settings.commission, 6);
  const fc = forecast(a.leads, settings.commission, learnWinRates(a.leads, DETAILS));
  const max = Math.max(1, ...c.months.map((m) => m.premium));
  return `<div class="grid"><div class="col">
    <section class="card">
      <div class="card-head"><h2>💶 Provisions-Übersicht</h2><button class="btn small ghost" data-week-open>📆 Wochenplan</button></div>
      ${settings.commission ? '' : '<p class="muted small">Trag in den <button class="linkish" data-open-settings>Einstellungen</button> deine Provision in Monatsbeiträgen ein, dann siehst du hier Euro-Beträge.</p>'}
      <div class="table-wrap"><table class="leads small-table"><thead><tr><th>Monat</th><th class="num">Abschlüsse</th><th class="num">Beitrag / Monat</th><th class="num">Provision</th><th></th></tr></thead>
      <tbody>${c.months.map((m) => `<tr><td>${esc(m.label)}</td><td class="num">${m.n}</td><td class="num">${m.premium ? eur(m.premium) : '–'}</td><td class="num"><b>${m.commission != null ? eur(m.commission) : '–'}</b></td><td><div class="mini-bar"><span style="width:${Math.round((m.premium / max) * 100)}%"></span></div></td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">Offene Pipeline: erwartete Provision ${fc.commission != null ? '<b>' + eur(fc.commission) + '</b>' : '–'} aus ${fc.expected.toFixed(1).replace('.', ',')} erwarteten Abschlüssen.${c.unknown ? ` Bei ${c.unknown} Abschlüssen ist das Datum unbekannt (nach einem Komplett-Backup genauer).` : ''}</p>
    </section></div></div>`;
}

/* ---------- Leitfaden: Ersparnis-Rechner, Checkliste, eigene Notizen, Zeitstrahl ---------- */
const CHECK_ITEMS = ['Vollmacht unterschrieben zurück', 'Aktuelle Police & letzte Beitragsmitteilung da', 'Gesundheitsfragen / Vorerkrankungen geklärt', 'Wunschleistungen & Selbstbeteiligung besprochen', 'Angebot erstellt und besprochen', 'Antrag unterschrieben', 'Neuer Versicherungsschein da', 'Rechnung versendet / Zahlung erhalten'];
function timeline(l) {
  const ev = [];
  const d = l.id ? DETAILS[l.id] : null;
  for (const x of (d && d.a) || []) {
    const ic = /^Status geändert/.test(x.t) ? '🔀' : /^Anrufversuch/.test(x.t) ? '📞' : /^Kommentar/.test(x.t) ? '💬' : /E-Mail|Mail/.test(x.t) ? '✉️' : /^Wiedervorlage/.test(x.t) ? '🔁' : '•';
    ev.push({ d: x.d, ic, t: x.t, by: x.by });
  }
  for (const n of MYNOTES[l.key] || []) ev.push({ d: n.d, ic: '📝', t: n.t, mine: true });
  if (!d) { // ohne Komplett-Backup: Statuswechsel aus den Tagesständen
    const h = window.__FIXTURE_HISTORY || HISTORY; let prev = null;
    for (const day of Object.keys(h).sort()) { const v = h[day].leads && h[day].leads[l.key]; if (v && prev && v[0] !== prev[0]) ev.push({ d: new Date(day).getTime(), ic: '🔀', t: `Status: ${prev[0]} → ${v[0]}` }); if (v) prev = v; }
  }
  return ev.sort((x, y) => y.d - x.d).slice(0, 40);
}
function guidePlus(l, asParts) {
  const d = l.id ? DETAILS[l.id] : null;
  const neu = d && d.f ? parseFloat(String(d.f['Neuer Monatsbeitrag (€)'] || '').replace(/\./g, '').replace(',', '.')) || '' : '';
  const ck = CHECKS[l.key] || {};
  const nDone = CHECK_ITEMS.filter((x) => ck[x]).length;
  const tl = timeline(l);
  const sav = `
      <h3>💶 Ersparnis-Rechner</h3>
      <div class="sv-grid">
        <label>Beitrag heute (€/Monat)<input id="sv-cur" type="number" min="0" step="any" value="${l.premium || ''}"></label>
        <label>Neuer Beitrag (€/Monat)<input id="sv-new" type="number" min="0" step="any" value="${neu}" placeholder="z. B. 520"></label>
        <label>Steigerung pro Jahr (%)<input id="sv-inc" type="number" min="0" step="0.5" value="5"></label>
      </div>
      <div id="sv-out" class="sv-out"></div>
`;
  const chk = `
      <h3>✅ Abschluss-Checkliste <span class="muted small">${nDone}/${CHECK_ITEMS.length}</span></h3>
      <div class="checklist">${CHECK_ITEMS.map((x) => `<label class="check"><input type="checkbox" data-chk="${esc(x)}" ${ck[x] ? 'checked' : ''}> ${esc(x)}${ck[x] ? ` <span class="muted small">${new Date(ck[x]).toLocaleDateString('de-DE')}</span>` : ''}</label>`).join('')}</div>
`;
  const notes = `
      <h3>🗒️ Notizen im CRM</h3>
      <div class="crm-notes" data-notes="${esc(l.key)}"></div>
      ${l.id ? `<div class="act-row"><input id="gn-text" placeholder="Neue Notiz fürs CRM …"><button type="button" class="btn icon-btn" data-dictate="gn-text" title="Einsprechen">🎤</button><button type="button" class="btn" id="gn-add">Ins CRM</button></div><div class="snips" data-snips="gn-text"></div>` : ''}
      <h3>📝 Meine Notizen <span class="muted small">(nur hier im Add-on)</span></h3>
      <div class="act-row"><input id="mn-text" placeholder="Eigene Notiz …"><button type="button" class="btn icon-btn" data-dictate="mn-text" title="Einsprechen">🎤</button><button type="button" class="btn" id="mn-add">Speichern</button></div>
      <div class="snips" data-snips="mn-text"></div>
      <h3>🕓 Verlauf</h3>
      <ul class="timeline">${tl.map((e) => `<li class="${e.mine ? 'mine' : ''}"><span class="tl-ic">${e.ic}</span><div><div class="tl-t">${esc(e.t)}</div><div class="muted small">${new Date(e.d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}${e.by ? ' · ' + esc(e.by) : ''}${e.mine ? ' · deine Notiz <button type="button" class="linkish" data-mn-del="' + e.d + '">löschen</button>' : ''}</div></div></li>`).join('') || '<li class="muted small">Noch kein Verlauf. Nach einem Komplett-Backup steht hier alles aus dem CRM.</li>'}</ul>
`;
  if (asParts) return { sav, chk, notes };
  return `<div class="guide-grid plus"><div>${sav}${chk}</div><div>${notes}</div></div>`;
}
function bindGuidePlus(l) {
  const calc = () => {
    const r = savingsCalc($('#sv-cur').value, $('#sv-new').value, $('#sv-inc').value, 10);
    $('#sv-out').innerHTML = !$('#sv-new').value ? '<span class="muted small">Neuen Beitrag eintragen, dann siehst du die Ersparnis.</span>'
      : r.month <= 0 ? '<span class="muted small">Der neue Beitrag ist nicht günstiger.</span>'
      : `<b>${eur(r.month)}</b> weniger im Monat (${r.pct} %) · <b>${eur(r.year)}</b> im Jahr · <b>${eur(r.total)}</b> in 10 Jahren*
         <div class="muted small">* bei ${String($('#sv-inc').value).replace('.', ',')} % Beitragssteigerung pro Jahr</div>
         <button type="button" class="chip" id="sv-copy">📋 Als Satz kopieren</button>`;
    const cp = $('#sv-copy');
    if (cp) cp.onclick = async () => { await copyText(`Mit dem neuen Tarif sparen Sie ${eur(r.month)} im Monat, also ${eur(r.year)} im Jahr. Über 10 Jahre gerechnet sind das rund ${eur(r.total)}.`); toast('Satz kopiert'); };
  };
  ['#sv-cur', '#sv-new', '#sv-inc'].forEach((s) => ($(s).oninput = calc)); calc();
  document.querySelectorAll('#guide-body [data-chk]').forEach((c) => (c.onchange = async () => {
    const ck = (CHECKS[l.key] ||= {});
    if (c.checked) ck[c.dataset.chk] = Date.now(); else delete ck[c.dataset.chk];
    await store.set('checklists', CHECKS); openGuide(l.key);
  }));
  showNotes(l, $('#guide-body [data-notes]'));
  if ($('#gn-add')) {
    $('#gn-add').onclick = () => saveCrmNote(l, $('#gn-text'), $('#guide-body [data-notes]'), $('#gn-add'));
    $('#gn-text').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#gn-add').click(); } };
  }
  $('#mn-add').onclick = async () => { await addMyNote(l.key, $('#mn-text').value); openGuide(l.key); toast('Notiz gespeichert (nur im Add-on)'); };
  $('#mn-text').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#mn-add').click(); } };
  document.querySelectorAll('#guide-body [data-mn-del]').forEach((b) => (b.onclick = async () => {
    MYNOTES[l.key] = (MYNOTES[l.key] || []).filter((n) => String(n.d) !== b.dataset.mnDel); await store.set('mynotes', MYNOTES); openGuide(l.key);
  }));
  renderSnips();
}

/* ---------- PIN-Sperre ---------- */
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function hashPin(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, key, 256));
}
let PIN = null, lockForgot = 0;
// Solange gesperrt ist, darf kein anderes Fenster (z. B. Leitfaden vor einem Termin) darüber aufgehen
const _showModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function () { if (this.id !== 'lock-dlg' && document.getElementById('lock-dlg')?.open) return; return _showModal.call(this); };
const ss = { get(k) { try { return Number(sessionStorage.getItem(k) || 0); } catch (e) { return 0; } }, set(k, v) { try { sessionStorage.setItem(k, String(v)); } catch (e) {} } };
function isLocked() { return $('#lock-dlg').open; }
function lockNow() {
  if (!PIN) return;
  document.querySelectorAll('dialog[open]').forEach((d) => { if (d.id !== 'lock-dlg') d.close(); });
  $('#lock-pin').value = ''; $('#lock-msg').textContent = 'Bitte PIN eingeben.'; lockForgot = 0; $('#lock-forgot').textContent = 'PIN vergessen?';
  if (!isLocked()) $('#lock-dlg').showModal();
  setTimeout(() => $('#lock-pin').focus(), 50);
}
async function lockInit() {
  PIN = await store.get('pin', null);
  $('#lock').hidden = !PIN;
  showPinState();
  if (!PIN || window.__FIXTURE) return;
  const last = ss.get('lu.active');
  if (!last || Date.now() - last > (settings.lockMin || 15) * 60000 || !ss.get('lu.unlocked')) lockNow();
}
$('#lock-dlg').addEventListener('cancel', (e) => e.preventDefault());
$('#lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = $('#lock-pin').value.trim();
  if (PIN && (await hashPin(p, PIN.salt)) === PIN.hash) { ss.set('lu.unlocked', 1); ss.set('lu.active', Date.now()); $('#lock-dlg').close(); }
  else { $('#lock-msg').textContent = 'Falsche PIN. Bitte noch einmal.'; $('#lock-pin').value = ''; await sleep(800); }
});
$('#lock-forgot').onclick = async () => {
  if (!lockForgot) { lockForgot = 1; $('#lock-forgot').textContent = 'Wirklich? Alle hier gespeicherten Daten löschen'; $('#lock-msg').textContent = 'Ohne PIN geht es nur mit einem Neustart: Verlauf, eigene Notizen, Checklisten und Backups in diesem Chrome werden gelöscht. Die Daten im CRM bleiben unverändert.'; return; }
  try { await chrome.storage.local.clear(); } catch (e) {}
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
  location.reload();
};
['pointerdown', 'keydown', 'scroll'].forEach((ev) => document.addEventListener(ev, () => { if (!isLocked()) ss.set('lu.active', Date.now()); }, { passive: true, capture: true }));
setInterval(() => { if (PIN && !isLocked() && Date.now() - ss.get('lu.active') > (settings.lockMin || 15) * 60000) lockNow(); }, 30000);
$('#lock').onclick = lockNow;
function showPinState() { const st = $('#pin-state'); if (!st) return; st.textContent = PIN ? 'PIN ist aktiv' : 'Keine PIN'; $('#pin-off').hidden = !PIN; $('#pin-set').textContent = PIN ? '🔒 PIN ändern' : '🔒 PIN festlegen'; }
$('#pin-set').onclick = () => { $('#pin-new').value = $('#pin-new2').value = ''; $('#pin-dlg').showModal(); };
$('#pin-cancel').onclick = () => $('#pin-dlg').close();
$('#pin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const a = $('#pin-new').value.trim(), b = $('#pin-new2').value.trim();
  if (!/^\d{4,12}$/.test(a)) { toast('Bitte 4 bis 12 Ziffern'); return; }
  if (a !== b) { toast('Die beiden PINs sind verschieden'); return; }
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  PIN = { salt, hash: await hashPin(a, salt) }; await store.set('pin', PIN);
  ss.set('lu.unlocked', 1); ss.set('lu.active', Date.now());
  $('#pin-dlg').close(); $('#lock').hidden = false; showPinState(); toast('PIN gespeichert');
});
$('#pin-off').onclick = async () => { PIN = null; await store.set('pin', null); $('#lock').hidden = true; showPinState(); toast('PIN entfernt'); };

/* ---------- Notizen aus dem CRM live laden (mit Zeitstempel) ---------- */
let NOTES = {}; // je Lead-ID: { ts, items }
const notesInflight = {};
let notesQueue = Promise.resolve();
async function fetchNotes(l, force) {
  if (!l || !l.id || window.__FIXTURE) return null;
  const c = NOTES[l.id];
  if (!force && c && Date.now() - c.ts < 10 * 60000) return c;
  if (notesInflight[l.id]) return notesInflight[l.id];
  // nacheinander laden, damit nicht viele CRM-Tabs gleichzeitig aufgehen
  const job = notesQueue.then(async () => {
    let tab;
    try {
      tab = await chrome.tabs.create({ url: `${CRM_LEADS}/${l.id}`, active: false });
      await waitForTab(tab.id);
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readLeadPageInPage, world: 'MAIN' });
      const r = res && res.result;
      if (!r || r.error) throw new Error((r && r.error) || 'Keine Antwort vom CRM');
      NOTES[l.id] = { ts: Date.now(), items: r.items.sort((a, b) => b.d - a.d) };
      store.set('notesCache', NOTES);
      // Kundendaten und Automatisierungen gleich mitnehmen
      LIVE[l.id] = { ts: Date.now(), lead: r.lead || (LIVE[l.id] && LIVE[l.id].lead) || null, auto: r.auto || null };
      if (r.auto && r.auto.campaigns && r.auto.campaigns.length) { CRMX.campaigns = r.auto.campaigns; store.set('crmExtras', CRMX); }
      if (r.lead) { const lead = A && A.leads.find((x) => x.id === l.id); if (lead) { lead.hot = !!r.lead.is_hot_lead; } }
      try { paintCrm(l); } catch (e) {}
      return NOTES[l.id];
    } finally { if (tab) chrome.tabs.remove(tab.id).catch(() => {}); delete notesInflight[l.id]; }
  });
  notesQueue = job.catch(() => {});
  notesInflight[l.id] = job;
  return job;
}
function notesFallback(l) { // ohne Live-Zugriff: Kommentare aus dem Komplett-Backup
  const d = l.id ? DETAILS[l.id] : null;
  return ((d && d.a) || []).filter((x) => /^Kommentar/.test(x.t)).map((x) => ({ d: x.d, by: x.by || '', t: x.t.replace(/^Kommentar hinzugefügt:\s*/, '').replace(/^"|"$/g, '') }));
}
function notesHtml(items, l, state) {
  const mine = (MYNOTES[l.key] || []).map((n) => ({ d: n.d, by: 'Du (nur Add-on)', t: n.t, mine: true }));
  const all = [...items, ...mine].sort((a, b) => b.d - a.d);
  const fmt = (d) => new Date(d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<div class="cn-head"><b>🗒️ Notizen (${items.length})</b><span class="muted small">${state}</span>${l.id ? `<button type="button" class="linkish small" data-notes-reload="${esc(l.key)}">neu laden</button>` : ''}</div>
    <ul class="cn-list">${all.map((n) => `<li class="${n.mine ? 'mine' : ''}"><div class="cn-meta">${fmt(n.d)} · ${esc(n.by)}${n.tag ? ' · ' + esc(n.tag) : ''}</div><div class="cn-t">${esc(n.t)}</div></li>`).join('') || '<li class="muted small">Noch keine Notizen.</li>'}</ul>`;
}
async function showNotes(l, el) {
  if (!el || !l) return;
  el.dataset.notes = l.key;
  const c = l.id && NOTES[l.id];
  const fb = notesFallback(l);
  el.innerHTML = notesHtml(c ? c.items : fb, l, c ? `geladen ${new Date(c.ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : l.id && !window.__FIXTURE ? '⏳ wird aus dem CRM geladen …' : fb.length ? 'aus dem Komplett-Backup' : '');
  if (!l.id || window.__FIXTURE || (c && Date.now() - c.ts < 10 * 60000)) return;
  try {
    const r = await fetchNotes(l);
    if (el.isConnected && el.dataset.notes === l.key) el.innerHTML = notesHtml(r.items, l, 'gerade aus dem CRM geladen');
  } catch (e) {
    if (el.isConnected && el.dataset.notes === l.key) el.innerHTML = notesHtml(fb, l, `⚠️ ${esc(e.message || e)}${fb.length ? ' – Stand Komplett-Backup' : ''}`);
  }
}
function noteAdded(l, t) {
  if (!l.id || !t) return;
  const c = NOTES[l.id] || { ts: Date.now(), items: [] };
  c.items.unshift({ d: Date.now(), by: settings.sender || 'Du', t: String(t).trim() });
  NOTES[l.id] = c; store.set('notesCache', NOTES);
}
async function saveCrmNote(l, input, el, btn) {
  const t = (input.value || '').trim();
  if (!t) { toast('Bitte zuerst eine Notiz eingeben'); return; }
  btn.disabled = true; const old = btn.textContent; btn.textContent = '⏳';
  try {
    const r = await crmRun(l, 'comment', { comment: t });
    if (!r.ok) throw new Error(r.msg);
    noteAdded(l, t); input.value = ''; showNotes(l, el); toast('✓ Notiz im CRM gespeichert');
  } catch (e) { toast('Notiz nicht gespeichert: ' + (e.message || e) + ' – bitte im CRM prüfen.'); }
  finally { btn.disabled = false; btn.textContent = old; }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-notes-reload]');
  if (b) { const l = leadByKey(b.dataset.notesReload); const el = b.closest('.crm-notes'); if (l && l.id) { delete NOTES[l.id]; showNotes(l, el); } return; }
  if (e.target.closest('#call-note-save')) { const l = CQ[CI]; if (l && l.id) saveCrmNote(l, $('#call-note'), $('#call-body [data-notes]'), e.target.closest('#call-note-save')); }
});
store.get('notesCache', {}).then((c) => { NOTES = c || {}; });

$('#reload').addEventListener('click', run);
run();

/* ---------- Rückgängig (nur Status – das CRM erlaubt kein Löschen von Anrufversuchen oder Notizen) ---------- */
const UNDO_MS = 3 * 60000;
let UNDO = null, undoBusy = false;
const undoActive = () => UNDO && Date.now() - UNDO.at < UNDO_MS && !undoBusy;
function setUndo(l, prev, next) {
  if (!l.id || !prev || !next || prev === next) return;
  UNDO = { key: l.key, id: l.id, name: l.name, prev, next, at: Date.now() };
  renderUndo(); setTimeout(renderUndo, UNDO_MS + 500);
}
function renderUndo() {
  const html = undoActive() ? `<button type="button" class="chip undo" data-undo title="Setzt nur den Status zurück. Anrufversuch und Notiz bleiben im CRM stehen.">↩ Rückgängig: ${esc(UNDO.name)} wieder auf „${esc(UNDO.prev)}“</button>` : '';
  document.querySelectorAll('.undo-slot').forEach((el) => (el.innerHTML = html));
}
async function doUndo() {
  if (!undoActive()) return;
  const u = UNDO; undoBusy = true; renderUndo();
  try {
    const l = leadByKey(u.key) || { id: u.id, key: u.key, name: u.name };
    const r = await crmRun(l, 'status', { status: u.prev });
    if (r.needsUser) { toast(r.msg); return; }
    if (!r.ok) throw new Error(r.msg);
    l.status = r.status || u.prev; if (l.attempts != null) l.score = scoreLead(l);
    UNDO = null; renderAll();
    toast(`↩ ${u.name}: Status wieder „${u.prev}“. Anrufversuch und Notiz bleiben im CRM.`);
  } catch (e) { toast('Rückgängig hat nicht geklappt: ' + (e.message || e) + ' – bitte im CRM prüfen.'); }
  finally { undoBusy = false; renderUndo(); }
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-undo]')) doUndo(); });
