/*
 * Lerndashboard – gemeinsame Rechenlogik.
 * Rechnet nur, speichert nichts.
 * Kein DOM-Zugriff in dieser Datei.
 */
var Core = (function () {
  'use strict';

  var NOTENSKALA = [1.0, 1.3, 1.7, 2.0, 2.3, 2.7, 3.0, 3.3, 3.7, 4.0];
  var STATUS = [
    { id: 'nicht_begonnen', label: 'nicht begonnen' },
    { id: 'in_arbeit', label: 'in Arbeit' },
    { id: 'gelernt', label: 'gelernt' },
    { id: 'wiederholt', label: 'wiederholt' }
  ];
  var WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  var AMPEL_LABEL = { gruen: 'im Soll', gelb: 'leicht hinten', rot: 'deutlich hinten', wartet: 'noch nicht gestartet', fertig: 'Klausur vorbei' };
  var AMPEL_EMOJI = { gruen: '🟢', gelb: '🟡', rot: '🔴', wartet: '⚪', fertig: '✅' };
  var EPS = 1e-9;

  // ---------------------------------------------------------------- Datum
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function parseDate(s) {
    if (!s || typeof s !== 'string') return null;
    var m = s.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], 12);
    m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], 12);
    return null;
  }
  function fmt(d) { return d ? pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() : 'TODO'; }
  function fmtKurz(d) { return d ? pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' : 'TODO'; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function wd(d) { return (d.getDay() + 6) % 7; }
  function fmtWt(d) { return d ? WT[wd(d)] + ' ' + fmt(d) : 'TODO'; }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12); }
  function diff(a, b) { return Math.round((b - a) / 864e5); }
  function montag(d) { return addDays(d, -wd(d)); }
  function sameDay(a, b) { return !!(a && b) && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function kw(d) {
    var t = addDays(d, 3 - wd(d));
    var j = new Date(t.getFullYear(), 0, 4, 12);
    return 1 + diff(montag(j), montag(t)) / 7;
  }
  function inRange(d, von, bis) { return (!von || d >= von) && (!bis || d <= bis); }
  function heute(data) {
    var o = parseDate(data && data.config && data.config.heute);
    if (o) return o;
    var n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12);
  }

  // ---------------------------------------------------------------- Format
  function istTodo(v) { return v == null || v === '' || (typeof v === 'string' && /TODO/i.test(v)); }
  function istTodoStr(v) { return typeof v === 'string' && /TODO/i.test(v); }
  function num(v, dig) {
    if (v == null || isNaN(v)) return '–';
    if (!isFinite(v)) return '∞';
    return Number(v).toFixed(dig == null ? 2 : dig).replace('.', ',');
  }
  function pct(v) { return isFinite(v) ? Math.round(v) + ' %' : '∞'; }
  function std(v) { return (v < 10 && v > 0 ? num(v, 1) : num(v, 0)) + ' h'; }
  function pp(v) { var r = Math.round(v); return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r) + ' Pp.'; }
  function abschneiden(v) { return Math.floor(v * 10 + EPS) / 10; }
  function summe(arr, f) { return arr.reduce(function (s, x) { return s + (f ? f(x) : x); }, 0); }

  // ---------------------------------------------------------------- Daten
  function norm(data) {
    data.config = data.config || {};
    data.module = data.module || {};
    data.module.module = data.module.module || [];
    data.blocker = data.blocker || {};
    data.blocker.blocker = data.blocker.blocker || [];
    data.blocker.einsaetze = data.blocker.einsaetze || [];
    data.termine = data.termine || {};
    data.termine.termine = data.termine.termine || [];
    data.noten = data.noten || { aktuell: { schnitt: 0, cp: 0 }, schwelle: 1.7 };
    data.plan = data.plan || {};
    data.plan.wochen = data.plan.wochen || {};
    data.verlauf = data.verlauf || {};
    data.verlauf.eintraege = data.verlauf.eintraege || [];
    data.module.module.forEach(function (m) {
      m.themen = m.themen || [];
      m.meilensteine = m.meilensteine || [];
      m.klausur = m.klausur || {};
      m.zielnote = m.zielnote || {};
    });
    // Wochenplanung: alte Textziele (ziele) in abhakbare Aufgaben umwandeln
    Object.keys(data.plan.wochen).forEach(function (k) {
      var w = data.plan.wochen[k];
      w.stunden = w.stunden || {};
      w.aufgaben = w.aufgaben || [];
      if (w.ziele) {
        Object.keys(w.ziele).forEach(function (mid) {
          (w.ziele[mid] || []).forEach(function (t) { w.aufgaben.push({ id: 'a' + Math.random().toString(36).slice(2, 9), modul: mid, text: t, erledigt: false }); });
        });
        delete w.ziele;
      }
    });
    return data;
  }
  // Alle Wochenaufgaben (für Bericht): [{woche, modul, text, erledigt, erledigt_am}]
  function alleAufgaben(data) {
    var out = [];
    Object.keys(data.plan.wochen).forEach(function (k) {
      (data.plan.wochen[k].aufgaben || []).forEach(function (a) { out.push({ woche: k, modul: a.modul, text: a.text, erledigt: !!a.erledigt, erledigt_am: a.erledigt_am }); });
    });
    return out;
  }
  function module(data) { return data.module.module; }
  function klausurDatum(m) { return parseDate(m.klausur && m.klausur.datum); }
  function lernstart(m, data) { return parseDate(m.lernstart) || heute(data); }
  function gew(t) { return t.gewicht == null || t.gewicht === '' ? 1 : +t.gewicht; }

  // ---------------------------------------------------------------- Fortschritt
  function statusWert(data, st) {
    var w = data.config.statuswerte || {};
    return w[st] != null ? +w[st] : 0;
  }
  // Ist = Σ(Gewicht × Statuswert) / Σ Gewicht
  function istProzent(data, themen) {
    var g = summe(themen, gew);
    if (!g) return 0;
    return summe(themen, function (t) { return gew(t) * statusWert(data, t.status); }) / g * 100;
  }
  // Soll: lineare Interpolation zwischen (Lernstart, 0 %) und den Meilensteinen (Datum, Soll-%)
  function sollProzent(data, m, bereichId, d) {
    var start = lernstart(m, data);
    var ms = m.meilensteine.filter(function (x) { return x.soll != null && x.soll !== '' && parseDate(x.datum); });
    var eig = ms.filter(function (x) { return bereichId ? x.bereich === bereichId : !x.bereich; });
    if (!eig.length) eig = ms.filter(function (x) { return !x.bereich; });
    if (!eig.length) eig = ms;
    var pts = [{ d: start, v: 0 }].concat(eig.map(function (x) { return { d: parseDate(x.datum), v: +x.soll }; })
      .filter(function (p) { return p.d > start; })
      .sort(function (a, b) { return a.d - b.d; }));
    if (d <= pts[0].d) return 0;
    for (var i = 1; i < pts.length; i++) {
      if (d <= pts[i].d) {
        var a = pts[i - 1], b = pts[i];
        return a.v + (b.v - a.v) * diff(a.d, d) / diff(a.d, b.d);
      }
    }
    return pts[pts.length - 1].v;
  }
  function ampel(data, abw) {
    var a = data.config.ampel || { gruen_ab: -5, gelb_ab: -15 };
    return abw >= a.gruen_ab - EPS ? 'gruen' : abw >= a.gelb_ab - EPS ? 'gelb' : 'rot';
  }
  function modulStand(data, m, d) {
    d = d || heute(data);
    var kd = klausurDatum(m), start = lernstart(m, data), th = m.themen;
    var ist = istProzent(data, th), soll, bereiche = [];
    var phase = kd && d > kd ? 'fertig' : d < start ? 'wartet' : null;
    if (m.bereiche && m.bereiche.length) {
      var gs = 0, ss = 0;
      bereiche = m.bereiche.map(function (b) {
        var bt = th.filter(function (t) { return t.bereich === b.id; });
        var g = summe(bt, gew), bi = istProzent(data, bt), bs = sollProzent(data, m, b.id, d);
        gs += g; ss += g * bs;
        return { id: b.id, name: b.name, ist: bi, soll: bs, abw: bi - bs, ampel: phase || ampel(data, bi - bs) };
      });
      var ohne = th.filter(function (t) { return !m.bereiche.some(function (b) { return b.id === t.bereich; }); });
      if (ohne.length) { var go = summe(ohne, gew); gs += go; ss += go * sollProzent(data, m, null, d); }
      soll = gs ? ss / gs : sollProzent(data, m, null, d);
    } else {
      soll = sollProzent(data, m, null, d);
    }
    var aufwand = +m.aufwand_h || 0;
    return {
      m: m, ist: ist, soll: soll, abw: ist - soll, ampel: phase || ampel(data, ist - soll), bereiche: bereiche,
      klausur: kd, tage: kd ? diff(d, kd) : null, start: start, aufwand: aufwand, rest: aufwand * (1 - ist / 100)
    };
  }

  // ---------------------------------------------------------------- Lernbudget
  function phaseAm(data, d) {
    return (data.config.phasen || []).filter(function (p) { return inRange(d, parseDate(p.von), parseDate(p.bis)); })[0] || null;
  }
  function fokusAm(data, d) {
    return (data.config.fokus || []).filter(function (f) { return inRange(d, parseDate(f.von), parseDate(f.bis)); });
  }
  function kapTag(data, d) {
    var o = (data.config.wochen_kapazitaet || {})[fmt(montag(d))];
    if (o != null && o !== '') return +o / 7;
    var p = phaseAm(data, d);
    return p ? (+p.kapazitaet_h || 0) / 7 : 0;
  }
  function blockerTag(data, d) {
    var out = [];
    data.blocker.blocker.forEach(function (b) {
      if (b.aktiv === false || istTodoStr(b.von) || !(+b.stunden_pro_woche)) return;
      if (inRange(d, parseDate(b.von), parseDate(b.bis))) out.push({ titel: b.titel, h: +b.stunden_pro_woche / 7, typ: b.typ, todo: b.todo });
    });
    data.blocker.einsaetze.forEach(function (e) {
      if (sameDay(parseDate(e.datum), d)) out.push({ titel: e.titel, h: +e.stunden || 0, typ: e.typ || 'einsatz' });
    });
    return out;
  }
  function tagBudget(data, d) {
    var bl = blockerTag(data, d), k = kapTag(data, d), bs = summe(bl, function (b) { return b.h; });
    // bewusst nicht pro Tag gekappt: ein 10-h-Einsatz am Samstag frisst auch Budget der übrigen Wochentage
    return { d: d, kap: k, blocker: bl, blockerSum: bs, budget: k - bs };
  }
  function wocheAus(data, mon, tage, stand) {
    var bmap = {};
    tage.forEach(function (t) { t.blocker.forEach(function (b) { bmap[b.titel] = (bmap[b.titel] || 0) + b.h; }); });
    var budget = Math.max(0, summe(tage, function (t) { return t.budget; }));
    var bedarf = {};
    (stand || []).forEach(function (st) {
      var b = Math.max(0, summe(tage.filter(function (t) { return aktivAm(st, t.d); }), function (t) { return t.budget; }));
      bedarf[st.m.id] = st.fenster > 0 ? st.rest * b / st.fenster : 0;
    });
    var plan = data.plan.wochen[fmt(mon)] || {};
    var geplant = plan.stunden || {};
    var bedarfSum = summe(Object.keys(bedarf), function (k) { return bedarf[k]; });
    var geplantSum = summe(Object.keys(geplant), function (k) { return +geplant[k] || 0; });
    return {
      mon: mon, kw: kw(mon), phase: phaseAm(data, tage.length ? tage[0].d : mon), tageAnzahl: tage.length,
      kap: summe(tage, function (t) { return t.kap; }),
      blocker: Object.keys(bmap).map(function (k) { return { titel: k, h: bmap[k] }; }),
      blockerSum: summe(tage, function (t) { return t.blockerSum; }),
      budget: budget, bedarf: bedarf, bedarfSum: bedarfSum, geplant: geplant, geplantSum: geplantSum,
      plan: plan, auslastung: budget > 0 ? bedarfSum / budget : (bedarfSum > 0 ? Infinity : 0)
    };
  }
  function aktivAm(st, d) { return st.klausur && d >= st._ab && d < st.klausur; }
  /*
   * Bedarfsverteilung: Restaufwand eines Moduls wird auf seine aktiven Tage (Lernstart/heute bis Tag vor der Klausur)
   * proportional zum Lernbudget des Tages verteilt. Quote = Restaufwand / Budget im Fenster.
   */
  function budgetAnalyse(data) {
    var h = heute(data);
    var stand = module(data).map(function (m) { return modulStand(data, m, h); });
    var ende = stand.reduce(function (e, s) { return s.klausur && s.klausur > e ? s.klausur : e; }, addDays(h, 7));
    var tage = [];
    for (var d = h; d <= ende; d = addDays(d, 1)) tage.push(tagBudget(data, d));
    stand.forEach(function (st) {
      st._ab = st.start > h ? st.start : h;
      st.fenster = Math.max(0, summe(tage.filter(function (t) { return aktivAm(st, t.d); }), function (t) { return t.budget; }));
      st.quote = st.fenster > 0 ? st.rest / st.fenster : (st.rest > 0 && st.klausur && st.klausur > h ? Infinity : 0);
      st.geplantGesamt = 0;
    });
    var wochen = [];
    for (var mon = montag(h); mon <= ende; mon = addDays(mon, 7)) {
      var so = addDays(mon, 7);
      wochen.push(wocheAus(data, mon, tage.filter(function (t) { return t.d >= mon && t.d < so; }), stand));
    }
    wochen.forEach(function (w) {
      stand.forEach(function (st) { st.geplantGesamt += +w.geplant[st.m.id] || 0; });
    });
    return { heute: h, tage: tage, stand: stand, wochen: wochen };
  }
  // Woche außerhalb des Analysezeitraums (Vergangenheit / nach den Klausuren): nur Kapazität und Blocker
  function woche(data, ba, mon) {
    var w = ba.wochen.filter(function (x) { return sameDay(x.mon, mon); })[0];
    if (w) return w;
    var tage = [];
    for (var i = 0; i < 7; i++) tage.push(tagBudget(data, addDays(mon, i)));
    return wocheAus(data, mon, tage, []);
  }

  // ---------------------------------------------------------------- Tageseinträge (Wochenansicht)
  function tagesEintraege(data, d) {
    var out = [];
    module(data).forEach(function (m) {
      if (sameDay(klausurDatum(m), d)) out.push({ typ: 'klausur', modul: m.id, text: 'Klausur ' + m.kurz + (m.klausur.zeit ? ', ' + m.klausur.zeit : '') });
      if (sameDay(parseDate(m.lernstart), d) && parseDate(m.lernstart) > heute(data)) out.push({ typ: 'meilenstein', modul: m.id, text: 'Lernstart ' + m.kurz });
      m.meilensteine.forEach(function (x) {
        if (sameDay(parseDate(x.datum), d)) out.push({ typ: 'meilenstein', modul: m.id, text: m.kurz + ': ' + (x.titel || 'Soll ' + x.soll + ' %'), done: !!x.erledigt });
      });
    });
    data.termine.termine.forEach(function (t) {
      var td = parseDate(t.datum), hit = false;
      if (td) hit = sameDay(td, d);
      else if (t.wochentag && !istTodoStr(t.von) && WT.indexOf(t.wochentag) === wd(d)) hit = inRange(d, parseDate(t.von), parseDate(t.bis));
      if (hit) out.push({ typ: t.typ || 'termin', modul: t.modul, text: (t.zeit ? t.zeit + ' ' : '') + t.titel, todo: t.todo });
    });
    data.blocker.blocker.forEach(function (b) {
      if (b.aktiv === false || !b.tage || !b.tage.length || istTodoStr(b.von)) return;
      if (b.tage.indexOf(WT[wd(d)]) >= 0 && inRange(d, parseDate(b.von), parseDate(b.bis))) out.push({ typ: 'blocker', text: b.titel + (b.zeit ? ' ' + b.zeit : '') });
    });
    data.blocker.einsaetze.forEach(function (e, i) {
      if (sameDay(parseDate(e.datum), d)) out.push({ typ: 'einsatz', idx: i, text: e.titel + ' (' + num(+e.stunden || 0, 0) + ' h)' });
    });
    var ord = { klausur: 0, frist: 1, meilenstein: 2, tutorium: 3, termin: 4, einsatz: 5, ecm: 5, blocker: 6 };
    return out.sort(function (a, b) { return (ord[a.typ] == null ? 4 : ord[a.typ]) - (ord[b.typ] == null ? 4 : ord[b.typ]); });
  }

  // ---------------------------------------------------------------- Notenrechner
  function note(m, k) {
    var b = +m.zielnote.best, w = +m.zielnote.worst;
    if (k === 'best') return b;
    if (k === 'worst') return w;
    if (k === 'mitte') return (b + w) / 2;
    return m.erwartet != null && m.erwartet !== '' ? +m.erwartet : (b + w) / 2;
  }
  function notenRechnung(data) {
    var n = data.noten, A = +n.aktuell.schnitt, C = +n.aktuell.cp, T = +(n.schwelle || 1.7);
    var mods = module(data).filter(function (m) { return +m.cp > 0; });
    var S = summe(mods, function (m) { return +m.cp; });
    function gesamt(fn) { return (A * C + summe(mods, function (m) { return +m.cp * fn(m); })) / (C + S); }
    function sem(fn) { return S ? summe(mods, function (m) { return +m.cp * fn(m); }) / S : 0; }
    var labels = { best: 'Best Case', mitte: 'Mitte', worst: 'Worst Case (Zielspanne)', erwartet: 'Deine erwarteten Noten' };
    var szen = ['best', 'mitte', 'worst', 'erwartet'].map(function (k) {
      var fn = function (m) { return note(m, k); }, w = gesamt(fn);
      return { k: k, label: labels[k], semester: sem(fn), gesamt: w, abgeschnitten: abschneiden(w), puffer: T - w, ok: w < T - EPS };
    });
    var noetig = S ? (T * (C + S) - A * C) / S : NaN;
    var nachgeben = mods.map(function (m) {
      var max = null;
      NOTENSKALA.forEach(function (g) {
        var w = gesamt(function (x) { return x === m ? g : note(x, 'erwartet'); });
        if (w < T - EPS) max = g;
      });
      return { m: m, erwartet: note(m, 'erwartet'), max: max };
    });
    var gleicheCp = mods.length && mods.every(function (m) { return +m.cp === +mods[0].cp; });
    var maxSumme = gleicheCp ? (T * (C + S) - A * C) / +mods[0].cp : null;
    var e = szen[3], wc = szen[2];
    var ba = null, b = n.bachelorarbeit;
    if (b && +b.cp > 0) {
      var bcp = +b.cp, bn = +b.note, tot = C + S + bcp;
      var baseE = A * C + summe(mods, function (m) { return +m.cp * note(m, 'erwartet'); });
      var baseW = A * C + summe(mods, function (m) { return +m.cp * note(m, 'worst'); });
      var gE = (baseE + bcp * bn) / tot, gW = (baseW + bcp * bn) / tot;
      ba = {
        cp: bcp, note: bn, gesamt: gE, abgeschnitten: abschneiden(gE), puffer: T - gE, ok: gE < T - EPS,
        gesamtWorst: gW, okWorst: gW < T - EPS, noetig: (T * tot - baseE) / bcp, noetigWorst: (T * tot - baseW) / bcp
      };
    }
    var status, grund;
    if (!e.ok) { status = 'gefaehrdet'; grund = 'Mit deinen erwarteten Noten landest du bei ' + num(e.gesamt, 3) + ' – das ist nicht unter ' + num(T, 2) + '. Ziel so verfehlt.'; }
    else if (!wc.ok) { status = 'knapp'; grund = 'Erwartet ' + num(e.gesamt, 3) + ', aber im Worst Case deiner Zielspannen ' + num(wc.gesamt, 3) + ' – über der Schwelle.'; }
    else if (e.puffer < 0.02) { status = 'knapp'; grund = 'Erwartet ' + num(e.gesamt, 3) + ' → zählt als ' + num(e.abgeschnitten, 1) + ', aber der Puffer zur Schwelle ist nur ' + num(e.puffer, 3) + '.'; }
    else { status = 'im_plan'; grund = 'Erwartet ' + num(e.gesamt, 3) + ' (Puffer ' + num(e.puffer, 3) + '); auch der Worst Case (' + num(wc.gesamt, 3) + ') hält.'; }
    return { A: A, C: C, T: T, S: S, szen: szen, noetig: noetig, maxSumme: maxSumme, nachgeben: nachgeben, ba: ba, status: status, grund: grund, erwartet: e, worst: wc };
  }
  var STATUS_LABEL = { im_plan: 'im Plan', knapp: 'knapp', gefaehrdet: 'gefährdet' };
  function gesamtStatus(data, nr, ba) {
    nr = nr || notenRechnung(data); ba = ba || budgetAnalyse(data);
    var status = nr.status, gruende = [nr.grund];
    var rot = ba.stand.filter(function (s) { return s.ampel === 'rot' || s.bereiche.some(function (b) { return b.ampel === 'rot'; }); });
    if (rot.length) {
      if (status === 'im_plan') status = 'knapp';
      gruende.push('Deutlicher Rückstand in: ' + rot.map(function (s) { return s.m.kurz; }).join(', ') + '.');
    }
    var ueber = ba.stand.filter(function (s) { return s.quote > 1.0001; });
    if (ueber.length) {
      if (status === 'im_plan') status = 'knapp';
      gruende.push('Lernbudget reicht rechnerisch nicht für: ' + ueber.map(function (s) { return s.m.kurz; }).join(', ') + '.');
    }
    return { status: status, label: STATUS_LABEL[status], gruende: gruende };
  }

  // ---------------------------------------------------------------- Warnungen, Risiken, TODOs
  function klausurFolge(ba) {
    return ba.stand.filter(function (s) { return s.klausur; }).sort(function (a, b) { return a.klausur - b.klausur; });
  }
  function ueberlasteteWochen(ba) {
    return ba.wochen.filter(function (w) { return w.auslastung > 1.0001 && w.bedarfSum > 0.5; });
  }
  function kwListe(ws) {
    var out = [], i = 0;
    while (i < ws.length) {
      var j = i;
      while (j + 1 < ws.length && diff(ws[j].mon, ws[j + 1].mon) === 7) j++;
      out.push(i === j ? 'KW ' + ws[i].kw : 'KW ' + ws[i].kw + '–' + ws[j].kw);
      i = j + 1;
    }
    return out.join(', ');
  }
  function warnungen(data, ba, nr) {
    ba = ba || budgetAnalyse(data); nr = nr || notenRechnung(data);
    var out = [];
    if (nr.status !== 'im_plan') out.push({ lvl: nr.status === 'gefaehrdet' ? 'rot' : 'gelb', text: 'Notenziel ' + STATUS_LABEL[nr.status] + ': ' + nr.grund });
    ba.stand.forEach(function (st) {
      var k = st.m.kurz;
      if (st.ampel === 'rot' || st.ampel === 'gelb') out.push({ lvl: st.ampel, text: k + ': Ist ' + pct(st.ist) + ' vs. Soll ' + pct(st.soll) + ' (' + pp(st.abw) + ').' });
      st.bereiche.forEach(function (b) {
        if ((b.ampel === 'rot' || b.ampel === 'gelb') && st.ampel !== b.ampel) out.push({ lvl: b.ampel, text: k + ' ' + b.name + ': Ist ' + pct(b.ist) + ' vs. Soll ' + pct(b.soll) + '.' });
      });
      if (st.quote > 1.0001) out.push({ lvl: 'rot', text: k + ': ' + std(st.rest) + ' Restaufwand, aber nur ' + std(st.fenster) + ' Lernbudget bis zur Klausur (' + pct(st.quote * 100) + ').' });
      else if (st.quote > 0.85) out.push({ lvl: 'gelb', text: k + ': Restaufwand braucht ' + pct(st.quote * 100) + ' des Budgets bis zur Klausur – kaum Puffer.' });
    });
    var ow = ueberlasteteWochen(ba);
    if (ow.length) {
      var mx = Math.max.apply(null, ow.map(function (w) { return w.auslastung; }));
      out.push({ lvl: 'rot', text: 'Überbucht: ' + kwListe(ow) + ' – Bedarf bis ' + pct(mx * 100) + ' des Lernbudgets.' });
    }
    var vp = ba.wochen.filter(function (w) { return w.geplantSum > w.budget + 0.5; });
    if (vp.length) out.push({ lvl: 'gelb', text: 'Mehr Stunden geplant als Budget da ist: ' + kwListe(vp) + '.' });
    var kf = klausurFolge(ba);
    for (var i = 1; i < kf.length; i++) {
      var g = diff(kf[i - 1].klausur, kf[i].klausur);
      if (g <= 7) out.push({ lvl: 'info', text: 'Nur ' + (g - 1) + ' Lerntage zwischen ' + kf[i - 1].m.kurz + ' (' + fmtKurz(kf[i - 1].klausur) + ') und ' + kf[i].m.kurz + ' (' + fmtKurz(kf[i].klausur) + ') – dazwischen nur noch wiederholen.' });
    }
    var rank = { rot: 0, gelb: 1, info: 2 };
    return out.sort(function (a, b) { return rank[a.lvl] - rank[b.lvl]; });
  }

  return {
    NOTENSKALA: NOTENSKALA, STATUS: STATUS, WT: WT, AMPEL_LABEL: AMPEL_LABEL, STATUS_LABEL: STATUS_LABEL,
    parseDate: parseDate, fmt: fmt, fmtKurz: fmtKurz, fmtWt: fmtWt, iso: iso, wd: wd, addDays: addDays, diff: diff, montag: montag,
    sameDay: sameDay, kw: kw, heute: heute, num: num, pct: pct, std: std, norm: norm, module: module, klausurDatum: klausurDatum,
    istProzent: istProzent, modulStand: modulStand, phaseAm: phaseAm, fokusAm: fokusAm, budgetAnalyse: budgetAnalyse, woche: woche,
    tagesEintraege: tagesEintraege, notenRechnung: notenRechnung, warnungen: warnungen
  };
})();
