/* Lead-Cockpit 2.1
 * Neuer Reiter „Anruf-Durchlauf“: eigene Listen (selbst gewählte Leads, Filter, mehrere gespeicherte Listen),
 * Lead für Lead mit dem Anruf-Modus durchgehen, Nummer wird kopiert.
 * Dazu: beste Anrufzeit je Lead, Erreichbarkeits-Zähler (Wechsel zu WhatsApp), Nachfass-Reihen mit festen Abständen,
 * Potenzial-Score (Beitrag und Tarif-Alter), Einwand-Bibliothek, Terminquote nach Liste und Uhrzeit,
 * eingeschlafene Leads wecken, Gesprächs-Vorbereitung, Empfehlungs-Anfrage.
 * Alles bleibt lokal in Chrome. Ins CRM schreibt nur der bestehende Anruf-Modus, und nur per Klick. */

/* ====================== Einstellungen und Speicher ====================== */
Object.assign(DEFAULTS, { dlCopy: true, waAfter: 3, dlSeries: '1:call,2:call,4:wa,7:call,14:mail', sleepDays: 30, potScore: true });
const DL = { lists: [], active: pref.get('dlActive', ''), log: [], nfr: {}, objUse: {}, running: null, filter: 'prio', q: '', src: '', ins: '', minP: '', sel: {}, delAsk: '', sort: '' };
async function dlLoad() {
  DL.lists = await store.get('dlLists', []);
  DL.log = await store.get('dlLog', []);
  DL.nfr = await store.get('dlNfr', {});
  DL.objUse = await store.get('objUse', {});
  if (!DL.lists.find((x) => x.id === DL.active)) DL.active = DL.lists[0]?.id || '';
}
const dlSaveLists = () => store.set('dlLists', DL.lists);
const dlList = () => DL.lists.find((x) => x.id === DL.active) || null;
const dlLeads = (list) => (list ? list.keys.map((k) => leadByKey(k)).filter(Boolean) : []);
const dlOpen = (l) => l && !l.closed && !l.lost && !DEAD.includes(l.status);
const isBadNum = (l) => !!(window.BADNUM && l && window.BADNUM[l.key]);
const dayStart = (t = Date.now()) => new Date(new Date(t).toDateString()).getTime();
function dlSettingsDefaults() { for (const k of ['dlCopy', 'waAfter', 'dlSeries', 'sleepDays', 'potScore']) if (settings[k] === undefined) settings[k] = DEFAULTS[k]; }

function dlNewList(name, keys) {
  const l = { id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name || 'Neue Liste', keys: [...new Set(keys || [])], res: {}, created: Date.now() };
  DL.lists.push(l); DL.active = l.id; pref.set('dlActive', l.id); dlSaveLists();
  return l;
}
function dlAdd(keys, quiet) {
  let list = dlList(); if (!list) list = dlNewList('Meine Liste');
  const before = list.keys.length;
  for (const k of keys) if (k && !list.keys.includes(k)) list.keys.push(k);
  dlSaveLists();
  const n = list.keys.length - before;
  if (!quiet) toast(n ? `✓ ${n} Lead${n > 1 ? 's' : ''} in „${list.name}“` : 'Schon in der Liste');
  return n;
}

/* ====================== Anruf-Protokoll (lokal) ====================== */
// Jeder Klick auf ein Ergebnis im Anruf-Modus wird hier lokal gemerkt (Grundlage für beste Zeit, Zähler und Terminquote).
async function dlLogResult(l, kind) {
  const now = new Date();
  DL.log.push({ k: l.key, s: l.list || '', d: DL.running ? (dlList()?.name || '') : '', h: now.getHours(), w: (now.getDay() + 6) % 7, r: kind, ts: now.getTime() });
  if (DL.log.length > 5000) DL.log = DL.log.slice(-5000);
  await store.set('dlLog', DL.log);
}
const isHit = (r) => r !== 'notReached';

/* ---------- Erreichbarkeits-Zähler ---------- */
function reachCount(l) {
  let n = 0;
  for (let i = DL.log.length - 1; i >= 0; i--) { const x = DL.log[i]; if (x.k !== l.key) continue; if (x.r === 'notReached') n++; else break; }
  return OPEN_UNREACHED.includes(l.status) ? Math.max(n, l.attempts || 0) : n;
}
const waSwitch = (l) => (settings.waAfter || 3) > 0 && reachCount(l) >= (settings.waAfter || 3) && !!waNumber(l.phone);
function reachChip(l) {
  const n = reachCount(l); if (!n) return '';
  return `<span class="dl-tag ${waSwitch(l) ? 'r' : ''}" title="So oft hintereinander nicht erreicht">📵 ${n}×</span>`;
}
function callbackWaLink(l, label) {
  const n = waNumber(l.phone); if (!n) return '';
  const t = fillTpl(TPL.wa.callback || CALLBACK_WA, l, senderName() || settings.firstName);
  return `<a class="chip" href="https://wa.me/${n}?text=${encodeURIComponent(t)}" target="_blank" rel="noopener">💬 ${label || 'WhatsApp schreiben'}</a>`;
}

/* ---------- Beste Anrufzeit je Lead ---------- */
function bestTime(l) {
  const own = DL.log.filter((x) => x.k === l.key && isHit(x.r));
  if (own.length) {
    const c = {}; own.forEach((x) => (c[x.h] = (c[x.h] || 0) + 1));
    const h = +Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
    return { h, txt: `erreicht gegen ${h} Uhr`, src: 'eigene Anrufe' };
  }
  const fit = leadTimeFit(l.id ? DETAILS[l.id] : null, null, new Date().getHours());
  if (fit.hint && /Wunsch laut Notiz|Erreicht meist gegen|schon um diese Uhrzeit/.test(fit.hint)) {
    const m = fit.hint.match(/(\d{1,2}) Uhr/);
    return { h: m ? +m[1] : null, txt: fit.hint.replace(/ – .*$/, '').replace(/\.$/, ''), src: 'CRM-Verlauf' };
  }
  return null;
}
function globalHours() {
  const H = {};
  for (const x of DL.log) { const o = (H[x.h] ||= { t: 0, hit: 0 }); o.t++; if (isHit(x.r)) o.hit++; }
  if (DL.log.length < 20) return { best: null };
  const rows = Object.entries(H).filter(([h, v]) => v.t >= 5 && +h >= 7 && +h <= 21).map(([h, v]) => ({ h: +h, rate: v.hit / v.t }));
  if (rows.length) return { best: rows.sort((a, b) => b.rate - a.rate)[0].h };
  try { const b = bestCallTimes(DETAILS).best[0]; return { best: b ? b.k : null }; } catch (e) { return { best: null }; }
}
function timeChip(l) {
  const b = bestTime(l); if (!b) return '';
  const now = new Date().getHours(); const fit = b.h != null && Math.abs(b.h - now) <= 1;
  return `<span class="dl-tag ${fit ? 'g' : ''}" title="Beste Anrufzeit (${esc(b.src)})">🕐 ${b.h != null ? b.h + ' Uhr' : esc(b.txt)}${fit ? ' · jetzt' : ''}</span>`;
}

/* ---------- Nachfass-Reihen mit festen Abständen ---------- */
const NFR_LABEL = { call: '📞 Anruf', wa: '💬 WhatsApp', mail: '✉️ E-Mail' };
function nfrPlan() {
  return String(settings.dlSeries || DEFAULTS.dlSeries).split(',').map((x) => x.trim().split(':')).filter(([d, k]) => +d > 0 && NFR_LABEL[k]).map(([d, k]) => ({ day: +d, kind: k })).sort((a, b) => a.day - b.day);
}
function nfrOf(l) {
  const s = DL.nfr[l.key]; if (!s) return null;
  const plan = nfrPlan(); const st = plan[s.step];
  if (!st) return { done: true, step: s.step, total: plan.length };
  const due = s.start + st.day * 864e5;
  return { ...st, step: s.step, total: plan.length, due, isDue: due <= dayStart() };
}
async function nfrUpdate(l, kind) {
  if (kind === 'notReached') {
    const s = DL.nfr[l.key];
    if (!s) DL.nfr[l.key] = { start: dayStart(), step: 0 };
    else s.step = Math.min(s.step + 1, nfrPlan().length);
  } else if (kind !== 'skip') delete DL.nfr[l.key];
  await store.set('dlNfr', DL.nfr);
}
function nfrText(l) {
  const n = nfrOf(l); if (!n) return '';
  if (n.done) return 'Nachfass-Reihe durch: alle Schritte versucht.';
  const d = new Date(n.due);
  return `Nachfass-Reihe Schritt ${n.step + 1} von ${n.total}: ${NFR_LABEL[n.kind]} ${n.isDue ? 'heute fällig' : 'am ' + fmtD(d)}`;
}
function nfrDue() { return (A?.leads || []).filter((l) => dlOpen(l) && nfrOf(l)?.isDue); }
function nfrAction(l) {
  const n = nfrOf(l); if (!n || n.done) return '';
  if (n.kind === 'wa') return callbackWaLink(l, 'WhatsApp');
  if (n.kind === 'mail' && l.email) return `<button type="button" class="chip" data-fup="${esc(l.key)}">✉️ Nachfass-Mail</button>`;
  return telLink(l);
}

/* ---------- Potenzial-Score: Beitragshöhe und Tarif-Alter ---------- */
function yearsInsured(l) {
  const f = (l.id && DETAILS[l.id] && DETAILS[l.id].f) || {};
  const m = String(f['Versichert seit'] || f['Beginn Versicherung'] || '').match(/(19|20)\d{2}/);
  return m ? new Date().getFullYear() - +m[0] : null;
}
function potBoost(l) {
  if (!settings.potScore || l.closed || l.lost) return { b: 0, why: '' };
  let b = 0; const why = [];
  const p = l.premium || 0;
  if (p >= 800) { b += 10; why.push('hoher Beitrag'); } else if (p >= 600) { b += 6; why.push('guter Beitrag'); } else if (p >= 400) b += 3;
  const y = yearsInsured(l);
  if (y != null && y >= 10) { b += 8; why.push(`Tarif seit ${y} Jahren`); } else if (y != null && y >= 5) { b += 4; why.push(`Tarif seit ${y} Jahren`); }
  return { b, why: why.join(', ') };
}
const _postAnalyze21 = postAnalyze;
postAnalyze = function (a) {
  _postAnalyze21(a);
  try {
    dlSettingsDefaults();
    for (const l of a.leads) { const p = potBoost(l); l.pot = p; if (p.b && l.score != null) l.score = Math.min(100, l.score + p.b); }
    if (settings.potScore && a.prio) {
      a.prio = a.prio.map((x) => { const p = x.lead.pot || { b: 0 }; const top = /^Termin heute/.test(x.why) ? 1000 : 0; return { ...x, rank: x.rank + p.b, _o: x.rank + p.b + top, why: p.why && !x.why.includes('💶') ? `${x.why} · 💶 ${p.why}` : x.why }; })
        .sort((m, n) => n._o - m._o);
    }
  } catch (e) { console.warn('v21 Score', e); }
};
const potChip = (l) => (l.pot && l.pot.why ? `<span class="dl-tag v" title="Potenzial: mehr Ersparnis möglich">💶 ${esc(l.pot.why)}</span>` : '');

/* ====================== Einwand-Bibliothek ====================== */
const OBJ_LIB = [
  ['Kein Interesse', 'Verstehe ich gut. Darf ich trotzdem kurz fragen: Wissen Sie, wie viel Sie bei gleichem Schutz sparen könnten? Der Check ist kostenlos und unverbindlich.'],
  ['Keine Zeit', 'Kein Problem. Wann passt es Ihnen besser? Es dauert nur 10 bis 15 Minuten, und ich richte mich nach Ihnen.'],
  ['Schicken Sie mir was per E-Mail', 'Mache ich gern. Damit es wirklich zu Ihnen passt: Was zahlen Sie aktuell ungefähr im Monat und bei welcher Gesellschaft sind Sie?'],
  ['Ich will keine Leistungen verlieren', 'Genau darum geht es: Die Tarifoptimierung nach § 204 VVG ist ein Wechsel innerhalb Ihrer Gesellschaft. Für gleichwertige Leistungen gibt es keine neue Gesundheitsprüfung.'],
  ['Bin zufrieden mit meinem Tarif', 'Das freut mich. Viele unserer Kunden waren auch zufrieden und zahlen jetzt trotzdem deutlich weniger für fast dieselben Leistungen. Ein kurzer Blick schadet nicht, oder?'],
  ['Was kostet mich das?', 'Der Check ist für Sie kostenlos. Erst wenn wir wirklich eine Ersparnis finden und Sie das möchten, sprechen wir über alles Weitere. Sie gehen kein Risiko ein.'],
  ['Mein Vermittler kümmert sich', 'Sehr gut, dass Sie betreut werden. Die Tarifoptimierung nach § 204 VVG machen viele Vermittler aber nicht, weil sie daran nichts verdienen. Ein zweiter Blick lohnt sich deshalb.'],
  ['Das ist mir zu kompliziert', 'Verstehe ich. Sie müssen dafür fast nichts tun. Sie geben uns eine Vollmacht, und wir holen alle Angebote bei Ihrer Gesellschaft ein. Sie entscheiden am Ende nur noch.'],
  ['Ich habe schon gewechselt', 'Gut zu wissen. Wann war das ungefähr? Seitdem gibt es oft neue Tarife, und nach einer Erhöhung lohnt sich ein neuer Blick fast immer.'],
  ['Woher haben Sie meine Nummer?', 'Sie hatten sich bei uns über die private Krankenversicherung informiert. Ich melde mich, weil Sie damals Interesse an einer Beitragsersparnis hatten.'],
  ['Ich überlege es mir', 'Sehr gern. Was genau möchten Sie sich noch überlegen? Dann kann ich Ihnen gezielt die passenden Infos geben.'],
  ['Ich bin bald in Rente', 'Gerade dann lohnt es sich. Im Alter zählt jeder Euro, und mit der Tarifoptimierung nach § 204 VVG lässt sich der Beitrag oft spürbar senken.'],
  ['Ich wechsle zurück in die gesetzliche', 'Das ist oft gar nicht mehr möglich oder sehr teuer. Lassen Sie uns vorher kurz prüfen, wie viel Sie in Ihrer jetzigen Gesellschaft sparen können.'],
  ['Rufen Sie später an', 'Mache ich. Wann erreiche ich Sie am besten, eher vormittags oder am späten Nachmittag?'],
];
function objAll() {
  const own = (TPL.objections && TPL.objections.length ? TPL.objections : []);
  const seen = new Set(own.map(([o]) => o.toLowerCase()));
  return [...own.map(([o, t]) => [o, t, true]), ...OBJ_LIB.filter(([o]) => !seen.has(o.toLowerCase())).map(([o, t]) => [o, t, false])];
}
function objPanel() {
  return `<div class="dl-obj" id="dl-obj" hidden>
    <div class="dl-obj-head"><input id="dl-obj-q" placeholder="Einwand suchen, z. B. „Zeit“ …"><button type="button" class="chip" id="dl-obj-new">＋ Eigener Einwand</button></div>
    <div class="dl-obj-add" id="dl-obj-add" hidden><input id="dl-obj-o" placeholder="Einwand"><textarea id="dl-obj-t" rows="2" placeholder="Deine Antwort"></textarea><button type="button" class="btn small primary" id="dl-obj-save">Speichern</button></div>
    <ul class="dl-obj-list" id="dl-obj-list"></ul></div>`;
}
function objPaint() {
  const q = ($('#dl-obj-q')?.value || '').toLowerCase().trim();
  const rows = objAll().filter(([o, t]) => !q || o.toLowerCase().includes(q) || t.toLowerCase().includes(q));
  const ul = $('#dl-obj-list'); if (!ul) return;
  ul.innerHTML = rows.map(([o, t, own], i) => `<li data-obj-i="${i}"><b>${esc(o)}${own ? ' <span class="dl-tag">eigener</span>' : ''}${DL.objUse[o] ? ` <span class="muted small">${DL.objUse[o]}× genutzt</span>` : ''}</b><span>${esc(t)}</span></li>`).join('') || '<li class="muted small">Nichts gefunden.</li>';
  ul.querySelectorAll('[data-obj-i]').forEach((li) => (li.onclick = async () => {
    const [o, t] = rows[+li.dataset.objI];
    ul.querySelectorAll('li').forEach((x) => x.classList.toggle('on', x === li));
    DL.objUse[o] = (DL.objUse[o] || 0) + 1; store.set('objUse', DL.objUse);
    const l = CQ[CI]; if (l) DL.lastObj = { k: l.key, o };
    await copyText(t); toast('Antwort kopiert');
  }));
}
function bindObj() {
  const btn = $('#dl-obj-btn'); if (!btn) return;
  btn.onclick = () => { const p = $('#dl-obj'); p.hidden = !p.hidden; if (!p.hidden) { objPaint(); $('#dl-obj-q').focus(); } };
  $('#dl-obj-q').oninput = objPaint;
  $('#dl-obj-new').onclick = () => { $('#dl-obj-add').hidden = !$('#dl-obj-add').hidden; };
  $('#dl-obj-save').onclick = async () => {
    const o = $('#dl-obj-o').value.trim(), t = $('#dl-obj-t').value.trim(); if (!o || !t) { toast('Bitte Einwand und Antwort eintragen.'); return; }
    TPL.objections = [...(TPL.objections && TPL.objections.length ? TPL.objections : OBJECTIONS), [o, t]];
    await store.set('templates', TPL); $('#dl-obj-add').hidden = true; $('#dl-obj-o').value = $('#dl-obj-t').value = ''; objPaint(); toast('✓ Einwand gespeichert');
  };
}

/* ====================== Anruf-Modus erweitern ====================== */
const _renderCall21 = renderCall;
renderCall = function () {
  _renderCall21();
  const l = CQ[CI];
  if (!l) { if (DL.running) dlDoneSummary(); return; }
  const list = DL.running ? DL.lists.find((x) => x.id === DL.running) : null;
  const n = nfrText(l), bt = bestTime(l), rc = reachCount(l);
  const html = `<div class="dl-call">
    ${list ? `<div class="dl-call-list">📋 Durchlauf „${esc(list.name)}“ · noch ${CQ.length - CI - 1} danach${settings.dlCopy && l.phone ? ' · <b>📋 Nummer kopiert</b>' : ''}</div>` : ''}
    <div class="chips">${timeChip(l)}${reachChip(l)}${potChip(l)}${n ? `<span class="dl-tag">🔁 ${esc(n)}</span>` : ''}<button type="button" class="chip" id="dl-obj-btn">📚 Einwand-Bibliothek</button></div>
    ${bt ? `<p class="muted small">🕐 Beste Zeit: ${esc(bt.txt)} (${esc(bt.src)})</p>` : (globalHours().best != null ? `<p class="muted small">🕐 Allgemein am besten erreichbar gegen ${globalHours().best} Uhr (alle deine Anrufe)</p>` : '')}
    ${waSwitch(l) ? `<div class="dl-wa">📵 ${rc}× nicht erreicht. Lieber per WhatsApp schreiben statt wieder anzurufen. ${callbackWaLink(l, 'Rückruf-Bitte per WhatsApp')}</div>` : ''}
    ${objPanel()}</div>`;
  const head = $('#call-body .call-head');
  if (head) head.insertAdjacentHTML('afterend', html); else $('#call-body').insertAdjacentHTML('afterbegin', html);
  bindObj();
  if (DL.running && settings.dlCopy && l.phone) copyText(l.phone.replace(/\s/g, ''));
};
const _callResult21 = callResult;
callResult = async function (kind) {
  const l = CQ[CI], before = CI;
  await _callResult21(kind);
  if (!l || kind === 'skip' || CI === before) return; // nichts eingetragen
  try {
    await dlLogResult(l, kind);
    await nfrUpdate(l, kind);
    if (DL.lastObj && DL.lastObj.k === l.key && kind === 'noInterest') { const g = await store.get('lossReasons', {}); g[DL.lastObj.o] = (g[DL.lastObj.o] || 0) + 1; await store.set('lossReasons', g); }
    DL.lastObj = null;
    if (DL.running) { const list = DL.lists.find((x) => x.id === DL.running); if (list) { (list.res ||= {})[l.key] = { r: kind, ts: Date.now() }; await dlSaveLists(); } }
  } catch (e) { console.warn('v21 Protokoll', e); }
};
document.querySelectorAll('#call-actions [data-res]').forEach((b) => (b.onclick = () => callResult(b.dataset.res)));
$('#call-dlg').addEventListener('close', () => { DL.running = null; });

const RES_ICON = { notReached: '📵 nicht erreicht', reached: '✅ erreicht', termin: '📅 Termin', later: '🔁 Rückruf', noInterest: '✖ kein Interesse' };
function dlDoneSummary() {
  const list = DL.lists.find((x) => x.id === DL.running); if (!list) return;
  const c = {}; Object.values(list.res || {}).forEach((x) => (c[x.r] = (c[x.r] || 0) + 1));
  const box = $('#call-body .call-done'); if (!box) return;
  box.insertAdjacentHTML('beforeend', `<p>Liste „${esc(list.name)}“: ${Object.entries(c).map(([k, v]) => `${RES_ICON[k] || k} <b>${v}</b>`).join(' · ') || 'keine Ergebnisse'}</p>`);
}
function dlStart(listId, fromKey) {
  const list = DL.lists.find((x) => x.id === listId); if (!list) return;
  const all = dlLeads(list).filter((l) => l.phone && !isBadNum(l));
  let q = all.filter((l) => !(list.res || {})[l.key]);
  if (!q.length) { list.res = {}; q = all; dlSaveLists(); }
  if (fromKey) { const i = all.findIndex((l) => l.key === fromKey); if (i >= 0) q = all.slice(i); }
  if (!q.length) { toast('In dieser Liste sind keine Leads mit Telefonnummer.'); return; }
  DL.running = list.id; CQ = q; CI = 0;
  renderCall(); $('#call-dlg').showModal();
}

/* ====================== Filter zum Hinzufügen ====================== */
const sleepingLeads = () => (A?.leads || []).filter((l) => dlOpen(l) && !(l.nextAppt && l.nextAppt > new Date()) && (l.phone || l.email) && l.lastDays != null && l.lastDays >= (settings.sleepDays || 30)
  && !(DISMISSED['sleep|' + l.key] > Date.now() - (settings.sleepDays || 30) * 864e5)).sort((a, b) => (b.premium || 0) - (a.premium || 0));
const isToday = (d) => d && dayStart(d.getTime ? d.getTime() : d) <= dayStart();
const DL_F = {
  prio: ['🎯 Jetzt anrufen', () => (A.prio || []).map((p) => p.lead)],
  hot: ['🔥 Hot', () => A.leads.filter((l) => l.hot && dlOpen(l))],
  ne: ['📵 Nicht erreicht', () => A.leads.filter((l) => dlOpen(l) && OPEN_UNREACHED.includes(l.status) && l.attempts > 0)],
  neu: ['🆕 Neu', () => A.leads.filter((l) => l.status === 'Neu')],
  due: ['📅 Fällig heute', () => A.leads.filter((l) => dlOpen(l) && (isToday(l.nextFollow) || isToday(l.plannedFollow) || (l.nextAppt && sameDay(l.nextAppt, new Date())) || nfOf(l)?.due || nfrOf(l)?.isDue))],
  nfr: ['🔁 Nachfass-Reihe fällig', () => nfrDue()],
  wa: ['💬 WhatsApp statt Anruf', () => A.leads.filter((l) => dlOpen(l) && waSwitch(l))],
  sleep: ['💤 Eingeschlafen', () => sleepingLeads()],
  offer: ['📄 Angebot / Mandat', () => A.leads.filter((l) => dlOpen(l) && (OFFER_WAIT.includes(l.status) || ['Angebot erhalten', 'Mandat versendet'].includes(l.status)))],
  all: ['📋 Alle offenen', () => A.leads.filter(dlOpen)],
};
function dlFiltered() {
  let r = (DL_F[DL.filter] || DL_F.prio)[1]().filter((l) => l && l.phone && !isBadNum(l));
  if (DL.src) r = r.filter((l) => (l.list || '') === DL.src);
  if (DL.ins) r = r.filter((l) => (l.insurer || '') === DL.ins);
  if (+DL.minP) r = r.filter((l) => (l.premium || 0) >= +DL.minP);
  if (DL.q) { const q = DL.q.toLowerCase(); r = r.filter((l) => [l.name, l.phone, l.email, l.insurer, l.list].join(' ').toLowerCase().includes(q)); }
  return [...new Map(r.map((l) => [l.key, l])).values()];
}

/* ====================== Ansicht „Anruf-Durchlauf“ ====================== */
function dlRow(l, i, list) {
  const res = list && (list.res || {})[l.key];
  return `<li class="row compact dl-row ${res ? 'done' : ''}" data-dl-key="${esc(l.key)}">
    <span class="dl-n">${i + 1}</span>
    <div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)} ${scorePill(l.score)}</div>
      <div class="row-meta">${leadMeta(l)}${l.list ? ' · ' + esc(l.list) : ''}</div>
      <div class="chips">${timeChip(l)}${reachChip(l)}${potChip(l)}${nfrOf(l) && !nfrOf(l).done ? `<span class="dl-tag">🔁 ${nfrOf(l).isDue ? 'heute' : fmtD(new Date(nfrOf(l).due))}: ${NFR_LABEL[nfrOf(l).kind]}</span>` : ''}${res ? `<span class="dl-tag g">${RES_ICON[res.r] || res.r}</span>` : ''}</div></div>
    <div class="row-actions"><button type="button" class="chip icon" data-dl-go="${esc(l.key)}" title="Ab hier anrufen">▶️</button>${waSwitch(l) ? callbackWaLink(l, '') : ''}<button type="button" class="chip icon" data-dl-up="${i}" title="Nach oben">↑</button><button type="button" class="chip icon" data-dl-down="${i}" title="Nach unten">↓</button><button type="button" class="chip icon" data-dl-rm="${esc(l.key)}" title="Aus der Liste nehmen">✕</button></div></li>`;
}
function dlPickRow(l, list) {
  const inL = list && list.keys.includes(l.key);
  return `<li class="row compact"><label class="dl-pick"><input type="checkbox" data-dl-sel="${esc(l.key)}" ${DL.sel[l.key] ? 'checked' : ''} ${inL ? 'disabled' : ''}></label>
    <div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)} ${scorePill(l.score)}</div><div class="row-meta">${leadMeta(l)}${l.list ? ' · ' + esc(l.list) : ''}${l.lastWhen ? ' · ' + esc(l.lastWhen) : ''}</div></div>
    <div class="row-actions">${inL ? '<span class="dl-tag g">✓ drin</span>' : `<button type="button" class="chip" data-dl-add1="${esc(l.key)}">＋</button>`}</div></li>`;
}
function wakeWaText(l) {
  const url = bookingUrl();
  return fillTpl(`{anrede}, hier ist {absender}. Wir hatten vor einiger Zeit wegen Ihrer privaten Krankenversicherung Kontakt. Zum 1. Januar erhöhen viele Gesellschaften wieder die Beiträge, und mit einer Tarifoptimierung nach § 204 VVG lässt sich das oft gut abfedern. Hätten Sie Lust auf ein kurzes Telefonat? ${url ? 'Hier können Sie sich direkt einen Termin aussuchen: ' + url : 'Wann passt es Ihnen am besten?'}`, l, senderName() || settings.firstName);
}
function wakeDraft(l, sender) {
  return withCalLink({ subject: 'Kurze Nachfrage zu Ihrer privaten Krankenversicherung', body: `${salutation(l.name)},\n\nwir hatten vor einiger Zeit wegen Ihrer privaten Krankenversicherung Kontakt, danach ist es etwas ruhiger geworden. Ich melde mich noch einmal, weil zum 1. Januar viele Gesellschaften die Beiträge erneut erhöhen.\n\nMit einer Tarifoptimierung nach § 204 VVG lässt sich das oft gut abfedern: Sie bleiben bei Ihrer Gesellschaft, behalten Ihre Alterungsrückstellungen und brauchen für gleichwertige Leistungen keine neue Gesundheitsprüfung.\n\nWenn das Thema für Sie noch interessant ist, schauen wir uns Ihren Tarif gern unverbindlich an. Antworten Sie mir einfach kurz.\n\nViele Grüße\n${sender}` });
}
function refWaText(l) {
  return fillTpl('{anrede}, hier ist {absender}. Schön, dass wir Ihren Beitrag mit der Tarifoptimierung nach § 204 VVG senken konnten. Kennen Sie jemanden, der auch privat versichert ist und zu viel bezahlt? Dann geben Sie gern meinen Kontakt weiter, ich kümmere mich genauso sorgfältig darum. Vielen Dank!', l, senderName() || settings.firstName);
}
const waLinkText = (l, text, label) => { const n = waNumber(l.phone); return n ? `<a class="chip" href="https://wa.me/${n}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">💬 ${label}</a>` : ''; };

function quoteRows(key) {
  const g = {};
  for (const x of DL.log) { const k = x[key] || '–'; const o = (g[k] ||= { k, t: 0, hit: 0, ter: 0 }); o.t++; if (isHit(x.r)) o.hit++; if (x.r === 'termin') o.ter++; }
  return Object.values(g).sort((a, b) => b.t - a.t);
}
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
function quoteCard() {
  const n = DL.log.length;
  const bySrc = quoteRows('s'), byDl = quoteRows('d').filter((x) => x.k !== '–');
  const H = {}; for (const x of DL.log) { const o = (H[x.h] ||= { t: 0, hit: 0, ter: 0 }); o.t++; if (isHit(x.r)) o.hit++; if (x.r === 'termin') o.ter++; }
  const hours = []; for (let h = 8; h <= 20; h++) hours.push({ h, ...(H[h] || { t: 0, hit: 0, ter: 0 }) });
  const maxT = Math.max(1, ...hours.map((x) => x.t));
  const tbl = (rows, label) => `<table class="dl-tbl"><tr><th>${label}</th><th>Anrufe</th><th>Erreicht</th><th>Termine</th><th>Terminquote</th></tr>${rows.map((r) => `<tr><td>${esc(r.k)}</td><td>${r.t}</td><td>${r.hit} (${pct(r.hit, r.t)} %)</td><td>${r.ter}</td><td><b>${pct(r.ter, r.t)} %</b></td></tr>`).join('')}</table>`;
  return `<section class="card"><h2>📈 Terminquote <span class="count">${n}</span></h2>
    <p class="muted small">Zählt jedes Ergebnis, das du im Anruf-Modus klickst (nur lokal gespeichert). Terminquote = Termine pro Anruf.</p>
    ${n < 5 ? '<p class="muted small">Noch zu wenige Anrufe. Nach ein paar Durchläufen siehst du hier, welche Liste und welche Uhrzeit am besten läuft.</p>' : `
    <h3>Nach Leadquelle (Liste im CRM)</h3>${tbl(bySrc, 'Liste')}
    ${byDl.length ? `<h3>Nach Durchlauf-Liste</h3>${tbl(byDl, 'Durchlauf')}` : ''}
    <h3>Nach Uhrzeit</h3><div class="dl-hours">${hours.map((x) => `<div title="${x.h} Uhr: ${x.t} Anrufe, ${x.hit} erreicht, ${x.ter} Termine"><i style="height:${Math.round((x.t / maxT) * 60)}px"><b style="height:${x.t ? Math.round((x.hit / x.t) * 100) : 0}%"></b></i><span>${x.h}</span><em>${x.t ? pct(x.ter, x.t) + '%' : ''}</em></div>`).join('')}</div>
    <p class="muted small">Balkenhöhe = Anrufe, dunkler Teil = erreicht, Zahl darunter = Terminquote.</p>`}</section>`;
}
function prepList() {
  const now = Date.now(), end = dayStart() + 2 * 864e5;
  const seen = new Set();
  return (A.leads || []).filter((l) => l.nextAppt && l.nextAppt.getTime() > now - 3600e3 && l.nextAppt.getTime() < end && !seen.has(l.key) && seen.add(l.key)).sort((a, b) => a.nextAppt - b.nextAppt);
}
const PREP_Q = ['Was zahlen Sie aktuell im Monat, und wie hoch ist die Selbstbeteiligung?', 'Welche Leistungen sind Ihnen besonders wichtig (Zahn, Brille, Einbettzimmer, Chefarzt)?', 'Hat Ihre Gesellschaft schon eine Erhöhung für 2027 angekündigt?', 'Gab es in letzter Zeit größere Behandlungen?', 'Wer entscheidet mit, und wann wollen Sie entscheiden?'];
function prepHtml(l, forPrint) {
  const d = l.id ? DETAILS[l.id] : null; const g = callGuide(l, d);
  const mine = (MYNOTES[l.key] || []).slice(0, 3).map((n) => n.t);
  const crm = ((l.id && NOTES[l.id] && NOTES[l.id].items) || notesFallback(l)).slice(0, 3).map((n) => n.t);
  let inc = ''; try { inc = increaseSentence(l, INCR); } catch (e) {}
  return `<div class="dl-prep"><div class="row-title"><span class="v2-date">${l.nextAppt.toLocaleDateString('de-DE', { weekday: 'short' })} ${fmtHM(l.nextAppt)}</span> ${forPrint ? esc(l.name) : nameLink(l)} ${badge(l.status)}</div>
    <p><b>Ziel:</b> ${esc(g.goal)}</p><ul>${g.facts.map((f) => `<li>${esc(f)}</li>`).join('')}${l.pot && l.pot.why ? `<li>💶 Potenzial: ${esc(l.pot.why)}</li>` : ''}${inc ? `<li>📈 ${esc(inc)}</li>` : ''}</ul>
    ${crm.length || mine.length ? `<p><b>Letzte Notizen:</b></p><ul>${[...mine.map((t) => '📝 ' + t), ...crm].slice(0, 5).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <p><b>Fragen fürs Gespräch:</b></p><ul class="dl-check">${PREP_Q.map((q) => `<li>☐ ${esc(q)}</li>`).join('')}</ul>
    ${forPrint ? '' : `<div class="row-actions">${guideBtn(l)}<button type="button" class="chip" data-dl-print="${esc(l.key)}">🖨 Drucken</button>${telLink(l)}</div>`}</div>`;
}

function renderDL() {
  const v = $('#view-durchlauf'); if (!v || !A) return;
  dlSettingsDefaults();
  const list = dlList();
  let leads = dlLeads(list);
  const results = dlFiltered();
  const sources = [...new Set(A.leads.map((l) => l.list).filter(Boolean))].sort();
  const insurers = [...new Set(A.leads.map((l) => l.insurer).filter(Boolean))].sort();
  const done = list ? leads.filter((l) => (list.res || {})[l.key]).length : 0;
  const sleep = sleepingLeads();
  const prep = prepList();
  const refs = referralCandidates(A.leads, HISTORY, A.today, DISMISSED);
  v.innerHTML = `<div class="v2-head"><div><h1>Anruf-Durchlauf</h1><p>Du bestimmst, wer in die Liste kommt. Dann Lead für Lead anrufen: Ergebnis klicken, der nächste kommt sofort, die Nummer ist schon kopiert.</p></div></div>
  <div class="dl-bar">
    <select id="dl-sel" title="Gespeicherte Listen">${DL.lists.map((x) => `<option value="${esc(x.id)}" ${x.id === DL.active ? 'selected' : ''}>${esc(x.name)} (${x.keys.length})</option>`).join('') || '<option value="">Noch keine Liste</option>'}</select>
    <button type="button" class="btn small" id="dl-new">＋ Neue Liste</button>
    ${list ? `<button type="button" class="btn small ghost" id="dl-ren">✏️ Umbenennen</button><button type="button" class="btn small ghost" id="dl-del">${DL.delAsk === list.id ? '⚠️ Wirklich löschen?' : '🗑 Löschen'}</button>` : ''}
    <span class="dl-name" id="dl-name-box" hidden><input id="dl-name" placeholder="Name der Liste"><button type="button" class="btn small primary" id="dl-name-ok">OK</button></span>
  </div>
  <div class="grid"><div class="col">
    <section class="card highlight"><div class="card-head"><h2>📋 ${list ? esc(list.name) : 'Deine Liste'} <span class="count">${leads.length}</span></h2>
      ${leads.length ? `<button type="button" class="btn primary" id="dl-start">▶️ Durchlauf starten${done && done < leads.length ? ` (ab Nr. ${done + 1})` : ''}</button>` : ''}</div>
      ${leads.length ? `<div class="bar"><span class="bar-fill blue" style="width:${pct(done, leads.length)}%"></span></div>
      <div class="chips dl-tools"><span class="muted small">${done} von ${leads.length} erledigt</span>
        <button type="button" class="chip" data-dl-sort="time">🕐 Nach bester Zeit jetzt</button><button type="button" class="chip" data-dl-sort="score">⭐ Nach Score</button><button type="button" class="chip" data-dl-sort="prem">💶 Nach Beitrag</button>
        ${done ? '<button type="button" class="chip" id="dl-clear-done">🧹 Erledigte raus</button><button type="button" class="chip" id="dl-reset">⟲ Ergebnisse zurücksetzen</button>' : ''}</div>
      <ul class="list">${leads.map((l, i) => dlRow(l, i, list)).join('')}</ul>`
      : '<p class="empty">Noch leer. Unter „➕ Leads hinzufügen“ Leads auswählen und mit „＋“ hinzufügen, oder überall im Add-on über den Knopf ＋📞 an einer Lead-Zeile.</p>'}
      <p class="muted small">Jedes Ergebnis zählt wie im Anruf-Modus einen Anrufversuch und trägt Status und Notiz per Klick im CRM ein. Der Durchlauf selbst schreibt nichts ins CRM.</p></section>
    ${nfrDue().length ? `<section class="card"><h2>🔁 Nachfass-Reihe fällig <span class="count">${nfrDue().length}</span></h2><p class="muted small">Feste Abstände nach „nicht erreicht“: ${nfrPlan().map((s) => `Tag ${s.day} ${NFR_LABEL[s.kind]}`).join(', ')}. Änderbar in den ⚙️ Einstellungen.</p>
      <ul class="list">${nfrDue().slice(0, 12).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${esc(nfrText(l))}</div></div><div class="row-actions">${nfrAction(l)}<button type="button" class="chip" data-dl-add1="${esc(l.key)}">＋📞</button></div></li>`).join('')}</ul>
      <button type="button" class="btn small" data-dl-addall="nfr">Alle in die Liste</button></section>` : ''}
    <section class="card"><h2>🎯 Gesprächs-Vorbereitung <span class="count">${prep.length}</span></h2><p class="muted small">Deine Termine heute und morgen, mit allem, was du vorher wissen solltest.</p>
      ${prep.map((l) => prepHtml(l)).join('') || '<p class="empty">Heute und morgen keine Termine.</p>'}</section>
    ${quoteCard()}
  </div><div class="col">
    <section class="card"><h2>➕ Leads hinzufügen</h2>
      <div class="chips">${Object.entries(DL_F).map(([k, [t]]) => `<button type="button" class="chip ${DL.filter === k ? 'on' : ''}" data-dl-f="${k}">${t}</button>`).join('')}</div>
      <div class="dl-filters"><input id="dl-q" placeholder="Suchen: Name, Nummer, Gesellschaft …" value="${esc(DL.q)}">
        <select id="dl-src"><option value="">Alle Leadquellen</option>${sources.map((s) => `<option ${s === DL.src ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select id="dl-ins"><option value="">Alle Gesellschaften</option>${insurers.map((s) => `<option ${s === DL.ins ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <input id="dl-minp" type="number" min="0" step="50" placeholder="ab € Beitrag" value="${esc(DL.minP)}"></div>
      <div class="chips dl-tools"><span class="muted small">${results.length} Treffer</span><button type="button" class="chip" id="dl-add-sel">＋ Ausgewählte</button><button type="button" class="chip" id="dl-add-all">＋ Alle ${results.length}</button><button type="button" class="chip" id="dl-new-from">📋 Als neue Liste</button></div>
      <ul class="list dl-pick-list">${results.slice(0, 80).map((l) => dlPickRow(l, list)).join('') || '<li class="empty">Keine Leads mit Telefonnummer für diesen Filter.</li>'}</ul>
      ${results.length > 80 ? `<p class="muted small">… und ${results.length - 80} weitere. Mit Suche oder Filter eingrenzen oder „＋ Alle“ nutzen.</p>` : ''}</section>
    <section class="card"><h2>💤 Eingeschlafene Leads <span class="count">${sleep.length}</span></h2><p class="muted small">Offene Leads ohne Aktivität seit mindestens ${settings.sleepDays} Tagen. Die Nachricht enthält deinen Buchungslink und deinen Namen.</p>
      <ul class="list">${sleep.slice(0, 10).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${leadMeta(l)} · ${esc(l.lastWhen || l.lastDays + ' Tage')}</div></div>
        <div class="row-actions">${waLinkText(l, wakeWaText(l), 'Wecken')}${l.email ? `<button type="button" class="chip" data-dl-wake="${esc(l.key)}">✉️ Mail</button>` : ''}<button type="button" class="chip" data-dl-add1="${esc(l.key)}">＋📞</button><button type="button" class="chip icon" data-dl-sleep-ok="${esc(l.key)}" title="Erledigt">✓</button></div></li>`).join('') || '<li class="empty">Keine eingeschlafenen Leads.</li>'}</ul>
      ${sleep.length ? '<button type="button" class="btn small" data-dl-addall="sleep">Alle als Liste „Eingeschlafen“</button>' : ''}</section>
    <section class="card"><h2>🤝 Empfehlung anfragen <span class="count">${refs.length}</span></h2><p class="muted small">Frisch abgeschlossen: der beste Moment für eine Empfehlung.</p>
      <ul class="list">${refs.map((r) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(r.lead)} ${badge(r.lead.status)}</div><div class="row-meta">${r.since ? 'abgeschlossen am ' + new Date(r.since).toLocaleDateString('de-DE') : esc(r.lead.lastWhen || '')}</div></div>
        <div class="row-actions">${waLinkText(r.lead, refWaText(r.lead), 'WhatsApp')}${r.lead.email ? `<button type="button" class="chip" data-ref="${esc(r.lead.key)}">✉️ Mail</button>` : ''}<button type="button" class="chip icon" data-ref-done="${esc(r.lead.key)}" title="Erledigt">✓</button></div></li>`).join('') || '<li class="empty">Gerade keine frischen Abschlüsse.</li>'}</ul></section>
  </div></div>`;
  dlBind();
}
function dlRefresh() { renderDL(); try { v2RenderTop(); v2RenderSide(); } catch (e) {} }
function dlBind() {
  const v = $('#view-durchlauf'); const list = dlList();
  const on = (sel, fn) => v.querySelectorAll(sel).forEach((b) => (b.onclick = (e) => fn(b, e)));
  $('#dl-sel').onchange = (e) => { DL.active = e.target.value; pref.set('dlActive', DL.active); DL.delAsk = ''; dlRefresh(); };
  const nameBox = (val, ok) => { $('#dl-name-box').hidden = false; $('#dl-name').value = val; $('#dl-name').focus(); $('#dl-name-ok').onclick = () => { ok($('#dl-name').value.trim()); }; $('#dl-name').onkeydown = (e) => { if (e.key === 'Enter') ok($('#dl-name').value.trim()); }; };
  $('#dl-new').onclick = () => nameBox('', (n) => { dlNewList(n || 'Neue Liste', []); dlRefresh(); });
  $('#dl-ren')?.addEventListener('click', () => nameBox(list.name, (n) => { if (n) { list.name = n; dlSaveLists(); } dlRefresh(); }));
  $('#dl-del')?.addEventListener('click', () => {
    if (DL.delAsk !== list.id) { DL.delAsk = list.id; renderDL(); return; }
    DL.lists = DL.lists.filter((x) => x !== list); DL.active = DL.lists[0]?.id || ''; pref.set('dlActive', DL.active); DL.delAsk = ''; dlSaveLists(); toast('Liste gelöscht (nur im Add-on)'); dlRefresh();
  });
  $('#dl-start')?.addEventListener('click', () => dlStart(list.id));
  on('[data-dl-go]', (b) => dlStart(list.id, b.dataset.dlGo));
  on('[data-dl-up]', (b) => { const i = +b.dataset.dlUp; if (i > 0) { const k = list.keys; const a = leadsIdx(list, i); const p = leadsIdx(list, i - 1); [k[a], k[p]] = [k[p], k[a]]; dlSaveLists(); renderDL(); } });
  on('[data-dl-down]', (b) => { const i = +b.dataset.dlDown; const L = dlLeads(list); if (i < L.length - 1) { const k = list.keys; const a = leadsIdx(list, i); const n = leadsIdx(list, i + 1); [k[a], k[n]] = [k[n], k[a]]; dlSaveLists(); renderDL(); } });
  on('[data-dl-rm]', (b) => { list.keys = list.keys.filter((k) => k !== b.dataset.dlRm); delete (list.res || {})[b.dataset.dlRm]; dlSaveLists(); dlRefresh(); });
  on('[data-dl-sort]', (b) => {
    const s = b.dataset.dlSort, now = new Date().getHours();
    const val = (k) => { const l = leadByKey(k); if (!l) return -1e9; if (s === 'score') return l.score ?? 0; if (s === 'prem') return l.premium || 0; const t = bestTime(l); return t && t.h != null ? -Math.abs(t.h - now) : -5; };
    list.keys.sort((a, c) => val(c) - val(a)); dlSaveLists(); renderDL(); toast('Sortiert');
  });
  $('#dl-clear-done')?.addEventListener('click', () => { list.keys = list.keys.filter((k) => !(list.res || {})[k]); list.res = {}; dlSaveLists(); dlRefresh(); });
  $('#dl-reset')?.addEventListener('click', () => { list.res = {}; dlSaveLists(); renderDL(); });
  on('[data-dl-f]', (b) => { DL.filter = b.dataset.dlF; DL.sel = {}; renderDL(); });
  const refilter = () => { const pos = $('#dl-q').selectionStart; renderDL(); const q = $('#dl-q'); q.focus(); try { q.setSelectionRange(pos, pos); } catch (e) {} };
  $('#dl-q').oninput = (e) => { DL.q = e.target.value; clearTimeout(dlBind.t); dlBind.t = setTimeout(refilter, 250); };
  $('#dl-src').onchange = (e) => { DL.src = e.target.value; renderDL(); };
  $('#dl-ins').onchange = (e) => { DL.ins = e.target.value; renderDL(); };
  $('#dl-minp').onchange = (e) => { DL.minP = e.target.value; renderDL(); };
  v.querySelectorAll('[data-dl-sel]').forEach((c) => (c.onchange = () => { DL.sel[c.dataset.dlSel] = c.checked; }));
  on('[data-dl-add1]', (b) => { dlAdd([b.dataset.dlAdd1]); dlRefresh(); });
  $('#dl-add-sel').onclick = () => { const ks = Object.keys(DL.sel).filter((k) => DL.sel[k]); if (!ks.length) { toast('Erst Leads anhaken.'); return; } dlAdd(ks); DL.sel = {}; dlRefresh(); };
  $('#dl-add-all').onclick = () => { dlAdd(dlFiltered().map((l) => l.key)); dlRefresh(); };
  $('#dl-new-from').onclick = () => { const r = dlFiltered(); if (!r.length) return; dlNewList((DL_F[DL.filter] || DL_F.prio)[0].replace(/^\S+\s/, '') + ' ' + new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }), r.map((l) => l.key)); toast(`✓ Neue Liste mit ${r.length} Leads`); dlRefresh(); };
  on('[data-dl-addall]', (b) => {
    if (b.dataset.dlAddall === 'sleep') { dlNewList('Eingeschlafen ' + new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }), sleepingLeads().filter((l) => l.phone).map((l) => l.key)); toast('✓ Liste „Eingeschlafen“ angelegt'); }
    else dlAdd(nfrDue().map((l) => l.key));
    dlRefresh();
  });
  on('[data-dl-wake]', (b) => openDraft(b.dataset.dlWake, wakeDraft, 'winback'));
  on('[data-dl-sleep-ok]', async (b) => { DISMISSED['sleep|' + b.dataset.dlSleepOk] = Date.now(); await store.set('dismissed', DISMISSED); renderDL(); });
  on('[data-dl-print]', (b) => { const l = leadByKey(b.dataset.dlPrint); if (!l) return; $('#print-view').innerHTML = `<h1>Gesprächs-Vorbereitung</h1>${prepHtml(l, true)}`; document.title = `Vorbereitung ${l.name}`; setTimeout(() => { window.print(); document.title = 'Lead-Update'; }, 50); });
}
// Position in list.keys zur sichtbaren Zeile i (unbekannte Keys werden übersprungen)
function leadsIdx(list, i) { let n = -1; for (let j = 0; j < list.keys.length; j++) { if (leadByKey(list.keys[j])) n++; if (n === i) return j; } return -1; }

/* ====================== ＋📞 an jeder Lead-Zeile ====================== */
function addDlChips(root) {
  (root || document).querySelectorAll('[data-v2-lead]').forEach((el) => {
    if (el.closest('#view-durchlauf, dialog, #v2-drawer')) return;
    const row = el.closest('li.row, tr, .row'); if (!row || row.querySelector('[data-dl-plus]')) return;
    const c = document.createElement('button'); c.type = 'button'; c.className = 'chip icon'; c.dataset.dlPlus = el.dataset.v2Lead; c.title = 'In die Anruf-Durchlauf-Liste'; c.textContent = '＋📞';
    el.after(c);
  });
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-dl-plus]'); if (b) { e.stopPropagation(); dlAdd([b.dataset.dlPlus]); try { v2RenderTop(); v2RenderSide(); } catch (x) {} } }, true);
new MutationObserver(() => { clearTimeout(addDlChips.t); addDlChips.t = setTimeout(() => addDlChips($('main')), 120); }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });

/* ====================== Reiter, Menü, Einstellungen ====================== */
(() => { const main = $('main.wrap'); if (main && !$('#view-durchlauf')) { const d = document.createElement('div'); d.id = 'view-durchlauf'; d.className = 'view'; d.hidden = true; main.appendChild(d); } })();
APPS.splice(1, 0, { id: 'dl', label: '📞 Anruf-Durchlauf', badge: () => { const l = dlList(); return l ? dlLeads(l).filter((x) => !(l.res || {})[x.key]).length : 0; }, menu: () => [
  ['Durchlauf', [
    { t: '📋 Meine Liste', go: ['durchlauf'], n: () => dlLeads(dlList()).length },
    { t: '▶️ Durchlauf starten', fn: () => { const l = dlList(); if (l && dlLeads(l).length) dlStart(l.id); else toast('Erst Leads in die Liste holen.'); } },
    { t: '➕ Leads hinzufügen', go: ['durchlauf', '➕ Leads hinzufügen'] },
    { t: '🔁 Nachfass-Reihe', go: ['durchlauf', '🔁 Nachfass-Reihe fällig'], n: () => nfrDue().length },
  ]],
  ['Leads', [
    { t: '💤 Eingeschlafene', go: ['durchlauf', '💤 Eingeschlafene Leads'], n: () => sleepingLeads().length },
    { t: '🎯 Vorbereitung', go: ['durchlauf', '🎯 Gesprächs-Vorbereitung'], n: () => prepList().length },
    { t: '🤝 Empfehlung', go: ['durchlauf', '🤝 Empfehlung anfragen'] },
  ]],
  ['Auswertung', [
    { t: '📈 Terminquote', go: ['durchlauf', '📈 Terminquote'] },
    { t: '⚙️ Einstellungen', fn: () => { openSettings(); setTimeout(() => $('[name="dlSeries"]')?.scrollIntoView({ block: 'center' }), 100); } },
  ]],
] });
// Einstellungen: eigener Block
(() => {
  const ref = $('[name="seqPlan"]')?.closest('label') || $('[name="nfGaps"]')?.closest('label'); if (!ref) return;
  const box = document.createElement('div'); box.className = 'dl-set';
  box.innerHTML = `<h3>📞 Anruf-Durchlauf</h3>
    <label class="check-line"><span><input type="checkbox" name="dlCopy"> Nummer beim Durchlauf automatisch kopieren</span></label>
    <label class="check-line"><span><input type="checkbox" name="potScore"> Score: hoher Beitrag und altes Tarif-Alter zuerst</span></label>
    <label>WhatsApp vorschlagen nach so vielen „nicht erreicht“<input type="number" name="waAfter" min="0" max="10"></label>
    <label>Nachfass-Reihe nach „nicht erreicht“ (Tag:call/wa/mail)<input name="dlSeries" placeholder="1:call,2:call,4:wa,7:call,14:mail"></label>
    <label>Eingeschlafen ab so vielen Tagen ohne Aktivität<input type="number" name="sleepDays" min="7"></label>`;
  ref.after(box);
})();

/* ====================== Einhängen ====================== */
const _v2AfterRender21 = v2AfterRender;
v2AfterRender = function () { try { renderDL(); } catch (e) { console.error('v21', e); } _v2AfterRender21(); try { addDlChips($('main')); } catch (e) {} };

(async () => {
  await dlLoad();
  if (A) { try { renderDL(); v2RenderTop(); v2RenderSide(); } catch (e) {} }
})();
