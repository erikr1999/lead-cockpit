/* Lead-Cockpit 2.0
 * Reiter je Anwendung mit eigenem Hauptmenü, Verbindungen (CRM + E-Mail), Pipeline, Lead-Akte, Termine,
 * Vorlagen-Seite, Wochenrückblick, Hinweise, Assistent, Synchronisation, Seitenleiste.
 * Liegt über report.js und nutzt dessen Funktionen; die bisherigen Ansichten bleiben erhalten. */

const SIDEPANEL = /[?&]side\b/.test(location.search);
const V2 = { app: pref.get('v2app', 'lead'), item: pref.get('v2item', {}), pipeF: '', conns: [], boxes: [], replies: {}, seq: {}, dates: {}, refs: {}, mailLog: {}, hidden: pref.get('v2hidden', []) };
const v2esc = esc;
const LEAD_OPEN = (l) => l && !l.closed && !l.lost;

/* ====================== Speicher ====================== */
async function v2Load() {
  V2.conns = await store.get('connections', []);
  V2.boxes = await store.get('mailboxes', []);
  V2.replies = await store.get('replies', {});
  V2.seq = await store.get('seqState', {});
  V2.dates = await store.get('leadDates', {});
  V2.refs = await store.get('referrals', {});
  V2.mailLog = await store.get('mailLog', {});
  V2.dupHidden = await store.get('dupHidden', {});
  if (!V2.conns.length) V2.conns = [{ id: 'pkv', type: 'site', name: 'PKV-CRM', url: CRM_ORIGIN, user: '', active: true }];
}
const v2Save = (k, v) => store.set(k, v);
V2.dupHidden = {};
const _withoutArchived = withoutArchived;
withoutArchived = function (data) {
  const d = _withoutArchived(data);
  if (!d || !d.ids || !Object.keys(V2.dupHidden).length) return d;
  const keep = d.ids.map((id) => !(id && V2.dupHidden[id]));
  const pick = (arr) => (arr ? arr.filter((_, i) => keep[i]) : arr);
  return { ...d, cards: pick(d.cards), ids: pick(d.ids), raws: pick(d.raws), total: d.total ? d.total - keep.filter((k) => !k).length : d.total };
};
const activeConn = () => V2.conns.find((c) => c.active) || V2.conns[0];
const activeBox = () => V2.boxes.find((b) => b.active) || null;

/* ====================== Anwendungen und Hauptmenüs ====================== */
const nOr = (f) => { try { const v = f(); return v || ''; } catch (e) { return ''; } };
const APPS = [
  { id: 'lead', label: '📊 Lead-Update', badge: () => A?.overdue?.length || 0, menu: () => [
    ['Heute', [
      { t: '🎯 Heute zuerst', go: ['today', '🎯 Heute zuerst'], n: () => A?.prio?.length },
      { t: '📞 Anruf-Modus', fn: () => openCallMode() },
      { t: '💬 Antworten', go: ['today', '💬 Neue Antworten'], n: () => replyList().length, red: true, hide: () => !replyList().length },
      { t: '🔁 Nachfass-Folgen', go: ['today', '🔁 Nachfass-Folgen heute'], n: () => seqDue().length, hide: () => !seqDue().length },
      { t: '🔁 Wiedervorlagen', go: ['today', '🔁 Wiedervorlagen'], n: () => (myFollowups() || []).filter((x) => x.date < new Date()).length, red: true },
      { t: '🔥 Hot Leads', go: ['today', '🔥 Hot Leads'], n: () => A?.leads?.filter((l) => l.hot && LEAD_OPEN(l)).length },
      { t: '🧹 Aufräumen', go: ['today', '🧹 Aufräumen'] },
    ]],
    ['Leads', [
      { t: '📋 Alle Leads', go: ['leads'], n: () => A?.leads?.length },
      { t: '💶 Kunden & Chancen', go: ['chances'] },
      { t: '🎂 Geburtstage', go: ['today', '🎂 Geburtstage'] },
      { t: '👯 Dubletten', go: ['chances', '👯 Dubletten'], n: () => { try { return findDuplicates(A.rawLeads || []).length; } catch (e) { return ''; } } },
      { t: '🤝 Empfehlungen', go: ['today', '🤝 Empfehlung'] },
    ]],
    ['Daten', [
      { t: '⬇️ Backup (CSV)', fn: () => $('#backup').click() },
      { t: '🩺 Verbindung prüfen', fn: () => v2Check() },
    ]],
  ] },
  { id: 'pipe', label: '🗂️ Pipeline', menu: () => [
    ['Ansicht', [
      { t: '🗂️ Board', go: ['pipe'], f: '' },
      { t: '🔮 Prognose', go: ['chances', '🔮 Abschluss-Prognose'] },
    ]],
    ['Filter', [
      { t: '🔥 Nur Hot Leads', go: ['pipe'], f: 'hot', n: () => pipeCount('hot') },
      { t: '⏰ Länger nicht bewegt', go: ['pipe'], f: 'stale', n: () => pipeCount('stale') },
      { t: '❓ Fehlende Daten', go: ['pipe'], f: 'missing', n: () => pipeCount('missing') },
      { t: '👯 Dubletten', go: ['pipe'], f: 'dup', n: () => pipeCount('dup') },
    ]],
    ['Empfehlungen', [
      { t: '🤝 Empfohlen von', go: ['pipe'], f: 'ref', n: () => Object.values(V2.refs).filter((r) => r.by).length },
      { t: '🎁 Dankeschön offen', go: ['pipe'], f: 'thanks', n: () => Object.values(V2.refs).filter((r) => r.by && !r.thanked).length },
    ]],
  ] },
  { id: 'aktion', label: '✉️ Aktion 2027', menu: () => [
    ['Kampagne', [
      { t: '▶️ Schritt für Schritt', fn: () => { v2ShowView('aktion'); setTimeout(() => $('[data-inc-seq]')?.click(), 50); } },
      { t: '👥 Empfänger', go: ['aktion', '📈 Beitragserhöhungs-Aktion'] },
      { t: '♻️ Rückhol-Liste', go: ['aktion', '♻️ Rückhol-Liste'] },
    ]],
    ['Einstellungen', [
      { t: '✏️ Mail-Vorlage', fn: () => openTemplates('e:increase') },
      { t: '✏️ Rückhol-Vorlage', fn: () => openTemplates('e:winback') },
      { t: '🔗 Buchungslink', fn: () => { openSettings(); setTimeout(() => $('[name="bookingDefault"]')?.scrollIntoView({ block: 'center' }), 100); } },
    ]],
  ] },
  { id: 'tpl', label: '📝 Vorlagen', menu: () => [
    ['Vorlagen', [
      { t: '📚 Alle', go: ['tpl'], f: '', n: () => tplItems().length },
      { t: '⭐ Favoriten', go: ['tpl'], f: 'fav', n: () => Object.keys(tplFav()).filter((k) => tplFav()[k]).length },
      { t: '✉️ E-Mail', go: ['tpl'], f: 'email' },
      { t: '💬 WhatsApp', go: ['tpl'], f: 'wa' },
      { t: '🧩 Eigene', go: ['tpl'], f: 'own', n: () => tplCustom().length },
    ]],
    ['Verwalten', [
      { t: '＋ Neue Vorlage', fn: () => v2NewTpl() },
      { t: '📞 Einwände', fn: () => { openTemplates(); const d = $('#tpl-dlg details'); if (d) { d.open = true; setTimeout(() => d.scrollIntoView({ block: 'center' }), 80); } } },
      { t: '⬆️ Export', fn: () => { openTemplates(); $('#tpl-export').click(); } },
      { t: '⬇️ Import', fn: () => { openTemplates(); $('#tpl-import').click(); } },
    ]],
  ] },
  { id: 'term', label: '📅 Termine', badge: () => (A?.upcoming || []).filter((e) => sameDay(e.date, new Date())).length, menu: () => [
    ['Kalender', [
      { t: '📅 Heute & morgen', go: ['termine', '📅 Heute & morgen'] },
      { t: '🕳️ Freie Zeiten', go: ['termine', '🕳️ Freie Zeiten'] },
      { t: '⏳ Fristen & Geburtstage', go: ['termine', '⏳ Fristen'] },
      { t: '🔁 Wiedervorlagen', go: ['termine', '🔁 Wiedervorlagen'] },
    ]],
    ['Planen', [
      { t: '🗓️ Tagesplan', go: ['today', '🗓️ Dein Tagesplan'] },
      { t: '📆 Woche', go: ['today', '📆 Deine Woche'] },
      { t: '🔗 Google Kalender', fn: () => { openSettings(); setTimeout(() => $('.gcal-box')?.scrollIntoView({ block: 'center' }), 100); } },
    ]],
  ] },
  { id: 'ausw', label: '📈 Auswertung', menu: () => [
    ['Zahlen', [
      { t: '📊 Überblick', go: ['goals'] },
      { t: '📰 Wochenrückblick', go: ['goals', '📰 Wochenrückblick'] },
      { t: '🏁 Ziele', go: ['goals', '🏁 Ziele'] },
      { t: '⏰ Beste Anrufzeit', go: ['goals', '⏰ Beste Anrufzeit'] },
    ]],
    ['Geld', [
      { t: '💶 Provision', go: ['goals', '💶 Provisions-Übersicht'] },
      { t: '💶 Lead-ROI', go: ['goals', '💶 Lead-ROI'] },
      { t: '🗓️ Monats-PDF', go: ['goals', '🗓️ Monatsrückblick'] },
    ]],
  ] },
];
const appById = (id) => APPS.find((a) => a.id === id) || APPS[0];

/* ====================== Grundgerüst ====================== */
function v2Shell() {
  document.body.classList.add('v2'); if (SIDEPANEL) document.body.classList.add('v2-sidepanel');
  const top = document.createElement('div'); top.className = 'v2-top'; top.id = 'v2-top';
  top.innerHTML = `<div class="v2-brand"><img src="icons/icon48.png" alt=""><span>Lead-Cockpit</span></div>
    <nav class="v2-apps" id="v2-apps"></nav>
    <button type="button" class="v2-app" id="v2-apps-edit" title="Reiter ein- und ausblenden">＋</button>
    <div class="v2-sp"></div>
    <div id="v2-search-slot"></div>
    <button type="button" class="v2-ic v2-reload-top" id="v2-reload-top" title="Aktualisieren">↻</button>
    <button type="button" class="v2-ic" id="v2-bell" title="Hinweise">🔔<span class="n" hidden></span></button>
    <button type="button" class="v2-ic" id="v2-mail" title="E-Mail-Postfächer">✉️<span class="ok"></span></button>
    <button type="button" class="v2-ic" id="v2-sidepanel-btn" title="Als Seitenleiste neben dem CRM öffnen">◧</button>
    <button type="button" class="v2-ic" id="v2-settings" title="Einstellungen">⚙️</button>
    <button type="button" class="v2-crm" id="v2-crm" title="CRM-Verbindungen und Accounts"></button>`;
  document.body.prepend(top);
  const shell = document.createElement('div'); shell.className = 'v2-shell';
  shell.innerHTML = '<aside class="v2-side" id="v2-side"></aside><div class="v2-main" id="v2-main"></div>';
  top.after(shell);
  const main = $('main.wrap'); $('#v2-main').appendChild(main);
  // Suche, Aktualisieren, Sperre, Hell/Dunkel übernehmen (behalten ihre Funktion)
  $('#v2-search-slot').appendChild($('#qsearch'));
  for (const id of ['aktion', 'pipe', 'tpl', 'termine']) if (!$('#view-' + id)) { const d = document.createElement('div'); d.id = 'view-' + id; d.className = 'view'; d.hidden = true; main.appendChild(d); }
  $('#v2-settings').onclick = openSettings;
  $('#v2-reload-top').onclick = () => $('#reload').click();
  $('#v2-crm').onclick = (e) => { e.stopPropagation(); v2Pop('crm'); };
  $('#v2-mail').onclick = (e) => { e.stopPropagation(); v2Pop('mail'); };
  $('#v2-bell').onclick = (e) => { e.stopPropagation(); v2Pop('bell'); };
  $('#v2-apps-edit').onclick = (e) => { e.stopPropagation(); v2Pop('apps'); };
  $('#v2-sidepanel-btn').onclick = async () => {
    try { const w = await chrome.windows.getCurrent(); await chrome.sidePanel.open({ windowId: w.id }); toast('Seitenleiste geöffnet: rechts neben jeder Seite, auch im CRM.'); }
    catch (e) { toast('Seitenleiste geht erst ab Chrome 116.'); }
  };
  document.addEventListener('click', (e) => { if (!e.target.closest('.v2-pop')) v2PopClose(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { v2PopClose(); v2DrawerClose(); } });
}

function v2RenderTop() {
  const apps = APPS.filter((a) => !V2.hidden.includes(a.id));
  $('#v2-apps').innerHTML = apps.map((a) => { const n = a.badge ? nOr(a.badge) : ''; return `<button type="button" class="v2-app ${a.id === V2.app ? 'on' : ''}" data-v2-app="${a.id}">${a.label}${n ? `<span class="n">${n}</span>` : ''}</button>`; }).join('');
  $('#v2-apps').querySelectorAll('[data-v2-app]').forEach((b) => (b.onclick = () => v2Go(b.dataset.v2App)));
  const c = activeConn();
  const meNm = (A && A.me && A.me.name) || c.user || '';
  $('#v2-crm').innerHTML = `${provAv(c.type === 'site' && isPkv(c) ? 'pkv' : c.type)}<span class="t"><b>${v2esc(c.name)}</b><span>${v2esc(meNm || 'nicht angemeldet')}</span></span><span class="dot ${A ? 'on' : ''}"></span><span style="color:var(--faint)">▾</span>`;
  const box = activeBox();
  $('#v2-mail .ok').classList.toggle('on', !!box);
  $('#v2-mail').title = box ? `E-Mail: ${box.email}` : 'E-Mail-Postfach verbinden';
  const nb = bellItems().length; const bn = $('#v2-bell .n'); bn.hidden = !nb; bn.textContent = nb;
}

function v2RenderSide() {
  const app = appById(V2.app);
  const cur = V2.item[V2.app] ?? 0;
  let i = 0;
  const groups = app.menu().map(([g, items]) => `<h6>${v2esc(g)}</h6>` + items.map((it) => {
    const idx = i++; if (it.hide && nOr(it.hide)) return '';
    if (A && it.go && it.go[1] && !hasHeading(it.go[0], it.go[1])) return ''; // nichts da: Menüpunkt ausblenden
    const n = it.n ? nOr(it.n) : '';
    return `<button type="button" class="v2-si ${idx === cur && !it.fn ? 'on' : ''}" data-v2-i="${idx}"><span>${v2esc(it.t)}</span>${n !== '' && n !== 0 ? `<i class="${it.red && n ? 'red' : ''}">${n}</i>` : ''}</button>`;
  }).join('')).join('');
  $('#v2-side').innerHTML = groups + `<div class="v2-side-foot"><button type="button" class="btn primary small" id="v2-reload">↻ Aktualisieren</button><div style="display:flex;gap:6px"><button type="button" class="btn ghost small" id="v2-theme" title="Hell / Dunkel">🌓</button><button type="button" class="btn ghost small" id="v2-lock" title="Jetzt sperren" ${PIN ? '' : 'hidden'}>🔒</button><button type="button" class="btn ghost small" id="v2-wiz" title="Einrichtungsassistent">🧭</button></div><div class="small muted">Version ${v2esc(chrome.runtime?.getManifest?.().version || '')}</div></div>`;
  $('#v2-side').querySelectorAll('[data-v2-i]').forEach((b) => (b.onclick = () => v2Item(Number(b.dataset.v2I))));
  $('#v2-reload').onclick = () => $('#reload').click();
  $('#v2-theme').onclick = () => $('#theme').click();
  $('#v2-lock').onclick = () => $('#lock').click();
  $('#v2-wiz').onclick = () => v2Wizard(0);
}
function hasHeading(view, heading) {
  const v = $('#view-' + view); if (!v) return false;
  const strip = (t) => t.replace(/^[^A-Za-zÄÖÜäöü0-9]+/, '').trim();
  return [...v.querySelectorAll('h2')].some((x) => strip(x.textContent).startsWith(strip(heading)));
}
const flatItems = (app) => app.menu().flatMap(([, items]) => items);

function v2Go(appId) {
  V2.app = appId; pref.set('v2app', appId);
  const items = flatItems(appById(appId));
  let idx = V2.item[appId] ?? 0; if (!items[idx] || items[idx].fn) idx = items.findIndex((x) => x.go);
  v2Item(idx, true);
}
function v2Item(idx, quiet) {
  const it = flatItems(appById(V2.app))[idx]; if (!it) return;
  if (it.fn) { it.fn(); return; }
  V2.item[V2.app] = idx; pref.set('v2item', V2.item);
  if ('f' in it) V2.pipeF = it.f;
  v2RenderTop(); v2RenderSide();
  const [view, h] = it.go;
  if (view === 'pipe') renderPipe(); if (view === 'tpl') renderTplView(it.f || '');
  v2ShowView(view, quiet && !h ? null : h);
  if (!h) window.scrollTo({ top: 0 });
}
function v2ShowView(view, heading) {
  if (!A) return;
  showTab(view);
  if (!heading) return;
  const v = $('#view-' + view);
  const strip = (t) => t.replace(/^[^A-Za-zÄÖÜäöü0-9]+/, '').trim();
  const h2 = [...v.querySelectorAll('h2')].find((x) => strip(x.textContent).startsWith(strip(heading)));
  if (!h2) { toast('Dazu gibt es gerade nichts.'); return; }
  const det = h2.closest('details'); if (det) det.open = true;
  const card = h2.closest('section, .card') || h2;
  setTimeout(() => { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); card.classList.remove('v2-flash'); void card.offsetWidth; card.classList.add('v2-flash'); }, 30);
}

/* ====================== Aufklapp-Fenster ====================== */
const PROV = {
  pkv: ['#0b1220', 'PK', 'Eigene Webseite'], trello: ['#0079bf', 'T', 'Trello'], hubspot: ['#ff7a59', 'H', 'HubSpot'], salesforce: ['#00a1e0', 'SF', 'Salesforce'],
  pipedrive: ['#2c5cc5', 'PD', 'Pipedrive'], monday: ['#e2445c', 'M', 'monday'], zoho: ['#7d3c98', 'Z', 'Zoho CRM'], site: ['#64748b', '{ }', 'Andere Webseite'],
  gmail: ['#ea4335', 'G', 'Gmail'], outlook: ['#0078d4', 'O', 'Outlook'], strato: ['#f60', 'S', 'Strato'],
};
const PROV_URL = { trello: 'https://trello.com', hubspot: 'https://app.hubspot.com', salesforce: 'https://login.salesforce.com', pipedrive: 'https://app.pipedrive.com', monday: 'https://monday.com', zoho: 'https://crm.zoho.eu' };
const provAv = (t) => { const p = PROV[t] || PROV.site; return `<span class="av" style="background:${p[0]}">${p[1]}</span>`; };
const isPkv = (c) => /pkv-crm\.foxwebpages\.com/.test(c.url || '');

function v2PopClose() { document.querySelectorAll('.v2-pop').forEach((p) => p.remove()); document.querySelectorAll('[aria-expanded="true"]').forEach((b) => b.closest('.v2-top') && b.setAttribute('aria-expanded', 'false')); }
function v2Pop(kind) {
  const open = $('.v2-pop')?.dataset.kind === kind; v2PopClose(); if (open) return;
  const p = document.createElement('div'); p.className = 'v2-pop'; p.dataset.kind = kind;
  const btn = { crm: '#v2-crm', mail: '#v2-mail', bell: '#v2-bell', apps: '#v2-apps-edit' }[kind];
  const r = $(btn).getBoundingClientRect();
  p.style.right = Math.max(8, innerWidth - r.right) + 'px';
  if (kind === 'apps') { p.style.right = 'auto'; p.style.left = Math.max(8, r.left - 40) + 'px'; p.style.width = '300px'; }
  $(btn).setAttribute('aria-expanded', 'true');
  p.innerHTML = kind === 'crm' ? popCrm() : kind === 'mail' ? popMail() : kind === 'bell' ? popBell() : popApps();
  document.body.appendChild(p);
  p.addEventListener('click', (e) => e.stopPropagation());
  bindPop(p, kind);
}

function popCrm() {
  const c = activeConn();
  const others = V2.conns.filter((x) => x !== c);
  const row = (x, on) => `<div class="v2-conn ${on ? 'on' : ''}">${provAv(isPkv(x) ? 'pkv' : x.type)}<div class="t"><b>${v2esc(x.name)}</b><span>${v2esc([x.user, on ? (A ? 'angemeldet, Daten werden gelesen' : 'nicht angemeldet') : isPkv(x) ? 'gespeicherter Account' : 'Schnellzugang'].filter(Boolean).join(' · '))}</span></div>
    <div class="acts">${on ? '<span style="color:var(--primary);font-weight:800">✓</span>' : isPkv(x) ? `<button class="btn small ghost" data-c-switch="${x.id}">Wechseln</button>` : ''}<button class="btn small ghost" data-c-open="${x.id}">Öffnen</button>${on ? '' : `<button class="btn small ghost" data-c-del="${x.id}" title="Entfernen">🗑</button>`}</div></div>`;
  return `<h4>Meine Verbindungen <button class="btn small primary" data-c-add>＋ Verbinden</button></h4>
    <h6>Aktiv</h6>${row(c, true)}
    ${others.length ? `<h6>Weitere Accounts</h6>${others.map((x) => row(x, false)).join('')}` : ''}
    <h6>Verfügbar</h6><div class="v2-provs">${['trello', 'hubspot', 'salesforce', 'pipedrive', 'monday', 'zoho', 'site'].map((t) => `<button data-c-add="${t}" title="${PROV[t][2]} verbinden">${provAv(t)}</button>`).join('')}</div>
    <div class="v2-row" style="margin-top:10px;border-top:1px solid var(--line)"><div class="t"><b>🩺 Verbindung prüfen</b><span>Liest das CRM einmal testweise (nur lesen)</span></div><button class="btn small" data-c-check>Prüfen</button></div>
    <div class="foot">🔒 Passwörter speichert das Add-on nie. Es nutzt deine Anmeldung im Browser. Zum Wechseln meldest du dich im CRM mit dem anderen Account an, das Add-on erkennt ihn dann automatisch.</div>`;
}
function popMail() {
  const box = activeBox();
  const today = new Date().toDateString();
  const sent = Object.values(V2.mailLog).flat().filter((m) => new Date(m.ts).toDateString() === today).length;
  const rep = replyList().length;
  const row = (b) => { const p = MAIL_PROV[b.type]; return `<div class="v2-conn ${b === box ? 'on' : ''}">${provAv(b.type)}<div class="t"><b>${v2esc(p.name)} · ${v2esc(b.email || '')}</b><span>${b === box ? 'Absender · Antworten werden erkannt' : 'gespeichert'}</span></div><div class="acts">${b === box ? '<span style="color:var(--primary);font-weight:800">✓</span>' : `<button class="btn small ghost" data-m-use="${b.id}">Wechseln</button>`}<button class="btn small ghost" data-m-del="${b.id}" title="Trennen">🗑</button></div></div>`; };
  return `<h4>E-Mail-Postfächer <button class="btn small primary" data-m-add>＋ Postfach</button></h4>
    ${V2.boxes.length ? `<h6>Absender</h6>${V2.boxes.map(row).join('')}` : '<p class="muted small" style="margin:8px 6px">Noch kein Postfach verbunden. Bis dahin öffnen sich Mails wie gewohnt in deinem Mailprogramm.</p>'}
    <h6>Verfügbar</h6><div class="v2-provs">${['gmail', 'outlook', 'strato'].map((t) => `<button data-m-add="${t}" title="${MAIL_PROV[t].name}">${provAv(t)}</button>`).join('')}</div>
    ${box ? `<h6>Heute</h6><div style="display:flex;gap:6px;padding:0 6px"><span class="v2-tag g">${sent} gesendet</span><span class="v2-tag">${rep} Antworten</span></div>
    <div style="padding:8px 6px 0"><button class="btn small" data-m-scan>Jetzt nach Antworten suchen</button></div>` : ''}
    <div class="foot">🔒 Gmail und Outlook über die offizielle Anmeldung, ohne Passwort im Add-on. Strato über deinen eigenen Vermittler.</div>`;
}
function popApps() {
  return `<h4>Reiter</h4><p class="small muted" style="margin:0 6px 8px">Welche Anwendungen oben stehen sollen.</p>${APPS.map((a) => `<label class="v2-row" style="padding:7px 6px;cursor:pointer"><input type="checkbox" data-app-vis="${a.id}" ${V2.hidden.includes(a.id) ? '' : 'checked'} ${a.id === 'lead' ? 'disabled' : ''}><span class="t">${v2esc(a.label)}</span></label>`).join('')}`;
}

/* ---------- Hinweise (Glocke) ---------- */
function bellItems() {
  if (!A) return [];
  const out = [];
  for (const r of replyList()) out.push({ ic: '💬', t: `Antwort von ${r.lead.name}`, s: r.subject || r.snippet, key: r.lead.key, ts: r.ts });
  for (const e of (A.overdue || []).slice(0, 8)) out.push({ ic: '⏰', t: `${e.kind} überfällig: ${e.lead.name}`, s: fmtD(e.date), key: e.lead.key });
  for (const s of seqDue().slice(0, 5)) out.push({ ic: '🔁', t: `Nachfass-Folge: ${s.lead.name}`, s: s.step.label, key: s.lead.key });
  for (const f of fristen(14).slice(0, 5)) out.push({ ic: f.ic, t: `${f.label}: ${f.lead.name}`, s: fmtD(f.date), key: f.lead.key });
  for (const l of A.leads.filter((x) => x.hot && LEAD_OPEN(x) && x.lastDays !== 0).slice(0, 3)) out.push({ ic: '🔥', t: `Hot Lead: ${l.name}`, s: l.status, key: l.key });
  return out;
}
function popBell() {
  const it = bellItems();
  return `<h4>Hinweise <span class="small muted">${it.length}</span></h4>${it.map((x) => `<div class="v2-note" data-v2-lead="${v2esc(x.key)}" style="cursor:pointer"><span>${x.ic}</span><div class="t"><b>${v2esc(x.t)}</b><span>${v2esc(x.s || '')}</span></div></div>`).join('') || '<p class="muted small" style="margin:8px 6px">Alles erledigt. 🎉</p>'}`;
}

function bindPop(p, kind) {
  p.querySelectorAll('[data-c-open]').forEach((b) => (b.onclick = () => { const c = V2.conns.find((x) => x.id === b.dataset.cOpen); if (c) chrome.tabs.create({ url: isPkv(c) ? CRM_LEADS : c.url }); }));
  p.querySelectorAll('[data-c-switch]').forEach((b) => (b.onclick = async () => {
    const c = V2.conns.find((x) => x.id === b.dataset.cSwitch); if (!c) return;
    V2.conns.forEach((x) => (x.active = x === c)); await v2Save('connections', V2.conns);
    chrome.tabs.create({ url: CRM_ORIGIN + '/login' });
    toast(`Melde dich im CRM als ${c.user || c.name} an. Danach hier auf „Aktualisieren“.`); v2PopClose(); v2RenderTop();
  }));
  p.querySelectorAll('[data-c-del]').forEach((b) => (b.onclick = async () => { V2.conns = V2.conns.filter((x) => x.id !== b.dataset.cDel); await v2Save('connections', V2.conns); v2PopClose(); v2Pop('crm'); }));
  p.querySelectorAll('[data-c-add]').forEach((b) => (b.onclick = () => { v2PopClose(); v2ConnDialog(b.dataset.cAdd || 'pkv'); }));
  p.querySelector('[data-c-check]')?.addEventListener('click', () => { v2PopClose(); v2Check(); });
  p.querySelectorAll('[data-m-add]').forEach((b) => (b.onclick = () => { v2PopClose(); v2MailDialog(b.dataset.mAdd || 'gmail'); }));
  p.querySelectorAll('[data-m-use]').forEach((b) => (b.onclick = async () => { V2.boxes.forEach((x) => (x.active = x.id === b.dataset.mUse)); await v2Save('mailboxes', V2.boxes); v2PopClose(); v2Pop('mail'); v2RenderTop(); }));
  p.querySelectorAll('[data-m-del]').forEach((b) => (b.onclick = async () => {
    const id = b.dataset.mDel; V2.boxes = V2.boxes.filter((x) => x.id !== id); if (V2.boxes.length && !activeBox()) V2.boxes[0].active = true;
    await mailDropToken(id); await v2Save('mailboxes', V2.boxes); v2PopClose(); v2Pop('mail'); v2RenderTop();
  }));
  p.querySelector('[data-m-scan]')?.addEventListener('click', async (e) => { e.target.disabled = true; e.target.textContent = 'Suche …'; await scanReplies(true); v2PopClose(); v2Pop('mail'); });
  p.querySelectorAll('[data-app-vis]').forEach((c) => (c.onchange = () => {
    const id = c.dataset.appVis; V2.hidden = c.checked ? V2.hidden.filter((x) => x !== id) : [...new Set([...V2.hidden, id])]; pref.set('v2hidden', V2.hidden);
    if (!c.checked && V2.app === id) v2Go('lead'); else v2RenderTop();
  }));
}

/* ====================== Allgemeiner Dialog ====================== */
function v2Dialog(html, wide) {
  let d = $('#v2-dlg');
  if (!d) { d = document.createElement('dialog'); d.id = 'v2-dlg'; document.body.appendChild(d); }
  d.innerHTML = `<form method="dialog" class="dlg ${wide ? 'wide' : ''}" novalidate>${html}</form>`;
  if (!d.open) d.showModal();
  return d;
}

/* ---------- CRM verbinden ---------- */
function v2ConnDialog(sel) {
  const types = ['pkv', 'trello', 'hubspot', 'salesforce', 'pipedrive', 'monday', 'zoho', 'site'];
  const draw = (t) => {
    const d = v2Dialog(`<h2>CRM verbinden</h2><p class="muted">Wähle dein System. Aus deiner eigenen Webseite liest das Add-on Leads, Termine und Wiedervorlagen.</p>
      <div class="v2-provgrid">${types.map((x) => `<button type="button" data-t="${x}" class="${x === t ? 'sel' : ''}">${provAv(x)}${PROV[x][2]}</button>`).join('')}</div>
      <label>Adresse${t === 'pkv' ? ' der Lead-Seite' : ''}<input id="cn-url" value="${v2esc(t === 'pkv' ? CRM_LEADS : PROV_URL[t] || 'https://')}"></label>
      <div class="dlg-grid"><label>Name der Verbindung<input id="cn-name" value="${v2esc(t === 'pkv' ? 'PKV-CRM' : PROV[t][2])}"></label><label>Account (Name oder E-Mail)<input id="cn-user" placeholder="z. B. Raymond Poljak"></label></div>
      <p class="small muted">${t === 'pkv' ? 'Du meldest dich selbst im CRM an. Das Add-on speichert kein Passwort.' : `${PROV[t][2]} wird als Schnellzugang mit deinem Account gespeichert. Das automatische Lesen der Daten aus ${PROV[t][2]} kommt als nächster Ausbauschritt.`}</p>
      <div class="dlg-actions"><button value="cancel" class="btn ghost">Abbrechen</button><button type="button" class="btn primary" id="cn-save">Verbindung speichern</button></div>`);
    d.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => draw(b.dataset.t)));
    $('#cn-save').onclick = async () => {
      const url = $('#cn-url').value.trim(); if (!/^https:\/\//.test(url)) { toast('Bitte eine Adresse mit https:// eintragen.'); return; }
      const c = { id: 'c' + Date.now().toString(36), type: t === 'pkv' ? 'site' : t, name: $('#cn-name').value.trim() || PROV[t][2], url: t === 'pkv' ? CRM_ORIGIN : url, user: $('#cn-user').value.trim(), active: false };
      V2.conns.push(c); await v2Save('connections', V2.conns); d.close(); toast('Verbindung gespeichert'); v2RenderTop();
    };
  };
  draw(sel === 'site' || PROV[sel] ? sel : 'pkv');
}

/* ---------- Postfach verbinden ---------- */
function v2MailDialog(sel) {
  const draw = (t) => {
    const google = settings.gcalClientId || '';
    const d = v2Dialog(`<h2>E-Mail-Postfach verbinden</h2><p class="muted">Danach gehen Mails direkt aus dem Add-on raus, und Antworten deiner Kunden werden erkannt.</p>
      <div class="v2-provgrid" style="grid-template-columns:repeat(3,1fr)">${['gmail', 'outlook', 'strato'].map((x) => `<button type="button" data-t="${x}" class="${x === t ? 'sel' : ''}">${provAv(x)}${MAIL_PROV[x].name}</button>`).join('')}</div>
      ${t === 'gmail' ? `<label>Google-Client-ID (dieselbe wie für den Google Kalender)<input id="mb-cid" value="${v2esc(google)}" placeholder="123456-abc.apps.googleusercontent.com"></label>
        <p class="small muted">Weiterleitungs-URI: <code>${v2esc(chrome.identity?.getRedirectURL?.() || '')}</code>. In der Google Cloud Console zusätzlich die Gmail API einschalten.</p>`
      : t === 'outlook' ? `<label>Microsoft-Anwendungs-ID (Client-ID)<input id="mb-cid" value="${v2esc(settings.msClientId || '')}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"></label>
        <p class="small muted">Weiterleitungs-URI: <code>${v2esc(chrome.identity?.getRedirectURL?.() || '')}</code>. Einmalig im Microsoft Entra Admin Center anlegen.</p>`
      : `<div class="dlg-grid"><label>Deine Strato-Adresse<input id="mb-email" type="email" placeholder="name@deine-firma.de"></label><label>Adresse des Vermittlers (HTTPS)<input id="mb-relay" placeholder="https://mail.deine-firma.de"></label></div>
        <label>Schlüssel des Vermittlers<input id="mb-key" type="password" autocomplete="off"></label>
        <p class="small muted">Strato hat keine Anmeldung für Add-ons. Ein kleiner Vermittler auf einem eigenen Server übernimmt Senden und Abrufen. Das Strato-Passwort liegt nur dort.</p>`}
      <p class="act-result" id="mb-res" hidden></p>
      <div class="dlg-actions"><button value="cancel" class="btn ghost">Abbrechen</button><button type="button" class="btn primary" id="mb-go">${t === 'strato' ? 'Verbinden' : `Mit ${t === 'gmail' ? 'Google' : 'Microsoft'} anmelden`}</button></div>`);
    d.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => draw(b.dataset.t)));
    $('#mb-go').onclick = async () => {
      const box = { id: 'm' + Date.now().toString(36), type: t, active: true };
      if (t === 'strato') { box.email = $('#mb-email').value.trim(); box.relayUrl = $('#mb-relay').value.trim(); box.relayKey = $('#mb-key').value; }
      else { box.clientId = $('#mb-cid').value.trim(); if (t === 'outlook') settings.msClientId = box.clientId; else if (!settings.gcalClientId) settings.gcalClientId = box.clientId; }
      const res = $('#mb-res'); res.hidden = false; res.className = 'act-result'; res.textContent = '⏳ Verbinde …';
      try {
        box.email = (await mailConnect(box)) || box.email;
        V2.boxes.forEach((x) => (x.active = false)); V2.boxes.push(box);
        await v2Save('mailboxes', V2.boxes); await store.set('settings', settings);
        d.close(); toast(`✓ ${MAIL_PROV[t].name} verbunden: ${box.email}`); v2RenderTop(); scanReplies(true);
      } catch (e) { res.className = 'act-result err'; res.textContent = '⚠️ ' + (e.message || e); }
    };
  };
  draw(MAIL_PROV[sel] ? sel : 'gmail');
}

/* ====================== E-Mail direkt senden ====================== */
function v2DraftSendBtn() {
  if ($('#draft-send')) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn primary'; b.id = 'draft-send'; b.hidden = true;
  $('#draft-mail').before(b);
  b.onclick = async () => {
    const box = activeBox(); const l = leadByKey($('#draft-copy').dataset.key); if (!box || !l || !l.email) return;
    b.disabled = true; const t = b.textContent; b.textContent = '⏳ Sende …';
    try {
      await mailSend(box, l.email, $('#draft-subject').value, $('#draft-body').value);
      MAILED[l.key] = Date.now(); store.set('mailed', MAILED);
      (V2.mailLog[l.key] ||= []).push({ ts: Date.now(), subject: $('#draft-subject').value, box: box.email }); await v2Save('mailLog', V2.mailLog);
      $('#draft').close(); toast(`✓ Gesendet an ${l.email}`); v2RenderTop();
    } catch (e) { toast('⚠️ ' + (e.message || e)); }
    finally { b.disabled = false; b.textContent = t; }
  };
}
function v2DraftOpened() {
  v2DraftSendBtn();
  const box = activeBox(), b = $('#draft-send');
  b.hidden = !box; if (box) b.textContent = `📤 Senden über ${MAIL_PROV[box.type].name}`;
}

/* ---------- Antworten erkennen ---------- */
function replyList() {
  if (!A) return [];
  return Object.entries(V2.replies).filter(([, r]) => !r.seen).map(([k, r]) => ({ ...r, lead: leadByKey(k) })).filter((r) => r.lead).sort((a, b) => b.ts - a.ts);
}
async function scanReplies(force) {
  const box = activeBox(); if (!box || !A) return;
  const last = await store.get('repliesTs', 0);
  if (!force && Date.now() - last < 15 * 60000) return;
  await store.set('repliesTs', Date.now());
  const leads = A.leads.filter((l) => l.email && !l.lost);
  try {
    const found = await mailReplies(box, leads.map((l) => l.email), 14);
    let n = 0;
    for (const l of leads) {
      const f = found[l.email.toLowerCase()]; if (!f) continue;
      const sentTs = Math.max(MAILED[l.key] || 0, ...(V2.mailLog[l.key] || []).map((m) => m.ts));
      const old = V2.replies[l.key];
      if (old && old.ts >= f.ts) continue;
      if (sentTs && f.ts < sentTs) continue;
      V2.replies[l.key] = { ...f, seen: false }; n++;
    }
    await v2Save('replies', V2.replies);
    if (n) { toast(`💬 ${n} neue Antwort${n > 1 ? 'en' : ''} von Kunden`); renderAll(); }
  } catch (e) { if (force) toast('⚠️ ' + (e.message || e)); }
}

/* ====================== Nachfass-Folgen ====================== */
const SEQ_DEFAULT = '1:mail,3:wa,7:call,14:mail';
Object.assign(DEFAULTS, { seqPlan: SEQ_DEFAULT, speedLead: true, weekly: true, msClientId: '' });
for (const k of ['seqPlan', 'speedLead', 'weekly', 'msClientId']) if (settings[k] === undefined) settings[k] = DEFAULTS[k];
const SEQ_LABEL = { mail: '✉️ E-Mail', wa: '💬 WhatsApp', call: '📞 Anruf' };
function seqPlan() { return String(settings.seqPlan || SEQ_DEFAULT).split(',').map((x) => x.trim().split(':')).filter(([d, k]) => +d > 0 && SEQ_LABEL[k]).map(([d, k], i) => ({ i, day: +d, kind: k, label: `Tag ${d}: ${SEQ_LABEL[k]}` })); }
function seqOf(l) {
  const s = V2.seq[l.key]; if (!s || !s.start) return null;
  const plan = seqPlan();
  return plan.map((st) => ({ ...st, due: s.start + (st.day - 1) * 864e5, done: s.done?.[st.i] || 0 }));
}
function seqDue() {
  if (!A) return [];
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const out = [];
  for (const k of Object.keys(V2.seq)) {
    const l = leadByKey(k); if (!l || !LEAD_OPEN(l)) continue;
    const st = (seqOf(l) || []).find((x) => !x.done); if (st && st.due <= +end) out.push({ lead: l, step: st });
  }
  return out;
}
async function seqStart(key) { V2.seq[key] = { start: new Date(new Date().toDateString()).getTime(), done: {} }; await v2Save('seqState', V2.seq); }
async function seqDone(key, i) { const s = V2.seq[key]; if (!s) return; (s.done ||= {})[i] = Date.now(); await v2Save('seqState', V2.seq); }
function seqAction(l, st) {
  if (st.kind === 'mail') return l.email ? `<button class="chip" data-draft="${v2esc(l.key)}" data-seq-done="${v2esc(l.key)}|${st.i}">✉️ Mail</button>` : '<span class="small muted">keine E-Mail</span>';
  if (st.kind === 'wa') { const w = waBtn(l); return w ? w.replace('<a ', `<a data-seq-done="${v2esc(l.key)}|${st.i}" `).replace('>💬<', '>💬 WhatsApp<') : '<span class="small muted">keine Handynummer</span>'; }
  return l.phone ? `<a class="chip call" href="tel:${v2esc(l.phone.replace(/\s/g, ''))}" data-seq-done="${v2esc(l.key)}|${st.i}">📞 Anrufen</a>` : '';
}

/* ====================== Fristen, Erinnerungen ====================== */
function birthdayOf(l) {
  const d = l.id ? DETAILS[l.id] : null; const v = d && d.f ? d.f.Geburtsdatum || '' : '';
  const m = String(v).match(/(\d{2})-(\d{2})-(\d{4})/) || String(v).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null; return m[1].length === 4 ? { d: +m[3], m: +m[2] } : { d: +m[1], m: +m[2] };
}
function fristen(days) {
  if (!A) return [];
  const now = new Date(new Date().toDateString()), lim = +now + days * 864e5, out = [];
  for (const l of A.leads) {
    const b = birthdayOf(l);
    if (b && !l.lost) { let d = new Date(now.getFullYear(), b.m - 1, b.d); if (d < now) d = new Date(now.getFullYear() + 1, b.m - 1, b.d); if (+d <= lim) out.push({ ic: '🎂', label: 'Geburtstag', date: d, lead: l }); }
    const x = V2.dates[l.key] || {};
    if (x.kf) { const d = new Date(x.kf); const remind = new Date(+d - 30 * 864e5); if (+remind <= lim && +d >= +now) out.push({ ic: '⏳', label: 'Kündigungsfrist', date: d, lead: l }); }
    if (x.vb) { const v = new Date(x.vb); let d = new Date(now.getFullYear(), v.getMonth(), v.getDate()); if (d < now) d = new Date(now.getFullYear() + 1, v.getMonth(), v.getDate()); if (+d <= lim) out.push({ ic: '📜', label: 'Vertragsjubiläum', date: d, lead: l }); }
  }
  return out.sort((a, b) => a.date - b.date);
}

/* ====================== Pipeline ====================== */
const STAGES = [
  { id: 'neu', t: 'Neu', c: '#64748b', st: ['Neu', 'Nicht erreicht', 'Email nicht erreicht', 'Falsche Nummer', 'Email falsche Nummer'] },
  { id: 'kontakt', t: 'Kontakt', c: '#3b5bfd', st: ['Erreicht', 'Mandat versendet', 'Mandat zurück', 'Unterlagen angefordert', 'WA 1. Erinnerung', 'WA 2. Erinnerung', 'WA 3. Erinnerung'] },
  { id: 'termin', t: 'Termin', c: '#6d4dfd', st: ['Termin vereinbart', 'Termin', 'Beratungstermin', 'Ersatztermin', 'Termin No Show', 'Termin Reklamation'] },
  { id: 'angebot', t: 'Angebot', c: '#b45309', st: ['Preisanfrage', 'Angebotsvorbereitung', 'Angebotserstellung', 'Warte auf Angebot', 'Angebot erhalten'] },
  { id: 'abschluss', t: 'Abschluss', c: '#0f9d58', st: ['Abgeschlossen', 'Tarifwechsel', 'Bestandsübertragung', 'Rechnung versendet', 'Geld erhalten', 'Provisionsauszahlung', 'Neuer Versicherungsschein', 'Nachbearbeitung', 'OUW'] },
];
const stageOf = (l) => STAGES.find((s) => s.st.includes(l.status)) || (l.closed ? STAGES[4] : STAGES[0]);
let DUPKEYS = null;
function dupKeys() {
  if (DUPKEYS) return DUPKEYS;
  DUPKEYS = new Set(); try { for (const g of findDuplicates(A.rawLeads || [])) for (const l of g.leads) DUPKEYS.add(l.id || l.name); } catch (e) {}
  return DUPKEYS;
}
function missingOf(l) {
  const m = [];
  if (!l.phone) m.push('keine Telefonnr.'); else if (!waNumber(l.phone)) m.push('keine Mobilnr.');
  if (!l.email) m.push('keine E-Mail'); if (!l.insurer) m.push('keine Gesellschaft'); if (!l.premium) m.push('kein Beitrag');
  if (l.id && DETAILS[l.id] && !birthdayOf(l)) m.push('kein Geburtsdatum');
  return m;
}
const PIPE_F = {
  hot: (l) => l.hot, stale: (l) => l.lastDays != null && l.lastDays >= (settings.staleDays || 14), missing: (l) => missingOf(l).length > 0,
  dup: (l) => dupKeys().has(l.id || l.name), ref: (l) => !!V2.refs[l.key]?.by, thanks: (l) => V2.refs[l.key]?.by && !V2.refs[l.key]?.thanked,
};
const pipeLeads = (f) => (A ? A.leads.filter((l) => !l.lost && (!f || PIPE_F[f](l))) : []);
const pipeCount = (f) => (A ? pipeLeads(f).filter((l) => !l.closed || f === 'ref' || f === 'thanks').length : 0);
function renderPipe() {
  if (!A) return;
  const f = V2.pipeF || '';
  const leads = pipeLeads(f);
  const learned = learnWinRates(A.leads, DETAILS); const fc = forecast(A.leads, settings.commission, learned);
  const open = A.leads.filter(LEAD_OPEN);
  const won = A.leads.filter((l) => l.closed && !l.lost).length, lost = A.leads.filter((l) => l.lost).length;
  const quote = won + lost ? Math.round((won / (won + lost)) * 100) : 0;
  const FL = { '': 'Alle', hot: '🔥 Hot', stale: '⏰ Länger still', missing: '❓ Fehlende Daten', dup: '👯 Dubletten', ref: '🤝 Empfohlen', thanks: '🎁 Dankeschön offen' };
  $('#view-pipe').innerHTML = `<div class="v2-head"><div><h1>Pipeline</h1><p>Leads per Ziehen in eine andere Spalte verschieben. Der neue Status wird nach deinem Klick im CRM gesetzt.</p></div></div>
    <div class="v2-kpis"><div class="v2-kpi"><small>In der Pipeline / Jahr</small><b>${eur(open.reduce((s, l) => s + (l.premium || 0) * 12, 0))}</b></div>
      <div class="v2-kpi"><small>Erwartete Abschlüsse</small><b>${fc.expected.toFixed(1).replace('.', ',')}</b></div>
      <div class="v2-kpi"><small>Erwartete Provision</small><b>${fc.commission != null ? eur(fc.commission) : '<button class="linkish" data-open-settings style="font-size:14px">Provision eintragen</button>'}</b></div>
      <div class="v2-kpi green"><small>Abschlussquote</small><b>${quote} %</b></div></div>
    <div class="v2-filters">${Object.entries(FL).map(([k, t]) => `<button type="button" data-pf="${k}" class="${k === f ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="v2-board">${STAGES.map((s) => {
      const ls = leads.filter((l) => stageOf(l) === s).sort((a, b) => (b.hot - a.hot) || ((b.score ?? 0) - (a.score ?? 0)));
      const sum = ls.reduce((x, l) => x + (l.premium || 0) * 12, 0);
      return `<div class="v2-col" data-stage="${s.id}"><div class="v2-col-h"><span><span class="dot" style="background:${s.c}"></span>${s.t} <span class="sum">${ls.length}</span></span><span class="sum">${eur(sum)}</span></div>
        ${ls.slice(0, 40).map(pipeCard).join('')}${ls.length > 40 ? `<div class="v2-more">… und ${ls.length - 40} weitere</div>` : ''}</div>`;
    }).join('')}</div>`;
  bindCommon();
  $('#view-pipe').querySelectorAll('[data-pf]').forEach((b) => (b.onclick = () => { V2.pipeF = b.dataset.pf; renderPipe(); }));
  bindPipeDnD();
}
function pipeCard(l) {
  const tags = [];
  if (l.hot) tags.push('<span class="v2-tag r">🔥 Hot</span>');
  if (replyList().some((r) => r.lead === l)) tags.push('<span class="v2-tag g">💬 Antwort</span>');
  if (l.lastDays != null && l.lastDays >= (settings.staleDays || 14) && LEAD_OPEN(l)) tags.push(`<span class="v2-tag a">${l.lastDays} Tage still</span>`);
  const m = missingOf(l); if (m.length) tags.push(`<span class="v2-tag r">${v2esc(m[0])}</span>`);
  if (dupKeys().has(l.id || l.name)) tags.push(`<span class="v2-tag" data-v2-merge="${v2esc(l.key)}" style="cursor:pointer" title="Zusammenführen">👯 Dublette?</span>`);
  if (l.closed && !V2.refs[l.key]?.asked) tags.push('<span class="v2-tag g">🤝 Empfehlung fragen</span>');
  return `<div class="v2-card" draggable="${l.id ? 'true' : 'false'}" data-key="${v2esc(l.key)}" data-v2-lead="${v2esc(l.key)}"><b>${v2esc(l.name)}</b><div class="m">${v2esc(l.status)}${l.insurer ? ' · ' + v2esc(l.insurer) : ''}${l.premium ? ' · ' + eur(l.premium) + '/Monat' : ''}</div>${tags.length ? `<div class="tags">${tags.join('')}</div>` : ''}</div>`;
}
function bindPipeDnD() {
  let dragKey = null;
  $('#view-pipe').querySelectorAll('.v2-card[draggable="true"]').forEach((c) => {
    c.ondragstart = (e) => { dragKey = c.dataset.key; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); };
    c.ondragend = () => c.classList.remove('dragging');
  });
  $('#view-pipe').querySelectorAll('.v2-col').forEach((col) => {
    col.ondragover = (e) => { e.preventDefault(); col.classList.add('drop'); };
    col.ondragleave = () => col.classList.remove('drop');
    col.ondrop = (e) => { e.preventDefault(); col.classList.remove('drop'); const l = leadByKey(dragKey || e.dataTransfer.getData('text/plain')); const s = STAGES.find((x) => x.id === col.dataset.stage); if (l && s && stageOf(l) !== s) pipeMove(l, s); };
  });
}
function pipeMove(l, s) {
  const d = v2Dialog(`<h2>${v2esc(l.name)} → ${v2esc(s.t)}</h2><p class="muted">Aktuell: ${v2esc(l.status)}. Welcher Status soll im CRM gesetzt werden?</p>
    <label>Neuer Status<select id="pm-st">${s.st.map((x) => `<option>${v2esc(x)}</option>`).join('')}</select></label>
    <p class="act-result" id="pm-res" hidden></p>
    <div class="dlg-actions"><button value="cancel" class="btn ghost">Abbrechen</button><button type="button" class="btn primary" id="pm-go">Im CRM setzen</button></div>`);
  $('#pm-go').onclick = async () => {
    const st = $('#pm-st').value, res = $('#pm-res'); res.hidden = false; res.className = 'act-result'; res.textContent = '⏳ Wird im CRM eingetragen …'; $('#pm-go').disabled = true;
    try {
      const prev = l.status; const r = await crmRun(l, 'status', { status: st });
      if (r.needsUser) { res.className = 'act-result err'; res.textContent = '⚠️ ' + r.msg + ' Der Lead ist im CRM geöffnet.'; return; }
      if (!r.ok) throw new Error(r.msg);
      l.status = r.status || st; setUndo(l, prev, l.status); d.close(); toast(`✓ ${l.name}: ${prev} → ${l.status}`); renderPipe();
    } catch (e) { res.className = 'act-result err'; res.textContent = '⚠️ ' + (e.message || e) + ' Bitte im CRM prüfen.'; }
    finally { $('#pm-go').disabled = false; }
  };
}

/* ====================== Lead-Akte ====================== */
// Verlauf: CRM-Notizen, Status, Anrufe, Mails, Antworten, eigene Notizen
function verlaufHtml(l, state) {
  const notes = (l.id && NOTES[l.id] ? NOTES[l.id].items : notesFallback(l)).map((n) => ({ d: n.d, ic: '🗒️', t: n.t, by: n.by, note: true }));
  const tl = [...timeline(l).filter((e) => !(notes.length && /^Kommentar/.test(e.t))), ...notes,
    ...(V2.mailLog[l.key] || []).map((m) => ({ d: m.ts, ic: '📤', t: `Mail gesendet: ${m.subject}` })),
    ...(V2.replies[l.key] ? [{ d: V2.replies[l.key].ts, ic: '💬', t: `Antwort erhalten: ${V2.replies[l.key].subject || V2.replies[l.key].snippet}`, rep: true }] : [])]
    .sort((a, b) => b.d - a.d);
  return `<h3>🕒 Verlauf <span class="small muted" style="font-weight:500">${notes.length} Notizen${state ? ' · ' + v2esc(state) : ''}</span>${l.id && !window.__FIXTURE ? `<button class="chip" data-v2-notes-reload="${v2esc(l.key)}">neu laden</button>` : ''}</h3>
    <div class="v2-vl">${tl.map((e) => `<div class="v2-row"><span>${e.ic}</span><div class="t" style="${e.rep ? 'color:var(--green);font-weight:700' : ''}">${e.note ? '<b>Notiz</b> ' : ''}${v2esc(e.t)}<span>${new Date(e.d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}${e.by ? ' · ' + v2esc(e.by) : ''}</span></div></div>`).join('') || '<p class="small muted">Noch kein Verlauf.</p>'}</div>`;
}
function baseFacts(l) {
  const rows = [['Status', l.status], ['Telefon', l.phone], ['E-Mail', l.email], ['Gesellschaft', l.insurer], ['Beitrag', l.premium ? eur(l.premium) + ' / Monat' : ''], ['Anrufversuche', String(l.attempts ?? '')],
    ['Liste', l.list], ['Quelle', l.source], ['Hinzugefügt', l.added], ['Nächster Termin', l.nextAppt ? l.nextAppt.toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''],
    ['Letzte Aktivität', [l.lastAct, l.lastWhen].filter(Boolean).join(' · ')], ['Lead-Score', l.score != null ? String(l.score) : '']].filter(([, v]) => v);
  return `<details class="small" style="margin-top:6px" ${(l.id && LIVE[l.id] && LIVE[l.id].lead) || l.raw ? '' : 'open'}><summary>Daten aus der Leadliste</summary><dl class="kd">${rows.map(([k, v]) => `<dt>${v2esc(k)}</dt><dd>${v2esc(v)}</dd>`).join('')}</dl></details>`;
}
// Dubletten zusammenführen: einen Lead behalten, die anderen im Add-on ausblenden (im CRM bleibt alles, bis du dort aufräumst)
function dupGroupOf(l) { try { return findDuplicates(A.rawLeads || []).find((g) => g.leads.some((x) => (x.id && x.id === l.id) || x.key === l.key)); } catch (e) { return null; } }
function mergeDialog(key) {
  const l = leadByKey(key); const g = l && dupGroupOf(l); if (!g) { toast('Keine Dublette gefunden.'); return; }
  const full = (x) => (x.id && A.rawLeads.find((r) => r.id === x.id)) || x;
  const ls = g.leads.map(full);
  const d = v2Dialog(`<h2>👯 Dublette zusammenführen</h2><p class="muted">Gleiche ${v2esc(g.by)}: <b>${v2esc(g.value)}</b>. Wähle den Lead, der bleibt. Die anderen blendet das Add-on aus, Notizen siehst du weiter in der Lead-Akte des behaltenen Leads. Im CRM selbst änderst du damit nichts.</p>
    <div class="v2-dgrid">${ls.map((x, i) => `<label class="card" style="cursor:pointer;margin:0"><div style="display:flex;gap:8px;align-items:center"><input type="radio" name="mg-keep" value="${i}" ${i === 0 ? 'checked' : ''}><b>${v2esc(x.name)}</b> ${badge(x.status)}</div>
      <div class="small muted" style="margin-top:6px">${[x.insurer, x.premium ? eur(x.premium) + '/Monat' : '', x.phone, x.email, x.added ? 'hinzugefügt ' + x.added : '', x.attempts != null ? x.attempts + ' Anrufe' : '', x.list].filter(Boolean).map(v2esc).join(' · ')}</div>
      <div class="row-actions" style="margin-top:6px">${x.id ? `<a class="chip" href="${CRM_LEADS}/${x.id}" target="_blank" rel="noopener">↗ Im CRM</a>` : ''}</div></label>`).join('')}</div>
    <p class="small muted">Tipp: Den doppelten Eintrag räumst du im CRM mit „Als alten Lead markieren“ weg (⚡ am Lead, mit zweitem Klick).</p>
    <div class="dlg-actions"><button value="cancel" class="btn ghost">Abbrechen</button><button type="button" class="btn primary" id="mg-go">Zusammenführen</button></div>`, true);
  $('#mg-go').onclick = async () => {
    const keep = +d.querySelector('[name="mg-keep"]:checked').value;
    ls.forEach((x, i) => { const id = x.id || x.key; if (i !== keep) V2.dupHidden[id] = { keep: ls[keep].id || ls[keep].key, ts: Date.now() }; else delete V2.dupHidden[id]; });
    await v2Save('dupHidden', V2.dupHidden); d.close(); v2DrawerClose(); v2Reanalyze(); toast(`✓ Zusammengeführt: ${ls[keep].name} bleibt`);
  };
}
function v2Reanalyze() {
  if (!LASTDATA) return;
  const me = A && A.me; A = analyze(withoutArchived(LASTDATA), HISTORY); A.me = LASTDATA.me || me; postAnalyze(A); renderAll();
}
function v2DrawerClose() { $('#v2-drawer')?.classList.remove('open'); $('.v2-dim')?.remove(); }
function openLead(key) {
  const l = leadByKey(key); if (!l) return;
  v2PopClose();
  if (V2.replies[key] && !V2.replies[key].seen) { V2.replies[key].seen = true; v2Save('replies', V2.replies); v2RenderTop(); v2RenderSide(); }
  let d = $('#v2-drawer'); if (!d) { d = document.createElement('div'); d.id = 'v2-drawer'; d.className = 'v2-drawer'; document.body.appendChild(d); }
  if (!$('.v2-dim')) { const dim = document.createElement('div'); dim.className = 'v2-dim'; dim.onclick = v2DrawerClose; document.body.appendChild(dim); }
  const ck = CHECKS[l.key] || {}, nDone = CHECK_ITEMS.filter((x) => ck[x]).length;
  const seq = seqOf(l);
  const miss = missingOf(l); const dup = dupKeys().has(l.id || l.name);
  const x = V2.dates[l.key] || {}; const ref = V2.refs[l.key] || {}; const b = birthdayOf(l);
  d.innerHTML = `<div class="v2-dhead"><div><h2>${v2esc(l.name)} ${badge(l.status)}</h2><p>${[leadMeta(l), l.phone, l.email].filter(Boolean).map(v2esc).join(' · ')}</p></div><button type="button" class="btn ghost icon-btn" id="v2-dclose" title="Schließen">✕</button></div>
    <div class="row-actions guide-actions" style="margin-bottom:14px">${l.phone ? `<a class="btn primary small" href="tel:${v2esc(l.phone.replace(/\s/g, ''))}">📞 Anrufen</a>` : ''}${draftBtn(l)}${waBtn(l)}${guideBtn(l)}${actBtn(l)}${bookingChip(l)}${l.id ? `<a class="chip" href="${CRM_LEADS}/${l.id}" target="_blank" rel="noopener">↗ Im CRM</a>` : ''}</div>
    <div class="v2-dgrid">
      <section class="card"><div class="kd-box" data-kd="${v2esc(l.key)}">${customerHtml(l) || '<h3>👤 Kundendaten</h3>'}</div>${baseFacts(l)}</section>
      <section class="card" id="v2-verlauf">${verlaufHtml(l, l.id && NOTES[l.id] ? '' : l.id && !window.__FIXTURE ? '⏳ Notizen werden aus dem CRM geladen …' : '')}</section>
      <section class="card"><h3>✅ Checkliste <span class="v2-tag">${nDone} von ${CHECK_ITEMS.length}</span></h3>${CHECK_ITEMS.map((t) => `<label class="v2-row" style="cursor:pointer"><input type="checkbox" data-v2chk="${v2esc(t)}" ${ck[t] ? 'checked' : ''}><span class="t">${v2esc(t)}${ck[t] ? `<span>${new Date(ck[t]).toLocaleDateString('de-DE')}</span>` : ''}</span></label>`).join('')}</section>
      <section class="card"><h3>🔁 Nachfass-Folge ${seq ? '<button class="chip" data-seq-stop>Beenden</button>' : ''}</h3>
        ${seq ? seq.map((st) => `<div class="v2-row"><b style="width:56px;font-size:13px">Tag ${st.day}</b><div class="t">${SEQ_LABEL[st.kind]}<span>${new Date(st.due).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span></div>${st.done ? '<span class="v2-tag g">erledigt</span>' : st.due <= Date.now() ? `<span class="v2-tag a">fällig</span>${seqAction(l, st)}` : '<span class="v2-tag">geplant</span>'}</div>`).join('')
          : `<p class="small muted">Plan: ${seqPlan().map((s) => s.label).join(', ')}. Das Add-on erinnert dich, gesendet wird nur nach deinem Klick.</p><button class="btn small primary" data-seq-start>▶ Folge starten</button>`}
      </section>
      <div style="display:grid;gap:14px;align-content:start">
        <section class="card"><h3>⚠️ Fehlende Daten</h3>${miss.map((m) => `<div class="v2-row"><div class="t"><b>${v2esc(m)}</b></div>${l.id ? `<a class="chip" href="${CRM_LEADS}/${l.id}" target="_blank" rel="noopener">Im CRM ergänzen</a>` : ''}</div>`).join('')}
          ${dup ? `<div class="v2-row"><div class="t"><b>Mögliche Dublette</b><span>Gleiche Nummer oder E-Mail wie ein anderer Lead</span></div><button class="chip" data-v2-merge="${v2esc(l.key)}">👯 Zusammenführen</button></div>` : ''}${!miss.length && !dup ? '<p class="small muted">Alles vollständig. 👍</p>' : ''}</section>
        <section class="card"><h3>🎂 Erinnerungen</h3>
          ${b ? `<div class="v2-row"><span class="v2-date">${String(b.d).padStart(2, '0')}.${String(b.m).padStart(2, '0')}.</span><div class="t"><b>Geburtstag</b><span>Gruß-Vorlage bereit</span></div></div>` : ''}
          <div class="v2-2col"><label>Kündigungsfrist<input type="date" data-ld="kf" value="${v2esc(x.kf || '')}"></label><label>Vertragsbeginn<input type="date" data-ld="vb" value="${v2esc(x.vb || '')}"></label></div>
          <p class="small muted">Das Add-on erinnert 30 Tage vor der Frist und am Jahrestag.</p></section>
        <section class="card"><h3>🤝 Empfehlung</h3>
          <label>Empfohlen von<input data-ref="by" value="${v2esc(ref.by || '')}" placeholder="Name der Person, die empfohlen hat"></label>
          ${ref.by ? `<label class="v2-row"><input type="checkbox" data-ref="thanked" ${ref.thanked ? 'checked' : ''}><span class="t">Dankeschön an ${v2esc(ref.by)} erledigt</span></label>` : ''}
          ${l.closed && l.email ? `<div class="row-actions"><button class="chip" data-v2-ask-ref="${v2esc(l.key)}">✉️ Nach Empfehlung fragen</button>${ref.asked ? `<span class="small muted">gefragt am ${new Date(ref.asked).toLocaleDateString('de-DE')}</span>` : ''}</div>` : ''}</section>
      </div>
    </div>`;
  setTimeout(() => d.classList.add('open'), 10);
  d.dataset.key = l.key;
  if (l.id && !window.__FIXTURE && !(NOTES[l.id] && Date.now() - NOTES[l.id].ts < 10 * 60000)) {
    fetchNotes(l).then(() => { if (d.dataset.key === l.key && $('#v2-verlauf')) $('#v2-verlauf').innerHTML = verlaufHtml(l, 'gerade aus dem CRM geladen'); })
      .catch((e) => { if (d.dataset.key === l.key && $('#v2-verlauf')) $('#v2-verlauf').innerHTML = verlaufHtml(l, '⚠️ ' + (e.message || e)); });
  }
  $('#v2-dclose').onclick = v2DrawerClose;
  d.querySelectorAll('[data-v2chk]').forEach((c) => (c.onchange = async () => { const o = (CHECKS[l.key] ||= {}); if (c.checked) o[c.dataset.v2chk] = Date.now(); else delete o[c.dataset.v2chk]; await store.set('checklists', CHECKS); openLead(key); }));
  d.querySelector('[data-seq-start]')?.addEventListener('click', async () => { await seqStart(l.key); openLead(key); v2RenderSide(); });
  d.querySelector('[data-seq-stop]')?.addEventListener('click', async () => { delete V2.seq[l.key]; await v2Save('seqState', V2.seq); openLead(key); v2RenderSide(); });
  d.querySelectorAll('[data-ld]').forEach((i) => (i.onchange = async () => { (V2.dates[l.key] ||= {})[i.dataset.ld] = i.value; await v2Save('leadDates', V2.dates); }));
  d.querySelectorAll('[data-ref]').forEach((i) => (i.onchange = async () => { const r = (V2.refs[l.key] ||= {}); r[i.dataset.ref] = i.type === 'checkbox' ? i.checked : i.value.trim(); await v2Save('referrals', V2.refs); openLead(key); }));
}
document.addEventListener('click', async (e) => {
  let b;
  if ((b = e.target.closest('[data-v2-lead]')) && !e.target.closest('a, button:not([data-v2-lead]), input, select')) { openLead(b.dataset.v2Lead); return; }
  if ((b = e.target.closest('[data-seq-done]'))) { const [k, i] = b.dataset.seqDone.split('|'); setTimeout(async () => { await seqDone(k, +i); if ($('#v2-drawer.open')) openLead(k); v2RenderSide(); }, 300); }
  if ((b = e.target.closest('[data-v2-merge]'))) { mergeDialog(b.dataset.v2Merge); return; }
  if ((b = e.target.closest('[data-v2-notes-reload]'))) { const l = leadByKey(b.dataset.v2NotesReload); if (l && l.id) { delete NOTES[l.id]; openLead(l.key); } return; }
  if ((b = e.target.closest('main a.lead-link')) && !e.ctrlKey && !e.metaKey) { const id = (b.getAttribute('href') || '').split('/').pop(); const l = A && A.leads.find((x) => x.id === id); if (l) { e.preventDefault(); openLead(l.key); return; } }
  if ((b = e.target.closest('[data-v2-ask-ref]'))) { const k = b.dataset.v2AskRef; openDraft(k, tplOr('referral', referralDraft), 'referral'); (V2.refs[k] ||= {}).asked = Date.now(); await v2Save('referrals', V2.refs); }
  if ((b = e.target.closest('[data-v2-reply-seen]'))) { const k = b.dataset.v2ReplySeen; if (V2.replies[k]) { V2.replies[k].seen = true; await v2Save('replies', V2.replies); renderAll(); } }
});
// Name öffnet die Lead-Akte, das ↗ daneben das CRM
function addCrmLinks(root) {
  (root || document).querySelectorAll('a.lead-link:not([data-v2l])').forEach((a) => {
    a.dataset.v2l = '1'; a.removeAttribute('target'); a.title = 'Lead-Akte öffnen: alle Details, Notizen und Verlauf';
    const o = document.createElement('a'); o.className = 'v2-crm-out'; o.href = a.href; o.target = '_blank'; o.rel = 'noopener'; o.title = 'Im CRM öffnen'; o.textContent = '↗';
    a.after(o);
  });
}
// 🗂-Knopf „Lead-Akte“ an jede Lead-Zeile
function addLeadChips(root) {
  (root || document).querySelectorAll('[data-act-lead], [data-guide]').forEach((el) => {
    const row = el.closest('li.row, tr, .row'); if (!row || row.querySelector('[data-v2-lead]') || el.closest('dialog, #v2-drawer')) return;
    const k = el.dataset.actLead || el.dataset.guide; const box = el.closest('.row-actions, td.actions') || el.parentElement;
    const c = document.createElement('button'); c.type = 'button'; c.className = 'chip icon'; c.dataset.v2Lead = k; c.title = 'Lead-Akte: Checkliste, Verlauf, Nachfass-Folge'; c.textContent = '🗂';
    box.prepend(c);
  });
}

/* ====================== Vorlagen-Seite ====================== */
function v2NewTpl() { openTemplates(); setTimeout(() => $('#tpl-new').click(), 30); }
function renderTplView(f) {
  const fav = tplFav();
  const items = tplItems().filter((i) => !f || (f === 'fav' && fav[i.id]) || (f === 'email' && i.kind === 'email') || (f === 'wa' && i.kind === 'wa') || (f === 'own' && i.custom));
  const T = { '': 'Alle Vorlagen', fav: 'Favoriten', email: 'E-Mail-Vorlagen', wa: 'WhatsApp-Vorlagen', own: 'Eigene Vorlagen' }[f];
  $('#view-tpl').innerHTML = `<div class="v2-head"><div><h1>${T}</h1><p>${items.length} Vorlagen · alle bearbeitbar · Standardvorlagen lassen sich jederzeit zurücksetzen</p></div><button type="button" class="btn primary" id="v2-tpl-new">＋ Neue Vorlage</button></div>
    <div class="v2-tgrid">${items.map((i) => { const t = tplGet(i.id) || {}; return `<div class="v2-tcard"><div style="display:flex;justify-content:space-between;gap:8px"><b>${fav[i.id] ? '⭐ ' : ''}${v2esc(i.name)}</b><span class="v2-tag ${i.kind === 'wa' ? 'g' : 'b'}">${i.kind === 'wa' ? 'WhatsApp' : 'E-Mail'}</span></div>
      <div class="m">${v2esc(i.custom ? i.cat + ' · eigene' : i.edited ? 'Standard · von dir angepasst' : 'Standard')}</div>
      ${t.s ? `<div class="small"><b>${v2esc(t.s)}</b></div>` : ''}<div class="body">${v2esc(t.b || '')}</div>
      <div class="acts"><button class="btn small" data-tpl-open="${v2esc(i.id)}">✏️ Bearbeiten</button><button class="btn small ghost" data-tpl-fav="${v2esc(i.id)}" title="Favorit">${fav[i.id] ? '⭐' : '☆'}</button></div></div>`; }).join('')}</div>`;
  $('#v2-tpl-new').onclick = v2NewTpl;
  $('#view-tpl').querySelectorAll('[data-tpl-open]').forEach((b) => (b.onclick = () => openTemplates(b.dataset.tplOpen)));
  $('#view-tpl').querySelectorAll('[data-tpl-fav]').forEach((b) => (b.onclick = async () => { const id = b.dataset.tplFav; const fv = tplFav(); if (fv[id]) delete fv[id]; else fv[id] = 1; await store.set('templates', TPL); renderTplView(f); v2RenderSide(); }));
}
$('#tpl-dlg').addEventListener('close', () => { if (V2.app === 'tpl' && A) { const it = flatItems(appById('tpl'))[V2.item.tpl ?? 0]; renderTplView(it?.f || ''); v2RenderSide(); } });

/* ====================== Termine ====================== */
const hm = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
function freeSlots(day) {
  const busy = (A.upcoming || []).filter((e) => e.kind === 'Termin' && sameDay(e.date, day)).map((e) => e.date.getHours() * 60 + e.date.getMinutes());
  const out = []; const ws = hm(settings.workStart || '08:30'), we = hm(settings.workEnd || '18:00'), lu = hm(settings.lunch || '12:30');
  const now = new Date(); const nowM = sameDay(day, now) ? now.getHours() * 60 + now.getMinutes() + 30 : 0;
  for (let m = Math.ceil(ws / 60) * 60; m + 30 <= we; m += 60) {
    if (m < nowM || (m >= lu && m < lu + 60) || busy.some((b) => Math.abs(b - m) < 60)) continue;
    out.push(m);
  }
  return out;
}
const mToHM = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function nextWorkdays(n) { const out = []; const d = new Date(new Date().toDateString()); while (out.length < n) { if (d.getDay() !== 0 && d.getDay() !== 6) out.push(new Date(d)); d.setDate(d.getDate() + 1); } return out; }
function gapLeads(n) { return (A.prio || []).map((p) => p.lead).filter((l) => l.phone && !l.nextAppt && LEAD_OPEN(l)).slice(0, n); }
function renderTermine() {
  if (!A) return;
  const days = nextWorkdays(2);
  const ev = (A.upcoming || []).filter((e) => days.some((d) => sameDay(e.date, d)) || e.date < days[1]);
  const fr = fristen(30);
  $('#view-termine').innerHTML = `<div class="v2-head"><div><h1>Termine</h1><p>Termine und Wiedervorlagen aus dem CRM, freie Zeiten und Fristen.</p></div></div>
  <div class="grid"><div class="col">
    <section class="card"><h2>📅 Heute & morgen <span class="count">${ev.length}</span></h2>
      <ul class="list">${ev.map((e) => `<li class="row compact"><div class="row-main"><div class="row-title"><span class="v2-date ${e.date < new Date() ? 'r' : ''}">${e.date.toLocaleDateString('de-DE', { weekday: 'short' })} ${fmtHM(e.date)}</span> ${nameLink(e.lead)} ${badge(e.lead.status)}</div><div class="row-meta">${v2esc(e.kind)} · ${leadMeta(e.lead)}</div></div><div class="row-actions">${telLink(e.lead)}${confirmBtn(e.lead) || ''}${guideBtn(e.lead)}${actBtn(e.lead)}</div></li>`).join('') || '<li class="empty">Keine Termine heute und morgen.</li>'}</ul></section>
    <section class="card"><h2>🕳️ Freie Zeiten</h2><p class="muted small">Zwischen ${v2esc(settings.workStart)} und ${v2esc(settings.workEnd)} Uhr, ohne Mittagspause und vorhandene Termine. Biete diesen Leads einen Termin an:</p>
      ${days.map((d) => { const s = freeSlots(d); return `<h3>${d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</h3><div class="chips">${s.slice(0, 8).map((m) => `<span class="chip plain">${mToHM(m)}</span>`).join('') || '<span class="muted small">voll</span>'}</div>`; }).join('')}
      <ul class="list">${gapLeads(5).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${leadMeta(l)}</div></div><div class="row-actions">${telLink(l)}${bookingChip(l)}${actBtn(l)}</div></li>`).join('')}</ul></section>
  </div><div class="col">
    ${crmFollowCard() || ''}
    <section class="card"><h2>⏳ Fristen & Geburtstage <span class="count">${fr.length}</span></h2><p class="muted small">Nächste 30 Tage. Kündigungsfrist und Vertragsbeginn trägst du in der 🗂 Lead-Akte ein.</p>
      <ul class="list">${fr.map((x) => `<li class="row compact"><div class="row-main"><div class="row-title">${x.ic} ${nameLink(x.lead)}</div><div class="row-meta">${v2esc(x.label)} · ${fmtD(x.date)}</div></div><div class="row-actions">${telLink(x.lead)}<button class="chip" data-v2-lead="${v2esc(x.lead.key)}">🗂 Akte</button></div></li>`).join('') || '<li class="empty">Keine Fristen in den nächsten 30 Tagen.</li>'}</ul></section>
  </div></div>`;
  bindCommon();
}

/* ====================== Zusatzkarten in bestehenden Ansichten ====================== */
function todayV2Cards() {
  const v = $('#view-today'); if (!v) return;
  v.querySelectorAll('.v2-inject').forEach((x) => x.remove());
  const reps = replyList(); const due = seqDue();
  let html = '';
  if (reps.length) html += `<section class="card highlight v2-inject"><h2>💬 Neue Antworten <span class="count">${reps.length}</span></h2><p class="muted small">Diese Kunden haben auf deine Mail geantwortet. Am besten gleich anrufen.</p>
    <ul class="list">${reps.map((r) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(r.lead)} ${badge(r.lead.status)}</div><div class="row-why">„${v2esc(r.snippet || r.subject)}“</div><div class="row-meta">${new Date(r.ts).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</div></div><div class="row-actions">${telLink(r.lead)}<button class="chip" data-v2-lead="${v2esc(r.lead.key)}">🗂 Akte</button><button class="chip icon" data-v2-reply-seen="${v2esc(r.lead.key)}" title="Gelesen">✓</button></div></li>`).join('')}</ul></section>`;
  if (due.length) html += `<section class="card v2-inject"><h2>🔁 Nachfass-Folgen heute <span class="count">${due.length}</span></h2>
    <ul class="list">${due.map((x) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(x.lead)} ${badge(x.lead.status)}</div><div class="row-meta">${v2esc(x.step.label)} · ${leadMeta(x.lead)}</div></div><div class="row-actions">${seqAction(x.lead, x.step)}<button class="chip" data-v2-lead="${v2esc(x.lead.key)}">🗂 Akte</button></div></li>`).join('')}</ul></section>`;
  if (html) v.insertAdjacentHTML('afterbegin', `<div class="v2-inject">${html}</div>`);
}
function weekReview() {
  const days = dayCalls(HISTORY, A.snap, A.today);
  const keys = Object.keys(days).sort().slice(-7);
  const s = { calls: 0, termin: 0, mandat: 0, angebot: 0, won: 0 }; let best = null;
  for (const k of keys) { const r = days[k]; s.calls += r.calls; s.termin += r.toTermin; s.mandat += r.toMandat; s.angebot += r.toAngebot; s.won += r.toClosed; if (!best || r.calls > days[best].calls) best = k; }
  const wk = Date.now() - 7 * 864e5;
  const mails = Object.values(MAILED).filter((t) => t > wk).length;
  const reps = Object.values(V2.replies).filter((r) => r.ts > wk).length;
  const goal = { calls: (settings.callsPerDay || 0) * 5, termin: settings.apptsPerWeek || 0, mandat: settings.mandatesPerWeek || 0 };
  const top = forecast(A.leads, settings.commission, learnWinRates(A.leads, DETAILS)).top.slice(0, 3);
  return `<section class="card highlight"><h2>📰 Wochenrückblick</h2><p class="muted small">Letzte 7 Tage mit gespeichertem Stand (${keys.length} Tage).${best && days[best].calls ? ` Stärkster Tag: <b>${new Date(best).toLocaleDateString('de-DE', { weekday: 'long' })}</b> mit ${days[best].calls} Anrufen.` : ''}</p>
    <div class="mini-kpis"><div><b>${s.calls}</b><span>Anrufe${goal.calls ? ` (Ziel ${goal.calls})` : ''}</span></div><div><b>${s.termin}</b><span>neue Termine${goal.termin ? ` (Ziel ${goal.termin})` : ''}</span></div><div><b>${s.mandat}</b><span>Mandate${goal.mandat ? ` (Ziel ${goal.mandat})` : ''}</span></div><div><b>${s.won}</b><span>Abschlüsse</span></div></div>
    <div class="mini-kpis"><div><b>${s.angebot}</b><span>Angebote erhalten</span></div><div><b>${mails}</b><span>Mails verschickt</span></div><div><b>${reps}</b><span>Antworten</span></div><div><b>${seqDue().length}</b><span>Nachfass-Schritte offen</span></div></div>
    ${top.length ? `<h3>Nächste Woche zuerst</h3><ul class="list">${top.map((t) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(t.lead)} ${badge(t.lead.status)}</div><div class="row-meta">${leadMeta(t.lead)} · ${Math.round(t.p * 100)} % Chance</div></div><div class="row-actions">${telLink(t.lead)}</div></li>`).join('')}</ul>` : ''}</section>`;
}
function goalsV2() {
  const v = $('#view-goals'); if (!v || v.querySelector('.v2-week')) return;
  const w = document.createElement('div'); w.className = 'v2-week v2-inject'; w.innerHTML = weekReview(); v.prepend(w);
}
function dupButtons() {
  const h = [...($('#view-chances')?.querySelectorAll('h2') || [])].find((x) => /Dubletten/.test(x.textContent)); if (!h) return;
  const sec = h.closest('section'); if (!sec || sec.dataset.v2) return; sec.dataset.v2 = '1';
  const p = sec.querySelector('p.muted'); if (p) p.textContent = 'Leads mit gleicher Telefonnummer oder E-Mail. „Zusammenführen“: Du wählst, welcher Lead bleibt, der andere verschwindet aus dem Add-on.';
  sec.querySelectorAll('li.row').forEach((li) => {
    const a = li.querySelector('a.lead-link'); const id = a && (a.getAttribute('href') || '').split('/').pop(); const l = id && A.leads.find((x) => x.id === id) || (id && A.rawLeads.find((x) => x.id === id));
    if (!l) return; const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.dataset.v2Merge = l.key; b.textContent = '👯 Zusammenführen';
    const box = document.createElement('div'); box.className = 'row-actions'; box.appendChild(b); li.appendChild(box);
  });
}
function moveAktion() {
  const src = $('#view-chances'), dst = $('#view-aktion'); if (!src || !dst) return;
  const h = [...src.querySelectorAll('h2')].find((x) => /Beitragserhöhungs-Aktion/.test(x.textContent));
  const grid = h && h.closest('.grid'); if (!grid) return;
  dst.innerHTML = `<div class="v2-head"><div><h1>Aktion 2027 · Beitragserhöhung</h1><p>Schritt für Schritt durch alle betroffenen Kunden. Dein Buchungslink steht in jeder Mail.</p></div></div>`;
  dst.appendChild(grid);
}

/* ====================== Anruf-Modus: Fokus, Einwände, Rechner, freie Zeiten, Rückruf-WhatsApp ====================== */
const CALLBACK_WA = '{anrede}, hier ist {absender}. Ich habe gerade versucht, Sie anzurufen. Wann passt Ihnen ein kurzer Rückruf? Sie können sich auch direkt einen Termin aussuchen: {buchungslink}';
WA_DEFAULT.callback = CALLBACK_WA;
if (!WA_KEYS.some(([k]) => k === 'callback')) WA_KEYS.push(['callback', 'Rückruf-Bitte nach Mailbox']);
let OBJ_I = 0;
function callExtras(l) {
  const objs = (TPL.objections && TPL.objections.length ? TPL.objections : OBJECTIONS).slice(0, 6);
  const tom = nextWorkdays(2).find((d) => !sameDay(d, new Date())) || new Date();
  const free = freeSlots(new Date()).concat([]).slice(0, 2).map((m) => 'heute ' + mToHM(m)).concat(freeSlots(tom).slice(0, 3).map((m) => tom.toLocaleDateString('de-DE', { weekday: 'short' }) + ' ' + mToHM(m)));
  return `<div class="v2-call-side">
    <div><h4>💬 Einwand-Helfer</h4><div class="v2-obj-tabs">${objs.map(([o], i) => `<button type="button" data-obj="${i}" class="${i === OBJ_I ? 'on' : ''}">${v2esc(o)}</button>`).join('')}</div><div class="v2-obj-text" id="v2-obj-text">„${v2esc((objs[OBJ_I] || objs[0] || ['', ''])[1])}“</div></div>
    <div><h4>💶 Ersparnis-Rechner</h4><div class="v2-sv"><label class="small">Heute €/Monat<input type="number" id="v2-sv-cur" value="${l.premium || ''}"></label><label class="small">Neu €/Monat<input type="number" id="v2-sv-new" placeholder="z. B. 520"></label></div><div class="v2-sv-out" id="v2-sv-out"></div></div>
    <div style="grid-column:1/-1"><h4>🕳️ Freie Zeiten für einen Termin</h4><div class="chips">${free.map((t) => `<span class="chip plain">${v2esc(t)}</span>`).join('') || '<span class="muted small">Heute und morgen ist alles voll.</span>'} ${bookingChip(l)}</div></div>
  </div>`;
}
function bindCallExtras(l) {
  const objs = (TPL.objections && TPL.objections.length ? TPL.objections : OBJECTIONS).slice(0, 6);
  document.querySelectorAll('#call-body [data-obj]').forEach((b) => (b.onclick = () => { OBJ_I = +b.dataset.obj; document.querySelectorAll('#call-body [data-obj]').forEach((x) => x.classList.toggle('on', x === b)); $('#v2-obj-text').textContent = `„${objs[OBJ_I][1]}“`; }));
  const calc = () => {
    const r = savingsCalc($('#v2-sv-cur').value, $('#v2-sv-new').value, 5, 10);
    $('#v2-sv-out').innerHTML = !$('#v2-sv-new').value ? '<span class="muted small">Neuen Beitrag eintragen.</span>' : r.month <= 0 ? '<span class="muted small">Nicht günstiger.</span>'
      : `<b style="color:var(--green)">${eur(r.year)} pro Jahr</b> (${eur(r.month)} im Monat, ${r.pct} %) · ${eur(r.total)} in 10 Jahren <button type="button" class="chip" id="v2-sv-pdf">📄 Als PDF</button>`;
    const p = $('#v2-sv-pdf'); if (p) p.onclick = () => savingsPdf(l, r, $('#v2-sv-cur').value, $('#v2-sv-new').value);
  };
  $('#v2-sv-cur').oninput = calc; $('#v2-sv-new').oninput = calc; calc();
}
function savingsPdf(l, r, cur, neu) {
  $('#print-view').innerHTML = `<h1>Ihre mögliche Ersparnis</h1><p class="muted">Für ${v2esc(l.name)} · ${new Date().toLocaleDateString('de-DE')} · ${v2esc(senderName() || '')}</p>
    <table class="pt"><tr><td>Beitrag heute</td><td>${eur(+cur)} im Monat</td></tr><tr><td>Beitrag nach Tarifoptimierung</td><td>${eur(+neu)} im Monat</td></tr>
    <tr><td><b>Ersparnis</b></td><td><b>${eur(r.month)} im Monat · ${eur(r.year)} im Jahr</b></td></tr><tr><td>Über 10 Jahre*</td><td>${eur(r.total)}</td></tr></table>
    <p class="muted">* bei 5 % Beitragssteigerung pro Jahr. Tarifoptimierung nach § 204 VVG, bei gleicher Gesellschaft.</p>
    ${bookingUrl() ? `<p>Termin direkt buchen: ${v2esc(bookingUrl())}</p>` : ''}`;
  document.title = `Ersparnis ${l.name}`; setTimeout(() => { window.print(); document.title = 'Lead-Update'; }, 50);
}
function callFocusBtn() {
  const head = $('#call-dlg .card-head'); if (!head || $('#v2-focus')) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small ghost'; b.id = 'v2-focus'; b.textContent = '🎯 Fokus-Modus';
  b.onclick = () => { $('#call-dlg').classList.toggle('v2-focus'); b.textContent = $('#call-dlg').classList.contains('v2-focus') ? '↙ Normal' : '🎯 Fokus-Modus'; };
  head.appendChild(b);
}

/* ====================== Verbindung prüfen ====================== */
async function v2Check() {
  const d = v2Dialog('<h2>🩺 Verbindung prüfen</h2><p class="muted">Liest dein CRM einmal testweise. Es wird nichts verändert.</p><ul class="v2-check" id="v2-chk"><li>⏳ Prüfe …</li></ul><div class="dlg-actions"><button value="close" class="btn primary">Schließen</button></div>');
  const out = [];
  const ok = (t) => out.push(`<li>✅ ${t}</li>`), bad = (t) => out.push(`<li>⚠️ ${t}</li>`);
  try {
    const data = await loadData();
    if (data.login) bad('Du bist im CRM nicht angemeldet. Bitte anmelden und erneut prüfen.');
    else if (data.error) bad('Leads konnten nicht gelesen werden: ' + data.error);
    else {
      const n = (data.cards || []).length;
      (n ? ok : bad)(`Leads gelesen: ${n}${data.total ? ` von ${data.total}` : ''}`);
      if (data.total && n < data.total - 5) bad('Nicht alle Leads gelesen. Den CRM-Tab beim Aktualisieren nicht wechseln.');
      (data.me && data.me.name ? ok : bad)(data.me && data.me.name ? `Angemeldet als ${data.me.name}` : 'Eigener Name nicht gefunden (Seitenleiste im CRM geändert?)');
      const raws = (data.raws || []).filter(Boolean).length; (raws ? ok : bad)(raws ? `Zusatzdaten je Lead lesbar (${raws})` : 'Zusatzdaten je Lead nicht lesbar');
    }
  } catch (e) { bad('CRM nicht erreichbar: ' + (e.message || e)); }
  try { await loadCrmExtras(true); } catch (e) {}
  (CRMX.dash ? ok : bad)(CRMX.dash ? 'Dashboard-Zahlen lesbar' : 'Dashboard-Zahlen nicht lesbar');
  (CRMX.fu ? ok : bad)(CRMX.fu ? `Wiedervorlagen lesbar (${(CRMX.fu.items || []).length})` : 'Wiedervorlagen nicht lesbar');
  ((CRMX.booking || []).length ? ok : bad)((CRMX.booking || []).length ? `Buchungslinks gefunden (${CRMX.booking.length})` : 'Keine Buchungslinks im CRM-Kalender gefunden');
  const box = activeBox();
  if (box) { try { await mailToken(box, false); ok(`E-Mail verbunden: ${box.email}`); } catch (e) { bad(`E-Mail (${box.email}): bitte neu anmelden`); } }
  else out.push('<li>➖ Kein E-Mail-Postfach verbunden</li>');
  if ($('#v2-chk')) $('#v2-chk').innerHTML = out.join('');
  out.filter((x) => x.includes('⚠️')).length ? toast('Prüfung fertig: Es gibt Hinweise.') : toast('✓ Alles verbunden');
}

/* ====================== Einrichtungsassistent ====================== */
function v2Wizard(step) {
  const S = ['Du', 'CRM', 'Buchungslink', 'Ziele', 'E-Mail'];
  const bar = `<div class="v2-steps">${S.map((_, i) => `<span class="${i <= step ? 'on' : ''}"></span>`).join('')}</div>`;
  const bodies = [
    `<h2>👋 Willkommen im Lead-Cockpit</h2>${bar}<p class="muted">In 5 kurzen Schritten ist alles eingerichtet.</p>
      <label>Dein Vorname (für die Begrüßung)<input id="wz-first" value="${v2esc(settings.firstName)}" placeholder="z. B. Raymond"></label>
      <label>Name unter E-Mails (Signatur)<input id="wz-sender" value="${v2esc(settings.sender || (A && A.me && A.me.name) || '')}" placeholder="z. B. Raymond Poljak"></label>`,
    `<h2>🔗 Dein CRM</h2>${bar}<div class="v2-conn on">${provAv('pkv')}<div class="t"><b>${v2esc(activeConn().name)}</b><span>${A ? `angemeldet${A.me && A.me.name ? ' als ' + v2esc(A.me.name) : ''} · ${A.leads.length} Leads gelesen` : 'noch nicht angemeldet'}</span></div><span>${A ? '✅' : '⚠️'}</span></div>
      <p class="small muted">${A ? 'Passt. Weitere Systeme wie Trello oder HubSpot fügst du oben rechts über das CRM-Symbol hinzu.' : 'Melde dich im CRM an und klicke danach auf „Aktualisieren“.'}</p>${A ? '' : `<a class="btn" href="${CRM_LEADS}" target="_blank" rel="noopener">CRM öffnen</a>`}`,
    `<h2>📅 Dein Buchungslink</h2>${bar}<p class="muted">Steht in jeder Aktions-Mail, damit Kunden selbst einen Termin buchen.</p>
      ${(CRMX.booking || []).length ? `<label>Standard-Link<select id="wz-book">${CRMX.booking.map((b) => `<option value="${v2esc(b.url)}" ${b.url === settings.bookingDefault ? 'selected' : ''}>${v2esc(b.label || b.url)}</option>`).join('')}</select></label>` : '<p class="small">Noch keine Links gefunden. Lege im CRM unter „Kalender“ einen Buchungslink an, dann erscheint er hier.</p>'}`,
    `<h2>🏁 Deine Ziele</h2>${bar}<div class="dlg-grid"><label>Anrufe pro Tag<input id="wz-calls" type="number" min="0" value="${settings.callsPerDay}"></label><label>Termine pro Woche<input id="wz-appts" type="number" min="0" value="${settings.apptsPerWeek}"></label><label>Mandate pro Woche<input id="wz-mand" type="number" min="0" value="${settings.mandatesPerWeek}"></label></div>`,
    `<h2>✉️ E-Mail</h2>${bar}<p class="muted">Mit einem verbundenen Postfach gehen Mails direkt raus und Antworten werden erkannt. Das kannst du auch später oben über ✉️ machen.</p>
      <div class="v2-provs" style="padding:0">${['gmail', 'outlook', 'strato'].map((t) => `<button type="button" data-wz-mail="${t}">${provAv(t)}</button>`).join('')}</div>`,
  ];
  const d = v2Dialog(`${bodies[step]}<div class="dlg-actions">${step ? '<button type="button" class="btn ghost" id="wz-back">Zurück</button>' : '<button value="cancel" class="btn ghost" id="wz-later">Später</button>'}<button type="button" class="btn primary" id="wz-next">${step < 4 ? 'Weiter' : 'Fertig'}</button></div>`);
  const save = async () => {
    if (step === 0) { settings.firstName = $('#wz-first').value.trim(); settings.sender = $('#wz-sender').value.trim(); }
    if (step === 2 && $('#wz-book')) settings.bookingDefault = $('#wz-book').value;
    if (step === 3) { settings.callsPerDay = +$('#wz-calls').value || 0; settings.apptsPerWeek = +$('#wz-appts').value || 0; settings.mandatesPerWeek = +$('#wz-mand').value || 0; }
    await store.set('settings', settings);
  };
  $('#wz-next').onclick = async () => { await save(); if (step < 4) v2Wizard(step + 1); else { settings.v2wiz = Date.now(); await store.set('settings', settings); try { chrome.runtime.sendMessage({ type: 'lu-settings' }); } catch (e) {} d.close(); renderAll(); toast('✓ Eingerichtet'); } };
  $('#wz-back')?.addEventListener('click', async () => { await save(); v2Wizard(step - 1); });
  $('#wz-later')?.addEventListener('click', async () => { settings.v2wiz = Date.now(); await store.set('settings', settings); });
  d.querySelectorAll('[data-wz-mail]').forEach((b) => (b.onclick = async () => { settings.v2wiz = Date.now(); await store.set('settings', settings); d.close(); v2MailDialog(b.dataset.wzMail); }));
}
// Knopf im Einstellungs-Dialog
(() => { const h = $('#settings h2'); if (h) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small ghost'; b.textContent = '🧭 Assistent'; b.style.marginLeft = '10px'; b.onclick = () => { $('#settings').close(); v2Wizard(0); }; h.appendChild(b); } })();
// Nachfass-Plan in den Einstellungen
(() => {
  const ref = $('[name="nfGaps"]')?.closest('label'); if (!ref) return;
  const l = document.createElement('label'); l.innerHTML = 'Nachfass-Folge (Tag:mail/wa/call)<input name="seqPlan" placeholder="1:mail,3:wa,7:call,14:mail">';
  ref.after(l);
  const sp2 = document.createElement('label'); sp2.className = 'check-line'; sp2.innerHTML = '<span><input type="checkbox" name="speedLead"> ⚡ Speed-to-Lead: neue Leads alle 5 Min. prüfen und sofort mit Ton melden</span>';
  const sp3 = document.createElement('label'); sp3.className = 'check-line'; sp3.innerHTML = '<span><input type="checkbox" name="weekly"> 📰 Wochenrückblick freitags um 15 Uhr</span>';
  sp2.after ? setTimeout(() => sp2.after(sp3)) : 0;
  $('[name="watchMin"]')?.closest('label')?.after(sp2);
})();

/* ====================== Synchronisation über Geräte (Chrome-Konto) ====================== */
const SYNC_KEYS = ['settings', 'templates', 'connections'];
const _storeSet = store.set.bind(store);
store.set = async function (k, v) {
  const r = await _storeSet(k, v);
  if (SYNC_KEYS.includes(k)) v2SyncPush(k, v);
  return r;
};
async function v2SyncPush(k, v) {
  try {
    if (!chrome?.storage?.sync) return;
    const val = k === 'settings' ? { ...v, gcalClientId: v.gcalClientId } : v;
    const s = JSON.stringify(val), parts = []; for (let i = 0; i < s.length; i += 3000) parts.push(s.slice(i, i + 3000));
    const ts = Date.now(); const o = { [`${k}#n`]: parts.length, [`${k}#ts`]: ts }; parts.forEach((p, i) => (o[`${k}#${i}`] = p));
    await chrome.storage.sync.set(o);
    const loc = (await chrome.storage.local.get('syncTs')).syncTs || {}; loc[k] = ts; await chrome.storage.local.set({ syncTs: loc });
  } catch (e) { /* zu groß oder Sync aus: lokal bleibt alles erhalten */ }
}
async function v2SyncPull() {
  try {
    if (!chrome?.storage?.sync) return false;
    const loc = (await chrome.storage.local.get('syncTs')).syncTs || {};
    let changed = false;
    for (const k of SYNC_KEYS) {
      const meta = await chrome.storage.sync.get([`${k}#n`, `${k}#ts`]);
      const ts = meta[`${k}#ts`], n = meta[`${k}#n`]; if (!ts || !n || ts <= (loc[k] || 0)) continue;
      const keys = [...Array(n).keys()].map((i) => `${k}#${i}`); const got = await chrome.storage.sync.get(keys);
      const val = JSON.parse(keys.map((x) => got[x] || '').join(''));
      await chrome.storage.local.set({ [k]: val }); loc[k] = ts; changed = true;
    }
    if (changed) await chrome.storage.local.set({ syncTs: loc });
    return changed;
  } catch (e) { return false; }
}

/* ====================== Einhängen in die bestehende Seite ====================== */
const _renderAll = renderAll;
renderAll = function () {
  _renderAll();
  try { v2AfterRender(); } catch (e) { console.error('v2', e); }
};
const _renderChances = renderChances;
renderChances = function (a) { _renderChances(a); try { moveAktion(); dupButtons(); } catch (e) {} };
const _openDraft = openDraft;
openDraft = function (...args) { _openDraft(...args); try { v2DraftOpened(); } catch (e) {} };
const _renderCall = renderCall;
renderCall = function () {
  _renderCall(); callFocusBtn();
  const l = CQ[CI]; if (!l) return;
  try { $('#call-body').insertAdjacentHTML('beforeend', callExtras(l)); bindCallExtras(l); } catch (e) {}
  if (V2.cb && V2.cb.next === l.key) { $('#call-body').insertAdjacentHTML('afterbegin', V2.cb.html); V2.cb = null; }
};
const _callResult = callResult;
callResult = async function (kind) {
  const l = CQ[CI], before = CI;
  if (kind === 'notReached' && l && waNumber(l.phone)) {
    const t = fillTpl(TPL.wa.callback || CALLBACK_WA, l, senderName() || settings.firstName);
    const next = CQ[before + 1];
    V2.cb = next ? { next: next.key, html: `<div class="v2-callback">📭 ${v2esc(l.name)} nicht erreicht: <a class="btn small primary" href="https://wa.me/${waNumber(l.phone)}?text=${encodeURIComponent(t)}" target="_blank" rel="noopener">💬 Rückruf-Bitte per WhatsApp senden</a></div>` } : null;
  }
  await _callResult(kind);
  if (CI === before) V2.cb = null; // nicht weitergegangen (Fehler oder Rückfrage)
};
document.querySelectorAll('#call-actions [data-res]').forEach((b) => (b.onclick = () => callResult(b.dataset.res)));

function v2AfterRender() {
  DUPKEYS = null;
  for (const k of ['seqPlan', 'speedLead', 'weekly', 'msClientId']) if (settings[k] === undefined) settings[k] = DEFAULTS[k];
  // Account-Wechsel automatisch erkennen
  const me = A && A.me && A.me.name;
  if (me) {
    let c = V2.conns.find((x) => isPkv(x) && x.user === me);
    if (!c) { c = V2.conns.find((x) => isPkv(x) && !x.user); if (c) c.user = me; else { c = { id: 'c' + Date.now().toString(36), type: 'site', name: 'PKV-CRM', url: CRM_ORIGIN, user: me }; V2.conns.push(c); } }
    if (!c.active) { V2.conns.forEach((x) => (x.active = x === c)); }
    v2Save('connections', V2.conns);
  }
  moveAktion(); dupButtons(); todayV2Cards(); goalsV2(); renderTermine();
  if (V2.app === 'pipe') renderPipe();
  const it = flatItems(appById(V2.app))[V2.item[V2.app] ?? 0];
  if (V2.app === 'tpl') renderTplView(it?.f || '');
  v2RenderTop(); v2RenderSide();
  if (it && it.go) v2ShowView(it.go[0]); else v2ShowView('today');
  addLeadChips($('main'));
  if (!settings.v2wiz && !v2AfterRender.wiz && !window.__FIXTURE) { v2AfterRender.wiz = true; setTimeout(() => { if (!document.querySelector('dialog[open]')) v2Wizard(0); }, 800); }
  scanReplies(false);
}
new MutationObserver(() => { clearTimeout(addLeadChips.t); addLeadChips.t = setTimeout(() => { addLeadChips($('main')); addCrmLinks($('main')); }, 60); }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });

// Nachrichten aus dem Hintergrund
try { chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'lu-week') { V2.app = 'ausw'; V2.item.ausw = 1; v2Go('ausw'); } }); } catch (e) {}

(async () => {
  v2Shell();
  await v2Load();
  if (await v2SyncPull()) { if (!sessionStorage.getItem('v2synced')) { sessionStorage.setItem('v2synced', '1'); location.reload(); return; } }
  if (A && Object.keys(V2.dupHidden).length) v2Reanalyze();
  v2RenderTop(); v2RenderSide();
  if (/[?&]week\b/.test(location.search)) { V2.app = 'ausw'; V2.item.ausw = 1; }
  if (A) v2AfterRender();
})();
