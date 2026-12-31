/**
 * Το Πορτοφόλι μου — Read-Only HTTPS Receipt QR Lookup (Google Apps Script)
 * =========================================================================
 * 100% Δωρεάν, Read-Only GET lookup σε ελληνικές αποδείξεις (ΑΑΔΕ / Πάροχοι myDATA).
 * Εξάγει ΜΟΝΟ: ΣΥΝΟΛΟ (total), Ημερομηνία (date), Τρόπο Πληρωμής (paymentMethod), Κατάστημα (store).
 *
 * ΟΔΗΓΙΕΣ ΕΓΚΑΤΑΣΤΑΣΗΣ (2 λεπτά):
 * 1. Άνοιξε https://script.google.com/ -> Νέο Έργο ("Portofoli QR Lookup")
 * 2. Κάνε επικόλληση όλο αυτό το αρχείο -> Αποθήκευση
 * 3. Πάνω δεξιά: Ανάπτυξη (Deploy) -> Νέα ανάπτυξη -> Εφαρμογή Ιστού (Web App)
 *    - Εκτέλεση ως: Εγώ (Me)
 *    - Ποιος έχει πρόσβαση: Οποιοσδήποτε (Anyone)
 * 4. Αντέγραψε το URL (https://script.google.com/macros/s/.../exec)
 * 5. Επικόλλησέ το στο Πορτοφόλι μου -> ☁️ Cloud -> Read-Only HTTPS QR Lookup!
 */

var ALLOWED_DOMAINS = [
  'aade.gr',
  'gsis.gr',
  'einvoicing.gr',
  'epsilonnet.gr',
  'softone.gr',
  'entersoft.gr',
  'impact.gr',
  'viva.com',
  'vivawallet.com',
  'simplycloud.gr',
  'oxygen.gr',
  'invoicemaker.gr',
  'myprovider.gr',
  'prosvasis.gr',
  'retailpro.gr',
  'sklavenitis.gr',
  'ab.gr',
  'lidl.gr',
  'masoutis.gr',
  'mymarket.gr'
];

function isAllowedReceiptUrl(urlStr) {
  if (!urlStr || !/^https:\/\//i.test(urlStr)) return false;
  var m = urlStr.match(/^https:\/\/([^\/:?#]+)/i);
  if (!m) return false;
  var host = m[1].toLowerCase();
  for (var i = 0; i < ALLOWED_DOMAINS.length; i++) {
    var d = ALLOWED_DOMAINS[i];
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
}

function stripAccentsGr(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ς/g, 'σ');
}

function parseGrAmount(str) {
  var c = String(str || '').replace(/[€\s]/g, '');
  if (!c) return 0;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(c)) return Number(c.replace(/\./g, '').replace(',', '.')) || 0;
  if (c.indexOf(',') !== -1 && c.indexOf('.') === -1) return Number(c.replace(',', '.')) || 0;
  return Number(c.replace(',', '.')) || 0;
}

function extractReceiptFieldsFromText(rawText) {
  var clean = String(rawText || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&euro;/gi, '€')
    .replace(/\r/g, '\n');
  var lines = clean.split('\n').map(function(l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  var normAll = stripAccentsGr(lines.join('\n'));

  // 1. Total strictly from ΣΥΝΟΛΟ / ΠΛΗΡΩΤΕΟ line
  var total = 0;
  var numRe = /(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/g;
  for (var i = lines.length - 1; i >= 0; i--) {
    var ln = lines[i];
    var nl = stripAccentsGr(ln);
    if (/(?:τελικο\s*συνολο|πληρωτεο|συνολικη\s*αξια|συνολο\s*(?:πληρωμησ|αποδειξησ|παραστατικου)?\b)/.test(nl) && !/υποσυνολο|καθαρη\s*αξια|φπα/.test(nl)) {
      var ms = ln.match(numRe);
      if (ms && ms.length) {
        var v = parseGrAmount(ms[ms.length - 1]);
        if (v > 0 && v < 100000) { total = v; break; }
      }
      if (i + 1 < lines.length) {
        var ms2 = lines[i + 1].match(numRe);
        if (ms2 && ms2.length) {
          var v2 = parseGrAmount(ms2[ms2.length - 1]);
          if (v2 > 0 && v2 < 100000) { total = v2; break; }
        }
      }
    }
  }

  // 2. Payment Method
  var paymentMethod = '';
  if (/\biris\b/.test(normAll)) paymentMethod = 'IRIS';
  else if (/καρτ|visa|mastercard|maestro|eftpos|\bpos\b|πιστωτικ|χρεωστικ|contactless/.test(normAll)) paymentMethod = 'Κάρτα';
  else if (/εμβασμ|καταθεσ|τραπεζ/.test(normAll)) paymentMethod = 'Κατάθεση';
  else if (/μετρητ|\bcash\b/.test(normAll)) paymentMethod = 'Μετρητά';

  // 3. Date (YYYY-MM-DD)
  var date = '';
  var dm = clean.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](20\d{2})\b/);
  if (dm) {
    date = dm[3] + '-' + ('0' + dm[2]).slice(-2) + '-' + ('0' + dm[1]).slice(-2);
  } else {
    var isoM = clean.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (isoM) date = isoM[1];
  }

  // 4. Store / Issuer (best-effort)
  var store = '';
  for (var s = 0; s < Math.min(lines.length, 15); s++) {
    var cand = lines[s];
    var nc = stripAccentsGr(cand);
    if (cand.length >= 4 && cand.length <= 55 && !/αποδειξ|ααδε|mydata|ημερομην|α\.?φ\.?μ|https?:|συνολο/.test(nc)) {
      if (/(?:α\.?ε\.?|ε\.?π\.?ε\.?|ι\.?κ\.?ε\.?|ο\.?ε\.?|σουπερ|μαρκετ|πρατηρ|φαρμακ|κρεοπωλ|καφε)/.test(nc)) {
        store = cand;
        break;
      }
    }
  }

  return { total: Math.round(total * 100) / 100, paymentMethod: paymentMethod, date: date, store: store };
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    var url = (e && e.parameter && e.parameter.url) ? String(e.parameter.url).trim() : '';
    if (!isAllowedReceiptUrl(url)) {
      return jsonOut({ ok: false, error: 'URL not in allowed receipt domains (HTTPS only)' });
    }
    var resp = UrlFetchApp.fetch(url, {
      method: 'get',
      followRedirects: true,
      muteHttpExceptions: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PortofoliReadOnlyLookup/1.0)' }
    });
    var code = resp.getResponseCode();
    if (code < 200 || code >= 400) {
      return jsonOut({ ok: false, error: 'HTTP ' + code });
    }
    var text = resp.getContentText('UTF-8');
    var parsed = extractReceiptFieldsFromText(text);
    return jsonOut({
      ok: Boolean(parsed.total > 0 || parsed.paymentMethod),
      total: parsed.total,
      paymentMethod: parsed.paymentMethod,
      date: parsed.date,
      store: parsed.store
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
