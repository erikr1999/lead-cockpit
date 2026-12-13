/* Lead-Update 1.7 – Design 2027 und neue Helfer:
 * „⋯ Mehr“-Menü je Zeile, Tagesbericht in drei Bereichen, Kompakt/Komfort,
 * eigene Vorlagen (anlegen, löschen, Kategorien, Favoriten), Aktion 2027 der Reihe nach, Terminbestätigung. */

/* ---------- Kompakt / Komfort ---------- */
function applyDensity() {
  if (settings.density === 'compact') document.documentElement.dataset.density = 'compact';
  else delete document.documentElement.dataset.density;
}

/* ---------- „⋯ Mehr“: pro Zeile nur „Anrufen“ und die eigentliche Aufgabe sichtbar ---------- */
const MORE_LABEL = [
  ['[data-guide]', '📋 Gesprächsleitfaden'], ['[data-act-lead]', '⚡ Schnell-Aktion im CRM'], ['a[href^="https://wa.me"]', '💬 WhatsApp schreiben'],
  ['[data-draft]', '✉️ E-Mail-Entwurf'], ['[data-book]', '🔗 Buchungslink'], ['a[href*="calendar.google.com"]', '📅 In Google Kalender'],
  ['a[href*="/leads/"]', '↗ Im CRM öffnen'], ['[data-confirm]', '✅ Terminbestätigung'],
];
const isGeneric = (el) => MORE_LABEL.some(([sel]) => el.matches(sel));
function compactActions(root) {
  (root || document).querySelectorAll('.row-actions:not([data-compact]), td.actions:not([data-compact])').forEach((box) => {
    if (box.closest('dialog') || box.classList.contains('guide-actions')) return;
    box.dataset.compact = '1';
    const kids = [...box.children].filter((c) => !c.classList.contains('more'));
    const generic = kids.filter((c) => isGeneric(c) && !c.matches('a[href^="tel:"]'));
    if (generic.length < 2) return;
    const wrap = document.createElement('div'); wrap.className = 'more';
    wrap.innerHTML = '<button type="button" class="chip more-btn" title="Weitere Aktionen" aria-haspopup="true" aria-expanded="false">⋯</button><div class="more-menu" role="menu" hidden></div>';
    const menu = wrap.querySelector('.more-menu');
    for (const g of generic) {
      const lab = (MORE_LABEL.find(([sel]) => g.matches(sel)) || [])[1];
      if (lab && (g.classList.contains('icon') || !g.textContent.trim() || /^[^\wäöüÄÖÜ]{1,3}$/.test(g.textContent.trim()))) g.textContent = lab;
      else if (lab && g.matches('[data-draft], a[href*="/leads/"], [data-book], [data-confirm]')) g.textContent = lab;
      g.classList.remove('icon'); g.setAttribute('role', 'menuitem');
      menu.appendChild(g);
    }
    box.appendChild(wrap);
  });
}
function closeMenus(except) { document.querySelectorAll('.more-menu:not([hidden])').forEach((m) => { if (m !== except) { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); } }); }
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.more-btn');
  if (btn) { const m = btn.nextElementSibling; closeMenus(m); m.hidden = !m.hidden; btn.setAttribute('aria-expanded', String(!m.hidden)); return; }
  const inMenu = e.target.closest('.more-menu');
  if (inMenu && !e.target.closest('[data-book], .book-menu')) setTimeout(() => closeMenus(), 50);
  if (!inMenu) closeMenus();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
// nach jedem Neuzeichnen automatisch anwenden
let compactQueued = false;
new MutationObserver(() => { if (compactQueued) return; compactQueued = true; queueMicrotask(() => { compactQueued = false; compactActions(document.querySelector('main')); }); })
  .observe(document.documentElement, { childList: true, subtree: true });

/* ---------- Tagesbericht: „Jetzt anrufen“, „Heute fällig“, „Überblick“ ---------- */
const ZONE_NOW = /Heute zuerst|Hot Leads|Heute wieder anrufen/;
const ZONE_DUE = /^📅 Termine|Wiedervorlagen aus dem CRM|Angebote nachhaken|Heute E-Mail schicken/;
function groupToday(view) {
  if (!view) return;
  const cards = [];
  const take = (el) => { if (el.classList.contains('grid')) el.querySelectorAll(':scope > .col > *').forEach((c) => cards.push(c)); else cards.push(el); };
  [...view.children].forEach(take);
  const now = [], due = [], over = [], top = [];
  for (const c of cards) {
    const h = (c.querySelector('h2')?.textContent || '').trim();
    if (c.classList.contains('evening') || c.classList.contains('kpis')) top.push(c);
    else if (ZONE_NOW.test(h)) now.push(c);
    else if (ZONE_DUE.test(h)) due.push(c);
    else over.push(c);
  }
  const fuOverdue = (view.querySelectorAll('.date-pill.red').length);
  const open = pref.get('overOpen', false);
  view.innerHTML = '';
  top.forEach((c) => view.appendChild(c));
  const zones = document.createElement('div'); zones.className = 'zones';
  zones.innerHTML = `<div class="zone" data-zone="now"><div class="zone-label">📞 Jetzt anrufen</div></div><div class="zone" data-zone="due"><div class="zone-label">🗓️ Heute fällig${fuOverdue ? ` · <span class="red-text">${fuOverdue} überfällig</span>` : ''}</div></div>`;
  now.forEach((c) => zones.children[0].appendChild(c));
  due.forEach((c) => zones.children[1].appendChild(c));
  if (!due.length) zones.children[1].insertAdjacentHTML('beforeend', '<section class="card"><p class="empty">Heute ist nichts fällig. 🎉</p></section>');
  view.appendChild(zones);
  const det = document.createElement('details'); det.className = 'zone-over'; det.open = open;
  const names = over.map((c) => (c.querySelector('h2')?.textContent || '').replace(/\s*\d+$/, '').replace(/^[^\wÄÖÜäöü]+/u, '').trim()).filter(Boolean).slice(0, 5);
  det.innerHTML = `<summary><span>📊 Überblick &amp; Aufräumen</span><span class="sum-hint">${esc(names.join(' · '))}${over.length > 5 ? ' …' : ''}</span></summary><div class="over-grid"></div>`;
  over.forEach((c) => det.querySelector('.over-grid').appendChild(c));
  det.addEventListener('toggle', () => pref.set('overOpen', det.open));
  view.appendChild(det);
}

/* ---------- 4: Terminbestätigung ---------- */
function terminText(l) {
  const d = l && l.nextAppt ? new Date(l.nextAppt) : null;
  if (!d || isNaN(d) || d < Date.now() - 864e5) return 'wie besprochen';
  return `am ${d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })} um ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
}
function confirmDraft(l, sender, termin) {
  return { subject: 'Bestätigung unseres Termins', body: `${salutation(l.name)},\n\nvielen Dank für das nette Gespräch! Hiermit bestätige ich unseren Termin ${termin || terminText(l)}.\n\nDamit wir die Zeit gut nutzen, legen Sie sich gern Ihre letzte Beitragsmitteilung bzw. das Erhöhungsschreiben Ihrer Versicherung bereit.\n\nFalls etwas dazwischenkommt, geben Sie mir einfach kurz Bescheid.\n\nViele Grüße\n${sender}` };
}
const confirmBtn = (l, force) => (l && (l.email || waNumber(l.phone)) && (force || l.nextAppt || /^Termin( vereinbart)?$|Beratungstermin/.test(l.status)))
  ? `<button type="button" class="chip" data-confirm="${esc(l.key)}" title="Fertige Terminbestätigung per E-Mail oder WhatsApp">✅ Bestätigung</button>` : '';
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-confirm]'); if (!b) return;
  const l = leadByKey(b.dataset.confirm); if (!l) return;
  if (l.email) openDraft(l.key, tplOr('confirm', confirmDraft), 'confirm');
  else { const t = fillTpl(TPL.wa.confirm || WA_DEFAULT.confirm, l, senderName() || settings.firstName); window.open(`https://wa.me/${waNumber(l.phone)}?text=${encodeURIComponent(t)}`, '_blank', 'noopener'); }
});

/* ---------- 1 + 2: eigene Vorlagen ---------- */
const TPL_CATS = ['Erstkontakt', 'Nachfassen', 'Termin', 'Angebot & Abschluss', 'Aktion 2027', 'Sonstiges'];
const WA_KEYS = [['unreached', 'Nicht erreicht / Neu'], ['Mandat versendet', 'Mandat versendet'], ['Angebot erhalten', 'Angebot erhalten'], ['Termin No Show', 'Termin No Show'], ['Termin', 'Termin'], ['confirm', 'Terminbestätigung']];
const PLACEHOLDERS = [['{anrede}', 'Anrede'], ['{name}', 'Name'], ['{gesellschaft}', 'Gesellschaft'], ['{beitrag}', 'Beitrag'], ['{termin}', 'Termin'], ['{buchungslink}', 'Buchungslink'], ['{erhoehung}', 'Erhöhung 2027'], ['{mehrkosten}', 'Mehrkosten'], ['{anrufe}', 'Anrufe'], ['{absender}', 'Absender']];
let TSEL = null; // ausgewählte Vorlage: 'e:<key>' | 'w:<key>' | 'c:<id>'
const tplCustom = () => (TPL.custom ||= []);
const tplFav = () => (TPL.fav ||= {});
function tplItems() {
  const out = [];
  for (const c of tplCustom()) out.push({ id: 'c:' + c.id, name: c.name || 'Ohne Namen', cat: c.cat || 'Sonstiges', kind: c.kind || 'email', custom: true });
  for (const [k, t] of TPL_KEYS) out.push({ id: 'e:' + k, name: t, cat: 'Standard · E-Mail', kind: 'email', edited: !!TPL.email[k] });
  for (const [k, t] of WA_KEYS) out.push({ id: 'w:' + k, name: t, cat: 'Standard · WhatsApp', kind: 'wa', edited: !!TPL.wa[k] });
  return out;
}
function tplGet(id) {
  const [t, k] = [id.slice(0, 1), id.slice(2)];
  if (t === 'c') { const c = tplCustom().find((x) => x.id === k); return c ? { ...c } : null; }
  if (t === 'e') { const d = defaultTpl('email', k); const own = TPL.email[k]; return { name: (TPL_KEYS.find((x) => x[0] === k) || [])[1], kind: 'email', s: own ? own.s : d.s, b: own ? own.b : d.b, builtin: true, edited: !!own }; }
  const own = TPL.wa[k]; return { name: (WA_KEYS.find((x) => x[0] === k) || [])[1], kind: 'wa', b: own || defaultTpl('wa', k), builtin: true, edited: !!own };
}
function tplRenderSide() {
  const items = tplItems(), fav = tplFav();
  const groups = [['⭐ Favoriten', items.filter((i) => fav[i.id])]];
  for (const c of TPL_CATS) { const g = items.filter((i) => i.custom && i.cat === c); if (g.length) groups.push([c, g]); }
  const other = items.filter((i) => i.custom && !TPL_CATS.includes(i.cat)); if (other.length) groups.push(['Weitere', other]);
  groups.push(['Standard · E-Mail', items.filter((i) => i.id.startsWith('e:'))], ['Standard · WhatsApp', items.filter((i) => i.id.startsWith('w:'))]);
  $('#tpl-side').innerHTML = groups.filter(([, g]) => g.length).map(([c, g]) => `<div class="tpl-cat">${esc(c)}</div>${g.map((i) => `<button type="button" class="tpl-item ${i.id === TSEL ? 'active' : ''}" data-tpl-id="${esc(i.id)}"><span>${i.kind === 'wa' ? '💬' : '✉️'}</span><span>${esc(i.name)}${i.edited ? ' <span class="kind">angepasst</span>' : ''}</span>${fav[i.id] ? '<span class="fav">⭐</span>' : ''}</button>`).join('')}`).join('');
}
function tplPreviewLead() { const k = $('#tpl-lead')?.value; return (k && leadByKey(k)) || (A && (A.prio[0]?.lead || A.leads[0])) || { name: 'Herr Max Mustermann', status: 'Neu', insurer: 'AXA', premium: 650, attempts: 2, key: 'x' }; }
function tplPreview() {
  const l = tplPreviewLead(), s = senderName() || '[Dein Name]';
  const kind = $('#tpl-kind').value;
  const sub = kind === 'email' ? fillTpl($('#tpl-subject').value, l, s) : '';
  $('#tpl-preview').innerHTML = `${sub ? `<b>${esc(sub)}</b>` : ''}${esc(fillTpl($('#tpl-body').value, l, s))}`;
}
function tplSelect(id) {
  TSEL = id; const t = tplGet(id); if (!t) return;
  $('#tpl-name').value = t.name || ''; $('#tpl-name').disabled = !!t.builtin;
  $('#tpl-cat').value = t.cat || 'Sonstiges'; $('#tpl-cat').disabled = !!t.builtin;
  $('#tpl-kind').value = t.kind || 'email'; $('#tpl-kind').disabled = !!t.builtin;
  $('#tpl-subject-wrap').hidden = t.kind === 'wa';
  $('#tpl-subject').value = t.s || ''; $('#tpl-body').value = t.b || '';
  $('#tpl-del').textContent = t.builtin ? '↺ Auf Standard zurücksetzen' : '🗑 Löschen'; $('#tpl-del').disabled = !!t.builtin && !t.edited;
  $('#tpl-fav').textContent = tplFav()[id] ? '⭐ Favorit' : '☆ Als Favorit';
  $('#tpl-state').textContent = t.builtin ? (t.edited ? 'Standardvorlage · von dir angepasst' : 'Standardvorlage') : 'Eigene Vorlage';
  tplRenderSide(); tplPreview();
}
function openTemplates(select) {
  $('#tpl-cat').innerHTML = TPL_CATS.map((c) => `<option>${esc(c)}</option>`).join('');
  $('#tpl-ph').innerHTML = PLACEHOLDERS.map(([p, t]) => `<button type="button" data-ph="${p}" title="${p} einfügen">+ ${t}</button>`).join('');
  const leads = A ? [...A.prio.map((p) => p.lead), ...A.leads].filter((l, i, arr) => arr.indexOf(l) === i).slice(0, 40) : [];
  $('#tpl-lead').innerHTML = leads.map((l) => `<option value="${esc(l.key)}">Vorschau mit: ${esc(l.name)} (${esc(l.status)})</option>`).join('') || '<option value="">Vorschau mit Beispielkunde</option>';
  $('#tpl-obj').value = (TPL.objections || OBJECTIONS).map(([o, a]) => `${o} | ${a}`).join('\n');
  tplSelect(select || TSEL || (tplCustom()[0] ? 'c:' + tplCustom()[0].id : 'e:unreached'));
  if (!$('#tpl-dlg').open) $('#tpl-dlg').showModal();
}
async function tplSave(silent) {
  const id = TSEL; if (!id) return;
  const [t, k] = [id.slice(0, 1), id.slice(2)];
  if (t === 'c') {
    const c = tplCustom().find((x) => x.id === k); if (!c) return;
    Object.assign(c, { name: $('#tpl-name').value.trim() || 'Ohne Namen', cat: $('#tpl-cat').value, kind: $('#tpl-kind').value, s: $('#tpl-subject').value, b: $('#tpl-body').value, ts: Date.now() });
  } else if (t === 'e') TPL.email[k] = { s: $('#tpl-subject').value, b: $('#tpl-body').value };
  else TPL.wa[k] = $('#tpl-body').value;
  const obj = $('#tpl-obj').value.split('\n').map((x) => x.split('|').map((y) => y.trim())).filter((x) => x[0] && x[1]);
  TPL.objections = obj.length ? obj : null;
  await store.set('templates', TPL); tplSelect(id); if (!silent) toast('Vorlage gespeichert');
}
document.addEventListener('click', async (e) => {
  let b;
  if ((b = e.target.closest('[data-tpl-id]'))) tplSelect(b.dataset.tplId);
  else if ((b = e.target.closest('[data-ph]'))) {
    const ta = document.activeElement === $('#tpl-subject') ? $('#tpl-subject') : $('#tpl-body');
    const p = b.dataset.ph, st = ta.selectionStart ?? ta.value.length, en = ta.selectionEnd ?? st;
    ta.value = ta.value.slice(0, st) + p + ta.value.slice(en); ta.focus(); ta.setSelectionRange(st + p.length, st + p.length); tplPreview();
  }
  else if (e.target.closest('#tpl-new')) {
    const id = Math.random().toString(36).slice(2, 10);
    tplCustom().unshift({ id, name: 'Neue Vorlage', cat: 'Nachfassen', kind: 'email', s: 'Ihre Anfrage zur privaten Krankenversicherung', b: '{anrede},\n\n\n\nViele Grüße\n{absender}', ts: Date.now() });
    await store.set('templates', TPL); tplSelect('c:' + id); $('#tpl-name').select();
  }
  else if (e.target.closest('#tpl-dup')) {
    const t = tplGet(TSEL); if (!t) return;
    const id = Math.random().toString(36).slice(2, 10);
    tplCustom().unshift({ id, name: (t.name || 'Vorlage') + ' (Kopie)', cat: t.cat || 'Sonstiges', kind: $('#tpl-kind').value, s: $('#tpl-subject').value, b: $('#tpl-body').value, ts: Date.now() });
    await store.set('templates', TPL); tplSelect('c:' + id); toast('Kopie angelegt – jetzt anpassen');
  }
  else if (e.target.closest('#tpl-del')) {
    const id = TSEL; const [t, k] = [id.slice(0, 1), id.slice(2)];
    if (t === 'c') {
      const c = tplCustom().find((x) => x.id === k);
      if (!confirm(`Vorlage „${c ? c.name : ''}“ wirklich löschen?`)) return;
      TPL.custom = tplCustom().filter((x) => x.id !== k); delete tplFav()[id];
      await store.set('templates', TPL); TSEL = null; tplSelect(tplCustom()[0] ? 'c:' + tplCustom()[0].id : 'e:unreached'); toast('Vorlage gelöscht');
    } else { if (t === 'e') delete TPL.email[k]; else delete TPL.wa[k]; await store.set('templates', TPL); tplSelect(id); toast('Standardtext wiederhergestellt'); }
  }
  else if (e.target.closest('#tpl-fav')) { await tplSave(true); const f = tplFav(); if (f[TSEL]) delete f[TSEL]; else f[TSEL] = Date.now(); await store.set('templates', TPL); tplSelect(TSEL); }
  else if (e.target.closest('#tpl-save')) tplSave();
  else if (e.target.closest('#tpl-export')) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ leadUpdateTemplates: 2, ...TPL }, null, 2)], { type: 'application/json' }));
    a.download = 'Lead-Update-Vorlagen.json'; document.body.appendChild(a); a.click(); a.remove();
  }
  else if (e.target.closest('#tpl-import')) $('#tpl-file').click();
});
['#tpl-subject', '#tpl-body'].forEach((s) => document.querySelector(s)?.addEventListener('input', tplPreview));
document.querySelector('#tpl-lead')?.addEventListener('change', tplPreview);
document.querySelector('#tpl-kind')?.addEventListener('change', () => { $('#tpl-subject-wrap').hidden = $('#tpl-kind').value === 'wa'; tplPreview(); });
document.querySelector('#tpl-file')?.addEventListener('change', async (e) => {
  try {
    const j = JSON.parse(await e.target.files[0].text());
    if (!j.leadUpdateTemplates) throw new Error('Keine Lead-Update-Vorlagen-Datei');
    // eigene Vorlagen dazunehmen (gleiche ID = ersetzen), Standardtexte übernehmen
    const mine = tplCustom(), byId = Object.fromEntries(mine.map((c) => [c.id, c]));
    for (const c of j.custom || []) byId[c.id] = c;
    TPL = { email: { ...TPL.email, ...(j.email || {}) }, wa: { ...TPL.wa, ...(j.wa || {}) }, objections: j.objections || TPL.objections || null, custom: Object.values(byId), fav: { ...(TPL.fav || {}), ...(j.fav || {}) } };
    await store.set('templates', TPL); openTemplates(); toast('Vorlagen übernommen');
  } catch (err) { toast('Import fehlgeschlagen: ' + (err.message || err)); }
  e.target.value = '';
});

/* Vorlage im Entwurf wählen (E-Mail) und WhatsApp aus Vorlage */
let DCTX = null;
function draftContext(l, custom, kind) {
  DCTX = { key: l.key, kind };
  const fav = tplFav();
  const emails = tplCustom().filter((c) => (c.kind || 'email') === 'email');
  const favs = [...emails.filter((c) => fav['c:' + c.id]).map((c) => ['c:' + c.id, '⭐ ' + c.name]), ...TPL_KEYS.filter(([k]) => fav['e:' + k]).map(([k, t]) => ['e:' + k, '⭐ ' + t])];
  const byCat = TPL_CATS.map((cat) => [cat, emails.filter((c) => (c.cat || 'Sonstiges') === cat)]).filter(([, g]) => g.length);
  const sel = $('#draft-tpl');
  if (sel) sel.innerHTML = `<option value="">Vorlage wählen …</option>${favs.length ? `<optgroup label="Favoriten">${favs.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</optgroup>` : ''}${byCat.map(([cat, g]) => `<optgroup label="${esc(cat)}">${g.map((c) => `<option value="c:${esc(c.id)}">${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}<optgroup label="Standard">${TPL_KEYS.map(([k, t]) => `<option value="e:${esc(k)}">${esc(t)}</option>`).join('')}</optgroup>`;
  const wa = $('#draft-wa'), n = waNumber(l.phone);
  if (wa) {
    const was = tplCustom().filter((c) => c.kind === 'wa');
    wa.hidden = !n;
    $('#draft-wa-sel').hidden = !n;
    $('#draft-wa-sel').innerHTML = `${was.map((c) => `<option value="c:${esc(c.id)}">${fav['c:' + c.id] ? '⭐ ' : ''}${esc(c.name)}</option>`).join('')}${WA_KEYS.map(([k, t]) => `<option value="w:${esc(k)}" ${k === (kind === 'confirm' ? 'confirm' : tplKey(l.status)) ? 'selected' : ''}>${esc(t)}</option>`).join('')}`;
    updDraftWa();
  }
  const seq = $('#draft-seq'); if (seq) seq.hidden = !SEQ;
  if (SEQ) renderSeq();
}
function updDraftWa() {
  const l = DCTX && leadByKey(DCTX.key); const wa = $('#draft-wa'); if (!l || !wa || wa.hidden) return;
  const t = tplGet($('#draft-wa-sel').value); if (!t) return;
  wa.href = `https://wa.me/${waNumber(l.phone)}?text=${encodeURIComponent(fillTpl(t.b, l, senderName() || settings.firstName))}`;
}
document.querySelector('#draft-wa-sel')?.addEventListener('change', updDraftWa);
document.querySelector('#draft-tpl')?.addEventListener('change', (e) => {
  const l = DCTX && leadByKey(DCTX.key); if (!l || !e.target.value) return;
  const t = tplGet(e.target.value); if (!t) return;
  const s = senderName() || '[Dein Name]';
  let d = { subject: fillTpl(t.s || '', l, s), body: fillTpl(t.b || '', l, s) };
  // in der Aktion 2027 und bei Rückhol-Mails steht der Buchungslink immer drin, auch bei eigener Vorlage
  if (DCTX.kind === 'inc' || DCTX.kind === 'winback') d = withCalLink(d);
  $('#draft-subject').value = d.subject; $('#draft-body').value = d.body;
  $('#draft-subject').dispatchEvent(new Event('input'));
});

/* ---------- 3: Aktion 2027 der Reihe nach ---------- */
let SEQ = null; // { keys, i }
function seqList() {
  const ins = pref.get('incIns', ''), scope = pref.get('incScope2', 'all');
  const week = Date.now() - 14 * 864e5;
  return incCandidates(A, ins, scope).filter((l) => !(MAILED['inc|' + l.key] > week)).map((l) => l.key);
}
function renderSeq() {
  const bar = $('#draft-seq'); if (!bar || !SEQ) return;
  const done = SEQ.keys.filter((k) => MAILED['inc|' + k] > Date.now() - 14 * 864e5).length;
  bar.innerHTML = `<span>📈 Aktion 2027: ${SEQ.i + 1} von ${SEQ.keys.length}</span><span class="bar"><span class="bar-fill green" style="width:${Math.max(3, Math.round((done / SEQ.keys.length) * 100))}%"></span></span><span class="muted small">${done} angeschrieben</span><button type="button" class="btn small" data-seq-skip>Überspringen</button><button type="button" class="btn small primary" data-seq-next>Weiter →</button>`;
}
function seqOpen() {
  if (!SEQ) return;
  if (SEQ.i >= SEQ.keys.length) { const n = SEQ.keys.length; SEQ = null; if ($('#draft').open) $('#draft').close(); renderChances(A); toast(`🎉 Fertig – alle ${n} Mails der Aktion durchgearbeitet`); return; }
  const k = SEQ.keys[SEQ.i];
  openDraft(k, incTpl, 'inc');
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-inc-seq]')) { const keys = seqList(); if (!keys.length) { toast('Alle in dieser Auswahl sind schon angeschrieben.'); return; } SEQ = { keys, i: 0 }; seqOpen(); }
  else if (e.target.closest('[data-seq-next]') || e.target.closest('[data-seq-skip]')) { if (!SEQ) return; SEQ.i++; seqOpen(); }
  else if (SEQ && (e.target.closest('#draft-mail') || e.target.closest('#draft-copy'))) { MAILED['inc|' + SEQ.keys[SEQ.i]] = Date.now(); store.set('mailed', MAILED); setTimeout(renderSeq, 50); }
});
document.querySelector('#draft')?.addEventListener('close', () => { if (SEQ && !document.querySelector('#draft').open) setTimeout(() => { if (SEQ && !$('#draft').open) { SEQ = null; renderChances(A); } }, 0); });
document.addEventListener('click', (e) => { if (e.target.closest('#draft-tpl-edit')) openTemplates(); });

/* Versionsnummer in den Einstellungen anzeigen (damit man sieht, ob die neue Version geladen ist) */
try { const v = chrome?.runtime?.getManifest?.().version; if (v && document.querySelector('#app-version')) document.querySelector('#app-version').textContent = 'Version ' + v; } catch (e) {}
