/*
 * Lern-Dashboard: Ansichten und Bedienung. Speichern übernimmt speicher.js.
 *   einstellungen/{config,blocker,termine,noten} · module/{id} (Themen als Objekt im Modul)
 *   eintraege/{id} · aufgaben/{id} · wochen/{Montag JJJJ-MM-TT} · verlauf/{Tag JJJJ-MM-TT}
 */
{
  'use strict';
  const $ = id => document.getElementById(id);
  const C = Core;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = { einstellungen: {}, module: {}, eintraege: {}, aufgaben: {}, wochen: {}, verlauf: {} };
  const SAMMLUNGEN = Object.keys(S);
  const VIEWS = [['heute', 'Heute'], ['woche', 'Woche'], ['tagebuch', 'Tagebuch'], ['noten', 'Noten']];
  const ANSICHTEN = ['heute', 'woche', 'tagebuch', 'noten', 'modul'];
  const SITZT = ['Noch nicht', 'Teilweise', 'Sitzt'];
  let D = null, bereit = false;
  let view = 'heute', modulAuf = null, mon = null, held = '', filter = '', suche = '', tagebuchTage = 30, sicher = null;
  const leeresF = () => ({ id: null, datum: null, modul: '', minuten: 0, themen: [], was: '', sitzt: null, stand: '', schwer: '', notiz: '' });
  let F = leeresF();

  // ------------------------------------------------------------ Hilfen
  const heute = () => C.heute(D);
  const hIso = () => C.iso(heute());
  const plus = (iso, n) => C.iso(C.addDays(C.parseDate(iso), n));
  const de = iso => iso ? C.fmt(C.parseDate(iso)) : '';
  const dauer = m => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return !h ? r + ' min' : h + ' h' + (r ? ' ' + r + ' min' : ''); };
  const tage = n => n === 0 ? 'heute' : n === 1 ? '1 Tag' : n + ' Tage';
  const inTagen = n => n === 0 ? 'heute' : n === 1 ? 'morgen' : 'in ' + n + ' Tagen';
  const liste = o => Object.keys(o).map(id => ({ ...o[id], id }));
  const mod = id => C.module(D).find(m => m.id === id);
  const kurz = id => mod(id)?.kurz || 'Allgemein';
  const neuId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const minuten = (f = () => true) => liste(S.eintraege).filter(f).reduce((s, e) => s + (+e.minuten || 0), 0);
  const inWoche = (e, m) => e.datum >= C.iso(m) && e.datum <= C.iso(C.addDays(m, 6));
  let toastT;
  const toast = t => { $('toast').textContent = t; $('toast').classList.add('an'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('an'), 3200); };

  // HTML setzen, ohne ein Feld zu zerstören, in dem gerade getippt wird
  const offen = new Map();
  function setze(el, html) {
    const a = document.activeElement;
    if (a && el.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox') { offen.set(el, html); return; }
    offen.delete(el);
    if (el._html === html) return;
    const id = a && el.contains(a) ? a.id : '';
    el.innerHTML = el._html = html;
    if (id) $(id)?.focus({ preventScroll: true });
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (offen.size) zeichne(); }));

  // ------------------------------------------------------------ Speichern
  const schreibe = (pfad, art, daten) => Speicher.schreibe(pfad, art, daten).catch(e => { toast('Nicht gespeichert. Der Speicher auf diesem Gerät ist voll oder gesperrt.'); throw e; });
  const still = p => p.catch(() => zeichne());
  function statusZeigen(s) {
    const n = s.offen === 1 ? '1 Änderung' : s.offen + ' Änderungen';
    $('status').textContent = s.fehler ? s.fehler + (s.offen ? ` ${n} auf diesem Gerät, wird später gesendet.` : '') : s.offen ? 'Speichert …' : s.zeit ? 'Gespeichert, Stand ' + s.zeit.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : 'Lädt …';
    banner(s.schlimm ? s.fehler : '');
    if (!bereit && s.fehler) $('laden').textContent = s.fehler;
  }

  // ------------------------------------------------------------ Daten für die Rechenlogik aufbereiten
  const kopie = o => JSON.parse(JSON.stringify(o ?? {}));
  function daten() {
    const e = S.einstellungen, wochen = {};
    for (const k in S.wochen) wochen[de(k)] = kopie(S.wochen[k]);
    const module = liste(kopie(S.module)).sort((a, b) => a.ord - b.ord);
    for (const m of module) m.themen = liste(m.themen || {}).filter(t => !t.weg).sort((a, b) => a.ord - b.ord);
    return C.norm({ config: kopie(e.config), blocker: kopie(e.blocker), termine: kopie(e.termine), noten: e.noten ? kopie(e.noten) : undefined, module: { module }, plan: { wochen } });
  }

  // ------------------------------------------------------------ Wirkung eines Eintrags auf ein Thema
  function wirkung(t, m, datum, sitzt) {
    if (t.stand_am && t.stand_am > datum) return null; // älterer Nachtrag ändert neueren Stand nicht
    let status = t.status || 'nicht_begonnen', wdh = t.wdh || '';
    if (sitzt === 2) {
      const fertig = status === 'wiederholt' || (status === 'gelernt' && t.stand_am && t.stand_am < datum);
      status = fertig ? 'wiederholt' : 'gelernt'; wdh = fertig ? '' : plus(datum, 7);
    } else if (sitzt === 1) { if (status === 'nicht_begonnen') status = 'in_arbeit'; wdh = plus(datum, 3); }
    else if (sitzt === 0) { status = 'in_arbeit'; wdh = plus(datum, 2); }
    else if (status === 'nicht_begonnen') status = 'in_arbeit';
    const k = C.klausurDatum(m), letzter = k && C.iso(C.addDays(k, -1));
    if (wdh && letzter && wdh > letzter) wdh = letzter > datum ? letzter : '';
    return { status, wdh, stand_am: datum };
  }
  const vorherVon = t => ({ status: t.status || 'nicht_begonnen', wdh: t.wdh || '', stand_am: t.stand_am || '', letzter: t.letzter || '' });
  // Themenstand vor dem Eintrag; nur wenn dieser Eintrag der letzte war, der das Thema geändert hat
  function zurueck(e) {
    const p = {}, th = S.module[e?.modul]?.themen || {};
    for (const id in e?.vorher || {}) if (th[id]?.letzter === e.id) p[id] = { ...e.vorher[id] };
    return p;
  }
  // Themen speichern und sofort lokal übernehmen, damit der Verlauf mit dem neuen Stand rechnet
  async function themenSpeichern(mid, patch) {
    await schreibe('module/' + mid, 'update', { themen: patch });
    const m = kopie(S.module[mid]); m.themen ||= {};
    for (const t in patch) m.themen[t] = { ...m.themen[t], ...patch[t] };
    S.module[mid] = m;
  }
  async function verlaufMerken() {
    const ist = {}; D = daten();
    for (const m of C.module(D)) ist[m.id] = Math.round(C.istProzent(D, m.themen) * 10) / 10;
    const alt = S.verlauf[hIso()];
    if (JSON.stringify(alt?.ist) !== JSON.stringify(ist)) await schreibe('verlauf/' + hIso(), 'set', { ist });
  }

  async function eintragSpeichern() {
    const f = F, datum = f.datum || hIso(), m = mod(f.modul), was = $('f-was').value.trim();
    const stand = $('f-stand').value.trim(), notiz = $('f-notiz').value.trim(), frei = (S.eintraege[f.id]?.schwer || []).slice();
    // Ein Punkt pro Zeile; unveränderte Punkte behalten beim Bearbeiten ihren Haken
    const schwer = $('f-schwer').value.split('\n').map(z => z.replace(/^\s*[-•*]\s+/, '').trim()).filter(Boolean).map(text => { const i = frei.findIndex(x => x.text === text); return i >= 0 ? frei.splice(i, 1)[0] : { id: neuId(), text, ok: '' }; });
    const fe = !m ? 'Wähle ein Modul.' : !(f.minuten > 0 && f.minuten <= 960) ? 'Trag ein, wie lange du gelernt hast (1 bis 960 Minuten).'
      : !was && !f.themen.length && !stand && !schwer.length && !notiz ? 'Schreib kurz, was du gemacht hast, oder wähle ein Thema.' : datum > hIso() ? 'Der Tag liegt in der Zukunft.' : '';
    $('f-fehler').textContent = fe; if (fe) return;
    const alt = f.id ? { ...S.eintraege[f.id], id: f.id } : null, id = f.id || neuId();
    const rueck = alt ? zurueck(alt) : {}, patch = {}, vorher = {};
    if (alt && Object.keys(rueck).length) patch[alt.modul] = { ...rueck };
    for (const tid of f.themen) {
      const roh = S.module[m.id].themen[tid], warMeins = alt && alt.modul === m.id && alt.vorher?.[tid];
      if (warMeins && !rueck[tid]) { vorher[tid] = alt.vorher[tid]; continue; } // spätere Einträge gehen vor
      const basis = (alt?.modul === m.id && rueck[tid]) || vorherVon(roh), w = wirkung(basis, m, datum, f.sitzt);
      if (w) { vorher[tid] = vorherVon(basis); (patch[m.id] ||= {})[tid] = { ...w, letzter: id }; }
    }
    const doc = { datum, modul: m.id, minuten: f.minuten, themen: f.themen, was, sitzt: f.sitzt, stand, schwer, notiz, vorher, erstellt: alt?.erstellt || new Date().toISOString() };
    $('f-ok').disabled = true;
    try {
      await schreibe('eintraege/' + id, 'set', doc);
      for (const mid in patch) await themenSpeichern(mid, patch[mid]);
      formLeeren(); $('dlg').close();
      toast(alt ? 'Eintrag geändert' : 'Eingetragen: ' + dauer(doc.minuten) + ' ' + m.kurz);
      await verlaufMerken();
    } catch { /* Meldung kam schon, das Formular bleibt ausgefüllt */ } finally { $('f-ok').disabled = false; zeichne(); }
  }
  async function eintragLoeschen(id) {
    const e = { ...S.eintraege[id], id }, r = zurueck(e);
    if (F.id === id) formLeeren();
    await schreibe('eintraege/' + id, 'delete');
    if (Object.keys(r).length) await themenSpeichern(e.modul, r);
    toast('Eintrag gelöscht'); await verlaufMerken();
  }
  async function themaStatus(mid, tid, status) {
    const t = { status, stand_am: hIso(), letzter: '' };
    if (status === 'gelernt') t.wdh = plus(hIso(), 7); else if (status !== 'in_arbeit') t.wdh = '';
    await themenSpeichern(mid, { [tid]: t }); await verlaufMerken();
  }

  // ------------------------------------------------------------ Entwurf überlebt Neuladen
  const TEXTE = ['was', 'stand', 'schwer', 'notiz'];
  const holeEntwurf = () => ({ ...F, ...Object.fromEntries(TEXTE.map(t => [t, $('f-' + t).value])) });
  const texteSetzen = () => { for (const t of TEXTE) $('f-' + t).value = F[t] || ''; $('f-notizen').open = !!(F.id || F.stand || F.schwer || F.notiz); };
  const entwurf = () => { try { localStorage.setItem('ld-entwurf', JSON.stringify(holeEntwurf())); } catch { } };
  const entwurfWeg = () => { try { localStorage.removeItem('ld-entwurf'); } catch { } };
  function entwurfLaden(f) { if (f && typeof f === 'object') { F = { ...leeresF(), ...f, themen: Array.isArray(f.themen) ? f.themen : [] }; texteSetzen(); $('f-min').value = F.minuten || ''; } }
  function formLeeren() { F = leeresF(); texteSetzen(); $('f-min').value = ''; $('f-fehler').textContent = ''; entwurfWeg(); }

  const oeffnen = () => { formZeichnen(); if (!$('dlg').open) $('dlg').showModal(); };
  $('dlg').addEventListener('close', () => { if (F.id) formLeeren(); }); // abgebrochenes Bearbeiten nicht aufheben
  $('dlg').addEventListener('click', ev => { if (ev.target === $('dlg')) $('dlg').close(); });

  // ------------------------------------------------------------ Bausteine
  const chip = (a, id, text, an) => `<button type="button" id="c-${a}-${esc(id)}" data-a="${a}" data-id="${esc(id)}" aria-pressed="${!!an}">${esc(text)}</button>`;
  const fest = s => esc(s).replace(/(\d) (h|min)\b/g, '$1&nbsp;$2');
  const weich = s => esc(s).replace('föderalismus', '&shy;föderalismus'); // Trennstelle für schmale Tabellen
  const kachel = (t, wert, sub) => `<div class="wert"><span>${esc(t)}</span><b class="num">${esc(wert)}</b><span>${fest(sub)}</span></div>`;
  const balken = p => `<div class="balken"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div>`;
  // Zwei Zustände: bis 5 Prozentpunkte Rückstand gilt als „im Soll“ (Grenze in einstellungen/config)
  const lang = d => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  function lage(s, knapp) {
    if (s.ampel === 'fertig') return '<span class="leise">geschrieben</span>';
    if (s.ampel === 'wartet') return `<span class="leise">${knapp ? 'ab' : 'startet am'} ${lang(s.start)}</span>`;
    return s.ampel === 'gruen' ? '<span class="gruen">im Soll</span>' : '<span class="rot">unter Soll</span>';
  }
  const loesch = (a, id, x) => `<button type="button" class="still${sicher === a + id ? ' warn' : ''}" data-a="${a}" data-id="${esc(id)}" ${x || ''} aria-label="${sicher === a + id ? 'Wirklich löschen' : 'Löschen'}">${sicher === a + id ? 'Wirklich?' : x ? '×' : 'Löschen'}</button>`;
  const aufgabe = (a, extra = '') => `<li class="aufg${a.erledigt ? ' fertig' : ''}"><label><input type="checkbox" id="ck-${esc(a.id)}" data-a="haken" data-id="${esc(a.id)}"${a.erledigt ? ' checked' : ''}><span><span>${esc(a.text)}</span>${a.modul ? ` <small class="leise">${esc(kurz(a.modul))}</small>` : ''}</span></label>${extra}${loesch('aufg-weg', a.id, 'data-x="1"')}</li>`;
  // Notizen eines Eintrags: nur ausgefüllte Felder
  const notizen = e => {
    const z = [];
    if (e.stand) z.push(['Stehen geblieben', `<p>${esc(e.stand)}</p>`]);
    if (e.schwer?.length) z.push(['Noch schwierig', `<ul>${e.schwer.map(x => x.ok ? `<li class="leise"><s>${esc(x.text)}</s> <button type="button" class="still" data-a="schwer-auf" data-id="${esc(e.id)}" data-p="${esc(x.id)}">wieder offen</button></li>` : `<li>${esc(x.text)}</li>`).join('')}</ul>`]);
    if (e.notiz) z.push(['Notizen', `<p>${esc(e.notiz)}</p>`]);
    return z.length ? `<dl class="notizen">${z.map(([t, h]) => `<div><dt>${t}</dt><dd>${h}</dd></div>`).join('')}</dl>` : '';
  };
  const schwerSetzen = (eid, pid, ok) => schreibe('eintraege/' + eid, 'update', { schwer: (Speicher.lies('eintraege/' + eid)?.schwer || []).map(x => x.id === pid ? { ...x, ok } : x) });
  const eintrag = (e, mitTag) => {
    const th = (e.themen || []).map(t => S.module[e.modul]?.themen?.[t]?.titel).filter(Boolean);
    return `<li class="eintrag"><div><b>${esc(kurz(e.modul))}</b> <span class="leise num">${mitTag ? de(e.datum) + ', ' : ''}${dauer(+e.minuten || 0)}${e.sitzt != null ? ', ' + ['sitzt noch nicht', 'sitzt teilweise', 'sitzt'][e.sitzt] : ''}</span></div>${e.was ? `<p>${esc(e.was)}</p>` : ''}${th.length ? `<p class="leise klein">${th.map(esc).join('<br>')}</p>` : ''}${notizen(e)}
      <div class="reihe"><button type="button" class="still" data-a="bearbeiten" data-id="${esc(e.id)}">Bearbeiten</button>${loesch('eintrag-weg', e.id)}</div></li>`;
  };
  const neueste = (a, b) => b.datum.localeCompare(a.datum) || String(b.erstellt).localeCompare(String(a.erstellt));

  // ------------------------------------------------------------ Heute
  function formZeichnen() {
    const m = mod(F.modul);
    $('f-titel').textContent = F.id ? 'Eintrag bearbeiten' : 'Was hast du gelernt?';
    $('f-ok').textContent = F.id ? 'Änderung speichern' : 'Eintragen'; 
    setze($('f-modul'), C.module(D).map(x => chip('f-modul', x.id, x.kurz, x.id === F.modul)).join(''));
    setze($('f-dauer'), [30, 45, 60, 90, 120].map(x => chip('f-min', x, dauer(x), x === F.minuten)).join(''));
    setze($('f-sitzt'), SITZT.map((x, i) => chip('f-sitzt', i, x, F.sitzt === i)).join(''));
    if (document.activeElement !== $('f-datum')) $('f-datum').value = F.datum || hIso();
    $('f-datum').max = hIso();
    $('f-themen-feld').hidden = !m;
    if (!m) { $('f-folge').textContent = ''; return; }
    F.themen = F.themen.filter(t => m.themen.some(x => x.id === t));
    setze($('f-themen'), F.themen.map(t => chip('f-thema-weg', t, m.themen.find(x => x.id === t).titel + ' ×', true)).join(''));
    setze($('f-thema'), '<option value="">Thema wählen …</option>' + m.themen.filter(t => !F.themen.includes(t.id)).map(t => `<option value="${esc(t.id)}">${esc(t.titel)}</option>`).join(''));
    const folge = F.id ? [] : F.themen.map(t => m.themen.find(x => x.id === t)).map(t => ({ t, w: wirkung(t, m, F.datum || hIso(), F.sitzt) })).filter(x => x.w);
    $('f-folge').textContent = folge.length ? 'Danach: ' + folge.map(({ t, w }) => t.titel.split(':')[0] + ' ' + C.STATUS.find(s => s.id === w.status).label + (w.wdh ? ', Wiederholung am ' + de(w.wdh) : '')).join('; ') + '.' : '';
  }
  const naechste = ba => ba.stand.filter(s => s.tage >= 0).sort((a, b) => a.tage - b.tage);
  function heuteZeichnen() {
    const hi = hIso(), ba = C.budgetAnalyse(D), m0 = C.montag(heute()), w = C.woche(D, ba, m0);
    const s = ba.stand.find(x => x.m.id === held) || naechste(ba)[0] || ba.stand[0];
    setze($('h-held'), `<div class="held"><b>${esc(s.m.kurz)}</b><p class="zahl num">${s.tage < 0 ? 'Geschafft' : esc(tage(s.tage)).replace('heute', 'Heute')}</p><p>${C.pct(s.ist)} gelernt, ${lage(s)}</p></div>`);
    setze($('h-kurve'), kurve(s.m, $('h-kurve')));
    setze($('h-mehr'), `<div class="reihe" style="margin-top:14px"><button type="button" data-a="zum-modul" data-id="${esc(s.m.id)}">Themen und Details</button></div>`);
    setze($('h-pos'), [...naechste(ba), ...ba.stand.filter(x => !(x.tage >= 0))].map(x => `<button type="button" id="pos-${esc(x.m.id)}" data-a="held" data-id="${esc(x.m.id)}" aria-pressed="${x === s}"><b>${esc(x.m.kurz)}</b><b class="num">${C.pct(x.ist)}</b><span class="leise klein num">${x.klausur ? lang(x.klausur) : ''}${x.tage >= 0 ? ', ' + tage(x.tage) : ''}</span><span class="klein num">${lage(x, true)}</span></button>`).join(''));
    const au = liste(S.aufgaben).sort((a, b) => String(a.erstellt).localeCompare(String(b.erstellt)));
    const hier = au.filter(a => a.tag === hi || (a.tag && a.tag < hi && !a.erledigt)), ohne = au.filter(a => !a.tag && a.woche === C.iso(m0) && !a.erledigt);
    setze($('h-aufgaben'), (hier.length ? `<ul class="liste">${hier.map(a => aufgabe(a, a.tag < hi ? `<small class="gelb">vom ${de(a.tag).slice(0, 6)}</small>` : '')).join('')}</ul>` : `<p class="leer">${ohne.length ? 'Noch nichts ausgewählt. Hol dir unten eine Aufgabe in den Tag.' : 'Für heute ist nichts offen.'}</p>`)
      + (ohne.length ? `<h3 style="margin-top:24px">Diese Woche, noch ohne Tag</h3><ul class="liste">${ohne.map(a => aufgabe(a, `<button type="button" class="still" data-a="auf-heute" data-id="${esc(a.id)}">Heute</button>`)).join('')}</ul>` : ''));
    // Wochenziel = geplante Stunden; ohne Planung das Lernbudget der ganzen Woche
    const mw = minuten(e => inWoche(e, m0)), ziel = w.geplantSum || wochenBudget(m0);
    setze($('h-woche'), `<h2>Diese Woche</h2><p class="leise num">${dauer(mw)} von ${C.std(ziel)} gelernt</p><div class="wk">${C.module(D).map(m => ({ m, g: minuten(e => e.modul === m.id && inWoche(e, m0)), z: +w.geplant[m.id] || 0 })).filter(x => x.g || x.z).map(x => `<div><div class="zeile"><span>${esc(x.m.kurz)}</span><span class="leise num">${dauer(x.g)}${x.z ? ' von ' + C.std(x.z) : ''}</span></div>${x.z ? balken(x.g / 60 / x.z * 100) : ''}</div>`).join('')}</div>`);
    const wd = C.module(D).filter(m => !(C.klausurDatum(m) < heute())).flatMap(m => m.themen.filter(t => t.wdh && t.wdh <= hi).map(t => ({ m, t }))).sort((a, b) => a.t.wdh.localeCompare(b.t.wdh));
    setze($('h-wdh'), wd.length ? `<h2>Wiederholen</h2><ul class="liste">${wd.slice(0, 6).map(({ m, t }) => `<li class="zeile"><span>${esc(t.titel)} <small class="leise">${esc(m.kurz)}, fällig ${de(t.wdh).slice(0, 6)}</small></span><button type="button" data-a="wdh" data-id="${esc(t.id)}" data-m="${esc(m.id)}">Eintragen</button></li>`).join('')}</ul>${wd.length > 6 ? `<p class="leise klein">und ${wd.length - 6} weitere</p>` : ''}` : '');
    const le = liste(S.eintraege).filter(e => e.datum === hi).sort(neueste);
    setze($('h-liste'), le.length ? `<h2>Heute eingetragen</h2><ul class="liste">${le.map(e => eintrag(e)).join('')}</ul>` : '');
  }
  // Lernbudget der vollen Woche (auch für schon vergangene Tage der laufenden Woche)
  function wochenBudget(m) { return C.woche(D, { wochen: [] }, m).budget; }

  // ------------------------------------------------------------ Modul
  function kurve(m, el) {
    const W = Math.max(260, el.clientWidth), H = innerWidth <= 800 ? 230 : 300, h = heute(), z = C.klausurDatum(m), start = C.parseDate(m.lernstart); if (!start || !z) return '';
    const a = start > h ? h : start, n = Math.max(1, C.diff(a, z)), x = d => 2 + (W - 8) * Math.max(0, Math.min(1, C.diff(a, d) / n)), y = v => H - 26 - (H - 46) * v / 100;
    const pfad = l => l.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join('');
    const soll = Array.from({ length: n + 1 }, (_, i) => { const d = C.addDays(a, i); return [d, C.modulStand(D, m, d).soll]; });
    const jetzt = C.istProzent(D, m.themen), bis = h > z ? z : h;
    const ist = [[a, 0], ...Object.keys(S.verlauf).sort().filter(k => S.verlauf[k].ist?.[m.id] != null && C.parseDate(k) < bis && C.parseDate(k) > a).map(k => [C.parseDate(k), +S.verlauf[k].ist[m.id]]), [bis, jetzt]];
    const mon = []; for (let d = new Date(a.getFullYear(), a.getMonth() + 1, 1, 12); d < z; d = new Date(d.getFullYear(), d.getMonth() + 1, 1, 12)) if (x(d) < W - 34) mon.push(d);
    const rechts = x(bis) > W - 90;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Dein Stand ${C.pct(jetzt)}, Soll heute ${C.pct(C.modulStand(D, m, h).soll)}"><path d="M0 ${y(0)}H${W}" stroke="var(--linie)"/>${mon.map(d => `<text x="${x(d)}" y="${H - 4}">${d.toLocaleDateString('de-DE', { month: 'short' })}</text>`).join('')}
      <path d="${pfad(soll)}" fill="none" stroke="var(--leise)" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round"/><text x="${W - 4}" y="${y(100) - 10}" text-anchor="end">Soll bis zur Klausur</text>
      <path d="${pfad(ist)}" fill="none" stroke="var(--a)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(bis)}" cy="${y(jetzt)}" r="6" fill="var(--a)" stroke="var(--bg)" stroke-width="3"/><text x="${x(bis) + (rechts ? -13 : 13)}" y="${y(jetzt) + (jetzt < 6 ? -8 : 15)}"${rechts ? ' text-anchor="end"' : ''} style="fill:var(--ink);font-weight:600">Du heute</text></svg>`;
  }
  function wochenChart() {
    const h = heute(), ks = C.module(D).map(C.klausurDatum).filter(Boolean), ende = ks.length ? new Date(Math.max(...ks)) : h, ps = D.config.phasen?.[0];
    const w = []; for (let m = C.montag(C.parseDate(ps?.von) || h); m <= ende; m = C.addDays(m, 7)) w.push({ m, b: wochenBudget(m), g: minuten(e => inWoche(e, m)) / 60 });
    const max = Math.max(1, ...w.map(x => Math.max(x.b, x.g))), px = v => (v / max * 78).toFixed(1);
    return `<div class="wochen">${w.map(x => `<div class="${C.sameDay(x.m, C.montag(h)) ? 'jetzt' : ''}" title="KW ${C.kw(x.m)}: ${C.num(x.g, 1)} h gelernt, ${C.num(x.b, 0)} h Lernzeit">${x.g ? C.num(x.g, x.g < 10 ? 1 : 0) : ''}<span style="height:${px(Math.max(x.b, x.g))}%"><i style="height:${x.g ? Math.max(3, x.g / Math.max(x.b, x.g) * 100) : 0}%"></i></span><em>${C.kw(x.m)}</em></div>`).join('')}</div><p class="leise klein" style="margin-top:8px">Gefüllt: gelernte Stunden. Grau: verfügbare Lernzeit. Unten steht die Kalenderwoche.</p>`;
  }
  function modulZeichnen() {
    const ba = C.budgetAnalyse(D), el = $('v-modul'); modulAuf ||= (naechste(ba)[0] || ba.stand[0]).m.id;
    const s = ba.stand.find(x => x.m.id === modulAuf), m = s.m, le = liste(S.eintraege).filter(e => e.modul === m.id).sort(neueste);
    const gruppen = m.bereiche?.length ? m.bereiche.map(b => [b.name, m.themen.filter(t => t.bereich === b.id), s.bereiche.find(x => x.id === b.id)]) : [['Themen', m.themen]];
    setze(el, `<div><div class="chips">${C.module(D).map(x => chip('modul', x.id, x.kurz, x === m)).join('')}</div><h1 style="margin-top:26px">${esc(m.name)}</h1></div><div class="werte">${kachel('Dein Stand', C.pct(s.ist), 'Soll heute ' + C.pct(s.soll))}${kachel('Bis zur Klausur', s.tage >= 0 ? tage(s.tage) : 'vorbei', C.fmtWt(s.klausur) + (m.klausur.zeit ? ', ' + m.klausur.zeit : ''))}${kachel('Gelernt', dauer(minuten(e => e.modul === m.id)), 'von ca. ' + s.aufwand + ' h Aufwand')}${kachel('Zielnote', C.num(m.zielnote.best, 1) + '–' + C.num(m.zielnote.worst, 1), 'gerechnet mit ' + C.num(m.erwartet, 1))}</div>
      ${gruppen.map(([n, th, b]) => `<div><h2>${esc(n)}${b ? ` <span class="leise num">${C.pct(b.ist)}, Soll ${C.pct(b.soll)}</span>` : ''}</h2><ul class="liste">${th.map(t => `<li class="thema"><span>${esc(t.titel)}${t.wdh ? ` <small class="leise">Wiederholung ${de(t.wdh).slice(0, 6)}</small>` : ''}</span><select id="st-${esc(t.id)}" data-a="status" data-id="${esc(t.id)}" aria-label="Status ${esc(t.titel)}">${C.STATUS.map(x => `<option value="${x.id}"${x.id === t.status ? ' selected' : ''}>${x.label}</option>`).join('')}</select>${loesch('thema-weg', t.id, 'data-x="1"')}</li>`).join('')}</ul></div>`).join('')}
      <form id="tform"><h2>Thema ergänzen</h2><div class="reihe"><input id="t-neu" maxlength="200" aria-label="Neues Thema" placeholder="z. B. VL 13: …" style="flex:1 1 220px;width:auto">${m.bereiche?.length ? `<select id="t-bereich" aria-label="Bereich" style="width:140px">${m.bereiche.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select>` : ''}<button type="submit">Dazu</button></div></form>
      <div class="zwei"><div><h2>Meilensteine</h2><ul class="liste">${m.meilensteine.map(x => `<li><b class="num">${esc(x.datum)}</b> <span class="leise num">Soll ${esc(x.soll)} %</span><br>${esc(x.titel)}</li>`).join('')}</ul></div>
      ${m.lernweise ? `<div><h2>So lernst du das</h2><p>${esc(m.lernweise)}</p></div>` : ''}<div><h2>Zur Klausur</h2><p>${esc(m.klausur.format)}</p>${m.besonderheiten ? `<p class="leise" style="margin-top:10px">${esc(m.besonderheiten)}</p>` : ''}</div></div>
      <div><h2>Letzte Einträge</h2>${le.length ? `<ul class="liste">${le.slice(0, 8).map(e => eintrag(e, true)).join('')}</ul>` : '<p class="leer">Noch nichts eingetragen.</p>'}</div>`);
  }

  // ------------------------------------------------------------ Woche
  // Alle noch offenen Klausuren und die nächsten Fristen, unabhängig von der angezeigten Woche
  function klausurLeiste(ba) {
    const h = heute(), k = naechste(ba);
    const fr = D.termine.termine.map(t => ({ t, d: C.parseDate(t.datum) })).filter(x => x.t.typ === 'frist' && x.d && x.d >= h).sort((a, b) => a.d - b.d).slice(0, 3);
    if (!k.length && !fr.length) return '';
    return `<div class="zwei">${k.length ? `<div class="pos"><h2>Klausuren</h2>${k.map(s => `<button type="button" data-a="zum-modul" data-id="${esc(s.m.id)}"><b>${esc(s.m.kurz)}</b><b class="num">${tage(s.tage)}</b><span class="leise klein num">${C.fmtWt(s.klausur)}</span><span class="klein num">${lage(s, true)}</span></button>`).join('')}</div>` : ''}
      ${fr.length ? `<div><h2>Nächste Fristen</h2><ul class="liste">${fr.map(x => `<li>${esc(x.t.titel)}<br><span class="leise klein num">${C.fmtWt(x.d)}${x.t.zeit ? `, ${esc(x.t.zeit)}` : ''}, ${inTagen(C.diff(h, x.d))}</span></li>`).join('')}</ul></div>` : ''}</div>`;
  }
  function wocheZeichnen() {
    const h = heute(), m0 = mon || C.montag(h), so = C.addDays(m0, 6), ba = C.budgetAnalyse(D), w = C.woche(D, ba, m0), voll = C.woche(D, { wochen: [] }, m0), key = C.iso(m0);
    const fok = [...new Set([0, 3, 6].flatMap(i => C.fokusAm(D, C.addDays(m0, i)).map(f => f.text)))], ph = C.phaseAm(D, m0) || C.phaseAm(D, so);
    const au = liste(S.aufgaben).filter(a => a.woche === key).sort((a, b) => String(a.erstellt).localeCompare(String(b.erstellt)));
    const tagZeile = d => { const i = C.iso(d), ev = C.tagesEintraege(D, d), a = au.filter(x => x.tag === i), g = minuten(e => e.datum === i);
      return `<li class="tag${C.sameDay(d, h) ? ' jetzt' : ''}"><b>${C.WT[C.wd(d)]} ${C.fmtKurz(d)}${g ? `<br><small class="leise num">${dauer(g)}</small>` : ''}</b><div>${ev.map(x => `<p class="termin ${esc(x.typ)}">${esc(x.text)}${x.idx != null ? loesch('einsatz-weg', i + '|' + x.idx, 'data-x="1"') : ''}</p>`).join('')}<ul class="liste">${a.map(x => aufgabe(x)).join('')}</ul>${ev.length || a.length ? '' : '<span class="leise">–</span>'}</div></li>`; };
    const ohne = au.filter(a => !a.tag), tageOpt = Array.from({ length: 7 }, (_, i) => C.addDays(m0, i)).map(d => `<option value="${C.iso(d)}">${C.fmtWt(d).slice(0, 9)}</option>`).join('');
    const bl = D.blocker.blocker.filter(b => { const v = C.parseDate(b.von), z = C.parseDate(b.bis); return b.aktiv !== false && v && v <= so && (!z || z >= m0); });
    const warn = C.warnungen(D, ba).slice(0, 5);
    setze($('v-woche'), `<header class="kopf"><div><h1>Woche ${C.kw(m0)}</h1><p>${C.fmt(m0)} bis ${C.fmt(so)}${ph ? ', Phase ' + esc(ph.name) : ''}</p></div><div class="reihe"><button type="button" id="w-z" data-a="woche" data-id="-7" aria-label="Vorige Woche">‹</button><button type="button" id="w-h" data-a="woche" data-id="0">Diese Woche</button><button type="button" id="w-v" data-a="woche" data-id="7" aria-label="Nächste Woche">›</button></div></header>
      ${klausurLeiste(ba)}
      <div class="werte">${kachel('Lernzeit', C.std(voll.budget), 'nach Abzug von ' + C.std(voll.blockerSum))}${kachel('Geplant', C.std(w.geplantSum), w.geplantSum > voll.budget + .5 ? 'mehr als Lernzeit da ist' : 'über alle Module')}${kachel('Gelernt', dauer(minuten(e => inWoche(e, m0))), 'eingetragen')}</div>
      ${fok.length || ph?.beschreibung ? `<p>${esc(fok.join('. ') || ph.beschreibung)}</p>` : ''}
      <div><h2>Stunden je Modul</h2><table><tr><th>Modul</th><th class="r">Vorschlag</th><th class="r">Geplant</th><th class="r">Gelernt</th></tr>${C.module(D).map(m => `<tr><td>${weich(m.kurz)}</td><td class="r num leise">${w.bedarf[m.id] ? C.std(w.bedarf[m.id]) : '–'}</td><td class="r"><input id="p-${esc(m.id)}" type="number" inputmode="decimal" min="0" max="80" step="0.5" data-a="plan" data-id="${esc(m.id)}" value="${esc(w.geplant[m.id] ?? '')}" aria-label="Geplante Stunden ${esc(m.kurz)}"></td><td class="r num">${C.num(minuten(e => e.modul === m.id && inWoche(e, m0)) / 60, 1)} h</td></tr>`).join('')}</table>
        ${w.bedarfSum > .2 ? `<div class="reihe" style="margin-top:12px"><button type="button" data-a="vorschlag">Vorschlag übernehmen</button><span class="leise klein">verteilt den Restaufwand auf die Zeit bis zur Klausur</span></div>` : ''}</div>
      <div><h2>Aufgaben und Termine</h2><ul class="liste">${Array.from({ length: 7 }, (_, i) => tagZeile(C.addDays(m0, i))).join('')}${ohne.length ? `<li class="tag"><b>Ohne Tag</b><ul class="liste">${ohne.map(a => aufgabe(a)).join('')}</ul></li>` : ''}</ul>
        <form id="wform" class="neu"><input id="w-text" maxlength="300" placeholder="Neue Aufgabe" aria-label="Neue Aufgabe"><select id="w-modul" aria-label="Modul"><option value="">Allgemein</option>${C.module(D).map(m => `<option value="${esc(m.id)}">${esc(m.kurz)}</option>`).join('')}</select><select id="w-tag" aria-label="Tag"><option value="">ohne Tag</option>${tageOpt}</select><button type="submit">Dazu</button></form></div>
      <div><h2>Verfügbare Zeit</h2><table><tr><td>Stunden insgesamt <small class="leise">nur diese Woche</small></td><td class="r"><input id="kap" type="number" inputmode="decimal" min="0" max="100" step="1" data-a="kap" value="${esc(Math.round(voll.kap * 10) / 10)}" aria-label="Stunden insgesamt in dieser Woche"></td></tr>
        ${bl.map(b => `<tr><td>${esc(b.titel)} <small class="leise">jede Woche bis ${esc(b.bis || 'offen')}</small></td><td class="r"><input id="b-${esc(b.id)}" type="number" inputmode="decimal" min="0" max="60" step="0.5" data-a="blocker" data-id="${esc(b.id)}" value="${esc(b.stunden_pro_woche)}" aria-label="Wochenstunden ${esc(b.titel)}"></td></tr>`).join('')}</table>
        <form id="eform" class="neu"><input id="e-titel" maxlength="100" placeholder="Einsatz, z. B. Nebenjob" aria-label="Einsatz"><select id="e-tag" aria-label="Tag">${tageOpt}</select><input id="e-h" type="number" inputmode="decimal" min="0.5" max="24" step="0.5" placeholder="Std." aria-label="Stunden" style="width:100%"><button type="submit">Abziehen</button></form></div>
      ${warn.length ? `<div><h2>Darauf achten</h2><ul class="liste">${warn.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : ''}`);
  }

  // ------------------------------------------------------------ Tagebuch
  // Wo stehe ich im Fach? Letzter Stand und alle offenen schwierigen Punkte
  function fachStand(m, alle) {
    const e = alle.filter(x => x.modul === m.id);
    return { m, stand: e.find(x => x.stand), schwer: e.flatMap(x => (x.schwer || []).filter(p => !p.ok).map(p => ({ ...p, e: x }))) };
  }
  function standHtml(alle) {
    const kurzTag = d => `<small class="leise num">${de(d).slice(0, 6)}</small>`;
    if (filter) {
      const { m, stand, schwer } = fachStand(mod(filter), alle);
      return `<h2>${esc(m.kurz)}</h2>` + (!stand && !schwer.length ? '<p class="leer">Noch nichts offen. Schreib beim Eintragen unter „Notizen zur Session“ dazu, wo du stehen geblieben bist und was noch schwierig ist.</p>'
        : `<dl class="notizen gross">${stand ? `<div><dt>Weiter bei</dt><dd class="zeile"><p><b>${esc(stand.stand)}</b></p>${kurzTag(stand.datum)}</dd></div>` : ''}${schwer.length ? `<div><dt>Noch schwierig</dt><dd><ul class="liste">${schwer.map(p => `<li class="aufg"><label><input type="checkbox" id="sw-${esc(p.id)}" data-a="schwer" data-id="${esc(p.e.id)}" data-p="${esc(p.id)}"><span>${esc(p.text)}</span></label>${kurzTag(p.e.datum)}</li>`).join('')}</ul></dd></div>` : ''}</dl>`);
    }
    const f = C.module(D).map(m => fachStand(m, alle)).filter(x => x.stand || x.schwer.length);
    return '<h2>Wo du stehst</h2>' + (f.length ? `<div class="pos">${f.map(({ m, stand, schwer }) => `<button type="button" id="st-${esc(m.id)}" data-a="filter" data-id="${esc(m.id)}"><b>${esc(m.kurz)}</b><span class="klein leise num">${schwer.length ? schwer.length + ' schwierig' : ''}</span><span class="ganz">${stand ? 'Weiter bei: ' + esc(stand.stand) : '<span class="leise">Kein letzter Stand notiert</span>'}</span></button>`).join('')}</div>`
      : '<p class="leer">Noch keine Notizen. Schreib beim Eintragen dazu, wo du stehen geblieben bist, dann steht es hier.</p>');
  }
  function tagebuchZeichnen() {
    const alle = liste(S.eintraege).sort(neueste), q = suche.toLowerCase();
    if (filter && !mod(filter)) filter = '';
    $('t-stand').hidden = $('t-chart').hidden = !!q; // beim Suchen zählen nur die Treffer
    setze($('t-stand'), standHtml(alle));
    setze($('t-chart'), `<h2>Lernstunden pro Woche</h2>${wochenChart()}`);
    setze($('t-filter'), chip('filter', '', 'Alle', !filter) + C.module(D).map(m => chip('filter', m.id, m.kurz, filter === m.id)).join(''));
    const tr = alle.filter(e => (!filter || e.modul === filter) && (!q || ([e.was, e.stand, e.notiz, ...(e.schwer || []).map(x => x.text)].join(' ') + ' ' + (e.themen || []).map(t => S.module[e.modul]?.themen?.[t]?.titel).join(' ')).toLowerCase().includes(q)));
    const tg = [...new Set(tr.map(e => e.datum))];
    setze($('t-liste'), tg.length ? `<div class="stapel">${tg.slice(0, tagebuchTage).map(d => { const e = tr.filter(x => x.datum === d); return `<div><div class="zeile"><h2 style="margin:0">${C.fmtWt(C.parseDate(d))}</h2><span class="leise num">${dauer(e.reduce((s, x) => s + (+x.minuten || 0), 0))}</span></div><ul class="liste">${e.map(x => eintrag(x)).join('')}</ul></div>`; }).join('')}${tg.length > tagebuchTage ? '<button type="button" data-a="mehr">Ältere anzeigen</button>' : ''}</div>`
      : `<p class="leer">${alle.length ? 'Dazu gibt es keinen Eintrag.' : 'Noch leer. Dein erster Eintrag erscheint hier.'}</p>`);
  }

  // ------------------------------------------------------------ Noten
  function notenZeichnen() {
    const n = C.notenRechnung(D), e = n.erwartet, f = { im_plan: 'gruen', knapp: 'gelb', gefaehrdet: 'rot' }[n.status];
    const sel = (a, id, v) => `<select id="n-${esc(id)}" data-a="${a}" data-id="${esc(id)}" aria-label="Erwartete Note">${C.NOTENSKALA.map(x => `<option value="${x}"${x === +v ? ' selected' : ''}>${C.num(x, 1)}</option>`).join('')}</select>`;
    setze($('v-noten'), `<header class="kopf"><h1>Notenziel</h1></header>
      <div><p class="leise">Schnitt nach diesem Semester mit deinen erwarteten Noten</p><p class="zahl num">${C.num(e.abgeschnitten, 1)}</p><p class="num">genau ${C.num(e.gesamt, 3)}, Grenze ${C.num(n.T, 2)}. <span class="${f}">${C.STATUS_LABEL[n.status]}</span></p><p class="leise klein" style="margin-top:8px">${esc(n.grund)}</p></div>
      <div><h2>Module</h2><table><tr><th>Modul</th><th class="r">Ziel</th><th class="r">Erwartet</th><th class="r">Höchstens</th></tr>${n.nachgeben.map(x => `<tr><td>${weich(x.m.kurz)}</td><td class="r num">${C.num(x.m.zielnote.best, 1)}–${C.num(x.m.zielnote.worst, 1)}</td><td class="r">${sel('note', x.m.id, x.erwartet)}</td><td class="r num">${x.max ? C.num(x.max, 1) : '–'}</td></tr>`).join('')}</table>
        <p class="leise klein" style="margin-top:12px">Höchstens: so schlecht darf die Note werden, wenn die anderen wie erwartet ausfallen. Nach der Klausur trägst du bei „Erwartet“ die echte Note ein.</p></div>
      <div class="zwei"><div><h2>Szenarien</h2><table><tr><th>Fall</th><th class="r">Semester</th><th class="r">Gesamt</th></tr>${n.szen.map(s => `<tr><td>${esc(s.label)}</td><td class="r num">${C.num(s.semester, 2)}</td><td class="r num ${s.ok ? 'gruen' : 'rot'}">${C.num(s.gesamt, 3)}</td></tr>`).join('')}</table><p class="leise klein num" style="margin-top:12px">Jetzt: ${C.num(n.A, 2)} über ${n.C} CP. Der Semesterschnitt muss besser als ${C.num(n.noetig, 2)} sein.</p></div>
      ${n.ba ? `<div><h2>Mit Bachelorarbeit</h2><div class="zeile"><span>Note (Annahme), ${n.ba.cp} CP</span>${sel('ba', 'ba', n.ba.note)}</div><p class="num" style="margin-top:12px">Endschnitt ${C.num(n.ba.gesamt, 3)}, zählt als <b>${C.num(n.ba.abgeschnitten, 1)}</b></p><p class="leise klein num">Die Arbeit müsste besser als ${C.num(n.ba.noetig, 2)} sein.</p></div>` : ''}</div>`);
  }

  // ------------------------------------------------------------ Zeichnen und Navigation
  const ZEICHNE = { heute: heuteZeichnen, modul: modulZeichnen, woche: wocheZeichnen, tagebuch: tagebuchZeichnen, noten: notenZeichnen };
  function zeichne() {
    if (!bereit) return;
    D = daten();
    if (modulAuf && !mod(modulAuf)) modulAuf = null;
    for (const v of ANSICHTEN) $('v-' + v).hidden = v !== view;
    for (const [v] of VIEWS) { const b = $('nav-' + v); v === (view === 'modul' ? 'heute' : view) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
    formZeichnen(); ZEICHNE[view]();
  }
  function gehe(v) { view = v; if (location.hash.slice(1) !== v) location.hash = v; zeichne(); scrollTo(0, 0); }
  function ausHash() { const v = location.hash.slice(1); if (ANSICHTEN.includes(v) && v !== view) { view = v; zeichne(); } }
  let rq; const bald = () => { cancelAnimationFrame(rq); rq = requestAnimationFrame(zeichne); };

  $('nav').innerHTML = VIEWS.map(([id, t]) => `<button type="button" id="nav-${id}" data-a="nav" data-id="${id}">${t}</button>`).join('');

  const einsatzListe = async fn => { // frisch lesen, damit Einträge vom anderen Gerät nicht verloren gehen
    const l = [...(Speicher.lies('einstellungen/blocker')?.einsaetze || [])];
    await schreibe('einstellungen/blocker', 'update', { einsaetze: fn(l) });
  };
  const SICHER = { 'eintrag-weg': eintragLoeschen, 'aufg-weg': id => schreibe('aufgaben/' + id, 'delete'),
    'thema-weg': async id => { await themenSpeichern(modulAuf, { [id]: { weg: true, wdh: '' } }); await verlaufMerken(); },
    'einsatz-weg': id => { const [d, i] = id.split('|'), z = D.blocker.einsaetze[+i]; return einsatzListe(l => { const k = l.findIndex(e => e.datum === de(d) && e.titel === z?.titel && +e.stunden === +z?.stunden); if (k >= 0) l.splice(k, 1); return l; }); } };
  let sicherT;
  const KLICK = {
    nav: id => gehe(id), 'zum-modul': id => { modulAuf = id; gehe('modul'); }, held: id => { held = id; if (innerWidth <= 800) scrollTo({ top: 0, behavior: 'smooth' }); },
    eintragen: () => { if (!F.modul && view === 'modul') F.modul = modulAuf; oeffnen(); }, abgleich: () => Speicher.abgleich(), modul: id => { modulAuf = id || null; zeichne(); scrollTo(0, 0); },
    'f-modul': id => { if (F.modul !== id) { F.modul = id; F.themen = []; } }, 'f-min': id => { F.minuten = +id; $('f-min').value = id; },
    'f-sitzt': id => { F.sitzt = F.sitzt === +id ? null : +id; }, 'f-thema-weg': id => { F.themen = F.themen.filter(t => t !== id); },
    abbrechen: () => { formLeeren(); $('dlg').close(); },
    wdh: (id, b) => { formLeeren(); F.modul = b.dataset.m; F.themen = [id]; oeffnen(); },
    bearbeiten: id => { const e = S.eintraege[id]; if (!e) return; entwurfLaden({ id, datum: e.datum, modul: e.modul, minuten: e.minuten, themen: [...(e.themen || [])], was: e.was, sitzt: e.sitzt ?? null, stand: e.stand, schwer: (e.schwer || []).map(x => x.text).join('\n'), notiz: e.notiz }); oeffnen(); },
    'schwer-auf': (id, b) => still(schwerSetzen(id, b.dataset.p, '')),
    'auf-heute': id => still(schreibe('aufgaben/' + id, 'update', { tag: hIso() })),
    woche: id => { mon = +id ? C.addDays(mon || C.montag(heute()), +id) : null; },
    vorschlag: () => { const m0 = mon || C.montag(heute()), w = C.woche(D, C.budgetAnalyse(D), m0), st = {}; for (const m of C.module(D)) st[m.id] = Math.round((w.bedarf[m.id] || 0) * 2) / 2; still(schreibe('wochen/' + C.iso(m0), 'set', { ...kopie(S.wochen[C.iso(m0)]), stunden: st })); },
    filter: id => { filter = id; }, mehr: () => { tagebuchTage += 30; }
  };
  document.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-a]'); if (!b || !bereit) return;
    const a = b.dataset.a, id = b.dataset.id;
    if (SICHER[a]) {
      clearTimeout(sicherT);
      if (sicher === a + id) { sicher = null; still(Promise.resolve(SICHER[a](id))); }
      else { sicher = a + id; sicherT = setTimeout(() => { sicher = null; zeichne(); }, 4000); }
      return zeichne();
    }
    KLICK[a]?.(id, b);
    if (a.startsWith('f-')) entwurf();
    zeichne();
  });
  const zahl = (el, max) => el.value === '' ? 0 : Math.min(max, Math.max(0, +el.value || 0));
  const AENDERN = {
    haken: el => schreibe('aufgaben/' + el.dataset.id, 'update', { erledigt: el.checked, erledigt_am: el.checked ? hIso() : '' }),
    schwer: el => schwerSetzen(el.dataset.id, el.dataset.p, el.checked ? hIso() : '').then(() => toast('Verstanden, abgehakt')),
    status: el => themaStatus(modulAuf, el.dataset.id, el.value),
    plan: el => { const k = C.iso(mon || C.montag(heute())), w = { stunden: { [el.dataset.id]: zahl(el, 80) } }; return S.wochen[k] ? schreibe('wochen/' + k, 'update', w) : schreibe('wochen/' + k, 'set', w); },
    kap: el => schreibe('einstellungen/config', 'update', { wochen_kapazitaet: { [C.fmt(mon || C.montag(heute()))]: zahl(el, 100) } }),
    blocker: el => schreibe('einstellungen/blocker', 'update', { blocker: S.einstellungen.blocker.blocker.map(b => b.id === el.dataset.id ? { ...b, stunden_pro_woche: zahl(el, 60) } : b) }),
    note: el => schreibe('module/' + el.dataset.id, 'update', { erwartet: +el.value }),
    ba: el => schreibe('einstellungen/noten', 'update', { bachelorarbeit: { note: +el.value } })
  };
  document.addEventListener('change', ev => {
    const el = ev.target; if (!bereit) return;
    if (el.id === 'f-thema') { if (el.value) F.themen.push(el.value); el.value = ''; el.blur(); entwurf(); return zeichne(); }
    if (el.id === 'f-datum') { F.datum = el.value && el.value !== hIso() ? el.value : null; entwurf(); return zeichne(); }
    const f = AENDERN[el.dataset.a]; if (f) { if (el.tagName === 'SELECT') el.blur(); still(f(el)); }
  });
  document.addEventListener('input', ev => {
    const id = ev.target.id;
    if (id === 'f-min') { F.minuten = Math.round(+ev.target.value) || 0; formZeichnen(); entwurf(); }
    if (TEXTE.some(t => id === 'f-' + t)) entwurf();
    if (id === 't-suche') { suche = ev.target.value.trim(); tagebuchZeichnen(); }
  });
  // Enter bei „Stehen geblieben“ springt weiter, statt den Eintrag schon abzuschicken
  $('f-stand').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('f-schwer').focus(); } });
  const neueAufgabe = (text, modul, tag, woche) => schreibe('aufgaben/' + neuId(), 'set', { text, modul, tag, woche, erledigt: false, erledigt_am: '', erstellt: new Date().toISOString() });
  const SENDEN = {
    form: () => eintragSpeichern(),
    aform: () => { const i = $('a-text'), t = i.value.trim(); if (!t) return; i.value = ''; return neueAufgabe(t, '', hIso(), C.iso(C.montag(heute()))).catch(() => { i.value = t; }); },
    wform: () => { const t = $('w-text').value.trim(); if (!t) return; const p = neueAufgabe(t, $('w-modul').value, $('w-tag').value, C.iso(mon || C.montag(heute()))); $('w-text').value = ''; return p.catch(() => { $('w-text').value = t; }); },
    eform: () => { const t = $('e-titel').value.trim(), h = +$('e-h').value, d = $('e-tag').value; if (!t || !(h > 0)) return toast('Bitte Titel und Stunden eintragen.'); $('e-titel').value = $('e-h').value = ''; return einsatzListe(l => [...l, { titel: t, datum: de(d), stunden: Math.min(24, h), typ: 'einsatz' }]); },
    tform: async () => { const t = $('t-neu').value.trim(); if (!t) return; const m = mod(modulAuf), id = 'n' + neuId(); $('t-neu').value = ''; await themenSpeichern(m.id, { [id]: { titel: t, gewicht: 1, status: 'nicht_begonnen', wdh: '', ord: Date.now(), ...(m.bereiche?.length ? { bereich: $('t-bereich').value } : {}) } }); await verlaufMerken(); }
  };
  document.addEventListener('submit', ev => { ev.preventDefault(); if (!bereit) return; const p = SENDEN[ev.target.id]?.(); document.activeElement?.blur(); if (p?.catch) still(p); });
  addEventListener('hashchange', ausHash);
  let breite = innerWidth; addEventListener('resize', () => { if (innerWidth !== breite) { breite = innerWidth; if (view === 'heute') bald(); } });
  let tagJetzt = ''; setInterval(() => { if (bereit && hIso() !== tagJetzt) { tagJetzt = hIso(); zeichne(); } }, 30000);

  // ------------------------------------------------------------ Start
  function banner(t) { $('banner').textContent = t; $('banner').hidden = !t; }
  function neueDaten(alle) {
    for (const s of SAMMLUNGEN) S[s] = alle[s] || {};
    if (!Object.keys(S.module).length || !S.einstellungen.config) { $('laden').textContent = 'Es sind noch keine Module eingerichtet.'; return; }
    if (!bereit) {
      bereit = true; $('laden').hidden = true; $('inhalt').hidden = false;
      let f; try { f = JSON.parse(localStorage.getItem('ld-entwurf')); } catch { } entwurfLaden(f); zeichne();
    } else bald();
  }
  function zeigeApp(an) { $('app').hidden = !an; $('anmelden').hidden = an; }
  // Safari und die App auf dem Home-Bildschirm haben getrennte Speicher
  $('ios').hidden = !/iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.standalone === true;
  $('zform').addEventListener('submit', async ev => {
    ev.preventDefault(); const t = $('schluessel').value.trim();
    if (!t) { $('z-fehler').textContent = 'Füge zuerst den Schlüssel ein.'; return; }
    $('z-ok').disabled = true; $('z-fehler').textContent = '';
    try { await Speicher.anmelden(t); $('schluessel').value = ''; zeigeApp(true); bald(); } catch (e) { $('z-fehler').textContent = e.message; } finally { $('z-ok').disabled = false; }
  });
  let abT;
  $('ab').addEventListener('click', () => {
    const b = $('ab'); clearTimeout(abT);
    if (b.classList.contains('warn')) { Speicher.abmelden(); entwurfWeg(); location.hash = ''; location.reload(); return; }
    b.classList.add('warn'); b.textContent = Speicher.offen() ? 'Nicht Gesendetes geht verloren. Trotzdem abmelden?' : 'Wirklich abmelden?';
    abT = setTimeout(() => { b.classList.remove('warn'); b.textContent = 'Abmelden'; }, 5000);
  });
  ausHash();
  zeigeApp(Speicher.start(neueDaten, statusZeigen));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
