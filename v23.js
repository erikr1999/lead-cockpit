/* Lead-Cockpit 2.3 – großes Update (48 Punkte). Alles lokal, ins CRM nur per Klick wie bisher.
 * Teil 1: Sicherheit, Telefonieren, Termine & Angebote, Auswertung. Teil 2 und 3 weiter unten. */

Object.assign(DEFAULTS, {
  undoSec: 0, newLeadsTop: true, pauseHint: true, quietGuard: true, offerNf: true, tplStats: true, fontScale: '100', startApp: '',
  ampel: true, success: true, tzHint: true, dictPunct: true, autoBackup: true, coach: true, callFrom: '08:00', callTo: '20:00',
});
const V23 = { personal: {}, tags: {}, paused: {}, offerNf: {}, tplLog: [], clip: [], checks: {}, plans: [], seen: null, pending: null, lastAct: Date.now(), pauseWarned: false, needs: {} };
// Lieblings-Ansicht beim Start (muss vor dem ersten Zeichnen gesetzt sein)
(() => { const sa = pref.get('startApp', ''); if (sa && typeof V2 !== 'undefined') { V2.app = sa; } })();
async function v23Load() {
  for (const [k, d] of [['personal', {}], ['tags', {}], ['paused', {}], ['offerNf', {}], ['tplLog', []], ['clip', []], ['checks', {}], ['plans', []], ['needs', {}]]) V23[k] = await store.get('v23_' + k, d);
  V23.seen = await store.get('seenKeys', null);
}
const s23 = (k) => store.set('v23_' + k, V23[k]);
function v23Defaults() { for (const k of Object.keys(DEFAULTS)) if (settings[k] === undefined) settings[k] = DEFAULTS[k]; }
const beep = (f = 880, ms = 160) => { try { const c = new (window.AudioContext || window.webkitAudioContext)(); const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = f; o.connect(g); g.connect(c.destination); g.gain.value = 0.08; o.start(); setTimeout(() => { o.stop(); c.close(); }, ms); } catch (e) {} };
const isPausedLead = (l) => !!(V23.paused[l.key] && V23.paused[l.key] > Date.now());
const hhmm = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

/* ====================== A1 Backup erweitert (+ automatisches Abend-Backup) ====================== */
const BK_KEYS = ['settings', 'templates', 'mynotes', 'checklists', 'dlLists', 'dlLog', 'dlNfr', 'objUse', 'lossReasons', 'tasks', 'dlViews', 'scripts', 'callBlocks', 'badNums', 'dayLog', 'connections', 'referrals', 'leadDates', 'seqState', 'listPrices', 'increases', 'dupHidden', 'archived', 'dismissed',
  'v23_personal', 'v23_tags', 'v23_paused', 'v23_offerNf', 'v23_tplLog', 'v23_checks', 'v23_plans', 'v23_needs'];
const blobTo64 = (b) => new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function cockpitBackup(withDocs) {
  const out = { app: 'Lead-Cockpit', version: chrome.runtime?.getManifest?.().version || '', ts: Date.now(), data: {} };
  for (const k of BK_KEYS) out.data[k] = await store.get(k, null);
  if (withDocs) { try { const all = (await docTx('readonly', (s) => s.getAll())) || []; out.docs = []; for (const d of all) out.docs.push({ ...d, blob: await blobTo64(d.blob) }); } catch (e) { out.docs = []; } }
  return out;
}
async function backupDownload() {
  const b = await cockpitBackup(true); const blob = new Blob([JSON.stringify(b)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `Lead-Cockpit-Backup_${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
  toast('💾 Cockpit-Backup gespeichert (Listen, Aufgaben, Skripte, Notizen, Dokumente)');
}
async function backupRestore(file) {
  try {
    const b = JSON.parse(await file.text()); if (b.app !== 'Lead-Cockpit' || !b.data) throw new Error('Keine Cockpit-Backup-Datei');
    for (const [k, v] of Object.entries(b.data)) if (v != null && BK_KEYS.includes(k)) await store.set(k, v);
    for (const d of b.docs || []) { const blob = await (await fetch(d.blob)).blob(); await docTx('readwrite', (s) => s.put({ ...d, blob })); }
    toast('✓ Backup eingespielt. Seite wird neu geladen …'); setTimeout(() => location.reload(), 900);
  } catch (e) { toast('Einspielen hat nicht geklappt: ' + (e.message || e)); }
}
async function autoBackup() {
  if (!settings.autoBackup || window.__FIXTURE) return;
  const day = new Date().toISOString().slice(0, 10); const last = await store.get('cbLast', ''); if (last === day || new Date().getHours() < 17) return;
  const b = await cockpitBackup(false); const all = await store.get('cockpitBackups', {}); all[day] = b; for (const k of Object.keys(all).sort().slice(0, -7)) delete all[k];
  await store.set('cockpitBackups', all); await store.set('cbLast', day);
  try { const h = await getBackupDir(); if (h && (await dirPermission(h, false))) { const fh = await h.getFileHandle(`Lead-Cockpit-Backup_${day}.json`, { create: true }); const w = await fh.createWritable(); await w.write(JSON.stringify(await cockpitBackup(true))); await w.close(); } } catch (e) {}
}

/* ====================== A2 Selbsttest (liest nur) ====================== */
function readQuality(a) {
  const n = a.leads.length || 1, pc = (f) => Math.round((a.leads.filter(f).length / n) * 100);
  return { n: a.leads.length, phone: pc((l) => l.phone), status: pc((l) => l.status && l.status !== '?'), premium: pc((l) => l.premium), list: pc((l) => l.list), act: pc((l) => l.lastWhen) };
}
async function qualityWatch(a) {
  if (!a || !a.leads.length || window.__FIXTURE) return;
  const q = readQuality(a); const hist = await store.get('readQ', []);
  const prev = hist.slice(-5); V23.qWarn = '';
  if (prev.length >= 2) {
    const avg = (k) => prev.reduce((s, x) => s + x[k], 0) / prev.length;
    const bad = ['phone', 'status', 'premium', 'list', 'act'].filter((k) => avg(k) - q[k] >= 30);
    if (bad.length) V23.qWarn = `Das CRM liest sich anders als sonst (${bad.join(', ')} fehlt bei vielen Leads). Vielleicht hat sich die CRM-Seite geändert. Bitte „🧪 Selbsttest“ machen.`;
  }
  hist.push({ ts: Date.now(), ...q }); await store.set('readQ', hist.slice(-30));
}
async function selfTest() {
  await v2Check();
  const q = A ? readQuality(A) : null; const box = $('#v2-chk'); if (!box || !q) return;
  const li = (ok, t) => `<li>${ok ? '✅' : '⚠️'} ${t}</li>`;
  box.insertAdjacentHTML('beforeend', li(q.phone >= 60, `Telefonnummer gelesen bei ${q.phone} %`) + li(q.status >= 95, `Status gelesen bei ${q.status} %`) + li(q.premium >= 30, `Beitrag gelesen bei ${q.premium} %`) + li(q.list >= 50, `Leadquelle gelesen bei ${q.list} %`) + li(q.act >= 70, `Letzte Aktivität gelesen bei ${q.act} %`) + li(!!$('#call-dlg'), 'Anruf-Modus bereit') + `<li>➖ Es wurde nichts ins CRM geschrieben.</li>`);
}

/* ====================== A3 Rückgängig vor dem Eintragen ====================== */
const _callResult23 = callResult;
callResult = async function (kind) {
  const l = CQ[CI]; if (!l) return _callResult23(kind);
  V23.lastAct = Date.now(); V23.pauseWarned = false;
  if (V23.pending) { if (kind === 'skip') return; clearTimeout(V23.pending.t); const p = V23.pending; V23.pending = null; $('#v23-undo')?.remove(); await _callResult23(p.kind); return; }
  const sec = +settings.undoSec || 0;
  if (sec > 0 && kind !== 'skip' && l.id) {
    const box = document.createElement('div'); box.id = 'v23-undo'; box.className = 'v23-undo';
    box.innerHTML = `⏳ „${esc(RES_LABEL[kind] || kind)}“ wird in <b id="v23-undo-s">${sec}</b> s ins CRM eingetragen. <button type="button" class="btn small" id="v23-undo-x">↩︎ Rückgängig</button><button type="button" class="btn small primary" id="v23-undo-go">Jetzt eintragen</button>`;
    $('#call-actions').before(box);
    let left = sec; const iv = setInterval(() => { left--; const s = $('#v23-undo-s'); if (s) s.textContent = left; }, 1000);
    const fire = async () => { clearInterval(iv); const p = V23.pending; V23.pending = null; box.remove(); if (p) await _callResult23(p.kind); };
    V23.pending = { kind, t: setTimeout(fire, sec * 1000) };
    $('#v23-undo-x').onclick = () => { clearTimeout(V23.pending?.t); clearInterval(iv); V23.pending = null; box.remove(); toast('↩︎ Nichts eingetragen'); };
    $('#v23-undo-go').onclick = () => { clearTimeout(V23.pending?.t); fire(); };
    return;
  }
  await _callResult23(kind);
  if (kind === 'termin' && settings.success) successMoment();
};
document.querySelectorAll('#call-actions [data-res]').forEach((b) => (b.onclick = () => callResult(b.dataset.res)));

/* ====================== B4 Rückruf mit Uhrzeit / G25 später senden: Bildschirm-Erinnerung ====================== */
async function remindAt(ts, title, msg) {
  const name = `cb|${ts}|${Math.random().toString(36).slice(2, 6)}`;
  const all = await store.get('cbRem', {}); all[name] = { title, msg }; await store.set('cbRem', all);
  try { chrome.alarms.create(name, { when: Math.max(ts, Date.now() + 60000) }); } catch (e) {}
  return name;
}
const nextWork = (h = 10) => { const d = new Date(Date.now() + 864e5); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); d.setHours(h, 0, 0, 0); return d; };
const cbDefault = () => { const d = new Date(Date.now() + 2 * 3600e3); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0); return d.getHours() * 60 + d.getMinutes() <= hhmm(settings.callTo || '20:00') - 30 && d.getHours() >= 8 && d.getDay() % 6 ? d : nextWork(10); };
const isoLocal = (d) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
async function callbackAt(l, dtv) {
  const d = new Date(dtv); if (isNaN(d)) { toast('Bitte Datum und Uhrzeit wählen.'); return; }
  const when = `${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })} um ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
  await remindAt(+d - 2 * 60000, `⏰ Rückruf: ${l.name}`, `${when} · ${l.phone || ''}`);
  taskAdd(l.key, `⏰ Rückruf ${when}`, +d, false);
  const n = $('#call-note'); if (n && !n.value.trim()) n.value = `Rückruf am ${when} gewünscht`;
  toast(`⏰ Erinnerung für ${when} gesetzt. Jetzt ein Ergebnis wählen.`);
}

/* ====================== B5 Notiz-Vorschläge, B9 Ruhezeiten, N46 Zeitzone, F23 Merkzettel ====================== */
const NOTE_SUGG = ['Mailbox, Rückruf-Bitte per WhatsApp geschickt', 'Erreicht, hat Interesse und schickt die Unterlagen', 'Termin vereinbart, Bestätigung per WhatsApp geschickt', 'Hat gerade keine Zeit, ruft zurück', 'Ist zufrieden mit dem Tarif, kein Bedarf', 'Wartet noch auf das Erhöhungsschreiben', 'Unterlagen per Mail geschickt'];
const HOLI = (y) => { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, L = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * L) / 451), mo = Math.floor((h + L - 7 * m + 114) / 31), da = ((h + L - 7 * m + 114) % 31) + 1; const ea = new Date(y, mo - 1, da); const off = (n) => new Date(+ea + n * 864e5).toDateString();
  return [new Date(y, 0, 1), new Date(y, 4, 1), new Date(y, 9, 3), new Date(y, 11, 25), new Date(y, 11, 26)].map((x) => x.toDateString()).concat([off(-2), off(1), off(39), off(50)]); };
function quietNow(d = new Date()) {
  if (!settings.quietGuard) return '';
  const m = d.getHours() * 60 + d.getMinutes();
  if (d.getDay() === 0) return 'Heute ist Sonntag';
  if (HOLI(d.getFullYear()).includes(d.toDateString())) return 'Heute ist ein Feiertag';
  if (m < hhmm(settings.callFrom)) return `Vor ${settings.callFrom} Uhr`;
  if (m >= hhmm(settings.callTo)) return `Nach ${settings.callTo} Uhr`;
  return '';
}
const TZ = [['1', 'America/New_York', 'USA/Kanada (Ostküste)'], ['44', 'Europe/London', 'Großbritannien'], ['351', 'Europe/Lisbon', 'Portugal'], ['353', 'Europe/Dublin', 'Irland'], ['90', 'Europe/Istanbul', 'Türkei'], ['7', 'Europe/Moscow', 'Russland'], ['971', 'Asia/Dubai', 'VAE'], ['66', 'Asia/Bangkok', 'Thailand'], ['61', 'Australia/Sydney', 'Australien'], ['30', 'Europe/Athens', 'Griechenland'], ['40', 'Europe/Bucharest', 'Rumänien'], ['359', 'Europe/Sofia', 'Bulgarien'], ['380', 'Europe/Kyiv', 'Ukraine'], ['358', 'Europe/Helsinki', 'Finnland'], ['972', 'Asia/Jerusalem', 'Israel'], ['86', 'Asia/Shanghai', 'China'], ['55', 'America/Sao_Paulo', 'Brasilien']];
function tzHint(l) {
  if (!settings.tzHint || !l.phone) return '';
  const p = l.phone.replace(/\s/g, ''); const m = p.match(/^(?:\+|00)(\d{1,3})/); if (!m) return '';
  const hit = TZ.filter(([c]) => m[1].startsWith(c)).sort((a, b) => b[0].length - a[0].length)[0]; if (!hit) return '';
  const t = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: hit[1] });
  return `🌍 Nummer aus ${hit[2]}: dort ist es jetzt ${t} Uhr.`;
}

/* ====================== F20 Beitrags-Rechner, F22 Bedarfsanalyse ====================== */
function calcBox(l) {
  if (!l.premium) return '';
  const x = increaseFor(l.insurer, INCR); const pct = x && x.n ? x.n : INCREASE_MARKET.pct;
  const inc = l.premium * pct / 100; const neu = l.premium + inc;
  const lo = Math.round(neu * 0.10), hi = Math.round(neu * 0.30);
  return `<div class="v23-calc"><b>💶 Beitrags-Rechner</b> <span class="muted small">(grobe Schätzung, kein Angebot)</span>
    <div>Heute <b>${eur(l.premium)}</b> · mit Erhöhung 2027 (${pct.toLocaleString('de-DE')} %${x && x.n ? '' : ', Marktschnitt'}) etwa <b>${eur(Math.round(neu))}</b>, also <b>${eur(Math.round(inc * 12))}</b> mehr im Jahr.</div>
    <div>Mit Tarifoptimierung nach § 204 VVG oft <b>${eur(lo)} bis ${eur(hi)}</b> im Monat weniger, das wären <b>${eur(lo * 12)} bis ${eur(hi * 12)}</b> im Jahr.</div></div>`;
}
const NEEDS = [['beitrag', 'Beitrag im Monat (€)', 'text'], ['sb', 'Selbstbeteiligung (€)', 'text'], ['leist', 'Wichtige Leistungen', ['Zahn', 'Brille', 'Einbettzimmer', 'Chefarzt', 'Heilpraktiker', 'Krankentagegeld']], ['beh', 'Größere Behandlungen zuletzt?', ['nein', 'ja']], ['brief', 'Erhöhungsschreiben schon da?', ['ja', 'nein', 'kommt noch']], ['wann', 'Entscheidung bis', 'text'], ['wer', 'Entscheidet mit', 'text']];
function needsPanel(l) {
  const v = V23.needs[l.key] || {};
  return `<details class="v23-needs"><summary>📋 Bedarfsanalyse</summary><div class="v23-needs-g">${NEEDS.map(([k, t, o]) => Array.isArray(o)
    ? `<div><span class="small muted">${t}</span><div class="chips">${o.map((x) => `<button type="button" class="chip ${(v[k] || []).includes(x) ? 'on' : ''}" data-need="${k}" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`
    : `<label class="small">${t}<input data-need-in="${k}" value="${esc(v[k] || '')}"></label>`).join('')}</div>
    <button type="button" class="btn small" id="v23-needs-note">In die Notiz übernehmen</button></details>`;
}
function needsText(l) {
  const v = V23.needs[l.key] || {}; const p = [];
  if (v.beitrag) p.push(`Zahlt aktuell ${v.beitrag} € im Monat`);
  if (v.sb) p.push(`Selbstbeteiligung ${v.sb} €`);
  if ((v.leist || []).length) p.push(`Wichtig sind ${v.leist.join(', ')}`);
  if ((v.beh || []).length) p.push(v.beh.includes('ja') ? 'Hatte zuletzt größere Behandlungen' : 'Keine größeren Behandlungen');
  if ((v.brief || []).length) p.push(v.brief.includes('ja') ? 'Erhöhungsschreiben liegt vor' : v.brief.includes('kommt noch') ? 'Erhöhungsschreiben kommt noch' : 'Noch kein Erhöhungsschreiben');
  if (v.wer) p.push(`Entscheidet zusammen mit ${v.wer}`);
  if (v.wann) p.push(`Möchte bis ${v.wann} entscheiden`);
  return p.length ? p.join('. ') + '.' : '';
}

/* ====================== G24 Varianten, G26 Sprachnachricht ====================== */
const WA_VAR = {
  unreached: ['{anrede}, hier ist {absender}. Ich habe gerade versucht, Sie wegen Ihrer privaten Krankenversicherung zu erreichen. Wann passt es Ihnen für ein kurzes Telefonat?',
    '{anrede}, {absender} hier. Ich wollte Ihnen kurz zeigen, wie Sie bei {gesellschaft} Beitrag sparen können. Wann erreiche ich Sie am besten?',
    'Hallo, hier ist {absender}. Leider habe ich Sie telefonisch nicht erreicht. Sie können sich hier direkt einen Termin aussuchen: {buchungslink}'],
  callback: ['{anrede}, hier ist {absender}. Ich habe es gerade telefonisch versucht. Passt Ihnen ein Rückruf heute Nachmittag oder lieber morgen?',
    '{anrede}, {absender} hier. Schade, dass es gerade nicht geklappt hat. Wann darf ich mich noch einmal melden?',
    '{anrede}, hier ist {absender}. Ich melde mich wegen Ihrer Krankenversicherung. Hier können Sie sich bequem einen Termin aussuchen: {buchungslink}'],
  thanks: ['{anrede}, vielen Dank für das nette Gespräch heute. Wie besprochen melde ich mich mit den nächsten Schritten. Viele Grüße, {absender}',
    '{anrede}, danke für Ihre Zeit! Bei Fragen erreichen Sie mich jederzeit hier. Beste Grüße, {absender}',
    '{anrede}, schön, dass es mit dem Gespräch geklappt hat. Ich kümmere mich jetzt um alles Weitere. Viele Grüße, {absender}'],
  offer: ['{anrede}, hier ist {absender}. Haben Sie schon in Ruhe auf Ihr Angebot schauen können? Ich erkläre es Ihnen gern kurz am Telefon.',
    '{anrede}, {absender} hier. Gibt es zu Ihrem Angebot noch Fragen? Oft lässt sich das in fünf Minuten klären.',
    '{anrede}, kurze Nachfrage von {absender}: Passt das Angebot für Sie? Wenn ja, bereite ich alles vor.'],
};
const VOICE = {
  ne: 'Hallo {name}, hier ist {absender}. Ich habe ein paarmal versucht, Sie zu erreichen. Es geht um Ihren Beitrag bei {gesellschaft}, da lässt sich oft einiges sparen, ohne dass Sie die Gesellschaft wechseln. Schreiben Sie mir einfach kurz, wann es Ihnen passt. Danke und bis bald!',
  offer: 'Hallo {name}, hier ist {absender}. Ihr Angebot ist da und sieht wirklich gut aus. Melden Sie sich gern kurz, dann gehen wir es in fünf Minuten zusammen durch.',
  rueckhol: 'Hallo {name}, {absender} hier. Wir hatten vor einiger Zeit gesprochen. Weil viele Gesellschaften zum Januar wieder erhöhen, wollte ich mich noch einmal melden. Wenn Sie mögen, schauen wir uns das unverbindlich an.',
};
const varKey = (l) => (/Angebot|Mandat/.test(l.status) ? 'offer' : OPEN_UNREACHED.includes(l.status) ? 'callback' : 'unreached');
const fillV = (t, l) => fillTpl(t, l, senderName() || settings.firstName);
function waVariants(l, key) {
  const n = waNumber(l.phone); if (!n) return '';
  return (WA_VAR[key || varKey(l)] || []).map((t, i) => `<a class="chip" href="https://wa.me/${n}?text=${encodeURIComponent(fillV(t, l))}" target="_blank" rel="noopener" data-tpl="${esc((key || varKey(l)) + ' ' + (i + 1))}" title="${esc(fillV(t, l))}">💬 Variante ${i + 1}</a>`).join('');
}

/* ====================== Anruf-Modus erweitern (B4, B5, B9, F20, F22, F23, G24, G26, H29, N45, N46) ====================== */
const _renderCall23 = renderCall;
renderCall = function () {
  _renderCall23(); v23Defaults(); V23.lastAct = Date.now(); V23.pauseWarned = false;
  const l = CQ[CI]; if (!l) return;
  if (DL.running) pref.set('dlResume', { id: DL.running, k: l.key, ts: Date.now() });
  if (DL.running && settings.dlCopy && l.phone) clipPush(l);
  const q = quietNow(); const tz = tzHint(l); const pers = V23.personal[l.key];
  const top = `${q ? `<div class="v23-warn">🌙 ${esc(q)}: Ruhezeit. Lieber eine Nachricht schreiben oder später anrufen.</div>` : ''}${tz ? `<div class="v23-info">${esc(tz)}</div>` : ''}
    <div class="v23-pers ${pers ? '' : 'empty'}">📌 <span id="v23-pers-t">${pers ? esc(pers) : 'Merkzettel: persönliche Details (Hobby, Familie, Urlaub …)'}</span> <button type="button" class="linkish small" id="v23-pers-edit">${pers ? 'ändern' : 'hinzufügen'}</button></div>`;
  const head = $('#call-body .call-head'); if (head) head.insertAdjacentHTML('afterend', top);
  const sugg = `<div class="v23-sugg"><span class="small muted">Vorschlag:</span> ${NOTE_SUGG.map((t) => `<button type="button" class="chip" data-sugg="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
  const sn = $('#call-body .snips'); if (sn) sn.insertAdjacentHTML('afterend', sugg);
  const extra = `<details class="v23-call" ${V23.toolsOpen ? 'open' : ''}><summary>🧰 Werkzeuge: Rückruf mit Uhrzeit, WhatsApp-Varianten, Rechner, Bedarfsanalyse, Pausieren, Übergabe</summary>
    ${calcBox(l)}
    <div class="chips">${waVariants(l)}<button type="button" class="chip" id="v23-voice">🎙️ Sprachnachricht-Text</button><span class="v23-cb"><input type="datetime-local" id="v23-cb-dt" value="${isoLocal(cbDefault())}"><button type="button" class="chip" id="v23-cb">⏰ Rückruf um …</button></span><button type="button" class="chip" id="v23-pause">⏸ Pausieren</button><button type="button" class="chip" id="v23-handover">📋 Übergabe kopieren</button></div>
    ${needsPanel(l)}</details>`;
  const anchor = $('#call-body .v22-call') || $('#call-body .dl-call'); if (anchor) anchor.insertAdjacentHTML('afterend', extra);
  v23BindCall(l);
};
function v23BindCall(l) {
  const tl = $('#call-body .v23-call'); if (tl) tl.ontoggle = () => { V23.toolsOpen = tl.open; };
  $('#v23-pers-edit').onclick = () => { const box = $('#v23-pers-t'); box.innerHTML = `<input id="v23-pers-in" value="${esc(V23.personal[l.key] || '')}" placeholder="z. B. Tochter studiert in Köln, mag Fußball"><button type="button" class="btn small" id="v23-pers-ok">OK</button>`; $('#v23-pers-in').focus(); $('#v23-pers-ok').onclick = async () => { const v = $('#v23-pers-in').value.trim(); if (v) V23.personal[l.key] = v; else delete V23.personal[l.key]; await s23('personal'); renderCall(); }; };
  document.querySelectorAll('#call-body [data-sugg]').forEach((b) => (b.onclick = () => { const n = $('#call-note'); n.value = n.value.trim() ? `${n.value.trim()}, ${b.dataset.sugg.charAt(0).toLowerCase() + b.dataset.sugg.slice(1)}` : b.dataset.sugg; }));
  $('#v23-voice').onclick = async () => { const k = /Angebot|Mandat/.test(l.status) ? 'offer' : WINBACK.includes(l.status) ? 'rueckhol' : 'ne'; const t = fillV(VOICE[k], l); await copyText(t); toast('🎙️ Text kopiert. Ruhig vorlesen, etwa 20 Sekunden.'); const n = $('#call-note'); if (n && !n.value.trim()) n.value = 'Sprachnachricht per WhatsApp geschickt'; };
  $('#v23-cb').onclick = () => callbackAt(l, $('#v23-cb-dt').value);
  $('#v23-pause').onclick = () => pauseDialog(l, true);
  $('#v23-handover').onclick = () => handover(l);
  document.querySelectorAll('#call-body [data-need]').forEach((b) => (b.onclick = async () => { const o = (V23.needs[l.key] ||= {}); const a = (o[b.dataset.need] ||= []); const i = a.indexOf(b.dataset.v); if (i >= 0) a.splice(i, 1); else { if (b.dataset.need !== 'leist') a.length = 0; a.push(b.dataset.v); } await s23('needs'); b.closest('.chips').querySelectorAll('[data-need]').forEach((x) => x.classList.toggle('on', a.includes(x.dataset.v))); }));
  document.querySelectorAll('#call-body [data-need-in]').forEach((i) => (i.onchange = async () => { (V23.needs[l.key] ||= {})[i.dataset.needIn] = i.value.trim(); await s23('needs'); }));
  $('#v23-needs-note').onclick = () => { const t = needsText(l); if (!t) { toast('Noch nichts ausgefüllt.'); return; } const n = $('#call-note'); n.value = n.value.trim() ? `${n.value.trim()}. ${t}` : t; toast('In die Notiz übernommen'); };
}

/* ====================== B6 neue Leads oben, B7 Pause-Hinweis, B8 Durchlauf merken ====================== */
async function newLeadsCheck() {
  if (!A) return;
  const keys = A.leads.map((l) => l.key);
  if (!V23.seen) { V23.seen = keys; await store.set('seenKeys', keys); return; }
  const old = new Set(V23.seen); const fresh = A.leads.filter((l) => !old.has(l.key) && l.phone && dlOpen(l));
  if (fresh.length) {
    if (settings.newLeadsTop) { let list = dlList(); if (!list) list = dlNewList('Meine Liste', []); list.keys = [...fresh.map((l) => l.key), ...list.keys.filter((k) => !fresh.some((f) => f.key === k))]; await dlSaveLists(); }
    beep(988, 140); setTimeout(() => beep(1318, 180), 180);
    toast(`🆕 ${fresh.length} neue${fresh.length > 1 ? '' : 'r'} Lead${fresh.length > 1 ? 's' : ''}${settings.newLeadsTop ? ', ganz oben im Durchlauf' : ''}`);
  }
  V23.seen = keys; await store.set('seenKeys', keys);
}
setInterval(() => {
  if (!settings.pauseHint || !$('#call-dlg')?.open || V23.pauseWarned || !CQ[CI]) return;
  if (Date.now() - V23.lastAct > 10 * 60000) { V23.pauseWarned = true; beep(660, 200); toast('☕ Seit 10 Minuten kein Ergebnis. Kurze Pause oder weiter mit dem nächsten Lead?'); }
}, 30000);
function resumeBanner() {
  const r = pref.get('dlResume', null); if (!r || Date.now() - r.ts > 3 * 864e5) return '';
  const list = DL.lists.find((x) => x.id === r.id); if (!list) return '';
  const open = dlLeads(list).filter((l) => !(list.res || {})[l.key] && l.phone).length; if (!open) return '';
  return `<div class="v23-resume">▶️ Du warst mitten in „${esc(list.name)}“ (noch ${open} offen). <button type="button" class="btn small primary" id="v23-resume">Weitermachen</button><button type="button" class="linkish small" id="v23-resume-x">ausblenden</button></div>`;
}

/* ====================== C10 Termin-Check, M44 Danke, C11 Angebot-Nachfassung, M43 Status nach Übergabe ====================== */
function apptCheck() {
  const t0 = dayStart(); return (A?.leads || []).filter((l) => l.nextAppt && +l.nextAppt < Date.now() - 30 * 60000 && +l.nextAppt > t0 - 3 * 864e5 && /^Termin|Beratungstermin/.test(l.status));
}
function apptCheckCard() {
  const ls = apptCheck(); if (!ls.length) return '';
  return `<section class="card highlight"><h2>📋 Termin-Check <span class="count">${ls.length}</span></h2><p class="muted small">Diese Termine sind vorbei, der Status steht aber noch auf Termin. Wie lief es? Danke-Nachricht mit einem Klick.</p>
    <ul class="list">${ls.map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">Termin war ${fmtDT(l.nextAppt)}</div></div><div class="row-actions">${waNumber(l.phone) ? `<a class="chip" target="_blank" rel="noopener" data-tpl="thanks 1" href="https://wa.me/${waNumber(l.phone)}?text=${encodeURIComponent(fillV(WA_VAR.thanks[0], l))}">💬 Danke</a>` : ''}${telLink(l)}${actBtn(l)}<button type="button" class="chip" data-v2-lead="${esc(l.key)}">🗂 Akte</button></div></li>`).join('')}</ul></section>`;
}
async function offerNfRun() {
  if (!settings.offerNf || !A) return;
  let ch = false;
  for (const l of A.leads) {
    if (!['Angebot erhalten', 'Mandat versendet'].includes(l.status)) { if (V23.offerNf[l.key]) { delete V23.offerNf[l.key]; ch = true; } continue; }
    const d = statusDays(l, HISTORY, l.id ? DETAILS[l.id] : null); if (d == null) continue;
    const st = d >= 10 ? 3 : d >= 5 ? 2 : d >= 2 ? 1 : 0; const done = V23.offerNf[l.key] || 0;
    if (st > done) { taskAdd(l.key, `📄 ${l.status === 'Angebot erhalten' ? 'Angebot' : 'Mandat'} nachfassen (Tag ${[0, 2, 5, 10][st]})`, dayStart(), true); V23.offerNf[l.key] = st; ch = true; }
  }
  if (ch) await s23('offerNf');
}
function handedOver() {
  const keys = [...new Set(DL.log.filter((x) => x.r === 'termin').map((x) => x.k))];
  return keys.map((k) => { const l = leadByKey(k); const e = DL.log.filter((x) => x.k === k && x.r === 'termin').pop(); return l ? { l, ts: e.ts } : null; }).filter(Boolean).sort((a, b) => b.ts - a.ts);
}
function handoverCard() {
  const h = handedOver(); if (!h.length) return '';
  const tone = (l) => (l.won ? 'g' : l.lost ? 'r' : /Mandat|Angebot/.test(l.status) ? 'v' : '');
  return `<section class="card"><h2>🔭 Nach der Übergabe <span class="count">${h.length}</span></h2><p class="muted small">Leads, bei denen du einen Termin gemacht hast, und wo sie jetzt stehen.</p>
    <ul class="list">${h.slice(0, 15).map(({ l, ts }) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} <span class="dl-tag ${tone(l)}">${esc(l.status)}</span></div><div class="row-meta">Termin gemacht am ${fmtD(new Date(ts))} · seitdem ${Math.floor((Date.now() - ts) / 864e5)} Tage</div></div></li>`).join('')}</ul>
    <p class="small">Aus deinen Terminen: <b>${h.filter((x) => /Mandat|Angebot/.test(x.l.status) || x.l.won).length}</b> weiter in Mandat oder Angebot, <b>${h.filter((x) => x.l.won).length}</b> abgeschlossen.</p></section>`;
}

/* ====================== M42 Übergabe-Notiz ====================== */
function handover(l) {
  const ap = l.nextAppt ? `Termin: ${fmtDT(l.nextAppt)}` : '';
  const t = [`Übergabe ${l.name}`, [l.phone, l.email].filter(Boolean).join(' · '), [l.insurer, l.premium ? `${l.premium.toLocaleString('de-DE')} € im Monat` : ''].filter(Boolean).join(' · '), ap,
    needsText(l), V23.personal[l.key] ? `Persönlich: ${V23.personal[l.key]}` : '', (MYNOTES[l.key] || [])[0] ? `Letzte Notiz: ${MYNOTES[l.key][0].t.replace(/^\S+\s/, '')}` : '', l.id ? `CRM: ${CRM_LEADS}/${l.id}` : ''].filter(Boolean).join('\n');
  copyText(t); toast('📋 Übergabe-Notiz kopiert');
}

/* ====================== C12 Kunden-PDF nach Angebot ====================== */
function customerPdf(l, cur, neu) {
  const r = savingsCalc(cur, neu, 5, 10); if (!(r.month > 0)) { toast('Der neue Beitrag ist nicht günstiger.'); return; }
  const url = bookingUrl();
  $('#print-view').innerHTML = `<div class="v23-cpdf"><div class="v23-cpdf-h"><div><h1>Ihre Ersparnis auf einen Blick</h1><p>Für ${esc(l.name)} · ${new Date().toLocaleDateString('de-DE')}</p></div><div class="v23-cpdf-b">${eur(r.year)}<span>pro Jahr</span></div></div>
    <table class="pt"><tr><td>Beitrag heute</td><td>${eur(+cur)} im Monat</td></tr><tr><td>Beitrag nach Tarifoptimierung nach § 204 VVG</td><td>${eur(+neu)} im Monat</td></tr><tr><td><b>Ihre Ersparnis</b></td><td><b>${eur(r.month)} im Monat, ${eur(r.year)} im Jahr</b></td></tr><tr><td>Über 10 Jahre gerechnet*</td><td>${eur(r.total)}</td></tr></table>
    <h3>Was bleibt gleich?</h3><ul><li>Sie bleiben bei Ihrer Gesellschaft${l.insurer ? ` (${esc(l.insurer)})` : ''}.</li><li>Ihre Alterungsrückstellungen bleiben erhalten.</li><li>Für gleichwertige Leistungen gibt es keine neue Gesundheitsprüfung.</li></ul>
    <h3>So geht es weiter</h3><p>Wenn Sie einverstanden sind, kümmere ich mich um alles Weitere. ${url ? `Einen Termin für Rückfragen können Sie sich hier direkt aussuchen:<br><b>${esc(url)}</b>` : 'Melden Sie sich einfach bei mir.'}</p>
    <p>Viele Grüße<br><b>${esc(senderName() || '')}</b></p><p class="muted small">* bei angenommenen 5 % Beitragssteigerung pro Jahr. Unverbindliche Beispielrechnung auf Basis des vorliegenden Angebots.</p></div>`;
  document.title = `Ersparnis ${l.name}`; setTimeout(() => { window.print(); document.title = 'Lead-Update'; }, 60);
}

/* ====================== D13 Vorlagen-Vergleich ====================== */
document.addEventListener('click', async (e) => {
  const a = e.target.closest('a[href^="https://wa.me/"]'); if (!a || !settings.tplStats) return;
  const key = a.closest('[data-v2-lead]')?.dataset.v2Lead || CQ[CI]?.key || (() => { const n = a.href.match(/wa\.me\/(\d+)/); const l = n && A?.leads.find((x) => waNumber(x.phone) === n[1]); return l && l.key; })();
  const text = decodeURIComponent((a.href.split('text=')[1] || '')).slice(0, 400);
  const label = a.dataset.tpl || tplLabel(text);
  V23.tplLog.push({ k: key || '', t: label, ts: Date.now() }); V23.tplLog = V23.tplLog.slice(-1500); s23('tplLog');
  const n = a.href.match(/wa\.me\/(\d+)/); if (n) clipPushNum(n[1]);
}, true);
function tplLabel(text) {
  for (const [k, lbl] of WA_KEYS) {
    const tp = TPL.wa[k] || WA_DEFAULT[k]; const frag = String(tp || '').split(/\{[^}]+\}/).map((x) => x.trim()).filter((x) => x.length > 15)[0];
    if (frag && text.includes(frag.slice(0, 30))) return lbl;
  }
  if (/Termin.*bestätige/.test(text)) return 'Terminbestätigung';
  if (/vor einiger Zeit/.test(text)) return 'Wecken / Rückhol';
  if (/Empfehl|Kontakt weiter/.test(text)) return 'Empfehlung';
  return 'Sonstige';
}
function tplCard() {
  const g = {};
  for (const x of V23.tplLog) {
    const o = (g[x.t] ||= { t: x.t, n: 0, hit: 0, ter: 0 }); o.n++;
    const after = DL.log.filter((y) => y.k === x.k && y.ts > x.ts && y.ts < x.ts + 14 * 864e5);
    if (after.some((y) => y.r !== 'notReached') || (V2.replies[x.k] && V2.replies[x.k].ts > x.ts)) o.hit++;
    if (after.some((y) => y.r === 'termin')) o.ter++;
  }
  const rows = Object.values(g).sort((a, b) => b.n - a.n);
  return `<section class="card"><h2>🆚 Vorlagen-Vergleich <span class="count">${V23.tplLog.length}</span></h2><p class="muted small">Gezählt werden WhatsApp-Nachrichten, die du aus dem Add-on öffnest. Erfolg = in den 14 Tagen danach erreicht oder geantwortet.</p>
    ${rows.length ? `<table class="dl-tbl"><tr><th>Vorlage</th><th>Gesendet</th><th>Reaktion</th><th>Termin</th></tr>${rows.map((r) => `<tr><td>${esc(r.t)}</td><td>${r.n}</td><td><b>${pct(r.hit, r.n)} %</b></td><td>${pct(r.ter, r.n)} %</td></tr>`).join('')}</table>` : '<p class="empty">Noch keine Nachrichten gezählt.</p>'}</section>`;
}

/* ====================== D14 Bestwerte, D15 Wochen-Coach, D16 Monatsbericht ====================== */
function perDay() { const d = {}; for (const x of DL.log) { const k = new Date(x.ts).toISOString().slice(0, 10); const o = (d[k] ||= { calls: 0, hit: 0, ter: 0 }); o.calls++; if (x.r !== 'notReached') o.hit++; if (x.r === 'termin') o.ter++; } return d; }
function bestCard() {
  const d = perDay(); const days = Object.entries(d);
  if (!days.length) return '';
  const best = (k) => days.reduce((m, x) => (x[1][k] > (m ? m[1][k] : -1) ? x : m), null);
  const bc = best('calls'), bt = best('ter');
  let streak = 0; const goal = settings.callsPerDay || 30;
  for (let t = dayStart(); ; t -= 864e5) { const day = new Date(t); if (day.getDay() === 0 || day.getDay() === 6) continue; const k = new Date(t + 12 * 3600e3).toISOString().slice(0, 10); if ((d[k]?.calls || 0) >= goal) streak++; else if (t < dayStart()) break; if (streak > 365) break; }
  const blocks = Object.values(V22.blocks).flat(); const bb = blocks.reduce((m, x) => Math.max(m, x.calls), 0);
  const today = d[new Date().toISOString().slice(0, 10)] || { calls: 0, ter: 0 };
  return `<section class="card"><h2>🏆 Deine Bestwerte</h2><p class="muted small">Nur gegen dich selbst.</p>
    <div class="mini-kpis"><div><b>${bc[1].calls}</b><span>meiste Anrufe (${fmtD(new Date(bc[0]))})</span></div><div><b>${bt[1].ter}</b><span>meiste Termine an einem Tag</span></div><div><b>${streak}</b><span>Tage in Folge Anrufziel ${goal}</span></div><div><b>${bb}</b><span>Anrufe im besten 🍅 Block</span></div></div>
    ${today.calls && today.calls >= bc[1].calls ? '<p>🎉 Heute ist dein Rekord-Tag!</p>' : ''}</section>`;
}
function coachTips() {
  const tips = [];
  const src = quoteRows('s').filter((x) => x.t >= 10).sort((a, b) => b.ter / b.t - a.ter / a.t);
  if (src.length >= 2) tips.push(`Leadquelle <b>${esc(src[0].k)}</b> bringt die meisten Termine (${pct(src[0].ter, src[0].t)} %), <b>${esc(src[src.length - 1].k)}</b> die wenigsten (${pct(src[src.length - 1].ter, src[src.length - 1].t)} %).`);
  const H = {}; for (const x of DL.log) { const o = (H[x.h] ||= { t: 0, hit: 0 }); o.t++; if (x.r !== 'notReached') o.hit++; }
  const hs = Object.entries(H).filter(([, v]) => v.t >= 8).map(([h, v]) => ({ h, r: v.hit / v.t })).sort((a, b) => b.r - a.r);
  if (hs.length >= 2) tips.push(`Am besten erreichst du Leute gegen <b>${hs[0].h} Uhr</b> (${Math.round(hs[0].r * 100)} %), am schlechtesten gegen ${hs[hs.length - 1].h} Uhr. Leg deine 🍅 Blöcke dorthin.`);
  const loss = Object.entries(V22.loss).sort((a, b) => b[1] - a[1])[0];
  if (loss) { const ans = objAll().find(([o]) => o.toLowerCase().includes(loss[0].split(' ')[0].toLowerCase())); tips.push(`Häufigster Absagegrund: <b>${esc(loss[0])}</b>.${ans ? ` Probier: „${esc(ans[1])}“` : ' Schau in die 📚 Einwand-Bibliothek.'}`); }
  const w = weekCalc(); if (w.goal && !w.weekend) tips.push(w.need ? `Fürs Wochenziel fehlen ${w.need} Termine, also etwa ${w.perDay} Anrufe pro Tag.` : 'Wochenziel geschafft. Stark!');
  if (!tips.length) tips.push('Noch zu wenige Daten. Nach ein paar Tagen mit dem Anruf-Modus kommen hier deine Tipps.');
  return tips.slice(0, 3);
}
const coachCard = () => (settings.coach ? `<section class="card ${new Date().getDay() === 5 ? 'highlight' : ''}"><h2>🧑‍🏫 Wochen-Coach</h2><ol class="v23-tips">${coachTips().map((t) => `<li>${t}</li>`).join('')}</ol></section>` : '');
function monthPdf() {
  const now = new Date(); const m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const L = DL.log.filter((x) => x.ts >= m0); const c = (r) => L.filter((x) => x.r === r).length;
  const loss = Object.entries(V22.loss).sort((a, b) => b[1] - a[1]).slice(0, 5);
  $('#print-view').innerHTML = `<h1>Mein Monat: ${now.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</h1><p class="muted">${esc(senderName() || '')} · nur für dich</p>
    <table class="pt"><tr><td>Anrufe</td><td><b>${L.length}</b></td></tr><tr><td>Erreicht</td><td>${L.length - c('notReached')} (${pct(L.length - c('notReached'), L.length)} %)</td></tr><tr><td>Termine</td><td><b>${c('termin')}</b> (Terminquote ${pct(c('termin'), L.length)} %)</td></tr><tr><td>Rückrufe</td><td>${c('later')}</td></tr><tr><td>Kein Interesse</td><td>${c('noInterest')}</td></tr></table>
    <h3>Nach Leadquelle</h3><table class="pt">${quoteRows('s').map((r) => `<tr><td>${esc(r.k)}</td><td>${r.t} Anrufe · ${r.ter} Termine · ${pct(r.ter, r.t)} %</td></tr>`).join('')}</table>
    ${loss.length ? `<h3>Absage-Gründe</h3><table class="pt">${loss.map(([k, n]) => `<tr><td>${esc(k)}</td><td>${n}</td></tr>`).join('')}</table>` : ''}
    <h3>Tipps</h3><ol>${coachTips().map((t) => `<li>${t}</li>`).join('')}</ol>`;
  document.title = 'Mein Monat'; setTimeout(() => { window.print(); document.title = 'Lead-Update'; }, 60);
}

/* ====================== E17 Schrift, E19 Nummernsuche ====================== */
function applyFont() { document.body.style.zoom = (+settings.fontScale || 100) / 100; }
const normNum = (s) => String(s || '').replace(/\D/g, '').replace(/^(0049|49|0)/, '');
const _quickSearch23 = quickSearch;
quickSearch = function (q) {
  const d = normNum(q);
  if (A && d.length >= 3 && /^[\d\s+/()-]+$/.test(q.trim())) {
    const box = $('#qs-results');
    const hits = A.leads.filter((l) => normNum(l.phone).includes(d)).slice(0, 8);
    box.innerHTML = hits.map((l) => `<div class="qs-item"><div><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${esc(l.phone)}${l.insurer ? ' · ' + esc(l.insurer) : ''}</div></div><div class="row-actions">${telLink(l)}${guideBtn(l)}${actBtn(l)}${waBtn(l)}</div></div>`).join('') || '<div class="qs-item muted">Keine Nummer gefunden.</div>';
    box.hidden = false; return;
  }
  return _quickSearch23(q);
};

/* ====================== E18 Verlauf filtern, H28 Tags, H29 Pausieren, C12 Kunden-PDF, G25 später senden (Lead-Akte) ====================== */
const _openLead23 = openLead;
openLead = function (key) {
  _openLead23(key);
  const l = leadByKey(key); const d = $('#v2-drawer'); if (!l || !d) return;
  const vl = $('#v2-verlauf');
  if (vl) {
    vl.querySelector('h3')?.insertAdjacentHTML('afterend', `<div class="v23-vf"><input id="v23-vf-q" placeholder="Im Verlauf suchen …"><div class="chips">${[['', 'Alle'], ['🗒️', 'Notizen'], ['📞', 'Anrufe'], ['🔀', 'Status'], ['📤', 'Mails']].map(([ic, t]) => `<button type="button" class="chip ${ic ? '' : 'on'}" data-vf="${ic}">${t}</button>`).join('')}</div></div>`);
    let f = ''; const apply = () => { const q = ($('#v23-vf-q').value || '').toLowerCase(); vl.querySelectorAll('.v2-vl .v2-row').forEach((r) => { const t = r.textContent.toLowerCase(); const ic = r.firstElementChild?.textContent || ''; r.hidden = (q && !t.includes(q)) || (f && (f === '📞' ? !/anruf/i.test(t) : f === '🔀' ? !/status/i.test(t) : ic !== f)); }); };
    $('#v23-vf-q').oninput = apply; vl.querySelectorAll('[data-vf]').forEach((b) => (b.onclick = () => { f = b.dataset.vf; vl.querySelectorAll('[data-vf]').forEach((x) => x.classList.toggle('on', x === b)); apply(); }));
  }
  const tags = (V23.tags[l.key] || []).join(', '); const pu = V23.paused[l.key];
  const best = bestTime(l); const bh = best && best.h != null ? best.h : 10;
  const t = new Date(); if (t.getHours() >= bh) t.setDate(t.getDate() + 1); t.setHours(bh, 0, 0, 0);
  $('#v2-drawer .v2-dgrid').insertAdjacentHTML('beforeend', `<section class="card"><h3>🏷️ Tags, Merkzettel, Pause</h3>
      <label class="small">Tags (mit Komma)<input id="v23-tags" value="${esc(tags)}" placeholder="z. B. Selbstständig, Familie, Rückruf abends"></label>
      <label class="small">📌 Merkzettel (persönlich)<input id="v23-pers2" value="${esc(V23.personal[l.key] || '')}" placeholder="z. B. Hund heißt Bello"></label>
      <div class="v22-addtask"><span class="small">⏸ Pausieren bis</span><input type="date" id="v23-pause-d" value="${pu ? new Date(pu).toISOString().slice(0, 10) : ''}"><button type="button" class="btn small" id="v23-pause-ok">${pu && pu > Date.now() ? 'Ändern' : 'Pausieren'}</button>${pu && pu > Date.now() ? '<button type="button" class="btn small ghost" id="v23-pause-off">Pause beenden</button>' : ''}</div></section>
    <section class="card"><h3>💬 Nachricht & Unterlagen</h3>
      ${waNumber(l.phone) ? `<div class="chips">${waVariants(l)}</div>
      <p class="small muted">Später senden: Text vorbereiten, das Add-on erinnert dich zur besten Zeit.</p>
      <textarea id="v23-plan-t" rows="3">${esc(fillV((WA_VAR[varKey(l)] || WA_VAR.unreached)[0], l))}</textarea>
      <div class="v22-addtask"><input type="datetime-local" id="v23-plan-d" value="${isoLocal(t)}"><button type="button" class="btn small" id="v23-plan">⏰ Erinnern</button></div>` : '<p class="small muted">Keine Handynummer für WhatsApp.</p>'}
      <p class="small muted" style="margin-top:10px">📄 Kunden-PDF mit Ersparnis, deinem Namen und Buchungslink:</p>
      <div class="v22-addtask"><input type="number" id="v23-pdf-cur" value="${l.premium || ''}" placeholder="Heute €"><input type="number" id="v23-pdf-new" placeholder="Neu €"><button type="button" class="btn small" id="v23-pdf">📄 PDF</button></div>
      <div class="row-actions" style="margin-top:8px"><button type="button" class="chip" id="v23-ho">📋 Übergabe an Berater kopieren</button></div></section>`);
  $('#v23-tags').onchange = async (e) => { const v = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); if (v.length) V23.tags[l.key] = v; else delete V23.tags[l.key]; await s23('tags'); toast('🏷️ Gespeichert'); };
  $('#v23-pers2').onchange = async (e) => { const v = e.target.value.trim(); if (v) V23.personal[l.key] = v; else delete V23.personal[l.key]; await s23('personal'); toast('📌 Gespeichert'); };
  $('#v23-pause-ok').onclick = async () => { const v = $('#v23-pause-d').value; if (!v) { toast('Datum wählen'); return; } V23.paused[l.key] = new Date(v + 'T07:00').getTime(); await s23('paused'); toast(`⏸ ${l.name} pausiert bis ${new Date(v).toLocaleDateString('de-DE')}`); openLead(key); };
  $('#v23-pause-off')?.addEventListener('click', async () => { delete V23.paused[l.key]; await s23('paused'); openLead(key); });
  $('#v23-plan')?.addEventListener('click', () => planMsg(l, $('#v23-plan-t').value, $('#v23-plan-d').value));
  $('#v23-pdf').onclick = () => customerPdf(l, $('#v23-pdf-cur').value, $('#v23-pdf-new').value);
  $('#v23-ho').onclick = () => handover(l);
};
async function planMsg(l, text, dtv) {
  const d = new Date(dtv); if (!text.trim() || isNaN(d)) { toast('Text und Zeit angeben.'); return; }
  V23.plans.push({ id: 'p' + Date.now().toString(36), k: l.key, t: text.trim(), at: +d }); await s23('plans');
  await remindAt(+d, `💬 Nachricht an ${l.name}`, 'Klicken: Im Cockpit liegt der Text bereit, du sendest selbst.');
  toast(`⏰ Erinnerung ${fmtDT(d)}. Die Nachricht sendest du dann selbst.`);
}
function plansCard() {
  const due = V23.plans.filter((p) => p.at <= Date.now() + 15 * 60000); if (!due.length) return '';
  return `<section class="card highlight v23-inject"><h2>💬 Nachrichten zum Senden <span class="count">${due.length}</span></h2><ul class="list">${due.map((p) => { const l = leadByKey(p.k); if (!l) return ''; return `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)}</div><div class="row-why">„${esc(p.t.slice(0, 140))}“</div></div><div class="row-actions"><a class="chip" target="_blank" rel="noopener" data-plan-sent="${p.id}" href="https://wa.me/${waNumber(l.phone)}?text=${encodeURIComponent(p.t)}">💬 Jetzt senden</a><button type="button" class="chip icon" data-plan-del="${p.id}" title="Entfernen">✕</button></div></li>`; }).join('')}</ul></section>`;
}
document.addEventListener('click', async (e) => { const b = e.target.closest('[data-plan-sent], [data-plan-del]'); if (!b) return; const id = b.dataset.planSent || b.dataset.planDel; V23.plans = V23.plans.filter((p) => p.id !== id); await s23('plans'); setTimeout(v23Paint, 300); });
async function pauseDialog(l, inCall) {
  const d = v2Dialog(`<h2>⏸ ${esc(l.name)} pausieren</h2><p class="muted small">Der Lead fällt bis dahin aus Anruf-Modus, Durchlauf und Filtern. Nur im Add-on.</p><div class="chips">${[[7, '1 Woche'], [14, '2 Wochen'], [30, '1 Monat'], [90, '3 Monate']].map(([n, t]) => `<button type="button" class="chip" data-pd="${n}">${t}</button>`).join('')}</div><label>oder bis<input type="date" id="pd-date"></label><div class="dlg-actions"><button value="cancel" class="btn ghost">Abbrechen</button><button type="button" class="btn primary" id="pd-ok">Pausieren</button></div>`);
  const set = async (ts) => { V23.paused[l.key] = ts; await s23('paused'); d.close(); toast(`⏸ Pausiert bis ${new Date(ts).toLocaleDateString('de-DE')}`); if (inCall) callResult('skip'); };
  d.querySelectorAll('[data-pd]').forEach((b) => (b.onclick = () => set(dayStart() + +b.dataset.pd * 864e5 + 7 * 3600e3)));
  $('#pd-ok').onclick = () => { const v = $('#pd-date').value; if (v) set(new Date(v + 'T07:00').getTime()); };
}
const _callQueue23 = callQueue;
callQueue = function () { return _callQueue23().filter((l) => !isPausedLead(l)); };
const _dlFiltered23 = dlFiltered;
dlFiltered = function () { let r = _dlFiltered23().filter((l) => !isPausedLead(l)); if (DL.tag) r = r.filter((l) => (V23.tags[l.key] || []).includes(DL.tag)); return r; };
const _dlStart23 = dlStart;
dlStart = function (id, from) { const list = DL.lists.find((x) => x.id === id); if (list) { const keep = list.keys; list.keys = keep.filter((k) => { const l = leadByKey(k); return !l || !isPausedLead(l); }); _dlStart23(id, from); list.keys = keep; } };

/* ====================== H27 Tages-Abschluss-Check, H30 Notizen-Suche ====================== */
function noNextStep() {
  const t0 = dayStart(); const ks = [...new Set(DL.log.filter((x) => x.ts >= t0).map((x) => x.k))];
  return ks.map(leadByKey).filter((l) => l && dlOpen(l) && !isPausedLead(l) && !l.nextAppt && !(l.nextFollow && +l.nextFollow > Date.now()) && !(nfrOf(l) && !nfrOf(l).done) && !openTasks().some((x) => x.k === l.key));
}
function closeCheckCard() {
  const ls = noNextStep(); if (!ls.length) return '';
  return `<section class="card"><h2>🧩 Ohne nächsten Schritt <span class="count">${ls.length}</span></h2><p class="muted small">Heute angerufen, aber nichts geplant. Ein Klick legt eine Aufgabe für morgen an.</p>
    <ul class="list">${ls.map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div></div><div class="row-actions"><button type="button" class="chip" data-nx="${esc(l.key)}">＋ Morgen anrufen</button><button type="button" class="chip" data-nx-pause="${esc(l.key)}">⏸</button></div></li>`).join('')}</ul></section>`;
}
document.addEventListener('click', async (e) => {
  let b;
  if ((b = e.target.closest('[data-nx]'))) { taskAdd(b.dataset.nx, '📞 Nochmal anrufen', dayStart() + 864e5, false); toast('✓ Aufgabe für morgen'); v23Paint(); }
  else if ((b = e.target.closest('[data-nx-pause]'))) { const l = leadByKey(b.dataset.nxPause); if (l) pauseDialog(l); }
});
function noteSearch(q0) {
  const d = v2Dialog(`<h2>🔎 Notizen durchsuchen</h2><p class="muted small">Sucht in deinen eigenen Notizen, geladenen CRM-Notizen, Merkzetteln und im Komplett-Backup.</p><input id="ns-q" placeholder="z. B. Urlaub, Unterlagen, 17 Uhr" value="${esc(q0 || '')}"><ul class="list" id="ns-r"></ul><div class="dlg-actions"><button value="close" class="btn ghost">Schließen</button></div>`, true);
  const run = () => {
    const q = $('#ns-q').value.trim().toLowerCase(); const out = [];
    if (q.length >= 2) for (const l of A.leads) {
      const src = [...(MYNOTES[l.key] || []).map((n) => ['📝', n.t, n.d]), ...((l.id && NOTES[l.id]?.items) || notesFallback(l)).map((n) => ['🗒️', n.t, n.d]), ...(V23.personal[l.key] ? [['📌', V23.personal[l.key], 0]] : [])];
      for (const [ic, t, dt] of src) if (String(t).toLowerCase().includes(q)) out.push({ l, ic, t, dt });
    }
    $('#ns-r').innerHTML = out.sort((a, b) => b.dt - a.dt).slice(0, 60).map((x) => `<li class="row compact" data-v2-lead="${esc(x.l.key)}" style="cursor:pointer"><div class="row-main"><div class="row-title">${x.ic} ${esc(x.l.name)} ${badge(x.l.status)}</div><div class="row-why">${esc(String(x.t).slice(0, 200))}</div><div class="row-meta">${x.dt ? new Date(x.dt).toLocaleDateString('de-DE') : ''}</div></div></li>`).join('') || `<li class="empty">${q.length < 2 ? 'Mindestens 2 Zeichen eingeben.' : 'Nichts gefunden.'}</li>`;
    $('#ns-r').querySelectorAll('[data-v2-lead]').forEach((r) => (r.onclick = () => { d.close(); openLead(r.dataset.v2Lead); }));
  };
  $('#ns-q').oninput = run; run(); setTimeout(() => $('#ns-q').focus(), 30);
}

/* ====================== I31 Tagesfokus, I32 Fokus-Modus, I33 Erfolgs-Moment ====================== */
function focusBar() {
  const t0 = dayStart(); const L = DL.log.filter((x) => x.ts >= t0); const ter = L.filter((x) => x.r === 'termin').length;
  const gC = settings.callsPerDay || 30, gT = Math.max(1, Math.round((settings.apptsPerWeek || 5) / 5));
  return `<div class="v23-focus"><div><span>📞 Anrufe heute <b>${L.length} / ${gC}</b></span><i><b style="width:${Math.min(100, pct(L.length, gC))}%"></b></i></div><div><span>📅 Termine heute <b>${ter} / ${gT}</b></span><i><b class="g" style="width:${Math.min(100, pct(ter, gT))}%"></b></i></div></div>`;
}
function successMoment() {
  beep(784, 120); setTimeout(() => beep(1046, 220), 130);
  const c = document.createElement('div'); c.className = 'v23-confetti'; c.innerHTML = Array.from({ length: 24 }, (_, i) => `<span style="left:${(i * 37) % 100}%;animation-delay:${(i % 6) * 60}ms">${['🎉', '✨', '📅', '⭐'][i % 4]}</span>`).join('');
  document.body.appendChild(c); setTimeout(() => c.remove(), 1800);
  const t0 = dayStart(); const n = DL.log.filter((x) => x.ts >= t0 && x.r === 'termin').length + 1;
  toast(`🎉 Termin! Das ist dein ${n}. heute.`);
}

/* ====================== J34 Befehls-Palette (Strg/⌘ + K), N48 Tastatur-Hilfe (?) ====================== */
function paletteCmds() {
  const cmds = [];
  for (const a of APPS) { try { let idx = 0; for (const [g, items] of a.menu()) for (const it of items) { const i = idx++; cmds.push({ t: `${it.t}`, s: `${a.label.replace(/^\S+\s/, '')} · ${g}`, run: () => { if (it.fn) { it.fn(); return; } V2.app = a.id; pref.set('v2app', a.id); v2RenderTop(); v2Item(i); } }); } } catch (e) {} }
  cmds.push({ t: '💾 Cockpit-Backup speichern', s: 'Daten', run: backupDownload }, { t: '🧪 Selbsttest', s: 'Daten', run: selfTest }, { t: '🔎 Notizen durchsuchen', s: 'Suche', run: () => noteSearch() },
    { t: '⚙️ Einstellungen', s: 'Cockpit', run: openSettings }, { t: '⌨️ Tastatur-Hilfe', s: 'Cockpit', run: keyHelp }, { t: '🎯 Fokus-Modus an/aus', s: 'Cockpit', run: () => document.body.classList.toggle('v23-focusmode') },
    { t: '🗓️ Monatsbericht drucken', s: 'Auswertung', run: monthPdf }, { t: '📋 Letzte Nummern', s: 'Zwischenablage', run: clipDialog });
  const seen = new Set(); return cmds.filter((c) => !seen.has(c.t) && seen.add(c.t));
}
function palette() {
  if (!A) return;
  const d = v2Dialog(`<div class="v23-pal"><input id="pal-q" placeholder="Befehl, Lead-Name oder Nummer …" autocomplete="off"><ul id="pal-r"></ul><p class="small muted">↑ ↓ wählen · Enter ausführen · Esc schließen</p></div>`);
  let items = [], sel = 0; const cmds = paletteCmds();
  const run = () => {
    const q = $('#pal-q').value.trim().toLowerCase(); const dq = normNum(q);
    const c = cmds.filter((x) => !q || (x.t + ' ' + x.s).toLowerCase().includes(q)).slice(0, q ? 8 : 12);
    const ls = q ? A.leads.filter((l) => l.name.toLowerCase().includes(q) || (dq.length >= 3 && normNum(l.phone).includes(dq))).slice(0, 8) : [];
    items = [...c.map((x) => ({ h: `<b>${esc(x.t)}</b><span>${esc(x.s)}</span>`, run: x.run })), ...ls.map((l) => ({ h: `<b>👤 ${esc(l.name)}</b><span>${esc(l.status)} · ${esc(l.phone || '')}</span>`, run: () => openLead(l.key) }))];
    sel = Math.min(sel, Math.max(0, items.length - 1));
    $('#pal-r').innerHTML = items.map((x, i) => `<li class="${i === sel ? 'on' : ''}" data-pi="${i}">${x.h}</li>`).join('') || '<li class="muted">Nichts gefunden</li>';
    $('#pal-r').querySelectorAll('[data-pi]').forEach((li) => (li.onclick = () => { d.close(); items[+li.dataset.pi].run(); }));
  };
  $('#pal-q').oninput = () => { sel = 0; run(); };
  $('#pal-q').onkeydown = (e) => { if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); run(); e.preventDefault(); } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); run(); e.preventDefault(); } else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); d.close(); items[sel].run(); } };
  run(); setTimeout(() => $('#pal-q').focus(), 20);
}
const KEYS = [['Strg/⌘ + K', 'Befehls-Palette: Befehle, Leads, Nummern'], ['Alt + N', 'Schnell-Notiz'], ['?', 'Diese Hilfe'], ['Esc', 'Schließen'],
  ['1 bis 5', 'Ergebnis im Anruf-Modus'], ['→ / ←', 'Überspringen / zurück'], ['Z', 'Status rückgängig'], ['N', 'Notizfeld'], ['Umschalt + 1 bis 9', 'Notiz-Baustein'], ['K', 'Nur eigene Notiz'], ['D', 'Diktat (wenn an)'], ['W', 'WhatsApp'], ['T', 'Timer'], ['B', 'Anruf-Block'], ['P', 'Lead pausieren'], ['R', 'Rückruf mit Uhrzeit']];
function keyHelp() { v2Dialog(`<h2>⌨️ Tastenkürzel</h2><table class="dl-tbl">${KEYS.map(([k, t]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(t)}</td></tr>`).join('')}</table><div class="dlg-actions"><button value="close" class="btn primary">OK</button></div>`); }
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopImmediatePropagation(); if (!document.querySelector('dialog[open] .v23-pal')) palette(); return; }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '?') { e.preventDefault(); keyHelp(); return; }
  const inCall = $('#call-dlg')?.open && !$('#guide-dlg')?.open; const l = inCall && CQ[CI];
  if (l && e.key.toLowerCase() === 'p') { e.preventDefault(); pauseDialog(l, true); }
  else if (l && e.key.toLowerCase() === 'r') { e.preventDefault(); const t = $('#call-body .v23-call'); if (t) t.open = true; $('#v23-cb-dt')?.focus(); }
}, true);

/* ====================== K36 Ampel, K37 Herkunft je Euro, K38 Daten-Lücken ====================== */
function ampel(l) {
  if (!dlOpen(l)) return '';
  const late = (l.nextFollow && +l.nextFollow < dayStart()) || attnWhy(l) || openTasks().some((x) => x.k === l.key && x.due < dayStart());
  const today = (l.nextAppt && sameDay(l.nextAppt, new Date())) || (l.nextFollow && sameDay(l.nextFollow, new Date())) || dueTasks().some((x) => x.k === l.key) || nfrOf(l)?.isDue;
  const planned = l.nextAppt || (l.nextFollow && +l.nextFollow > Date.now()) || openTasks().some((x) => x.k === l.key) || (nfrOf(l) && !nfrOf(l).done) || isPausedLead(l);
  const [c, t] = late ? ['r', 'Braucht Aufmerksamkeit oder überfällig'] : today ? ['y', 'Heute dran'] : planned ? ['g', 'Nächster Schritt geplant'] : ['n', 'Kein nächster Schritt geplant'];
  return `<span class="v23-amp ${c}" title="${t}"></span>`;
}
function paintAmpel(root) {
  if (!settings.ampel || !A) return;
  (root || document).querySelectorAll('a.lead-link:not([data-amp])').forEach((a) => {
    a.dataset.amp = '1'; const id = (a.getAttribute('href') || '').split('/').pop(); const l = A.leads.find((x) => x.id === id); if (!l) return;
    const h = ampel(l); if (h) a.insertAdjacentHTML('beforebegin', h);
  });
}
function sourceCard() {
  const rows = quoteRows('s').filter((r) => r.k !== '–');
  if (!rows.length) return '';
  const leadsBy = {}; for (const l of A.leads) leadsBy[l.list || '–'] = (leadsBy[l.list || '–'] || 0) + 1;
  const data = rows.map((r) => { const price = LISTPRICES[r.k]; const n = leadsBy[r.k] || 0; return { ...r, price, n, cost: price ? price * n : null, perT: price && r.ter ? (price * n) / r.ter : null }; });
  const withP = data.filter((x) => x.perT != null).sort((a, b) => a.perT - b.perT);
  return `<section class="card"><h2>💶 Herkunft je Euro</h2><p class="muted small">Was kostet ein Termin je Leadquelle? Preis pro Lead trägst du unter „Ziele & Auswertung“ bei Lead-ROI ein.</p>
    <table class="dl-tbl"><tr><th>Quelle</th><th>Leads</th><th>Termine</th><th>Kosten</th><th>€ je Termin</th></tr>${data.map((x) => `<tr><td>${esc(x.k)}</td><td>${x.n}</td><td>${x.ter}</td><td>${x.cost != null ? eur(x.cost) : '<span class="muted">Preis fehlt</span>'}</td><td><b>${x.perT != null ? eur(Math.round(x.perT)) : x.cost != null ? 'noch kein Termin' : ''}</b></td></tr>`).join('')}</table>
    ${withP.length >= 2 ? `<p class="small">💡 Empfehlung: Mehr Leads aus <b>${esc(withP[0].k)}</b> (${eur(Math.round(withP[0].perT))} je Termin). <b>${esc(withP[withP.length - 1].k)}</b> ist am teuersten (${eur(Math.round(withP[withP.length - 1].perT))}).</p>` : ''}</section>`;
}
DL_F.gaps = ['❓ Daten fehlen', () => A.leads.filter((l) => dlOpen(l) && missingOf(l).length)];
DL_F.occ = ['🎂 Anlass diese Woche', () => fristen(7).map((x) => x.lead).filter(dlOpen)];
DL_F.paused = ['⏸ Pausiert', () => A.leads.filter(isPausedLead)];

/* ====================== L39 Puffer-Planer, L40 Wochenvorschau, L41 Anlässe ====================== */
function bufferBlocks(day = new Date()) {
  const ws = hhmm(settings.workStart || '08:30'), we = hhmm(settings.workEnd || '18:00'), lu = hhmm(settings.lunch || '12:30');
  const base = new Date(day.toDateString()).getTime(); const nowM = sameDay(day, new Date()) ? new Date().getHours() * 60 + new Date().getMinutes() : 0;
  const busy = [...(A.upcoming || []).filter((e) => e.kind === 'Termin' && sameDay(e.date, day)).map((e) => { const s = e.date.getHours() * 60 + e.date.getMinutes(); return [s - 10, s + (settings.gcalMinutes || 60) + 10]; }),
    ...((V22.gbusy && V22.gbusy.items) || []).filter((b) => b.s >= base && b.s < base + 864e5).map((b) => [(b.s - base) / 60000, (b.e - base) / 60000]), [lu, lu + 60]].sort((a, b) => a[0] - b[0]);
  const out = []; let cur = Math.max(ws, nowM);
  for (const [s, e] of [...busy, [we, we]]) { if (s - cur >= 30) { let t = cur; while (t + 25 <= s && out.length < 8) { out.push([t, Math.min(t + (settings.blockMin || 25), s)]); t += (settings.blockMin || 25) + (settings.pauseMin || 5); } } cur = Math.max(cur, e); }
  return out.filter(([s]) => s >= Math.max(ws, nowM));
}
function bufferCard() {
  const b = bufferBlocks();
  return `<section class="card"><h2>🧱 Puffer-Planer</h2><p class="muted small">Freie Lücken heute zwischen Terminen${V22.gbusy ? ' und Google-Kalender' : ''}, passend für 🍅 Anruf-Blöcke.</p>
    <div class="chips">${b.map(([s, e]) => `<span class="chip plain">🍅 ${mToHM(s)} bis ${mToHM(e)}</span>`).join('') || '<span class="muted small">Heute keine Lücke mehr.</span>'}</div>
    ${b.length ? `<p class="small">Das sind etwa <b>${Math.round(b.reduce((s, [a, c]) => s + (c - a), 0) / (settings.minPerCall || 4))}</b> Anrufe.</p>` : ''}</section>`;
}
function weekPreviewCard(force) {
  if (!force && new Date().getDay() !== 1) return '';
  const days = nextWorkdays(5); const w = weekCalc();
  const offers = A.leads.filter((l) => l.status === 'Angebot erhalten' && dlOpen(l)).length;
  return `<section class="card ${force ? '' : 'highlight'}"><h2>📆 Wochenvorschau</h2>
    <div class="v23-week">${days.map((d) => { const ev = (A.upcoming || []).filter((e) => sameDay(e.date, d)); return `<div><b>${d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}</b><span>${ev.filter((e) => e.kind === 'Termin').length} Termine</span><span>${ev.filter((e) => e.kind !== 'Termin').length} Wiedervorlagen</span></div>`; }).join('')}</div>
    <p class="small">Wochenziel ${w.goal} Termine, also etwa <b>${w.perDay} Anrufe pro Tag</b>. ${offers ? `${offers} Angebote warten auf ein Gespräch.` : ''} ${fristen(7).length ? `${fristen(7).length} Anlässe (Geburtstag, Jahrestag) diese Woche.` : ''}</p></section>`;
}
const OCC_TXT = { Geburtstag: '{anrede}, hier ist {absender}. Ich wünsche Ihnen alles Gute zum Geburtstag, vor allem Gesundheit! Einen schönen Tag Ihnen.', Vertragsjubiläum: '{anrede}, hier ist {absender}. Ihr Tarif läuft jetzt ein weiteres Jahr. Wenn Sie mögen, schauen wir kurz, ob noch alles optimal passt. Wann passt es Ihnen?', Kündigungsfrist: '{anrede}, hier ist {absender}. Bei Ihrem Vertrag steht bald eine Frist an. Sollen wir vorher kurz gemeinsam draufschauen?' };
function occasionCard() {
  const f = fristen(7); if (!f.length) return '';
  return `<section class="card"><h2>🎂 Anlässe diese Woche <span class="count">${f.length}</span></h2><p class="muted small">Guter Grund für einen Kontakt. Die Nachricht sendest du selbst.</p>
    <ul class="list">${f.map((x) => `<li class="row compact"><div class="row-main"><div class="row-title">${x.ic} ${nameLink(x.lead)}</div><div class="row-meta">${esc(x.label)} · ${fmtD(x.date)}</div></div><div class="row-actions">${waNumber(x.lead.phone) ? `<a class="chip" target="_blank" rel="noopener" data-tpl="${esc(x.label)}" href="https://wa.me/${waNumber(x.lead.phone)}?text=${encodeURIComponent(fillV(OCC_TXT[x.label] || OCC_TXT.Geburtstag, x.lead))}">💬 Nachricht</a>` : ''}${telLink(x.lead)}</div></li>`).join('')}</ul></section>`;
}

/* ====================== N45 letzte Nummern, N47 Satzzeichen beim Diktat ====================== */
function clipPushNum(n) { V23.clip = [n, ...V23.clip.filter((x) => x !== n)].slice(0, 5); s23('clip'); }
function clipPush(l) { clipPushNum(l.phone.replace(/\s/g, '')); }
document.addEventListener('click', (e) => { const a = e.target.closest('a[href^="tel:"]'); if (a) clipPushNum(a.getAttribute('href').slice(4)); }, true);
function clipDialog() {
  const d = v2Dialog(`<h2>📋 Letzte Nummern</h2><ul class="list">${V23.clip.map((n) => { const l = A?.leads.find((x) => normNum(x.phone) === normNum(n)); return `<li class="row compact"><div class="row-main"><div class="row-title">${esc(n)}</div><div class="row-meta">${l ? esc(l.name) : ''}</div></div><div class="row-actions"><button type="button" class="chip" data-clip="${esc(n)}">Kopieren</button></div></li>`; }).join('') || '<li class="empty">Noch keine.</li>'}</ul><div class="dlg-actions"><button value="close" class="btn primary">OK</button></div>`);
  d.querySelectorAll('[data-clip]').forEach((b) => (b.onclick = async () => { await copyText(b.dataset.clip); toast('Kopiert'); }));
}
const PUNCT = [[/\s*\bkomma\b/gi, ','], [/\s*\bpunkt\b/gi, '.'], [/\s*\bfragezeichen\b/gi, '?'], [/\s*\bausrufezeichen\b/gi, '!'], [/\s*\bdoppelpunkt\b/gi, ':'], [/\s*\bneue zeile\b\s*/gi, '\n']];
function punctFix(t) {
  let s = t; for (const [r, x] of PUNCT) s = s.replace(r, x);
  s = s.replace(/([.!?]\s+|^|\n)([a-zäöü])/g, (m, a, b) => a + b.toUpperCase()).replace(/\s+([,.!?:])/g, '$1').replace(/([,.!?:])(?=[^\s\n\d])/g, '$1 ');
  return s;
}
const _dictate23 = dictate;
dictate = function (input, btn) {
  const r = _dictate23(input, btn);
  if (settings.dictPunct && input && !input.dataset.punct) { input.dataset.punct = '1'; input.addEventListener('input', () => { if (!rec) return; const v = punctFix(input.value); if (v !== input.value) input.value = v; }); }
  return r;
};

/* ====================== Einhängen: Durchlauf-Reiter, Tagesbericht, Akte-Checkliste ====================== */
const _renderDL23 = renderDL;
renderDL = function () {
  _renderDL23();
  const v = $('#view-durchlauf'); if (!v || !A) return;
  v.querySelector('.v2-head')?.insertAdjacentHTML('afterend', resumeBanner() + focusBar() + (V23.qWarn ? `<div class="v23-warn">⚠️ ${esc(V23.qWarn)}</div>` : ''));
  $('#v23-resume')?.addEventListener('click', () => { const r = pref.get('dlResume', null); if (r) dlStart(r.id); });
  $('#v23-resume-x')?.addEventListener('click', () => { pref.set('dlResume', null); renderDL(); });
  // Tag-Filter
  const tags = [...new Set(Object.values(V23.tags).flat())].sort();
  if (tags.length) v.querySelector('.dl-filters')?.insertAdjacentHTML('beforeend', `<select id="v23-tag"><option value="">Alle Tags</option>${tags.map((t) => `<option ${t === DL.tag ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`);
  $('#v23-tag')?.addEventListener('change', (e) => { DL.tag = e.target.value; renderDL(); });
  // Tags in den Zeilen
  v.querySelectorAll('[data-dl-key]').forEach((r) => { const t = V23.tags[r.dataset.dlKey]; const c = r.querySelector('.chips'); if (c) { if (t) c.insertAdjacentHTML('beforeend', t.map((x) => `<span class="dl-tag">🏷️ ${esc(x)}</span>`).join('')); if (isPausedLead(leadByKey(r.dataset.dlKey) || {})) c.insertAdjacentHTML('beforeend', '<span class="dl-tag">⏸ pausiert</span>'); } });
  // F21 Gesprächs-Checkliste je Termin (abhakbar, wird gespeichert)
  v.querySelectorAll('.dl-prep').forEach((p) => {
    const k = p.querySelector('[data-dl-print]')?.dataset.dlPrint; if (!k) return;
    p.querySelectorAll('.dl-check li').forEach((li, i) => { const q = li.textContent.replace(/^☐\s*/, ''); const on = (V23.checks[k] || {})[i]; li.innerHTML = `<label><input type="checkbox" data-chk="${esc(k)}|${i}" ${on ? 'checked' : ''}> ${esc(q)}</label>`; });
  });
  v.querySelectorAll('[data-chk]').forEach((c) => (c.onchange = async () => { const [k, i] = c.dataset.chk.split('|'); (V23.checks[k] ||= {})[i] = c.checked ? Date.now() : 0; await s23('checks'); }));
  const cols = v.querySelectorAll('.grid > .col');
  if (cols[0]) cols[0].querySelector('section')?.insertAdjacentHTML('afterend', apptCheckCard() + closeCheckCard() + weekPreviewCard(false) + bufferCard());
  if (cols[1]) cols[1].insertAdjacentHTML('beforeend', occasionCard() + handoverCard() + tplCard() + bestCard() + coachCard() + sourceCard());
  const head = v.querySelector('.v22-day');
  if (head && !$('#v23-fm')) head.insertAdjacentHTML('beforeend', '<button type="button" class="btn small ghost" id="v23-fm" title="Seitenleiste und Nebenkarten ausblenden">🎯 Fokus</button><button type="button" class="btn small ghost" id="v23-month">🗓️ Monats-PDF</button>');
  $('#v23-fm').onclick = () => document.body.classList.toggle('v23-focusmode');
  $('#v23-month').onclick = monthPdf;
  paintAmpel(v);
};
function v23Paint() { try { renderDL(); todayV23(); v2RenderTop(); v2RenderSide(); } catch (e) { console.warn('v23', e); } }
function todayV23() {
  const v = $('#view-today'); if (!v || !A) return;
  v.querySelectorAll('.v23-inject').forEach((x) => x.remove());
  const html = plansCard() + (apptCheck().length ? apptCheckCard().replace('class="card highlight"', 'class="card highlight v23-inject"') : '') + (V23.qWarn ? `<div class="v23-warn v23-inject">⚠️ ${esc(V23.qWarn)}</div>` : '') + (new Date().getDay() === 5 && settings.coach ? coachCard().replace('<section class="card', '<section class="card v23-inject') : '');
  if (html) v.insertAdjacentHTML('afterbegin', html);
  paintAmpel(v);
}
new MutationObserver(() => { clearTimeout(paintAmpel.t); paintAmpel.t = setTimeout(() => paintAmpel($('main')), 150); }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });

/* ---------- Menüs ---------- */
(() => {
  const dl = APPS.find((a) => a.id === 'dl'); const m0 = dl.menu;
  dl.menu = () => { const m = m0();
    m[1][1].push({ t: '📋 Termin-Check', go: ['durchlauf', '📋 Termin-Check'], n: () => apptCheck().length, red: true }, { t: '🎂 Anlässe', go: ['durchlauf', '🎂 Anlässe'], n: () => fristen(7).length }, { t: '🔭 Nach der Übergabe', go: ['durchlauf', '🔭 Nach der Übergabe'] });
    m[2][1].splice(1, 0, { t: '🆚 Vorlagen-Vergleich', go: ['durchlauf', '🆚 Vorlagen-Vergleich'] }, { t: '🏆 Bestwerte', go: ['durchlauf', '🏆 Deine Bestwerte'] }, { t: '🧑‍🏫 Wochen-Coach', go: ['durchlauf', '🧑‍🏫 Wochen-Coach'] }, { t: '💶 Herkunft je Euro', go: ['durchlauf', '💶 Herkunft je Euro'] }, { t: '🗓️ Monats-PDF', fn: monthPdf });
    m[3][1].push({ t: '🧱 Puffer-Planer', go: ['durchlauf', '🧱 Puffer-Planer'] }, { t: '🔎 Notizen durchsuchen', fn: () => noteSearch() }, { t: '⌨️ Tastenkürzel (?)', fn: keyHelp });
    return m; };
  const lead = APPS.find((a) => a.id === 'lead'); const l0 = lead.menu;
  lead.menu = () => { const m = l0(); m[2][1].push({ t: '💾 Cockpit-Backup', fn: backupDownload }, { t: '⬆️ Backup einspielen', fn: () => $('#v23-restore').click() }, { t: '🧪 Selbsttest', fn: selfTest }); return m; };
})();
(() => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/json'; i.id = 'v23-restore'; i.hidden = true; i.onchange = () => i.files[0] && backupRestore(i.files[0]); document.body.appendChild(i); })();

/* ---------- Einstellungen ---------- */
(() => {
  const box = $('.dl-set'); if (!box) return;
  const ck = (n, t) => `<label class="check-line"><span><input type="checkbox" name="${n}"> ${t}</span></label>`;
  box.insertAdjacentHTML('beforeend', `<h3>⚙️ Version 2.3</h3>
    <div class="dlg-grid"><label>Schriftgröße<select name="fontScale"><option value="100">Normal</option><option value="115">Größer</option><option value="130">Groß</option></select></label>
      <label>Start-Ansicht<select name="startApp"><option value="">Zuletzt genutzt</option><option value="lead">📊 Lead-Update</option><option value="dl">📞 Anruf-Durchlauf</option><option value="pipe">🗂️ Pipeline</option><option value="term">📅 Termine</option><option value="ausw">📈 Auswertung</option></select></label>
      <label>Rückgängig-Zeit nach Ergebnis (Sek., 0 = aus)<input type="number" name="undoSec" min="0" max="30"></label>
      <label>Anrufen erlaubt von / bis<span style="display:flex;gap:6px"><input name="callFrom" placeholder="08:00"><input name="callTo" placeholder="20:00"></span></label></div>
    ${ck('newLeadsTop', '🆕 Neue Leads mit Ton ganz oben in den Durchlauf')}${ck('pauseHint', '☕ Hinweis nach 10 Minuten ohne Ergebnis')}${ck('quietGuard', '🌙 Ruhezeiten-Warnung (Sonntag, Feiertag, früh, spät)')}
    ${ck('offerNf', '📄 Angebot-Nachfassung nach 2, 5 und 10 Tagen als Aufgabe')}${ck('tplStats', '🆚 Vorlagen-Vergleich mitzählen')}${ck('ampel', '🚦 Ampel an jedem Lead')}${ck('success', '🎉 Erfolgs-Moment bei Termin')}
    ${ck('tzHint', '🌍 Zeitzonen-Hinweis bei Auslandsnummern')}${ck('dictPunct', '🎤 Satzzeichen beim Diktat („Komma“, „Punkt“ …)')}${ck('autoBackup', '💾 Abends automatisch ein Cockpit-Backup')}${ck('coach', '🧑‍🏫 Wochen-Coach')}`);
  $('#settings').addEventListener('close', () => { pref.set('startApp', settings.startApp || ''); applyFont(); });
})();

/* ---------- Analyse und erstes Zeichnen ---------- */
const _postAnalyze23 = postAnalyze;
postAnalyze = function (a) { _postAnalyze23(a); try { qualityWatch(a); } catch (e) {} };
const _v2AfterRender23 = v2AfterRender;
v2AfterRender = function () {
  v23Defaults(); applyFont();
  _v2AfterRender23();
  try { todayV23(); } catch (e) { console.warn('v23', e); }
  newLeadsCheck(); offerNfRun().then(() => { try { renderDL(); } catch (e) {} }); autoBackup();
};
(async () => {
  await v23Load(); v23Defaults(); applyFont();
  if (A) v23Paint();
})();
