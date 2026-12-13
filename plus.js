/* Lead-Update 1.5 – Rechenhilfen (ohne Seitenzugriff, dadurch einzeln testbar)
 * Nachfass-Plan, Pausen-Regel, Rückhol-Liste, Angebots-Erinnerung, Wert pro Lead,
 * Provisions-Übersicht, Ersparnis-Rechner, Tagesplan, Wochenplan. */

const OPEN_UNREACHED = ['Neu', 'Nicht erreicht', 'Email nicht erreicht'];
const OFFER_WAIT = ['Warte auf Angebot', 'Angebotserstellung', 'Angebotsvorbereitung', 'WA 1. Erinnerung', 'WA 2. Erinnerung', 'WA 3. Erinnerung', 'Unterlagen angefordert'];
const WINBACK = ['Kein Interesse', 'Kein Abschluss', 'Nicht optimierbar'];

const parseGaps = (s) => String(s || '2,5,10').split(/[,; ]+/).map(Number).filter((n) => n > 0);

// Nachfass-Plan: nach dem n-ten „nicht erreicht“ erst nach X Tagen wieder anrufen (Standard 2 / 5 / 10 Tage)
function nfState(l, gapsSetting) {
  if (!OPEN_UNREACHED.includes(l.status) || !l.attempts || l.lastDays == null) return null;
  const gaps = parseGaps(gapsSetting);
  const gap = gaps[Math.min(l.attempts, gaps.length) - 1];
  return { gap, dueIn: gap - l.lastDays, due: l.lastDays >= gap };
}

// Pausen-Regel: nach N Fehlversuchen für X Tage aus der Anrufliste
function isPaused(l, s, unpaused) {
  if (!s.pauseAfter || !OPEN_UNREACHED.includes(l.status) || l.attempts < s.pauseAfter || l.lastDays == null) return false;
  if (unpaused && unpaused[l.key] && unpaused[l.key] > Date.now() - (l.lastDays + 1) * 864e5) return false; // Pause von Hand beendet
  return l.lastDays < (s.pauseDays || 14);
}

// Rückhol-Liste: abgesagte Leads nach X Tagen erneut ansprechen
function winbackLeads(leads, days, dismissed) {
  return leads.filter((l) => WINBACK.includes(l.status) && l.lastDays != null && l.lastDays >= days && (l.phone || l.email) && !(dismissed && dismissed['wb|' + l.key] > Date.now() - days * 864e5))
    .sort((a, b) => (b.premium || 0) - (a.premium || 0) || b.lastDays - a.lastDays);
}

// Seit wie vielen Tagen steht der Lead im aktuellen Status? (Verlauf > Tagesstände > letzte Aktivität)
function statusDays(l, history, detail, now = Date.now()) {
  const acts = (detail && detail.a) || [];
  const ch = acts.filter((x) => x.t.includes(`zu "${l.status}"`)).sort((a, b) => b.d - a.d)[0];
  if (ch) return Math.floor((now - ch.d) / 864e5);
  const days = Object.keys(history || {}).sort().reverse();
  let first = null;
  for (const d of days) { const v = history[d].leads && history[d].leads[l.key]; if (v && v[0] === l.status) first = d; else if (v) break; }
  if (first && days.length > 1) return Math.floor((now - new Date(first).getTime()) / 864e5);
  return l.lastDays;
}

// Angebots-Erinnerung: beim Versicherer nachhaken bzw. Angebot mit dem Kunden besprechen
function offerReminders(leads, history, details, waitDays, talkDays) {
  const res = [];
  for (const l of leads) {
    if (l.closed || l.lost) continue;
    const wait = OFFER_WAIT.includes(l.status), talk = l.status === 'Angebot erhalten';
    if (!wait && !talk) continue;
    const d = statusDays(l, history, l.id ? details[l.id] : null);
    if (d == null) continue;
    if (wait && d >= waitDays) res.push({ lead: l, days: d, what: `Seit ${d} Tagen „${l.status}“ – beim Versicherer nachhaken.` });
    if (talk && d >= talkDays) res.push({ lead: l, days: d, what: `Angebot liegt seit ${d} Tagen vor – mit dem Kunden besprechen.` });
  }
  return res.sort((a, b) => b.days - a.days);
}

// Wert pro Lead: Abschlusschance × Beitrag (× Provisionsfaktor, sonst Jahresbeitrag)
function leadValue(l, P, factor) {
  if (l.closed || l.lost || !l.premium) return 0;
  const p = P[l.status] ?? 0;
  return Math.round(p * l.premium * (factor || 12));
}

// Provisions-Übersicht: Abschlüsse je Monat (Datum aus dem Verlauf, sonst aus den Tagesständen)
function commissionByMonth(leads, details, history, factor, months = 6, now = new Date()) {
  const out = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('de-DE', { month: 'short', year: '2-digit' }), n: 0, premium: 0, leads: [] });
  }
  const firstWon = {};
  for (const day of Object.keys(history || {}).sort()) {
    for (const [k, v] of Object.entries(history[day].leads || {})) if (!firstWon[k] && WON.includes(v[0])) firstWon[k] = day;
  }
  let unknown = 0;
  for (const l of leads) {
    if (!l.won) continue;
    const acts = (l.id && details[l.id] && details[l.id].a) || [];
    const ch = acts.filter((x) => /^Status geändert von "[^"]+" zu "([^"]+)"/.test(x.t) && WON.some((w) => x.t.includes(`zu "${w}"`))).sort((a, b) => a.d - b.d)[0];
    const when = ch ? new Date(ch.d) : firstWon[l.key] ? new Date(firstWon[l.key]) : null;
    if (!when) { unknown++; continue; }
    const m = out.find((x) => x.key === `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}`);
    if (m) { m.n++; m.premium += l.premium || 0; m.leads.push(l); }
  }
  for (const m of out) m.commission = factor ? m.premium * factor : null;
  return { months: out, unknown };
}

// Ersparnis-Rechner: Differenz pro Monat, pro Jahr und über N Jahre mit jährlicher Beitragssteigerung
function savingsCalc(cur, neu, incPct = 5, years = 10) {
  cur = Number(cur) || 0; neu = Number(neu) || 0;
  const month = cur - neu;
  let total = 0;
  for (let y = 0; y < years; y++) total += month * 12 * Math.pow(1 + (Number(incPct) || 0) / 100, y);
  return { month, year: month * 12, total: Math.round(total), years, pct: cur ? Math.round((month / cur) * 100) : 0 };
}

// Tagesplan: Termine fest, Anrufblöcke in die freien Zeiten (beste Uhrzeiten zuerst), Rest für Mails & Nacharbeit
function dayPlan(opts) {
  const { now = new Date(), start = '08:30', end = '18:00', lunch = '12:30', appts = [], apptMin = 60, calls = 30, minPerCall = 4, bestHours = [] } = opts;
  const at = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); const d = new Date(now); d.setHours(h || 0, m || 0, 0, 0); return +d; };
  let from = Math.max(at(start), Math.ceil(+now / (15 * 60000)) * 15 * 60000);
  const to = at(end);
  if (from >= to) return { blocks: [], need: 0, planned: 0 };
  const busy = appts.map((a) => ({ s: +a.date - 10 * 60000, e: +a.date + apptMin * 60000, a }))
    .concat([{ s: at(lunch), e: at(lunch) + 45 * 60000, lunch: true }])
    .filter((b) => b.e > from && b.s < to).sort((x, y) => x.s - y.s);
  // freie Lücken
  const gaps = []; let t = from;
  for (const b of busy) { if (b.s > t) gaps.push({ s: t, e: Math.min(b.s, to) }); t = Math.max(t, b.e); }
  if (t < to) gaps.push({ s: t, e: to });
  let needMin = Math.max(0, calls) * minPerCall;
  // Lücken an der besten Uhrzeit teilen, damit die Anrufblöcke dort liegen, wo Leads am ehesten rangehen
  const slots = [];
  for (const g of gaps) {
    const bh = [...bestHours].sort((x, y) => x - y).map((h) => { const d = new Date(g.s); d.setHours(h, 0, 0, 0); return +d; }).find((t) => t >= g.s && t < g.e - 20 * 60000);
    if (bh != null && bh > g.s) { slots.push({ s: bh, e: g.e, best: 1 }); slots.push({ s: g.s, e: bh, best: 0 }); }
    else slots.push({ s: g.s, e: g.e, best: bh != null ? 1 : 0 });
  }
  slots.sort((a, b) => b.best - a.best || a.s - b.s);
  for (let i = slots.length - 1; i >= 0; i--) if (slots[i].e - slots[i].s < 20 * 60000) slots.splice(i, 1);
  const callBlocks = [];
  for (const g of slots) {
    if (needMin <= 0) break;
    const len = Math.min(needMin, Math.min(90, (g.e - g.s) / 60000));
    if (len < 20) continue;
    callBlocks.push({ s: g.s, e: g.s + len * 60000, kind: 'calls', n: Math.round(len / minPerCall), best: !!g.best });
    needMin -= len;
  }
  const blocks = [...busy.map((b) => b.lunch ? { s: b.s, e: b.e, kind: 'lunch' } : { s: +b.a.date, e: b.e, kind: 'appt', lead: b.a.lead }), ...callBlocks]
    .sort((x, y) => x.s - y.s);
  // Rest der freien Zeit (ab 30 Min.) als Mails & Nacharbeit
  const used = blocks.map((b) => [b.s, b.e]);
  for (const g of gaps) {
    let s = g.s;
    for (const [bs, be] of used.filter(([bs, be]) => be > g.s && bs < g.e).sort((x, y) => x[0] - y[0])) { if (bs - s >= 30 * 60000) blocks.push({ s, e: bs, kind: 'admin' }); s = Math.max(s, be); }
    if (g.e - s >= 30 * 60000) blocks.push({ s, e: g.e, kind: 'admin' });
  }
  blocks.sort((x, y) => x.s - y.s);
  return { blocks, need: calls, planned: callBlocks.reduce((n, b) => n + b.n, 0) };
}

// Wochenplan (Montag): Termine, Wiedervorlagen, fällige Nachfass-Anrufe und Angebote je Tag
function weekPlan(a, gaps, now = new Date()) {
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const days = [];
  for (let i = 0; i < 5; i++) { const d = new Date(mon); d.setDate(mon.getDate() + i); days.push({ date: d, appts: [], follows: [], nf: 0 }); }
  const idx = (dt) => days.findIndex((x) => sameDay(x.date, dt));
  for (const e of a.upcoming) { const i = idx(e.date); if (i >= 0) (e.kind === 'Termin' ? days[i].appts : days[i].follows).push(e); }
  for (const l of a.leads) {
    const s = nfState(l, gaps); if (!s) continue;
    const due = new Date(now.getFullYear(), now.getMonth(), now.getDate() + Math.max(0, s.dueIn));
    const i = idx(due); if (i >= 0) days[i].nf++;
  }
  return days;
}

/* ---------- Beitragserhöhung 2027 (Stand: 5.12.2026) ----------
 * Markt: PKV-Verband – zum 1.1.2027 steigen die Beiträge für rund 53 % der Privatversicherten, im Schnitt um 13,4 %.
 * Je Gesellschaft: nur Zahlen, die veröffentlicht sind. kind 'company' = Angabe der Gesellschaft für betroffene Versicherte,
 * 'market' = Makler-Auswertung (meist Neugeschäft, je Tarif sehr unterschiedlich), 'confirmed' = Anpassung bestätigt, ohne Prozentwert.
 * Quellen: buerger-geld.org (29.10.2026, Werte von hc consulting), pkv-beitragsbrief.de (28.10.2026), kvoptimal.de (2.12.2026).
 * In der Erweiterung unter „Kunden & Chancen → Beitragserhöhungs-Aktion“ änderbar, sobald die Schreiben der Kunden da sind. */
const INCREASE_MARKET = { share: 'gut die Hälfte', pct: 13.4 };
const INCREASE_2027 = {
  'Debeka': { kind: 'company', pct: '6,7 %', n: 6.7 },
  'Allianz': { kind: 'market', pct: 'rund 5 %', n: 4.92 },
  'AXA': { kind: 'market', pct: 'zwischen rund 6 und 11,7 %', n: 6 },
  'Gothaer': { kind: 'market', pct: 'zwischen rund 9 und 18 %', n: 9 },
  'Barmenia': { kind: 'market', pct: 'zwischen rund 4 und 7 %', n: 4 },
  'HanseMerkur': { kind: 'market', pct: 'rund 7,8 %', n: 7.81 },
  'uniVersa': { kind: 'market', pct: 'rund 6,6 %', n: 6.58 },
  'Inter': { kind: 'market', pct: 'rund 6,2 %', n: 6.24 },
  'LKH': { kind: 'market', pct: 'rund 5,1 %', n: 5.11 },
  'R+V': { kind: 'market', pct: 'rund 2,2 %', n: 2.19 },
  'Signal Iduna': { kind: 'confirmed' },
  'SDK': { kind: 'confirmed' },
  'DKV': { kind: 'later', when: '1. April 2027' },
};
function increaseFor(insurer, custom) {
  const t = String(insurer || '').toLowerCase();
  const all = { ...INCREASE_2027, ...(custom || {}) };
  const k = Object.keys(all).sort((a, b) => b.length - a.length).find((x) => t === x.toLowerCase() || t.includes(x.toLowerCase()));
  return k ? { name: k, ...all[k] } : null;
}
// Satz für die Mail: was über die Erhöhung der Gesellschaft bekannt ist – ohne etwas zu erfinden
function increaseSentence(l, custom) {
  const ins = l.insurer && !/^sonstige/i.test(l.insurer) ? l.insurer : '';
  const x = increaseFor(ins, custom);
  if (!ins) return 'Ob und wie stark Ihr Tarif betroffen ist, steht in dem Schreiben, das Ihre Gesellschaft gerade verschickt.';
  if (!x) return `Ob und wie stark Ihr Tarif bei der ${ins} betroffen ist, steht in dem Schreiben, das Ihre Gesellschaft gerade verschickt.`;
  if (x.kind === 'company') return `Die ${x.name} selbst hat für die betroffenen Versicherten eine Erhöhung von durchschnittlich ${x.pct} angekündigt. Je nach Tarif kann es bei Ihnen auch mehr sein.`;
  if (x.kind === 'market') return `Für die ${x.name} weisen Marktauswertungen für 2027 im Schnitt ${x.pct} aus. Je nach Tarif kann Ihre Erhöhung auch deutlich höher oder niedriger ausfallen.`;
  if (x.kind === 'confirmed') return `Die ${x.name} hat eine Beitragsanpassung zum 1. Januar 2027 bestätigt; die Schreiben gehen in diesen Wochen an die Versicherten.`;
  if (x.kind === 'later') return `Bei der ${x.name} ist die nächste Anpassung voraussichtlich zum ${x.when} angekündigt. Jetzt ist also noch Zeit, in Ruhe gegenzusteuern.`;
  if (x.kind === 'custom') return `Die ${x.name} erhöht zum 1. Januar 2027 im Schnitt um ${x.pct}.`;
  return '';
}
// Beispielrechnung: Mehrkosten pro Jahr bei bekanntem Beitrag (vorsichtig: bei Spannen der untere Wert)
function increaseCost(l, custom) {
  if (!l.premium) return '';
  const x = increaseFor(l.insurer, custom);
  const pct = x && x.n ? x.n : INCREASE_MARKET.pct;
  const year = Math.round((l.premium * pct) / 100 * 12 / 10) * 10;
  if (year < 60) return '';
  const what = x && x.n ? `schon ${pct.toLocaleString('de-DE')} %` : `die durchschnittliche Erhöhung von ${pct.toLocaleString('de-DE')} %`;
  return `Zur Einordnung: Bei Ihrem Beitrag von rund ${Math.round(l.premium).toLocaleString('de-DE')} € im Monat bedeutet ${what} etwa ${year.toLocaleString('de-DE')} € mehr im Jahr, und das Jahr für Jahr.`;
}
function increaseDraft(l, sender, custom) {
  const ins = l.insurer && !/^sonstige/i.test(l.insurer) ? l.insurer : '';
  return {
    subject: `${ins ? ins + ': ' : ''}Ihr PKV-Beitrag steigt zum Januar erneut: Tarifoptimierung nach § 204 VVG`,
    body: `${salutation(l.name)},

Sie hatten sich bei uns gemeldet, weil Ihnen Ihr Beitrag zur privaten Krankenversicherung zu hoch ist. Leider kommt jetzt die nächste Runde: Nach Angaben des PKV-Verbands steigen die Beiträge zum 1. Januar 2027 für ${INCREASE_MARKET.share} aller Privatversicherten, im Schnitt um ${INCREASE_MARKET.pct.toLocaleString('de-DE')} %.

${increaseSentence(l, custom)}${increaseCost(l, custom) ? '\n\n' + increaseCost(l, custom) : ''}

Die gute Nachricht: Sie müssen die Erhöhung nicht einfach hinnehmen. Unsere Lösung ist die Tarifoptimierung nach § 204 VVG:
• Sie wechseln in einen günstigeren Tarif bei Ihrer bisherigen Gesellschaft, ganz ohne Kündigung.
• Ihre Alterungsrückstellungen bleiben vollständig erhalten.
• Für gleichwertige Leistungen ist keine neue Gesundheitsprüfung nötig.

Wir prüfen unverbindlich für Sie, wie Sie die Erhöhung mit einer Tarifoptimierung nach § 204 VVG vermeiden oder deutlich abfedern können.

Am einfachsten schicken Sie mir das Erhöhungsschreiben als Foto oder PDF, sobald es da ist. Oder wir telefonieren kurz, 10 Minuten reichen für eine erste Einschätzung. Wann passt es Ihnen?

Viele Grüße
${sender}`,
  };
}
function winbackDraft(l, sender) {
  return {
    subject: 'Kurze Nachfrage zu Ihrer privaten Krankenversicherung',
    body: `${salutation(l.name)},

wir hatten vor einiger Zeit wegen Ihres PKV-Beitrags Kontakt. Damals hat es nicht gepasst, und das ist völlig in Ordnung.

Ich melde mich trotzdem noch einmal, weil zum 1. Januar 2027 viele Gesellschaften die Beiträge erneut erhöhen. Nach Angaben des PKV-Verbands ist ${INCREASE_MARKET.share} aller Privatversicherten betroffen, im Schnitt mit ${INCREASE_MARKET.pct.toLocaleString('de-DE')} %. ${increaseSentence(l)}

Mit einer Tarifoptimierung nach § 204 VVG lässt sich das oft abfedern: Sie wechseln bei Ihrer Gesellschaft in einen günstigeren Tarif, behalten Ihre Alterungsrückstellungen und brauchen für gleichwertige Leistungen keine neue Gesundheitsprüfung. Falls das Thema für Sie wieder interessant ist: Ein kurzer Blick auf Ihren aktuellen Tarif ist unverbindlich und dauert nur ein paar Minuten. Antworten Sie mir einfach mit einer Uhrzeit, zu der ich Sie gut erreiche.

Viele Grüße
${sender}`,
  };
}

if (typeof module !== 'undefined') module.exports = { increaseFor, increaseSentence, increaseCost, increaseDraft, winbackDraft, INCREASE_2027, nfState, isPaused, winbackLeads, statusDays, offerReminders, leadValue, commissionByMonth, savingsCalc, dayPlan, weekPlan, parseGaps };
