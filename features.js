/* Lead-Update – Zusatzfunktionen (v1.3)
 * Reine Auswertungen auf den Leads, dem Tagesverlauf und den Detaildaten aus dem letzten Komplett-Backup.
 * crmActionInPage() läuft im CRM-Tab (Ein-Klick-Aktionen). */

/* ---------- Ein-Klick-Aktion im CRM (läuft auf der Lead-Seite im CRM) ---------- */
async function crmActionInPage(action, payload) {
  const main = () => document.querySelector('main');
  const text = () => main()?.innerText || '';
  const waitFor = (fn, ms = 10000) => new Promise((resolve) => {
    let done = false;
    const end = (ok) => { if (done) return; done = true; obs.disconnect(); clearInterval(iv); clearTimeout(to); resolve(ok); };
    const check = () => { let ok = false; try { ok = !!fn(); } catch (e) {} if (ok) end(true); };
    const obs = new MutationObserver(check);
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const iv = setInterval(check, 150);
    const to = setTimeout(() => { check(); end(false); }, ms);
    check();
  });
  const btn = (t) => [...(main()?.querySelectorAll('button') || [])].find((b) => b.textContent.trim() === t);
  const tabBtn = (t) => [...(main()?.querySelectorAll('button') || [])].find((b) => b.textContent.trim().startsWith(t));
  const attempts = () => { const m = text().match(/ANRUFVERSUCHE\s*\n\s*(\d+)/); return m ? Number(m[1]) : null; };
  const plusBtn = () => [...main().querySelectorAll('button')].find((b) => b.querySelector('svg.lucide-plus') && /ANRUFVERSUCHE/.test(b.closest('div')?.parentElement?.innerText || ''))
    || [...main().querySelectorAll('button')].find((b) => b.querySelector('svg.lucide-plus'));
  const statusSelect = () => [...main().querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.trim() === 'Nicht erreicht'));
  const setNative = (el, value) => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  // Seite bereit? (Reiter "CRM" mit Kontaktstatus)
  if (!(await waitFor(() => /Kontaktstatus/.test(text()) || tabBtn('CRM'), 15000))) return { ok: false, msg: 'Die Lead-Seite im CRM hat nicht geladen.' };
  if (!/Kontaktstatus/.test(text())) { tabBtn('CRM')?.click(); await waitFor(() => /Kontaktstatus/.test(text()), 8000); }
  if (document.querySelector('input[type="password"]')) return { ok: false, msg: 'Bitte zuerst im CRM anmelden.' };

  const done = [];
  async function addCall() {
    const before = attempts();
    const b = plusBtn(); if (!b) throw new Error('Knopf für Anrufversuch nicht gefunden');
    b.click();
    const ok = await waitFor(() => attempts() === (before ?? 0) + 1, 8000);
    if (!ok) throw new Error('Anrufversuch wurde nicht gezählt');
    done.push(`Anrufversuch ${before ?? 0} → ${attempts()}`);
  }
  async function addComment(t) {
    const ta = main().querySelector('textarea'); if (!ta) throw new Error('Notizfeld nicht gefunden');
    const before = (text().match(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    ta.focus(); setNative(ta, t);
    const send = [...main().querySelectorAll('button')].find((b) => b.querySelector('svg.lucide-send'));
    await waitFor(() => send && !send.disabled, 3000);
    if (!send || send.disabled) throw new Error('Notiz konnte nicht abgeschickt werden');
    send.click();
    const count = () => (text().match(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
    // gespeichert = Notiz taucht zusätzlich im Verlauf auf; zeigt das CRM nur die letzten Einträge, reicht ein geleertes Feld
    const ok = await waitFor(() => count() > before || !ta.value, 8000);
    if (!ok) throw new Error('Notiz wurde nicht gespeichert');
    if (count() <= before) await waitFor(() => count() > before, 1500); // kurz nachladen lassen
    done.push('Notiz gespeichert');
  }
  async function setStatus(v) {
    const s = statusSelect(); if (!s) throw new Error('Statusfeld nicht gefunden');
    const opt = [...s.options].find((o) => o.textContent.trim() === v); if (!opt) throw new Error(`Status „${v}“ gibt es im CRM nicht`);
    if (s.value === opt.value) { done.push(`Status war schon „${v}“`); return; }
    const dlgBefore = document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]').length;
    setNative(s, opt.value);
    // Manche Status (z. B. Termin) öffnen im CRM ein Fenster für weitere Angaben → dann übernimmt der Nutzer
    const dialog = () => document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]').length > dlgBefore;
    const ok = await waitFor(() => dialog() || (statusSelect()?.value === opt.value && text().includes(v)), 8000);
    if (dialog()) { const e = new Error(`Das CRM fragt beim Status „${v}“ nach weiteren Angaben – bitte im geöffneten Tab ausfüllen`); e.needsUser = true; throw e; }
    if (!ok) throw new Error('Status wurde nicht übernommen');
    done.push(`Status → ${v}`);
  }
  async function followTomorrow() {
    const b = btn('Morgen'); if (!b) throw new Error('Knopf „Morgen“ (Wiedervorlage) nicht gefunden');
    const t = new Date(Date.now() + 864e5);
    const ds = `${String(t.getDate()).padStart(2, '0')}-${String(t.getMonth() + 1).padStart(2, '0')}-${t.getFullYear()}`;
    const before = text();
    b.click();
    const ok = await waitFor(() => text() !== before && (text().includes(ds) || /Wiedervorlage geplant/.test(text())), 8000);
    done.push(ok ? 'Wiedervorlage für morgen geplant' : 'Wiedervorlage geklickt – bitte im CRM kurz prüfen');
  }

  // Manuelle Kampagne im Reiter „Automatisierungen“ starten (das CRM verschickt dann selbst die E-Mails)
  const dialogCount = () => document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]').length;
  async function startCampaign(name, match) {
    const t = tabBtn('Automatisierungen') || tabBtn('Automations'); if (!t) throw new Error('Reiter „Automatisierungen“ nicht gefunden');
    t.click();
    const campSel = () => [...main().querySelectorAll('select')].find((s) => s.options.length && s.options[0].value === '' && /Kampagne|campaign/i.test(s.options[0].textContent));
    const startBtn = () => [...main().querySelectorAll('button')].find((b) => /^(Starten|Start)$/.test(b.textContent.trim()));
    await waitFor(() => campSel() && startBtn(), 8000);
    const s = campSel(); if (!s) throw new Error('Kampagnen-Auswahl nicht gefunden');
    const opts = [...s.options].filter((o) => o.value);
    const opt = opts.find((o) => o.textContent.trim() === name) || (match ? opts.find((o) => new RegExp(match, 'i').test(o.textContent)) : null);
    if (!opt) throw new Error(`Kampagne „${name || match}“ gibt es im CRM nicht`);
    setNative(s, opt.value);
    await waitFor(() => startBtn() && !startBtn().disabled, 3000);
    const before = text(), dlg = dialogCount();
    startBtn().click();
    const ok = await waitFor(() => dialogCount() > dlg || (text() !== before), 10000);
    if (dialogCount() > dlg) { const e = new Error('Das CRM fragt beim Starten der Kampagne nach – bitte im geöffneten Tab bestätigen'); e.needsUser = true; throw e; }
    if (!ok) throw new Error('Das CRM hat den Start nicht bestätigt');
    done.push(`Kampagne „${opt.textContent.trim()}“ gestartet`);
  }
  // „Als alten Lead markieren“ – der Lead wandert im CRM unter „Alte Leads“
  async function archiveLead() {
    const b = [...main().querySelectorAll('button')].find((x) => /^(Als alten Lead markieren|Mark as old lead)$/i.test(x.textContent.trim()));
    if (!b) throw new Error('Knopf „Als alten Lead markieren“ nicht gefunden');
    const dlg = dialogCount();
    b.click();
    const gone = () => !b.isConnected || !/^(Als alten Lead markieren|Mark as old lead)$/i.test(b.textContent.trim());
    const ok = await waitFor(() => dialogCount() > dlg || gone(), 8000);
    if (dialogCount() > dlg && !gone()) { const e = new Error('Das CRM fragt nach einer Bestätigung – bitte im geöffneten Tab bestätigen'); e.needsUser = true; throw e; }
    if (!ok) throw new Error('Das CRM hat den Lead nicht als alt markiert');
    done.push('Als alten Lead markiert');
  }

  try {
    const cur = statusSelect()?.selectedOptions[0]?.textContent.trim() || '';
    if (action === 'notReached') {
      await addCall();
      await addComment(payload?.comment || 'n.e');
      if (cur === 'Neu') await setStatus('Nicht erreicht');
    } else if (action === 'call') await addCall();
    else if (action === 'comment') await addComment(String(payload?.comment || '').trim());
    else if (action === 'status') await setStatus(payload?.status);
    else if (action === 'followTomorrow') await followTomorrow();
    else if (action === 'campaign') await startCampaign(payload?.campaign, payload?.match);
    else if (action === 'archive') await archiveLead();
    else if (action === 'multi') {
      // mehrere Schritte nacheinander, z. B. Anruf-Modus: Status + Notiz
      for (const st of payload?.steps || []) {
        const now = statusSelect()?.selectedOptions[0]?.textContent.trim() || '';
        if (st.a === 'call') await addCall();
        else if (st.a === 'comment' && String(st.comment || '').trim()) await addComment(String(st.comment).trim());
        else if (st.a === 'status' && st.status) await setStatus(st.status);
        else if (st.a === 'statusIfNew' && now === 'Neu') await setStatus(st.status);
        else if (st.a === 'followTomorrow') await followTomorrow();
      }
    }
    else return { ok: false, msg: 'Unbekannte Aktion' };
    return { ok: true, done, status: statusSelect()?.selectedOptions[0]?.textContent.trim() || cur, attempts: attempts() };
  } catch (e) {
    return { ok: false, msg: String(e.message || e), done, needsUser: !!e.needsUser };
  }
}

/* ---------- Notizen & Kommentare eines Leads lesen (läuft auf der Lead-Seite im CRM, nur lesend) ---------- */
async function readNotesInPage() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const head = () => [...document.querySelectorAll('main *')].find((e) => e.children.length === 0 && /^(Notizen & Kommentare|Notes & Comments)$/.test(e.textContent.trim()));
  for (let i = 0; i < 60 && !head(); i++) {
    if (document.querySelector('input[type="password"]')) return { error: 'Bitte zuerst im CRM anmelden.' };
    if (i === 10) { const t = [...document.querySelectorAll('main button')].find((b) => b.textContent.trim() === 'CRM'); if (t) t.click(); }
    await sleep(250);
  }
  const h = head(); if (!h) return { error: 'Notizen nicht gefunden' };
  let box = h; for (let i = 0; i < 6 && box.parentElement; i++) { box = box.parentElement; if (box.querySelector('textarea')) break; }
  await sleep(400); // Liste kurz fertig laden lassen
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
  return { items };
}

/* ---------- Detaildaten aus dem Komplett-Backup kompakt speichern ---------- */
function compactDetails(records) {
  const out = {};
  for (const r of records || []) {
    if (!r || !r.id || !r.ok) continue;
    const f = r.fields || {};
    const pick = {};
    for (const k of ['Anrede', 'Vorname', 'Nachname', 'Geburtsdatum', 'Versicherungsgesellschaft', 'Versichert seit', 'Monatsbeitrag (€)',
      'Selbstbeteiligung (€)', 'Tarifname', 'Tarifdetails', 'Lead-Information', 'Berufsstand', 'Notizen', 'Beginn neuer Tarif',
      'Neue Versicherungsgesellschaft', 'Neuer Tariff Name', 'Neuer Monatsbeitrag (€)', 'Neue Selbstbeteiligung (€)', 'Monatliche Ersparnis (€)', 'Stadt']) if (f[k]) pick[k] = f[k];
    out[r.id] = { f: pick, a: parseActivities(r.activities).slice(0, 60) };
  }
  return out;
}
// Aktivitätszeilen → [{t: Text, d: Zeitstempel ms, by: Person}]
function parseActivities(lines) {
  const res = [];
  for (const ln of lines || []) {
    if (/^Noch keine Aktivität|^Statusänderungen, Wiedervorlagen/.test(ln)) continue;
    const dm = ln.match(/^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2})$/);
    if (dm && res.length) { res[res.length - 1].d = new Date(+dm[3], +dm[2] - 1, +dm[1], +dm[4], +dm[5]).getTime(); continue; }
    if (/^Erfasst von:/.test(ln) && res.length) { res[res.length - 1].by = ln.replace(/^Erfasst von:\s*/, '').split(' · ')[0]; continue; }
    res.push({ t: ln });
  }
  return res.filter((x) => x.d);
}

/* ---------- Auswertungen ---------- */
const REACHED_TO = /zu "(Erreicht|Termin|Termin vereinbart|Beratungstermin|Mandat versendet|Unterlagen angefordert|Angebotsvorbereitung|Warte auf Angebot|Angebot erhalten|Angebotserstellung|Tarifwechsel|Abgeschlossen)"/;

// Beste Anrufzeit aus dem Aktivitätsverlauf: Wann wurden Leads erreicht?
function bestCallTimes(details) {
  const hours = {}, days = {};
  const add = (o, k, f) => { o[k] ||= { tries: 0, hits: 0 }; o[k][f]++; };
  for (const d of Object.values(details || {})) {
    for (const x of d.a || []) {
      const dt = new Date(x.d), h = dt.getHours(), wd = (dt.getDay() + 6) % 7;
      if (/^Anrufversuch #\d+ erfasst/.test(x.t)) { add(hours, h, 'tries'); add(days, wd, 'tries'); }
      else if (/^Status geändert von "(Neu|Nicht erreicht|Email nicht erreicht)"/.test(x.t) && REACHED_TO.test(x.t)) { add(hours, h, 'hits'); add(days, wd, 'hits'); add(hours, h, 'tries'); add(days, wd, 'tries'); }
    }
  }
  const rate = (o) => Object.entries(o).map(([k, v]) => ({ k: Number(k), ...v, rate: v.tries ? v.hits / v.tries : 0 })).sort((a, b) => a.k - b.k);
  const H = rate(hours).filter((x) => x.k >= 7 && x.k <= 21), D = rate(days);
  const total = H.reduce((s, x) => s + x.tries, 0), hits = H.reduce((s, x) => s + x.hits, 0);
  const best = H.filter((x) => x.tries >= 5).sort((a, b) => b.rate - a.rate).slice(0, 3);
  return { hours: H, days: D, total, hits, best };
}

// Beste Uhrzeit je Lead: Wann wurde diese Person erreicht, wann nicht? (für die Reihenfolge im Anruf-Modus)
function leadTimeFit(detail, global, hour) {
  const hits = [], fails = [];
  const acts = (detail && detail.a) || [];
  for (const x of acts) {
    const h = new Date(x.d).getHours();
    if (/^Status geändert von "(Neu|Nicht erreicht|Email nicht erreicht)"/.test(x.t) && REACHED_TO.test(x.t)) hits.push({ h, d: x.d });
  }
  for (const x of acts) {
    if (!/^Anrufversuch #\d+ erfasst/.test(x.t)) continue;
    // Versuch ohne Erreichen innerhalb von 3 Stunden = nicht erreicht
    if (!hits.some((y) => Math.abs(y.d - x.d) < 3 * 3600e3)) fails.push(new Date(x.d).getHours());
  }
  const near = (h) => Math.abs(h - hour) <= 1;
  let adj = 0, hint = '';
  const hitNow = hits.filter((y) => near(y.h)).length, failNow = fails.filter(near).length;
  if (hitNow) { adj += 15; hint = `Wurde schon um diese Uhrzeit erreicht (${hits.filter((y) => near(y.h)).map((y) => y.h + ' Uhr').join(', ')}).`; }
  else if (hits.length) { const best = hits[hits.length - 1].h; adj -= Math.min(10, Math.abs(best - hour) * 2); hint = `Erreicht meist gegen ${best} Uhr – lieber dann anrufen.`; }
  if (failNow >= 2 && !hitNow) { adj -= Math.min(12, failNow * 4); hint = `${failNow}× um diese Uhrzeit nicht erreicht${hits.length ? '' : ' – eine andere Tageszeit probieren'}.` + (hits.length ? ' ' + hint : ''); }
  // Wunschzeit aus Notizen, z. B. „Rückruf nach 17 Uhr“, „ab 18:30 Uhr“, „vormittags“ (neueste Notiz zählt)
  const wish = [...acts].sort((x, y) => y.d - x.d).map((x) => {
    const m = x.t.match(/\b(?:nach|ab)\s*(\d{1,2})(?:[:.]\d{2})?\s*Uhr/i);
    if (m && +m[1] >= 6 && +m[1] <= 21) return { from: +m[1], to: 22, label: `ab ${m[1]} Uhr` };
    if (/\bvormittags?\b/i.test(x.t)) return { from: 8, to: 12, label: 'vormittags' };
    if (/\bnachmittags?\b/i.test(x.t)) return { from: 13, to: 18, label: 'nachmittags' };
    if (/\babends?\b/i.test(x.t)) return { from: 17, to: 21, label: 'abends' };
    return null;
  }).find(Boolean);
  if (wish) {
    if (hour >= wish.from && hour < wish.to) { adj += 20; hint = `Wunsch laut Notiz: ${wish.label} – passt jetzt.`; }
    else { adj -= 20; hint = `Wunsch laut Notiz: ${wish.label} – jetzt besser nicht.`; }
    return { adj, hint };
  }
  // ohne eigene Daten: allgemeine Erreichbarkeit zu dieser Stunde (aus allen Leads)
  if (!hits.length && failNow < 2 && global && global.total >= 30) {
    const g = global.hours.find((x) => x.k === hour), avg = global.hits / global.total;
    if (g && g.tries >= 5 && avg > 0) adj += Math.max(-6, Math.min(6, Math.round((g.rate / avg - 1) * 6)));
  }
  return { adj, hint };
}

// Doppelte Leads (gleiche Telefonnummer oder E-Mail)
function findDuplicates(rawLeads) {
  const norm = (p) => (p || '').replace(/\D/g, '').replace(/^0049|^49|^0/, '');
  const groups = new Map();
  const add = (k, l) => { if (!k) return; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); };
  for (const l of rawLeads) { add(norm(l.phone) && 'p' + norm(l.phone), l); add(l.email && 'e' + l.email.toLowerCase(), l); }
  const seen = new Set(), res = [];
  for (const [k, ls] of groups) {
    const ids = [...new Set(ls.map((l) => l.id || l.name + l.added))];
    if (ids.length < 2) continue;
    const sig = ids.sort().join('|'); if (seen.has(sig)) continue; seen.add(sig);
    res.push({ by: k[0] === 'p' ? 'Telefon' : 'E-Mail', value: k[0] === 'p' ? ls[0].phone : ls[0].email, leads: ls.filter((l, i) => ls.findIndex((x) => (x.id || x.name + x.added) === (l.id || l.name + l.added)) === i) });
  }
  return res;
}

// Liegengebliebene Leads: offen, aber seit X Tagen keine Aktivität
function staleLeads(leads, days) {
  return leads.filter((l) => !l.closed && !l.lost && !['Falsche Nummer', 'Email falsche Nummer'].includes(l.status) && l.lastDays != null && l.lastDays >= days)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.lastDays - a.lastDays);
}

// Wochenreport pro Teammitglied (aus den Tagesständen)
function teamWeek(history, snapToday, today, leadByKey, now = new Date()) {
  const days = Object.keys(history).filter((d) => d < today).sort();
  const all = [...days, today];
  const snap = (d) => (d === today ? snapToday : history[d].leads);
  const from = dayKey(new Date(now - 6 * 864e5));
  const per = {};
  const bump = (team, f, n = 1) => { for (const t of (team || '–').split(',').map((s) => s.trim()).filter(Boolean)) { per[t] ||= { name: t, calls: 0, termin: 0, mandat: 0, won: 0, leads: 0 }; per[t][f] += n; } };
  for (const l of Object.values(leadByKey)) if (!l.closed && !l.lost) bump(l.team, 'leads');
  let hasData = false;
  for (let i = 1; i < all.length; i++) {
    if (all[i] < from) continue;
    const prev = snap(all[i - 1]), cur = snap(all[i]);
    hasData = true;
    for (const [k, [st, att]] of Object.entries(cur)) {
      const p = prev[k]; if (!p) continue;
      const team = leadByKey[k]?.team;
      if (att > p[1]) bump(team, 'calls', att - p[1]);
      if (st !== p[0]) {
        if (/^Termin$|Termin vereinbart|Beratungstermin/.test(st)) bump(team, 'termin');
        if (st === 'Mandat versendet') bump(team, 'mandat');
        if (WON.includes(st)) bump(team, 'won');
      }
    }
  }
  return { hasData, rows: Object.values(per).sort((a, b) => b.calls - a.calls || b.leads - a.leads) };
}

// Abschluss-Prognose: offene Leads × Wahrscheinlichkeit je Status
const WIN_P = {
  'Angebot erhalten': 0.45, 'Angebotserstellung': 0.35, 'Warte auf Angebot': 0.3, 'WA 1. Erinnerung': 0.28, 'WA 2. Erinnerung': 0.25, 'WA 3. Erinnerung': 0.2,
  'Angebotsvorbereitung': 0.3, 'Unterlagen angefordert': 0.3, 'Mandat zurück': 0.4, 'Mandat versendet': 0.2, 'Termin vereinbart': 0.15, 'Beratungstermin': 0.18,
  'Termin': 0.15, 'Ersatztermin': 0.12, 'Erreicht': 0.08, 'Termin No Show': 0.05, 'Preisanfrage': 0.1, 'Bestandsübertragung': 0.5,
  'Neu': 0.02, 'Nicht erreicht': 0.015, 'Email nicht erreicht': 0.01,
};
// Lernende Prognose: aus dem Verlauf (Komplett-Backup) zählen, wie oft Leads aus einem Status später abgeschlossen wurden
function learnWinRates(leads, details) {
  const seen = {}, wins = {};
  let decided = 0, won = 0;
  for (const l of leads) {
    const d = l.id && details[l.id]; if (!d) continue;
    const isWon = l.won, isLost = l.lost || DEAD.includes(l.status);
    if (!isWon && !isLost) continue;
    decided++; if (isWon) won++;
    const st = new Set();
    for (const x of d.a || []) { const m = x.t.match(/^Status geändert von "([^"]+)" zu "([^"]+)"/); if (m) { st.add(m[1]); st.add(m[2]); } }
    for (const s of st) { if (WON.includes(s)) continue; seen[s] = (seen[s] || 0) + 1; if (isWon) wins[s] = (wins[s] || 0) + 1; }
  }
  const K = 8, rates = {};
  for (const [s, prior] of Object.entries(WIN_P)) rates[s] = ((wins[s] || 0) + K * prior) / ((seen[s] || 0) + K);
  for (const s of Object.keys(seen)) if (!(s in rates)) rates[s] = (wins[s] || 0) / (seen[s] + K);
  return { rates, decided, won };
}
function forecast(leads, commissionFactor, learned) {
  let n = 0, premium = 0; const top = [];
  const P = (learned && learned.decided >= 5) ? learned.rates : WIN_P;
  for (const l of leads) {
    if (l.closed || l.lost) continue;
    const p = P[l.status] ?? 0; if (!p) continue;
    n += p; premium += p * (l.premium || 0);
    if (p >= 0.15) top.push({ lead: l, p, value: p * (l.premium || 0) });
  }
  top.sort((a, b) => b.value - a.value);
  return { expected: n, monthly: premium, yearly: premium * 12, commission: commissionFactor ? premium * commissionFactor : null, top: top.slice(0, 6), learned: !!(learned && learned.decided >= 5), decided: learned ? learned.decided : 0, P };
}

// Geburtstage & Jahrestage (nächste N Tage) – nur mit Detaildaten
function upcomingDates(leads, details, days = 14, now = new Date()) {
  const res = [];
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const next = (dd, mm) => { let d = new Date(start.getFullYear(), mm - 1, dd); if (d < start) d = new Date(start.getFullYear() + 1, mm - 1, dd); return d; };
  for (const l of leads) {
    const d = l.id && details[l.id]; if (!d) continue;
    const g = (d.f.Geburtsdatum || '').match(/(\d{2})-(\d{2})-(\d{4})/);
    if (g) { const when = next(+g[1], +g[2]); const age = when.getFullYear() - +g[3]; if ((when - start) / 864e5 <= days && age > 0 && age < 110) res.push({ lead: l, when, kind: 'Geburtstag', label: `wird ${age}` }); }
    const t = (d.f['Beginn neuer Tarif'] || '').match(/(\d{2})-(\d{2})-(\d{4})/);
    if (t && l.won) { const when = next(+t[1], +t[2]); const yrs = when.getFullYear() - +t[3]; if (yrs >= 1 && (when - start) / 864e5 <= days) res.push({ lead: l, when, kind: 'Jahrestag', label: `${yrs} Jahr${yrs > 1 ? 'e' : ''} neuer Tarif` }); }
  }
  return res.sort((a, b) => a.when - b.when);
}
function greetingDraft(e, sender) {
  const hi = salutation(e.lead.name);
  if (e.kind === 'Geburtstag') return { subject: 'Herzlichen Glückwunsch zum Geburtstag!', body: `${hi},\n\nzu Ihrem Geburtstag wünsche ich Ihnen alles Gute, viel Gesundheit und einen schönen Tag!\n\nViele Grüße\n${sender}` };
  return { subject: 'Ein Jahr neuer Tarif: kurzer Check', body: `${hi},\n\nvor einem Jahr haben wir gemeinsam Ihren Tarif umgestellt. Ich hoffe, Sie sind zufrieden!\n\nGern schaue ich kurz, ob nach der letzten Beitragsanpassung alles noch optimal passt. Wann passt Ihnen ein kurzes Telefonat?\n\nViele Grüße\n${sender}` };
}

// Empfehlungs-Erinnerung: kürzlich abgeschlossene Kunden
function referralCandidates(leads, history, today, dismissed) {
  const days = Object.keys(history).filter((d) => d < today).sort();
  const wonOn = {};
  for (let i = 1; i < days.length; i++) {
    const prev = history[days[i - 1]].leads, cur = history[days[i]].leads;
    for (const [k, [st]] of Object.entries(cur)) if (WON.includes(st) && prev[k] && !WON.includes(prev[k][0])) wonOn[k] = days[i];
  }
  return leads.filter((l) => l.won && !dismissed[l.key] && (wonOn[l.key] || (l.lastDays != null && l.lastDays <= 30)))
    .map((l) => ({ lead: l, since: wonOn[l.key] || null })).slice(0, 10);
}
function referralDraft(l, sender) {
  return { subject: 'Danke für Ihr Vertrauen und eine kleine Bitte', body: `${salutation(l.name)},\n\nvielen Dank für Ihr Vertrauen bei der Umstellung Ihrer Krankenversicherung. Ich freue mich, dass wir Ihren Beitrag optimieren konnten.\n\nKennen Sie jemanden aus Familie, Freundeskreis oder Kollegium, der ebenfalls privat versichert ist und zu viel bezahlt? Dann geben Sie gern meinen Kontakt weiter. Ich kümmere mich genauso sorgfältig darum.\n\nViele Grüße\n${sender}` };
}

// Bestandskunden-Check: Hinweise für abgeschlossene Kunden
function customerChecks(leads, details, now = new Date()) {
  const res = [];
  for (const l of leads) {
    if (!l.won) continue;
    const d = (l.id && details[l.id]) || { f: {} };
    const why = [];
    const t = (d.f['Beginn neuer Tarif'] || '').match(/(\d{2})-(\d{2})-(\d{4})/);
    if (t) { const m = (now - new Date(+t[3], +t[2] - 1, +t[1])) / (30.4 * 864e5); if (m >= 11) why.push(`Tarif seit ${Math.floor(m)} Monaten – Jahresgespräch & Beitragsanpassung prüfen`); }
    const g = (d.f.Geburtsdatum || '').match(/(\d{2})-(\d{2})-(\d{4})/);
    if (g) { const age = (now - new Date(+g[3], +g[2] - 1, +g[1])) / (365.25 * 864e5); if (age >= 50 && age < 67) why.push(`${Math.floor(age)} Jahre – Beitragsentlastung fürs Alter ansprechen`); }
    const sb = parseFloat(String(d.f['Neue Selbstbeteiligung (€)'] || d.f['Selbstbeteiligung (€)'] || '').replace(/\./g, '').replace(',', '.'));
    if (sb >= 1000) why.push(`Selbstbeteiligung ${sb.toLocaleString('de-DE')} € – passt das noch?`);
    if (!why.length && l.lastDays != null && l.lastDays >= 180) why.push(`Seit ${l.lastDays} Tagen kein Kontakt – kurz melden (Zusatzversicherung, Empfehlung)`);
    if (why.length) res.push({ lead: l, why });
  }
  return res;
}

// Gesprächsleitfaden pro Lead
const GOAL = {
  'Neu': ['Erstkontakt: Anfrage bestätigen, Interesse klären, Termin vereinbaren', ['Ich rufe wegen Ihrer Anfrage zur privaten Krankenversicherung an. Haben Sie zwei Minuten?']],
  'Nicht erreicht': ['Endlich erreichen: kurz halten, Termin für ein Gespräch sichern', ['Ich hatte schon versucht, Sie zu erreichen. Passt es gerade kurz?']],
  'Email nicht erreicht': ['Erreichen und Kontaktweg klären', ['Sie hatten uns per E-Mail geschrieben. Ist das jetzt ein guter Moment?']],
  'Erreicht': ['Termin für die Beratung festmachen', ['Wann passt es Ihnen für 15 Minuten, um Ihren Tarif gemeinsam anzuschauen?']],
  'Termin': ['Beratung: Ist-Situation aufnehmen, Ersparnis zeigen, Vollmacht/Mandat holen', ['Was zahlen Sie aktuell im Monat, und was ist Ihnen bei den Leistungen wichtig?']],
  'Termin No Show': ['Neuen Termin vereinbaren, ohne Vorwurf', ['Wir hatten uns leider verpasst. Wann passt es Ihnen besser?']],
  'Mandat versendet': ['Vollmacht zurückholen: offene Fragen klären', ['Haben Sie die Vollmacht bekommen? Gibt es noch Fragen dazu?']],
  'Angebot erhalten': ['Angebot besprechen und Entscheidung herbeiführen', ['Ihr Angebot liegt vor. Darf ich Ihnen die Ersparnis kurz zeigen?']],
  'Warte auf Angebot': ['Erwartung managen, Kontakt warm halten', ['Ihr Angebot ist in Arbeit. Hat sich bei Ihnen etwas geändert?']],
};
const OBJECTIONS = [
  ['Kein Interesse', 'Verstehe ich. Darf ich fragen: Wissen Sie, wie viel Sie bei gleichem Schutz sparen könnten? Der Check ist kostenlos und unverbindlich.'],
  ['Keine Zeit', 'Kein Problem. Wann passt es Ihnen besser? Es dauert nur 10 bis 15 Minuten.'],
  ['Ich will keine Leistungen verlieren', 'Genau darum geht es: Wechsel innerhalb Ihrer Gesellschaft (§ 204 VVG), ohne neue Gesundheitsprüfung für gleichwertige Leistungen.'],
  ['Schicken Sie mir was per E-Mail', 'Mache ich gern. Damit es zu Ihnen passt: Was zahlen Sie aktuell ungefähr im Monat?'],
];
function callGuide(l, d) {
  const [goal, opener] = GOAL[l.status] || ['Kontakt aufnehmen und nächsten Schritt vereinbaren', ['Ich melde mich wegen Ihrer privaten Krankenversicherung.']];
  const f = (d && d.f) || {};
  const facts = [];
  if (l.insurer) facts.push(`Gesellschaft: ${l.insurer}${f.Tarifname ? ' · Tarif ' + f.Tarifname : ''}`);
  if (l.premium || f['Monatsbeitrag (€)']) facts.push(`Beitrag: ${l.premium ? l.premium.toLocaleString('de-DE') + ' €' : f['Monatsbeitrag (€)'] + ' €'} im Monat${f['Selbstbeteiligung (€)'] ? ' · SB ' + f['Selbstbeteiligung (€)'] + ' €' : ''}`);
  if (f['Versichert seit']) facts.push(`Versichert seit ${f['Versichert seit']}`);
  const g = (f.Geburtsdatum || '').match(/(\d{2})-(\d{2})-(\d{4})/);
  if (g) facts.push(`Alter: ${Math.floor((Date.now() - new Date(+g[3], +g[2] - 1, +g[1])) / (365.25 * 864e5))} Jahre`);
  if (f.Berufsstand) facts.push(`Beruf: ${f.Berufsstand}`);
  facts.push(`Anrufversuche bisher: ${l.attempts}${l.lastWhen ? ' · letzte Aktivität ' + l.lastWhen.toLowerCase() : ''}`);
  if (l.nextAppt) facts.push(`Termin: ${l.nextAppt.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${l.apptWith ? ' mit ' + l.apptWith : ''}`);
  const notes = [];
  if (f.Notizen) notes.push(f.Notizen);
  if (f['Lead-Information'] && !/fremd eingekaufte/i.test(f['Lead-Information'])) notes.push(f['Lead-Information']);
  const history = ((d && d.a) || []).filter((x) => !/^Automatisierung|^Lead angelegt|^Lead Setter zugewiesen|^Anrufversuch #/.test(x.t)).slice(0, 5)
    .map((x) => `${new Date(x.d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}: ${x.t.replace(/^Kommentar hinzugefügt: /, '💬 ')}`);
  if (!d || !(d.a || []).length) history.push(l.lastAct ? `Zuletzt: ${l.lastAct}` : 'Noch kein Verlauf bekannt.');
  return { goal, opener, facts, notes, history, objections: OBJECTIONS, hasDetails: !!d };
}

// Monatswerte aus den Tagesständen
function monthStats(history, snapToday, today, monthKey) {
  const days = [...Object.keys(history).filter((d) => d < today).sort(), today];
  const snap = (d) => (d === today ? snapToday : history[d].leads);
  const s = { calls: 0, termin: 0, mandat: 0, angebot: 0, won: 0, days: 0 };
  for (let i = 1; i < days.length; i++) {
    if (!days[i].startsWith(monthKey)) continue;
    const r = diffSnapshots(snap(days[i - 1]), snap(days[i]));
    s.calls += r.calls; s.termin += r.toTermin; s.mandat += r.toMandat; s.angebot += r.toAngebot; s.won += r.toClosed; s.days++;
  }
  return s;
}

/* ---------- Vorlagen (eigene Texte), WhatsApp ---------- */
const TPL_KEYS = [
  ['unreached', 'Nicht erreicht / Neu (Standard)'], ['Mandat versendet', 'Mandat versendet'], ['Angebot erhalten', 'Angebot erhalten'],
  ['Termin No Show', 'Termin No Show'], ['Termin', 'Termin'], ['Falsche Nummer', 'Falsche Nummer'], ['Warte auf Angebot', 'Warte auf Angebot / Angebotserstellung'],
  ['followup', 'Nachfass-E-Mail (3× nicht erreicht)'], ['referral', 'Empfehlung anfragen'], ['birthday', 'Geburtstag'],
  ['increase', 'Beitragserhöhung 2027 (Aktion je Gesellschaft)'], ['winback', 'Rückhol-Mail (frühere Absage)'], ['confirm', 'Terminbestätigung'],
];
const TPL_ALIAS = { 'Neu': 'unreached', 'Nicht erreicht': 'unreached', 'Email nicht erreicht': 'unreached', 'Email falsche Nummer': 'Falsche Nummer', 'WA 1. Erinnerung': 'Warte auf Angebot', 'WA 2. Erinnerung': 'Warte auf Angebot', 'WA 3. Erinnerung': 'Warte auf Angebot', 'Angebotserstellung': 'Warte auf Angebot' };
const tplKey = (status) => TPL_ALIAS[status] || (TPL_KEYS.some(([k]) => k === status) ? status : 'unreached');
function fillTpl(t, l, sender) {
  const ins = l.insurer && !/^sonstige/i.test(l.insurer) ? l.insurer : 'Ihrer Gesellschaft';
  return String(t || '').replace(/\{anrede\}/g, salutation(l.name)).replace(/\{name\}/g, l.name.replace(/^(Herr|Frau)\s+/, ''))
    .replace(/\{gesellschaft\}/g, ins).replace(/\{beitrag\}/g, l.premium ? l.premium.toLocaleString('de-DE') + ' €' : '')
    .replace(/\{anrufe\}/g, String(l.attempts)).replace(/\{absender\}/g, sender || '')
    .replace(/\{termin\}/g, () => (typeof terminText === 'function' ? terminText(l) : ''))
    .replace(/\{buchungslink(?::([^}]*))?\}/g, (m, part) => (typeof bookingUrl === 'function' ? bookingUrl(part) : ''))
    .replace(/\{erhoehung\}/g, () => (typeof increaseSentence === 'function' ? increaseSentence(l, typeof INCR !== 'undefined' ? INCR : null) : ''))
    .replace(/\{mehrkosten\}/g, () => (typeof increaseCost === 'function' ? increaseCost(l, typeof INCR !== 'undefined' ? INCR : null) : ''));
}
function followupDraft(l, sender) {
  return { subject: 'Ich habe Sie leider nicht erreicht', body: `${salutation(l.name)},\n\nich habe in den letzten Tagen ${l.attempts}× versucht, Sie anzurufen, leider ohne Erfolg. Damit Ihre Anfrage nicht untergeht: Oft lässt sich der Beitrag bei ${l.insurer && !/^sonstige/i.test(l.insurer) ? 'der ' + l.insurer : 'Ihrer Gesellschaft'} durch einen Tarifwechsel spürbar senken, ohne neue Gesundheitsprüfung.\n\nAntworten Sie mir einfach mit einer Uhrzeit, zu der ich Sie gut erreiche, oder rufen Sie mich direkt zurück.\n\nViele Grüße\n${sender}` };
}
const WA_DEFAULT = {
  unreached: '{anrede}, hier ist {absender}. Ich hatte versucht, Sie wegen Ihrer Anfrage zur privaten Krankenversicherung zu erreichen. Wann passt Ihnen ein kurzer Anruf?',
  'Mandat versendet': '{anrede}, kurze Frage: Ist die Vollmacht bei Ihnen angekommen? Wenn Sie Fragen haben, rufe ich Sie gern kurz an. Viele Grüße, {absender}',
  'Angebot erhalten': '{anrede}, Ihr Angebot liegt vor. Wann passt es Ihnen, dass wir es kurz besprechen? Viele Grüße, {absender}',
  'Termin No Show': '{anrede}, wir hatten uns leider verpasst. Wann passt Ihnen ein neuer Termin? Viele Grüße, {absender}',
  'Termin': '{anrede}, ich freue mich auf unser Gespräch! Viele Grüße, {absender}',
  confirm: '{anrede}, vielen Dank für das nette Gespräch! Hiermit bestätige ich unseren Termin {termin}. Legen Sie sich gern Ihre letzte Beitragsmitteilung bereit. Viele Grüße, {absender}',
};
function waNumber(phone) {
  let d = (phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '49' + d.slice(1);
  return /^491[5-7]\d{7,}/.test(d) ? d : ''; // nur deutsche Handynummern haben WhatsApp
}

/* ---------- Tagesabschluss & Serie, Rangliste ---------- */
function dayCalls(history, snapToday, today) {
  const days = [...Object.keys(history).filter((d) => d < today).sort(), today];
  const snap = (d) => (d === today ? snapToday : history[d].leads);
  const out = {};
  for (let i = 1; i < days.length; i++) out[days[i]] = diffSnapshots(snap(days[i - 1]), snap(days[i]));
  return out;
}
function streak(perDay, goal, today) {
  let n = 0;
  const d = new Date(today);
  if (perDay[today] && perDay[today].calls >= goal) n++;
  for (let i = 1; i < 60; i++) {
    const k = dayKey(new Date(d - i * 864e5));
    const wd = new Date(k).getDay();
    if (!perDay[k]) { if (wd === 0 || wd === 6) continue; break; }
    if (perDay[k].calls >= goal) n++; else if (wd !== 0 && wd !== 6) break;
  }
  return n;
}
const POINTS = { calls: 1, termin: 10, mandat: 15, won: 30 };
const rankRows = (rows) => rows.map((r) => ({ ...r, points: r.calls * POINTS.calls + r.termin * POINTS.termin + r.mandat * POINTS.mandat + r.won * POINTS.won })).sort((a, b) => b.points - a.points);

if (typeof module !== 'undefined') module.exports = { readNotesInPage, leadTimeFit, learnWinRates, fillTpl, waNumber, streak, rankRows, dayCalls, crmActionInPage, compactDetails, parseActivities, bestCallTimes, findDuplicates, staleLeads, teamWeek, forecast, upcomingDates, referralCandidates, customerChecks, callGuide, monthStats };
