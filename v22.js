/* Lead-Cockpit 2.2
 * Google Kalender mit freien Zeiten, Diktat nur nach Einschalten, Dokumente und Fotos lokal an der Lead-Akte,
 * Rückhol-Mail in der Akte, Feierabend-Abfrage, WhatsApp-Bestätigung nach „Termin vereinbart“,
 * gespeicherte Ansichten, automatische Aufgaben, „Braucht Aufmerksamkeit“, Gesprächs-Zusammenfassung,
 * Pipeline mit erwartetem Wert, Anruf-Skripte, Tagesstart-Plan, Anruf-Blöcke, Absage-Gründe,
 * Wochenziel-Rechner, falsche/doppelte Nummern, Schnell-Notiz-Kürzel.
 * Alles lokal. Ins CRM schreibt weiterhin nur der Anruf-Modus nach deinem Klick. */

Object.assign(DEFAULTS, { dictation: false, autoTasks: true, dayStart: true, blockMin: 25, pauseMin: 5 });
const V22 = { tasks: [], views: [], scripts: {}, loss: {}, blocks: {}, gbusy: null, reason: '', blk: null, blkIv: null };
window.BADNUM = {};
async function v22Load() {
  V22.tasks = await store.get('tasks', []);
  V22.views = await store.get('dlViews', []);
  V22.scripts = await store.get('scripts', {});
  V22.loss = await store.get('lossReasons', {});
  V22.blocks = await store.get('callBlocks', {});
  V22.gbusy = await store.get('gcalBusy', null);
  window.BADNUM = await store.get('badNums', {});
}
function v22Defaults() { for (const k of ['dictation', 'autoTasks', 'dayStart', 'blockMin', 'pauseMin']) if (settings[k] === undefined) settings[k] = DEFAULTS[k]; }
const todayKey = () => new Date().toISOString().slice(0, 10);
const fmtDT = (t) => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/* ====================== Diktat nur nach Einschalten ====================== */
const _dictate22 = dictate;
dictate = function (input, btn) {
  if (!settings.dictation) { toast('Diktat ist aus. In ⚙️ Einstellungen unter „Diktat erlauben“ einschalten (nutzt die Spracherkennung von Google).'); return; }
  return _dictate22(input, btn);
};
function v22Body() { document.body.classList.toggle('no-dictation', !settings.dictation); }

/* ====================== Google Kalender: belegte Zeiten lesen ====================== */
async function gcalBusyRefresh(force) {
  try {
    const acc = await store.get('gcalAccount', null);
    if (!acc || !settings.gcalClientId || window.__FIXTURE) return;
    if (!force && V22.gbusy && Date.now() - V22.gbusy.ts < 15 * 60000) return;
    const token = await gcalToken(settings.gcalClientId, false);
    const from = new Date(new Date().toDateString()), to = new Date(+from + 4 * 864e5);
    const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '100' });
    const r = await gcalApi(token, 'GET', `events?${q}`);
    if (!r.ok) return;
    const j = await r.json();
    const items = (j.items || []).filter((e) => e.start && e.start.dateTime && e.transparency !== 'transparent' && e.status !== 'cancelled')
      .map((e) => ({ s: +new Date(e.start.dateTime), e: +new Date(e.end.dateTime) }));
    V22.gbusy = { ts: Date.now(), items }; await store.set('gcalBusy', V22.gbusy);
    if (A) { try { renderTermine(); } catch (e) {} }
  } catch (e) { /* stille Ausnahme: ohne Anmeldung gibt es nur die CRM-Termine */ }
}
const _freeSlots22 = freeSlots;
freeSlots = function (day) {
  const slots = _freeSlots22(day);
  const busy = (V22.gbusy && V22.gbusy.items) || []; if (!busy.length) return slots;
  const base = new Date(day.toDateString()).getTime();
  return slots.filter((m) => { const s = base + m * 60000, e = s + 30 * 60000; return !busy.some((b) => b.s < e && b.e > s); });
};

/* ====================== Dokumente und Fotos (IndexedDB, nur lokal) ====================== */
const docDb = () => new Promise((res, rej) => { const o = indexedDB.open('lead-cockpit-docs', 1); o.onupgradeneeded = () => o.result.createObjectStore('files', { keyPath: 'id' }); o.onerror = () => rej(o.error); o.onsuccess = () => res(o.result); });
async function docTx(mode, fn) { const db = await docDb(); return new Promise((res, rej) => { const tx = db.transaction('files', mode); const r = fn(tx.objectStore('files')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); }); }
const docList = async (k) => ((await docTx('readonly', (s) => s.getAll())) || []).filter((d) => d.k === k).sort((a, b) => b.ts - a.ts);
const docAdd = (k, f) => docTx('readwrite', (s) => s.put({ id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), k, name: f.name, type: f.type, size: f.size, ts: Date.now(), blob: f }));
const docDel = (id) => docTx('readwrite', (s) => s.delete(id));
async function docPaint(l) {
  const box = $('#v22-docs'); if (!box) return;
  const ds = await docList(l.key).catch(() => []);
  box.innerHTML = ds.map((d) => { const u = URL.createObjectURL(d.blob); return `<div class="v22-doc">${/^image\//.test(d.type) ? `<img src="${u}" alt="">` : '<span class="v22-doc-ic">📄</span>'}<div class="t"><a href="${u}" target="_blank" rel="noopener">${esc(d.name)}</a><span>${new Date(d.ts).toLocaleDateString('de-DE')} · ${Math.max(1, Math.round(d.size / 1024))} KB</span></div><button type="button" class="chip icon" data-doc-del="${esc(d.id)}" title="Löschen">🗑</button></div>`; }).join('') || '<p class="small muted">Noch keine Dateien. Erhöhungsschreiben, Police oder Fotos hier ablegen.</p>';
  box.querySelectorAll('[data-doc-del]').forEach((b) => (b.onclick = async () => {
    if (b.dataset.sure) { await docDel(b.dataset.docDel); docPaint(l); toast('Datei gelöscht'); } else { b.dataset.sure = '1'; b.textContent = 'Wirklich?'; }
  }));
}

/* ====================== Aufgaben (automatisch und von Hand) ====================== */
const saveTasks = () => store.set('tasks', V22.tasks);
function taskAdd(k, t, due, auto) {
  if (auto) V22.tasks = V22.tasks.filter((x) => !(x.k === k && x.auto && !x.done));
  V22.tasks.push({ id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), k, t, due: due || dayStart(), done: 0, auto: !!auto });
  if (V22.tasks.length > 2000) V22.tasks = V22.tasks.filter((x) => !x.done || x.done > Date.now() - 30 * 864e5);
  saveTasks();
}
const openTasks = () => V22.tasks.filter((x) => !x.done).sort((a, b) => a.due - b.due);
const dueTasks = () => openTasks().filter((x) => x.due <= dayStart() + 864e5 - 1);
function taskRow(x) {
  const l = leadByKey(x.k); const late = x.due < dayStart();
  return `<li class="row compact"><div class="row-main"><div class="row-title">${esc(x.t)} ${l ? '· ' + nameLink(l) : ''}</div><div class="row-meta"><span class="${late ? 'v22-late' : ''}">${late ? 'überfällig seit ' : 'fällig '}${fmtD(new Date(x.due))}</span>${x.auto ? ' · automatisch' : ''}</div></div>
    <div class="row-actions">${l ? telLink(l) : ''}<button type="button" class="chip icon" data-task-done="${esc(x.id)}" title="Erledigt">✓</button><button type="button" class="chip icon" data-task-del="${esc(x.id)}" title="Entfernen">✕</button></div></li>`;
}
function tasksCard(all) {
  const list = all ? openTasks() : dueTasks();
  return `<section class="card v22-tasks"><h2>✅ Aufgaben ${all ? '' : 'heute'} <span class="count">${list.length}</span></h2><p class="muted small">Entstehen automatisch nach „nicht erreicht“, „Rückruf“ und „Termin“ (abschaltbar in ⚙️). Eigene Aufgaben legst du in der 🗂 Lead-Akte an. Nur im Add-on.</p>
    <ul class="list">${list.slice(0, 30).map(taskRow).join('') || '<li class="empty">Nichts offen. 👍</li>'}</ul></section>`;
}
document.addEventListener('click', async (e) => {
  let b;
  if ((b = e.target.closest('[data-task-done]'))) { const x = V22.tasks.find((t) => t.id === b.dataset.taskDone); if (x) { x.done = Date.now(); await saveTasks(); v22Repaint(); } }
  else if ((b = e.target.closest('[data-task-del]'))) { V22.tasks = V22.tasks.filter((t) => t.id !== b.dataset.taskDel); await saveTasks(); v22Repaint(); }
});

/* ====================== Braucht Aufmerksamkeit ====================== */
function attnWhy(l) {
  if (!dlOpen(l)) return '';
  const d = l.lastDays ?? 0;
  if (replyList().some((r) => r.lead === l)) return 'hat auf deine Mail geantwortet';
  if (l.hot && d >= 2) return `Hot Lead, seit ${d} Tagen nichts passiert`;
  if (l.status === 'Angebot erhalten' && d >= 3) return `Angebot liegt seit ${d} Tagen`;
  if (l.status === 'Mandat versendet' && d >= 7) return `Mandat seit ${d} Tagen offen`;
  if (/^Termin( vereinbart)?$/.test(l.status) && !l.nextAppt) return 'Status Termin, aber kein Datum';
  if (l.nextFollow && +l.nextFollow < dayStart()) return 'Wiedervorlage überfällig';
  if ((l.score ?? 0) >= 70 && d >= 5) return `Score ${l.score}, seit ${d} Tagen still`;
  return '';
}
const attnLeads = () => (A?.leads || []).filter((l) => attnWhy(l));
DL_F.attn = ['⚠️ Braucht Aufmerksamkeit', attnLeads];

/* ====================== Anruf-Skripte je Situation ====================== */
const SCRIPT_DEF = {
  neu: ['🆕 Erstkontakt', 'Begrüßung: {anrede}, hier ist {absender}. Sie hatten sich wegen Ihrer privaten Krankenversicherung informiert. Haben Sie zwei Minuten?\nGrund: Viele zahlen bei {gesellschaft} deutlich mehr als nötig. Mit einer Tarifoptimierung nach § 204 VVG bleiben Sie bei Ihrer Gesellschaft und zahlen oft spürbar weniger.\nFragen: Was zahlen Sie im Monat? Wie hoch ist Ihre Selbstbeteiligung? Was ist Ihnen bei den Leistungen wichtig?\nAbschluss: Lassen Sie uns das in einem kurzen Termin genau anschauen. Passt Ihnen eher morgen oder übermorgen?'],
  ne: ['📵 Endlich erreicht', 'Begrüßung: {anrede}, hier ist {absender}. Schön, dass es jetzt klappt, ich hatte es schon ein paarmal versucht.\nGrund: Es geht um Ihren Beitrag bei {gesellschaft}. Ich möchte Ihnen kurz zeigen, wie viel Sie sparen könnten.\nFrage: Passt es gerade fünf Minuten, oder sollen wir einen festen Termin machen?\nAbschluss: Dann trage ich uns fest ein. Welche Uhrzeit ist Ihnen lieber?'],
  rueckruf: ['🔁 Rückruf', 'Begrüßung: {anrede}, hier ist {absender}, wie besprochen melde ich mich wieder.\nAnknüpfen: Letztes Mal ging es um Ihren Beitrag von {beitrag}. Haben Sie inzwischen Ihre Unterlagen zur Hand?\nAbschluss: Dann machen wir direkt den nächsten Schritt.'],
  noshow: ['🙈 Termin verpasst', 'Begrüßung: {anrede}, hier ist {absender}. Wir hatten uns leider verpasst, das kann passieren.\nFrage: Wann passt es Ihnen besser? Ich kann auch abends.\nAbschluss: Ich schicke Ihnen den neuen Termin gleich per WhatsApp als Bestätigung.'],
  mandat: ['✍️ Mandat nachfassen', 'Begrüßung: {anrede}, hier ist {absender}. Ich wollte kurz nachfragen, ob die Vollmacht bei Ihnen angekommen ist.\nFrage: Gibt es dazu noch Fragen? Oft hakt es nur an einer Kleinigkeit.\nAbschluss: Wenn Sie sie heute zurückschicken, können wir die Angebote bei {gesellschaft} direkt anfordern.'],
  angebot: ['📄 Angebot besprechen', 'Begrüßung: {anrede}, hier ist {absender}. Ihr Angebot ist da, und es sieht gut aus.\nKern: Sie zahlen aktuell {beitrag}. Mit der Tarifoptimierung nach § 204 VVG wäre es spürbar weniger, bei gleichwertigen Leistungen.\nFrage: Was spricht für Sie dagegen, das so umzusetzen?\nAbschluss: Dann bereite ich alles vor, Sie müssen nur noch unterschreiben.'],
  rueckhol: ['♻️ Rückhol', 'Begrüßung: {anrede}, hier ist {absender}. Wir hatten vor einiger Zeit Kontakt, damals hat es nicht gepasst.\nGrund: Zum 1. Januar erhöhen viele Gesellschaften wieder die Beiträge. Ich wollte fragen, ob das Thema jetzt wieder interessant ist.\nAbschluss: Ein kurzer Blick ist unverbindlich. Wann passt es Ihnen?'],
  erhoehung: ['📈 Erhöhung 2027', 'Begrüßung: {anrede}, hier ist {absender}. Haben Sie schon Post von {gesellschaft} wegen der Beiträge für 2027 bekommen?\nKern: {erhoehung}\nLösung: Mit der Tarifoptimierung nach § 204 VVG lässt sich das oft abfedern.\nAbschluss: Schicken Sie mir das Schreiben gern als Foto, dann rechne ich es Ihnen durch.'],
};
const scriptFor = (l) => (l.status === 'Neu' ? 'neu' : OPEN_UNREACHED.includes(l.status) ? 'ne' : l.status === 'Termin No Show' ? 'noshow' : l.status === 'Mandat versendet' ? 'mandat' : l.status === 'Angebot erhalten' ? 'angebot' : WINBACK.includes(l.status) ? 'rueckhol' : 'rueckruf');
const scriptText = (id) => V22.scripts[id] || SCRIPT_DEF[id][1];
function scriptPanel(l) {
  const id = V22.scriptSel && SCRIPT_DEF[V22.scriptSel] ? V22.scriptSel : scriptFor(l);
  const txt = fillTpl(scriptText(id), l, senderName() || settings.firstName);
  return `<div class="v22-script" id="v22-script" ${V22.scriptOpen ? '' : 'hidden'}>
    <div class="chips">${Object.entries(SCRIPT_DEF).map(([k, [t]]) => `<button type="button" class="chip ${k === id ? 'on' : ''}" data-script="${k}">${t}</button>`).join('')}</div>
    <div class="v22-script-t">${txt.split('\n').map((x) => { const m = x.match(/^([^:]{2,14}):\s*(.*)$/); return m ? `<p><b>${esc(m[1])}:</b> ${esc(m[2])}</p>` : `<p>${esc(x)}</p>`; }).join('')}</div>
    <details><summary class="small muted">✏️ Skript bearbeiten</summary><textarea id="v22-script-edit" rows="6">${esc(scriptText(id))}</textarea>
    <div class="chips"><button type="button" class="btn small primary" id="v22-script-save" data-id="${id}">Speichern</button><button type="button" class="btn small ghost" id="v22-script-reset" data-id="${id}">Standard</button><span class="small muted">Platzhalter: {anrede} {absender} {gesellschaft} {beitrag} {erhoehung}</span></div></details></div>`;
}

/* ====================== Absage-Gründe ====================== */
const LOSS = ['Zufrieden mit Tarif', 'Kein Bedarf', 'Keine Zeit', 'Hat Vermittler', 'Misstrauen', 'Zu kompliziert', 'Wechselt in die GKV', 'Schon gewechselt', 'Sonstiges'];
function lossCard() {
  const rows = Object.entries(V22.loss).sort((a, b) => b[1] - a[1]); const max = Math.max(1, ...rows.map((r) => r[1])); const sum = rows.reduce((s, r) => s + r[1], 0);
  return `<section class="card"><h2>🚫 Absage-Gründe <span class="count">${sum}</span></h2><p class="muted small">Vor „✖ Kein Interesse“ im Anruf-Modus einen Grund antippen. Zählt nur lokal.</p>
    ${rows.length ? `<div class="v22-bars">${rows.map(([k, n]) => `<div><span>${esc(k)}</span><i><b style="width:${Math.round((n / max) * 100)}%"></b></i><em>${n} · ${Math.round((n / sum) * 100)} %</em></div>`).join('')}</div>${rows[0] ? `<p class="small">Häufigster Grund: <b>${esc(rows[0][0])}</b>. Passende Antwort steht in der 📚 Einwand-Bibliothek.</p>` : ''}` : '<p class="empty">Noch keine Absagen mit Grund erfasst.</p>'}</section>`;
}

/* ====================== Wochenziel-Rechner ====================== */
function weekCalc() {
  const now = new Date(); const mon = dayStart(+now - ((now.getDay() + 6) % 7) * 864e5);
  const wk = DL.log.filter((x) => x.ts >= mon);
  const done = wk.filter((x) => x.r === 'termin').length, calls = wk.length;
  const allC = DL.log.length, allT = DL.log.filter((x) => x.r === 'termin').length;
  const q = allC >= 20 && allT ? allT / allC : 0.08;
  const goal = settings.apptsPerWeek || 0;
  let days = 0; for (let d = new Date(now); d.getDay() !== 6 && d.getDay() !== 0; d = new Date(+d + 864e5)) days++;
  const weekend = !days; if (weekend) days = 5;
  const need = Math.max(0, goal - done); const callsNeed = Math.ceil(need / q); const perDay = days ? Math.ceil(callsNeed / days) : callsNeed;
  return { done: weekend ? 0 : done, calls: weekend ? 0 : calls, q, goal, days, weekend, need: weekend ? goal : need, callsNeed: weekend ? Math.ceil(goal / q) : callsNeed, perDay: weekend ? Math.ceil(Math.ceil(goal / q) / 5) : perDay, learned: allC >= 20 && allT > 0 };
}
function weekCard() {
  const w = weekCalc();
  return `<section class="card"><h2>🧮 Wochenziel-Rechner</h2>
    <div class="v22-goal"><label>Ziel Termine diese Woche<input type="number" min="0" id="v22-goal" value="${w.goal}"></label>
      <div class="mini-kpis"><div><b>${w.done}</b><span>Termine bisher</span></div><div><b>${w.calls}</b><span>Anrufe bisher</span></div><div><b>${Math.round(w.q * 1000) / 10} %</b><span>Terminquote${w.learned ? '' : ' (Schätzung)'}</span></div></div></div>
    <p>${w.need ? `Für noch <b>${w.need}</b> Termin${w.need > 1 ? 'e' : ''} brauchst du etwa <b>${w.callsNeed} Anrufe</b>, also <b>${w.perDay} pro Tag</b> ${w.weekend ? 'an den 5 Arbeitstagen nächste Woche' : `an den restlichen ${w.days} Arbeitstagen`}.` : w.goal ? '🎉 Wochenziel erreicht.' : 'Trag ein Ziel ein.'}</p></section>`;
}

/* ====================== Nummern prüfen (falsch / doppelt) ====================== */
const digits = (p) => String(p || '').replace(/\D/g, '');
function numIssue(l) {
  if (!l.phone) return '';
  const d = digits(l.phone);
  if (d.length < 9) return 'zu kurz';
  if (d.length > 15) return 'zu lang';
  if (!/^\+|^0/.test(l.phone.trim())) return 'ohne Vorwahl';
  if (/^(\d)\1{6,}/.test(d.replace(/^(49|0)/, ''))) return 'sieht falsch aus';
  return '';
}
function dupNums() {
  const m = new Map();
  for (const l of A?.rawLeads || []) { const d = digits(l.phone).replace(/^(0049|49|0)/, ''); if (d.length < 7) continue; if (!m.has(d)) m.set(d, []); m.get(d).push(l); }
  return [...m.values()].filter((g) => g.length > 1);
}
async function markBad(k, on) { if (on) window.BADNUM[k] = Date.now(); else delete window.BADNUM[k]; await store.set('badNums', window.BADNUM); }
function numCard() {
  const sus = (A?.leads || []).filter((l) => numIssue(l) && !window.BADNUM[l.key]);
  const bad = Object.keys(window.BADNUM).map(leadByKey).filter(Boolean);
  const dups = dupNums();
  return `<section class="card"><h2>☎️ Nummern prüfen <span class="count">${sus.length + dups.length}</span></h2><p class="muted small">Als falsch markierte Nummern fallen aus dem Anruf-Modus und dem Durchlauf. Nur im Add-on, das CRM bleibt unverändert.</p>
    <ul class="list">${sus.slice(0, 10).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-meta">${esc(l.phone)} · ${numIssue(l)}</div></div><div class="row-actions"><button type="button" class="chip" data-bad="${esc(l.key)}">❌ Falsch</button></div></li>`).join('')}
    ${dups.slice(0, 8).map((g) => `<li class="row compact"><div class="row-main"><div class="row-title">👯 ${g.map((l) => esc(l.name)).join(', ')}</div><div class="row-meta">gleiche Nummer ${esc(g[0].phone)}</div></div><div class="row-actions"><button type="button" class="chip" data-v2-merge="${esc(g[0].key)}">Zusammenführen</button></div></li>`).join('')}</ul>
    ${!sus.length && !dups.length ? '<p class="empty">Keine auffälligen Nummern.</p>' : ''}
    ${bad.length ? `<h3>Als falsch markiert (${bad.length})</h3><ul class="list">${bad.map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)}</div><div class="row-meta">${esc(l.phone)}</div></div><div class="row-actions"><button type="button" class="chip" data-bad-undo="${esc(l.key)}">↩︎ Wieder anrufen</button></div></li>`).join('')}</ul>` : ''}</section>`;
}
document.addEventListener('click', async (e) => {
  let b;
  if ((b = e.target.closest('[data-bad]'))) { await markBad(b.dataset.bad, true); toast('Als falsche Nummer markiert'); v22Repaint(); }
  else if ((b = e.target.closest('[data-bad-undo]'))) { await markBad(b.dataset.badUndo, false); v22Repaint(); }
});
const _callQueue22 = callQueue;
callQueue = function () { return _callQueue22().filter((l) => !window.BADNUM[l.key]); };

/* ====================== Anruf-Blöcke 25/5 ====================== */
function blkPaint() {
  const c = $('#v22-blk'); if (!c) return;
  const B = V22.blk; const n = (V22.blocks[todayKey()] || []).length;
  if (!B) { c.textContent = `🍅 Block starten${n ? ` (${n} heute)` : ''}`; c.classList.remove('on', 'pause'); return; }
  const left = B.end - Date.now();
  if (left <= 0) {
    if (B.phase === 'work') {
      (V22.blocks[todayKey()] ||= []).push({ calls: B.calls, ts: Date.now() }); store.set('callBlocks', V22.blocks);
      toast(`🍅 Block fertig: ${B.calls} Anrufe. Jetzt ${settings.pauseMin} Minuten Pause.`);
      V22.blk = { phase: 'pause', end: Date.now() + (settings.pauseMin || 5) * 60000, calls: 0 };
    } else { toast('☕ Pause vorbei. Weiter geht es!'); V22.blk = null; clearInterval(V22.blkIv); V22.blkIv = null; }
    return blkPaint();
  }
  c.textContent = B.phase === 'work' ? `🍅 ${mmss(left)} · ${B.calls} Anrufe` : `☕ Pause ${mmss(left)}`;
  c.classList.toggle('on', B.phase === 'work'); c.classList.toggle('pause', B.phase === 'pause');
}
function blkToggle() {
  if (V22.blk) { if (V22.blk.phase === 'work' && V22.blk.calls) { (V22.blocks[todayKey()] ||= []).push({ calls: V22.blk.calls, ts: Date.now() }); store.set('callBlocks', V22.blocks); } V22.blk = null; clearInterval(V22.blkIv); V22.blkIv = null; }
  else { V22.blk = { phase: 'work', end: Date.now() + (settings.blockMin || 25) * 60000, calls: 0 }; V22.blkIv = setInterval(blkPaint, 1000); }
  blkPaint();
}
function blkBtn() {
  const head = $('#call-dlg .card-head'); if (!head || $('#v22-blk')) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small ghost v22-blk'; b.id = 'v22-blk'; b.title = `${settings.blockMin} Minuten konzentriert anrufen, dann ${settings.pauseMin} Minuten Pause`;
  b.onclick = blkToggle; head.appendChild(b); blkPaint();
}

/* ====================== Anruf-Modus: Skript, Absage-Grund, falsche Nummer, Zusammenfassung ====================== */
const _renderCall22 = renderCall;
renderCall = function () {
  _renderCall22(); blkBtn();
  const l = CQ[CI]; V22.reason = ''; if (!l) return;
  const html = `<div class="v22-call">
    <div class="chips"><button type="button" class="chip" id="v22-script-btn">📜 Skript</button><button type="button" class="chip" id="v22-sum-btn" title="Stichpunkte aus dem Notizfeld zu einer Zusammenfassung machen">🧾 Zusammenfassung</button><button type="button" class="chip" id="v22-bad-btn" title="Nummer als falsch merken und weiter (nur im Add-on)">❌ Falsche Nummer</button><button type="button" class="chip" id="v22-mine-btn" title="Notizfeld nur als eigene Notiz speichern, nicht ins CRM (Taste K)">📝 Nur eigene Notiz</button></div>
    ${scriptPanel(l)}
    <label class="v22-loss"><span class="small muted">Bei „Kein Interesse“ den Grund wählen:</span><select id="v22-loss"><option value="">Grund (optional)</option>${LOSS.map((r) => `<option>${esc(r)}</option>`).join('')}</select></label></div>`;
  const anchor = $('#call-body .dl-call') || $('#call-body .call-head');
  if (anchor) anchor.insertAdjacentHTML('afterend', html);
  v22BindCall(l);
};
function v22BindCall(l) {
  $('#v22-script-btn').onclick = () => { V22.scriptOpen = !V22.scriptOpen; $('#v22-script').hidden = !V22.scriptOpen; };
  document.querySelectorAll('#call-body [data-script]').forEach((b) => (b.onclick = () => { V22.scriptSel = b.dataset.script; V22.scriptOpen = true; const p = $('#v22-script'); p.outerHTML = scriptPanel(l); v22BindScript(l); }));
  v22BindScript(l);
  $('#v22-loss').onchange = (e) => { V22.reason = e.target.value; e.target.blur(); };
  $('#v22-bad-btn').onclick = async () => { await markBad(l.key, true); toast(`❌ ${l.name}: Nummer als falsch gemerkt`); callResult('skip'); };
  $('#v22-mine-btn').onclick = () => saveMine(l);
  $('#v22-sum-btn').onclick = () => summarize(l);
}
function v22BindScript(l) {
  document.querySelectorAll('#call-body [data-script]').forEach((b) => (b.onclick = () => { V22.scriptSel = b.dataset.script; V22.scriptOpen = true; $('#v22-script').outerHTML = scriptPanel(l); v22BindScript(l); }));
  const sv = $('#v22-script-save'); if (sv) sv.onclick = async () => { V22.scripts[sv.dataset.id] = $('#v22-script-edit').value; await store.set('scripts', V22.scripts); $('#v22-script').outerHTML = scriptPanel(l); v22BindScript(l); toast('✓ Skript gespeichert'); };
  const rs = $('#v22-script-reset'); if (rs) rs.onclick = async () => { delete V22.scripts[rs.dataset.id]; await store.set('scripts', V22.scripts); $('#v22-script').outerHTML = scriptPanel(l); v22BindScript(l); };
}
// Notiz per Klick ins CRM: geht über deine eigene CRM-Anmeldung und das Notizfeld der Leadseite, im CRM steht dein Name.
// Es wird nur dein Text geschrieben, ohne Zusatz. Klappt es nicht, bleibt die Notiz lokal erhalten.
async function saveToCrm(l, t) {
  t = String(t || '').trim(); if (!t) { toast('Notiz ist leer.'); return false; }
  if (!l.id) { await addMyNote(l.key, t); toast('Lead ohne CRM-Verbindung: nur im Add-on gespeichert.'); return false; }
  try {
    const r = await crmRun(l, 'comment', { comment: t });
    if (!r.ok) throw new Error(r.msg);
    noteAdded(l, t); toast('✓ Notiz im Add-on und im CRM gespeichert'); return true;
  } catch (e) { await addMyNote(l.key, t); toast('Nicht ins CRM gekommen (' + (e.message || e) + '). Notiz ist im Add-on gespeichert.'); return false; }
}
async function saveMine(l) {
  const n = $('#call-note'); const t = (n?.value || '').trim(); if (!t) { toast('Erst etwas ins Notizfeld schreiben.'); return; }
  await addMyNote(l.key, t); n.value = ''; toast('📝 Als eigene Notiz gespeichert (nicht im CRM)');
}
// Gesprächs-Zusammenfassung aus Stichpunkten (lokal, ohne KI). Die Dauer kommt nur in die eigene Notiz, nie ins CRM.
function summarize(l) {
  const n = $('#call-note'); const raw = (n?.value || '').trim();
  const pts = raw.split(/[\n;,]+|\s\/\s/).map((x) => x.trim()).filter(Boolean);
  if (!pts.length) { toast('Erst Stichpunkte ins Notizfeld schreiben, getrennt mit Komma.'); return; }
  const next = pts.find((x) => /^(ns|nächst|next|wv|rückruf|termin)/i.test(x));
  const rest = pts.filter((x) => x !== next);
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  const text = `Telefonat geführt. ${rest.map((x) => cap(x.replace(/\.$/, ''))).join('. ')}.${next ? ` Nächster Schritt: ${next.replace(/^(ns|nächster schritt)\s*:?\s*/i, '')}.` : ''}${V22.reason ? ` Grund für die Absage: ${V22.reason}.` : ''}`;
  n.value = text;
  const ms = TIMER.elapsed + (TIMER.start ? Date.now() - TIMER.start : 0);
  addMyNote(l.key, `🧾 ${text}${ms >= 10000 ? ` (Dauer ${mmss(ms)})` : ''}`);
  toast('🧾 Zusammenfassung steht im Notizfeld. Ins CRM geht sie erst mit deinem Klick auf ein Ergebnis.');
}

/* ---------- Ergebnis: Aufgaben, Absage-Grund, Block-Zähler, WhatsApp-Bestätigung ---------- */
const _callResult22 = callResult;
callResult = async function (kind) {
  const l = CQ[CI], before = CI, reason = V22.reason;
  await _callResult22(kind);
  if (!l || kind === 'skip' || CI === before) return;
  try {
    if (V22.blk && V22.blk.phase === 'work') { V22.blk.calls++; blkPaint(); }
    if (kind === 'noInterest' && reason) { V22.loss = await store.get('lossReasons', {}); V22.loss[reason] = (V22.loss[reason] || 0) + 1; await store.set('lossReasons', V22.loss); }
    if (settings.autoTasks) {
      const n = nfrOf(l);
      if (kind === 'notReached') taskAdd(l.key, n && !n.done ? `${NFR_LABEL[n.kind]} (Nachfass-Reihe)` : '📞 Nochmal anrufen', n && !n.done ? n.due : dayStart() + 864e5, true);
      else if (kind === 'later') taskAdd(l.key, '🔁 Rückruf wie besprochen', dayStart() + 864e5, true);
      else if (kind === 'termin') taskAdd(l.key, '🎯 Termin vorbereiten und bestätigen', dayStart(), true);
      else V22.tasks.filter((x) => x.k === l.key && x.auto && !x.done).forEach((x) => (x.done = Date.now()));
      await saveTasks();
    }
    if (kind === 'termin' && waNumber(l.phone)) confirmWaBox(l);
  } catch (e) { console.warn('v22', e); }
};
document.querySelectorAll('#call-actions [data-res]').forEach((b) => (b.onclick = () => callResult(b.dataset.res)));
function confirmText(l, dt) {
  const d = new Date(dt);
  const when = isNaN(d) ? 'zum vereinbarten Zeitpunkt' : `am ${d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })} um ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
  return fillTpl(`{anrede}, hier ist {absender}. Vielen Dank für das angenehme Gespräch. Hiermit bestätige ich unseren Termin ${when}. Ich melde mich dann unter dieser Nummer. Falls etwas dazwischenkommt, geben Sie mir einfach kurz Bescheid.`, l, senderName() || settings.firstName);
}
function confirmWaBox(l) {
  const out = $('#call-result') || $('#call-body'); if (!out) return;
  out.hidden = false;
  const def = new Date(Date.now() + 864e5); while (def.getDay() === 0 || def.getDay() === 6) def.setDate(def.getDate() + 1); def.setHours(10, 0, 0, 0);
  const iso = new Date(+def - def.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  out.insertAdjacentHTML('beforeend', `<div class="dl-wa v22-confirm">💬 Termin mit ${esc(l.name)} per WhatsApp bestätigen: <input type="datetime-local" id="v22-tdt" value="${iso}"><a class="chip" id="v22-tw" target="_blank" rel="noopener">Bestätigung senden</a></div>`);
  const upd = () => { $('#v22-tw').href = `https://wa.me/${waNumber(l.phone)}?text=${encodeURIComponent(confirmText(l, $('#v22-tdt').value))}`; };
  $('#v22-tdt').oninput = upd; upd();
}

/* ---------- Schnell-Notiz-Kürzel ---------- */
document.addEventListener('keydown', (e) => {
  const inCall = $('#call-dlg').open && !$('#guide-dlg')?.open && !$('#draft')?.open;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (inCall && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && /^Digit[1-9]$/.test(e.code) && (!typing || document.activeElement.id === 'call-note')) {
    const s = snippets()[+e.code.slice(5) - 1]; const n = $('#call-note'); if (!s || !n) return;
    e.preventDefault(); n.value = n.value.trim() ? `${n.value.trim()}, ${s}` : s; toast('Notiz: ' + s); return;
  }
  if (inCall && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); const l = CQ[CI]; if (l) saveMine(l); return; }
  if (inCall && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); blkToggle(); return; }
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN' && A) { e.preventDefault(); quickNote(); }
}, true);
function quickNote(key) {
  const l0 = key ? leadByKey(key) : null;
  const d = v2Dialog(`<h2>📝 Schnell-Notiz</h2><p class="muted small">„Nur im Add-on“ bleibt bei dir. „Speichern + ins CRM“ schreibt genau deinen Text als Notiz ins CRM, dort steht dein Name. Kürzel: <kbd>Alt</kbd>+<kbd>N</kbd>.</p>
    <label>Lead<input id="qn-lead" list="qn-list" value="${esc(l0 ? l0.name : '')}" placeholder="Name tippen …"><datalist id="qn-list">${A.leads.slice(0, 600).map((l) => `<option value="${esc(l.name)}">${esc(l.phone || l.email || '')}</option>`).join('')}</datalist></label>
    <label>Notiz<textarea id="qn-text" rows="3"></textarea></label><div class="chips">${snippets().map((s, i) => `<button type="button" class="chip" data-qn="${esc(s)}">${i + 1}. ${esc(s)}</button>`).join('')}</div>
    <div class="dlg-actions"><button value="cancel" class="btn ghost">Abbrechen</button><button type="button" class="btn" id="qn-save">Nur im Add-on</button><button type="button" class="btn primary" id="qn-crm">Speichern + ins CRM</button></div>`);
  setTimeout(() => (l0 ? $('#qn-text') : $('#qn-lead')).focus(), 30);
  d.querySelectorAll('[data-qn]').forEach((b) => (b.onclick = () => { const t = $('#qn-text'); t.value = t.value.trim() ? `${t.value.trim()}, ${b.dataset.qn}` : b.dataset.qn; }));
  const pick = () => { const nm = $('#qn-lead').value.trim(); const l = A.leads.find((x) => x.name === nm) || A.leads.find((x) => x.name.toLowerCase().includes(nm.toLowerCase()) && nm); const t = $('#qn-text').value.trim(); if (!l || !t) { toast(!l ? 'Lead nicht gefunden.' : 'Notiz ist leer.'); return null; } return { l, t }; };
  $('#qn-save').onclick = async () => { const x = pick(); if (!x) return; await addMyNote(x.l.key, x.t); d.close(); toast(`📝 Notiz bei ${x.l.name} gespeichert (nur Add-on)`); };
  $('#qn-crm').onclick = async (e) => { const x = pick(); if (!x) return; e.target.disabled = true; e.target.textContent = '⏳ …'; await saveToCrm(x.l, x.t); d.close(); };
}

/* ====================== Lead-Akte: Dokumente, Aufgaben, Rückhol-Mail, Notiz ====================== */
const _openLead22 = openLead;
openLead = function (key) {
  _openLead22(key);
  const l = leadByKey(key); const g = $('#v2-drawer .v2-dgrid'); if (!l || !g) return;
  const my = openTasks().filter((x) => x.k === l.key);
  g.insertAdjacentHTML('beforeend', `<section class="card"><h3>📎 Dokumente & Fotos</h3><p class="small muted">Bleiben nur auf diesem Rechner (Chrome-Speicher).</p>
      <label class="btn small"><input type="file" id="v22-file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt" hidden>＋ Datei hinzufügen</label><div id="v22-docs" class="v22-docs"></div></section>
    <section class="card"><h3>✅ Aufgaben <span class="v2-tag">${my.length} offen</span></h3><ul class="list">${my.map(taskRow).join('')}</ul>
      <div class="v22-addtask"><input id="v22-task-t" placeholder="Neue Aufgabe, z. B. Unterlagen anfordern"><input type="date" id="v22-task-d" value="${todayKey()}"><button type="button" class="btn small" id="v22-task-add">＋</button></div>
      <div class="row-actions" style="margin-top:10px"><button type="button" class="chip" data-v22-qn="${esc(l.key)}">📝 Schnell-Notiz</button>${l.email && (l.lost || WINBACK.includes(l.status)) ? `<button type="button" class="chip" data-wb="${esc(l.key)}">♻️ Rückhol-Mail</button>` : ''}${window.BADNUM[l.key] ? `<button type="button" class="chip" data-bad-undo="${esc(l.key)}">↩︎ Nummer wieder ok</button>` : l.phone ? `<button type="button" class="chip" data-bad="${esc(l.key)}">❌ Falsche Nummer</button>` : ''}</div></section>`);
  docPaint(l);
  $('#v22-file').onchange = async (e) => { for (const f of e.target.files) { if (f.size > 25 * 1024 * 1024) { toast(`${f.name} ist größer als 25 MB`); continue; } await docAdd(l.key, f); } docPaint(l); toast('📎 Gespeichert'); };
  $('#v22-task-add').onclick = () => { const t = $('#v22-task-t').value.trim(); if (!t) return; const dv = $('#v22-task-d').value; taskAdd(l.key, t, dv ? new Date(dv + 'T00:00').getTime() : dayStart(), false); openLead(key); };
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-v22-qn]'); if (b) quickNote(b.dataset.v22Qn); });

/* ====================== Pipeline mit erwarteten Beiträgen ====================== */
const _renderPipe22 = renderPipe;
renderPipe = function () {
  _renderPipe22();
  try {
    const P = winP(A);
    document.querySelectorAll('#view-pipe .v2-col').forEach((col) => {
      const ks = [...col.querySelectorAll('.v2-card')].map((c) => c.dataset.key);
      const stage = STAGES.find((s) => s.id === col.dataset.stage);
      const ls = pipeLeads(V2.pipeF || '').filter((l) => stageOf(l) === stage);
      const exp = ls.reduce((s, l) => s + (l.closed || l.lost ? 0 : (P[l.status] ?? 0) * (l.premium || 0) * 12), 0);
      const h = col.querySelector('.v2-col-h'); if (h && exp && ks) h.insertAdjacentHTML('afterend', `<div class="v22-exp" title="Jahresbeitrag mal Abschlusschance je Status">≈ ${eur(Math.round(exp))} erwartet</div>`);
    });
    const open = A.leads.filter(LEAD_OPEN);
    const expAll = open.reduce((s, l) => s + (P[l.status] ?? 0) * (l.premium || 0) * 12, 0);
    const k = $('#view-pipe .v2-kpis'); if (k) k.insertAdjacentHTML('beforeend', `<div class="v2-kpi"><small>Erwartete Beiträge / Jahr</small><b>${eur(Math.round(expAll))}</b></div>`);
  } catch (e) { console.warn('v22 Pipeline', e); }
};

/* ====================== Tagesstart-Plan und Feierabend-Abfrage ====================== */
function dayListKeys() {
  const ks = [];
  const push = (l) => { if (l && l.phone && dlOpen(l) && !window.BADNUM[l.key] && !ks.includes(l.key)) ks.push(l.key); };
  dueTasks().forEach((x) => push(leadByKey(x.k)));
  nfrDue().filter((l) => nfrOf(l)?.kind === 'call').forEach(push);
  (A.prio || []).forEach((p) => push(p.lead));
  attnLeads().forEach(push);
  DL_F.due[1]().forEach(push);
  return ks.slice(0, Math.max(10, settings.callsPerDay || 30));
}
function bestHoursText() {
  const H = {}; for (const x of DL.log) { const o = (H[x.h] ||= { t: 0, hit: 0 }); o.t++; if (x.r !== 'notReached') o.hit++; }
  let best = Object.entries(H).filter(([h, v]) => v.t >= 5 && +h >= 7 && +h <= 20).map(([h, v]) => ({ k: +h, rate: v.hit / v.t })).sort((a, b) => b.rate - a.rate).slice(0, 3);
  if (!best.length) { try { best = bestCallTimes(DETAILS).best; } catch (e) { best = []; } }
  return best.length ? best.map((b) => `${b.k}:00`).join(', ') : '';
}
function dayStartDialog() {
  if (!A) return;
  const appts = (A.upcoming || []).filter((e) => sameDay(e.date, new Date()));
  const ks = dayListKeys(); const w = weekCalc(); const bh = bestHoursText();
  const d = v2Dialog(`<h2>☀️ Tagesstart</h2><p class="muted">${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <div class="mini-kpis"><div><b>${appts.length}</b><span>Termine heute</span></div><div><b>${dueTasks().length}</b><span>Aufgaben</span></div><div><b>${nfrDue().length}</b><span>Nachfass fällig</span></div><div><b>${attnLeads().length}</b><span>brauchen Aufmerksamkeit</span></div></div>
    ${appts.length ? `<h3>📅 Termine</h3><ul class="list">${appts.map((e) => `<li class="row compact"><div class="row-main"><div class="row-title">${fmtHM(e.date)} · ${esc(e.lead.name)}</div><div class="row-meta">${esc(e.kind)}</div></div></li>`).join('')}</ul>` : ''}
    <h3>🎯 Plan</h3><ul><li>Anruf-Ziel heute: <b>${settings.callsPerDay}</b>${w.need ? `, fürs Wochenziel etwa <b>${w.perDay}</b>` : ''}</li>
      ${bh ? `<li>Beste Anrufzeiten: <b>${bh} Uhr</b>. Plane dort deine 🍅 Anruf-Blöcke (${settings.blockMin} Min. Anrufe, ${settings.pauseMin} Min. Pause).</li>` : `<li>Arbeite in 🍅 Blöcken: ${settings.blockMin} Minuten anrufen, ${settings.pauseMin} Minuten Pause.</li>`}
      <li>Tagesliste: <b>${ks.length} Leads</b> aus Aufgaben, Nachfass-Reihe, „Jetzt anrufen“ und „Braucht Aufmerksamkeit“.</li></ul>
    <div class="dlg-actions"><button value="cancel" class="btn ghost">Später</button><button type="button" class="btn primary" id="ds-go">▶️ Tagesliste anlegen und starten</button></div>`, true);
  $('#ds-go').onclick = () => {
    const name = 'Heute ' + new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    let list = DL.lists.find((x) => x.name === name); if (list) { list.keys = [...new Set([...list.keys, ...ks])]; DL.active = list.id; dlSaveLists(); } else list = dlNewList(name, ks);
    d.close(); dlRefresh(); if (list.keys.length) dlStart(list.id);
  };
}
async function eveningDialog() {
  if (!A) return;
  const t0 = dayStart(); const today = DL.log.filter((x) => x.ts >= t0);
  const c = (r) => today.filter((x) => x.r === r).length;
  const tom = dayStart() + 864e5;
  const tomTasks = openTasks().filter((x) => x.due <= tom + 864e5 - 1);
  const all = await store.get('dayLog', {}); const prev = all[todayKey()] || {};
  const d = v2Dialog(`<h2>🌙 Feierabend</h2><p class="muted">Kurzer Rückblick, dann ist Schluss für heute.</p>
    <div class="mini-kpis"><div><b>${today.length}</b><span>Anrufe${settings.callsPerDay ? ` (Ziel ${settings.callsPerDay})` : ''}</span></div><div><b>${today.length - c('notReached')}</b><span>erreicht</span></div><div><b>${c('termin')}</b><span>Termine</span></div><div><b>${c('noInterest')}</b><span>Absagen</span></div></div>
    <label>Wie lief es heute?<div class="chips" id="ev-mood">${['😫', '😕', '😐', '🙂', '🤩'].map((m, i) => `<button type="button" class="chip ${prev.mood === i + 1 ? 'on' : ''}" data-mood="${i + 1}">${m}</button>`).join('')}</div></label>
    <label>Was hat gut geklappt?<textarea id="ev-good" rows="2">${esc(prev.good || '')}</textarea></label>
    <label>Was ist offen für morgen?<textarea id="ev-open" rows="2">${esc(prev.open || '')}</textarea></label>
    <p class="small">Morgen schon geplant: <b>${tomTasks.length}</b> Aufgaben.</p>
    <div class="dlg-actions"><button value="cancel" class="btn ghost">Schließen</button><button type="button" class="btn" id="ev-list">📋 Liste für morgen anlegen</button><button type="button" class="btn primary" id="ev-save">Speichern</button></div>`);
  let mood = prev.mood || 0;
  d.querySelectorAll('[data-mood]').forEach((b) => (b.onclick = () => { mood = +b.dataset.mood; d.querySelectorAll('[data-mood]').forEach((x) => x.classList.toggle('on', x === b)); }));
  const save = async () => { all[todayKey()] = { mood, good: $('#ev-good').value.trim(), open: $('#ev-open').value.trim(), calls: today.length, termin: c('termin'), ts: Date.now() }; for (const k of Object.keys(all).sort().slice(0, -90)) delete all[k]; await store.set('dayLog', all); };
  $('#ev-save').onclick = async () => { await save(); d.close(); toast('Schönen Feierabend! 🌙'); };
  $('#ev-list').onclick = async () => {
    await save();
    const ks = []; const push = (l) => { if (l && l.phone && dlOpen(l) && !window.BADNUM[l.key] && !ks.includes(l.key)) ks.push(l.key); };
    tomTasks.forEach((x) => push(leadByKey(x.k)));
    (A.leads || []).filter((l) => { const n = nfrOf(l); return n && !n.done && n.kind === 'call' && n.due <= tom; }).forEach(push);
    (A.prio || []).forEach((p) => push(p.lead));
    const name = 'Morgen ' + new Date(tom).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    dlNewList(name, ks); d.close(); dlRefresh(); toast(`✓ Liste „${name}“ mit ${ks.length} Leads`);
  };
}
try { chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'lu-evening') setTimeout(eveningDialog, 400); }); } catch (e) {}

/* ====================== Gespeicherte Ansichten + Zusatzkarten im Durchlauf ====================== */
const _renderDL22 = renderDL;
renderDL = function () {
  _renderDL22();
  const v = $('#view-durchlauf'); if (!v || !A) return;
  const add = [...v.querySelectorAll('h2')].find((h) => /Leads hinzufügen/.test(h.textContent))?.closest('section');
  if (add) {
    add.querySelector('.dl-filters')?.insertAdjacentHTML('afterend', `<div class="chips v22-views"><span class="small muted">Ansichten:</span>${V22.views.map((x, i) => `<button type="button" class="chip" data-view="${i}">⭐ ${esc(x.name)}</button><button type="button" class="chip icon" data-view-del="${i}" title="Ansicht löschen">✕</button>`).join('')}
      <input id="v22-view-name" placeholder="Name der Ansicht"><button type="button" class="chip" id="v22-view-save">💾 Ansicht speichern</button></div>`);
    add.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => { const x = V22.views[+b.dataset.view]; Object.assign(DL, { filter: x.f, q: x.q || '', src: x.src || '', ins: x.ins || '', minP: x.minP || '', sel: {} }); renderDL(); }));
    add.querySelectorAll('[data-view-del]').forEach((b) => (b.onclick = async () => { V22.views.splice(+b.dataset.viewDel, 1); await store.set('dlViews', V22.views); renderDL(); }));
    $('#v22-view-save').onclick = async () => { const n = $('#v22-view-name').value.trim() || (DL_F[DL.filter] || DL_F.prio)[0].replace(/^\S+\s/, ''); V22.views.push({ name: n, f: DL.filter, q: DL.q, src: DL.src, ins: DL.ins, minP: DL.minP }); await store.set('dlViews', V22.views); toast('✓ Ansicht gespeichert'); renderDL(); };
  }
  const cols = v.querySelectorAll('.grid > .col');
  if (cols[0]) cols[0].querySelector('section')?.insertAdjacentHTML('afterend', tasksCard(false) + weekCard());
  if (cols[1]) cols[1].insertAdjacentHTML('beforeend', lossCard() + numCard());
  $('#v22-goal')?.addEventListener('change', async (e) => { settings.apptsPerWeek = Math.max(0, +e.target.value || 0); await store.set('settings', settings); renderDL(); });
  const head = v.querySelector('.v2-head');
  if (head && !head.querySelector('.v22-day')) head.insertAdjacentHTML('beforeend', '<div class="v22-day"><button type="button" class="btn small" id="v22-ds">☀️ Tagesstart</button><button type="button" class="btn small ghost" id="v22-ev">🌙 Feierabend</button></div>');
  $('#v22-ds').onclick = dayStartDialog; $('#v22-ev').onclick = eveningDialog;
};
function v22Repaint() { try { renderDL(); v2RenderTop(); v2RenderSide(); todayTasks(); } catch (e) {} }
function todayTasks() {
  const v = $('#view-today'); if (!v) return;
  v.querySelectorAll('.v22-inject').forEach((x) => x.remove());
  const n = dueTasks().length, at = attnLeads();
  let html = '';
  if (n) html += tasksCard(false).replace('class="card v22-tasks"', 'class="card v22-tasks v22-inject"');
  if (at.length) html += `<section class="card v22-inject"><h2>⚠️ Braucht Aufmerksamkeit <span class="count">${at.length}</span></h2><ul class="list">${at.slice(0, 8).map((l) => `<li class="row compact"><div class="row-main"><div class="row-title">${nameLink(l)} ${badge(l.status)}</div><div class="row-why">${esc(attnWhy(l))}</div></div><div class="row-actions">${telLink(l)}${guideBtn(l)}${actBtn(l)}</div></li>`).join('')}</ul>${at.length > 8 ? `<button type="button" class="btn small ghost" data-attn-all>Alle ${at.length} im Anruf-Durchlauf</button>` : ''}</section>`;
  if (html) { const first = v.querySelector('.v2-inject') || v.firstElementChild; if (first) first.insertAdjacentHTML('afterend', html); else v.insertAdjacentHTML('afterbegin', html); }
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-attn-all]')) { DL.filter = 'attn'; v2Go('dl'); v2Item(2); } });

/* ====================== Menüs und Einstellungen ====================== */
(() => {
  const dl = APPS.find((a) => a.id === 'dl'); const m0 = dl.menu;
  dl.menu = () => { const m = m0(); m[0][1].push({ t: '✅ Aufgaben', go: ['durchlauf', '✅ Aufgaben'], n: () => dueTasks().length, red: true }, { t: '⚠️ Braucht Aufmerksamkeit', fn: () => { DL.filter = 'attn'; v2Item(2); }, n: () => attnLeads().length });
    m.push(['Tag', [{ t: '☀️ Tagesstart', fn: dayStartDialog }, { t: '🌙 Feierabend', fn: eveningDialog }, { t: '📝 Schnell-Notiz (Alt+N)', fn: () => quickNote() }]]);
    m[2][1].splice(1, 0, { t: '🚫 Absage-Gründe', go: ['durchlauf', '🚫 Absage-Gründe'] }, { t: '🧮 Wochenziel', go: ['durchlauf', '🧮 Wochenziel-Rechner'] }, { t: '☎️ Nummern prüfen', go: ['durchlauf', '☎️ Nummern prüfen'] });
    return m; };
  const lead = APPS.find((a) => a.id === 'lead'); const l0 = lead.menu;
  lead.menu = () => { const m = l0(); m[0][1].splice(2, 0, { t: '⚠️ Braucht Aufmerksamkeit', go: ['today', '⚠️ Braucht Aufmerksamkeit'], n: () => attnLeads().length, red: true }); return m; };
  const box = $('.dl-set'); if (box) box.insertAdjacentHTML('beforeend', `<h3>⚙️ Version 2.2</h3>
    <label class="check-line"><span><input type="checkbox" name="dictation"> 🎤 Diktat erlauben (Spracherkennung von Google, nur wenn eingeschaltet)</span></label>
    <label class="check-line"><span><input type="checkbox" name="autoTasks"> ✅ Aufgaben automatisch nach „nicht erreicht“, „Rückruf“, „Termin“</span></label>
    <label class="check-line"><span><input type="checkbox" name="dayStart"> ☀️ Tagesstart-Plan morgens beim ersten Öffnen zeigen</span></label>
    <div class="dlg-grid"><label>Anruf-Block (Minuten)<input type="number" name="blockMin" min="5" max="90"></label><label>Pause (Minuten)<input type="number" name="pauseMin" min="1" max="30"></label></div>`);
})();

/* ====================== Einhängen ====================== */
const _v2AfterRender22 = v2AfterRender;
v2AfterRender = function () {
  v22Defaults(); v22Body();
  _v2AfterRender22();
  try { todayTasks(); v2RenderSide(); } catch (e) {}
  gcalBusyRefresh(false);
  if (settings.dayStart && !window.__FIXTURE && new Date().getHours() < 12 && pref.get('dayStartShown', '') !== todayKey() && !v2AfterRender.ds) {
    v2AfterRender.ds = true; pref.set('dayStartShown', todayKey());
    setTimeout(() => { if (!document.querySelector('dialog[open]')) dayStartDialog(); }, 1500);
  }
};
(async () => {
  await v22Load(); v22Defaults(); v22Body();
  if (A) { try { renderDL(); todayTasks(); v2RenderTop(); v2RenderSide(); } catch (e) {} }
  if (/[?&]evening\b/.test(location.search)) setTimeout(() => { if (A) eveningDialog(); }, 2500);
})();
