/*
 * Speicher: gleicht die Daten mit dem eigenen privaten GitHub-Projekt „lern-daten" ab (Datei stand.json).
 * Jede Änderung kommt zuerst in eine Warteliste auf dem Gerät und wird dann gesendet. Hat ein anderes Gerät
 * inzwischen gespeichert, wird dessen Stand geladen und die Warteliste darauf angewendet. So geht nichts verloren.
 */
var Speicher = (() => {
  'use strict';
  const API = 'https://api.github.com', ZUGANG = 'lern-dashboard-schluessel', LAGER = 'lern-dashboard-stand', DATEI = '/contents/stand.json';
  // Besitzer steht in der Adresse der Seite: <name>.github.io
  const PROJEKT = `${API}/repos/${location.hostname.split('.')[0]}/lern-daten`;
  const leer = () => ({ docs: null, sha: '', offen: [] });
  let Z = leer(), zugang = '', privatOk = false, laeuft = false, nochmal = false, uhr, neueDaten = () => {}, neuerStatus = () => {}, zuletzt = '';
  const st = { fehler: '', schlimm: false, zeit: null };
  const kopie = o => JSON.parse(JSON.stringify(o));
  const istObj = o => o && typeof o === 'object' && !Array.isArray(o);

  // ---------------------------------------------------------- Gerät
  function lade() { try { const r = localStorage.getItem(LAGER); if (r) Z = { ...leer(), ...JSON.parse(r) }; } catch { } }
  function sichern() { localStorage.setItem(LAGER, JSON.stringify(Z)); }

  // ---------------------------------------------------------- Änderungen anwenden
  function misch(a, b) { const r = { ...a }; for (const k in b) r[k] = istObj(b[k]) && istObj(r[k]) ? misch(r[k], b[k]) : b[k]; return r; }
  function anwenden(docs, liste) {
    const d = { ...docs };
    for (const o of liste) {
      if (o.art === 'delete') delete d[o.pfad];
      else if (o.art === 'set') d[o.pfad] = o.daten;
      else if (d[o.pfad]) d[o.pfad] = misch(d[o.pfad], o.daten); // auf anderem Gerät Gelöschtes bleibt gelöscht
    }
    return d;
  }
  function melden() {
    if (Z.docs) {
      const alle = {}, d = anwenden(Z.docs, Z.offen), text = JSON.stringify(d);
      if (text !== zuletzt) {
        zuletzt = text;
        for (const p in d) { const i = p.indexOf('/'); (alle[p.slice(0, i)] ||= {})[p.slice(i + 1)] = d[p]; }
        neueDaten(kopie(alle));
      }
    }
    neuerStatus({ ...st, offen: Z.offen.length, laeuft });
  }
  async function schreibe(pfad, art, daten) {
    lade();
    Z.offen.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2), pfad, art, ...(daten ? { daten: kopie(daten) } : {}) });
    try { sichern(); } catch (e) { Z.offen.pop(); throw e; }
    melden(); bald(1500);
  }

  // ---------------------------------------------------------- GitHub
  async function gh(pfad = '', body) {
    const ab = new AbortController(), t = setTimeout(() => ab.abort(), 20000);
    try {
      const r = await fetch(PROJEKT + pfad, { method: body ? 'PUT' : 'GET', body: body && JSON.stringify(body), cache: 'no-store', signal: ab.signal, referrerPolicy: 'no-referrer', headers: { Authorization: 'Bearer ' + zugang, Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const ein = o => { let s = ''; for (const b of new TextEncoder().encode(JSON.stringify(o, null, 1))) s += String.fromCharCode(b); return btoa(s); };
  const aus = t => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, '')), c => c.charCodeAt(0))));
  const text = e => e.text || (e.status === 401 ? 'Der Schlüssel ist ungültig oder abgelaufen. Melde dich ab und mit einem neuen Schlüssel wieder an.'
    : e.status === 403 || e.status === 404 ? 'Der Schlüssel darf nicht auf lern-daten zugreifen oder nicht schreiben.' : e.status ? 'GitHub meldet einen Fehler. Neuer Versuch folgt.' : 'Kein Netz.');
  async function privatPruefen() {
    if (privatOk) return;
    if (!(await gh()).private) throw Object.assign(new Error(), { status: 1, text: 'lern-daten ist öffentlich. Bitte sofort auf privat stellen, es wird nichts gesendet.' });
    privatOk = true;
  }
  function bald(ms) { if (!zugang) return; clearTimeout(uhr); uhr = setTimeout(abgleich, ms); }
  async function abgleich() {
    if (!zugang) return; if (laeuft) { nochmal = true; return; }
    laeuft = true; clearTimeout(uhr); melden();
    const meiner = zugang;
    try {
      await privatPruefen();
      for (let n = 0; ; n++) {
        let r; try { r = await gh(DATEI); } catch (e) { if (e.status === 404) e.text = 'In lern-daten liegt noch kein Stand.'; throw e; }
        lade();
        const senden = Z.offen.slice(); let sha = r.sha, docs = r.sha === Z.sha && Z.docs ? Z.docs : aus(r.content).docs;
        if (senden.length) {
          docs = anwenden(docs, senden);
          try { sha = (await gh(DATEI, { message: 'Vom Lern-Dashboard', content: ein({ v: 1, docs }), sha })).content.sha; }
          catch (e) { if ((e.status === 409 || e.status === 422) && n < 4) { await new Promise(f => setTimeout(f, 500 * (n + 1))); continue; } throw e; } // anderes Gerät war schneller
        }
        if (zugang !== meiner) return; // inzwischen abgemeldet
        lade(); const weg = new Set(senden.map(o => o.id));
        Z = { docs, sha, offen: Z.offen.filter(o => !weg.has(o.id)) }; sichern(); break;
      }
      st.fehler = ''; st.schlimm = false; st.zeit = new Date();
    } catch (e) { st.fehler = text(e); st.schlimm = !!e.status; if (nochmal || Z.offen.length) bald(30000); throw e; }
    finally { laeuft = false; melden(); if (nochmal) { nochmal = false; bald(300); } }
  }
  const leise = () => abgleich().catch(() => {});

  // ---------------------------------------------------------- An- und Abmelden
  async function anmelden(t) {
    zugang = t; privatOk = false; laeuft = false;
    try {
      await abgleich();
      if (!(await gh()).permissions?.push) throw Object.assign(new Error(), { status: 403, text: 'Der Schlüssel darf nur lesen. Er braucht „Contents: Read and write“.' });
      localStorage.setItem(ZUGANG, t);
    } catch (e) { zugang = ''; clearTimeout(uhr); throw new Error(e.status === 401 ? 'Der Schlüssel ist ungültig oder abgelaufen.' : text(e)); }
  }
  function abmelden() { zugang = ''; clearTimeout(uhr); Z = leer(); zuletzt = ''; try { localStorage.removeItem(ZUGANG); localStorage.removeItem(LAGER); } catch { } }
  function start(daten, status) {
    neueDaten = daten; neuerStatus = status;
    try { zugang = localStorage.getItem(ZUGANG) || ''; } catch { }
    if (!zugang) return false;
    lade(); melden(); leise();
    return true;
  }
  document.addEventListener('visibilitychange', () => { if (zugang) leise(); });
  addEventListener('online', leise);
  addEventListener('storage', e => { if (e.key === LAGER && e.newValue) { lade(); melden(); } });
  setInterval(() => { if (!document.hidden) leise(); }, 60000);
  return { start, schreibe, anmelden, abmelden, abgleich: leise, lies: p => { lade(); return anwenden(Z.docs || {}, Z.offen)[p]; }, offen: () => Z.offen.length };
})();
