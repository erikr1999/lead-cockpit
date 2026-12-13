// Lead-Update – Hintergrund: Symbol-Klick, Tagesbericht um 8 Uhr, Erinnerungen, Zahl am Symbol.
const REPORT = () => chrome.runtime.getURL('report.html');
const CRM = 'https://pkv-crm.foxwebpages.com/leads/';
importScripts('parse.js'); // parseCard / analyze für den Stillen Wächter
const DEF = { autoReport: true, autoTime: '08:00', remind: true, remindMin: 15, prep: true, prepMin: 10, evening: true, eveningTime: '18:00',
  watch: true, watchMin: 30, quietWeekend: true, quietFrom: '19:00', quietTo: '07:30', backupRemind: true, speedLead: true, weekly: true };

// ---- Ruhe-Modus: Wochenende und Feierabend ohne Hinweise (eigene Termine erinnern trotzdem) ----
const mins = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
function isQuiet(s, d = new Date()) {
  if (s.quietWeekend && (d.getDay() === 0 || d.getDay() === 6)) return true;
  if (!s.quietFrom || !s.quietTo) return false;
  const n = d.getHours() * 60 + d.getMinutes(), f = mins(s.quietFrom), t = mins(s.quietTo);
  return f > t ? n >= f || n < t : n >= f && n < t;
}
async function notify(id, opt, force) {
  const s = await getSettings();
  if (!force && isQuiet(s)) return;
  chrome.notifications.create(id, opt);
}
const getSettings = async () => ({ ...DEF, ...((await chrome.storage.local.get('settings')).settings || {}) });

async function openReport(auto, query) {
  const url = REPORT();
  const tabs = await chrome.tabs.query({ url: url + '*' });
  if (query) { // z. B. Leitfaden vor einem Termin oder Tagesabschluss: Bericht nach vorne holen
    if (tabs.length) {
      // offenen Bericht NICHT neu laden (sonst gehen z. B. ein laufender Anruf-Modus oder ein Entwurf verloren)
      const q = new URLSearchParams(query), g = q.get('guide');
      chrome.runtime.sendMessage(g ? { type: 'lu-guide', key: g } : q.has('backup') ? { type: 'lu-backup' } : q.has('week') ? { type: 'lu-week' } : { type: 'lu-evening' }).catch(() => {});
      await chrome.tabs.update(tabs[0].id, { active: true }); await chrome.windows.update(tabs[0].windowId, { focused: true });
    } else await chrome.tabs.create({ url: url + query, active: true });
    return;
  }
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, auto ? { url: url + '?auto' } : { active: true });
    if (!auto) { await chrome.windows.update(tabs[0].windowId, { focused: true }); chrome.tabs.reload(tabs[0].id); }
  } else {
    await chrome.tabs.create({ url: auto ? url + '?auto' : url, active: !auto });
  }
}
chrome.action.onClicked.addListener(() => openReport(false));

// ---- Tagesbericht automatisch ----
function nextAt(hhmm) {
  const [h, m] = (hhmm || '08:00').split(':').map(Number);
  const d = new Date(); d.setHours(h || 0, m || 0, 0, 0);
  if (d <= new Date()) d.setDate(d.getDate() + 1);
  return d.getTime();
}
async function scheduleDaily() {
  const s = await getSettings();
  await chrome.alarms.clear('daily'); await chrome.alarms.clear('evening');
  // ohne festen 24-h-Takt: nach jedem Auslösen neu planen, damit die Uhrzeit auch nach der Zeitumstellung stimmt
  if (s.autoReport) chrome.alarms.create('daily', { when: nextAt(s.autoTime) });
  if (s.evening) chrome.alarms.create('evening', { when: nextAt(s.eveningTime) });
  await chrome.alarms.clear('watch'); await chrome.alarms.clear('backupRemind');
  const wm = s.speedLead ? 5 : Math.max(15, s.watchMin || 30); // Speed-to-Lead: alle 5 Minuten
  if (s.watch || s.speedLead) chrome.alarms.create('watch', { delayInMinutes: wm, periodInMinutes: wm });
  await chrome.alarms.clear('weekly');
  if (s.weekly) chrome.alarms.create('weekly', { when: nextFriday() });
  if (s.backupRemind) chrome.alarms.create('backupRemind', { when: nextAt('14:00') });
}
// Freitag 15 Uhr: Wochenrückblick
function nextFriday() { const d = new Date(); d.setHours(15, 0, 0, 0); while (d.getDay() !== 5 || d <= new Date()) d.setDate(d.getDate() + 1); return d.getTime(); }
// Wenn Chrome um 8 Uhr noch aus war: beim Start nachholen (einmal pro Tag)
async function catchUp() {
  const s = await getSettings();
  if (!s.autoReport) return;
  const today = new Date().toDateString();
  const { lastAuto } = await chrome.storage.local.get('lastAuto');
  const [h, m] = s.autoTime.split(':').map(Number);
  const due = new Date(); due.setHours(h, m, 0, 0);
  if (s.quietWeekend && [0, 6].includes(new Date().getDay())) return;
  if (lastAuto !== today && new Date() >= due && new Date().getHours() < 18) { await chrome.storage.local.set({ lastAuto: today }); openReport(true); }
}

// ---- Erinnerungen & Zahl am Symbol ----
async function scheduleReminders() {
  const s = await getSettings();
  const { reminders } = await chrome.storage.local.get('reminders');
  const items = (reminders && reminders.items) || [];
  for (const a of await chrome.alarms.getAll()) if (a.name.startsWith('rem|') || a.name.startsWith('prep|')) await chrome.alarms.clear(a.name);
  const now = Date.now();
  if (s.remind) for (const it of items) {
    const when = it.at - (s.remindMin || 15) * 60000;
    if (when > now && it.at - now < 8 * 864e5) chrome.alarms.create(`rem|${it.kind}|${it.at}|${it.key}`, { when });
  }
  if (s.prep) for (const it of items) {
    const when = it.at - (s.prepMin || 10) * 60000;
    if (it.kind === 'Termin' && when > now && it.at - now < 8 * 864e5) chrome.alarms.create(`prep|${it.at}|${it.key}`, { when });
  }
  updateBadge(items);
}
function updateBadge(items) {
  const now = new Date(), end = new Date(now); end.setHours(23, 59, 59, 999);
  const n = items.filter((it) => it.at <= +end && (it.at >= new Date(now.toDateString()).getTime() || it.kind === 'Wiedervorlage')).length;
  chrome.action.setBadgeText({ text: n ? String(n) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
  chrome.action.setTitle({ title: n ? `Lead-Update öffnen – ${n} heute fällig oder überfällig` : 'Lead-Update öffnen' });
}

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === 'daily' || a.name === 'evening') scheduleDaily();
  if (a.name === 'backupRemind') { scheduleDaily(); backupReminder(); return; }
  if (a.name === 'watch') { watchCrm(); return; }
  if (a.name === 'weekly') { scheduleDaily(); notify('weekly', { type: 'basic', iconUrl: 'icons/icon128.png', title: '📰 Dein Wochenrückblick ist da', message: 'Klicken: Anrufe, Termine, Abschlüsse dieser Woche und wen du nächste Woche zuerst anrufst.' }); return; }
  if (a.name === 'daily') {
    if ((await getSettings()).quietWeekend && [0, 6].includes(new Date().getDay())) return; // Wochenende: kein automatischer Bericht
    const { lastAuto } = await chrome.storage.local.get('lastAuto');
    if (lastAuto === new Date().toDateString()) return; // heute schon geöffnet (z. B. beim Start nachgeholt)
    await chrome.storage.local.set({ lastAuto: new Date().toDateString() }); openReport(true); return;
  }
  if (a.name === 'evening') {
    const d = new Date().getDay(); if (d === 0 || d === 6) return;
    notify('evening', { type: 'basic', iconUrl: 'icons/icon128.png', title: '🌙 Zeit für deinen Tagesabschluss', message: 'Klicken: Was du heute geschafft hast und wen du morgen zuerst anrufst.' });
    return;
  }
  if (a.name.startsWith('prep|')) {
    const [, , key] = a.name.split('|');
    openReport(false, '?guide=' + encodeURIComponent(key));
    return;
  }
  if (a.name === 'midnight') { scheduleMidnight(); const { reminders } = await chrome.storage.local.get('reminders'); updateBadge((reminders && reminders.items) || []); return; }
  if (a.name.startsWith('rem|')) {
    const [, kind, at, key] = a.name.split('|');
    const { reminders } = await chrome.storage.local.get('reminders');
    const it = ((reminders && reminders.items) || []).find((x) => x.key === key && String(x.at) === at);
    if (!it) return;
    const time = new Date(it.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    notify('n|' + (it.id || ''), {
      type: 'basic', iconUrl: 'icons/icon128.png', priority: 2,
      title: `${kind} um ${time}: ${it.name}`,
      message: [it.with ? 'mit ' + it.with : '', it.phone].filter(Boolean).join(' · ') || 'Klicken, um den Lead im CRM zu öffnen.',
    }, kind === 'Termin'); // an eigene Termine wird auch im Ruhe-Modus erinnert
  }
});
chrome.notifications.onClicked.addListener((id) => {
  if (id === 'evening') { openReport(false, '?evening'); chrome.notifications.clear(id); return; }
  if (id === 'weekly') { openReport(false, '?week'); chrome.notifications.clear(id); return; }
  if (id === 'backup') { openReport(false, '?backup'); chrome.notifications.clear(id); return; }
  const leadId = id.startsWith('n|') ? id.slice(2) : '';
  if (leadId) chrome.tabs.create({ url: CRM + leadId }); else openReport(false);
  chrome.notifications.clear(id);
});

chrome.runtime.onMessage.addListener((m) => {
  if (m?.type === 'lu-reminders') scheduleReminders();
  if (m?.type === 'lu-settings') { scheduleDaily(); scheduleReminders(); }
  if (m?.type === 'lu-report-done') notify('n|', { type: 'basic', iconUrl: 'icons/icon128.png', title: '☀️ Dein Tagesbericht ist fertig', message: m.text || 'Klicken zum Öffnen.' });
});

function scheduleMidnight() { const mid = new Date(); mid.setHours(24, 0, 5, 0); chrome.alarms.create('midnight', { when: mid.getTime() }); }
function setup() { scheduleDaily(); scheduleReminders(); scheduleMidnight(); }
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(() => { setup(); catchUp(); });

// ---- Freitags: Erinnerung ans Komplett-Backup (wenn das letzte älter als 6 Tage ist) ----
async function backupReminder() {
  if (new Date().getDay() !== 5) return;
  const { detailsTs = 0 } = await chrome.storage.local.get('detailsTs');
  if (Date.now() - detailsTs < 6 * 864e5) return;
  notify('backup', { type: 'basic', iconUrl: 'icons/icon128.png', title: '💾 Zeit fürs Wochen-Backup', message: 'Klicken: Komplett-Backup starten (etwa 10 Minuten). Sichert alle Notizen und verbessert Leitfaden und Prognose.' });
}

// ---- Stiller Wächter: offenen CRM-Tab im Hintergrund prüfen und Wichtiges sofort melden ----
async function watchCrm() {
  const s = await getSettings();
  if (!(s.watch || s.speedLead) || isQuiet(s)) return;
  const tabs = await chrome.tabs.query({ url: 'https://pkv-crm.foxwebpages.com/*' });
  const tab = tabs.find((t) => { try { return new URL(t.url).pathname.replace(/\/$/, '') === '/leads'; } catch (e) { return false; } });
  if (!tab) return; // nur wenn das CRM ohnehin offen ist – es wird nichts neu geöffnet
  if (tab.active) { const w = await chrome.windows.get(tab.windowId).catch(() => null); if (w && w.focused) return; } // nicht stören, während du im CRM arbeitest
  let data;
  try { [{ result: data }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractFromPage, world: 'MAIN' }); } catch (e) { return; }
  if (!data || !data.cards || !data.cards.length || data.complete === false) return; // unvollständig gelesen (Tab im Hintergrund gebremst): nichts überschreiben
  const leads = data.cards.map((t, i) => ({ ...parseCard(t), id: (data.ids || [])[i] || null }));
  const { watchSnap } = await chrome.storage.local.get('watchSnap');
  const cur = {};
  for (const l of leads) cur[l.key] = [l.status, l.lastAct || '', l.name, l.id, l.nextAppt ? l.nextAppt.getTime() : 0];
  await chrome.storage.local.set({ watchSnap: { ts: Date.now(), leads: cur }, lastData: { ts: Date.now(), data } });
  if (!watchSnap || !watchSnap.leads) return; // erster Lauf: nur merken
  const hot = [];
  for (const [k, v] of Object.entries(cur)) {
    const p = watchSnap.leads[k];
    const when = (t) => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    if (!p) { hot.push({ id: v[3], t: v[4] ? `📅 Neuer Lead mit Termin: ${v[2]} am ${when(v[4])} – vermutlich über deinen Buchungslink` : `Neuer Lead: ${v[2]}` }); continue; }
    // neuer oder verschobener Termin (z. B. selbst über den Buchungslink eingetragen)
    if (v[4] && p[4] !== undefined && v[4] !== p[4] && v[4] > Date.now()) { hot.push({ id: v[3], t: `📅 ${p[4] ? 'Termin verschoben' : 'Neuer Termin'}: ${v[2]} am ${when(v[4])}${/buch|booking/i.test(v[1]) ? ' (über deinen Buchungslink)' : ''}` }); continue; }
    if (/angesehen/i.test(v[1]) && v[1] !== p[1]) hot.push({ id: v[3], t: `${v[2]} hat die Vollmacht gerade angesehen – jetzt anrufen!` });
    else if (v[0] !== p[0] && ['Angebot erhalten', 'Mandat zurück', 'Erreicht', 'Termin vereinbart', 'Beratungstermin'].includes(v[0])) hot.push({ id: v[3], t: `${v[2]}: ${p[0]} → ${v[0]}` });
  }
  for (const h of hot.slice(0, 3)) {
    const fresh = /^Neuer Lead:/.test(h.t); // Speed-to-Lead: bleibt stehen, bis du klickst
    notify('n|' + (h.id || ''), { type: 'basic', iconUrl: 'icons/icon128.png', priority: 2, requireInteraction: fresh && s.speedLead, silent: false, title: fresh ? '⚡ Neuer Lead: jetzt anrufen' : '👀 Lead-Update', message: fresh ? h.t.replace(/^Neuer Lead: /, '') + ' · Wer in den ersten 5 Minuten anruft, erreicht deutlich mehr.' : h.t });
  }
  if (hot.length > 3) notify('n|', { type: 'basic', iconUrl: 'icons/icon128.png', title: '👀 Lead-Update', message: `… und ${hot.length - 3} weitere Neuigkeiten. Klicken zum Öffnen.` });
}

// ---- 2.3: eigene Erinnerungen (Rückruf mit Uhrzeit, Nachricht später senden). Nur Hinweis auf dem Bildschirm, nichts ans CRM. ----
chrome.alarms.onAlarm.addListener(async (a) => {
  if (!a.name.startsWith('cb|')) return;
  const { cbRem = {} } = await chrome.storage.local.get('cbRem');
  const it = cbRem[a.name]; if (!it) return;
  notify(a.name, { type: 'basic', iconUrl: 'icons/icon128.png', priority: 2, title: it.title || '⏰ Erinnerung', message: it.msg || 'Klicken, um das Cockpit zu öffnen.' }, true);
  delete cbRem[a.name]; await chrome.storage.local.set({ cbRem });
});
