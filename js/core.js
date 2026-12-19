/* 聚好管家 GatherSteward — core logic (pure, testable in Node & browser) */
(function (global) {
  'use strict';
  var VERSION = '1.2.0';

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2, 9);
  }
  function memberCode(seq) {
    var n = String(seq || 1);
    while (n.length < 4) n = '0' + n;
    return 'GS-' + n;
  }
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  /* CSV: quote + formula-injection guard (=,+,-,@,tab,CR prefixes) */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCSV(rows) {
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }
  function parseCSV(text) {
    var rows = [], row = [], cur = '', inQ = false, i, c;
    text = String(text || '').replace(/^\uFEFF/, '');
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
        } else cur += c;
      } else if (c === '"') inQ = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else cur += c;
    }
    row.push(cur);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    return rows;
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function round2(n) { return Math.round(n * 100) / 100; }
  function fmtMoney(n, currency) {
    return (currency || 'HK$') + ' ' + round2(num(n)).toLocaleString('en-HK',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function todayStr(d) {
    d = d || new Date();
    var m = String(d.getMonth() + 1), day = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' +
      (day.length < 2 ? '0' + day : day);
  }
  function addDays(dateStr, days) {
    var p = String(dateStr).split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2] + days);
    return todayStr(d);
  }
  function timeToMin(t) {
    var p = String(t || '0:0').split(':');
    return (+p[0] || 0) * 60 + (+p[1] || 0);
  }

  function emptyState() {
    return {
      version: VERSION,
      org: { name: '', currency: 'HK$' },
      members: [], events: [], registrations: [],
      donations: [], shifts: [], announcements: [], swapRequests: [],
      settings: {
        mode: 'general', lang: 'zh-Hant', fontScale: 1,
        contrast: false, reducedMotion: false, hideAmounts: true,
        pinHash: '', idleLockMin: 0, lockSensitive: false,
        lastBackupAt: '', backupRemindDays: 14
      },
      seq: { member: 0, receipt: 0 }
    };
  }

  /* ---- registration with capacity + waitlist ---- */
  function confirmedCount(state, eventId) {
    return state.registrations.filter(function (r) {
      return r.eventId === eventId && r.status === 'confirmed';
    }).length;
  }
  function register(state, eventId, person) {
    var ev = state.events.find(function (e) { return e.id === eventId; });
    if (!ev) return { ok: false, error: 'event-not-found' };
    var dup = state.registrations.find(function (r) {
      return r.eventId === eventId && r.status !== 'cancelled' &&
        ((person.memberId && r.memberId === person.memberId) ||
         (person.phone && r.phone === person.phone && r.name === person.name));
    });
    if (dup) return { ok: false, error: 'duplicate', registration: dup };
    var full = ev.capacity > 0 && confirmedCount(state, eventId) >= ev.capacity;
    var reg = {
      id: uid('reg'), eventId: eventId,
      memberId: person.memberId || '', name: person.name || '',
      phone: person.phone || '', answers: person.answers || '',
      status: full ? 'waitlist' : 'confirmed',
      checkin: '', checkinAt: '', createdAt: new Date().toISOString()
    };
    state.registrations.push(reg);
    return { ok: true, registration: reg, waitlisted: full };
  }
  function cancelRegistration(state, regId) {
    var reg = state.registrations.find(function (r) { return r.id === regId; });
    if (!reg) return { ok: false, error: 'not-found' };
    var wasConfirmed = reg.status === 'confirmed';
    reg.status = 'cancelled'; reg.checkin = '';
    var promoted = null;
    if (wasConfirmed) {
      var ev = state.events.find(function (e) { return e.id === reg.eventId; });
      if (ev && (ev.capacity === 0 || confirmedCount(state, ev.id) < ev.capacity)) {
        var next = state.registrations
          .filter(function (r) { return r.eventId === ev.id && r.status === 'waitlist'; })
          .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; })[0];
        if (next) { next.status = 'confirmed'; promoted = next; }
      }
    }
    return { ok: true, promoted: promoted };
  }
  function checkin(state, regId, status) {
    var reg = state.registrations.find(function (r) { return r.id === regId; });
    if (!reg) return { ok: false, error: 'not-found' };
    if (reg.status === 'cancelled') return { ok: false, error: 'cancelled' };
    reg.checkin = status || 'present';
    reg.checkinAt = reg.checkin ? new Date().toISOString() : '';
    return { ok: true, registration: reg };
  }
  function checkinByCode(state, eventId, code) {
    code = String(code || '').trim().toUpperCase();
    var member = state.members.find(function (m) {
      return (m.code || '').toUpperCase() === code;
    });
    if (!member) return { ok: false, error: 'code-not-found' };
    var reg = state.registrations.find(function (r) {
      return r.eventId === eventId && r.memberId === member.id && r.status === 'confirmed';
    });
    if (!reg) return { ok: false, error: 'not-registered', member: member };
    return checkin(state, reg.id, 'present');
  }
  function attendanceStats(state, eventId) {
    var regs = state.registrations.filter(function (r) {
      return r.eventId === eventId && r.status !== 'cancelled';
    });
    var s = { registered: regs.length, confirmed: 0, waitlist: 0,
      present: 0, late: 0, early: 0, absent: 0, notMarked: 0 };
    regs.forEach(function (r) {
      if (r.status === 'confirmed') s.confirmed++;
      if (r.status === 'waitlist') s.waitlist++;
      if (r.checkin && s.hasOwnProperty(r.checkin)) s[r.checkin]++;
      else if (r.status === 'confirmed') s.notMarked++;
    });
    s.attended = s.present + s.late + s.early;
    s.rate = s.confirmed ? Math.round(s.attended / s.confirmed * 100) : 0;
    return s;
  }

  /* ---- donations (records only, never payment processing) ---- */
  function nextReceiptNo(state, year) {
    state.seq.receipt = (state.seq.receipt || 0) + 1;
    var n = String(state.seq.receipt);
    while (n.length < 5) n = '0' + n;
    return 'R' + (year || new Date().getFullYear()) + '-' + n;
  }
  function donationSummary(state, filter) {
    filter = filter || {};
    var list = state.donations.filter(function (d) {
      if (filter.year && String(d.date).slice(0, 4) !== String(filter.year)) return false;
      if (filter.from && d.date < filter.from) return false;
      if (filter.to && d.date > filter.to) return false;
      if (filter.fund && d.fund !== filter.fund) return false;
      return true;
    });
    var byFund = {}, byMethod = {}, total = 0, verified = 0, pending = 0;
    list.forEach(function (d) {
      var a = num(d.amount); total += a;
      byFund[d.fund || '-'] = round2((byFund[d.fund || '-'] || 0) + a);
      byMethod[d.method || '-'] = round2((byMethod[d.method || '-'] || 0) + a);
      if (d.status === 'verified') verified += a; else pending += a;
    });
    return { count: list.length, total: round2(total),
      verifiedTotal: round2(verified), pendingTotal: round2(pending),
      byFund: byFund, byMethod: byMethod, list: list };
  }

  /* ---- volunteer shifts ---- */
  function shiftConflicts(state, candidate) {
    /* candidate: {id?, date, time, endTime, assignees:[]} */
    var conflicts = [];
    (candidate.assignees || []).forEach(function (mid) {
      state.shifts.forEach(function (s) {
        if (candidate.id && s.id === candidate.id) return;
        if (s.date !== candidate.date) return;
        if ((s.assignees || []).indexOf(mid) < 0) return;
        var overlap = timeToMin(candidate.time) < timeToMin(s.endTime || s.time) &&
          timeToMin(s.time) < timeToMin(candidate.endTime || candidate.time);
        if (overlap) conflicts.push({ memberId: mid, shiftId: s.id, title: s.title });
      });
    });
    return conflicts;
  }
  function shiftVacancies(state, fromDate) {
    return state.shifts.filter(function (s) {
      return (!fromDate || s.date >= fromDate) &&
        (s.assignees || []).length < (s.needed || 1);
    }).map(function (s) {
      return { shift: s, missing: (s.needed || 1) - (s.assignees || []).length };
    });
  }
  function volunteerHours(state, filter) {
    filter = filter || {};
    var hours = {};
    state.shifts.forEach(function (s) {
      if (filter.from && s.date < filter.from) return;
      if (filter.to && s.date > filter.to) return;
      var h = Math.max(0, (timeToMin(s.endTime) - timeToMin(s.time)) / 60);
      (s.assignees || []).forEach(function (mid) {
        hours[mid] = round2((hours[mid] || 0) + h);
      });
    });
    return hours;
  }

  /* ---- recurring events (basic weekly/monthly expansion) ---- */
  function expandRecurrence(ev, count) {
    var out = [], i, date = ev.date;
    count = Math.max(1, Math.min(count || 1, 52));
    for (i = 0; i < count; i++) {
      var copy = JSON.parse(JSON.stringify(ev));
      copy.id = i === 0 ? ev.id : uid('ev');
      copy.date = date;
      out.push(copy);
      if (ev.recurrence === 'weekly') date = addDays(date, 7);
      else if (ev.recurrence === 'biweekly') date = addDays(date, 14);
      else if (ev.recurrence === 'monthly') {
        var p = date.split('-');
        var d = new Date(+p[0], +p[1], +p[2]); /* +1 month via 0-based */
        date = todayStr(d);
      } else break;
    }
    return out;
  }

  /* ---- import / export: API keys NEVER included ---- */
  var SECRET_KEYS = ['apiKey', 'api_key', 'key', 'token', 'secret', 'password', 'agents'];
  function stripSecrets(obj) {
    if (Array.isArray(obj)) return obj.map(stripSecrets);
    if (obj && typeof obj === 'object') {
      var out = {};
      Object.keys(obj).forEach(function (k) {
        if (SECRET_KEYS.indexOf(k) >= 0) return;
        out[k] = stripSecrets(obj[k]);
      });
      return out;
    }
    return obj;
  }
  function exportData(state) {
    var clean = stripSecrets(JSON.parse(JSON.stringify(state)));
    if (clean.settings) clean.settings.pinHash = '';
    return {
      app: 'GatherSteward', version: VERSION,
      exportedAt: new Date().toISOString(), data: clean
    };
  }
  function validateImport(payload) {
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'not-object' };
    var data = payload.data || payload;
    var arrays = ['members', 'events', 'registrations', 'donations', 'shifts', 'announcements', 'swapRequests'];
    for (var i = 0; i < arrays.length; i++) {
      if (data[arrays[i]] != null && !Array.isArray(data[arrays[i]]))
        return { ok: false, error: 'bad-' + arrays[i] };
    }
    if (!arrays.some(function (k) { return Array.isArray(data[k]); }))
      return { ok: false, error: 'no-data' };
    var base = emptyState();
    arrays.forEach(function (k) { base[k] = data[k] || []; });
    if (data.org) base.org = { name: String(data.org.name || ''), currency: String(data.org.currency || 'HK$') };
    if (data.settings) {
      ['mode', 'lang', 'fontScale', 'contrast', 'reducedMotion', 'hideAmounts', 'idleLockMin', 'lockSensitive', 'lastBackupAt', 'backupRemindDays']
        .forEach(function (k) { if (data.settings[k] != null) base.settings[k] = data.settings[k]; });
      base.settings.pinHash = ''; /* PIN never imported */
    }
    if (data.seq) base.seq = { member: num(data.seq.member), receipt: num(data.seq.receipt) };
    return { ok: true, state: stripSecrets(base) };
  }
  function membersFromCSV(text, startSeq) {
    var rows = parseCSV(text);
    if (!rows.length) return { members: [], skipped: 0 };
    var head = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var hasHeader = head.some(function (h) {
      return ['name', '姓名', '名字', 'phone', '電話', 'email', '電郵'].indexOf(h) >= 0;
    });
    var idx = { name: 0, phone: 1, email: 2, group: 3, tags: 4, family: -1, pickup: -1 };
    if (hasHeader) {
      head.forEach(function (h, i) {
        if (['name', '姓名', '名字'].indexOf(h) >= 0) idx.name = i;
        else if (['phone', '電話', '手机', '手機'].indexOf(h) >= 0) idx.phone = i;
        else if (['email', '電郵', '邮箱', '郵箱'].indexOf(h) >= 0) idx.email = i;
        else if (['group', '分組', '分组', '小組', '小组'].indexOf(h) >= 0) idx.group = i;
        else if (['tags', '標籤', '标签'].indexOf(h) >= 0) idx.tags = i;
        else if (['family', '家庭', '家庭單位', '家庭单位'].indexOf(h) >= 0) idx.family = i;
        else if (['pickup', '接送人', '授權接送人', '授权接送人'].indexOf(h) >= 0) idx.pickup = i;
      });
      rows = rows.slice(1);
    }
    var members = [], skipped = 0, seq = startSeq || 0;
    rows.forEach(function (r) {
      var name = String(r[idx.name] || '').trim().replace(/^'/, '');
      if (!name) { skipped++; return; }
      seq++;
      members.push({
        id: uid('mem'), code: memberCode(seq), name: name,
        phone: String(r[idx.phone] || '').trim(),
        email: String(r[idx.email] || '').trim(),
        group: String(r[idx.group] || '').trim(),
        tags: String(r[idx.tags] || '').split(/[;；]/).map(function (s) { return s.trim(); }).filter(Boolean),
        consent: false, emergency: '', childNote: '', isChild: false, note: '',
        family: idx.family >= 0 ? String(r[idx.family] || '').trim() : '',
        pickupPersons: idx.pickup >= 0 ? String(r[idx.pickup] || '').trim() : '',
        pickupCode: '',
        createdAt: new Date().toISOString()
      });
    });
    return { members: members, skipped: skipped, seq: seq };
  }

  /* ---- report centre (v1.1.0): pure, local-only, testable ---- */
  function parseDateStr(s) {
    var p = String(s || '').split('-');
    if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  /* preset: week (Mon-Sun) / month / quarter / year / custom */
  function dateRange(preset, today, customFrom, customTo) {
    var base = parseDateStr(today) || new Date();
    var y = base.getFullYear(), m = base.getMonth();
    if (preset === 'week') {
      var dow = (base.getDay() + 6) % 7; /* Monday = 0 */
      var mon = new Date(y, m, base.getDate() - dow);
      return { preset: 'week', from: todayStr(mon),
        to: todayStr(new Date(y, m, base.getDate() - dow + 6)) };
    }
    if (preset === 'quarter') {
      var qm = Math.floor(m / 3) * 3;
      return { preset: 'quarter', from: todayStr(new Date(y, qm, 1)),
        to: todayStr(new Date(y, qm + 3, 0)) };
    }
    if (preset === 'year') {
      return { preset: 'year', from: y + '-01-01', to: y + '-12-31' };
    }
    if (preset === 'custom') {
      var from = parseDateStr(customFrom) ? customFrom : todayStr(new Date(y, m, 1));
      var to = parseDateStr(customTo) ? customTo : todayStr(new Date(y, m + 1, 0));
      if (from > to) { var tmp = from; from = to; to = tmp; }
      return { preset: 'custom', from: from, to: to };
    }
    return { preset: 'month', from: todayStr(new Date(y, m, 1)),
      to: todayStr(new Date(y, m + 1, 0)) };
  }
  function inRange(dateStr, range) {
    var d = String(dateStr || '').slice(0, 10);
    return !!d && d >= range.from && d <= range.to;
  }
  function countBy(list, keyFn) {
    var out = {};
    list.forEach(function (x) {
      var k = keyFn(x) || '-';
      out[k] = (out[k] || 0) + 1;
    });
    return out;
  }
  function objToRows(obj, valueKey) {
    return Object.keys(obj).sort().map(function (k) {
      var row = { label: k };
      row[valueKey || 'value'] = obj[k];
      return row;
    });
  }
  var REPORT_TYPES = ['summary', 'events', 'members', 'donations', 'volunteers', 'notices'];
  /* opts: {from,to, includeDonorDetail, includeContacts}
     Privacy defaults: donations anonymous aggregate (no donor names),
     members aggregate (no contact detail). Detail only on explicit opt-in. */
  function buildReport(state, type, opts) {
    opts = opts || {};
    if (REPORT_TYPES.indexOf(type) < 0) type = 'summary';
    var range = { from: opts.from || '0000-01-01', to: opts.to || '9999-12-31' };
    var report = { type: type, from: range.from, to: range.to,
      org: (state.org && state.org.name) || '',
      currency: (state.org && state.org.currency) || 'HK$',
      summary: [], tables: [], charts: [],
      containsPersonal: false, containsContacts: false,
      containsDonorDetail: false, sensitiveAmounts: false };
    var events = state.events.filter(function (e) { return inRange(e.date, range); })
      .sort(function (a, b) { return (a.date + (a.time || '')) < (b.date + (b.time || '')) ? -1 : 1; });
    var don = donationSummary(state, range);
    var hoursMap = volunteerHours(state, range);
    var totalHours = round2(Object.keys(hoursMap).reduce(function (a, k) {
      return a + hoursMap[k]; }, 0));
    var newMembers = state.members.filter(function (mb) {
      return inRange(String(mb.createdAt || '').slice(0, 10), range); });

    if (type === 'summary' || type === 'events') {
      var totConfirmed = 0, totAttended = 0, totWait = 0, totLate = 0, totAbsent = 0;
      var eventRows = events.map(function (ev) {
        var s = attendanceStats(state, ev.id);
        totConfirmed += s.confirmed; totAttended += s.attended;
        totWait += s.waitlist; totLate += s.late; totAbsent += s.absent;
        return { title: ev.title, date: ev.date, confirmed: s.confirmed,
          waitlist: s.waitlist, attended: s.attended, late: s.late,
          absent: s.absent, rate: s.rate };
      });
      var overallRate = totConfirmed ? Math.round(totAttended / totConfirmed * 100) : 0;
      if (type === 'summary') {
        report.sensitiveAmounts = true;
        report.summary = [
          { key: 'eventCount', value: events.length },
          { key: 'attendedVisits', value: totAttended },
          { key: 'attendanceRate', value: overallRate, suffix: '%' },
          { key: 'newMembers', value: newMembers.length },
          { key: 'volunteerHours', value: totalHours },
          { key: 'donationCount', value: don.count },
          { key: 'donationTotal', value: don.total, money: true }
        ];
        report.charts.push({ id: 'byFund', data: don.byFund, format: 'money' });
        report.tables.push({ id: 'byFund', columns: ['label', 'amount'],
          rows: objToRows(don.byFund, 'amount') });
        report.tables.push({ id: 'events', columns: ['title', 'date', 'confirmed', 'attended', 'rate'],
          rows: eventRows });
      } else {
        report.summary = [
          { key: 'eventCount', value: events.length },
          { key: 'confirmed', value: totConfirmed },
          { key: 'waitlist', value: totWait },
          { key: 'attendedVisits', value: totAttended },
          { key: 'late', value: totLate },
          { key: 'absent', value: totAbsent },
          { key: 'attendanceRate', value: overallRate, suffix: '%' }
        ];
        var attendedByEvent = {};
        eventRows.forEach(function (r) {
          attendedByEvent[r.title + ' (' + r.date + ')'] = r.attended; });
        report.charts.push({ id: 'attendedByEvent', data: attendedByEvent, format: 'number' });
        report.tables.push({ id: 'events',
          columns: ['title', 'date', 'confirmed', 'waitlist', 'attended', 'late', 'absent', 'rate'],
          rows: eventRows });
        var ga = groupAttendance(state, range);
        report.tables.push({ id: 'bySmallGroup', columns: ['label', 'confirmed', 'attended', 'rate'],
          rows: ga.byGroup });
        report.tables.push({ id: 'byFamilyAttendance', columns: ['label', 'confirmed', 'attended', 'rate'],
          rows: ga.byFamily });
      }
    } else if (type === 'members') {
      var current = state.members.filter(function (mb) {
        var d = String(mb.createdAt || '').slice(0, 10);
        return !d || d <= range.to;
      });
      var consentCount = current.filter(function (mb) { return mb.consent; }).length;
      var byGroup = countBy(current, function (mb) { return mb.group; });
      var byTag = {};
      current.forEach(function (mb) {
        (mb.tags || []).forEach(function (tg) { byTag[tg] = (byTag[tg] || 0) + 1; });
      });
      report.summary = [
        { key: 'memberTotal', value: current.length },
        { key: 'newMembers', value: newMembers.length },
        { key: 'groupCount', value: Object.keys(byGroup).filter(function (k) { return k !== '-'; }).length },
        { key: 'consentCount', value: consentCount },
        { key: 'consentRate', value: current.length ? Math.round(consentCount / current.length * 100) : 0, suffix: '%' },
        { key: 'childCount', value: current.filter(function (mb) { return mb.isChild; }).length }
      ];
      var byFamily = countBy(current, function (mb) { return mb.family; });
      report.charts.push({ id: 'byGroup', data: byGroup, format: 'number' });
      report.tables.push({ id: 'byGroup', columns: ['label', 'count'], rows: objToRows(byGroup, 'count') });
      report.tables.push({ id: 'byFamily', columns: ['label', 'count'], rows: objToRows(byFamily, 'count') });
      report.tables.push({ id: 'byTag', columns: ['label', 'count'], rows: objToRows(byTag, 'count') });
      if (opts.includeContacts) {
        report.containsPersonal = true;
        report.containsContacts = true;
        report.tables.push({ id: 'memberDetail',
          columns: ['code', 'name', 'group', 'phone', 'email', 'consent'],
          rows: current.map(function (mb) {
            return { code: mb.code || '', name: mb.name || '', group: mb.group || '',
              phone: mb.phone || '', email: mb.email || '', consent: mb.consent ? 'Y' : 'N' };
          }) });
      }
    } else if (type === 'donations') {
      report.sensitiveAmounts = true;
      var pendingCount = don.list.filter(function (d) { return d.status !== 'verified'; }).length;
      var byMonth = {};
      don.list.forEach(function (d) {
        var mk = String(d.date).slice(0, 7);
        byMonth[mk] = round2((byMonth[mk] || 0) + num(d.amount));
      });
      report.summary = [
        { key: 'donationTotal', value: don.total, money: true },
        { key: 'donationCount', value: don.count },
        { key: 'verifiedTotal', value: don.verifiedTotal, money: true },
        { key: 'pendingVerifyCount', value: pendingCount },
        { key: 'pendingTotal', value: don.pendingTotal, money: true }
      ];
      report.charts.push({ id: 'byFund', data: don.byFund, format: 'money' });
      report.charts.push({ id: 'byMonth', data: byMonth, format: 'money' });
      report.tables.push({ id: 'byFund', columns: ['label', 'amount'], rows: objToRows(don.byFund, 'amount') });
      report.tables.push({ id: 'byMethod', columns: ['label', 'amount'], rows: objToRows(don.byMethod, 'amount') });
      report.tables.push({ id: 'byMonth', columns: ['label', 'amount'], rows: objToRows(byMonth, 'amount') });
      if (opts.includeDonorDetail) {
        report.containsDonorDetail = true;
        report.containsPersonal = don.list.some(function (d) {
          return !d.anonymous && d.donor; });
        report.tables.push({ id: 'donationDetail',
          columns: ['date', 'donor', 'fund', 'method', 'amount', 'receiptNo', 'status'],
          rows: don.list.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; })
            .map(function (d) {
              return { date: d.date, donor: d.anonymous ? '' : (d.donor || ''),
                fund: d.fund || '', method: d.method || '', amount: round2(num(d.amount)),
                receiptNo: d.receiptNo || '', status: d.status || 'pending' };
            }) });
      }
    } else if (type === 'volunteers') {
      var shifts = state.shifts.filter(function (s) { return inRange(s.date, range); });
      var needed = 0, assigned = 0, vacancyShifts = 0;
      var byRole = {};
      var shiftCountByPerson = {};
      shifts.forEach(function (s) {
        needed += (s.needed || 1);
        assigned += (s.assignees || []).length;
        if ((s.assignees || []).length < (s.needed || 1)) vacancyShifts++;
        var h = Math.max(0, (timeToMin(s.endTime) - timeToMin(s.time)) / 60) *
          (s.assignees || []).length;
        byRole[s.role || '-'] = round2((byRole[s.role || '-'] || 0) + h);
        (s.assignees || []).forEach(function (mid) {
          shiftCountByPerson[mid] = (shiftCountByPerson[mid] || 0) + 1; });
      });
      var nameOf = function (id) {
        var mb = state.members.find(function (x) { return x.id === id; });
        return mb ? mb.name : id;
      };
      var perPerson = Object.keys(hoursMap).map(function (id) {
        return { name: nameOf(id), hours: hoursMap[id], shifts: shiftCountByPerson[id] || 0 };
      }).sort(function (a, b) { return b.hours - a.hours; });
      report.containsPersonal = perPerson.length > 0;
      report.summary = [
        { key: 'volunteerHours', value: totalHours },
        { key: 'shiftCount', value: shifts.length },
        { key: 'volunteerCount', value: perPerson.length },
        { key: 'vacancyShifts', value: vacancyShifts },
        { key: 'missingPeople', value: Math.max(0, needed - assigned) },
        { key: 'fillRate', value: needed ? Math.round(assigned / needed * 100) : 0, suffix: '%' }
      ];
      var hoursByName = {};
      perPerson.forEach(function (p) { hoursByName[p.name] = p.hours; });
      report.charts.push({ id: 'perVolunteer', data: hoursByName, format: 'hours' });
      report.charts.push({ id: 'byRole', data: byRole, format: 'hours' });
      report.tables.push({ id: 'perVolunteer', columns: ['name', 'hours', 'shifts'], rows: perPerson });
      report.tables.push({ id: 'vacancies',
        columns: ['title', 'role', 'date', 'needed', 'assigned', 'missing'],
        rows: shifts.filter(function (s) {
          return (s.assignees || []).length < (s.needed || 1);
        }).map(function (s) {
          return { title: s.title, role: s.role || '', date: s.date,
            needed: s.needed || 1, assigned: (s.assignees || []).length,
            missing: (s.needed || 1) - (s.assignees || []).length };
        }) });
    } else if (type === 'notices') {
      var notices = state.announcements.filter(function (n) {
        return inRange(String(n.sentAt || n.createdAt || '').slice(0, 10), range);
      }).sort(function (a, b) {
        return String(a.createdAt || '') < String(b.createdAt || '') ? -1 : 1; });
      var sentCount = notices.filter(function (n) { return n.status === 'sent'; }).length;
      var byAudience = countBy(notices, function (n) { return n.audience; });
      report.summary = [
        { key: 'noticeTotal', value: notices.length },
        { key: 'noticeSent', value: sentCount },
        { key: 'noticeDraft', value: notices.length - sentCount }
      ];
      report.charts.push({ id: 'byAudience', data: byAudience, format: 'number' });
      report.tables.push({ id: 'notices', columns: ['title', 'audience', 'status', 'date'],
        rows: notices.map(function (n) {
          return { title: n.title || '', audience: n.audience || '',
            status: n.status || 'draft',
            date: String(n.sentAt || n.createdAt || '').slice(0, 10) };
        }) });
      report.tables.push({ id: 'byAudience', columns: ['label', 'count'],
        rows: objToRows(byAudience, 'count') });
    }
    return report;
  }
  /* labels: {title, org, range, summary:{key:label}, tables:{id:label}, columns:{key:label}} */
  function reportToCSV(report, labels) {
    labels = labels || {};
    var rows = [[labels.title || report.type],
      [labels.org || report.org || ''],
      [labels.range || (report.from + ' ~ ' + report.to)], []];
    report.summary.forEach(function (s) {
      rows.push([(labels.summary && labels.summary[s.key]) || s.key,
        s.money ? round2(s.value) : s.value]);
    });
    report.tables.forEach(function (tb) {
      rows.push([]);
      rows.push([(labels.tables && labels.tables[tb.id]) || tb.id]);
      rows.push(tb.columns.map(function (c) {
        return (labels.columns && labels.columns[c]) || c; }));
      tb.rows.forEach(function (r) {
        rows.push(tb.columns.map(function (c) {
          return r[c] == null ? '' : r[c]; }));
      });
    });
    return '\uFEFF' + toCSV(rows);
  }

  /* ---- v1.2.0 reliability: backup reminder / import diff / integrity ---- */
  function hasAnyData(state) {
    return ['members','events','registrations','donations','shifts','announcements']
      .some(function (k) { return (state[k] || []).length > 0; });
  }
  function backupStatus(state, today) {
    var last = (state.settings && state.settings.lastBackupAt) || '';
    var remind = num(state.settings && state.settings.backupRemindDays) || 14;
    var days = null;
    if (last) {
      var a = parseDateStr(String(last).slice(0, 10));
      var b = parseDateStr(today || todayStr());
      if (a && b) days = Math.round((b - a) / 86400000);
    }
    return { lastBackupAt: last, daysSince: days, remindDays: remind,
      never: !last, hasData: hasAnyData(state),
      overdue: hasAnyData(state) && (!last || days == null || days >= remind) };
  }
  var COLLECTIONS = ['members','events','registrations','donations','shifts','announcements','swapRequests'];
  function importDiff(current, incoming) {
    var diff = { collections: {}, totalAdded: 0, totalRemoved: 0, totalChanged: 0,
      orgChanged: ((current.org || {}).name || '') !== ((incoming.org || {}).name || '') };
    COLLECTIONS.forEach(function (k) {
      var cur = {}, inc = {};
      (current[k] || []).forEach(function (x) { if (x && x.id) cur[x.id] = x; });
      (incoming[k] || []).forEach(function (x) { if (x && x.id) inc[x.id] = x; });
      var added = [], removed = [], changed = [];
      Object.keys(inc).forEach(function (id) {
        if (!cur[id]) added.push(id);
        else if (JSON.stringify(cur[id]) !== JSON.stringify(inc[id])) changed.push(id);
      });
      Object.keys(cur).forEach(function (id) { if (!inc[id]) removed.push(id); });
      diff.collections[k] = { current: (current[k] || []).length,
        incoming: (incoming[k] || []).length, added: added, removed: removed, changed: changed };
      diff.totalAdded += added.length; diff.totalRemoved += removed.length;
      diff.totalChanged += changed.length;
    });
    diff.hasConflict = diff.totalChanged > 0 || diff.totalRemoved > 0;
    return diff;
  }
  /* strategy: replace | merge-keep-current | merge-use-imported. Never silent. */
  function mergeImport(current, incoming, strategy) {
    if (strategy === 'replace') return JSON.parse(JSON.stringify(incoming));
    var out = JSON.parse(JSON.stringify(current));
    COLLECTIONS.forEach(function (k) {
      var byId = {};
      (out[k] || []).forEach(function (x) { if (x && x.id) byId[x.id] = x; });
      (incoming[k] || []).forEach(function (x) {
        if (!x || !x.id) { out[k].push(JSON.parse(JSON.stringify(x))); return; }
        if (!byId[x.id]) { var c = JSON.parse(JSON.stringify(x)); out[k].push(c); byId[x.id] = c; }
        else if (strategy === 'merge-use-imported') {
          var idx = out[k].indexOf(byId[x.id]);
          out[k][idx] = JSON.parse(JSON.stringify(x)); byId[x.id] = out[k][idx];
        }
      });
    });
    if (strategy === 'merge-use-imported' && incoming.org && incoming.org.name) out.org = incoming.org;
    out.seq = { member: Math.max(num(out.seq && out.seq.member), num(incoming.seq && incoming.seq.member)),
      receipt: Math.max(num(out.seq && out.seq.receipt), num(incoming.seq && incoming.seq.receipt)) };
    return out;
  }
  function integrityCheck(state) {
    var issues = [];
    function add(type, severity, id, detail) {
      issues.push({ type: type, severity: severity, id: id || '', detail: detail || '' });
    }
    var memberIds = {}, eventIds = {}, codes = {}, phones = {}, receipts = {};
    (state.members || []).forEach(function (m) {
      memberIds[m.id] = m;
      if (m.code) { if (codes[m.code]) add('duplicate-member-code', 'warn', m.id, m.code); codes[m.code] = m.id; }
      else add('missing-member-code', 'warn', m.id, m.name || '');
      var key = String(m.name || '').trim() + '|' + String(m.phone || '').trim();
      if (m.phone && phones[key]) add('possible-duplicate-member', 'warn', m.id, m.name || '');
      if (m.phone) phones[key] = m.id;
      if (m.isChild && !m.pickupPersons && !m.childNote && !m.emergency)
        add('child-no-pickup-info', 'warn', m.id, m.name || '');
    });
    (state.events || []).forEach(function (e) { eventIds[e.id] = e; });
    var regKeys = {};
    (state.registrations || []).forEach(function (r) {
      if (!eventIds[r.eventId]) add('orphan-registration-event', 'error', r.id, r.name || '');
      if (r.memberId && !memberIds[r.memberId]) add('orphan-registration-member', 'warn', r.id, r.name || '');
      if (r.status !== 'cancelled') {
        var k = r.eventId + '|' + (r.memberId || (r.name + '|' + r.phone));
        if (regKeys[k]) add('duplicate-registration', 'warn', r.id, r.name || '');
        regKeys[k] = r.id;
      }
    });
    (state.events || []).forEach(function (e) {
      if (e.capacity > 0 && confirmedCount(state, e.id) > e.capacity)
        add('capacity-exceeded', 'warn', e.id, e.title || '');
    });
    (state.donations || []).forEach(function (d) {
      if (!(num(d.amount) > 0)) add('donation-bad-amount', 'error', d.id, d.receiptNo || '');
      if (d.receiptNo) {
        if (receipts[d.receiptNo]) add('duplicate-receipt', 'warn', d.id, d.receiptNo);
        receipts[d.receiptNo] = d.id;
      }
      if (d.memberId && !memberIds[d.memberId]) add('orphan-donation-member', 'warn', d.id, d.receiptNo || '');
    });
    (state.shifts || []).forEach(function (s) {
      var seen = {};
      (s.assignees || []).forEach(function (mid) {
        if (!memberIds[mid]) add('orphan-shift-assignee', 'warn', s.id, mid);
        if (seen[mid]) add('duplicate-shift-assignee', 'warn', s.id, mid);
        seen[mid] = 1;
      });
    });
    (state.swapRequests || []).forEach(function (w) {
      if (w.status === 'pending' &&
          !(state.shifts || []).some(function (s) { return s.id === w.shiftId; }))
        add('orphan-swap-shift', 'warn', w.id, '');
    });
    return { ok: !issues.some(function (i) { return i.severity === 'error'; }),
      issues: issues,
      errors: issues.filter(function (i) { return i.severity === 'error'; }).length,
      warnings: issues.filter(function (i) { return i.severity === 'warn'; }).length };
  }
  /* Safe repairs only: never deletes records. Returns action descriptions. */
  function repairIntegrity(state) {
    var actions = [];
    (state.shifts || []).forEach(function (s) {
      var before = (s.assignees || []).length;
      s.assignees = Array.from(new Set(s.assignees || []));
      if (s.assignees.length !== before) actions.push('dedupe-assignees:' + s.id);
    });
    var maxSeq = num(state.seq && state.seq.member);
    (state.members || []).forEach(function (m) {
      var mm = /GS-(\d+)/.exec(m.code || '');
      if (mm) maxSeq = Math.max(maxSeq, +mm[1]);
    });
    (state.members || []).forEach(function (m) {
      if (!m.code) { maxSeq++; m.code = memberCode(maxSeq); actions.push('assign-code:' + m.id); }
    });
    if (!state.seq) state.seq = { member: 0, receipt: 0 };
    if (state.seq.member < maxSeq) { state.seq.member = maxSeq; actions.push('fix-member-seq'); }
    return actions;
  }

  /* ---- v1.2.0 child pickup checklist (aids, never replaces, staff checks) ---- */
  function pickupList(state, eventId) {
    return (state.registrations || []).filter(function (r) {
      return r.eventId === eventId && r.status === 'confirmed';
    }).map(function (r) {
      var m = (state.members || []).find(function (x) { return x.id === r.memberId; });
      if (!m || !m.isChild) return null;
      return { regId: r.id, memberId: m.id, name: r.name, code: m.code || '',
        pickupPersons: m.pickupPersons || '', childNote: m.childNote || '',
        emergency: m.emergency || '', hasPickupCode: !!m.pickupCode,
        pickupStatus: r.pickupStatus || '', pickupBy: r.pickupBy || '',
        pickupAt: r.pickupAt || '', checkedIn: !!r.checkin,
        warning: !m.pickupPersons && !m.childNote };
    }).filter(Boolean);
  }
  function verifyPickup(state, regId, byName, code) {
    var reg = (state.registrations || []).find(function (r) { return r.id === regId; });
    if (!reg) return { ok: false, error: 'not-found' };
    var m = (state.members || []).find(function (x) { return x.id === reg.memberId; });
    if (m && m.pickupCode && String(code || '').trim() !== String(m.pickupCode).trim())
      return { ok: false, error: 'pickup-code-mismatch' };
    if (!String(byName || '').trim()) return { ok: false, error: 'pickup-by-required' };
    reg.pickupStatus = 'verified'; reg.pickupBy = String(byName).trim();
    reg.pickupAt = new Date().toISOString();
    return { ok: true, registration: reg };
  }
  function clearPickup(state, regId) {
    var reg = (state.registrations || []).find(function (r) { return r.id === regId; });
    if (!reg) return { ok: false, error: 'not-found' };
    reg.pickupStatus = ''; reg.pickupBy = ''; reg.pickupAt = '';
    return { ok: true, registration: reg };
  }

  /* ---- v1.2.0 barcode check-in (Code 39, zero dependency; honestly not QR) ---- */
  var CODE39 = { '0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn',
    '4':'nnnwwnnnw','5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn',
    '9':'nnwwnnwnn','A':'wnnnnwnnw','B':'nnwnnwnnw','C':'wnwnnwnnn','D':'nnnnwwnnw',
    'E':'wnnnwwnnn','F':'nnwnwwnnn','G':'nnnnnwwnw','H':'wnnnnwwnn','I':'nnwnnwwnn',
    'J':'nnnnwwwnn','K':'wnnnnnnww','L':'nnwnnnnww','M':'wnwnnnnwn','N':'nnnnwnnww',
    'O':'wnnnwnnwn','P':'nnwnwnnwn','Q':'nnnnnnwww','R':'wnnnnnwwn','S':'nnwnnnwwn',
    'T':'nnnnwnwwn','U':'wwnnnnnnw','V':'nwwnnnnnw','W':'wwwnnnnnn','X':'nwnnwnnnw',
    'Y':'wwnnwnnnn','Z':'nwwnwnnnn','-':'nwnnnnwnw','.':'wwnnnnwnn',' ':'nwwnnnwnn',
    '$':'nwnwnwnnn','/':'nwnwnnnwn','+':'nwnnnwnwn','%':'nnnwnwnwn','*':'nwnnwnwnn' };
  function code39Bars(text) {
    var clean = String(text || '').toUpperCase().split('').filter(function (c) {
      return CODE39[c] && c !== '*';
    }).join('');
    if (!clean) return { text: '', bars: [] };
    var full = '*' + clean + '*', bars = [], x = 0;
    full.split('').forEach(function (c, ci) {
      CODE39[c].split('').forEach(function (el, i) {
        var w = el === 'w' ? 3 : 1;
        if (i % 2 === 0) bars.push({ x: x, w: w });
        x += w;
      });
      if (ci < full.length - 1) x += 1;
    });
    return { text: clean, bars: bars, width: x };
  }
  function parseScannedCode(text) {
    var s = String(text || '').trim().toUpperCase();
    var m = /GS-\d{3,}/.exec(s);
    if (m) return { kind: 'member', code: m[0] };
    m = /GS-EV-([A-Z0-9-]+)/.exec(s);
    if (m) return { kind: 'event', code: s };
    if (s) return { kind: 'unknown', code: s };
    return { kind: 'empty', code: '' };
  }

  /* ---- v1.2.0 volunteer shift swaps ---- */
  function requestSwap(state, shiftId, fromId, toId, note) {
    var shift = (state.shifts || []).find(function (s) { return s.id === shiftId; });
    if (!shift) return { ok: false, error: 'shift-not-found' };
    if ((shift.assignees || []).indexOf(fromId) < 0) return { ok: false, error: 'from-not-assigned' };
    if (fromId === toId) return { ok: false, error: 'same-person' };
    if (!(state.members || []).some(function (m) { return m.id === toId; }))
      return { ok: false, error: 'to-not-found' };
    if ((shift.assignees || []).indexOf(toId) >= 0) return { ok: false, error: 'to-already-assigned' };
    if (!state.swapRequests) state.swapRequests = [];
    var dup = state.swapRequests.find(function (w) {
      return w.shiftId === shiftId && w.fromId === fromId && w.status === 'pending';
    });
    if (dup) return { ok: false, error: 'swap-already-pending', request: dup };
    var req = { id: uid('swap'), shiftId: shiftId, fromId: fromId, toId: toId,
      note: note || '', status: 'pending', createdAt: new Date().toISOString(), decidedAt: '' };
    state.swapRequests.push(req);
    return { ok: true, request: req };
  }
  function respondSwap(state, reqId, accept) {
    var req = (state.swapRequests || []).find(function (w) { return w.id === reqId; });
    if (!req) return { ok: false, error: 'not-found' };
    if (req.status !== 'pending') return { ok: false, error: 'already-decided' };
    if (!accept) {
      req.status = 'rejected'; req.decidedAt = new Date().toISOString();
      return { ok: true, request: req };
    }
    var shift = (state.shifts || []).find(function (s) { return s.id === req.shiftId; });
    if (!shift) return { ok: false, error: 'shift-not-found' };
    if ((shift.assignees || []).indexOf(req.fromId) < 0)
      return { ok: false, error: 'from-not-assigned' };
    var candidate = { id: shift.id, date: shift.date, time: shift.time,
      endTime: shift.endTime, assignees: [req.toId] };
    var conflicts = shiftConflicts(state, candidate);
    if (conflicts.length) return { ok: false, error: 'conflict', conflicts: conflicts };
    shift.assignees = (shift.assignees || []).map(function (id) {
      return id === req.fromId ? req.toId : id;
    });
    req.status = 'accepted'; req.decidedAt = new Date().toISOString();
    return { ok: true, request: req, shift: shift };
  }
  function cancelSwap(state, reqId) {
    var req = (state.swapRequests || []).find(function (w) { return w.id === reqId; });
    if (!req || req.status !== 'pending') return { ok: false, error: 'not-pending' };
    req.status = 'cancelled'; req.decidedAt = new Date().toISOString();
    return { ok: true, request: req };
  }

  /* ---- v1.2.0 family / small-group summaries ---- */
  function groupAttendance(state, range) {
    var byGroup = {}, byFamily = {};
    (state.registrations || []).forEach(function (r) {
      if (r.status !== 'confirmed') return;
      var ev = (state.events || []).find(function (e) { return e.id === r.eventId; });
      if (!ev || (range && !inRange(ev.date, range))) return;
      var m = (state.members || []).find(function (x) { return x.id === r.memberId; });
      var g = (m && m.group) || '-';
      var f = (m && m.family) || '-';
      [ [byGroup, g], [byFamily, f] ].forEach(function (pair) {
        var bucket = pair[0][pair[1]] || (pair[0][pair[1]] = { confirmed: 0, attended: 0 });
        bucket.confirmed++;
        if (['present','late','early'].indexOf(r.checkin) >= 0) bucket.attended++;
      });
    });
    function rows(obj) {
      return Object.keys(obj).sort().map(function (k) {
        var b = obj[k];
        return { label: k, confirmed: b.confirmed, attended: b.attended,
          rate: b.confirmed ? Math.round(b.attended / b.confirmed * 100) : 0 };
      });
    }
    return { byGroup: rows(byGroup), byFamily: rows(byFamily) };
  }

  /* ---- v1.2.0 notice template library (trilingual, variables) ---- */
  var NOTICE_TEMPLATES = {
    'zh-Hant': {
      worship: { title: '崇拜邀請', body: '誠邀你參加{org}崇拜。\n日期：{date} {time}\n地點：{venue}\n願主祝福你，到時見！' },
      event: { title: '{event} 邀請', body: '誠邀你參加「{event}」！\n日期：{date} {time}\n地點：{venue}\n名額有限，報名請回覆此訊息。' },
      volunteer: { title: '義工招募', body: '「{event}」需要義工幫手。\n日期：{date} {time}\n地點：{venue}\n有興趣請回覆我哋，多謝你嘅服侍！' },
      thanksGiving: { title: '多謝你嘅奉獻', body: '多謝你對{org}嘅奉獻支持。你嘅擺上幫助我哋繼續服侍社區，願主加倍祝福你。' },
      weather: { title: '惡劣天氣安排', body: '因應惡劣天氣，「{event}」（{date} {time}，{venue}）安排可能更改。請留意最新通知，出門前先確認，安全至上。' }
    },
    'zh-Hans': {
      worship: { title: '崇拜邀请', body: '诚邀你参加{org}崇拜。\n日期：{date} {time}\n地点：{venue}\n愿主祝福你，到时见！' },
      event: { title: '{event} 邀请', body: '诚邀你参加「{event}」！\n日期：{date} {time}\n地点：{venue}\n名额有限，报名请回复此讯息。' },
      volunteer: { title: '义工招募', body: '「{event}」需要义工帮忙。\n日期：{date} {time}\n地点：{venue}\n有兴趣请回复我们，多谢你的服侍！' },
      thanksGiving: { title: '多谢你的奉献', body: '多谢你对{org}的奉献支持。你的摆上帮助我们继续服侍社区，愿主加倍祝福你。' },
      weather: { title: '恶劣天气安排', body: '因应恶劣天气，「{event}」（{date} {time}，{venue}）安排可能更改。请留意最新通知，出门前先确认，安全至上。' }
    },
    'en': {
      worship: { title: 'Worship invitation', body: 'You are warmly invited to worship with {org}.\nDate: {date} {time}\nVenue: {venue}\nSee you there — God bless!' },
      event: { title: '{event} invitation', body: 'You are invited to "{event}"!\nDate: {date} {time}\nVenue: {venue}\nPlaces are limited — reply to register.' },
      volunteer: { title: 'Volunteers needed', body: '"{event}" needs volunteers.\nDate: {date} {time}\nVenue: {venue}\nReply if you can help — thank you for serving!' },
      thanksGiving: { title: 'Thank you for your giving', body: 'Thank you for supporting {org}. Your giving helps us keep serving our community. May God bless you richly.' },
      weather: { title: 'Severe weather arrangement', body: 'Due to severe weather, "{event}" ({date} {time}, {venue}) may be changed. Please check for updates before heading out — stay safe.' }
    }
  };
  function fillTemplate(text, vars) {
    vars = vars || {};
    return String(text || '').replace(/\{(\w+)\}/g, function (all, k) {
      return vars[k] != null && vars[k] !== '' ? String(vars[k]) : all;
    });
  }


  /* ---- AI helpers ---- */
  function guessProvider(key) {
    var k = String(key || '').trim();
    if (!k) return '';
    if (/^sk-ant-/.test(k)) return 'anthropic';
    if (/^sk-or-/.test(k)) return 'openrouter';
    if (/^gsk_/.test(k)) return 'groq';
    if (/^hf_/.test(k)) return 'huggingface';
    if (/^sk-/.test(k)) return 'openai-compatible';
    return 'custom';
  }
  /* Anonymised summary safe to preview before any cloud AI call:
     counts and totals only — no names, contacts or donation detail. */
  function anonymizedSummary(state) {
    var today = todayStr();
    var upcoming = state.events.filter(function (e) { return e.date >= today; }).length;
    var don = donationSummary(state, { year: today.slice(0, 4) });
    return {
      members: state.members.length,
      groups: Array.from(new Set(state.members.map(function (m) { return m.group; }).filter(Boolean))).length,
      upcomingEvents: upcoming,
      registrations: state.registrations.filter(function (r) { return r.status !== 'cancelled'; }).length,
      volunteerShifts: state.shifts.length,
      volunteerVacancies: shiftVacancies(state, today).length,
      donationCountThisYear: don.count,
      donationFunds: Object.keys(don.byFund).length
    };
  }
  function hashPin(pin) {
    /* Local convenience lock only — NOT account security. FNV-1a + salt rounds. */
    var h = 0x811c9dc5, s = 'gathersteward::' + String(pin || ''), i, r;
    for (r = 0; r < 64; r++) {
      for (i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      s = h.toString(16) + '::' + s;
    }
    return 'fnv64:' + h.toString(16);
  }

  var api = {
    VERSION: VERSION, uid: uid, memberCode: memberCode,
    escapeHtml: escapeHtml, csvCell: csvCell, toCSV: toCSV, parseCSV: parseCSV,
    num: num, round2: round2, fmtMoney: fmtMoney, todayStr: todayStr,
    addDays: addDays, timeToMin: timeToMin, emptyState: emptyState,
    confirmedCount: confirmedCount, register: register,
    cancelRegistration: cancelRegistration, checkin: checkin,
    checkinByCode: checkinByCode, attendanceStats: attendanceStats,
    nextReceiptNo: nextReceiptNo, donationSummary: donationSummary,
    shiftConflicts: shiftConflicts, shiftVacancies: shiftVacancies,
    volunteerHours: volunteerHours, expandRecurrence: expandRecurrence,
    stripSecrets: stripSecrets, exportData: exportData,
    validateImport: validateImport, membersFromCSV: membersFromCSV,
    guessProvider: guessProvider, anonymizedSummary: anonymizedSummary,
    hashPin: hashPin, dateRange: dateRange, inRange: inRange,
    buildReport: buildReport, reportToCSV: reportToCSV,
    REPORT_TYPES: REPORT_TYPES, backupStatus: backupStatus, hasAnyData: hasAnyData,
    importDiff: importDiff, mergeImport: mergeImport,
    integrityCheck: integrityCheck, repairIntegrity: repairIntegrity,
    pickupList: pickupList, verifyPickup: verifyPickup, clearPickup: clearPickup,
    code39Bars: code39Bars, parseScannedCode: parseScannedCode,
    requestSwap: requestSwap, respondSwap: respondSwap, cancelSwap: cancelSwap,
    groupAttendance: groupAttendance, NOTICE_TEMPLATES: NOTICE_TEMPLATES,
    fillTemplate: fillTemplate, COLLECTIONS: COLLECTIONS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.GSCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
