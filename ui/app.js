(function () {
"use strict";
  var KEYWORD = /(password|passwd|pwd|secret|api[_ -]?key|סיסמ[הא])\s*[:=\-]?\s*\S+/i;
  var USERPASS = /\b(admin|administrator|root|user|username)\b\s*[:=]?\s+\S{4,}/i;
  function secretToken(t) {
    if (t.length < 8) return false;
    if (/^https?:|^\d+(\.\d+){3}/.test(t)) return false;
    if (/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}/.test(t)) return false;
    if (/[#@$%!&*^+=]/.test(t) && /[A-Za-z]/.test(t) && /\d|[A-Z]/.test(t) && !/[>()]/.test(t)) return true;
    return t.length >= 12 && /^[A-Za-z0-9]+$/.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t) && /\d/.test(t);
  }
  function looksSecret(line) {
    return KEYWORD.test(line) || USERPASS.test(line) || line.split(/\s+/).some(secretToken);
  }
 

  function validIP(tok) {
    var m = /^((?:\d{1,3}\.){3}\d{1,3})(\/\d{1,2})?(:\d+)?$/.exec(tok);
    return !!m && m[1].split('.').every(function (o) { return +o <= 255; });
  }
  function normPhone(p) {
    p = p.replace(/[\s\-()]/g, '');
    if (/^\+?972/.test(p)) p = '0' + p.replace(/^\+?972/, '');
    return p;
  }
  function normMac(tok) {
    var h = tok.replace(/[:\-.]/g, '');
    if (/^[0-9a-f]{12}$/i.test(h)) return h.toUpperCase().replace(/(..)(?=.)/g, '$1:');
    return tok;
  }

  function tokens(line) { return line.split(/\t+/).map(function (s) { return s.trim(); }).filter(Boolean); }
 
  function parseCard(raw) {
    var skipped = 0;
    var lines = raw.replace(/\r/g, '').split('\n');
 
    /* drop the value line that sits right before a bare "עוד" label, and any secret-looking line */
    var keep = [];
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var tk = tokens(ln);
      var next = lines[i + 1] !== undefined ? lines[i + 1].trim() : '';
      if (tk.length && tk[tk.length - 1] === 'עוד') { skipped++; continue; }
      if (next === 'עוד') { skipped++; continue; }
      if (looksSecret(ln)) { skipped++; continue; }
      keep.push(ln);
    }
    lines = keep;
    var txt = lines.join('\n');
    var res = {}, dev = {};
 
    var first = (lines.filter(function (l) { return l.trim(); })[0] || '').trim();
    var fm = /^(.*?)\s*[|–—-]+\s*(\d{7,10})\s*$/.exec(first);
    if (fm) { res.company = fm[1].trim(); res.cid = fm[2]; }
 
    lines.forEach(function (l) {
      var t = l.trim();
      if (/^שם\s*[\t:]/.test(t)) {
        var names = t.replace(/^שם\s*[\t:]*/, '').split(/[\t,]+/).map(function (s) { return s.trim(); }).filter(Boolean);
        if (names.length) res.caller = names.join(', ');
      }
      if (/טלפון/.test(t)) {
        var ph = t.match(/(?:\+?972[\s\-]?|\b0)\d[\d\-\s]{7,11}\d/g);
        if (ph) res.phone = ph.map(normPhone).join(', ');
      }
      if (/\bBan\b/i.test(t)) { var b = /\d{5,}/.exec(t); if (b) res.ban = b[0]; }
      var nv = /\bNV\d+/i.exec(t); if (nv) res.nv = nv[0].toUpperCase();
      if (/PSID/i.test(t)) { var p = /\d{5,}/.exec(t); if (p) res.psid = p[0]; }
      if (/פני+ה/.test(t)) { var q = /\d{5,}/.exec(t); if (q) res.pnia = q[0]; }
      if (/קוד קו/.test(t)) { var cl = t.match(/\d{8,12}/g); if (cl) res.line = (res.line ? res.line + ', ' : '') + cl.join(', '); }
      if (/^סוג\s*[\t:]/.test(t)) {
        var ty = t.replace(/^סוג\s*[\t:]*/, '').split('\t')[0].trim().toLowerCase();
        if (/סנטריקס|centrex/.test(ty)) res.infra = 'סנטריקס';
        else if (/אינטרנט|internet/.test(ty)) res.infra = 'אינטרנט';
        else if (/sip/.test(ty)) res.infra = 'SIP';
        else if (/pri/.test(ty)) res.infra = 'PRI';
        else if (/סיב|fiber|fibre/.test(ty)) res.infra = 'סיב אופטי';
        else if (ty) res.infra = 'אחר';
      }
      if (/^מיקום\s*[\t:]/.test(t)) { var lc = t.replace(/^מיקום\s*[\t:]*/, '').trim(); if (lc) dev.loc = lc; }
      if (/^נוסף\s*[\t:]/.test(t)) {
        var pt = /פורט\s*(\d+)/.exec(t); if (pt) dev.port = pt[1];
        var lid = /location\s*(\d+)/i.exec(t); if (lid) dev.locid = lid[1];
      }
    });
 
    var dn = /\b(CUST-[A-Z0-9-]+)\b/.exec(txt) || /\b(\d{4,6}-ETX[\w-]*)\b/.exec(txt);
    if (dn) dev.name = dn[1];
 
    var hdrIdx = -1;
    lines.forEach(function (l, idx) { if (hdrIdx < 0 && /פרטי מכשיר/.test(l)) hdrIdx = idx; });
    var devTxt = hdrIdx >= 0 ? lines.slice(hdrIdx + 1).join('\n') : '';
    var ips = devTxt.match(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g);
    if (ips) dev.ip = ips.filter(function (x, i2) { return ips.indexOf(x) === i2; }).join(' / ');
 
    function valuesBefore(labelRe) {
      for (var j = 0; j < lines.length; j++) {
        var tkj = tokens(lines[j]);
        if (!tkj.length) continue;
        if (labelRe.test(tkj[tkj.length - 1])) {
          if (tkj.length > 1) return tkj.slice(0, -1);
          for (var k = j - 1; k >= 0; k--) {
            if (lines[k].trim()) { var prev = tokens(lines[k]); if (prev.length && !/(IP|דגם|MAC|SN)$/i.test(prev[prev.length - 1]) ) return prev; break; }
          }
        }
      }
      return [];
    }
    var model = valuesBefore(/^דגם$/);
    if (model.length) dev.model = model.join(' / ');
    var mac = valuesBefore(/^MAC\s*[\\\/]\s*SN$/i);
    if (mac.length) dev.mac = mac.map(normMac).join(' / ');
 
    if (dev.locid) dev.loc = (dev.loc ? dev.loc + ', ' : '') + 'location ' + dev.locid;
    return { res: res, dev: dev, skipped: skipped };
  }
 
 
  /* ---------- CRM "360" page paste (JET account-details): label on one line, value on the next ---------- */
  function isJet(raw) { return /מזהה חשבון|היררכיה אירגונית|מסך 360/.test(raw); }
  function parseJet(raw) {
    var L = raw.replace(/\r/g, '').split('\n'), res = {}, dev = {}, skipped = 0;
    var T = L.map(function (x) { return x.trim(); }).filter(Boolean);
    function after(re) { for (var i = 0; i < T.length - 1; i++) if (re.test(T[i])) return T[i + 1]; return ''; }
    var co = after(/^שם חשבון$/); if (co) res.company = co;
    var id = after(/^מס' זהות$/); if (/^\d{5,}$/.test(id)) res.cid = id;
    T.forEach(function (t) {
      var b = /^(\d{5,})\s*-\s*BAN$/i.exec(t); if (b && !res.ban) res.ban = b[1];
      var n = /^(NV\d+)\s*-\s*NV/i.exec(t); if (n && !res.nv) res.nv = n[1].toUpperCase();
      if (!res.addr && /^.+,.+\s\d{5,7}$/.test(t) && !/\d{1,2}:\d{2}/.test(t)) res.addr = t;
    });
    /* caller name/phone are NOT read: they differ per call and are entered by hand */
    return { res: res, dev: dev, skipped: skipped };
  }
 

  var PH = '(?:\\+972[-\\s]?|0)(?:5\\d|[23489]|7\\d)[-\\s]?\\d{3}[-\\s]?\\d{4}';
  var HW = '([\\u0590-\\u05FF\'"״]+(?:\\s[\\u0590-\\u05FF\'"״]+){0,2})';
  function extractFree(raw) {
    var r = {}, m, t = raw;
    function first(re) { var x = re.exec(t); return x ? x[1].trim() : ''; }
    if ((m = /\bHD\s*[-:#]?\s*(\d{5,})/i.exec(t))) r.hd = 'HD' + m[1];
    if ((m = first(/\bBAN\s*[:\-#]?\s*(\d{6,})/i))) r.ban = m;
    if ((m = /\b(NV\s*\d{4,})\b/i.exec(t))) r.nv = m[1].replace(/\s+/g, '').toUpperCase();
    if ((m = first(/\bPSID\s*[:\-#]?\s*(\d{4,})/i))) r.psid = m;
    if ((m = first(/(?:מספר\s+)?(?:פנייה|פניה|פנית פיפלסופט|פנית)\s*[:\-#]?\s*(\d{5,})/))) r.pnia = m;
    if ((m = first(/קרמר\s*[:\-#]?\s*(\d{3,})/))) r.kramer = m;
    if ((m = first(/ח["״\']?פ\s*[:\-]?\s*(\d{8,9})/))) r.cid = m;
    if ((m = first(/(?:שם\s+)?(?:הלקוח|לקוח|החברה|חברה|העסק|עסק)\s*[:\-]\s*([^\n,;(]+)/))) r.company = m.replace(/\s+$/, '');
    if ((m = first(new RegExp('(?:שם\\s+)?(?:הפונה|פונה|מדבר(?:ת)? עם|דיברתי עם|איש קשר בחברה)\\s*[:\\-]?\\s*' + HW)))) r.caller = m;
    if ((m = first(new RegExp('(?:טלפון|נייד|פלאפון|סלולרי|טל\'?)\\s*[:\\-]?\\s*(' + PH + ')')))) r.phone = m;
    if ((m = first(/כתובת(?:\s+מלאה)?\s*[:\-]\s*([^\n]+)/))) r.addr = m;
    var lines = [], re = /קוד\s*קו\s*[:\-]?\s*(0\d[\d\-]{6,10})/g;
    while ((m = re.exec(t))) lines.push(m[1]);
    var ips = t.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [], macs = t.match(/\b(?:[0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}\b/g) || [];
    return { res: r, lines: lines, ip: ips[0] || '', mac: macs[0] || '' };
  }

  var CP = ['s_complaint'], PR = ['s_checks'], CO = ['company'], HDc = ['hd'], KR = ['kramer'], LN = ['line'], AG = ['agent'], CP2 = ['@contacts'], ADR = ['addr'], NV = ['nv'];
  var TEMPL = {
    radio: { n: 'רדיו / אתרים (תיאום טכנאי Remedy)', f: [
      { l: 'מספר תקלה (HD)', c: HDc }, { l: 'איש קשר', c: CP2 }, { l: 'מספר לקוח (קרמר)', c: KR }, { l: 'שם לקוח', c: CO },
      { l: 'מספר עורק' }, { l: 'סוג רדיו באתר מזין' }, { l: 'אלמנט מזין + IP' }, { l: 'מספר סלוט תקול' }, { l: 'כתובת אתר מזין', t: 'ta' },
      { l: 'סוג רדיו באתר מוזן' }, { l: 'אלמנט מוזן + IP' }, { l: 'כתובת אתר מוזן', t: 'ta' },
      { l: 'מה הלקוח חווה', c: CP }, { l: 'תאריך אחרון תקין' }, { l: 'האם היה שינוי' }, { l: 'דיבאג שבוצע', c: PR },
      { l: 'הערות טופס בית לקוח', t: 'ta' }, { l: 'פרטי נציג פותח (שם ונייד)', c: AG }, { l: 'כללי', t: 'ta' } ] },
    home: { n: 'בית לקוח', f: [
      { l: 'מס\' תקלה (HD)', c: HDc }, { l: 'קוד קו', c: LN }, { l: 'איש קשר + טלפון', c: CP2 }, { l: 'מספר לקוח (קרמר)', c: KR },
      { l: 'שם לקוח', c: CO }, { l: 'כתובת מלאה', c: ADR }, { l: 'סוג תקלה מול צוות בית לקוח' }, { l: 'מיקום ארון' }, { l: 'מיקום הזנת חשמל' },
      { l: 'הערות טופס בית לקוח', t: 'ta' }, { l: 'כללי', t: 'ta' } ] },
    shus: { n: 'טכנאי שוס / NV', f: [
      { l: 'שם הלקוח', c: CO }, { l: 'מספר לקוח', c: NV }, { l: 'שם איש קשר', c: ['caller'] }, { l: 'טלפון איש קשר', c: ['phone'] },
      { l: 'קוד קו', c: LN }, { l: 'תיבה', c: ['@box'] }, { l: 'תג', c: ['@tag'] }, { l: 'מיקום תיבה', c: ['@boxloc'] },
      { l: 'תיאור תקלה', c: CP }, { l: 'תיאור דיבאג שבוצע', c: PR }, { l: 'בדיקה חשמלית' }, { l: 'גישה', c: ['@access'] },
      { l: 'ציוד קיים', c: ['@model'] }, { l: 'סיריאלי', c: ['@serial'] } ] },
    advance: { n: 'הקדמת טכנאי', f: [
      { l: 'שם החברה / העסק', c: CO }, { l: 'מספר לקוח', c: NV }, { l: 'מס\' ביקור טכנאי' }, { l: 'PSID / BAN', c: ['psid', 'ban'] },
      { l: 'כתובת מדויקת', c: ADR }, { l: 'עדיפות להגעה' }, { l: 'טלפון זמין של איש קשר', c: ['phone'] },
      { l: 'קוד קו', c: LN }, { l: 'למתי מתואם ב-IIP' }, { l: 'למתי להקדים' }, { l: 'מס\' טלפון נוסף' } ] },
    cntrx: { n: 'טכנאי CNTRX', f: [
      { l: 'כל המרכזיה מושבתת?', o: ['', 'כן', 'לא'] }, { l: 'שם הלקוח', c: CO }, { l: 'מספר לקוח', c: NV },
      { l: 'שם איש קשר', c: ['caller'] }, { l: 'טלפון איש קשר', c: ['phone'] }, { l: 'שעות עבודה' }, { l: 'כתובת', c: ADR },
      { l: 'סוג נתב ו-SN', c: ['@model', '@serial'] }, { l: 'גישה לנתב', c: ['@access'] },
      { l: 'מה התקלה (בקצרה)', c: CP }, { l: 'מה טיפול שבוצע (בקצרה)', c: PR }, { l: 'תמסורת / DSL', c: ['@dsl'] } ] },
    shustbl: { n: 'טבלת שוס למילוי', f: [
      { l: 'אחראי תמיכה / סושי / מנהל / פרויקטור שוס המאשר' }, { l: 'שם הלקוח', c: CO }, { l: 'מספר לקוח NV / סלקום', c: NV },
      { l: 'מספר פנית פיפלסופט', c: ['pnia'] }, { l: 'שם איש קשר', c: ['caller'] }, { l: 'טלפון איש קשר', c: ['phone'] },
      { l: 'כתובת לתאום (עיר, רחוב, מספר)', c: ADR }, { l: 'קוד קו', c: LN }, { l: 'תיבה', c: ['@box'] }, { l: 'פורט', c: ['@port'] },
      { l: 'מיקום התיבה', c: ['@boxloc'] }, { l: 'מהות התקלה', c: CP }, { l: 'דיבאג שבוצע כבר', c: PR }, { l: 'גישה', c: ['@access'] },
      { l: 'מה הציוד הקיים של הלקוח?', c: ['@model'] }, { l: 'האם נדרש להצטייד בנתב עסקי', o: ['', 'כן', 'לא'] } ] },
    abuse: { n: 'דואר / Abuse', f: [
      { l: 'סוג פנייה', o: ['', 'הגדרות והרשאות', 'פניית ABUSE', 'פניית לקוח', 'תלונה על לקוח'] },
      { l: 'סיבת פנייה', o: ['', 'anti-spam', 'Hack / port scan', 'Spam', 'Spoof', 'Virus', 'הטרדות', 'חסימת קבלת דואר מצד ג\'', 'חסימת שליחת דואר לצד ג\'', 'חסימת גלישה', 'ייעוץ', 'רשימה שחורה - שרת לקוח', 'Open proxy', 'אירוח אתר phishing', 'SMTP AUTH'] },
      { l: 'שם לקוח', c: CO }, { l: 'מספר לקוח', c: NV }, { l: 'איש קשר', c: CP2 }, { l: 'פירוט', c: CP } ] },
    trans: { n: 'העברה לצוות תמסורות', f: [
      { l: 'מספר תקלה (HD)', c: HDc }, { l: 'מספר לקוח (קרמר)', c: KR }, { l: 'שם לקוח', c: CO }, { l: 'איש קשר + טלפון', c: CP2 },
      { l: 'כתובת', c: ADR }, { l: 'קוד קו', c: LN }, { l: 'מספר עורק' }, { l: 'תמסורת / DSL', c: ['@dsl'] }, { l: 'תיבה', c: ['@box'] }, { l: 'פורט', c: ['@port'] },
      { l: 'סוג תקלה', o: ['', 'ניתוקים', 'אין סנכרון', 'איטיות', 'תקלת סיב', 'אחר'] },
      { l: 'תיאור תקלה', c: CP }, { l: 'בדיקות / דיבאג שבוצע', c: PR }, { l: 'גישה', c: ['@access'] }, { l: 'פרטי נציג פותח', c: AG } ] },
    cell: { n: 'העברה לצוות סלולר', f: [
      { l: 'מספר תקלה (HD)', c: HDc }, { l: 'מספר לקוח (קרמר)', c: KR }, { l: 'שם לקוח', c: CO }, { l: 'איש קשר + טלפון', c: CP2 },
      { l: 'מספר/י סלולר מושפעים' }, { l: 'סוג שירות', o: ['', 'שיחות', 'גלישה', 'SMS', 'נדידה', 'SIM / eSIM', 'אחר'] },
      { l: 'מכשיר / דגם' }, { l: 'מתי התחילה התקלה' }, { l: 'תיאור תקלה', c: CP }, { l: 'בדיקות / דיבאג שבוצע', c: PR }, { l: 'פרטי נציג פותח', c: AG } ] }
  };

/* ======================= core: util, host bridge, store ======================= */
var TKEYS = Object.keys(TEMPL);
var BOOT = window.__BOOT || null, HOST = !!BOOT;
var USERNAME = (BOOT && BOOT.user) || 'user';

function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
function nowIso() { return new Date().toISOString(); }
function todayStr() { var n = new Date(); return n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate()); }
function fmtDT(iso) {
  if (!iso) return '';
  var d = new Date(iso); if (isNaN(d)) return String(iso);
  return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function fmtD(s) { if (!s) return ''; var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return m ? m[3] + '.' + m[2] + '.' + m[1] : s; }
function localDate(iso) { var d = new Date(iso); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function isArr(x) { return Object.prototype.toString.call(x) === '[object Array]'; }
function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
function trim(v) { return v == null ? '' : String(v).trim(); }

/* tiny DOM builder: h('div', {class:'x', onclick:fn}, child, [children], 'text') */
function h(tag, a) {
  var e = document.createElement(tag);
  a = a || {};
  Object.keys(a).forEach(function (k) {
    var v = a[k];
    if (v == null || v === false) return;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  });
  function add(c) {
    if (c == null || c === false) return;
    if (isArr(c)) { c.forEach(add); return; }
    e.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  for (var i = 2; i < arguments.length; i++) add(arguments[i]);
  return e;
}
function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }

var toastTimer = null;
function toast(msg, ms) {
  var t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, ms || 3500);
}

function modal(title, body, buttons) {
  var bg = h('div', { class: 'modalbg' });
  function close() { if (bg.parentNode) bg.parentNode.removeChild(bg); }
  var acts = h('div', { class: 'acts' }, (buttons || []).map(function (b) {
    return h('button', { class: b.cls || 'sec', type: 'button', onclick: function () { if (!b.fn || b.fn() !== false) close(); } }, b.label);
  }));
  var box = h('div', { class: 'modal' }, h('h3', {}, title), body, acts);
  bg.appendChild(box);
  bg.addEventListener('mousedown', function (e) { if (e.target === bg) close(); });
  document.body.appendChild(bg);
  var first = $('input,select,textarea', box); if (first) first.focus();
  return close;
}
function confirmBox(title, text, okLabel, fn, danger) {
  modal(title, h('p', {}, text), [{ label: okLabel || 'אישור', cls: danger ? 'danger' : 'prim', fn: function () { fn(); } }, { label: 'ביטול' }]);
}

/* ---------- host bridge ---------- */
function post(path, obj, cb) {
  var x = new XMLHttpRequest();
  x.open('POST', '/api/' + path);
  x.setRequestHeader('X-Token', (BOOT && BOOT.token) || '');
  x.setRequestHeader('Content-Type', 'application/json');
  x.onload = function () { var r = null; try { r = JSON.parse(x.responseText); } catch (e) {} if (r && r.locked && window.onLocked) window.onLocked(); cb(r || { ok: false, err: 'HTTP ' + x.status + ' ' + String(x.responseText || '').slice(0, 150) }); };
  x.onerror = function () { cb({ ok: false, err: 'connection to the app failed (' + path + ')' }); };
  x.send(JSON.stringify(obj || {}));
}
function postP(path, obj) { return new Promise(function (res) { post(path, obj, res); }); }

var KVmem = (BOOT && BOOT.kv) || {};
var KV = {
  get: function (k, def) {
    var v = null;
    if (HOST) v = Object.prototype.hasOwnProperty.call(KVmem, k) ? KVmem[k] : null;
    else { try { v = localStorage.getItem('dl_' + k); } catch (e) {} }
    if (v == null) return def;
    try { return JSON.parse(v); } catch (e) { return def; }
  },
  set: function (k, val) {
    var s = JSON.stringify(val);
    if (HOST) { if (KVmem[k] === s) return; KVmem[k] = s; post('kv', { k: k, v: s }, function () {}); }
    else { try { localStorage.setItem('dl_' + k, s); } catch (e) {} }
  },
  del: function (k) {
    if (HOST) { if (!Object.prototype.hasOwnProperty.call(KVmem, k)) return; delete KVmem[k]; post('kv', { k: k, v: null }, function () {}); }
    else { try { localStorage.removeItem('dl_' + k); } catch (e) {} }
  }
};
if (HOST) setInterval(function () { post('ping', {}, function () {}); }, 15000);

/* ---------- constants ---------- */
var STATUSES = ['חדש', 'בטיפול', 'ממתין ללקוח', 'ממתין לגורם אחר', 'נפתר', 'סגור'];
var BOARD_COLS = ['חדש', 'בטיפול', 'ממתין ללקוח', 'ממתין לגורם אחר', 'נפתר'];
var PRIORITIES = [['P1', 'P1 קריטי'], ['P2', 'P2 גבוה'], ['P3', 'P3 בינוני'], ['P4', 'P4 נמוך']];
var TEAMS = ['Telewan', 'Synergy', 'TOP', 'VIP'];
var CATEGORIES = ['סנטריקס', 'SIP', 'PRI', 'סיב אופטי', 'אינטרנט', 'רדיו / אתרים', 'דואר / Abuse', 'סלולר', 'אחר'];
var OUTCOMES = ['נפתר', 'הועבר לשירות', 'הועבר להסלמה', 'לקוח לא זמין', 'לא נמצאה תקלה', 'ממתין להמשך בדיקה'];
var REASONS = ['תקלה מעבר לסמכות הצוות', 'ניתוב שגוי בנתב השיחות', 'נדרש טכנאי שטח', 'נדרש צוות תמסורות', 'פנייה לא טכנית', 'אחר'];
var LN_TYPES = ['תמסורת', 'DSL', 'תמסורת P2P', 'חיבור VPN', 'אחר'];
var LN_USES = ['טלפוניה', 'אינטרנט', 'אחודה', 'אחר'];
var JR_KINDS = { comment: 'הערה', call: 'שיחה עם לקוח', tech: 'פעולה טכנית', change: 'שינוי', system: 'מערכת' };
var DEFAULT_SLA = { P1: 4, P2: 8, P3: 24, P4: 72 };
var FIELD_LABELS = { title: 'כותרת', status: 'סטטוס', priority: 'עדיפות', team: 'צוות', category: 'סוג', assignee: 'נציג', outage: 'מרכזייה מושבתת',
  follow: 'מעקב', company: 'חברה', cid: 'ח"פ', caller: 'פונה', phone: 'טלפון', ban: 'BAN', nv: 'NV', psid: 'PSID', kramer: 'קרמר', addr: 'כתובת',
  pnia: 'פנייה', asm: 'אסמכתא', hd: 'HD', outcome: 'תוצאה', nps: 'המלצה', handoffKey: 'העברה', hreason: 'סיבת העברה', hto: 'הועבר אל' };
var CLOSED = { 'נפתר': 1, 'סגור': 1 };

function slaHours() { var s = KV.get('sla', null) || {}; var o = {}; Object.keys(DEFAULT_SLA).forEach(function (k) { o[k] = +s[k] > 0 ? +s[k] : DEFAULT_SLA[k]; }); return o; }
var CUR = null; /* logged-in user {name, team}; null in plain-browser mode */
function agentName() { return (CUR && CUR.name) || trim(KV.get('agent', '')) || USERNAME; }
function myTeam() { return (CUR && CUR.team) || ''; }

/* ---------- store: append-only events, state rebuilt in memory ---------- */
var S = { ticket: {}, kb: {}, cust: {}, line: {}, dev: {}, jr: {} };
var JRIDX = null, EVENT_COUNT = 0, BAD_LINES = 0;

function applyEv(ev) {
  var m = S[ev.e]; if (!m || !ev.k) return;
  if (ev.op === 'del') { if (m[ev.k]) m[ev.k]._del = ev.t; return; }
  var o = m[ev.k];
  if (!o) { o = m[ev.k] = { id: ev.k, created: ev.t }; }
  var f = ev.f || {};
  Object.keys(f).forEach(function (k) { o[k] = f[k]; });
  if (o._del) delete o._del;
  o.updated = ev.t;
}
function vals(map) { return Object.keys(map).map(function (k) { return map[k]; }).filter(function (o) { return !o._del; }); }
function nextId(prefix, map, width) {
  var max = 0;
  Object.keys(map).forEach(function (k) { if (k.indexOf(prefix) === 0) { var n = parseInt(k.slice(prefix.length), 10); if (n > max) max = n; } });
  var s = String(max + 1); while (s.length < width) s = '0' + s;
  return prefix + s;
}

var writeQ = Promise.resolve();
var writeFailed = false;
function setSaveBanner(bad) {
  writeFailed = bad;
  var b = $('#savebar'); if (b) { b.hidden = !bad; }
}
function commit(evs) {
  evs.forEach(function (ev) { ev.t = ev.t || nowIso(); ev.u = ev.u || agentName(); applyEv(ev); EVENT_COUNT++; });
  JRIDX = null;
  var lines = evs.map(function (e) { return JSON.stringify(e); });
  if (HOST) {
    writeQ = writeQ.then(function () { return postP('append', { lines: lines }); }).then(function (r) { setSaveBanner(!(r && r.ok)); if (!(r && r.ok)) toast('שמירה נכשלה: ' + ((r && r.err) || 'אין תשובה מהתוכנה')); });
  } else {
    var all = KV.get('events', []); KV.set('events', all.concat(lines));
  }
  refreshBadges();
}

function loadAll() {
  var loader = HOST ? postP('load', {}).then(function (r) { return r && r.ok ? r.text : null; }) : Promise.resolve((KV.get('events', []) || []).join('\n'));
  return loader.then(function (text) {
    if (text == null) { setSaveBanner(true); text = ''; }
    S = { ticket: {}, kb: {}, cust: {}, line: {}, dev: {}, jr: {} }; EVENT_COUNT = 0; BAD_LINES = 0;
    text.split('\n').forEach(function (l) {
      l = l.trim(); if (!l) return;
      try { var ev = JSON.parse(l); applyEv(ev); EVENT_COUNT++; } catch (e) { BAD_LINES++; }
    });
    JRIDX = null;
  });
}

function journalOf(tid) {
  if (!JRIDX) {
    JRIDX = {};
    vals(S.jr).forEach(function (j) { (JRIDX[j.tk] = JRIDX[j.tk] || []).push(j); });
    Object.keys(JRIDX).forEach(function (k) { JRIDX[k].sort(function (a, b) { return a.created < b.created ? 1 : -1; }); });
  }
  return JRIDX[tid] || [];
}
function addJr(tid, kind, text, extra) {
  var f = { tk: tid, kind: kind, text: text, by: agentName() };
  if (extra) Object.keys(extra).forEach(function (k) { f[k] = extra[k]; });
  commit([{ e: 'jr', k: 'j' + uid(), op: 'put', f: f }]);
}

/* ---------- SLA / dates ---------- */
function slaDue(t) {
  if (!t || !t.created) return null;
  var hrs = slaHours()[t.priority || 'P3'];
  return new Date(new Date(t.created).getTime() + hrs * 3600000);
}
function isOpen(t) { return !CLOSED[t.status]; }
function slaBreached(t) { if (!isOpen(t)) return false; var d = slaDue(t); return d && Date.now() > d.getTime(); }
function nowStr() { var n = new Date(); return todayStr() + ' ' + pad(n.getHours()) + ':' + pad(n.getMinutes()); }
function followOverdue(t) { var f = t.follow; return !!(isOpen(t) && f && (f.length > 10 ? f < nowStr() : f < todayStr())); }
function followToday(t) { return !!(isOpen(t) && t.follow && t.follow.slice(0, 10) === todayStr() && !followOverdue(t)); }
function fmtF(s) { return s ? fmtD(s) + (s.length > 10 ? ' ' + s.slice(11, 16) : '') : ''; }

/* ---------- CMDB sync (fill-empty only, never overwrites what you edited in the CMDB) ---------- */
function findCust(f) {
  var a = vals(S.cust), x;
  if (f.ban) { x = a.filter(function (c) { return c.ban === f.ban; })[0]; if (x) return x; }
  if (f.cid) { x = a.filter(function (c) { return c.cid === f.cid; })[0]; if (x) return x; }
  if (f.company) { x = a.filter(function (c) { return c.company === f.company; })[0]; if (x) return x; }
  return null;
}
function findDev(d) {
  var a = vals(S.dev), x, mac = trim(d.mac).toUpperCase();
  if (mac) { x = a.filter(function (v) { return trim(v.mac).toUpperCase() === mac; })[0]; if (x) return x; }
  if (d.name || d.ip) { x = a.filter(function (v) { return (v.name || '') === (d.name || '') && (v.ip || '') === (d.ip || '') && (d.name || d.ip); })[0]; if (x) return x; }
  return null;
}
function fillEmpty(existing, incoming, keys) {
  var f = {}, any = false;
  keys.forEach(function (k) { if (incoming[k] && !existing[k]) { f[k] = incoming[k]; any = true; } });
  return any ? f : null;
}
function syncCmdb(f) {
  var evs = [];
  var cust = findCust(f), custId = null;
  var cvals = { company: f.company, cid: f.cid, ban: f.ban, nv: f.nv, psid: f.psid, kramer: f.kramer, addr: f.addr };
  if (cust) {
    custId = cust.id;
    var fe = fillEmpty(cust, cvals, ['company', 'cid', 'ban', 'nv', 'psid', 'kramer', 'addr']);
    if (fe) evs.push({ e: 'cust', k: cust.id, op: 'put', f: fe });
  } else if (f.company || f.ban) {
    custId = nextId('CUS-', S.cust, 4);
    var nf = {}; Object.keys(cvals).forEach(function (k) { if (cvals[k]) nf[k] = cvals[k]; });
    evs.push({ e: 'cust', k: custId, op: 'put', f: nf });
    S.cust[custId] = { id: custId, _pending: 1 }; // reserve the id for the next nextId in this batch
  }
  var lineIds = [];
  (f.lines || []).forEach(function (l) {
    if (!l.code) return;
    var id = 'LN-' + l.code; lineIds.push(id);
    var ex = S.line[id];
    var keys = ['type', 'use', 'box', 'tag', 'loc', 'port', 'note'];
    if (ex && !ex._del) {
      var fe2 = fillEmpty(ex, l, keys); if (custId && !ex.cust) { fe2 = fe2 || {}; fe2.cust = custId; }
      if (fe2) evs.push({ e: 'line', k: id, op: 'put', f: fe2 });
    } else {
      var lf = { code: l.code }; keys.forEach(function (k) { if (l[k]) lf[k] = l[k]; }); if (custId) lf.cust = custId;
      evs.push({ e: 'line', k: id, op: 'put', f: lf });
    }
  });
  var devIds = [];
  (f.devices || []).forEach(function (d) {
    if (!(d.name || d.ip || d.mac || d.model)) return;
    var ex = findDev(d), keys = ['name', 'model', 'ip', 'mac', 'port', 'loc', 'access'];
    if (ex) {
      devIds.push(ex.id);
      var fe3 = fillEmpty(ex, d, keys); if (custId && !ex.cust) { fe3 = fe3 || {}; fe3.cust = custId; }
      if (fe3) evs.push({ e: 'dev', k: ex.id, op: 'put', f: fe3 });
    } else {
      var id2 = nextId('DEV-', S.dev, 4);
      var df = {}; keys.forEach(function (k) { if (d[k]) df[k] = d[k]; }); if (custId) df.cust = custId;
      evs.push({ e: 'dev', k: id2, op: 'put', f: df });
      S.dev[id2] = { id: id2, _pending: 1 };
      devIds.push(id2);
    }
  });
  // drop the reservation placeholders; the real events re-create these records on commit
  Object.keys(S.cust).forEach(function (k) { if (S.cust[k]._pending) delete S.cust[k]; });
  Object.keys(S.dev).forEach(function (k) { if (S.dev[k]._pending) delete S.dev[k]; });
  return { evs: evs, cust: custId, lineIds: lineIds, devIds: devIds };
}

/* ---------- ticket save ---------- */
var SCALARS = ['title', 'status', 'priority', 'team', 'category', 'assignee', 'follow', 'company', 'cid', 'caller', 'phone', 'ban', 'nv', 'psid', 'kramer', 'addr', 'pnia', 'asm', 'hd', 'complaint', 'checks', 'dump', 'outcome', 'nps', 'handoffKey', 'hreason', 'hto'];
function autoTitle(f) {
  var base = trim(f.complaint).split('\n')[0].slice(0, 70);
  var co = trim(f.company);
  return (co && base ? co + ' - ' + base : (co || base || 'קריאה חדשה'));
}
function saveTicket(id, f) {
  var old = id ? S.ticket[id] : null, isNew = !old;
  if (!f.title) f.title = autoTitle(f);
  if (!f.status) f.status = 'חדש';
  if (!f.priority) f.priority = 'P3';
  if (!f.assignee) f.assignee = agentName();
  var sync = syncCmdb(f);
  f.cust = sync.cust || ''; f.lineIds = sync.lineIds; f.devIds = sync.devIds;
  if (isNew) id = nextId('INC-', S.ticket, 5);
  var evs = sync.evs.slice();
  // resolution timestamps
  var wasClosed = old && CLOSED[old.status], nowClosed = CLOSED[f.status];
  if (nowClosed && !wasClosed) f.resolved = nowIso();
  if (!nowClosed && wasClosed) f.resolved = '';
  evs.push({ e: 'ticket', k: id, op: 'put', f: f });
  if (isNew) {
    evs.push({ e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'system', text: 'הקריאה נפתחה', by: agentName() } });
  } else {
    var diffs = [];
    Object.keys(FIELD_LABELS).forEach(function (k) {
      var a = old[k] == null ? '' : String(old[k]), b = f[k] == null ? '' : String(f[k]);
      if (k === 'handoffKey') { a = a ? TEMPL[a].n : ''; b = b ? TEMPL[b].n : ''; }
      if (k === 'outage') { a = old.outage ? 'כן' : 'לא'; b = f.outage ? 'כן' : 'לא'; }
      if (a !== b) diffs.push(FIELD_LABELS[k] + ': ' + (a || '-') + ' → ' + (b || '-'));
    });
    ['complaint', 'checks', 'dump'].forEach(function (k) { if ((old[k] || '') !== (f[k] || '')) diffs.push((k === 'complaint' ? 'תלונה / בקשה' : k === 'checks' ? 'פעולה טכנית / סיכום' : 'INFODUMP') + ' עודכן'); });
    ['lines', 'devices', 'callers', 'auths'].forEach(function (k) { if (JSON.stringify(old[k] || []) !== JSON.stringify(f[k] || [])) diffs.push({ lines: 'קווים', devices: 'מכשירים', callers: 'פונים נוספים', auths: 'אנשי קשר מורשים' }[k] + ' עודכנו'); });
    if (JSON.stringify(old.hv || {}) !== JSON.stringify(f.hv || {})) diffs.push('טופס העברה עודכן');
    if (diffs.length) evs.push({ e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'change', text: diffs.join('\n'), by: agentName() } });
  }
  commit(evs);
  return id;
}
function setStatus(id, status, outcome, note) {
  var t = S.ticket[id]; if (!t || t.status === status) return;
  var f = { status: status };
  if (CLOSED[status] && !CLOSED[t.status]) f.resolved = nowIso();
  if (!CLOSED[status] && CLOSED[t.status]) f.resolved = '';
  if (outcome) f.outcome = outcome;
  var evs = [{ e: 'ticket', k: id, op: 'put', f: f },
    { e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'change', text: 'סטטוס: ' + t.status + ' → ' + status + (outcome ? '\nתוצאה: ' + outcome : ''), by: agentName() } }];
  if (note) evs.push({ e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'comment', text: note, by: agentName() } });
  commit(evs);
}
function deleteEntity(kind, id) { commit([{ e: kind, k: id, op: 'del' }]); }

/* ---------- ticket <-> txt note (same layout as the CallDoc notes) ---------- */
var CORE_MAP = { s_complaint: 'complaint', s_checks: 'checks', company: 'company', hd: 'hd', kramer: 'kramer', addr: 'addr', nv: 'nv', caller: 'caller', phone: 'phone', psid: 'psid', ban: 'ban', pnia: 'pnia' };
function coreValT(id, t) {
  var lines = t.lines || [], dev0 = (t.devices || [])[0] || {};
  function lv(k) { return lines.map(function (l) { return trim(l[k]); }).filter(Boolean).join(' / '); }
  if (id === 'line') return lines.map(function (l) { return trim(l.code); }).filter(Boolean).join(', ');
  if (id === '@contacts') {
    var au = (t.auths || []).map(pairStr).join('; ');
    return au || [t.caller, t.phone].filter(Boolean).join(' - ');
  }
  var LM = { '@box': 'box', '@tag': 'tag', '@port': 'port', '@dsl': 'type', '@use': 'use', '@boxloc': 'loc' };
  if (LM[id]) return lv(LM[id]);
  if (id === '@access') return trim(dev0.access);
  if (id === '@model') return trim(dev0.model);
  if (id === '@serial') return trim(dev0.mac);
  if (id === 'agent') return agentName();
  return trim(t[CORE_MAP[id] || id]);
}
function pairStr(c) { return (c.n && c.p) ? c.n + ' - ' + c.p : (c.n || c.p || ''); }
function handoffRows(t) {
  var k = t.handoffKey; if (!k || !TEMPL[k]) return null;
  var rows = TEMPL[k].f.map(function (fd) {
    var v = fd.c ? fd.c.map(function (c) { return coreValT(c, t); }).filter(Boolean).join(' ') : trim((t.hv || {})[fd.l]);
    return { l: fd.l, v: v, core: !!fd.c };
  });
  return { n: TEMPL[k].n, rows: rows };
}
function handoffText(t) {
  var H = handoffRows(t); if (!H) return '';
  return H.n + '\n' + H.rows.map(function (r) { return r.l + ': ' + r.v; }).join('\n');
}
function stampOf(t) {
  var d = new Date(t.created || Date.now());
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + pad(d.getMinutes());
}
function ticketToTxt(t) {
  var d = new Date(t.created || Date.now());
  var head = ['סוג: שיחה', 'תאריך: ' + localDate(d.toISOString()), 'שעה: ' + pad(d.getHours()) + ':' + pad(d.getMinutes())];
  function P(k, v) { if (trim(v)) head.push(k + ': ' + trim(v)); }
  var codes = (t.lines || []).map(function (l) { return trim(l.code); }).filter(Boolean);
  P('נציג', t.assignee); P('חברה', t.company); P('מזהה חברה', t.cid); P('פונה', t.caller); P('טלפון', t.phone);
  if ((t.callers || []).length) P('פונים', [pairStr({ n: t.caller, p: t.phone })].concat(t.callers.map(pairStr)).filter(Boolean).join('; '));
  if ((t.auths || []).length) P('אנשי קשר מורשים', t.auths.map(pairStr).join('; '));
  P('ban', t.ban); P('nv', t.nv); P('psid', t.psid); P('פנייה', t.pnia); P('אסמכתא', t.asm); P('HD', t.hd); P('קרמר', t.kramer);
  if (t.handoffKey && TEMPL[t.handoffKey]) P('העברה', TEMPL[t.handoffKey].n);
  P('קוד קו', codes.join(', '));
  P('סוג קו', uniq((t.lines || []).map(function (l) { return trim(l.type); }).filter(Boolean)).join(', '));
  P('שימוש קו', uniq((t.lines || []).map(function (l) { return trim(l.use); }).filter(Boolean)).join(', '));
  P('קטגוריה', t.category); P('צוות', t.team); P('עדיפות', t.priority); P('מספר קריאה', t.id);
  P('סטטוס', CLOSED[t.status] ? 'סגור' : 'פתוח'); P('מצב', t.status); P('תוצאה', t.outcome); P('מעקב', t.follow); P('המלצה', t.nps);
  P('סיבת העברה', t.hreason); P('הועבר אל', t.hto);
  var out = head.join('\n') + '\n' + new Array(31).join('-') + '\n\n';
  function sec(title, text) { return trim(text) ? '== ' + title + ' ==\n' + text + '\n\n' : ''; }
  if ((t.auths || []).length) out += sec('אנשי קשר מורשים', t.auths.map(function (c) { return '- ' + pairStr(c); }).join('\n'));
  if ((t.callers || []).length) out += sec('פונים נוספים', t.callers.map(function (c) { return '- ' + pairStr(c); }).join('\n'));
  var dt = '';
  (t.devices || []).forEach(function (dv, i) {
    var rows = [['יצרן / דגם', dv.model], ['IP', dv.ip], ['MAC/SN', dv.mac], ['פורט', dv.port], ['מיקום', dv.loc], ['גישה', dv.access]].filter(function (r) { return trim(r[1]); }).map(function (r) { return r[0] + ': ' + r[1]; });
    if (trim(dv.name) || rows.length) dt += '-- ' + (trim(dv.name) || 'מכשיר ' + (i + 1)) + '\n' + rows.join('\n') + '\n\n';
  });
  if (dt) out += '== פרטי מכשיר ==\n' + dt;
  var lt = '';
  (t.lines || []).forEach(function (l, i) {
    var rows = [['סוג הקו', l.type], ['שימוש הקו', l.use], ['תיבה', l.box], ['תג', l.tag], ['מיקום', l.loc], ['פורט', l.port], ['הערה', l.note]].filter(function (r) { return trim(r[1]); }).map(function (r) { return r[0] + ': ' + r[1]; });
    if (trim(l.code) || rows.length) lt += '-- קו ' + (trim(l.code) || (i + 1)) + '\n' + rows.join('\n') + '\n\n';
  });
  if (lt) out += '== פרטי קו ==\n' + lt;
  var H = handoffRows(t);
  if (H) {
    var hv = H.rows.filter(function (r) { return !r.core && r.v; }).map(function (r) { return r.l + ': ' + r.v; });
    if (t.hreason) hv.unshift('סיבת העברה: ' + t.hreason);
    if (t.hto) hv.unshift('הועבר אל: ' + t.hto);
    if (hv.length) out += '== העברה / תיאום - ' + H.n + ' ==\n' + hv.join('\n') + '\n\n';
  }
  out += sec('INFODUMP', t.dump) + sec('תלונה / בקשה', t.complaint) + sec('פעולה טכנית / סיכום', t.checks);
  var jr = journalOf(t.id).filter(function (j) { return j.kind !== 'system'; }).slice().reverse();
  if (jr.length) out += '== יומן ==\n' + jr.map(function (j) { return fmtDT(j.created) + ' | ' + (JR_KINDS[j.kind] || j.kind) + ' | ' + (j.by || '') + '\n' + j.text; }).join('\n\n') + '\n\n';
  if ((t.atts || []).length) out += '== קבצים ==\n' + t.atts.map(function (a) { return a.n + (a.cap ? ' - ' + a.cap : ''); }).join('\n') + '\n';
  return out.replace(/\n+$/, '\n');
}

/* ---------- parse a CallDoc .txt note back into a ticket ---------- */
function parseNote(text, fname) {
  text = text.replace(/^﻿/, '').replace(/\r/g, '');
  var m = /^([\s\S]*?)\n-{10,}\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  var head = {}; m[1].split('\n').forEach(function (l) { var i = l.indexOf(':'); if (i > 0) head[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  if (head['סוג'] !== 'שיחה' && !head['תאריך']) return null;
  var body = m[2], secs = {}, cur = null;
  body.split('\n').forEach(function (l) {
    var sm = /^== (.*) ==$/.exec(l);
    if (sm) { cur = sm[1]; secs[cur] = []; } else if (cur) secs[cur].push(l);
  });
  function sec(name) { return (secs[name] || []).join('\n').replace(/^\n+|\n+$/g, ''); }
  var f = { src: fname || '' };
  var dtm = head['תאריך'] ? new Date(head['תאריך'] + 'T' + (head['שעה'] || '00:00') + ':00') : new Date();
  f.createdAt = isNaN(dtm) ? nowIso() : dtm.toISOString();
  f.assignee = head['נציג'] || ''; f.company = head['חברה'] || ''; f.cid = head['מזהה חברה'] || '';
  f.caller = head['פונה'] || ''; f.phone = head['טלפון'] || '';
  f.ban = head['ban'] || ''; f.nv = head['nv'] || ''; f.psid = head['psid'] || ''; f.pnia = head['פנייה'] || ''; f.asm = head['אסמכתא'] || '';
  f.hd = head['HD'] || ''; f.kramer = head['קרמר'] || '';
  f.follow = head['מעקב'] || ''; f.outcome = head['תוצאה'] || ''; f.nps = head['המלצה'] || '';
  f.hreason = head['סיבת העברה'] || ''; f.hto = head['הועבר אל'] || '';
  if (head['קטגוריה']) f.category = head['קטגוריה']; if (head['צוות']) f.team = head['צוות']; if (head['עדיפות']) f.priority = head['עדיפות'];
  f.status = head['מצב'] && STATUSES.indexOf(head['מצב']) >= 0 ? head['מצב'] : (head['סטטוס'] === 'סגור' ? 'סגור' : 'בטיפול');
  if (head['העברה']) { TKEYS.forEach(function (k) { if (TEMPL[k].n === head['העברה']) f.handoffKey = k; }); }
  f.complaint = sec('תלונה / בקשה'); f.checks = sec('פעולה טכנית / סיכום'); f.dump = sec('INFODUMP');
  function blocks(secName, prefix) {
    var out = [], c = null;
    (secs[secName] || []).forEach(function (l) {
      if (l.indexOf('-- ') === 0) { c = { head: l.slice(3).trim(), rows: {} }; out.push(c); }
      else if (c && l.indexOf(':') > 0) { var i = l.indexOf(':'); c.rows[l.slice(0, i).trim()] = l.slice(i + 1).trim(); }
    });
    return out;
  }
  f.devices = blocks('פרטי מכשיר').map(function (b) {
    return { name: /^מכשיר \d+$/.test(b.head) ? '' : b.head, model: b.rows['יצרן / דגם'] || '', ip: b.rows['IP'] || '', mac: b.rows['MAC/SN'] || '', port: b.rows['פורט'] || '', loc: b.rows['מיקום'] || '', access: b.rows['גישה'] || '' };
  });
  f.lines = blocks('פרטי קו').map(function (b) {
    var cm = /^(?:קו\s*)?(\S+)/.exec(b.head); var cd = cm ? cm[1] : ''; if (/^\d{1,2}$/.test(cd)) cd = '';
    return { code: cd, type: b.rows['סוג הקו'] || '', use: b.rows['שימוש הקו'] || '', box: b.rows['תיבה'] || '', tag: b.rows['תג'] || '', loc: b.rows['מיקום'] || '', port: b.rows['פורט'] || '', note: b.rows['הערה'] || '' };
  });
  if (!f.lines.length && head['קוד קו']) f.lines = head['קוד קו'].split(/[,\[\]"\s]+/).filter(Boolean).map(function (c) { return { code: c }; });
  function pairs(secName) { return (secs[secName] || []).map(function (l) { return l.replace(/^- /, '').trim(); }).filter(Boolean).map(function (s) { var i = s.lastIndexOf(' - '); return i > 0 ? { n: s.slice(0, i), p: s.slice(i + 3) } : { n: s, p: '' }; }); }
  f.auths = pairs('אנשי קשר מורשים'); f.callers = pairs('פונים נוספים');
  // handoff template values by label
  var hk = Object.keys(secs).filter(function (k) { return k.indexOf('העברה / תיאום') === 0; })[0];
  if (hk) { f.hv = {}; (secs[hk] || []).forEach(function (l) { var i = l.indexOf(':'); if (i > 0) { var lab = l.slice(0, i).trim(); if (lab !== 'סיבת העברה' && lab !== 'הועבר אל') f.hv[lab] = l.slice(i + 1).trim(); } }); }
  f.journalText = sec('יומן');
  return f;
}
function importNotes(files, done) {
  var ok = 0, skip = 0, bad = 0, i = 0;
  var existing = {}; vals(S.ticket).forEach(function (t) { if (t.src) existing[t.src] = 1; });
  function next() {
    if (i >= files.length) { done({ ok: ok, skip: skip, bad: bad }); return; }
    var file = files[i++], r = new FileReader();
    r.onload = function () {
      try {
        var f = parseNote(String(r.result), file.name);
        if (!f) { bad++; return next(); }
        if (existing[file.name]) { skip++; return next(); }
        var created = f.createdAt, jt = f.journalText; delete f.createdAt; delete f.journalText;
        f.title = autoTitle(f);
        var sync = syncCmdb(f); f.cust = sync.cust || ''; f.lineIds = sync.lineIds; f.devIds = sync.devIds;
        if (CLOSED[f.status]) f.resolved = created;
        var id = nextId('INC-', S.ticket, 5);
        var evs = sync.evs.slice();
        evs.push({ e: 'ticket', k: id, op: 'put', f: f, t: created });
        evs.push({ e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'system', text: 'יובא מהקובץ ' + file.name, by: agentName() }, t: created });
        if (jt) evs.push({ e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'comment', text: jt, by: agentName() }, t: created });
        commit(evs);
        existing[file.name] = 1; ok++;
      } catch (e) { bad++; }
      next();
    };
    r.onerror = function () { bad++; next(); };
    r.readAsText(file, 'utf-8');
  }
  next();
}

/* ======================= form building blocks + ticket form ======================= */
var DIRTY = false;
function markDirty() { DIRTY = true; }

function validateEl(el) {
  var v = trim(el.value), kind = el.getAttribute('data-v');
  if (!kind) return;
  var bad = false;
  if (kind === 'phone') {
    if (v) { var parts = v.split(/[,;،]/).map(normPhone).filter(Boolean); el.value = parts.join(', '); bad = parts.some(function (p) { return !/^0\d{8,9}$/.test(p); }); }
  } else if (kind === 'num') {
    if (v) { el.value = v.replace(/\s+/g, ''); bad = !/^\d+$/.test(el.value); }
  } else if (kind === 'ip') {
    if (v) { var toks = v.split(/[\s,;]+/).filter(function (t) { return t && t !== '/'; }); bad = toks.some(function (t) { return !validIP(t); }); }
  } else if (kind === 'mac') {
    if (v) el.value = v.split(/\s*[\/,;]\s*|\s+/).filter(Boolean).map(normMac).join(' / ');
  } else if (kind === 'nospace') {
    if (v) el.value = v.replace(/\s+/g, '');
  }
  el.classList.toggle('bad', bad);
}

function mkInput(sc, value) {
  var el;
  if (sc.t === 'select') {
    el = h('select', {});
    var opts = sc.o || [];
    if (sc.blank !== false) el.appendChild(h('option', { value: '' }, ''));
    opts.forEach(function (o) { el.appendChild(isArr(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o)); });
  } else if (sc.t === 'textarea') {
    el = h('textarea', { dir: 'auto', rows: sc.rows || 3 });
    if (sc.mono) el.className = 'mono';
  } else if (sc.t === 'date') {
    el = h('input', { type: 'date' });
  } else if (sc.t === 'dt24') {
    /* date + 24h time (HH:MM), stored as "YYYY-MM-DD" or "YYYY-MM-DD HH:MM" */
    var dIn = h('input', { type: 'date' }), tIn = h('input', { type: 'text', class: 'ltr', inputmode: 'numeric', maxlength: '5', placeholder: 'HH:MM' });
    tIn.addEventListener('input', function () { var v = tIn.value.replace(/\D/g, '').slice(0, 4); tIn.value = v.length > 2 ? v.slice(0, 2) + ':' + v.slice(2) : v; });
    tIn.addEventListener('blur', function () { var d = tIn.value.replace(/\D/g, ''); if (!d) { tIn.value = ''; return; } var hh = d.length <= 2 ? d : d.length === 3 ? d.slice(0, 1) : d.slice(0, 2), mm = d.length <= 2 ? '0' : d.slice(-2); tIn.value = pad(Math.min(23, +hh)) + ':' + pad(Math.min(59, +mm)); });
    el = h('span', { class: 'dt24' }, dIn, tIn);
    Object.defineProperty(el, 'value', {
      get: function () { return dIn.value ? dIn.value + (/^\d{2}:\d{2}$/.test(tIn.value) ? ' ' + tIn.value : '') : ''; },
      set: function (v) { v = String(v || ''); dIn.value = v.slice(0, 10); var m = /[ T](\d{2}:\d{2})/.exec(v); tIn.value = m ? m[1] : ''; }
    });
  } else {
    el = h('input', { type: 'text', dir: sc.cls === 'ltr' ? null : 'auto' });
    if (sc.cls) el.className = sc.cls;
  }
  if (sc.v) el.setAttribute('data-v', sc.v);
  if (value != null && value !== '') el.value = value;
  return el;
}
/* "+" button with a dropdown of add actions, for a card's title line */
/* ---------- resizable table columns: drag the edge of a header; double-click the edge to reset. Widths are saved per table. ---------- */
function colResize(tbl, key) {
  var ths = [].slice.call(tbl.querySelectorAll('thead th'));
  var saved = KV.get('cw_' + key, null);
  function apply(ws) {
    tbl.classList.add('fixed');
    var sum = 0;
    ths.forEach(function (th, i) { th.style.width = ws[i] + 'px'; sum += ws[i]; });
    tbl.style.width = sum + 'px';
  }
  if (saved && saved.length === ths.length) apply(saved);
  ths.forEach(function (th, i) {
    var g = h('span', { class: 'cgrip', title: 'גררי לשינוי רוחב. לחיצה כפולה מאפסת' });
    g.addEventListener('click', function (e) { e.stopPropagation(); });
    g.addEventListener('dblclick', function (e) {
      e.stopPropagation(); KV.del('cw_' + key);
      tbl.classList.remove('fixed'); tbl.style.width = ''; ths.forEach(function (t) { t.style.width = ''; });
    });
    g.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation();
      var ws = ths.map(function (t) { return t.getBoundingClientRect().width; });
      apply(ws);
      var x0 = e.clientX, w0 = ws[i], rtl = getComputedStyle(tbl).direction === 'rtl';
      g.setPointerCapture(e.pointerId); document.body.classList.add('colresizing');
      function mv(ev) { ws[i] = Math.max(40, Math.round(w0 + (rtl ? x0 - ev.clientX : ev.clientX - x0))); apply(ws); }
      function up() {
        g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        document.body.classList.remove('colresizing'); KV.set('cw_' + key, ws);
      }
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    th.appendChild(g);
  });
  return h('div', { class: 'tblwrap' }, tbl);
}

function addMenu(items) {
  var list = h('div', { class: 'addmenu-list', hidden: true, role: 'menu' });
  var btn = h('button', { type: 'button', class: 'addbtn', title: 'הוספה', 'aria-haspopup': 'menu', onclick: function (e) { e.stopPropagation(); list.hidden = !list.hidden; } }, '+');
  items.forEach(function (it) {
    list.appendChild(h('button', { type: 'button', role: 'menuitem', onclick: function (e) { e.stopPropagation(); list.hidden = true; it[1](); } }, it[0]));
  });
  document.addEventListener('click', function () { list.hidden = true; });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') list.hidden = true; });
  return h('span', { class: 'addmenu' }, btn, list);
}
function labelOf(sc, el) { return h('label', { class: 'f' + (sc.full ? ' full' : '') }, sc.l, el); }

/* repeater: rows of small grids, used for lines, devices, extra callers, authorized contacts */
function repeater(title, addLabel, schema, onChange) {
  var rows = [], list = h('div'), box = h('div');
  function add(vals) {
    var r = { inputs: {} };
    var grid = h('div', { class: 'grid' });
    schema.forEach(function (sc) {
      var el = mkInput(sc, vals && vals[sc.k]);
      r.inputs[sc.k] = el;
      grid.appendChild(labelOf(sc, el));
    });
    r.el = h('div', { class: 'rowbox' }, h('button', { type: 'button', class: 'rm', onclick: function () {
      rows.splice(rows.indexOf(r), 1); list.removeChild(r.el); markDirty(); sync();
    } }, 'הסר'), grid);
    rows.push(r); list.appendChild(r.el);
    sync();
    return r;
  }
  function get() {
    return rows.map(function (r) {
      var o = {}, any = false;
      schema.forEach(function (sc) { var v = trim(r.inputs[sc.k].value); o[sc.k] = v; if (v) any = true; });
      return any ? o : null;
    }).filter(Boolean);
  }
  function set(items) { rows.slice().forEach(function (r) { list.removeChild(r.el); }); rows = []; (items || []).forEach(add); sync(); }
  /* group = sub-heading + rows, shown only when there is at least one row */
  var group = h('div', { class: 'rgroup', hidden: true }, h('div', { class: 'sub' }, title), box);
  function sync() { group.hidden = !rows.length; if (onChange) onChange(); }
  box.appendChild(list);
  return { el: box, group: group, add: add, get: get, set: set, rows: function () { return rows; }, title: title, addLabel: addLabel };
}

function ticketForm(t, isNew) {
  var F = {}, root = h('div'), R = {};
  var warn = h('div', { class: 'banner warn', hidden: true });
  var parseRes = h('span', { class: 'muted', style: 'margin-inline-start:10px;font-weight:600' });
  var DD = null; // detail rows for handoff panels
  root.appendChild(warn);

  function fld(key, label, o) {
    o = o || {};
    var sc = { l: label, t: o.t || 'text', o: o.o, cls: o.cls, v: o.v, full: o.full, rows: o.rows, mono: o.mono, blank: o.blank };
    var el = mkInput(sc);
    F[key] = el;
    return labelOf(sc, el);
  }
  function card(title, body, menu) {
    var head = h('h2', {}, title);
    if (menu) head.appendChild(addMenu(menu));
    return h('section', { class: 'card' }, head, body);
  }

  /* ----- INFODUMP ----- */
  var dumpCard = card('INFODUMP', h('div', {},
    fld('dump', 'טקסט חופשי (מילוי אוטומטי של שדות ריקים: HD, BAN, NV, קרמר, טלפון, קוד קו, IP, MAC)', { t: 'textarea', rows: 4, full: true }),
    h('p', { style: 'margin:8px 0 0' }, h('button', { type: 'button', class: 'sec', onclick: runParse }, 'מלא שדות מהטקסט'), parseRes)));

  /* ----- basics ----- */
  var basics = card('פרטי הקריאה', h('div', { class: 'grid' },
    fld('title', 'כותרת (אם ריק: נוצרת אוטומטית)', { full: true }),
    fld('status', 'סטטוס', { t: 'select', o: STATUSES, blank: false }),
    fld('priority', 'עדיפות', { t: 'select', o: PRIORITIES, blank: false }),
    fld('team', 'צוות', { t: 'select', o: TEAMS }),
    fld('category', 'סוג שירות', { t: 'select', o: CATEGORIES }),
    fld('assignee', 'נציג מטפל'),
    fld('follow', 'מועד מעקב (תאריך ושעה, 24h)', { t: 'dt24' }),
    h('label', { class: 'check' }, (F.outage = h('input', { type: 'checkbox' })), 'מרכזייה מושבתת')));

  /* ----- customer ----- */
  R.auths = repeater('אנשי קשר מורשים', '+ איש קשר מורשה', [{ k: 'n', l: 'שם' }, { k: 'p', l: 'טלפון', cls: 'ltr', v: 'phone' }]);
  R.callers = repeater('פונים נוספים', '+ פונה נוסף', [{ k: 'n', l: 'שם' }, { k: 'p', l: 'טלפון', cls: 'ltr', v: 'phone' }]);
  var cust = card('לקוח ופונה', h('div', {},
    h('div', { class: 'grid' }, fld('company', 'חברה'), fld('cid', 'מזהה חברה (ח"פ)', { cls: 'ltr', v: 'num' }), fld('caller', 'פונה'), fld('phone', 'טלפון', { cls: 'ltr', v: 'phone' })),
    R.callers.group, R.auths.group),
    [['פונה נוסף', function () { R.callers.add(); markDirty(); }], ['איש קשר מורשה (לא בהכרח הפונה)', function () { R.auths.add(); markDirty(); }]]);

  /* ----- ids ----- */
  /* identifiers: only the ones picked from "+" (or that hold a value) are shown */
  var ID_DEFS = [['ban', 'BAN', { cls: 'ltr', v: 'num' }], ['nv', 'NV', { cls: 'ltr', v: 'nospace' }], ['psid', 'PSID', { cls: 'ltr', v: 'num' }],
    ['kramer', 'מספר לקוח (קרמר)', { cls: 'ltr', v: 'num' }], ['addr', 'כתובת מלאה'], ['pnia', 'פנייה', { cls: 'ltr', v: 'num' }],
    ['asm', 'אסמכתא', { cls: 'ltr', v: 'nospace' }], ['hd', 'HD (מספר תקלה)', { cls: 'ltr', v: 'nospace' }]];
  var idGrid = h('div', { class: 'grid' }), idEmpty = h('p', { class: 'hint', style: 'margin:0' }, 'אין מזהים. הוסיפי מזהה מה-+.'), idPicked = {}, idLbl = {};
  var VAL = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  function idShow() { var any = false; ID_DEFS.forEach(function (d) { var on = !!(idPicked[d[0]] || trim(VAL.get.call(F[d[0]]))); idLbl[d[0]].hidden = !on; if (on) any = true; }); idEmpty.hidden = any; }
  ID_DEFS.forEach(function (d) {
    var lbl = fld(d[0], d[1], d[2]), el = F[d[0]];
    idLbl[d[0]] = lbl; idGrid.appendChild(lbl);
    /* any value written by code (load, INFODUMP parser, CMDB) reveals the field */
    Object.defineProperty(el, 'value', { get: function () { return VAL.get.call(el); }, set: function (v) { VAL.set.call(el, v); idShow(); } });
    el.addEventListener('input', function () { idPicked[d[0]] = true; idShow(); }); /* typing keeps it open even if emptied */
  });
  var ids = card('מזהי לקוח ופנייה', h('div', {}, idEmpty, idGrid), ID_DEFS.map(function (d) {
    return [d[1], function () { idPicked[d[0]] = true; idShow(); F[d[0]].focus(); }];
  }));
  idShow();

  /* ----- lines / devices ----- */
  R.lines = repeater('קווים', '+ קו', [
    { k: 'code', l: 'קוד קו', cls: 'ltr', v: 'num' }, { k: 'type', l: 'סוג הקו', t: 'select', o: LN_TYPES }, { k: 'use', l: 'שימוש הקו', t: 'select', o: LN_USES },
    { k: 'box', l: 'תיבה', cls: 'ltr' }, { k: 'tag', l: 'תג', cls: 'ltr' }, { k: 'loc', l: 'מיקום' }, { k: 'port', l: 'פורט', cls: 'ltr' }, { k: 'note', l: 'הערה לקו' }]);
  R.devices = repeater('מכשירים', '+ מכשיר', [
    { k: 'name', l: 'שם מכשיר', cls: 'ltr' }, { k: 'model', l: 'יצרן / דגם', cls: 'ltr' }, { k: 'ip', l: 'IP', cls: 'ltr', v: 'ip' },
    { k: 'mac', l: 'MAC / SN', cls: 'ltr', v: 'mac' }, { k: 'port', l: 'פורט', cls: 'ltr' }, { k: 'loc', l: 'מיקום' },
    { k: 'access', l: 'גישה (היכן שמור, לא הסיסמה)', full: true }]);
  var infra = card('קווים ומכשירים', h('div', {},
    R.lines.group, R.devices.group,
    h('p', { class: 'hint' }, 'לקוח, קווים ומכשירים נשמרים אוטומטית ב-CMDB. פרטי כניסה וסיסמאות לא נשמרים כאן.')),
    [['קו', function () { R.lines.add(); markDirty(); }], ['מכשיר', function () { R.devices.add(); markDirty(); }]]);

  /* ----- handoff ----- */
  F.handoffKey = h('select', {}, h('option', { value: '' }, 'ללא העברה'), TKEYS.map(function (k) { return h('option', { value: k }, TEMPL[k].n); }));
  var hpanels = h('div'), HF = {};
  TKEYS.forEach(function (k) {
    var g = h('div', { class: 'grid' }); HF[k] = {};
    TEMPL[k].f.forEach(function (fd) {
      if (fd.c) return;
      var sc = { l: fd.l, t: fd.o ? 'select' : (fd.t ? 'textarea' : 'text'), o: fd.o, full: !!fd.t, rows: 2, blank: false };
      var el = mkInput(sc); HF[k][fd.l] = el; g.appendChild(labelOf(sc, el));
    });
    hpanels.appendChild(h('div', { id: 'hp_' + k, hidden: true, style: 'margin-top:10px;padding-top:8px;border-top:1px dashed var(--line)' }, g));
  });
  function showHandoff() { TKEYS.forEach(function (k) { $('#hp_' + k, hpanels).hidden = (F.handoffKey.value !== k); }); }
  F.handoffKey.addEventListener('change', showHandoff);
  F.hreason = mkInput({ t: 'select', o: REASONS }); F.hto = mkInput({});
  var handoff = card('העברה / תיאום', h('div', {},
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'סוג העברה', F.handoffKey), h('label', { class: 'f' }, 'סיבת העברה', F.hreason), h('label', { class: 'f' }, 'הועבר אל (שם / קבוצה)', F.hto)),
    hpanels, h('p', { class: 'hint' }, 'אין הסלמה בין צוותים: זו רשומת תיאום והעברה בלבד. אפשר להעתיק את הטופס מהקריאה השמורה.')));

  /* ----- details / outcome ----- */
  var details = card('פירוט', h('div', { class: 'grid', style: 'grid-template-columns:1fr' },
    fld('complaint', 'תלונה / בקשה', { t: 'textarea', rows: 3 }), fld('checks', 'פעולה טכנית / סיכום', { t: 'textarea', rows: 5 })));
  var outcome = card('סיכום', h('div', { class: 'grid' }, fld('outcome', 'תוצאה', { t: 'select', o: OUTCOMES }), fld('nps', 'ציון המלצה (1-7)', { t: 'select', o: ['1', '2', '3', '4', '5', '6', '7'] })));

  root.appendChild(basics);
  root.appendChild(dumpCard);
  [cust, ids, infra, handoff, details].forEach(function (c) { root.appendChild(c); });
  root.appendChild(outcome);

  /* ----- values in / out ----- */
  function load(o) {
    o = o || {};
    SCALARS.forEach(function (k) { if (F[k]) F[k].value = o[k] == null ? '' : o[k]; });
    if (isNew && !o.id) { if (!F.team.value) F.team.value = myTeam(); if (!F.assignee.value) F.assignee.value = agentName(); }
    if (!F.status.value) F.status.value = 'חדש';
    if (!F.priority.value) F.priority.value = 'P3';
    F.outage.checked = !!o.outage;
    R.auths.set(o.auths); R.callers.set(o.callers); R.lines.set(o.lines); R.devices.set(o.devices);
    TKEYS.forEach(function (k) { Object.keys(HF[k]).forEach(function (l) { HF[k][l].value = ''; if (HF[k][l].tagName === 'SELECT') HF[k][l].selectedIndex = 0; }); });
    if (o.handoffKey && HF[o.handoffKey] && o.hv) Object.keys(o.hv).forEach(function (l) { if (HF[o.handoffKey][l]) HF[o.handoffKey][l].value = o.hv[l]; });
    showHandoff();
    all().forEach(validateEl);
    scan();
  }
  function collect() {
    var f = {};
    SCALARS.forEach(function (k) { f[k] = F[k] ? trim(F[k].value) : ''; });
    f.outage = !!F.outage.checked;
    f.auths = R.auths.get(); f.callers = R.callers.get(); f.lines = R.lines.get(); f.devices = R.devices.get();
    f.hv = {};
    var hk = F.handoffKey.value;
    if (hk && HF[hk]) Object.keys(HF[hk]).forEach(function (l) { var v = trim(HF[hk][l].value); if (v) f.hv[l] = v; });
    return f;
  }
  function all() { return $$('input[type=text],textarea,select', root); }
  function setIfEmpty(key, val, overwrite) {
    var el = F[key]; if (!el || !val) return false;
    if (overwrite || !trim(el.value)) { el.value = val; validateEl(el); return true; }
    return false;
  }

  /* ----- secret scan ----- */
  function scan() {
    var hits = [];
    $$('input[type=text],textarea', root).forEach(function (el) {
      if (el.value.split(/\n/).some(looksSecret)) {
        var lb = el.closest('label'), name = lb && lb.firstChild ? (lb.firstChild.textContent || '').trim() : 'שדה';
        if (hits.indexOf(name) < 0) hits.push(name);
      }
    });
    warn.hidden = !hits.length;
    warn.textContent = hits.length ? 'זוהה טקסט שנראה כמו סיסמה או פרטי כניסה ב: ' + hits.join(', ') + '. מומלץ להסיר לפני השמירה. אם זו התראה שגויה, אפשר להמשיך.' : '';
    return hits.length;
  }
  var scanTimer = null;
  root.addEventListener('input', function (e) { markDirty(); clearTimeout(scanTimer); scanTimer = setTimeout(scan, 400); if (e.target === F.dump) scheduleAuto(); });
  root.addEventListener('change', function (e) {
    markDirty();
    var el = e.target; validateEl(el);
    if (el === F.ban || el === F.cid || el === F.company) cmdbFillCust();
    else if (el.closest && el.closest('.rowbox')) cmdbFillRow(el);
  });

  /* ----- CMDB autofill (fills empty fields only) ----- */
  function cmdbFillCust() {
    var c = findCust({ ban: trim(F.ban.value), cid: trim(F.cid.value), company: trim(F.company.value) }); if (!c) return;
    var n = 0;
    ['company', 'cid', 'ban', 'nv', 'psid', 'kramer', 'addr'].forEach(function (k) { if (setIfEmpty(k, c[k])) n++; });
    if (n) toast('נטענו פרטי לקוח מה-CMDB (' + c.id + ')');
  }
  function cmdbFillRow(el) {
    var rowEl = el.closest('.rowbox');
    var rl = R.lines.rows().filter(function (r) { return r.el === rowEl; })[0];
    if (rl && el === rl.inputs.code) {
      var ln = S.line['LN-' + trim(el.value)];
      if (ln && !ln._del) { var n = 0; ['type', 'use', 'box', 'tag', 'loc', 'port', 'note'].forEach(function (k) { if (!trim(rl.inputs[k].value) && ln[k]) { rl.inputs[k].value = ln[k]; n++; } }); if (n) toast('נטענו פרטי קו מה-CMDB'); }
      return;
    }
    var rd = R.devices.rows().filter(function (r) { return r.el === rowEl; })[0];
    if (rd && (el === rd.inputs.mac || el === rd.inputs.ip || el === rd.inputs.name)) {
      var cur = {}; Object.keys(rd.inputs).forEach(function (k) { cur[k] = trim(rd.inputs[k].value); });
      var dv = findDev(cur);
      if (dv) { var n2 = 0; ['name', 'model', 'ip', 'mac', 'port', 'loc', 'access'].forEach(function (k) { if (!trim(rd.inputs[k].value) && dv[k]) { rd.inputs[k].value = dv[k]; n2++; } }); if (n2) toast('נטענו פרטי מכשיר מה-CMDB'); }
    }
  }

  /* ----- parser (INFODUMP) ----- */
  var INFRA_MAP = { 'סנטריקס': 'סנטריקס', 'אינטרנט': 'אינטרנט', 'SIP': 'SIP', 'PRI': 'PRI', 'סיב אופטי': 'סיב אופטי' };
  function devRow0() { var r = R.devices.rows()[0]; return r || R.devices.add(); }
  function addLineCode(code) {
    code = trim(code); if (!code) return false;
    var has = R.lines.rows().some(function (r) { return trim(r.inputs.code.value) === code; });
    if (has) return false;
    R.lines.add({ code: code }); return true;
  }
  function applyParsed(r, overwrite) {
    var done = [];
    Object.keys(r.res || {}).forEach(function (k) {
      if (k === 'line' || k === 'infra') return;
      if (setIfEmpty(k, r.res[k], overwrite)) done.push(FIELD_LABELS[k] || k);
    });
    if (r.res && r.res.line) r.res.line.split(/[,\s]+/).forEach(function (c) { if (addLineCode(c)) done.push('קו ' + c); });
    (r.lines || []).forEach(function (c) { if (addLineCode(c)) done.push('קו ' + c); });
    if (r.res && r.res.infra && INFRA_MAP[r.res.infra] && !F.category.value) { F.category.value = INFRA_MAP[r.res.infra]; done.push('סוג שירות'); }
    var dv = r.dev || {}, hasDev = Object.keys(dv).some(function (k) { return dv[k]; }) || r.ip || r.mac;
    if (hasDev) {
      var d0 = devRow0(), map = { name: 'name', model: 'model', ip: 'ip', mac: 'mac', port: 'port', loc: 'loc' };
      Object.keys(map).forEach(function (k) {
        var v = dv[k] || (k === 'ip' ? r.ip : k === 'mac' ? r.mac : '');
        if (v && (overwrite || !trim(d0.inputs[k].value))) { d0.inputs[k].value = v; validateEl(d0.inputs[k]); done.push('מכשיר ' + k); }
      });
    }
    return done;
  }
  function runParse() {
    var raw = F.dump.value;
    if (!trim(raw)) { parseRes.textContent = 'אין טקסט לחילוץ.'; return; }
    var jet = isJet(raw), r = jet ? parseJet(raw) : parseCard(raw), done = applyParsed(r, true);
    if (!jet) { var x = extractFree(raw); done = done.concat(applyParsed({ res: x.res, lines: x.lines, ip: x.ip, mac: x.mac }, false)); }
    if (done.length && jet) F.dump.value = '';
    parseRes.textContent = (done.length ? 'מולאו: ' + uniq(done).join(', ') + (jet ? '. הטקסט הוסר מהתיבה.' : '. הטקסט נשאר ב-INFODUMP.') : 'לא זוהו שדות בטקסט.') + (r.skipped ? ' דולגו ' + r.skipped + ' שורות רגישות.' : '');
    markDirty(); scan(); cmdbFillCust();
  }
  var autoTimer = null;
  function scheduleAuto() {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function () {
      var raw = F.dump.value; if (!trim(raw)) return;
      if (isJet(raw)) { runParse(); return; }
      var x = extractFree(raw), done = applyParsed({ res: x.res, lines: x.lines, ip: x.ip, mac: x.mac }, false);
      if (done.length) { parseRes.textContent = 'זוהה ומולא: ' + uniq(done).join(', ') + '.'; scan(); }
    }, 700);
  }

  load(t);
  return { el: root, collect: collect, load: load, scan: scan, F: F };
}

/* ======================= shell, router, dashboard, board, tickets ======================= */
var VIEW = null;

function go(hash) { location.hash = hash; }
function tlink(id, text) { return h('a', { class: 'lnk', href: '#/ticket/' + id }, text || id); }
function pillPri(p) { var l = PRIORITIES.filter(function (x) { return x[0] === p; })[0]; return h('span', { class: 'pill ' + (p || 'P3') }, l ? l[1] : p); }
function pillStatus(s) { return h('span', { class: 'pill ' + (CLOSED[s] ? 'ok' : (s === 'חדש' ? 'amber' : '')) }, s); }
function slaPill(t) {
  if (!isOpen(t)) return null;
  var d = slaDue(t); if (!d) return null;
  var left = d.getTime() - Date.now();
  if (left < 0) return h('span', { class: 'pill bad', title: 'יעד SLA: ' + fmtDT(d.toISOString()) }, 'חריגת SLA');
  var hrs = Math.floor(left / 3600000);
  return h('span', { class: 'pill', title: 'יעד SLA: ' + fmtDT(d.toISOString()) }, 'SLA ' + (hrs >= 48 ? Math.floor(hrs / 24) + ' ימים' : hrs + ' שעות'));
}
function followPill(t) {
  if (!isOpen(t) || !t.follow) return null;
  if (followOverdue(t)) return h('span', { class: 'pill bad' }, 'מעקב באיחור ' + fmtF(t.follow));
  if (followToday(t)) return h('span', { class: 'pill amber' }, 'מעקב היום' + (t.follow.length > 10 ? ' ' + t.follow.slice(11, 16) : ''));
  return h('span', { class: 'pill' }, 'מעקב ' + fmtF(t.follow));
}
function prioRank(p) { return { P1: 1, P2: 2, P3: 3, P4: 4 }[p] || 3; }

var NAVS = [
  { t: 'קריאות', items: [['#/tickets?f=open', 'פתוחות'], ['#/tickets?f=follow', 'מעקבים'], ['#/tickets?f=closed', 'נפתר / סגור'], ['#/tickets?f=all', 'כל הקריאות']] },
  { t: 'לוח', items: [['#/board', 'לוח קריאות']] },
  { t: 'CMDB', items: [['#/cmdb/cust', 'לקוחות'], ['#/cmdb/line', 'קווים'], ['#/cmdb/dev', 'מכשירים']] },
  { t: 'כללי', items: [['#/', 'דשבורד'], ['#/settings', 'הגדרות']] }
];
function refreshBadges() {
  var n = vals(S.ticket).filter(function (t) { return followOverdue(t); }).length;
  $$('nav.side a').forEach(function (a) {
    if (a.getAttribute('href') !== '#/tickets?f=follow') return;
    var b = $('.badge', a); if (b) a.removeChild(b);
    if (n) a.appendChild(h('span', { class: 'badge', title: 'מעקבים באיחור' }, String(n)));
  });
}

function buildShell() {
  var root = $('#app');
  var gs = h('input', { class: 'gs', type: 'search', placeholder: 'חיפוש (Ctrl+K)', id: 'gs', autocomplete: 'off' });
  var userBox = h('div', { class: 'hdr-right' },
    h('span', { class: 'who', id: 'who' }, ''),
    h('button', { class: 'hbtn', type: 'button', title: 'נעילת המסך', id: 'lockbtn', onclick: function () { lockApp(); } }, 'נעילה'));
  root.appendChild(h('header', { class: 'top' }, h('div', { class: 'row' },
    h('div', { class: 'brand' }, h('b', {}, 'DeskLite'), h('small', {}, 'מוקד תמיכה עסקית')),
    h('span', { class: 'sp' }), gs, userBox)));
  root.appendChild(h('div', { id: 'savebar', class: 'banner warn', hidden: true, style: 'margin:10px 16px 0' }, 'השמירה לדיסק נכשלה. השינויים האחרונים לא נשמרו. בדקי הרשאות לתיקיית הנתונים בהגדרות, או שמרי גיבוי JSON.'));

  var navFilter = h('input', { type: 'search', placeholder: 'סינון תפריט', class: 'navf', oninput: function () {
    var q = trim(navFilter.value).toLowerCase();
    $$('nav.side .grp').forEach(function (g) {
      var any = false;
      $$('a', g).forEach(function (a) { var m = !q || a.textContent.toLowerCase().indexOf(q) >= 0; a.style.display = m ? '' : 'none'; if (m) any = true; });
      g.style.display = any ? '' : 'none';
    });
  } });
  var side = h('nav', { class: 'side' }, navFilter, NAVS.map(function (g) {
    return h('div', { class: 'grp' }, h('h5', {}, g.t), g.items.map(function (it) { return h('a', { href: it[0] }, it[1]); }));
  }));
  VIEW = h('main', { id: 'view' });
  root.appendChild(h('div', { class: 'layout' }, side, h('div', { class: 'content' }, VIEW, h('footer', { class: 'credit' }, h('bdi', { dir: 'ltr' }, 'by Noga Elbahari · CurlyHead'), ' · גרסה 5'))));
  root.appendChild(h('div', { id: 'toast', hidden: true }));
  initSearch(gs);
  applyPalette(KV.get('palette', 'purple'));
  applyTheme(KV.get('theme', 'light'));
  applyBrightness(KV.get('bright', 100));
}
function applyPalette(p) {
  if (p !== 'gray' && p !== 'neutral') p = 'purple';
  document.documentElement.setAttribute('data-palette', p);
  KV.set('palette', p);
}
function applyTheme(t) {
  if (t !== 'mid' && t !== 'dark') t = 'light';
  document.documentElement.setAttribute('data-theme', t);
  KV.set('theme', t);
}
function applyBrightness(v) {
  v = +v; if (!(v >= 50 && v <= 130)) v = 100;
  document.documentElement.style.filter = v === 100 ? '' : 'brightness(' + v + '%)';
  KV.set('bright', v);
}
function setWho() {
  var w = $('#who'); if (!w) return;
  w.textContent = CUR ? CUR.name + (CUR.team ? ' · ' + CUR.team : '') : '';
  var lb = $('#lockbtn'); if (lb) lb.hidden = !CUR;
}

/* ---------- router ---------- */
var LAST_HASH = '#/', REVERTING = false;
function route() {
  var rawHash = (location.hash || '#/').replace(/^#\/?/, ''), qi = rawHash.indexOf('?');
  var parts = (qi >= 0 ? rawHash.slice(0, qi) : rawHash).split('/').map(decodeURIComponent);
  var name = parts[0] || 'dash';
  var cur = location.hash || '#/'; if (cur === '#') cur = '#/';
  $$('nav.side a').forEach(function (a) { var hr = a.getAttribute('href'); a.className = (hr === cur || (name === 'ticket' && hr === '#/tickets?f=open')) ? 'on' : ''; });
  clear(VIEW); window.scrollTo(0, 0);
  try {
    if (name === 'dash') viewDash();
    else if (name === 'board') viewBoard();
    else if (name === 'tickets') viewTickets();
    else if (name === 'ticket') viewTicket(parts[1]);
    else if (name === 'new') viewNew();
    else if (name === 'cmdb') viewCmdb(parts[1], parts[2]);
    else if (name === 'settings') viewSettings();
    else viewDash();
  } catch (e) {
    VIEW.appendChild(h('div', { class: 'banner warn' }, 'שגיאת תצוגה: ' + e.message));
    if (window.console) console.error(e);
  }
  refreshBadges();
}
window.addEventListener('hashchange', function () {
  if (REVERTING) { REVERTING = false; return; }
  if (DIRTY && !window.confirm('יש שינויים שלא נשמרו. לעזוב את העמוד?')) { REVERTING = true; location.hash = LAST_HASH; return; }
  DIRTY = false; LAST_HASH = location.hash || '#/'; route();
});

/* ---------- dashboard ---------- */
function viewDash() {
  var all = vals(S.ticket), open = all.filter(isOpen);
  var sevenAgo = Date.now() - 7 * 86400000;
  function tile(n, label, hash, hot) { return h('a', { class: 'tile' + (hot && n ? ' hot' : ''), href: hash }, h('b', {}, String(n)), h('span', {}, label)); }
  var overdue = open.filter(followOverdue), today = open.filter(followToday), breached = open.filter(slaBreached);
  var crit = open.filter(function (t) { return t.priority === 'P1' || t.priority === 'P2'; });
  var resolved7 = all.filter(function (t) { return t.resolved && new Date(t.resolved).getTime() > sevenAgo; });
  VIEW.appendChild(h('h1', { class: 'pt' }, 'דשבורד'));
  VIEW.appendChild(h('div', { class: 'tiles' },
    tile(open.length, 'קריאות פתוחות', '#/tickets'), tile(overdue.length, 'מעקבים באיחור', '#/tickets?f=overdue', true), tile(today.length, 'מעקבים להיום', '#/tickets?f=today'),
    tile(breached.length, 'חריגות SLA', '#/tickets?f=sla', true), tile(crit.length, 'P1 / P2 פתוחות', '#/tickets?f=crit', true), tile(resolved7.length, 'נפתרו ב-7 ימים אחרונים', '#/tickets?f=closed'),
    tile(vals(S.cust).length, 'לקוחות ב-CMDB', '#/cmdb')));

  function bars(title, counts) {
    var max = Math.max.apply(null, counts.map(function (c) { return c[1]; }).concat([1]));
    return h('section', { class: 'card' }, h('h2', {}, title), counts.map(function (c) {
      return h('div', { class: 'barrow' }, h('span', { class: 'nm' }, c[0]), h('div', { class: 'tr' }, h('div', { class: 'fl', style: 'width:' + Math.round(c[1] / max * 100) + '%' })), h('b', {}, String(c[1])));
    }));
  }
  function listCard(title, arr, empty) {
    return h('section', { class: 'card' }, h('h2', {}, title), arr.length ? arr.slice(0, 10).map(function (t) {
      return h('div', { style: 'padding:5px 0;border-bottom:1px solid var(--line);display:flex;gap:8px;align-items:center;flex-wrap:wrap' },
        tlink(t.id), h('span', {}, t.title), h('span', { class: 'sp', style: 'flex:1' }), pillPri(t.priority), followPill(t));
    }) : h('div', { class: 'empty' }, empty));
  }
  VIEW.appendChild(h('div', { class: 'cols2' },
    listCard('מעקבים: באיחור והיום', overdue.concat(today), 'אין מעקבים דחופים'),
    listCard('חריגות SLA', breached.sort(function (a, b) { return prioRank(a.priority) - prioRank(b.priority); }), 'אין חריגות')));
  VIEW.appendChild(h('div', { class: 'cols2' },
    bars('פתוחות לפי צוות', TEAMS.map(function (tm) { return [tm, open.filter(function (t) { return t.team === tm; }).length]; }).concat([['ללא צוות', open.filter(function (t) { return !t.team; }).length]])),
    bars('לפי סטטוס', STATUSES.map(function (s) { return [s, all.filter(function (t) { return t.status === s; }).length]; }))));
  var recent = all.slice().sort(function (a, b) { return a.updated < b.updated ? 1 : -1; });
  VIEW.appendChild(listCard('עודכנו לאחרונה', recent, 'עוד אין קריאות. לחצי "קריאה חדשה" או ייבאי תיעודים בהגדרות.'));
}

/* ---------- board ---------- */
function resolveModal(id, target, after) {
  var outSel = mkInput({ t: 'select', o: OUTCOMES }), note = h('textarea', { dir: 'auto', rows: 3 });
  var cur = S.ticket[id]; if (cur && cur.outcome) outSel.value = cur.outcome;
  modal(target === 'סגור' ? 'סגירת קריאה' : 'פתרון קריאה', h('div', {}, h('label', { class: 'f' }, 'תוצאה', outSel), h('label', { class: 'f', style: 'margin-top:8px' }, 'הערת סיום (לא חובה)', note)),
    [{ label: 'אישור', cls: 'prim', fn: function () { setStatus(id, target, outSel.value, trim(note.value)); if (after) after(); } }, { label: 'ביטול' }]);
}
function viewBoard() {
  var bf = KV.get('bf', { team: '', mine: false, q: '', closed: false });
  function saveBf() { KV.set('bf', bf); draw(); }
  var wrap = h('div');
  VIEW.appendChild(h('h1', { class: 'pt' }, 'לוח קריאות'));
  VIEW.appendChild(wrap);
  function draw() {
    clear(wrap);
    var q = trim(bf.q).toLowerCase(), me = agentName();
    var bar = h('div', { class: 'bar' },
      h('button', { class: 'chip' + (!bf.team ? ' on' : ''), onclick: function () { bf.team = ''; saveBf(); } }, 'כל הצוותים'),
      TEAMS.map(function (tm) { return h('button', { class: 'chip' + (bf.team === tm ? ' on' : ''), onclick: function () { bf.team = tm; saveBf(); } }, tm); }),
      h('button', { class: 'chip' + (bf.mine ? ' on' : ''), onclick: function () { bf.mine = !bf.mine; saveBf(); } }, 'שלי'),
      h('button', { class: 'chip' + (bf.closed ? ' on' : ''), onclick: function () { bf.closed = !bf.closed; saveBf(); } }, 'הצג סגורות'),
      h('span', { class: 'sp' }),
      h('input', { type: 'search', placeholder: 'סינון בלוח', value: bf.q, oninput: function (e) { bf.q = e.target.value; KV.set('bf', bf); drawCols(); } }),
      h('button', { class: 'prim', onclick: function () { go('#/new'); } }, '+ קריאה חדשה'));
    wrap.appendChild(bar);
    var colsBox = h('div', { class: 'board' }); wrap.appendChild(colsBox);
    function drawCols() {
      clear(colsBox);
      var qq = trim(bf.q).toLowerCase();
      var cols = bf.closed ? STATUSES : BOARD_COLS;
      var list = vals(S.ticket).filter(function (t) {
        if (bf.team && t.team !== bf.team) return false;
        if (bf.mine && (t.assignee || '') !== me) return false;
        if (qq && searchHay(t).indexOf(qq) < 0) return false;
        return true;
      });
      cols.forEach(function (st) {
        var items = list.filter(function (t) { return t.status === st; }).sort(function (a, b) { return prioRank(a.priority) - prioRank(b.priority) || (a.updated < b.updated ? 1 : -1); });
        var col = h('div', { class: 'colm', 'data-st': st }, h('h4', {}, h('span', {}, st), h('span', {}, String(items.length))));
        col.addEventListener('dragover', function (e) { e.preventDefault(); col.classList.add('over'); });
        col.addEventListener('dragleave', function () { col.classList.remove('over'); });
        col.addEventListener('drop', function (e) {
          e.preventDefault(); col.classList.remove('over');
          var id = e.dataTransfer.getData('text/plain'); if (!id || !S.ticket[id] || S.ticket[id].status === st) return;
          if (CLOSED[st]) resolveModal(id, st, draw); else { setStatus(id, st); draw(); }
        });
        items.forEach(function (t) {
          var card = h('div', { class: 'kcard', draggable: 'true', 'data-id': t.id },
            h('div', { class: 'n' }, h('span', {}, t.id), pillPri(t.priority)),
            h('div', { class: 't' }, t.title),
            h('div', { class: 'm' }, t.team ? h('span', { class: 'pill team' }, t.team) : null, t.outage ? h('span', { class: 'pill bad' }, 'מרכזייה מושבתת') : null, slaPill(t), followPill(t),
              t.assignee ? h('span', { class: 'muted' }, t.assignee) : null));
          card.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', t.id); card.classList.add('drag'); });
          card.addEventListener('dragend', function () { card.classList.remove('drag'); });
          card.addEventListener('click', function () { go('#/ticket/' + t.id); });
          col.appendChild(card);
        });
        if (!items.length) col.appendChild(h('div', { class: 'empty' }, '-'));
        colsBox.appendChild(col);
      });
    }
    drawCols();
  }
  draw();
}

/* ---------- ticket list ---------- */
var TSORT = { k: 'updated', dir: -1 };
function searchHay(t) {
  var parts = [t.id, t.title, t.company, t.caller, t.phone, t.ban, t.nv, t.psid, t.hd, t.asm, t.pnia, t.cid, t.kramer, t.complaint, t.checks, t.addr, t.status, t.team, t.assignee];
  (t.lines || []).forEach(function (l) { parts.push(l.code, l.box, l.tag); });
  (t.devices || []).forEach(function (d) { parts.push(d.name, d.ip, d.mac, d.model); });
  (t.auths || []).concat(t.callers || []).forEach(function (c) { parts.push(c.n, c.p); });
  return parts.filter(Boolean).join(' ').toLowerCase();
}
function viewTickets() {
  var qs = {}; (location.hash.split('?')[1] || '').split('&').forEach(function (p) { var i = p.split('='); if (i[0]) qs[i[0]] = decodeURIComponent(i[1] || ''); });
  var fl = KV.get('tf', { status: 'open', team: '', pri: '', q: '' });
  if (qs.f) { fl = { status: 'open', team: '', pri: '', q: '', special: qs.f }; if (qs.f === 'closed') { fl.status = 'closed'; fl.special = ''; } if (qs.f === 'all') { fl.status = 'all'; fl.special = ''; } if (qs.f === 'open') fl.special = ''; }
  var box = h('div');
  VIEW.appendChild(h('h1', { class: 'pt' }, 'קריאות'));
  VIEW.appendChild(box);
  function draw() {
    clear(box);
    function sel(key, opts) {
      var s = mkInput({ t: 'select', o: opts, blank: false }); s.value = fl[key] || ''; s.style.width = 'auto'; s.style.marginTop = '0';
      s.addEventListener('change', function () { fl[key] = s.value; fl.special = ''; KV.set('tf', { status: fl.status, team: fl.team, pri: fl.pri, q: fl.q }); draw(); });
      return s;
    }
    var q = h('input', { type: 'search', placeholder: 'חיפוש', value: fl.q || '', oninput: function (e) { fl.q = e.target.value; KV.set('tf', { status: fl.status, team: fl.team, pri: fl.pri, q: fl.q }); drawRows(); } });
    box.appendChild(h('div', { class: 'bar' },
      sel('status', [['open', 'פתוחות'], ['all', 'הכל'], ['closed', 'נפתרו / סגורות']].concat(STATUSES.map(function (s) { return [s, s]; }))),
      sel('team', [['', 'כל הצוותים']].concat(TEAMS.map(function (x) { return [x, x]; }))),
      sel('pri', [['', 'כל העדיפויות']].concat(PRIORITIES)), q,
      fl.special ? h('span', { class: 'pill amber' }, { follow: 'מעקבים', overdue: 'מעקבים באיחור', today: 'מעקבים להיום', sla: 'חריגות SLA', crit: 'P1 / P2', mine: 'הקריאות שלי' }[fl.special] || fl.special) : null,
      h('span', { class: 'sp' }), h('button', { class: 'prim', onclick: function () { go('#/new'); } }, '+ קריאה חדשה')));
    var tb = h('div'); box.appendChild(h('section', { class: 'card' }, tb));
    function drawRows() {
      clear(tb);
      var qq = trim(fl.q).toLowerCase();
      var list = vals(S.ticket).filter(function (t) {
        if (fl.status === 'open' && !isOpen(t)) return false;
        if (fl.status === 'closed' && isOpen(t)) return false;
        if (STATUSES.indexOf(fl.status) >= 0 && t.status !== fl.status) return false;
        if (fl.team && t.team !== fl.team) return false;
        if (fl.pri && t.priority !== fl.pri) return false;
        if (fl.special === 'follow' && !(isOpen(t) && t.follow)) return false;
        if (fl.special === 'overdue' && !followOverdue(t)) return false;
        if (fl.special === 'today' && !followToday(t)) return false;
        if (fl.special === 'sla' && !slaBreached(t)) return false;
        if (fl.special === 'mine' && (t.assignee || '') !== agentName()) return false;
        if (fl.special === 'crit' && !(isOpen(t) && (t.priority === 'P1' || t.priority === 'P2'))) return false;
        if (qq && searchHay(t).indexOf(qq) < 0) return false;
        return true;
      });
      function key(t) { var k = TSORT.k; return k === 'priority' ? prioRank(t.priority) : (t[k] || ''); }
      list.sort(function (a, b) { var x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * TSORT.dir; });
      var cols = [['id', 'מספר'], ['title', 'כותרת'], ['company', 'חברה'], ['status', 'סטטוס'], ['priority', 'עדיפות'], ['team', 'צוות'], ['follow', 'מעקב'], ['updated', 'עודכן']];
      var tbl = h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, cols.map(function (c) {
        return h('th', { onclick: function () { TSORT = { k: c[0], dir: TSORT.k === c[0] ? -TSORT.dir : 1 }; drawRows(); } }, c[1] + (TSORT.k === c[0] ? (TSORT.dir > 0 ? ' ▲' : ' ▼') : ''));
      }))), h('tbody', {}, list.map(function (t) {
        var tr = h('tr', { class: 'r', onclick: function () { go('#/ticket/' + t.id); } },
          h('td', {}, t.id), h('td', {}, t.title, t.outage ? h('span', { class: 'pill bad', style: 'margin-inline-start:6px' }, 'מושבתת') : null), h('td', {}, t.company || ''), h('td', {}, pillStatus(t.status)),
          h('td', {}, pillPri(t.priority)), h('td', {}, t.team || ''), h('td', {}, followPill(t) || (t.follow ? fmtF(t.follow) : '')), h('td', {}, fmtDT(t.updated)));
        return tr;
      })));
      tb.appendChild(h('div', { class: 'muted', style: 'margin-bottom:6px' }, list.length + ' קריאות'));
      tb.appendChild(list.length ? colResize(tbl, 'tickets') : h('div', { class: 'empty' }, 'אין קריאות להצגה'));
    }
    drawRows();
  }
  draw();
}

/* ---------- new ticket ---------- */
function viewNew() {
  VIEW.appendChild(h('h1', { class: 'pt' }, 'קריאה חדשה'));
  var form = ticketForm(null, true);
  var draft = KV.get('draft', null);
  var info = h('div', { class: 'banner info', hidden: !draft },
    h('span', {}, draft ? 'נמצאה טיוטה מ-' + fmtDT(draft.saved) : ''),
    h('button', { class: 'sec', type: 'button', onclick: function () { form.load(draft.f); info.hidden = true; DIRTY = true; } }, 'שחזר טיוטה'),
    h('button', { class: 'sec', type: 'button', onclick: function () { KV.del('draft'); info.hidden = true; } }, 'מחק טיוטה'));
  VIEW.appendChild(info);
  VIEW.appendChild(form.el);
  var dt = null;
  form.el.addEventListener('input', function () {
    clearTimeout(dt); dt = setTimeout(function () {
      var f = form.collect(); var any = ['company', 'caller', 'phone', 'complaint', 'checks', 'dump', 'ban', 'title'].some(function (k) { return f[k]; }) || f.lines.length || f.devices.length;
      if (form.scan() || !any) KV.del('draft'); else KV.set('draft', { saved: nowIso(), f: f });
    }, 800);
  });
  var save = h('button', { class: 'prim', type: 'button', onclick: function () {
    var f = form.collect();
    if (!(f.title || f.company || f.complaint || f.caller || f.dump)) { toast('ממלאים לפחות חברה, פונה או תלונה'); return; }
    var id = saveTicket(null, f); DIRTY = false; KV.del('draft'); toast('הקריאה נוצרה: ' + id); go('#/ticket/' + id);
  } }, 'צור קריאה');
  VIEW.appendChild(h('div', { class: 'stick' }, save, h('button', { class: 'sec', type: 'button', onclick: function () { go('#/tickets'); } }, 'ביטול'), h('span', { class: 'hint' }, 'הטיוטה נשמרת אוטומטית (לא נשמרת אם מזוהה סיסמה).')));
}

/* ---------- ticket detail ---------- */
function relatedTickets(t) {
  return vals(S.ticket).filter(function (o) {
    if (o.id === t.id) return false;
    return (t.cust && o.cust === t.cust) || (t.ban && o.ban === t.ban) || (t.lineIds || []).some(function (l) { return (o.lineIds || []).indexOf(l) >= 0; });
  }).sort(function (a, b) { return a.created < b.created ? 1 : -1; });
}
function viewTicket(id) {
  var t = S.ticket[id];
  if (!t || t._del) { VIEW.appendChild(h('div', { class: 'banner warn' }, 'הקריאה ' + id + ' לא נמצאה.')); return; }
  var form = ticketForm(t, false);
  VIEW.appendChild(h('h1', { class: 'pt' }, t.id, ' ', pillStatus(t.status), pillPri(t.priority), t.team ? h('span', { class: 'pill team' }, t.team) : null, t.outage ? h('span', { class: 'pill bad' }, 'מרכזייה מושבתת') : null, slaPill(t), followPill(t)));
  VIEW.appendChild(h('div', { class: 'muted', style: 'margin:-6px 0 12px' }, t.title));

  var cur0 = STATUSES.indexOf(t.status);
  VIEW.appendChild(h('div', { class: 'ribbon' }, STATUSES.map(function (s, i) {
    return h('button', { type: 'button', class: 'step' + (i === cur0 ? ' cur' : '') + (i < cur0 ? ' done' : ''), onclick: function () {
      if (s === t.status) return;
      if (DIRTY && !window.confirm('יש שינויים שלא נשמרו שיאבדו. להמשיך?')) return;
      DIRTY = false;
      if (CLOSED[s]) resolveModal(id, s, route); else { setStatus(id, s); route(); }
    } }, s);
  })));
  var topbar = h('div', { class: 'bar tb' });
  VIEW.appendChild(topbar);
  var side = h('div');
  var detail = h('div', { class: 'detail' }, h('div', {}, form.el), side);
  VIEW.appendChild(detail);

  /* actions */
  function act(label, fn, cls) { return h('button', { class: cls || 'sec', type: 'button', onclick: fn }, label); }
  function copy(text, ok) {
    var ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.appendChild(ta); ta.select();
    var done = false; try { done = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    if (done) toast(ok); else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast(ok); }, function () { toast('ההעתקה חסומה'); });
  }
  var acts = h('div', { class: 'bar' });
  if (isOpen(t)) { acts.appendChild(act('סמן כנפתר', function () { resolveModal(id, 'נפתר', route); }, 'prim')); }
  else acts.appendChild(act('פתח מחדש', function () { setStatus(id, 'בטיפול'); route(); }, 'prim'));
  if (t.status !== 'סגור') acts.appendChild(act('סגור', function () { resolveModal(id, 'סגור', route); }));
  acts.appendChild(act('שמור כקובץ TXT', function () {
    var cur = S.ticket[id];
    postP('write', { sub: 'notes', name: stampOf(cur) + ' ' + id + '.txt', text: ticketToTxt(cur), bom: true }).then(function (r) {
      if (r && r.ok) toast('נשמר: ' + r.dir + ' / ' + r.name, 6000); else toast('השמירה נכשלה' + (r && r.err ? ': ' + r.err : ''));
    });
  }));
  acts.appendChild(act('העתק כתיעוד', function () { copy(ticketToTxt(S.ticket[id]), 'הועתק'); }));
  if (t.handoffKey) acts.appendChild(act('העתק טופס העברה', function () { copy(handoffText(S.ticket[id]), 'טופס ההעברה הועתק'); }));
  acts.appendChild(act('מחק', function () { confirmBox('מחיקת קריאה', 'למחוק את ' + id + '? אפשר לשחזר רק מגיבוי.', 'מחק', function () { deleteEntity('ticket', id); toast('נמחקה'); go('#/tickets'); }, true); }, 'danger'));
  side.appendChild(h('section', { class: 'card' }, h('h2', {}, 'פעולות'), acts,
    h('dl', { class: 'kv' }, h('dt', {}, 'נפתחה'), h('dd', {}, fmtDT(t.created)), h('dt', {}, 'עודכנה'), h('dd', {}, fmtDT(t.updated)),
      t.resolved ? [h('dt', {}, 'נפתרה'), h('dd', {}, fmtDT(t.resolved))] : null, h('dt', {}, 'יעד SLA'), h('dd', {}, slaDue(t) ? fmtDT(slaDue(t).toISOString()) : ''))));

  /* journal */
  var jkind = mkInput({ t: 'select', o: [['comment', 'הערה'], ['call', 'שיחה עם לקוח'], ['tech', 'פעולה טכנית']], blank: false });
  var jtext = h('textarea', { dir: 'auto', rows: 3, placeholder: 'מה קרה / מה נבדק' });
  var jwarn = h('div', { class: 'banner warn', hidden: true }, 'זוהה טקסט שנראה כמו סיסמה. מומלץ להסיר.');
  jtext.addEventListener('input', function () { jwarn.hidden = !jtext.value.split('\n').some(looksSecret); });
  var jlist = h('div');
  function drawJ() {
    clear(jlist);
    var js = journalOf(id);
    if (!js.length) jlist.appendChild(h('div', { class: 'empty' }, 'אין רשומות ביומן'));
    js.forEach(function (j) {
      jlist.appendChild(h('div', { class: 'jr k-' + j.kind }, h('div', { class: 'hd' }, h('b', {}, JR_KINDS[j.kind] || j.kind), h('span', {}, fmtDT(j.created)), h('span', {}, j.by || '')), h('div', { class: 'tx' }, j.text)));
    });
  }
  side.appendChild(h('section', { class: 'card' }, h('h2', {}, 'יומן'), jwarn, h('div', { class: 'grid', style: 'grid-template-columns:150px 1fr' }, h('label', { class: 'f' }, 'סוג', jkind), h('label', { class: 'f' }, 'רשומה', jtext)),
    h('p', {}, h('button', { class: 'prim', type: 'button', onclick: function () {
      var v = trim(jtext.value); if (!v) return; addJr(id, jkind.value, v); jtext.value = ''; jwarn.hidden = true; drawJ();
    } }, 'הוסף ליומן')), jlist));
  drawJ();

  /* attachments */
  var attBox = h('div');
  function drawAtt() {
    clear(attBox);
    var cur = S.ticket[id], atts = cur.atts || [];
    if (!atts.length) attBox.appendChild(h('div', { class: 'empty' }, 'אין קבצים'));
    atts.forEach(function (a, i) {
      var url = '/api/file?t=' + encodeURIComponent((BOOT && BOOT.token) || '') + '&f=' + encodeURIComponent(a.s);
      var isImg = /\.(png|jpe?g|gif|webp|bmp)$/i.test(a.n);
      attBox.appendChild(h('div', { class: 'att' }, isImg && HOST ? h('img', { src: url, alt: a.n }) : h('div', { class: 'ic' }, (a.n.split('.').pop() || 'file').slice(0, 5).toUpperCase()),
        h('div', { style: 'flex:1;min-width:0' }, HOST ? h('a', { class: 'lnk', href: url, target: '_blank', rel: 'noopener' }, a.n) : h('span', {}, a.n), h('div', { class: 'muted' }, (a.kind || '') + (a.cap ? ': ' + a.cap : ''))),
        h('button', { class: 'danger', type: 'button', onclick: function () {
          var c2 = S.ticket[id], list2 = (c2.atts || []).slice(); list2.splice(i, 1);
          commit([{ e: 'ticket', k: id, op: 'put', f: { atts: list2 } }, { e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'change', text: 'קובץ הוסר מהרשימה: ' + a.n, by: agentName() } }]); drawAtt(); drawJ();
        } }, 'הסר')));
    });
  }
  var fkind = mkInput({ t: 'select', o: ['צילום מסך', 'פלט פקודה', 'קובץ קונפיג', 'לוג', 'אחר'], blank: false }), fcap = h('input', { type: 'text', dir: 'auto', placeholder: 'כיתוב: מה רואים בקובץ' });
  var fin = h('input', { type: 'file', multiple: true });
  fin.addEventListener('change', function () {
    var files = Array.prototype.slice.call(fin.files); fin.value = '';
    if (!HOST) { toast('צירוף קבצים זמין רק באפליקציית המחשב'); return; }
    var chain = Promise.resolve(), added = [];
    files.forEach(function (file) {
      chain = chain.then(function () {
        return new Promise(function (res) {
          var r = new FileReader();
          r.onload = function () { postP('attach', { name: file.name, data: r.result }).then(function (x) { if (x && x.ok) added.push({ n: file.name, s: x.stored, kind: fkind.value, cap: trim(fcap.value), t: nowIso() }); else toast('צירוף נכשל: ' + file.name); res(); }); };
          r.onerror = function () { res(); }; r.readAsDataURL(file);
        });
      });
    });
    chain.then(function () {
      if (!added.length) return;
      var cur = S.ticket[id];
      commit([{ e: 'ticket', k: id, op: 'put', f: { atts: (cur.atts || []).concat(added) } }, { e: 'jr', k: 'j' + uid(), op: 'put', f: { tk: id, kind: 'change', text: 'צורפו קבצים: ' + added.map(function (a) { return a.n; }).join(', '), by: agentName() } }]);
      fcap.value = ''; drawAtt(); drawJ();
    });
  });
  side.appendChild(h('section', { class: 'card' }, h('h2', {}, 'קבצים ותמונות'), attBox, h('div', { class: 'grid', style: 'grid-template-columns:130px 1fr;margin-top:8px' }, h('label', { class: 'f' }, 'סוג', fkind), h('label', { class: 'f' }, 'כיתוב', fcap)), h('div', { style: 'margin-top:8px' }, fin)));
  drawAtt();

  /* CMDB links + related */
  var cm = h('div');
  var cu = t.cust && S.cust[t.cust] && !S.cust[t.cust]._del ? S.cust[t.cust] : null;
  if (cu) cm.appendChild(h('div', {}, 'לקוח: ', h('a', { class: 'lnk', href: '#/cmdb/cust/' + cu.id }, cu.company || cu.id)));
  (t.lineIds || []).forEach(function (l) { cm.appendChild(h('div', {}, 'קו: ', h('a', { class: 'lnk', href: '#/cmdb/line/' + l }, l.replace('LN-', '')))); });
  (t.devIds || []).forEach(function (d) { var dv = S.dev[d]; if (dv) cm.appendChild(h('div', {}, 'מכשיר: ', h('a', { class: 'lnk', href: '#/cmdb/dev/' + d }, (dv.name || dv.model || d) + (dv.ip ? ' (' + dv.ip + ')' : '')))); });
  if (!cm.firstChild) cm.appendChild(h('div', { class: 'empty' }, 'אין רשומות CMDB מקושרות'));
  var rel = relatedTickets(t).slice(0, 8);
  side.appendChild(h('section', { class: 'card' }, h('h2', {}, 'CMDB וקריאות קשורות'), cm,
    rel.length ? [h('div', { class: 'sub' }, 'קריאות קשורות (אותו לקוח / קו)'), rel.map(function (o) { return h('div', { style: 'padding:3px 0' }, tlink(o.id), ' ', o.title, ' ', pillStatus(o.status)); })] : null));

  /* sticky save */
  var saveBtn = h('button', { class: 'prim', type: 'button', onclick: function () {
    var f = form.collect(); f.title = f.title || '';
    var nid = saveTicket(id, f); DIRTY = false; toast('נשמר'); route();
  } }, 'שמור שינויים');
  topbar.appendChild(h('button', { class: 'prim', type: 'button', onclick: function () { saveBtn.click(); } }, 'עדכון'));
  topbar.appendChild(isOpen(t) ? h('button', { class: 'sec', type: 'button', onclick: function () { resolveModal(id, 'נפתר', route); } }, 'פתרון') : h('button', { class: 'sec', type: 'button', onclick: function () { setStatus(id, 'בטיפול'); route(); } }, 'פתיחה מחדש'));
  topbar.appendChild(h('button', { class: 'danger', type: 'button', onclick: function () { confirmBox('מחיקת קריאה', 'למחוק את ' + id + '? אפשר לשחזר רק מגיבוי.', 'מחק', function () { deleteEntity('ticket', id); DIRTY = false; toast('נמחקה'); go('#/tickets'); }, true); } }, 'מחיקה'));
  form.el.parentNode.appendChild(h('div', { class: 'stick' }, saveBtn, h('button', { class: 'sec', type: 'button', onclick: function () { DIRTY = false; route(); } }, 'בטל שינויים'), h('span', { class: 'hint' }, 'כל שינוי נרשם ביומן.')));
}

/* ======================= knowledge base, CMDB, settings, search, boot ======================= */

/* ---------- tiny markdown (input is escaped first) ---------- */
function md(src) {
  var lines = String(src || '').replace(/\r/g, '').split('\n'), out = [], i = 0, list = null;
  function inline(s) {
    s = esc(s);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/\[([^\]]+)\]\((https?:[^)\s"']+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return s;
  }
  function closeList() { if (list) { out.push('</' + list + '>'); list = null; } }
  while (i < lines.length) {
    var l = lines[i];
    if (/^```/.test(l)) {
      closeList(); var code = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
      out.push('<pre>' + esc(code.join('\n')) + '</pre>'); i++; continue;
    }
    var hm = /^(#{1,3})\s+(.*)$/.exec(l);
    if (hm) { closeList(); out.push('<h' + hm[1].length + '>' + inline(hm[2]) + '</h' + hm[1].length + '>'); i++; continue; }
    var um = /^\s*[-*]\s+(.*)$/.exec(l), om = /^\s*\d+[.)]\s+(.*)$/.exec(l);
    if (um || om) {
      var want = um ? 'ul' : 'ol';
      if (list !== want) { closeList(); out.push('<' + want + '>'); list = want; }
      out.push('<li>' + inline((um || om)[1]) + '</li>'); i++; continue;
    }
    closeList();
    if (!trim(l)) { i++; continue; }
    out.push('<p>' + inline(l) + '</p>'); i++;
  }
  closeList();
  return out.join('\n');
}

/* ---------- knowledge base ---------- */
function viewKb(a, b) {
  if (a === 'new') return kbEdit(null);
  if (a && b === 'edit') return kbEdit(a);
  if (a) return kbShow(a);
  var fl = KV.get('kf', { team: '', q: '' });
  var box = h('div'); VIEW.appendChild(h('h1', { class: 'pt' }, 'מאגר ידע')); VIEW.appendChild(box);
  function draw() {
    clear(box);
    function save() { KV.set('kf', fl); draw(); }
    box.appendChild(h('div', { class: 'bar' },
      h('button', { class: 'chip' + (!fl.team ? ' on' : ''), onclick: function () { fl.team = ''; save(); } }, 'כל הצוותים'),
      TEAMS.map(function (tm) { return h('button', { class: 'chip' + (fl.team === tm ? ' on' : ''), onclick: function () { fl.team = tm; save(); } }, tm); }),
      h('span', { class: 'sp' }),
      h('input', { type: 'search', placeholder: 'חיפוש במאמרים', value: fl.q, oninput: function (e) { fl.q = e.target.value; KV.set('kf', fl); rows(); } }),
      h('button', { class: 'prim', onclick: function () { go('#/kb/new'); } }, '+ מאמר חדש')));
    var tb = h('section', { class: 'card' }); box.appendChild(tb);
    function rows() {
      clear(tb);
      var qq = trim(fl.q).toLowerCase();
      var list = vals(S.kb).filter(function (k) {
        if (fl.team && (k.teams || []).indexOf(fl.team) < 0) return false;
        return !qq || (k.id + ' ' + k.title + ' ' + (k.tags || '') + ' ' + (k.body || '')).toLowerCase().indexOf(qq) >= 0;
      }).sort(function (x, y) { return x.updated < y.updated ? 1 : -1; });
      if (!list.length) { tb.appendChild(h('div', { class: 'empty' }, 'אין מאמרים. לחצי "מאמר חדש".')); return; }
      tb.appendChild(colResize(h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['מספר', 'כותרת', 'צוותים', 'תגיות', 'סטטוס', 'עודכן'].map(function (c) { return h('th', {}, c); }))),
        h('tbody', {}, list.map(function (k) {
          return h('tr', { class: 'r', onclick: function () { go('#/kb/' + k.id); } }, h('td', {}, k.id), h('td', {}, k.title), h('td', {}, (k.teams || []).join(', ') || 'כללי'), h('td', {}, k.tags || ''),
            h('td', {}, h('span', { class: 'pill ' + (k.status === 'טיוטה' ? 'amber' : 'ok') }, k.status || 'מפורסם')), h('td', {}, fmtDT(k.updated)));
        }))), 'kb'));
    }
    rows();
  }
  draw();
}
function kbShow(id) {
  var k = S.kb[id];
  if (!k || k._del) { VIEW.appendChild(h('div', { class: 'banner warn' }, 'המאמר לא נמצא.')); return; }
  var body = h('div', { class: 'md' }); body.innerHTML = md(k.body);
  var used = vals(S.ticket).filter(function (t) { return (t.kbs || []).indexOf(id) >= 0; });
  VIEW.appendChild(h('h1', { class: 'pt' }, k.title, ' ', h('span', { class: 'pill ' + (k.status === 'טיוטה' ? 'amber' : 'ok') }, k.status || 'מפורסם')));
  VIEW.appendChild(h('div', { class: 'bar' }, h('a', { class: 'lnk', href: '#/kb' }, '‹ כל המאמרים'), h('span', { class: 'sp' }),
    h('button', { class: 'sec', onclick: function () {
      var ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = k.title + '\n\n' + k.body; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('הועתק'); } catch (e) {} document.body.removeChild(ta);
    } }, 'העתק טקסט'),
    h('button', { class: 'prim', onclick: function () { go('#/kb/' + id + '/edit'); } }, 'עריכה')));
  VIEW.appendChild(h('div', { class: 'detail' }, h('section', { class: 'card' }, body),
    h('div', {}, h('section', { class: 'card' }, h('h2', {}, 'פרטים'), h('dl', { class: 'kv' },
      h('dt', {}, 'מספר'), h('dd', {}, k.id), h('dt', {}, 'צוותים'), h('dd', {}, (k.teams || []).join(', ') || 'כללי'), h('dt', {}, 'תגיות'), h('dd', {}, k.tags || ''),
      h('dt', {}, 'עודכן'), h('dd', {}, fmtDT(k.updated)))),
      h('section', { class: 'card' }, h('h2', {}, 'קריאות שקשורות למאמר'), used.length ? used.map(function (t) { return h('div', { style: 'padding:3px 0' }, tlink(t.id), ' ', t.title); }) : h('div', { class: 'empty' }, 'אין')))));
}
function kbEdit(id) {
  var k = id ? S.kb[id] : null;
  if (id && (!k || k._del)) { VIEW.appendChild(h('div', { class: 'banner warn' }, 'המאמר לא נמצא.')); return; }
  k = k || { teams: [], status: 'מפורסם', body: '' };
  VIEW.appendChild(h('h1', { class: 'pt' }, id ? 'עריכת מאמר ' + id : 'מאמר חדש'));
  var title = h('input', { type: 'text', dir: 'auto', value: k.title || '' }), tags = h('input', { type: 'text', dir: 'auto', value: k.tags || '' });
  var status = mkInput({ t: 'select', o: ['מפורסם', 'טיוטה'], blank: false }); status.value = k.status || 'מפורסם';
  var teams = (k.teams || []).slice();
  var chips = h('div', { class: 'bar' });
  function drawChips() { clear(chips); TEAMS.forEach(function (tm) { chips.appendChild(h('button', { type: 'button', class: 'chip' + (teams.indexOf(tm) >= 0 ? ' on' : ''), onclick: function () { var i = teams.indexOf(tm); if (i >= 0) teams.splice(i, 1); else teams.push(tm); markDirty(); drawChips(); } }, tm)); }); chips.appendChild(h('span', { class: 'hint' }, 'ללא תיוג = כללי')); }
  drawChips();
  var body = h('textarea', { dir: 'auto', class: 'mono', style: 'min-height:420px;direction:auto', placeholder: '# כותרת\n\nטקסט, רשימות עם -, קוד עם ```' }); body.value = k.body || '';
  var prev = h('div', { class: 'md' }); prev.innerHTML = md(body.value);
  var warn = h('div', { class: 'banner warn', hidden: true }, 'זוהה טקסט שנראה כמו סיסמה. תיעוד טכני בלבד: מומלץ להסיר.');
  body.addEventListener('input', function () { markDirty(); prev.innerHTML = md(body.value); warn.hidden = !body.value.split('\n').some(looksSecret); });
  [title, tags, status].forEach(function (e) { e.addEventListener('input', markDirty); e.addEventListener('change', markDirty); });
  VIEW.appendChild(h('section', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f full' }, 'כותרת', title), h('label', { class: 'f' }, 'תגיות (מופרדות בפסיק)', tags), h('label', { class: 'f' }, 'סטטוס', status)), h('div', { class: 'sub' }, 'צוותים'), chips));
  VIEW.appendChild(warn);
  VIEW.appendChild(h('div', { class: 'kbwrap' }, h('section', { class: 'card' }, h('h2', {}, 'תוכן (Markdown)'), body), h('section', { class: 'card' }, h('h2', {}, 'תצוגה מקדימה'), prev)));
  VIEW.appendChild(h('div', { class: 'stick' }, h('button', { class: 'prim', onclick: function () {
    if (!trim(title.value)) { toast('חסרה כותרת'); return; }
    var kid = id || nextId('KB-', S.kb, 4);
    commit([{ e: 'kb', k: kid, op: 'put', f: { title: trim(title.value), tags: trim(tags.value), status: status.value, teams: teams.slice(), body: body.value } }]);
    DIRTY = false; toast('נשמר'); go('#/kb/' + kid);
  } }, 'שמור'), h('button', { class: 'sec', onclick: function () { DIRTY = false; go(id ? '#/kb/' + id : '#/kb'); } }, 'ביטול'),
    id ? h('button', { class: 'danger', onclick: function () { confirmBox('מחיקת מאמר', 'למחוק את ' + id + '?', 'מחק', function () { deleteEntity('kb', id); DIRTY = false; go('#/kb'); }, true); } }, 'מחק') : null));
}

/* ---------- CMDB ---------- */
var CM = {
  cust: { label: 'לקוחות', one: 'לקוח', prefix: 'CUS-', fields: [['company', 'חברה'], ['cid', 'ח"פ', 'ltr'], ['ban', 'BAN', 'ltr'], ['nv', 'NV', 'ltr'], ['psid', 'PSID', 'ltr'], ['kramer', 'קרמר', 'ltr'], ['addr', 'כתובת', '', 1], ['notes', 'הערות (טכני בלבד)', 'ta', 1]],
    title: function (r) { return r.company || r.ban || r.id; }, cols: ['company', 'cid', 'ban', 'nv', 'addr'] },
  line: { label: 'קווים', one: 'קו', fields: [['code', 'קוד קו', 'ltr'], ['type', 'סוג הקו', LN_TYPES], ['use', 'שימוש הקו', LN_USES], ['box', 'תיבה', 'ltr'], ['tag', 'תג', 'ltr'], ['loc', 'מיקום'], ['port', 'פורט', 'ltr'], ['note', 'הערה', '', 1], ['cust', 'לקוח', 'cust']],
    title: function (r) { return r.code || r.id; }, cols: ['code', 'type', 'use', 'box', 'cust'] },
  dev: { label: 'מכשירים', one: 'מכשיר', prefix: 'DEV-', fields: [['name', 'שם מכשיר', 'ltr'], ['model', 'יצרן / דגם', 'ltr'], ['ip', 'IP', 'ltr'], ['mac', 'MAC / SN', 'ltr'], ['port', 'פורט', 'ltr'], ['loc', 'מיקום'], ['access', 'גישה (היכן שמור, לא הסיסמה)', '', 1], ['cust', 'לקוח', 'cust']],
    title: function (r) { return r.name || r.model || r.id; }, cols: ['name', 'model', 'ip', 'mac', 'cust'] }
};
function custName(id) { var c = id && S.cust[id]; return c && !c._del ? (c.company || c.id) : ''; }
function cmCell(kind, r, col) {
  if (col === 'cust') return custName(r.cust);
  return r[col] || '';
}
function viewCmdb(kind, id) {
  if (!kind || !CM[kind]) kind = 'cust';
  if (id) return cmDetail(kind, id);
  var q = KV.get('cq', ''), box = h('div');
  VIEW.appendChild(h('h1', { class: 'pt' }, 'CMDB'));
  VIEW.appendChild(h('div', { class: 'bar' }, Object.keys(CM).map(function (k) { return h('a', { class: 'chip' + (k === kind ? ' on' : ''), href: '#/cmdb/' + k, style: 'text-decoration:none' }, CM[k].label + ' (' + vals(S[k]).length + ')'); }),
    h('span', { class: 'sp' }), h('input', { type: 'search', placeholder: 'חיפוש', value: q, oninput: function (e) { q = e.target.value; KV.set('cq', q); draw(); } }),
    h('button', { class: 'prim', onclick: function () { go('#/cmdb/' + kind + '/new'); } }, '+ ' + CM[kind].one + ' חדש')));
  VIEW.appendChild(box);
  function draw() {
    clear(box);
    var qq = trim(q).toLowerCase(), def = CM[kind];
    var list = vals(S[kind]).filter(function (r) { return !qq || (def.cols.concat(['id', 'notes', 'note']).map(function (c) { return cmCell(kind, r, c); }).join(' ')).toLowerCase().indexOf(qq) >= 0; })
      .sort(function (a, b) { return def.title(a) < def.title(b) ? -1 : 1; });
    if (!list.length) { box.appendChild(h('section', { class: 'card' }, h('div', { class: 'empty' }, 'אין רשומות. הן נוצרות אוטומטית מקריאות, או ידנית.'))); return; }
    var heads = def.cols.map(function (c) { return def.fields.filter(function (f) { return f[0] === c; })[0][1]; });
    box.appendChild(h('section', { class: 'card' }, colResize(h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, heads.map(function (x) { return h('th', {}, x); }), h('th', {}, 'קריאות'))),
      h('tbody', {}, list.map(function (r) {
        return h('tr', { class: 'r', onclick: function () { go('#/cmdb/' + kind + '/' + r.id); } }, def.cols.map(function (c) { return h('td', {}, cmCell(kind, r, c)); }), h('td', {}, String(ticketsFor(kind, r).length)));
      }))), 'cmdb_' + kind)));
  }
  draw();
}
function ticketsFor(kind, r) {
  return vals(S.ticket).filter(function (t) {
    if (kind === 'cust') return t.cust === r.id;
    if (kind === 'line') return (t.lineIds || []).indexOf(r.id) >= 0;
    return (t.devIds || []).indexOf(r.id) >= 0;
  }).sort(function (a, b) { return a.created < b.created ? 1 : -1; });
}
function cmDetail(kind, id) {
  var def = CM[kind], isNew = id === 'new', r = isNew ? {} : S[kind][id];
  if (!isNew && (!r || r._del)) { VIEW.appendChild(h('div', { class: 'banner warn' }, 'הרשומה לא נמצאה.')); return; }
  VIEW.appendChild(h('h1', { class: 'pt' }, def.one + ': ' + (isNew ? 'חדש' : def.title(r))));
  VIEW.appendChild(h('div', { class: 'bar' }, h('a', { class: 'lnk', href: '#/cmdb/' + kind }, '‹ ' + def.label)));
  var inputs = {}, grid = h('div', { class: 'grid' });
  def.fields.forEach(function (f) {
    var key = f[0], lab = f[1], type = f[2], full = f[3], el;
    if (type === 'cust') { el = mkInput({ t: 'select', o: [['', '-']].concat(vals(S.cust).map(function (c) { return [c.id, c.company || c.id]; })), blank: false }); }
    else if (isArr(type)) el = mkInput({ t: 'select', o: type });
    else if (type === 'ta') el = mkInput({ t: 'textarea', rows: 3 });
    else el = mkInput({ cls: type === 'ltr' ? 'ltr' : '' });
    el.value = r[key] || ''; inputs[key] = el; el.addEventListener('input', markDirty); el.addEventListener('change', markDirty);
    grid.appendChild(h('label', { class: 'f' + (full || type === 'ta' ? ' full' : '') }, lab, el));
  });
  var warn = h('div', { class: 'banner warn', hidden: true }, 'זוהה טקסט שנראה כמו סיסמה. הסירי לפני השמירה.');
  grid.addEventListener('input', function () { warn.hidden = !Object.keys(inputs).some(function (k) { return inputs[k].value.split('\n').some(looksSecret); }); });
  VIEW.appendChild(h('section', { class: 'card' }, warn, grid));
  VIEW.appendChild(h('div', { class: 'stick', style: 'margin-bottom:12px' }, h('button', { class: 'prim', onclick: function () {
    var f = {}; Object.keys(inputs).forEach(function (k) { f[k] = trim(inputs[k].value); });
    var rid = id;
    if (isNew) {
      if (kind === 'line') { if (!f.code) { toast('חסר קוד קו'); return; } rid = 'LN-' + f.code; if (S.line[rid] && !S.line[rid]._del) { toast('קו כזה כבר קיים'); return; } }
      else rid = nextId(def.prefix, S[kind], 4);
    } else if (kind === 'line') f.code = r.code || f.code;
    commit([{ e: kind, k: rid, op: 'put', f: f }]); DIRTY = false; toast('נשמר'); go('#/cmdb/' + kind + '/' + rid);
  } }, 'שמור'), isNew ? null : h('button', { class: 'danger', onclick: function () {
    confirmBox('מחיקת רשומה', 'למחוק את ' + def.title(r) + '? קריאות קיימות לא ישתנו.', 'מחק', function () { deleteEntity(kind, id); DIRTY = false; go('#/cmdb/' + kind); }, true);
  } }, 'מחק')));
  if (isNew) return;
  var ts = ticketsFor(kind, r);
  VIEW.appendChild(h('section', { class: 'card' }, h('h2', {}, 'קריאות מקושרות (' + ts.length + ')'), ts.length ? ts.map(function (t) { return h('div', { style: 'padding:4px 0;border-bottom:1px solid var(--line)' }, tlink(t.id), ' ', t.title, ' ', pillStatus(t.status), ' ', h('span', { class: 'muted' }, fmtD(localDate(t.created)))); }) : h('div', { class: 'empty' }, 'אין')));
  if (kind === 'cust') {
    var ls = vals(S.line).filter(function (l) { return l.cust === id; }), ds = vals(S.dev).filter(function (d) { return d.cust === id; });
    VIEW.appendChild(h('div', { class: 'cols2' },
      h('section', { class: 'card' }, h('h2', {}, 'קווים'), ls.length ? ls.map(function (l) { return h('div', { style: 'padding:3px 0' }, h('a', { class: 'lnk', href: '#/cmdb/line/' + l.id }, l.code), ' ', l.type || '', ' ', l.use || ''); }) : h('div', { class: 'empty' }, 'אין')),
      h('section', { class: 'card' }, h('h2', {}, 'מכשירים'), ds.length ? ds.map(function (d) { return h('div', { style: 'padding:3px 0' }, h('a', { class: 'lnk', href: '#/cmdb/dev/' + d.id }, d.name || d.model || d.id), ' ', d.ip || ''); }) : h('div', { class: 'empty' }, 'אין'))));
  }
}

/* ---------- global search ---------- */
function initSearch(gs) {
  var res = null, sel = -1;
  function close() { if (res && res.parentNode) res.parentNode.removeChild(res); res = null; sel = -1; }
  function run() {
    var q = trim(gs.value).toLowerCase(); close(); if (!q) return;
    var toks = q.split(/\s+/);
    function match(hay) { hay = hay.toLowerCase(); return toks.every(function (t) { return hay.indexOf(t) >= 0; }); }
    var groups = [
      ['קריאות', vals(S.ticket).filter(function (t) { return match(searchHay(t)); }).slice(0, 8).map(function (t) { return ['#/ticket/' + t.id, t.id + '  ' + t.title, t.status + (t.company ? ' · ' + t.company : '')]; })],
      ['לקוחות', vals(S.cust).filter(function (c) { return match([c.id, c.company, c.cid, c.ban, c.nv, c.addr].join(' ')); }).slice(0, 5).map(function (c) { return ['#/cmdb/cust/' + c.id, c.company || c.id, c.ban ? 'BAN ' + c.ban : '']; })],
      ['קווים', vals(S.line).filter(function (l) { return match([l.code, l.box, l.tag].join(' ')); }).slice(0, 5).map(function (l) { return ['#/cmdb/line/' + l.id, l.code, custName(l.cust)]; })],
      ['מכשירים', vals(S.dev).filter(function (d) { return match([d.name, d.model, d.ip, d.mac].join(' ')); }).slice(0, 5).map(function (d) { return ['#/cmdb/dev/' + d.id, d.name || d.model || d.id, d.ip || '']; })]
    ];
    res = h('div', { id: 'results' });
    var any = false;
    groups.forEach(function (g) {
      if (!g[1].length) return; any = true; res.appendChild(h('h4', {}, g[0]));
      g[1].forEach(function (it) { res.appendChild(h('a', { href: it[0], onclick: close }, it[1], ' ', h('small', {}, it[2]))); });
    });
    if (!any) res.appendChild(h('div', { class: 'empty' }, 'אין תוצאות'));
    var r = gs.getBoundingClientRect(); res.style.top = (r.bottom + window.scrollY + 6) + 'px'; res.style.left = Math.max(8, r.left) + 'px';
    document.body.appendChild(res);
  }
  gs.addEventListener('input', run);
  gs.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { close(); gs.blur(); }
    if (e.key === 'Enter' && res) { var a = $('a', res); if (a) { var href = a.getAttribute('href'); close(); gs.value = ''; location.hash = href; } }
  });
  document.addEventListener('mousedown', function (e) { if (res && e.target !== gs && !res.contains(e.target)) close(); });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); gs.focus(); gs.select(); }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'n' || e.key === 'N') && !e.shiftKey) { /* browsers reserve Ctrl+N */ }
  });
}

/* ---------- settings ---------- */
function download(name, text, bom) {
  if (HOST) {
    return postP('write', { sub: 'exports', name: name, text: text, bom: !!bom }).then(function (r) {
      if (r && r.ok) toast('נשמר: ' + r.dir + ' / ' + r.name, 7000); else toast('השמירה נכשלה' + (r && r.err ? ': ' + r.err : ''));
    });
  }
  var a = h('a', { href: URL.createObjectURL(new Blob([(bom ? '﻿' : '') + text], { type: 'text/plain;charset=utf-8' })), download: name });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  return Promise.resolve();
}
function csvCell(v) { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function ticketsCsv() {
  var cols = ['id', 'title', 'status', 'priority', 'team', 'category', 'assignee', 'company', 'caller', 'phone', 'ban', 'nv', 'hd', 'asm', 'follow', 'created', 'resolved', 'outcome'];
  return [cols.join(',')].concat(vals(S.ticket).sort(function (a, b) { return a.id < b.id ? -1 : 1; }).map(function (t) { return cols.map(function (c) { return csvCell(t[c]); }).join(','); })).join('\r\n');
}
function fullJson() {
  var o = { app: 'DeskLite', version: 1, exported: nowIso() };
  ['ticket', 'kb', 'cust', 'line', 'dev', 'jr'].forEach(function (k) { o[k] = vals(S[k]); });
  return JSON.stringify(o, null, 1);
}
function importJson(text) {
  text = String(text).replace(/^\uFEFF/, '');
  var o; try { o = JSON.parse(text); } catch (e) { return importJsonl(text); }
  if (!o || o.app !== 'DeskLite') throw new Error('לא קובץ גיבוי של DeskLite');
  var evs = [], n = 0;
  ['cust', 'line', 'dev', 'kb', 'ticket', 'jr'].forEach(function (k) {
    (o[k] || []).forEach(function (r) {
      var f = {}; Object.keys(r).forEach(function (p) { if (p !== 'id' && p !== 'created' && p !== 'updated' && p !== '_del') f[p] = r[p]; });
      evs.push({ e: k, k: r.id, op: 'put', f: f, t: r.created || nowIso() }); n++;
    });
  });
  commit(evs); return n;
}
/* events-*.jsonl from backups\ (one event per line): replay the events, report unique records */
function importJsonl(text) {
  var evs = [];
  text.split(/\r?\n/).forEach(function (l) {
    l = l.trim(); if (!l) return;
    var ev; try { ev = JSON.parse(l); } catch (e) { return; }
    if (ev && ev.e && ev.k && S[ev.e]) evs.push(ev);
  });
  if (!evs.length) throw new Error('לא נמצאו רשומות DeskLite בקובץ');
  var keys = {}; evs.forEach(function (ev) { keys[ev.e + ':' + ev.k] = 1; });
  commit(evs); return Object.keys(keys).length;
}

function viewSettings() {
  VIEW.appendChild(h('h1', { class: 'pt' }, 'הגדרות'));
  /* appearance */
  var themeNow = KV.get('theme', 'light');
  var tbtns = h('div', { class: 'seg' }, [['light', 'בהיר'], ['mid', 'מאוזן'], ['dark', 'כהה']].map(function (x) {
    return h('button', { type: 'button', class: x[0] === themeNow ? 'on' : '', onclick: function () { applyTheme(x[0]); $$('button', tbtns).forEach(function (b) { b.className = (b.textContent === x[1]) ? 'on' : ''; }); } }, x[1]);
  }));
  var palNow = KV.get('palette', 'purple');
  var pbtns = h('div', { class: 'seg' }, [['purple', 'סגול'], ['gray', 'שחור-לבן'], ['neutral', 'ניטרלי']].map(function (x) {
    return h('button', { type: 'button', class: x[0] === palNow ? 'on' : '', onclick: function () { applyPalette(x[0]); $$('button', pbtns).forEach(function (b) { b.className = (b.textContent === x[1]) ? 'on' : ''; }); } }, x[1]);
  }));
  var bval = h('b', {}, KV.get('bright', 100) + '%');
  var brange = h('input', { type: 'range', min: '50', max: '130', step: '5', value: String(KV.get('bright', 100)), oninput: function () { bval.textContent = brange.value + '%'; applyBrightness(brange.value); } });
  VIEW.appendChild(h('section', { class: 'card' }, h('h2', {}, 'מראה'),
    h('div', { class: 'grid' }, h('div', {}, h('div', { class: 'sub', style: 'margin-top:0' }, 'ערכת צבעים'), pbtns, h('div', { class: 'sub' }, 'מצב תצוגה'), tbtns), h('div', {}, h('div', { class: 'sub', style: 'margin-top:0' }, 'בהירות התוכנה ', bval), brange)),
    h('p', {}, h('button', { class: 'sec', type: 'button', onclick: function () { brange.value = '100'; bval.textContent = '100%'; applyBrightness(100); } }, 'איפוס בהירות'))));

  /* profile + SLA */
  var agent = CUR ? h('input', { type: 'text', value: CUR.name, disabled: true }) : h('input', { type: 'text', dir: 'auto', value: KV.get('agent', '') || '', placeholder: USERNAME });
  var teamSel = mkInput({ t: 'select', o: TEAMS }); teamSel.value = CUR ? CUR.team || '' : '';
  var sla = slaHours(), slaIn = {};
  var slaGrid = h('div', { class: 'grid' }, PRIORITIES.map(function (p) { var i = h('input', { type: 'number', min: '1', value: String(sla[p[0]]) }); slaIn[p[0]] = i; return h('label', { class: 'f' }, 'SLA ' + p[1] + ' (שעות)', i); }));
  VIEW.appendChild(h('section', { class: 'card' }, h('h2', {}, 'נציג מתעד ו-SLA'),
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'שם הנציג המתעד (נרשם ביומן ובקריאות)', agent), CUR ? h('label', { class: 'f' }, 'צוות (ברירת מחדל לכל קריאה חדשה)', teamSel) : null),
    h('div', { class: 'sub' }, 'יעדי SLA לפי עדיפות'), slaGrid,
    h('p', {}, h('button', { class: 'prim', onclick: function () {
      var o = {}; Object.keys(slaIn).forEach(function (k) { o[k] = +slaIn[k].value > 0 ? +slaIn[k].value : DEFAULT_SLA[k]; }); KV.set('sla', o);
      if (CUR) {
        post('auth/profile', { team: teamSel.value }, function (r) { if (r && r.ok) { CUR.team = r.user.t; setWho(); toast('נשמר'); } else toast('השמירה נכשלה: ' + (r ? r.err : '')); });
      } else { KV.set('agent', trim(agent.value)); toast('נשמר'); }
      refreshBadges();
    } }, 'שמור'))));

  /* security / users */
  if (CUR) {
    var oldp = h('input', { type: 'password', autocomplete: 'current-password' }), newp = h('input', { type: 'password', autocomplete: 'new-password' }), newp2 = h('input', { type: 'password', autocomplete: 'new-password' });
    var idle = h('input', { type: 'number', min: '0', max: '240', value: String(KV.get('idle', 15)) });
    var ulist = h('div');
    function drawUsers() {
      clear(ulist);
      postP('auth/state', {}).then(function (r) {
        if (!r || !r.ok) return;
        r.users.forEach(function (u) {
          ulist.appendChild(h('div', { style: 'display:flex;gap:10px;align-items:center;padding:5px 0;border-bottom:1px solid var(--line)' }, h('b', {}, u.n), h('span', { class: 'muted' }, u.t || ''), h('span', { style: 'flex:1' }),
            u.n.toLowerCase() === CUR.name.toLowerCase() ? h('span', { class: 'pill ok' }, 'מחובר') : h('button', { class: 'danger', type: 'button', onclick: function () {
              var pw = h('input', { type: 'password' });
              modal('מחיקת משתמש ' + u.n, h('div', {}, h('p', {}, 'הנתונים של המשתמש נשארים בקריאות. אישור בסיסמה שלך:'), pw), [{ label: 'מחק', cls: 'danger', fn: function () { post('auth/delete', { name: u.n, pw: pw.value }, function (x) { if (x && x.ok) { toast('נמחק'); drawUsers(); } else toast('לא נמחק: ' + (x ? x.err : '')); }); } }, { label: 'ביטול' }]);
            } }, 'מחק')));
        });
      });
    }
    drawUsers();
    VIEW.appendChild(h('section', { class: 'card' }, h('h2', {}, 'אבטחה ומשתמשים'),
      h('div', { class: 'grid' }, h('label', { class: 'f' }, 'סיסמה נוכחית', oldp), h('label', { class: 'f' }, 'סיסמה חדשה (8 תווים לפחות)', newp), h('label', { class: 'f' }, 'אימות סיסמה חדשה', newp2)),
      h('p', {}, h('button', { class: 'sec', type: 'button', onclick: function () {
        if (newp.value !== newp2.value) { toast('הסיסמאות לא זהות'); return; }
        post('auth/passwd', { old: oldp.value, 'new': newp.value }, function (r) { if (r && r.ok) { toast('הסיסמה הוחלפה'); oldp.value = newp.value = newp2.value = ''; } else toast('לא הוחלפה: ' + (r ? r.err : '')); });
      } }, 'החלפת סיסמה')),
      h('div', { class: 'grid' }, h('label', { class: 'f' }, 'נעילה אוטומטית אחרי (דקות, 0 = כבוי)', idle)),
      h('p', {}, h('button', { class: 'sec', type: 'button', onclick: function () { KV.set('idle', Math.max(0, Math.min(240, +idle.value || 0))); toast('נשמר'); } }, 'שמור נעילה אוטומטית'), ' ', h('button', { class: 'sec', type: 'button', onclick: function () { lockApp(); } }, 'נעל עכשיו')),
      h('div', { class: 'sub' }, 'משתמשים במחשב הזה'), ulist,
      h('p', {}, h('button', { class: 'sec', type: 'button', onclick: function () { newUserModal(drawUsers); } }, '+ משתמש חדש')),
      h('p', { class: 'hint' }, 'הסיסמה נבדקת בתוכנה לפני שהנתונים נטענים. קבצי הנתונים עצמם אינם מוצפנים. שכחת סיסמה: מוחקים את users.json מתיקיית %APPDATA%\\DeskLite ויוצרים משתמש מחדש.')));
  }

  /* data folder */
  var dirEl = h('code', { class: 'ltr', style: 'direction:ltr;display:inline-block;word-break:break-all' }, (BOOT && BOOT.dir) || (HOST ? '' : 'מצב דפדפן: הנתונים נשמרים בדפדפן בלבד'));
  VIEW.appendChild(h('section', { class: 'card' }, h('h2', {}, 'תיקיית נתונים'),
    h('p', {}, dirEl),
    h('div', { class: 'bar' },
      h('button', { class: 'sec', disabled: !HOST, onclick: function () { post('open', {}, function () {}); } }, 'פתח תיקייה'),
      h('button', { class: 'sec', disabled: !HOST, onclick: function () { toast('פותח בורר תיקיות. אם לא מופיע חלון, בדקי בשורת המשימות או הדביקי נתיב למטה', 6000); post('pick', {}, function (r) { if (!r || !r.ok) { toast('שגיאה: ' + (r ? r.err : 'no response'), 12000); return; } if (r.dir) { toast('התיקייה הוחלפה. טוען מחדש...'); setTimeout(function () { location.reload(); }, 800); } else toast('לא נבחרה תיקייה'); }); } }, 'החלף תיקייה'),
      h('button', { class: 'sec', disabled: !HOST, onclick: function () { post('clear', {}, function (r) { if (r && r.ok) { toast('חזרה לברירת מחדל. טוען מחדש...'); setTimeout(function () { location.reload(); }, 800); } }); } }, 'ברירת מחדל'),
      h('button', { class: 'sec', disabled: !HOST, onclick: function () { post('backup', {}, function (r) { toast(r && r.ok ? (r.name ? 'גיבוי נוצר: ' + r.name : 'אין מה לגבות') : 'הגיבוי נכשל'); }); } }, 'גיבוי עכשיו'),
      h('button', { class: 'sec', disabled: !HOST, onclick: function () { post('open', { sub: 'backups' }, function () {}); } }, 'פתח גיבויים')),
    h('div', { class: 'bar' }, (function () {
      var pin = h('input', { type: 'text', class: 'ltr', dir: 'ltr', placeholder: 'C:\\DeskLiteData  או נתיב אחר', style: 'flex:1;min-width:260px' });
      return [pin, h('button', { class: 'prim', disabled: !HOST, onclick: function () {
        var v = trim(pin.value); if (!v) { toast('הדביקי נתיב לתיקייה'); return; }
        post('setdir', { dir: v }, function (r) { if (!r || !r.ok) { toast('לא ניתן להשתמש בתיקייה: ' + (r ? r.err : 'no response'), 12000); return; } toast('התיקייה הוחלפה. טוען מחדש...'); setTimeout(function () { location.reload(); }, 800); });
      } }, 'החל נתיב')];
    })()),
    h('p', { class: 'hint' }, 'events.jsonl: יומן שינויים (append-only) שממנו נבנות כל הקריאות. גיבוי אוטומטי פעם ביום, נשמרים 30 האחרונים. מעבר למחשב אחר: מעתיקים את התיקייה כולה. ' +
      'נטענו ' + EVENT_COUNT + ' אירועים' + (BAD_LINES ? ', דולגו ' + BAD_LINES + ' שורות פגומות.' : '.'))));

  /* export / import */
  var impNotes = h('input', { type: 'file', multiple: true, accept: '.txt' }), impJson = h('input', { type: 'file', accept: '.json,.jsonl' });
  var impRes = h('div', { class: 'hint' });
  impNotes.addEventListener('change', function () {
    var files = Array.prototype.slice.call(impNotes.files); impNotes.value = ''; if (!files.length) return;
    importNotes(files, function (r) { impRes.textContent = 'יובאו ' + r.ok + ' תיעודים' + (r.skip ? ', דולגו ' + r.skip + ' שכבר יובאו' : '') + (r.bad ? ', ' + r.bad + ' קבצים לא זוהו כתיעוד' : '') + '.'; toast('הייבוא הסתיים'); refreshBadges(); });
  });
  impJson.addEventListener('change', function () {
    var f = impJson.files[0]; impJson.value = ''; if (!f) return;
    var r = new FileReader();
    r.onload = function () { try { var n = importJson(String(r.result)); impRes.textContent = 'יובאו ' + n + ' רשומות מהגיבוי.'; } catch (e) { impRes.textContent = 'הייבוא נכשל: ' + e.message; } };
    r.readAsText(f, 'utf-8');
  });
  VIEW.appendChild(h('section', { class: 'card' }, h('h2', {}, 'ייבוא וייצוא'),
    h('div', { class: 'bar' },
      h('button', { class: 'sec', onclick: function () { download('desklite-backup-' + localDate(nowIso()) + '.json', fullJson(), false); } }, 'ייצוא מלא JSON'),
      h('button', { class: 'sec', onclick: function () { download('tickets-' + localDate(nowIso()) + '.csv', ticketsCsv(), true); } }, 'ייצוא קריאות CSV (Excel)'),
      h('button', { class: 'sec', onclick: function () {
        var all = vals(S.ticket), done = 0;
        var chain = Promise.resolve();
        all.forEach(function (t) { chain = chain.then(function () { return postP('write', { sub: 'notes', name: stampOf(t) + ' ' + t.id + '.txt', text: ticketToTxt(t), bom: true }).then(function () { done++; }); }); });
        chain.then(function () { toast('נכתבו ' + done + ' קבצי TXT לתיקיית notes'); });
      }, disabled: !HOST }, 'ייצוא כל הקריאות כ-TXT')),
    h('div', { class: 'sub' }, 'ייבוא תיעודי TXT של CallDoc (נוצרת קריאה לכל קובץ, כולל לקוח, קווים ומכשירים ב-CMDB)'), impNotes,
    h('div', { class: 'sub' }, 'ייבוא גיבוי (JSON מלא, או events-*.jsonl מתיקיית הגיבויים)'), impJson, impRes));

  /* about */
  VIEW.appendChild(h('section', { class: 'card' }, h('h2', {}, 'על המערכת'),
    h('p', { class: 'muted' }, 'DeskLite: מערכת קריאות, מאגר ידע ו-CMDB מקומית. הנתונים נשמרים רק בתיקייה שלך. אין שרת, אין סנכרון ואין התחברות. ' +
      'לא מתעדים כאן סיסמאות ופרטי אשראי: המערכת מזהה ומתריעה על טקסט שנראה כמו סיסמה.'),
    h('p', { class: 'hint' }, 'קיצורים: Ctrl+K חיפוש. גרירת כרטיס בלוח משנה סטטוס.')));
}

/* ---------- users / lock ---------- */
function newUserModal(done) {
  var nm = h('input', { type: 'text', dir: 'auto' }), tm = mkInput({ t: 'select', o: TEAMS }), p1 = h('input', { type: 'password' }), p2 = h('input', { type: 'password' });
  modal('משתמש חדש', h('div', { class: 'grid' }, h('label', { class: 'f' }, 'שם', nm), h('label', { class: 'f' }, 'צוות', tm), h('label', { class: 'f' }, 'סיסמה (8 תווים לפחות)', p1), h('label', { class: 'f' }, 'אימות סיסמה', p2)),
    [{ label: 'צור', cls: 'prim', fn: function () {
      if (p1.value !== p2.value) { toast('הסיסמאות לא זהות'); return false; }
      post('auth/create', { name: nm.value, team: tm.value, pw: p1.value }, function (r) { if (r && r.ok) { toast('המשתמש נוצר'); if (done) done(); } else toast('לא נוצר: ' + (r ? r.err : '')); });
    } }, { label: 'ביטול' }]);
}
var BOOTED = false;
function enterApp(user) {
  CUR = { name: user.n, team: user.t || '' };
  document.body.classList.remove('locked'); setWho();
  loadAll().then(function () {
    if (!location.hash || location.hash === '#') location.hash = '#/';
    LAST_HASH = location.hash; route(); BOOTED = true;
    var n = vals(S.ticket).filter(function (t) { return followOverdue(t); }).length;
    if (n) toast('יש ' + n + ' מעקבים באיחור', 5000);
  });
}
function showLogin(st) {
  document.body.classList.add('locked');
  clear(VIEW);
  var setup = !!st.setup, err = h('div', { class: 'banner warn', hidden: true });
  var nm, tm, p1, p2;
  var box = h('section', { class: 'card login' });
  box.appendChild(h('h2', {}, setup ? 'יצירת משתמש ראשון' : 'כניסה'));
  box.appendChild(err);
  function fail(m) { err.textContent = m; err.hidden = false; }
  var submit;
  if (setup) {
    nm = h('input', { type: 'text', dir: 'auto', value: '' }); tm = mkInput({ t: 'select', o: TEAMS }); p1 = h('input', { type: 'password', autocomplete: 'new-password' }); p2 = h('input', { type: 'password', autocomplete: 'new-password' });
    box.appendChild(h('p', { class: 'muted' }, 'שם הנציג המתעד והצוות יוגדרו כברירת מחדל בכל קריאה חדשה. הסיסמה נדרשת בכל כניסה (8 תווים לפחות).'));
    box.appendChild(h('div', { class: 'stack' }, h('label', { class: 'f' }, 'שם נציג', nm), h('label', { class: 'f' }, 'צוות', tm), h('label', { class: 'f' }, 'סיסמה', p1), h('label', { class: 'f' }, 'אימות סיסמה', p2)));
    submit = function () {
      if (p1.value !== p2.value) { fail('הסיסמאות לא זהות'); return; }
      post('auth/create', { name: nm.value, team: tm.value, pw: p1.value }, function (r) { if (r && r.ok) enterApp(r.user); else fail(r ? r.err : 'no response'); });
    };
  } else {
    var opts = st.users.map(function (u) { return [u.n, u.n + (u.t ? ' (' + u.t + ')' : '')]; });
    nm = mkInput({ t: 'select', o: opts, blank: false }); p1 = h('input', { type: 'password', autocomplete: 'current-password' });
    var last = KV.get('lastUser', ''); if (last) nm.value = last;
    box.appendChild(h('div', { class: 'stack' }, h('label', { class: 'f' }, 'משתמש', nm), h('label', { class: 'f' }, 'סיסמה', p1)));
    submit = function () { post('auth/login', { name: nm.value, pw: p1.value }, function (r) { if (r && r.ok) { KV.set('lastUser', r.user.n); enterApp(r.user); } else { fail(r ? r.err : 'no response'); p1.value = ''; p1.focus(); } }); };
  }
  box.appendChild(h('p', {}, h('button', { class: 'prim', type: 'button', onclick: submit }, setup ? 'צור והיכנס' : 'כניסה')));
  box.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
  VIEW.appendChild(h('div', { class: 'loginwrap' }, box));
  var first = $('input,select', box); if (first) first.focus();
}
function lockApp() {
  if (!HOST) return;
  post('auth/logout', {}, function () {
    CUR = null; S = { ticket: {}, kb: {}, cust: {}, line: {}, dev: {}, jr: {} }; JRIDX = null; DIRTY = false; BOOTED = false;
    var rs = $('#results'); if (rs) rs.parentNode.removeChild(rs);
    var g = $('#gs'); if (g) g.value = '';
    postP('auth/state', {}).then(function (st) { showLogin(st || { setup: false, users: [] }); });
  });
}
window.onLocked = function () { if (BOOTED) lockApp(); };
var LASTACT = Date.now();
['mousemove', 'keydown', 'mousedown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, function () { LASTACT = Date.now(); }, true); });
setInterval(function () {
  var m = +KV.get('idle', 15); if (!(m > 0) || !CUR || !BOOTED) return;
  if (Date.now() - LASTACT > m * 60000) lockApp();
}, 20000);

/* ---------- boot ---------- */
function start() {
  buildShell();
  if (!HOST) { enterBrowser(); return; }
  postP('auth/state', {}).then(function (st) {
    if (st && st.ok && st.user) enterApp(st.user); else showLogin(st || { setup: false, users: [] });
  });
}
function enterBrowser() {
  loadAll().then(function () { LAST_HASH = location.hash || '#/'; route(); BOOTED = true; });
}
start();

})();
