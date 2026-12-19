/* 聚好管家 GatherSteward — core logic (pure, testable in Node & browser) */
(function (global) {
  'use strict';
  var VERSION = '1.4.0';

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
      assets: [], assetLoans: [], assetMaintenance: [], assetKits: [],
      assetReservations: [], assetAudit: [], stocktakes: [],
      claims: [], users: [], loginAudit: [], backupHistory: [], feeCharges: [],
      rooms: [], roomBookings: [], careRecords: [], deletionAudit: [],
      archiveLog: [],
      settings: {
        mode: 'general', lang: 'zh-Hant', fontScale: 1,
        contrast: false, reducedMotion: false, hideAmounts: true,
        pinHash: '', idleLockMin: 0, lockSensitive: false,
        lastBackupAt: '', backupRemindDays: 14,
        dualApprovalThreshold: 500, budgets: {}, claimCategories: [],
        currentUserId: '', actorName: '', cloudAutoBackup: false,
        backupKeepN: 7, gentlePopups: true, focusMode: false,
        quietHours: { enabled: false, from: '10:00', to: '12:30', days: [0] },
        orgType: 'church',
        updateCheck: true, skippedVersion: '', lastUpdateCheckAt: '',
        roomApproval: false, birthdayReminders: true,
        retentionYears: { registrations: 3, careRecords: 2, loginAudit: 1 },
        tutorialDone: false, kioskIdleSec: 60
      },
      seq: { member: 0, receipt: 0, asset: 0, claim: 0 }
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
  var SECRET_KEYS = ['apiKey', 'api_key', 'key', 'token', 'secret', 'password', 'agents', 'pinHash', 'clientId', 'accessToken', 'refreshToken'];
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
  /* Export NEVER contains API keys, PIN hashes, OAuth client IDs/tokens.
     opts.includePhotos=false strips claim receipt thumbnails (size/privacy).
     Local user profiles travel with the backup, but their PIN hashes are
     stripped: on the new device each user sets a fresh PIN. */
  function exportData(state, opts) {
    opts = opts || {};
    var clean = stripSecrets(JSON.parse(JSON.stringify(state)));
    if (clean.settings) clean.settings.pinHash = '';
    (clean.users || []).forEach(function (u) { u.pinHash = ''; });
    if (opts.includePhotos === false && clean.claims) {
      clean.claims.forEach(function (c) { c.receiptPhoto = ''; });
    }
    return {
      app: 'GatherSteward', version: VERSION,
      exportedAt: new Date().toISOString(), data: clean
    };
  }
  function validateImport(payload) {
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'not-object' };
    var data = payload.data || payload;
    var arrays = ['members', 'events', 'registrations', 'donations', 'shifts', 'announcements', 'swapRequests', 'assets', 'assetLoans', 'assetMaintenance', 'assetKits', 'assetReservations', 'assetAudit', 'stocktakes', 'claims', 'users', 'loginAudit', 'backupHistory', 'feeCharges', 'rooms', 'roomBookings', 'careRecords', 'deletionAudit', 'archiveLog'];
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
      ['mode', 'lang', 'fontScale', 'contrast', 'reducedMotion', 'hideAmounts', 'idleLockMin', 'lockSensitive', 'lastBackupAt', 'backupRemindDays', 'dualApprovalThreshold', 'budgets', 'claimCategories', 'actorName', 'backupKeepN', 'gentlePopups', 'focusMode', 'quietHours', 'orgType', 'updateCheck', 'skippedVersion', 'roomApproval', 'birthdayReminders', 'retentionYears', 'tutorialDone', 'kioskIdleSec']
        .forEach(function (k) { if (data.settings[k] != null) base.settings[k] = data.settings[k]; });
      base.settings.pinHash = ''; /* PIN never imported */
    }
    if (data.seq) base.seq = { member: num(data.seq.member), receipt: num(data.seq.receipt), asset: num(data.seq.asset), claim: num(data.seq.claim) };
    var cleanState = stripSecrets(base);
    cleanState.settings.pinHash = ''; /* PIN hashes never travel */
    (cleanState.users || []).forEach(function (u) { u.pinHash = ''; });
    return { ok: true, state: cleanState };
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
  var REPORT_TYPES = ['summary', 'events', 'members', 'donations', 'volunteers', 'notices', 'assets', 'claims'];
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
    } else if (type === 'assets') {
      var asum = assetSummary(state, range, opts.today || todayStr());
      report.sensitiveAmounts = true;
      report.summary = [
        { key: 'assetTotal', value: asum.total },
        { key: 'assetAvailable', value: asum.available },
        { key: 'assetBorrowed', value: asum.borrowed },
        { key: 'assetOverdue', value: asum.overdue.length },
        { key: 'assetMaintenanceOpen', value: asum.maintenanceOpen },
        { key: 'assetHealthScore', value: asum.health.score },
        { key: 'assetTotalCost', value: asum.totalCost, money: true },
        { key: 'assetCurrentValue', value: asum.currentValue, money: true },
        { key: 'maintenanceCost', value: asum.maintenanceCost, money: true }
      ];
      report.charts.push({ id: 'assetByCategory', data: asum.byCategory, format: 'number' });
      report.charts.push({ id: 'assetByStatus', data: asum.byStatus, format: 'number' });
      report.tables.push({ id: 'assetByCategory', columns: ['label', 'count'],
        rows: objToRows(asum.byCategory, 'count') });
      report.tables.push({ id: 'assetByLocation', columns: ['label', 'count'],
        rows: objToRows(asum.byLocation, 'count') });
      report.tables.push({ id: 'assetByStatus', columns: ['label', 'count'],
        rows: objToRows(asum.byStatus, 'count') });
      if (asum.overdue.length) report.containsPersonal = true;
      report.tables.push({ id: 'assetOverdueLoans',
        columns: ['code', 'name', 'borrower', 'dueDate', 'daysOverdue'],
        rows: asum.overdue.map(function (o) {
          return { code: o.loan.code || '', name: o.asset ? o.asset.name : '',
            borrower: o.loan.borrower, dueDate: o.loan.dueDate,
            daysOverdue: o.daysOverdue };
        }) });
      report.tables.push({ id: 'assetMaintenance',
        columns: ['date', 'code', 'issue', 'vendor', 'amount', 'status'],
        rows: asum.maintenanceRecords.map(function (m) {
          return { date: m.date, code: m.code || '', issue: m.issue || '',
            vendor: m.vendor || '', amount: round2(num(m.cost)),
            status: m.done ? 'verified' : 'pending' };
        }) });
      var lastStock = (state.stocktakes || []).slice(-1)[0];
      if (lastStock) {
        var srep = stocktakeReport(state, lastStock.id);
        report.tables.push({ id: 'stocktakeResult',
          columns: ['label', 'count'],
          rows: [
            { label: 'expected', count: srep.expected },
            { label: 'checked', count: srep.checked },
            { label: 'missing', count: srep.missing.length },
            { label: 'extra', count: srep.extra.length },
            { label: 'misplaced', count: srep.misplaced.length },
            { label: 'unexpected', count: srep.unexpectedCodes.length }
          ] });
      }
    } else if (type === 'claims') {
      var csum = claimsSummary(state, range);
      report.sensitiveAmounts = true;
      report.containsPersonal = csum.list.length > 0;
      report.summary = [
        { key: 'claimCount', value: csum.count },
        { key: 'claimTotal', value: csum.total, money: true },
        { key: 'claimPendingApproval', value: csum.pendingApproval },
        { key: 'claimPendingApprovalAmt', value: csum.pendingApprovalAmt, money: true },
        { key: 'claimPendingPayment', value: csum.pendingPayment },
        { key: 'claimPendingPaymentAmt', value: csum.pendingPaymentAmt, money: true },
        { key: 'claimPaidAmt', value: csum.paidAmt, money: true }
      ];
      report.charts.push({ id: 'claimsByCategory', data: csum.byCategory, format: 'money' });
      report.tables.push({ id: 'claimsByCategory', columns: ['label', 'amount'],
        rows: objToRows(csum.byCategory, 'amount') });
      report.tables.push({ id: 'claimsByEvent', columns: ['label', 'amount'],
        rows: objToRows(csum.byEvent, 'amount') });
      report.tables.push({ id: 'claimsByClaimant', columns: ['label', 'amount'],
        rows: objToRows(csum.byClaimant, 'amount') });
      report.tables.push({ id: 'claimsByStatus', columns: ['label', 'count'],
        rows: objToRows(csum.byStatus, 'count') });
      report.tables.push({ id: 'claimDetail',
        columns: ['date', 'claimNo', 'claimant', 'category', 'amount', 'status'],
        rows: csum.list.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; })
          .map(function (c) {
            return { date: c.date, claimNo: c.claimNo || '',
              claimant: c.claimant || '', category: c.category || '',
              amount: round2(num(c.amount)), status: c.status };
          }) });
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
    return ['members','events','registrations','donations','shifts','announcements','assets','claims']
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
  var COLLECTIONS = ['members','events','registrations','donations','shifts','announcements','swapRequests','assets','assetLoans','assetMaintenance','assetKits','assetReservations','assetAudit','stocktakes','claims','users','loginAudit','backupHistory','feeCharges','rooms','roomBookings','careRecords','deletionAudit','archiveLog'];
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
      receipt: Math.max(num(out.seq && out.seq.receipt), num(incoming.seq && incoming.seq.receipt)),
      asset: Math.max(num(out.seq && out.seq.asset), num(incoming.seq && incoming.seq.asset)),
      claim: Math.max(num(out.seq && out.seq.claim), num(incoming.seq && incoming.seq.claim)) };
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
    var assetIds = {}, assetCodes = {}, todayI = todayStr();
    (state.assets || []).forEach(function (a) {
      assetIds[a.id] = a;
      if (a.code) {
        if (assetCodes[a.code]) add('duplicate-asset-code', 'warn', a.id, a.code);
        assetCodes[a.code] = a.id;
      } else add('missing-asset-code', 'warn', a.id, a.name || '');
      if (!(num(a.quantity) >= 0)) add('asset-bad-qty', 'error', a.id, a.code || '');
      if (a.warrantyUntil && a.warrantyUntil < todayI && a.status !== 'retired')
        add('warranty-expired', 'warn', a.id, a.code || '');
    });
    (state.assetLoans || []).forEach(function (l) {
      if (!assetIds[l.assetId]) add('orphan-loan-asset', 'warn', l.id, l.code || '');
      if (!l.returnedAt && !String(l.borrower || '').trim())
        add('loan-no-borrower', 'error', l.id, l.code || '');
      if (!l.returnedAt && l.dueDate && l.dueDate < todayI)
        add('loan-overdue', 'warn', l.id, (l.code || '') + ' ' + (l.borrower || ''));
    });
    (state.assetMaintenance || []).forEach(function (m) {
      if (!assetIds[m.assetId]) add('orphan-maintenance-asset', 'warn', m.id, m.code || '');
    });
    var claimNos = {};
    (state.claims || []).forEach(function (c) {
      if (!(num(c.amount) > 0)) add('claim-bad-amount', 'error', c.id, c.claimNo || '');
      if (c.claimNo) {
        if (claimNos[c.claimNo]) add('duplicate-claim-no', 'warn', c.id, c.claimNo);
        claimNos[c.claimNo] = c.id;
      }
      if (['submitted','leaderApproved','financeChecked'].indexOf(c.status) >= 0 &&
          !c.receiptNo && !c.receiptPhoto)
        add('claim-no-receipt', 'warn', c.id, c.claimNo || '');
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
    var maxAsset = num(state.seq.asset);
    (state.assets || []).forEach(function (a) {
      var am = /GS-A-(\d+)/.exec(a.code || '');
      if (am) maxAsset = Math.max(maxAsset, +am[1]);
    });
    (state.assets || []).forEach(function (a) {
      if (!a.code) { maxAsset++; a.code = assetCode(maxAsset); actions.push('assign-asset-code:' + a.id); }
    });
    if (num(state.seq.asset) < maxAsset) { state.seq.asset = maxAsset; actions.push('fix-asset-seq'); }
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
    var m = /GS-A-\d{3,}/.exec(s);
    if (m) return { kind: 'asset', code: m[0] };
    m = /GS-\d{3,}/.exec(s);
    if (m) return { kind: 'member', code: m[0] };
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
      classCancel: { title: '停課通知', body: '家長您好：因應安排，「{event}」（{date} {time}）將會停課，補堂安排稍後通知。不便之處，敬請原諒。— {org}' },
      classMove: { title: '調堂通知', body: '家長您好：「{event}」課堂調動至 {date} {time}，地點 {venue}。如未能出席請回覆我哋。— {org}' },
      parentNotice: { title: '家長通知', body: '家長您好：有關「{event}」（{date} {time}，{venue}），請留意以下安排。如有查詢請聯絡中心。— {org}' },
      activityCancel: { title: '活動取消通知', body: '「{event}」（{date} {time}，{venue}）將會取消，退款／改期安排稍後通知。不便之處，敬請原諒。— {org}' },
      weather: { title: '惡劣天氣安排', body: '因應惡劣天氣，「{event}」（{date} {time}，{venue}）安排可能更改。請留意最新通知，出門前先確認，安全至上。' }
    },
    'zh-Hans': {
      worship: { title: '崇拜邀请', body: '诚邀你参加{org}崇拜。\n日期：{date} {time}\n地点：{venue}\n愿主祝福你，到时见！' },
      event: { title: '{event} 邀请', body: '诚邀你参加「{event}」！\n日期：{date} {time}\n地点：{venue}\n名额有限，报名请回复此讯息。' },
      volunteer: { title: '义工招募', body: '「{event}」需要义工帮忙。\n日期：{date} {time}\n地点：{venue}\n有兴趣请回复我们，多谢你的服侍！' },
      thanksGiving: { title: '多谢你的奉献', body: '多谢你对{org}的奉献支持。你的摆上帮助我们继续服侍社区，愿主加倍祝福你。' },
      classCancel: { title: '停课通知', body: '家长您好：因应安排，「{event}」（{date} {time}）将会停课，补堂安排稍后通知。不便之处，敬请原谅。— {org}' },
      classMove: { title: '调堂通知', body: '家长您好：「{event}」课堂调动至 {date} {time}，地点 {venue}。如未能出席请回复我们。— {org}' },
      parentNotice: { title: '家长通知', body: '家长您好：有关「{event}」（{date} {time}，{venue}），请留意以下安排。如有查询请联络中心。— {org}' },
      activityCancel: { title: '活动取消通知', body: '「{event}」（{date} {time}，{venue}）将会取消，退款／改期安排稍后通知。不便之处，敬请原谅。— {org}' },
      weather: { title: '恶劣天气安排', body: '因应恶劣天气，「{event}」（{date} {time}，{venue}）安排可能更改。请留意最新通知，出门前先确认，安全至上。' }
    },
    'en': {
      worship: { title: 'Worship invitation', body: 'You are warmly invited to worship with {org}.\nDate: {date} {time}\nVenue: {venue}\nSee you there — God bless!' },
      event: { title: '{event} invitation', body: 'You are invited to "{event}"!\nDate: {date} {time}\nVenue: {venue}\nPlaces are limited — reply to register.' },
      volunteer: { title: 'Volunteers needed', body: '"{event}" needs volunteers.\nDate: {date} {time}\nVenue: {venue}\nReply if you can help — thank you for serving!' },
      thanksGiving: { title: 'Thank you for your giving', body: 'Thank you for supporting {org}. Your giving helps us keep serving our community. May God bless you richly.' },
      classCancel: { title: 'Class cancellation', body: 'Dear parents: "{event}" ({date} {time}) is cancelled. Make-up arrangements will follow. Sorry for the inconvenience. — {org}' },
      classMove: { title: 'Class rescheduled', body: 'Dear parents: "{event}" moves to {date} {time} at {venue}. Please reply if you cannot attend. — {org}' },
      parentNotice: { title: 'Parent notice', body: 'Dear parents: regarding "{event}" ({date} {time}, {venue}), please note the following arrangements. Contact the centre with any questions. — {org}' },
      activityCancel: { title: 'Activity cancelled', body: '"{event}" ({date} {time}, {venue}) is cancelled. Refund/reschedule details will follow. Sorry for the inconvenience. — {org}' },
      weather: { title: 'Severe weather arrangement', body: 'Due to severe weather, "{event}" ({date} {time}, {venue}) may be changed. Please check for updates before heading out — stay safe.' }
    }
  };
  function fillTemplate(text, vars) {
    vars = vars || {};
    return String(text || '').replace(/\{(\w+)\}/g, function (all, k) {
      return vars[k] != null && vars[k] !== '' ? String(vars[k]) : all;
    });
  }


  /* ---- v1.3.0 true QR Code encoder (zero dependency, byte mode, EC level M,
     versions 1-10). Implemented from the QR specification: GF(256) Reed-Solomon,
     block interleaving, mask penalty evaluation, BCH format/version info.
     Payloads are short codes (asset/member); no external API, nothing uploaded. ---- */
  var QR_M_TABLE = [ /* [totalCodewords, ecPerBlock, [[blocks,dataPerBlock],...]] */
    null,
    [26, 10, [[1, 16]]], [44, 16, [[1, 28]]], [70, 26, [[1, 44]]],
    [100, 18, [[2, 32]]], [134, 24, [[2, 43]]], [172, 16, [[4, 27]]],
    [196, 18, [[4, 31]]], [242, 22, [[2, 38], [2, 39]]],
    [292, 22, [[3, 36], [2, 37]]], [346, 26, [[4, 43], [1, 44]]]
  ];
  var QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  var QR_REMAINDER = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
  var GF_EXP = [], GF_LOG = [];
  (function () {
    var x = 1, i;
    for (i = 0; i < 255; i++) {
      GF_EXP[i] = x; GF_LOG[x] = i;
      x <<= 1; if (x & 0x100) x ^= 0x11d;
    }
    for (i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();
  function gfMul(a, b) { return (a && b) ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0; }
  function rsGenerator(deg) {
    var poly = [1], i, j;
    for (i = 0; i < deg; i++) {
      var next = new Array(poly.length + 1).fill(0);
      for (j = 0; j < poly.length; j++) {
        next[j] ^= gfMul(poly[j], GF_EXP[i]);
        next[j + 1] ^= poly[j];
      }
      poly = next;
    }
    return poly; /* coefficients low->high, leading coeff last = 1 */
  }
  function rsEncode(data, ecLen) {
    var gen = rsGenerator(ecLen), res = new Array(ecLen).fill(0), i, j;
    for (i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[ecLen - 1];
      for (j = ecLen - 1; j > 0; j--) res[j] = res[j - 1] ^ gfMul(gen[j], factor);
      res[0] = gfMul(gen[0], factor);
    }
    var out = [];
    for (i = ecLen - 1; i >= 0; i--) out.push(res[i]);
    return out;
  }
  function utf8Bytes(str) {
    var bytes = [], s = String(str == null ? '' : str), i, c;
    for (i = 0; i < s.length; i++) {
      c = s.codePointAt(i);
      if (c > 0xffff) i++;
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return bytes;
  }
  function qrDataCodewords(bytes, version) {
    var spec = QR_M_TABLE[version];
    var dataTotal = spec[2].reduce(function (a, g) { return a + g[0] * g[1]; }, 0);
    var bits = [];
    function push(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    push(0x4, 4); /* byte mode */
    push(bytes.length, version >= 10 ? 16 : 8);
    bytes.forEach(function (b) { push(b, 8); });
    var capBits = dataTotal * 8;
    if (bits.length > capBits) return null;
    var term = Math.min(4, capBits - bits.length), i;
    for (i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var out = [];
    for (i = 0; i < bits.length; i += 8) {
      var v = 0;
      for (var j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      out.push(v);
    }
    var pads = [0xec, 0x11], p = 0;
    while (out.length < dataTotal) out.push(pads[p++ % 2]);
    return out;
  }
  function qrInterleave(data, version) {
    var spec = QR_M_TABLE[version], ecLen = spec[1], blocks = [], pos = 0;
    spec[2].forEach(function (g) {
      for (var i = 0; i < g[0]; i++) {
        var block = data.slice(pos, pos + g[1]); pos += g[1];
        blocks.push({ data: block, ec: rsEncode(block, ecLen) });
      }
    });
    var out = [], maxLen = Math.max.apply(null, blocks.map(function (b) { return b.data.length; })), i;
    for (i = 0; i < maxLen; i++) blocks.forEach(function (b) { if (i < b.data.length) out.push(b.data[i]); });
    for (i = 0; i < ecLen; i++) blocks.forEach(function (b) { out.push(b.ec[i]); });
    return out;
  }
  function qrFormatBits(mask) {
    var data = mask; /* EC level M indicator = 00, so data = 00mmm */
    var rem = data, i;
    for (i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) ? 0x537 : 0);
    return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
  }
  function qrVersionBits(version) {
    var rem = version, i;
    for (i = 0; i < 12; i++) rem = (rem << 1) ^ (((rem >>> 11) & 1) ? 0x1f25 : 0);
    return (version << 12) | (rem & 0xfff);
  }
  function qrMaskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: { var p = r * c; return p % 2 + p % 3 === 0; }
      case 6: { var q = r * c; return (q % 2 + q % 3) % 2 === 0; }
      default: return ((r + c) % 2 + (r * c) % 3) % 2 === 0;
    }
  }
  function qrBuildMatrix(codewords, version, mask) {
    var size = version * 4 + 17, r, c, i;
    var mod = [], fn = [];
    for (r = 0; r < size; r++) { mod.push(new Array(size).fill(0)); fn.push(new Array(size).fill(false)); }
    function set(rr, cc, v) {
      if (rr >= 0 && rr < size && cc >= 0 && cc < size) { mod[rr][cc] = v; fn[rr][cc] = true; }
    }
    /* timing */
    for (i = 0; i < size; i++) { set(6, i, i % 2 === 0 ? 1 : 0); set(i, 6, i % 2 === 0 ? 1 : 0); }
    /* finders + separators */
    [[0, 0], [0, size - 7], [size - 7, 0]].forEach(function (origin) {
      for (var dr = -1; dr <= 7; dr++) for (var dc = -1; dc <= 7; dc++) {
        var rr = origin[0] + dr, cc = origin[1] + dc;
        var inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        var dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        set(rr, cc, dark ? 1 : 0);
      }
    });
    /* alignment patterns */
    var centers = QR_ALIGN[version];
    centers.forEach(function (cr) {
      centers.forEach(function (cc) {
        if ((cr === 6 && cc === 6) || (cr === 6 && cc === size - 7) ||
            (cr === size - 7 && cc === 6)) return;
        for (var dr = -2; dr <= 2; dr++) for (var dc = -2; dc <= 2; dc++) {
          set(cr + dr, cc + dc,
            (Math.max(Math.abs(dr), Math.abs(dc)) !== 1) ? 1 : 0);
        }
      });
    });
    /* reserve format info areas (filled later) */
    for (i = 0; i < 9; i++) { if (!fn[8][i]) set(8, i, 0); if (!fn[i][8]) set(i, 8, 0); }
    for (i = 0; i < 8; i++) { set(8, size - 1 - i, 0); set(size - 1 - i, 8, 0); }
    set(size - 8, 8, 1); /* dark module */
    /* version info areas */
    if (version >= 7) {
      for (r = 0; r < 6; r++) for (c = 0; c < 3; c++) {
        set(r, size - 11 + c, 0); set(size - 11 + c, r, 0);
      }
    }
    /* data placement zigzag */
    var bits = [];
    codewords.forEach(function (cw) { for (var k = 7; k >= 0; k--) bits.push((cw >>> k) & 1); });
    for (i = 0; i < QR_REMAINDER[version]; i++) bits.push(0);
    var idx = 0, upward = true;
    for (c = size - 1; c >= 1; c -= 2) {
      if (c === 6) c = 5;
      for (var n = 0; n < size; n++) {
        r = upward ? size - 1 - n : n;
        for (var dc2 = 0; dc2 < 2; dc2++) {
          var col = c - dc2;
          if (!fn[r][col]) {
            var bit = idx < bits.length ? bits[idx++] : 0;
            if (qrMaskBit(mask, r, col)) bit ^= 1;
            mod[r][col] = bit;
          }
        }
      }
      upward = !upward;
    }
    /* format info */
    var fmt = qrFormatBits(mask);
    function fbit(k) { return (fmt >>> k) & 1; }
    var posA = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    for (i = 0; i < 15; i++) mod[posA[i][0]][posA[i][1]] = fbit(14 - i);
    for (i = 0; i < 8; i++) mod[8][size - 1 - i] = fbit(14 - i);
    for (i = 0; i < 7; i++) mod[size - 7 + i][8] = fbit(6 - i);
    mod[size - 8][8] = 1;
    /* version info */
    if (version >= 7) {
      var vb = qrVersionBits(version);
      for (i = 0; i < 18; i++) {
        var bit2 = (vb >>> i) & 1;
        mod[Math.floor(i / 3)][size - 11 + (i % 3)] = bit2;
        mod[size - 11 + (i % 3)][Math.floor(i / 3)] = bit2;
      }
    }
    return mod;
  }
  function qrPenalty(mod) {
    var size = mod.length, score = 0, r, c, i;
    /* rule 1: runs of >=5 same colour in rows/columns */
    function runPenalty(line) {
      var s = 0, run = 1;
      for (var k = 1; k <= line.length; k++) {
        if (k < line.length && line[k] === line[k - 1]) run++;
        else { if (run >= 5) s += 3 + (run - 5); run = 1; }
      }
      return s;
    }
    for (r = 0; r < size; r++) score += runPenalty(mod[r]);
    for (c = 0; c < size; c++) {
      var col = [];
      for (r = 0; r < size; r++) col.push(mod[r][c]);
      score += runPenalty(col);
    }
    /* rule 2: 2x2 blocks */
    for (r = 0; r < size - 1; r++) for (c = 0; c < size - 1; c++) {
      var v = mod[r][c];
      if (v === mod[r][c + 1] && v === mod[r + 1][c] && v === mod[r + 1][c + 1]) score += 3;
    }
    /* rule 3: finder-like patterns */
    var patA = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    var patB = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    function patPenalty(line) {
      var s = 0;
      for (var k = 0; k + 11 <= line.length; k++) {
        var a = true, b = true;
        for (var j = 0; j < 11; j++) {
          if (line[k + j] !== patA[j]) a = false;
          if (line[k + j] !== patB[j]) b = false;
        }
        if (a || b) s += 40;
      }
      return s;
    }
    for (r = 0; r < size; r++) score += patPenalty(mod[r]);
    for (c = 0; c < size; c++) {
      var col2 = [];
      for (r = 0; r < size; r++) col2.push(mod[r][c]);
      score += patPenalty(col2);
    }
    /* rule 4: dark ratio */
    var dark = 0;
    mod.forEach(function (row) { row.forEach(function (v) { dark += v; }); });
    var ratio = dark * 100 / (size * size);
    score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
    return score;
  }
  /* Returns {version, size, mask, modules: [[0/1]], text} or null if too long. */
  function qrEncode(text) {
    var bytes = utf8Bytes(text), version, data = null;
    for (version = 1; version <= 10; version++) {
      data = qrDataCodewords(bytes, version);
      if (data) break;
    }
    if (!data) return null;
    var codewords = qrInterleave(data, version), best = null, bestScore = Infinity, mask;
    for (mask = 0; mask < 8; mask++) {
      var mod = qrBuildMatrix(codewords, version, mask);
      var score = qrPenalty(mod);
      if (score < bestScore) { bestScore = score; best = { version: version, size: mod.length, mask: mask, modules: mod, text: String(text) }; }
    }
    return best;
  }

  /* ================= v1.3.0 asset management ================= */
  var ASSET_CATEGORIES = ['audio', 'display', 'instrument', 'computer', 'furniture',
    'kitchen', 'children', 'consumable', 'other'];
  var ASSET_STATUSES = ['available', 'borrowed', 'maintenance', 'lost', 'retired'];
  function assetCode(seq) {
    var n = String(seq || 1);
    while (n.length < 4) n = '0' + n;
    return 'GS-A-' + n;
  }
  function nextAssetCode(state) {
    if (!state.seq) state.seq = { member: 0, receipt: 0, asset: 0, claim: 0 };
    state.seq.asset = (state.seq.asset || 0) + 1;
    return assetCode(state.seq.asset);
  }
  function assetById(state, id) {
    return (state.assets || []).find(function (a) { return a.id === id; });
  }
  function assetByCode(state, code) {
    code = String(code || '').trim().toUpperCase();
    return (state.assets || []).find(function (a) {
      return (a.code || '').toUpperCase() === code;
    });
  }
  function assetLocation(a) {
    return [a.floor, a.location, a.cabinet].filter(Boolean).join(' / ');
  }
  function logAsset(state, actor, action, asset, detail) {
    if (!state.assetAudit) state.assetAudit = [];
    state.assetAudit.push({ id: uid('alog'), at: new Date().toISOString(),
      actor: actor || '', action: action,
      assetId: asset ? asset.id : '', code: asset ? (asset.code || '') : '',
      detail: detail || '' });
  }
  function activeLoans(state, assetId) {
    return (state.assetLoans || []).filter(function (l) {
      return !l.returnedAt && (!assetId || l.assetId === assetId);
    });
  }
  function loanedQty(state, assetId) {
    return activeLoans(state, assetId).reduce(function (a, l) { return a + (num(l.qty) || 1); }, 0);
  }
  function assetAvailableQty(state, asset) {
    if (!asset || ['maintenance', 'lost', 'retired'].indexOf(asset.status) >= 0) return 0;
    return Math.max(0, (num(asset.quantity) || 1) - loanedQty(state, asset.id));
  }
  function syncAssetStatus(state, asset) {
    if (['maintenance', 'lost', 'retired'].indexOf(asset.status) >= 0) return;
    asset.status = loanedQty(state, asset.id) > 0 ? 'borrowed' : 'available';
  }
  function borrowAsset(state, assetId, opts) {
    opts = opts || {};
    var asset = assetById(state, assetId);
    if (!asset) return { ok: false, error: 'asset-not-found' };
    if (!String(opts.borrower || '').trim()) return { ok: false, error: 'borrower-required' };
    var qty = Math.max(1, Math.floor(num(opts.qty) || 1));
    if (assetAvailableQty(state, asset) < qty)
      return { ok: false, error: 'not-available', available: assetAvailableQty(state, asset) };
    if (!state.assetLoans) state.assetLoans = [];
    var loan = { id: uid('loan'), assetId: assetId, code: asset.code || '',
      borrower: String(opts.borrower).trim(), memberId: opts.memberId || '',
      eventId: opts.eventId || '', eventTitle: opts.eventTitle || '',
      qty: qty, borrowedAt: opts.date || todayStr(),
      dueDate: opts.dueDate || '', returnedAt: '', returnedBy: '',
      kitId: opts.kitId || '', note: opts.note || '' };
    state.assetLoans.push(loan);
    syncAssetStatus(state, asset);
    logAsset(state, opts.actor, 'borrow', asset,
      loan.borrower + ' x' + qty + (loan.dueDate ? ' due ' + loan.dueDate : ''));
    return { ok: true, loan: loan };
  }
  function returnAsset(state, loanId, opts) {
    opts = opts || {};
    var loan = (state.assetLoans || []).find(function (l) { return l.id === loanId; });
    if (!loan) return { ok: false, error: 'loan-not-found' };
    if (loan.returnedAt) return { ok: false, error: 'already-returned' };
    loan.returnedAt = opts.date || todayStr();
    loan.returnedBy = opts.returnedBy || opts.actor || '';
    var asset = assetById(state, loan.assetId);
    if (asset) {
      syncAssetStatus(state, asset);
      logAsset(state, opts.actor, 'return', asset, loan.borrower);
    }
    return { ok: true, loan: loan };
  }
  function overdueLoans(state, today) {
    today = today || todayStr();
    return activeLoans(state).filter(function (l) {
      return l.dueDate && l.dueDate < today;
    }).map(function (l) {
      var a = parseDateStr(l.dueDate), b = parseDateStr(today);
      return { loan: l, asset: assetById(state, l.assetId),
        daysOverdue: (a && b) ? Math.round((b - a) / 86400000) : 0 };
    }).sort(function (x, y) { return y.daysOverdue - x.daysOverdue; });
  }
  function addMaintenance(state, assetId, opts) {
    opts = opts || {};
    var asset = assetById(state, assetId);
    if (!asset) return { ok: false, error: 'asset-not-found' };
    if (!state.assetMaintenance) state.assetMaintenance = [];
    var rec = { id: uid('maint'), assetId: assetId, code: asset.code || '',
      date: opts.date || todayStr(), issue: opts.issue || '',
      cost: round2(num(opts.cost)), vendor: opts.vendor || '',
      done: !!opts.done, doneDate: opts.done ? (opts.doneDate || opts.date || todayStr()) : '',
      note: opts.note || '' };
    state.assetMaintenance.push(rec);
    if (!rec.done && asset.status !== 'retired' && asset.status !== 'lost')
      asset.status = 'maintenance';
    logAsset(state, opts.actor, 'maintenance', asset, rec.issue);
    return { ok: true, record: rec };
  }
  function completeMaintenance(state, recId, opts) {
    opts = opts || {};
    var rec = (state.assetMaintenance || []).find(function (m) { return m.id === recId; });
    if (!rec) return { ok: false, error: 'not-found' };
    rec.done = true;
    rec.doneDate = opts.date || todayStr();
    if (opts.cost != null) rec.cost = round2(num(opts.cost));
    var asset = assetById(state, rec.assetId);
    if (asset) {
      var stillOpen = (state.assetMaintenance || []).some(function (m) {
        return m.assetId === asset.id && !m.done;
      });
      if (!stillOpen && asset.status === 'maintenance') {
        asset.status = 'available'; syncAssetStatus(state, asset);
      }
      logAsset(state, opts.actor, 'maintenance-done', asset, rec.issue);
    }
    return { ok: true, record: rec };
  }
  function borrowKit(state, kitId, opts) {
    opts = opts || {};
    var kit = (state.assetKits || []).find(function (k) { return k.id === kitId; });
    if (!kit) return { ok: false, error: 'kit-not-found' };
    if (!String(opts.borrower || '').trim()) return { ok: false, error: 'borrower-required' };
    var missing = (kit.assetIds || []).filter(function (id) {
      var a = assetById(state, id);
      return !a || assetAvailableQty(state, a) < 1;
    });
    if (missing.length) return { ok: false, error: 'kit-incomplete', missing: missing };
    var loans = [];
    (kit.assetIds || []).forEach(function (id) {
      var res = borrowAsset(state, id, { borrower: opts.borrower,
        memberId: opts.memberId, eventId: opts.eventId,
        eventTitle: opts.eventTitle, qty: 1, dueDate: opts.dueDate,
        date: opts.date, kitId: kitId, actor: opts.actor,
        note: (opts.note || '') + ' [' + kit.name + ']' });
      if (res.ok) loans.push(res.loan);
    });
    logAsset(state, opts.actor, 'borrow-kit', null, kit.name + ' -> ' + opts.borrower);
    return { ok: true, loans: loans, kit: kit };
  }
  function reservationConflicts(state, cand) {
    var asset = assetById(state, cand.assetId);
    if (!asset) return [{ type: 'asset-not-found' }];
    var qty = Math.max(1, Math.floor(num(cand.qty) || 1));
    var conflicts = [];
    if (['maintenance', 'lost', 'retired'].indexOf(asset.status) >= 0)
      conflicts.push({ type: 'asset-unavailable', status: asset.status });
    var reserved = 0, overlaps = [];
    (state.assetReservations || []).forEach(function (r) {
      if (cand.id && r.id === cand.id) return;
      if (r.assetId !== cand.assetId || r.date !== cand.date || r.status === 'cancelled') return;
      var overlap = timeToMin(cand.time) < timeToMin(r.endTime || r.time) &&
        timeToMin(r.time) < timeToMin(cand.endTime || cand.time);
      if (overlap) {
        reserved += (num(r.qty) || 1);
        overlaps.push({ type: 'reservation-overlap', reservationId: r.id,
          title: r.title || r.eventTitle || '', date: r.date,
          time: r.time, endTime: r.endTime });
      }
    });
    var capacity = num(asset.quantity) || 1;
    if (reserved + qty > capacity) {
      conflicts = conflicts.concat(overlaps);
      conflicts.push({ type: 'over-capacity', reserved: reserved,
        requested: qty, capacity: capacity });
    }
    return conflicts;
  }
  function addReservation(state, opts) {
    opts = opts || {};
    var conflicts = reservationConflicts(state, opts);
    if (conflicts.length && !opts.force)
      return { ok: false, error: 'conflict', conflicts: conflicts };
    if (!state.assetReservations) state.assetReservations = [];
    var rec = { id: uid('resv'), assetId: opts.assetId,
      code: (assetById(state, opts.assetId) || {}).code || '',
      eventId: opts.eventId || '', title: opts.title || opts.eventTitle || '',
      date: opts.date || todayStr(), time: opts.time || '09:00',
      endTime: opts.endTime || opts.time || '10:00',
      qty: Math.max(1, Math.floor(num(opts.qty) || 1)),
      requestedBy: opts.requestedBy || '', status: 'confirmed',
      note: opts.note || '' };
    state.assetReservations.push(rec);
    logAsset(state, opts.actor, 'reserve', assetById(state, opts.assetId),
      rec.title + ' ' + rec.date + ' ' + rec.time);
    return { ok: true, reservation: rec, conflicts: conflicts };
  }
  function assetDepreciation(asset, today) {
    var cost = round2(num(asset.purchasePrice) * (num(asset.quantity) || 1));
    var salvage = round2(num(asset.salvageValue));
    var life = num(asset.usefulLifeYears);
    var start = parseDateStr(asset.purchaseDate);
    var now = parseDateStr(today || todayStr());
    if (!cost || !life || !start || !now)
      return { cost: cost, currentValue: cost, accumulated: 0, ageYears: 0, estimable: false };
    var ageYears = Math.max(0, (now - start) / (365.25 * 86400000));
    var annual = Math.max(0, (cost - salvage) / life);
    var accumulated = Math.min(Math.max(0, cost - salvage), annual * ageYears);
    return { cost: cost, salvage: salvage, lifeYears: life,
      ageYears: round2(ageYears), annual: round2(annual),
      accumulated: round2(accumulated),
      currentValue: round2(cost - accumulated), estimable: true };
  }
  function lowStockAssets(state) {
    return (state.assets || []).filter(function (a) {
      return a.isConsumable && num(a.minQty) > 0 &&
        (num(a.quantity) || 0) <= num(a.minQty) && a.status !== 'retired';
    });
  }
  function adjustAssetQty(state, assetId, delta, opts) {
    opts = opts || {};
    var asset = assetById(state, assetId);
    if (!asset) return { ok: false, error: 'asset-not-found' };
    asset.quantity = Math.max(0, (num(asset.quantity) || 0) + Math.floor(num(delta)));
    logAsset(state, opts.actor, delta < 0 ? 'consume' : 'restock', asset,
      (delta > 0 ? '+' : '') + delta + ' -> ' + asset.quantity);
    return { ok: true, asset: asset, low: lowStockAssets(state).indexOf(asset) >= 0 };
  }
  function batchUpdateAssets(state, ids, patch, actor) {
    var allowed = ['floor', 'location', 'cabinet', 'custodian', 'category', 'status'];
    var changed = 0;
    (ids || []).forEach(function (id) {
      var a = assetById(state, id);
      if (!a) return;
      allowed.forEach(function (k) {
        if (patch && patch[k] != null && patch[k] !== '') a[k] = patch[k];
      });
      logAsset(state, actor, 'batch-update', a, JSON.stringify(patch || {}));
      changed++;
    });
    return { ok: true, changed: changed };
  }
  function assetAlerts(state, today) {
    today = today || todayStr();
    var soon = addDays(today, 30);
    return {
      overdue: overdueLoans(state, today),
      warrantyExpired: (state.assets || []).filter(function (a) {
        return a.warrantyUntil && a.warrantyUntil < today && a.status !== 'retired';
      }),
      warrantySoon: (state.assets || []).filter(function (a) {
        return a.warrantyUntil && a.warrantyUntil >= today &&
          a.warrantyUntil <= soon && a.status !== 'retired';
      }),
      maintenanceOpen: (state.assetMaintenance || []).filter(function (m) { return !m.done; }),
      lowStock: lowStockAssets(state),
      lost: (state.assets || []).filter(function (a) { return a.status === 'lost'; })
    };
  }
  function assetHealth(state, today) {
    var alerts = assetAlerts(state, today);
    var total = (state.assets || []).filter(function (a) { return a.status !== 'retired'; }).length;
    if (!total) return { score: 100, grade: 'good', total: 0, alerts: alerts, deductions: {} };
    var ded = {
      overdue: Math.min(30, alerts.overdue.length * 10),
      maintenance: Math.min(20, alerts.maintenanceOpen.length * 5),
      warranty: Math.min(15, alerts.warrantyExpired.length * 5),
      lowStock: Math.min(10, alerts.lowStock.length * 3),
      lost: Math.min(25, alerts.lost.length * 15)
    };
    var score = Math.max(0, 100 - Object.keys(ded).reduce(function (a, k) { return a + ded[k]; }, 0));
    return { score: score, total: total, alerts: alerts, deductions: ded,
      grade: score >= 85 ? 'good' : score >= 60 ? 'fair' : 'attention' };
  }
  function startStocktake(state, opts) {
    opts = opts || {};
    if (!state.stocktakes) state.stocktakes = [];
    var expected = (state.assets || []).filter(function (a) {
      return a.status !== 'retired' && (!opts.location || a.location === opts.location);
    }).map(function (a) { return a.id; });
    var session = { id: uid('stock'), date: opts.date || todayStr(),
      location: opts.location || '', expectedIds: expected,
      checked: [], unexpectedCodes: [], status: 'open',
      startedBy: opts.actor || '', finishedAt: '' };
    state.stocktakes.push(session);
    logAsset(state, opts.actor, 'stocktake-start', null,
      expected.length + ' expected' + (opts.location ? ' @ ' + opts.location : ''));
    return { ok: true, session: session };
  }
  function markStocktake(state, sessionId, codeOrId, observedLocation, actor) {
    var session = (state.stocktakes || []).find(function (s) { return s.id === sessionId; });
    if (!session) return { ok: false, error: 'session-not-found' };
    if (session.status !== 'open') return { ok: false, error: 'session-closed' };
    var asset = assetById(state, codeOrId) || assetByCode(state, codeOrId);
    if (!asset) {
      var code = String(codeOrId || '').trim().toUpperCase();
      if (code && session.unexpectedCodes.indexOf(code) < 0)
        session.unexpectedCodes.push(code);
      return { ok: false, error: 'unexpected-code', code: code };
    }
    var existing = session.checked.find(function (c) { return c.assetId === asset.id; });
    if (!existing) {
      session.checked.push({ assetId: asset.id, code: asset.code || '',
        at: new Date().toISOString(),
        observedLocation: observedLocation || asset.location || '' });
    } else if (observedLocation) existing.observedLocation = observedLocation;
    logAsset(state, actor, 'stocktake-check', asset, observedLocation || '');
    return { ok: true, asset: asset, already: !!existing };
  }
  function stocktakeReport(state, sessionId) {
    var session = (state.stocktakes || []).find(function (s) { return s.id === sessionId; });
    if (!session) return null;
    var checkedIds = session.checked.map(function (c) { return c.assetId; });
    var missing = session.expectedIds.filter(function (id) {
      return checkedIds.indexOf(id) < 0;
    }).map(function (id) { return assetById(state, id); }).filter(Boolean);
    var extra = session.checked.filter(function (c) {
      return session.expectedIds.indexOf(c.assetId) < 0;
    }).map(function (c) { return assetById(state, c.assetId); }).filter(Boolean);
    var misplaced = session.checked.filter(function (c) {
      var a = assetById(state, c.assetId);
      return a && c.observedLocation && a.location && c.observedLocation !== a.location;
    }).map(function (c) {
      var a = assetById(state, c.assetId);
      return { asset: a, recorded: a.location, observed: c.observedLocation };
    });
    return { session: session, expected: session.expectedIds.length,
      checked: session.checked.length, missing: missing, extra: extra,
      misplaced: misplaced, unexpectedCodes: session.unexpectedCodes.slice(),
      complete: missing.length === 0 };
  }
  function finishStocktake(state, sessionId, actor) {
    var session = (state.stocktakes || []).find(function (s) { return s.id === sessionId; });
    if (!session) return { ok: false, error: 'session-not-found' };
    session.status = 'done';
    session.finishedAt = new Date().toISOString();
    var report = stocktakeReport(state, sessionId);
    logAsset(state, actor, 'stocktake-finish', null,
      report.checked + '/' + report.expected + ' missing ' + report.missing.length);
    return { ok: true, report: report };
  }
  function assetsFromCSV(text, startSeq) {
    var rows = parseCSV(text);
    if (!rows.length) return { assets: [], skipped: 0, seq: startSeq || 0 };
    var head = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var hasHeader = head.some(function (h) {
      return ['name', '名稱', '名称', 'code', '編號', '编号'].indexOf(h) >= 0;
    });
    var idx = { code: -1, name: 0, category: 1, floor: -1, location: 2, cabinet: -1,
      custodian: 3, quantity: 4, status: -1, purchaseDate: -1, purchasePrice: -1,
      warrantyUntil: -1, serial: -1, note: -1 };
    if (hasHeader) {
      var map = { code: ['code', '編號', '编号'], name: ['name', '名稱', '名称'],
        category: ['category', '分類', '分类'], floor: ['floor', '樓層', '楼层'],
        location: ['location', '地點', '地点', '房間', '房间', '存放地點'],
        cabinet: ['cabinet', '櫃', '柜'], custodian: ['custodian', '保管人'],
        quantity: ['quantity', 'qty', '數量', '数量'], status: ['status', '狀態', '状态'],
        purchaseDate: ['purchasedate', '購入日期', '购入日期'],
        purchasePrice: ['purchaseprice', 'price', '購入價', '购入价', '價錢', '价钱'],
        warrantyUntil: ['warrantyuntil', '保養到期', '保养到期'],
        serial: ['serial', '序號', '序号'], note: ['note', '備註', '备注'] };
      head.forEach(function (h, i) {
        Object.keys(map).forEach(function (k) {
          if (map[k].indexOf(h) >= 0) idx[k] = i;
        });
      });
      rows = rows.slice(1);
    }
    var assets = [], skipped = 0, seq = startSeq || 0;
    rows.forEach(function (r) {
      var name = String(r[idx.name] || '').trim().replace(/^'/, '');
      if (!name) { skipped++; return; }
      var code = idx.code >= 0 ? String(r[idx.code] || '').trim().toUpperCase() : '';
      var m = /GS-A-(\d+)/.exec(code);
      if (m) seq = Math.max(seq, +m[1]); else { seq++; code = assetCode(seq); }
      var cat = idx.category >= 0 ? String(r[idx.category] || '').trim() : '';
      var status = idx.status >= 0 ? String(r[idx.status] || '').trim() : '';
      assets.push({ id: uid('asset'), code: code, name: name,
        category: ASSET_CATEGORIES.indexOf(cat) >= 0 ? cat : 'other',
        floor: idx.floor >= 0 ? String(r[idx.floor] || '').trim() : '',
        location: idx.location >= 0 ? String(r[idx.location] || '').trim() : '',
        cabinet: idx.cabinet >= 0 ? String(r[idx.cabinet] || '').trim() : '',
        custodian: idx.custodian >= 0 ? String(r[idx.custodian] || '').trim() : '',
        quantity: Math.max(0, Math.floor(num(idx.quantity >= 0 ? r[idx.quantity] : 1)) || 1),
        status: ASSET_STATUSES.indexOf(status) >= 0 ? status : 'available',
        purchaseDate: idx.purchaseDate >= 0 ? String(r[idx.purchaseDate] || '').trim() : '',
        purchasePrice: idx.purchasePrice >= 0 ? round2(num(r[idx.purchasePrice])) : 0,
        warrantyUntil: idx.warrantyUntil >= 0 ? String(r[idx.warrantyUntil] || '').trim() : '',
        serial: idx.serial >= 0 ? String(r[idx.serial] || '').trim() : '',
        usefulLifeYears: 0, salvageValue: 0, isConsumable: cat === 'consumable',
        minQty: 0, custom: {},
        note: idx.note >= 0 ? String(r[idx.note] || '').trim() : '',
        createdAt: new Date().toISOString() });
    });
    return { assets: assets, skipped: skipped, seq: seq };
  }
  function assetSummary(state, range, today) {
    range = range || { from: '0000-01-01', to: '9999-12-31' };
    today = today || todayStr();
    var assets = state.assets || [];
    var byCategory = {}, byLocation = {}, byStatus = {};
    var totalCost = 0, totalValue = 0;
    assets.forEach(function (a) {
      var qty = num(a.quantity) || 0;
      byCategory[a.category || 'other'] = (byCategory[a.category || 'other'] || 0) + qty;
      var loc = assetLocation(a) || '-';
      byLocation[loc] = (byLocation[loc] || 0) + qty;
      byStatus[a.status || 'available'] = (byStatus[a.status || 'available'] || 0) + 1;
      var dep = assetDepreciation(a, today);
      totalCost += dep.cost; totalValue += dep.currentValue;
    });
    var maint = (state.assetMaintenance || []).filter(function (m) {
      return inRange(m.date, range);
    });
    return { total: assets.length,
      totalQty: assets.reduce(function (a, x) { return a + (num(x.quantity) || 0); }, 0),
      available: assets.filter(function (a) { return assetAvailableQty(state, a) > 0; }).length,
      borrowed: activeLoans(state).length,
      overdue: overdueLoans(state, today),
      maintenanceOpen: (state.assetMaintenance || []).filter(function (m) { return !m.done; }).length,
      maintenanceCost: round2(maint.reduce(function (a, m) { return a + num(m.cost); }, 0)),
      maintenanceRecords: maint,
      loansInRange: (state.assetLoans || []).filter(function (l) {
        return inRange(l.borrowedAt, range);
      }),
      byCategory: byCategory, byLocation: byLocation, byStatus: byStatus,
      totalCost: round2(totalCost), currentValue: round2(totalValue),
      health: assetHealth(state, today), lowStock: lowStockAssets(state) };
  }

  /* ================= v1.3.0 reimbursement ================= */
  var CLAIM_CATEGORIES = ['supplies', 'transport', 'meals', 'venue', 'av',
    'repair', 'stationery', 'other'];
  var CLAIM_FLOW = ['draft', 'submitted', 'leaderApproved', 'financeChecked',
    'approved', 'paid', 'completed'];
  function claimNo(seq, year) {
    var n = String(seq || 1);
    while (n.length < 4) n = '0' + n;
    return 'CLM-' + (year || new Date().getFullYear()) + '-' + n;
  }
  function nextClaimNo(state) {
    if (!state.seq) state.seq = { member: 0, receipt: 0, asset: 0, claim: 0 };
    state.seq.claim = (state.seq.claim || 0) + 1;
    return claimNo(state.seq.claim);
  }
  function claimById(state, id) {
    return (state.claims || []).find(function (c) { return c.id === id; });
  }
  function logClaim(claim, actor, action, detail) {
    if (!claim.audit) claim.audit = [];
    claim.audit.push({ at: new Date().toISOString(), actor: actor || '',
      action: action, detail: detail || '' });
  }
  function duplicateClaimWarnings(state, cand) {
    return (state.claims || []).filter(function (c) {
      if (cand.id && c.id === cand.id) return false;
      if (c.status === 'rejected') return false;
      var sameReceipt = cand.receiptNo && c.receiptNo &&
        String(c.receiptNo).trim().toLowerCase() ===
        String(cand.receiptNo).trim().toLowerCase();
      var sameCore = String(c.claimant || '').trim() === String(cand.claimant || '').trim() &&
        round2(num(c.amount)) === round2(num(cand.amount)) && c.date === cand.date;
      return sameReceipt || sameCore;
    });
  }
  function budgetStatus(state, category, eventId, extraAmount) {
    var budgets = (state.settings && state.settings.budgets) || {};
    var key = eventId ? 'event:' + eventId : 'cat:' + category;
    var limit = num(budgets[key]);
    if (!limit) return { key: key, limit: 0, used: 0, pct: 0, over: false, hasBudget: false };
    var used = (state.claims || []).filter(function (c) {
      if (['rejected', 'draft'].indexOf(c.status) >= 0) return false;
      return eventId ? c.eventId === eventId : c.category === category;
    }).reduce(function (a, c) { return a + num(c.amount); }, 0);
    used = round2(used + num(extraAmount));
    return { key: key, limit: limit, used: used,
      pct: Math.round(used / limit * 100), over: used > limit, hasBudget: true };
  }
  function advanceSettlement(claim) {
    var advance = round2(num(claim.advanceAmount));
    var amount = round2(num(claim.amount));
    var diff = round2(amount - advance);
    return { advance: advance, amount: amount, diff: diff,
      direction: diff > 0 ? 'top-up' : diff < 0 ? 'refund' : 'settled' };
  }
  function transitionClaim(state, claimId, action, opts) {
    opts = opts || {};
    var claim = claimById(state, claimId);
    if (!claim) return { ok: false, error: 'claim-not-found' };
    var actor = String(opts.actor || '').trim();
    if (!actor) return { ok: false, error: 'actor-required' };
    var threshold = num(state.settings && state.settings.dualApprovalThreshold) || 500;
    var needsDual = num(claim.amount) > threshold;
    var isSelf = actor === String(claim.claimant || '').trim() ||
      (opts.actorUserId && claim.claimantUserId &&
       opts.actorUserId === claim.claimantUserId);
    function go(next, detail) {
      claim.status = next;
      logClaim(claim, actor, action, detail || '');
      return { ok: true, claim: claim };
    }
    if (action === 'submit') {
      if (['draft', 'returned'].indexOf(claim.status) < 0)
        return { ok: false, error: 'bad-state' };
      if (!(num(claim.amount) > 0)) return { ok: false, error: 'bad-amount' };
      claim.submittedAt = new Date().toISOString();
      return go('submitted');
    }
    if (action === 'returnForInfo' || action === 'reject') {
      if (['submitted', 'leaderApproved', 'financeChecked'].indexOf(claim.status) < 0)
        return { ok: false, error: 'bad-state' };
      if (!String(opts.reason || '').trim()) return { ok: false, error: 'reason-required' };
      claim.decisionReason = String(opts.reason).trim();
      return go(action === 'reject' ? 'rejected' : 'returned', claim.decisionReason);
    }
    if (isSelf && ['leaderApprove', 'financeCheck', 'approve', 'secondApprove'].indexOf(action) >= 0)
      return { ok: false, error: 'self-approval' };
    if (action === 'leaderApprove') {
      if (claim.status !== 'submitted') return { ok: false, error: 'bad-state' };
      claim.leaderBy = actor;
      return go('leaderApproved');
    }
    if (action === 'financeCheck') {
      if (claim.status !== 'leaderApproved') return { ok: false, error: 'bad-state' };
      claim.financeBy = actor;
      return go('financeChecked');
    }
    if (action === 'approve') {
      if (claim.status !== 'financeChecked') return { ok: false, error: 'bad-state' };
      claim.approvedBy = actor;
      if (needsDual && !claim.secondApprovedBy) {
        logClaim(claim, actor, 'approve-pending-second',
          'amount over threshold ' + threshold);
        return { ok: true, claim: claim, pendingSecond: true };
      }
      return go('approved');
    }
    if (action === 'secondApprove') {
      if (claim.status !== 'financeChecked' || !claim.approvedBy)
        return { ok: false, error: 'bad-state' };
      if (actor === claim.approvedBy) return { ok: false, error: 'second-must-differ' };
      claim.secondApprovedBy = actor;
      return go('approved');
    }
    if (action === 'pay') {
      if (claim.status !== 'approved') return { ok: false, error: 'bad-state' };
      claim.paidBy = actor;
      claim.paidDate = opts.date || todayStr();
      claim.payMethod = opts.payMethod || claim.payMethod || '';
      var settle = advanceSettlement(claim);
      claim.settlement = settle;
      return go('paid', settle.direction + ' ' + Math.abs(settle.diff));
    }
    if (action === 'complete') {
      if (claim.status !== 'paid') return { ok: false, error: 'bad-state' };
      return go('completed');
    }
    return { ok: false, error: 'unknown-action' };
  }
  function claimsSummary(state, range) {
    range = range || { from: '0000-01-01', to: '9999-12-31' };
    var list = (state.claims || []).filter(function (c) { return inRange(c.date, range); });
    var byCategory = {}, byEvent = {}, byClaimant = {}, byStatus = {};
    var total = 0, pendingApproval = 0, pendingApprovalAmt = 0,
      pendingPayment = 0, pendingPaymentAmt = 0, paidAmt = 0;
    list.forEach(function (c) {
      var a = num(c.amount);
      if (c.status !== 'rejected') total += a;
      byCategory[c.category || 'other'] = round2((byCategory[c.category || 'other'] || 0) + a);
      var evKey = c.eventTitle || c.eventId || '-';
      byEvent[evKey] = round2((byEvent[evKey] || 0) + a);
      byClaimant[c.claimant || '-'] = round2((byClaimant[c.claimant || '-'] || 0) + a);
      byStatus[c.status] = (byStatus[c.status] || 0) + 1;
      if (['submitted', 'leaderApproved', 'financeChecked'].indexOf(c.status) >= 0) {
        pendingApproval++; pendingApprovalAmt += a;
      }
      if (c.status === 'approved') { pendingPayment++; pendingPaymentAmt += a; }
      if (['paid', 'completed'].indexOf(c.status) >= 0) paidAmt += a;
    });
    return { list: list, count: list.length, total: round2(total),
      byCategory: byCategory, byEvent: byEvent, byClaimant: byClaimant,
      byStatus: byStatus, pendingApproval: pendingApproval,
      pendingApprovalAmt: round2(pendingApprovalAmt),
      pendingPayment: pendingPayment,
      pendingPaymentAmt: round2(pendingPaymentAmt),
      paidAmt: round2(paidAmt) };
  }
  function claimsAccountingRows(state, range, labels) {
    labels = labels || {};
    var rows = [['date', 'claim_no', 'claimant', 'category', 'event', 'description',
      'receipt_no', 'amount', 'advance', 'settlement_diff', 'status',
      'approved_by', 'paid_date', 'pay_method']];
    claimsSummary(state, range).list.slice()
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; })
      .forEach(function (c) {
        var settle = advanceSettlement(c);
        rows.push([c.date, c.claimNo || '', c.claimant || '',
          (labels.categories && labels.categories[c.category]) || c.category || '',
          c.eventTitle || '', c.purpose || '', c.receiptNo || '',
          round2(num(c.amount)), settle.advance, settle.diff, c.status,
          c.approvedBy || '', c.paidDate || '', c.payMethod || '']);
      });
    return rows;
  }

  /* ================= v1.3.0 local multi-user & permissions =================
     Honest boundary: local profiles on one device. Someone who can edit
     browser storage can bypass this; it is NOT a cloud account system. */
  var PERM_MODULES = ['events', 'checkin', 'members', 'donations', 'claims',
    'assets', 'notices', 'reports', 'settings', 'backup', 'rooms', 'care'];
  var PERM_ACTIONS = ['view', 'edit', 'approve', 'export'];
  function permSet(spec) {
    /* spec: {module: 'veax' letters} v=view e=edit a=approve x=export */
    var out = {};
    PERM_MODULES.forEach(function (m) {
      var s = (spec && spec[m]) || '';
      out[m] = { view: s.indexOf('v') >= 0, edit: s.indexOf('e') >= 0,
        approve: s.indexOf('a') >= 0, export: s.indexOf('x') >= 0 };
    });
    return out;
  }
  var ROLE_TEMPLATES = {
    admin: { all: 'veax' },
    pastor: { events: 'veax', checkin: 've', members: 'vx', donations: 'v',
      claims: 'va', assets: 'vx', notices: 've', reports: 'vx',
      settings: 'v', backup: 'vx', rooms: 'vea', care: 've' },
    secretary: { events: 'veax', checkin: 've', members: 'vex', donations: 've',
      claims: 've', assets: 'vex', notices: 've', reports: 'vx',
      settings: 've', backup: 'vex', rooms: 'vea', care: '' },
    finance: { events: 'v', checkin: 'v', members: 'v', donations: 'veax',
      claims: 'veax', assets: 'vx', notices: 'v', reports: 'vx',
      settings: 'v', backup: 'vx', rooms: 'v', care: '' },
    volunteerLead: { events: 've', checkin: 've', members: 'v', donations: '',
      claims: 've', assets: 've', notices: 've', reports: 'v',
      settings: '', backup: '', rooms: 've', care: '' },
    reception: { events: 'v', checkin: 've', members: 'v', donations: '',
      claims: 've', assets: 've', notices: 'v', reports: '',
      settings: '', backup: '', rooms: 'v', care: '' },
    readonly: { events: 'v', checkin: 'v', members: 'v', donations: '',
      claims: '', assets: 'v', notices: 'v', reports: 'v',
      settings: '', backup: '', rooms: 'v', care: '' }
  };
  function rolePermissions(role) {
    var tpl = ROLE_TEMPLATES[role] || ROLE_TEMPLATES.readonly;
    if (tpl.all) {
      var spec = {};
      PERM_MODULES.forEach(function (m) { spec[m] = tpl.all; });
      return permSet(spec);
    }
    return permSet(tpl);
  }
  function userCan(user, module, action) {
    if (!user) return true; /* no local users configured = single-user mode */
    if (user.disabled) return false;
    if (user.role === 'admin') return true;
    var perms = user.permissions || rolePermissions(user.role);
    return !!(perms[module] && perms[module][action || 'view']);
  }
  function makeUser(name, role, pin) {
    return { id: uid('user'), name: String(name || '').trim(),
      role: ROLE_TEMPLATES[role] ? role : 'readonly',
      permissions: rolePermissions(role),
      pinHash: pin ? hashPin(pin) : '', disabled: false,
      createdAt: new Date().toISOString(), lastLoginAt: '' };
  }
  function verifyUserPin(user, pin) {
    if (!user || user.disabled) return false;
    if (!user.pinHash) return true;
    return hashPin(pin) === user.pinHash;
  }
  function logLogin(state, user, action) {
    if (!state.loginAudit) state.loginAudit = [];
    state.loginAudit.push({ id: uid('login'), at: new Date().toISOString(),
      userId: user ? user.id : '', name: user ? user.name : '',
      action: action || 'login' });
    if (state.loginAudit.length > 500)
      state.loginAudit = state.loginAudit.slice(-500);
  }
  /* Backup filename + history helpers (Drive/OneDrive/share flows in app.js) */
  function backupFileName(dateStr, encrypted) {
    return 'gathersteward-backup-' + (dateStr || todayStr()) +
      '-v' + VERSION + (encrypted ? '.gsbak' : '.json');
  }
  function recordBackup(state, entry) {
    if (!state.backupHistory) state.backupHistory = [];
    state.backupHistory.push({ id: uid('bkp'), at: new Date().toISOString(),
      destination: entry.destination || 'download',
      fileName: entry.fileName || '', bytes: entry.bytes || 0,
      encrypted: !!entry.encrypted, ok: entry.ok !== false,
      detail: entry.detail || '' });
    if (state.backupHistory.length > 100)
      state.backupHistory = state.backupHistory.slice(-100);
    if (entry.ok !== false && state.settings)
      state.settings.lastBackupAt = new Date().toISOString();
    return state.backupHistory[state.backupHistory.length - 1];
  }

  /* ================= v1.3.0 gentle pop-up system (pure logic) =================
     Principles: never full-screen, never scary; reduced-motion / focus /
     elder-friendly settings suppress auto pop-ups (bell only). */
  function popupKey(item) { return item.kind + ':' + (item.refId || ''); }
  function inQuietHours(settings, date) {
    var q = settings && settings.quietHours;
    if (!q || !q.enabled) return false;
    date = date || new Date();
    var mins = date.getHours() * 60 + date.getMinutes();
    var from = timeToMin(q.from || '10:00'), to = timeToMin(q.to || '12:30');
    var day = date.getDay();
    if (q.days && q.days.length && q.days.indexOf(day) < 0) return false;
    if (from <= to) return mins >= from && mins < to;
    return mins >= from || mins < to;
  }
  /* items: [{kind, refId, module, title, body, actionLabel, view, severity}]
     opts: {now, user, settings, seen:{key:ts}, snoozed:{key:untilTs},
            dismissedToday:{key:dateStr}, today} */
  function filterPopups(items, opts) {
    opts = opts || {};
    var now = opts.now || Date.now();
    var today = opts.today || todayStr();
    var settings = opts.settings || {};
    var quiet = inQuietHours(settings, new Date(now));
    var gentleOnly = !!(settings.reducedMotion || settings.focusMode ||
      settings.gentlePopups === false);
    var out = { show: [], bellOnly: [], suppressed: [] };
    (items || []).forEach(function (item) {
      var key = popupKey(item);
      if (item.module && opts.user && !userCan(opts.user, item.module, 'view')) {
        out.suppressed.push({ item: item, reason: 'permission' }); return;
      }
      if (opts.dismissedToday && opts.dismissedToday[key] === today) {
        out.suppressed.push({ item: item, reason: 'dismissed-today' }); return;
      }
      if (opts.snoozed && opts.snoozed[key] && opts.snoozed[key] > now) {
        out.bellOnly.push({ item: item, reason: 'snoozed' }); return;
      }
      if (opts.seen && opts.seen[key] &&
          now - opts.seen[key] < 24 * 3600 * 1000 && item.severity !== 'important') {
        out.bellOnly.push({ item: item, reason: 'seen-recently' }); return;
      }
      if (quiet || gentleOnly) {
        out.bellOnly.push({ item: item, reason: quiet ? 'quiet-hours' : 'gentle-mode' });
        return;
      }
      out.show.push(item);
    });
    return out;
  }
  function collectPopups(state, today) {
    today = today || todayStr();
    var items = [];
    var bk = backupStatus(state, today);
    if (bk.overdue) items.push({ kind: 'backup-overdue', refId: 'backup',
      module: 'backup', severity: 'important', view: 'settings' });
    var csum = claimsSummary(state, { from: '0000-01-01', to: '9999-12-31' });
    if (csum.pendingApproval) items.push({ kind: 'claims-pending',
      refId: String(csum.pendingApproval), module: 'claims',
      severity: 'normal', view: 'claims', count: csum.pendingApproval });
    (state.claims || []).filter(function (c) { return c.status === 'returned'; })
      .slice(0, 3).forEach(function (c) {
        items.push({ kind: 'claim-returned', refId: c.id, module: 'claims',
          severity: 'important', view: 'claims', detail: c.claimNo || '' });
      });
    var alerts = assetAlerts(state, today);
    alerts.overdue.slice(0, 5).forEach(function (o) {
      items.push({ kind: 'asset-overdue', refId: o.loan.id, module: 'assets',
        severity: 'important', view: 'assets',
        detail: (o.asset ? o.asset.name : o.loan.code) + ' · ' + o.loan.borrower });
    });
    if (alerts.warrantySoon.length || alerts.warrantyExpired.length)
      items.push({ kind: 'warranty', refId: 'warranty', module: 'assets',
        severity: 'normal', view: 'assets',
        count: alerts.warrantySoon.length + alerts.warrantyExpired.length });
    if (alerts.lowStock.length)
      items.push({ kind: 'low-stock', refId: 'lowstock', module: 'assets',
        severity: 'normal', view: 'assets', count: alerts.lowStock.length });
    var pendSwaps = (state.swapRequests || []).filter(function (w) {
      return w.status === 'pending';
    }).length;
    if (pendSwaps) items.push({ kind: 'swap-pending', refId: String(pendSwaps),
      module: 'events', severity: 'normal', view: 'volunteers', count: pendSwaps });
    var waitlist = (state.registrations || []).filter(function (r) {
      return r.status === 'waitlist';
    }).length;
    if (waitlist) items.push({ kind: 'waitlist', refId: String(waitlist),
      module: 'events', severity: 'normal', view: 'events', count: waitlist });
    var todayEvents = (state.events || []).filter(function (e) { return e.date === today; });
    todayEvents.forEach(function (ev) {
      var unverified = pickupList(state, ev.id).filter(function (x) {
        return x.checkedIn && x.pickupStatus !== 'verified';
      }).length;
      if (unverified) items.push({ kind: 'pickup-unverified', refId: ev.id,
        module: 'checkin', severity: 'important', view: 'checkin',
        count: unverified, detail: ev.title });
    });
    var pendRooms = (state.roomBookings || []).filter(function (b) {
      return b.status === 'pending';
    }).length;
    if (pendRooms) items.push({ kind: 'room-pending', refId: String(pendRooms),
      module: 'rooms', severity: 'normal', view: 'rooms', count: pendRooms });
    if (!state.settings || state.settings.birthdayReminders !== false) {
      var bdays = upcomingBirthdays(state, 7, today);
      if (bdays.length) items.push({ kind: 'birthdays', refId: today,
        module: 'care', severity: 'normal', view: 'care', count: bdays.length });
    }
    var absent = absenceFollowups(state, 3);
    if (absent.length) items.push({ kind: 'absence-followup',
      refId: String(absent.length), module: 'care', severity: 'normal',
      view: 'care', count: absent.length });
    var lastBackup = (state.backupHistory || []).slice(-1)[0];
    if (lastBackup && !lastBackup.ok)
      items.push({ kind: 'cloud-backup-failed', refId: lastBackup.id,
        module: 'backup', severity: 'important', view: 'settings',
        detail: lastBackup.destination });
    return items;
  }


  /* ---- v1.3.0 org types: venue conflicts + fee charges (records only) ---- */
  var ORG_TYPES = ['church', 'tutoring', 'activity', 'ngo', 'other'];
  function venueConflicts(state, cand) {
    if (!cand.venue) return [];
    return (state.events || []).filter(function (e) {
      if (cand.id && e.id === cand.id) return false;
      if (e.date !== cand.date || !e.venue) return false;
      if (String(e.venue).trim() !== String(cand.venue).trim()) return false;
      return timeToMin(cand.time) < timeToMin(e.endTime || e.time) &&
        timeToMin(e.time) < timeToMin(cand.endTime || cand.time);
    });
  }
  function feeSummary(state, month) {
    month = month || todayStr().slice(0, 7);
    var charges = (state.feeCharges || []).filter(function (f) { return f.month === month; });
    var rows = charges.map(function (f) {
      var paid = (state.donations || []).filter(function (d) {
        return String(d.date).slice(0, 7) === month &&
          (d.memberId === f.memberId || d.donor === f.name);
      }).reduce(function (a, d) { return a + num(d.amount); }, 0);
      paid = round2(paid);
      return { charge: f, name: f.name, amount: round2(num(f.amount)),
        paid: paid, outstanding: round2(Math.max(0, num(f.amount) - paid)),
        overdue: paid < num(f.amount) && f.dueDate && f.dueDate < todayStr() };
    });
    return { month: month, rows: rows,
      totalCharged: round2(rows.reduce(function (a, r) { return a + r.amount; }, 0)),
      totalPaid: round2(rows.reduce(function (a, r) { return a + r.paid; }, 0)),
      totalOutstanding: round2(rows.reduce(function (a, r) { return a + r.outstanding; }, 0)),
      arrearsCount: rows.filter(function (r) { return r.outstanding > 0; }).length };
  }


  /* ================= v1.4.0 ================= */
  /* ---- update check (version.json on public repo; no tracking) ---- */
  function compareVersion(a, b) {
    var pa = String(a || '0').replace(/^v/, '').split('.').map(function (x) { return parseInt(x, 10) || 0; });
    var pb = String(b || '0').replace(/^v/, '').split('.').map(function (x) { return parseInt(x, 10) || 0; });
    for (var i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
    }
    return 0;
  }
  function shouldShowUpdate(current, remote, skipped) {
    if (!remote || !remote.version) return false;
    if (compareVersion(remote.version, current) <= 0) return false;
    if (skipped && compareVersion(remote.version, skipped) <= 0) return false;
    return true;
  }
  /* ---- rooms / venue calendar ---- */
  function roomNameOf(state, booking) {
    var r = (state.rooms || []).find(function (x) { return x.id === booking.roomId; });
    return r ? r.name : (booking.roomName || '');
  }
  function roomConflicts(state, cand) {
    /* cand {id?, roomId, roomName, date, time, endTime} vs bookings + events */
    var out = [];
    var name = String(cand.roomName || roomNameOf(state, cand) || '').trim();
    (state.roomBookings || []).forEach(function (b) {
      if (cand.id && b.id === cand.id) return;
      if (b.status === 'rejected' || b.status === 'cancelled') return;
      if (b.date !== cand.date) return;
      var sameRoom = (cand.roomId && b.roomId === cand.roomId) ||
        (name && String(roomNameOf(state, b)).trim() === name);
      if (!sameRoom) return;
      if (timeToMin(cand.time) < timeToMin(b.endTime || b.time) &&
          timeToMin(b.time) < timeToMin(cand.endTime || cand.time))
        out.push({ kind: 'booking', id: b.id, title: b.title, date: b.date,
          time: b.time, endTime: b.endTime, status: b.status });
    });
    (state.events || []).forEach(function (e) {
      if (e.date !== cand.date || !e.venue || !name) return;
      if (String(e.venue).trim() !== name) return;
      if (cand.eventId && e.id === cand.eventId) return;
      if (timeToMin(cand.time) < timeToMin(e.endTime || e.time) &&
          timeToMin(e.time) < timeToMin(cand.endTime || cand.time))
        out.push({ kind: 'event', id: e.id, title: e.title, date: e.date,
          time: e.time, endTime: e.endTime, status: 'event' });
    });
    return out;
  }
  function addRoomBooking(state, opts) {
    opts = opts || {};
    if (!opts.roomId && !opts.roomName) return { ok: false, error: 'room-required' };
    if (!opts.date || !opts.time) return { ok: false, error: 'date-required' };
    var cand = { roomId: opts.roomId || '', roomName: opts.roomName || '',
      date: opts.date, time: opts.time, endTime: opts.endTime || opts.time,
      eventId: opts.eventId || '' };
    var conflicts = roomConflicts(state, cand);
    if (conflicts.length && !opts.force)
      return { ok: false, error: 'conflict', conflicts: conflicts };
    var needApproval = !!(state.settings && state.settings.roomApproval) && !opts.approved;
    var b = { id: uid('room'), roomId: cand.roomId,
      roomName: cand.roomName || roomNameOf(state, cand),
      title: opts.title || '', date: cand.date, time: cand.time,
      endTime: cand.endTime, eventId: cand.eventId,
      bookedBy: opts.bookedBy || '', note: opts.note || '',
      status: needApproval ? 'pending' : 'confirmed',
      createdAt: new Date().toISOString(), decidedBy: '', decidedAt: '' };
    if (!state.roomBookings) state.roomBookings = [];
    state.roomBookings.push(b);
    return { ok: true, booking: b, conflicts: conflicts };
  }
  function respondRoomBooking(state, id, approve, actor) {
    var b = (state.roomBookings || []).find(function (x) { return x.id === id; });
    if (!b) return { ok: false, error: 'not-found' };
    if (b.status !== 'pending') return { ok: false, error: 'bad-state' };
    if (approve) {
      var conflicts = roomConflicts(state, b).filter(function (c) {
        return c.status === 'confirmed' || c.kind === 'event';
      });
      if (conflicts.length) return { ok: false, error: 'conflict', conflicts: conflicts };
    }
    b.status = approve ? 'confirmed' : 'rejected';
    b.decidedBy = actor || ''; b.decidedAt = new Date().toISOString();
    return { ok: true, booking: b };
  }
  function roomCalendarEntries(state, from, to) {
    var out = [];
    (state.roomBookings || []).forEach(function (b) {
      if (b.date < from || b.date > to) return;
      if (b.status === 'rejected' || b.status === 'cancelled') return;
      out.push({ kind: 'booking', id: b.id, room: roomNameOf(state, b),
        title: b.title, date: b.date, time: b.time, endTime: b.endTime,
        status: b.status, bookedBy: b.bookedBy || '' });
    });
    (state.events || []).forEach(function (e) {
      if (e.date < from || e.date > to || !e.venue) return;
      out.push({ kind: 'event', id: e.id, room: e.venue, title: e.title,
        date: e.date, time: e.time, endTime: e.endTime, status: 'event',
        bookedBy: '' });
    });
    return out.sort(function (a, b) {
      return (a.date + a.time + a.room) < (b.date + b.time + b.room) ? -1 : 1;
    });
  }
  /* ---- finance: budget vs actual / month close / annual pack / arrears ---- */
  function budgetVsActual(state, period) {
    /* period 'YYYY-MM' or 'YYYY' */
    period = period || todayStr().slice(0, 7);
    var inPeriod = function (d) { return String(d || '').slice(0, period.length) === period; };
    var income = 0, incomeByFund = {};
    (state.donations || []).forEach(function (d) {
      if (!inPeriod(d.date)) return;
      income += num(d.amount);
      incomeByFund[d.fund || '-'] = round2((incomeByFund[d.fund || '-'] || 0) + num(d.amount));
    });
    var claimExpense = 0, expenseByCategory = {};
    (state.claims || []).forEach(function (c) {
      if (!inPeriod(c.date) || c.status === 'rejected') return;
      if (['paid', 'completed', 'approved'].indexOf(c.status) < 0) return;
      claimExpense += num(c.amount);
      expenseByCategory[c.category || 'other'] =
        round2((expenseByCategory[c.category || 'other'] || 0) + num(c.amount));
    });
    var maintExpense = 0;
    (state.assetMaintenance || []).forEach(function (m) {
      if (!inPeriod(m.date)) return;
      maintExpense += num(m.cost);
    });
    var budgets = (state.settings && state.settings.budgets) || {};
    var budgetRows = Object.keys(budgets).sort().map(function (cat) {
      var budget = num(budgets[cat]);
      var actual = round2(expenseByCategory[cat] || 0);
      return { category: cat, budget: round2(budget), actual: actual,
        remaining: round2(budget - actual),
        pct: budget > 0 ? Math.round(actual / budget * 100) : 0,
        over: budget > 0 && actual > budget };
    });
    income = round2(income); claimExpense = round2(claimExpense);
    maintExpense = round2(maintExpense);
    return { period: period, income: income, incomeByFund: incomeByFund,
      claimExpense: claimExpense, maintenanceExpense: maintExpense,
      totalExpense: round2(claimExpense + maintExpense),
      net: round2(income - claimExpense - maintExpense),
      expenseByCategory: expenseByCategory, budgetRows: budgetRows };
  }
  function monthCloseChecklist(state, month) {
    month = month || todayStr().slice(0, 7);
    var donPending = (state.donations || []).filter(function (d) {
      return String(d.date).slice(0, 7) === month && d.status !== 'verified';
    }).length;
    var claimsOpen = (state.claims || []).filter(function (c) {
      return String(c.date).slice(0, 7) === month &&
        ['submitted', 'leaderApproved', 'financeChecked', 'approved'].indexOf(c.status) >= 0;
    }).length;
    var fs = feeSummary(state, month);
    var bk = backupStatus(state, todayStr());
    var items = [
      { key: 'donationsVerified', done: donPending === 0, count: donPending },
      { key: 'claimsSettled', done: claimsOpen === 0, count: claimsOpen },
      { key: 'feesCollected', done: fs.arrearsCount === 0, count: fs.arrearsCount },
      { key: 'backupFresh', done: !bk.overdue, count: bk.days == null ? -1 : bk.days }
    ];
    return { month: month, items: items,
      doneCount: items.filter(function (i) { return i.done; }).length,
      total: items.length };
  }
  function arrearsFollowups(state, month) {
    var fs = feeSummary(state, month);
    return fs.rows.filter(function (r) { return r.outstanding > 0; })
      .map(function (r) {
        var m = (state.members || []).find(function (x) { return x.id === r.charge.memberId; });
        return { memberId: r.charge.memberId || '', name: r.name,
          phone: m ? (m.phone || '') : '', month: fs.month,
          amount: r.amount, paid: r.paid, outstanding: r.outstanding,
          dueDate: r.charge.dueDate || '', overdue: !!r.overdue };
      }).sort(function (a, b) { return b.outstanding - a.outstanding; });
  }
  /* store-only ZIP writer (no compression) — annual pack, fully local */
  var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++)
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function makeZip(files) {
    /* files: [{name, content(string)}] -> Uint8Array (stored, UTF-8 names) */
    var chunks = [], central = [], offset = 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; }
    function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    (files || []).forEach(function (f) {
      var nameBytes = utf8Bytes(f.name);
      var data = utf8Bytes(String(f.content == null ? '' : f.content));
      var crc = crc32(data);
      var local = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0),
        u16(0), u16(0x21), u32(crc), u32(data.length), u32(data.length),
        u16(nameBytes.length), u16(0), nameBytes);
      chunks.push(local, data);
      central.push([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800),
        u16(0), u16(0), u16(0x21), u32(crc), u32(data.length),
        u32(data.length), u16(nameBytes.length), u16(0), u16(0), u16(0),
        u16(0), u32(0), u32(offset), nameBytes));
      offset += local.length + data.length;
    });
    var centralSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = [].concat(u32(0x06054b50), u16(0), u16(0),
      u16((files || []).length), u16((files || []).length),
      u32(centralSize), u32(offset), u16(0));
    var total = offset + centralSize + end.length;
    var out = new Uint8Array(total), pos = 0;
    chunks.concat(central, [end]).forEach(function (part) {
      out.set(part, pos); pos += part.length;
    });
    return out;
  }
  function annualPackFiles(state, year) {
    year = String(year || todayStr().slice(0, 4));
    var range = { from: year + '-01-01', to: year + '-12-31' };
    var fin = budgetVsActual(state, year);
    var don = donationSummary(state, { year: year });
    var files = [];
    var summary = [
      'GatherSteward annual pack / 年度彙總包 ' + year,
      'Org: ' + ((state.org && state.org.name) || ''),
      'Generated: ' + todayStr() + ' (local only, no upload)',
      'Income total: ' + fin.income,
      'Claims expense (approved/paid): ' + fin.claimExpense,
      'Asset maintenance expense: ' + fin.maintenanceExpense,
      'Net: ' + fin.net,
      'Donation records: ' + don.count + ' (verified ' + don.verifiedTotal +
        ' / pending ' + don.pendingTotal + ')',
      'Members: ' + (state.members || []).length,
      'Events in year: ' + (state.events || []).filter(function (e) {
        return String(e.date).slice(0, 4) === year; }).length,
      'Assets: ' + (state.assets || []).length,
      '',
      'Note: records only, not accounting/audit. Care records are NOT included.'
    ].join('\n');
    files.push({ name: year + '-summary.txt', content: summary });
    files.push({ name: year + '-income-by-fund.csv', content: '\uFEFF' + toCSV(
      [['fund', 'amount']].concat(Object.keys(fin.incomeByFund).sort().map(function (k) {
        return [k, fin.incomeByFund[k]]; }))) });
    files.push({ name: year + '-expense-by-category.csv', content: '\uFEFF' + toCSV(
      [['category', 'amount']].concat(Object.keys(fin.expenseByCategory).sort().map(function (k) {
        return [k, fin.expenseByCategory[k]]; }))) });
    files.push({ name: year + '-claims-accounting.csv', content: '\uFEFF' +
      toCSV(claimsAccountingRows(state, range, {})) });
    var rep = buildReport(state, 'summary', range, {});
    files.push({ name: year + '-summary-report.csv', content: '\uFEFF' +
      reportToCSV(rep, { title: 'Summary ' + year }) });
    return files;
  }
  /* ---- care follow-up (strict permission module 'care') ---- */
  function absenceFollowups(state, threshold) {
    threshold = Math.max(2, threshold || 3);
    var past = (state.events || []).filter(function (e) { return e.date <= todayStr(); })
      .sort(function (a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : 1; });
    var byMember = {};
    past.forEach(function (ev) {
      (state.registrations || []).forEach(function (r) {
        if (r.eventId !== ev.id || r.status !== 'confirmed' || !r.memberId) return;
        if (!byMember[r.memberId]) byMember[r.memberId] = [];
        byMember[r.memberId].push({ event: ev, checkin: r.checkin || '' });
      });
    });
    var out = [];
    Object.keys(byMember).forEach(function (mid) {
      var list = byMember[mid], streak = 0, lastAttended = '';
      for (var i = list.length - 1; i >= 0; i--) {
        var c = list[i].checkin;
        if (c === 'present' || c === 'late' || c === 'early') {
          lastAttended = list[i].event.date; break;
        }
        if (c === 'absent' || c === '') streak++;
      }
      if (streak >= threshold) {
        var m = (state.members || []).find(function (x) { return x.id === mid; });
        out.push({ memberId: mid, name: m ? m.name : mid,
          group: m ? (m.group || '') : '', streak: streak,
          lastAttended: lastAttended,
          lastEvent: list[list.length - 1].event.title,
          lastDate: list[list.length - 1].event.date });
      }
    });
    return out.sort(function (a, b) { return b.streak - a.streak; });
  }
  function upcomingBirthdays(state, days, today) {
    today = today || todayStr();
    days = days == null ? 7 : days;
    var out = [];
    (state.members || []).forEach(function (m) {
      var b = String(m.birthday || '');
      var mmdd = b.length >= 10 ? b.slice(5, 10) : (b.length === 5 ? b : '');
      if (!/^\d{2}-\d{2}$/.test(mmdd)) return;
      for (var d = 0; d <= days; d++) {
        if (addDays(today, d).slice(5) === mmdd) {
          out.push({ memberId: m.id, name: m.name, birthday: mmdd,
            date: addDays(today, d), inDays: d });
          break;
        }
      }
    });
    return out.sort(function (a, b) { return a.inDays - b.inDays; });
  }
  function addCareRecord(state, opts) {
    opts = opts || {};
    if (!opts.memberId && !opts.name) return { ok: false, error: 'member-required' };
    var rec = { id: uid('care'), memberId: opts.memberId || '',
      name: opts.name || '', date: opts.date || todayStr(),
      kind: opts.kind || 'visit', note: opts.note || '',
      by: opts.by || '', nextFollowUp: opts.nextFollowUp || '',
      createdAt: new Date().toISOString() };
    if (!state.careRecords) state.careRecords = [];
    state.careRecords.push(rec);
    return { ok: true, record: rec };
  }
  /* ---- privacy: retention / anonymise / member data export / deletion audit ---- */
  function logDeletion(state, actor, kind, id, label) {
    if (!state.deletionAudit) state.deletionAudit = [];
    state.deletionAudit.push({ id: uid('del'), at: new Date().toISOString(),
      actor: actor || '', kind: kind || '', refId: id || '',
      label: String(label || '').slice(0, 80) });
    if (state.deletionAudit.length > 500)
      state.deletionAudit = state.deletionAudit.slice(-500);
  }
  function retentionPreview(state, today) {
    today = today || todayStr();
    var years = (state.settings && state.settings.retentionYears) || {};
    function cutoff(y) {
      y = num(y); if (!y) return '';
      return (parseInt(today.slice(0, 4), 10) - y) + today.slice(4);
    }
    var cReg = cutoff(years.registrations), cCare = cutoff(years.careRecords),
      cLogin = cutoff(years.loginAudit);
    var eventDate = {};
    (state.events || []).forEach(function (e) { eventDate[e.id] = e.date; });
    return {
      cutoffs: { registrations: cReg, careRecords: cCare, loginAudit: cLogin },
      registrations: cReg ? (state.registrations || []).filter(function (r) {
        return (eventDate[r.eventId] || '') && eventDate[r.eventId] < cReg;
      }).length : 0,
      careRecords: cCare ? (state.careRecords || []).filter(function (r) {
        return r.date && r.date < cCare; }).length : 0,
      loginAudit: cLogin ? (state.loginAudit || []).filter(function (r) {
        return String(r.at || '').slice(0, 10) < cLogin; }).length : 0
    };
  }
  function applyRetention(state, mode, actor, today) {
    /* mode 'archive' removes old rows (counts logged); 'anonymize' keeps
       rows but strips names/notes. Always preview first in UI. */
    today = today || todayStr();
    var preview = retentionPreview(state, today);
    var eventDate = {};
    (state.events || []).forEach(function (e) { eventDate[e.id] = e.date; });
    if (mode === 'anonymize') {
      (state.registrations || []).forEach(function (r) {
        if (preview.cutoffs.registrations &&
            (eventDate[r.eventId] || '') < preview.cutoffs.registrations &&
            eventDate[r.eventId]) {
          r.name = ''; r.phone = ''; r.answers = ''; r.memberId = '';
        }
      });
      (state.careRecords || []).forEach(function (r) {
        if (preview.cutoffs.careRecords && r.date < preview.cutoffs.careRecords) {
          r.name = ''; r.note = ''; r.memberId = '';
        }
      });
    } else {
      if (preview.cutoffs.registrations)
        state.registrations = (state.registrations || []).filter(function (r) {
          return !(eventDate[r.eventId] &&
            eventDate[r.eventId] < preview.cutoffs.registrations);
        });
      if (preview.cutoffs.careRecords)
        state.careRecords = (state.careRecords || []).filter(function (r) {
          return !(r.date && r.date < preview.cutoffs.careRecords);
        });
      if (preview.cutoffs.loginAudit)
        state.loginAudit = (state.loginAudit || []).filter(function (r) {
          return String(r.at || '').slice(0, 10) >= preview.cutoffs.loginAudit;
        });
    }
    if (!state.archiveLog) state.archiveLog = [];
    state.archiveLog.push({ id: uid('arch'), at: new Date().toISOString(),
      mode: mode, actor: actor || '', counts: {
        registrations: preview.registrations,
        careRecords: preview.careRecords, loginAudit: preview.loginAudit } });
    logDeletion(state, actor, 'retention-' + mode, '',
      preview.registrations + '/' + preview.careRecords + '/' + preview.loginAudit);
    return { ok: true, preview: preview, mode: mode };
  }
  function memberDataExport(state, memberId) {
    var m = (state.members || []).find(function (x) { return x.id === memberId; });
    if (!m) return { ok: false, error: 'not-found' };
    var regs = (state.registrations || []).filter(function (r) {
      return r.memberId === memberId; });
    var dons = (state.donations || []).filter(function (d) {
      return d.memberId === memberId || (d.donor && d.donor === m.name); });
    var care = (state.careRecords || []).filter(function (r) {
      return r.memberId === memberId; });
    return { ok: true, exportedAt: new Date().toISOString(),
      note: 'Member data access export (PDPO direction; not legal advice). ' +
        'Care records included — handle as sensitive.',
      member: stripSecrets(JSON.parse(JSON.stringify(m))),
      registrations: regs, donations: dons, careRecords: care,
      counts: { registrations: regs.length, donations: dons.length,
        careRecords: care.length } };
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
      donationFunds: Object.keys(don.byFund).length,
      assets: (state.assets || []).length,
      assetsOnLoan: activeLoans(state).length,
      claimsPending: (state.claims || []).filter(function (c) {
        return ['submitted','leaderApproved','financeChecked','approved'].indexOf(c.status) >= 0;
      }).length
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
    fillTemplate: fillTemplate, COLLECTIONS: COLLECTIONS,
    qrEncode: qrEncode, utf8Bytes: utf8Bytes,
    ASSET_CATEGORIES: ASSET_CATEGORIES, ASSET_STATUSES: ASSET_STATUSES,
    assetCode: assetCode, nextAssetCode: nextAssetCode,
    assetById: assetById, assetByCode: assetByCode, assetLocation: assetLocation,
    logAsset: logAsset, activeLoans: activeLoans, loanedQty: loanedQty,
    assetAvailableQty: assetAvailableQty, borrowAsset: borrowAsset,
    returnAsset: returnAsset, overdueLoans: overdueLoans,
    addMaintenance: addMaintenance, completeMaintenance: completeMaintenance,
    borrowKit: borrowKit, reservationConflicts: reservationConflicts,
    addReservation: addReservation, assetDepreciation: assetDepreciation,
    lowStockAssets: lowStockAssets, adjustAssetQty: adjustAssetQty,
    batchUpdateAssets: batchUpdateAssets, assetAlerts: assetAlerts,
    assetHealth: assetHealth, startStocktake: startStocktake,
    markStocktake: markStocktake, stocktakeReport: stocktakeReport,
    finishStocktake: finishStocktake, assetsFromCSV: assetsFromCSV,
    assetSummary: assetSummary,
    CLAIM_CATEGORIES: CLAIM_CATEGORIES, CLAIM_FLOW: CLAIM_FLOW,
    claimNo: claimNo, nextClaimNo: nextClaimNo, claimById: claimById,
    logClaim: logClaim, duplicateClaimWarnings: duplicateClaimWarnings,
    budgetStatus: budgetStatus, advanceSettlement: advanceSettlement,
    transitionClaim: transitionClaim, claimsSummary: claimsSummary,
    claimsAccountingRows: claimsAccountingRows,
    PERM_MODULES: PERM_MODULES, PERM_ACTIONS: PERM_ACTIONS,
    ROLE_TEMPLATES: ROLE_TEMPLATES, rolePermissions: rolePermissions,
    userCan: userCan, makeUser: makeUser, verifyUserPin: verifyUserPin,
    logLogin: logLogin, backupFileName: backupFileName,
    recordBackup: recordBackup,
    popupKey: popupKey, inQuietHours: inQuietHours,
    filterPopups: filterPopups, collectPopups: collectPopups,
    ORG_TYPES: ORG_TYPES, venueConflicts: venueConflicts, feeSummary: feeSummary,
    compareVersion: compareVersion, shouldShowUpdate: shouldShowUpdate,
    roomConflicts: roomConflicts, addRoomBooking: addRoomBooking,
    respondRoomBooking: respondRoomBooking,
    roomCalendarEntries: roomCalendarEntries,
    budgetVsActual: budgetVsActual, monthCloseChecklist: monthCloseChecklist,
    arrearsFollowups: arrearsFollowups, crc32: crc32, makeZip: makeZip,
    annualPackFiles: annualPackFiles,
    absenceFollowups: absenceFollowups, upcomingBirthdays: upcomingBirthdays,
    addCareRecord: addCareRecord, logDeletion: logDeletion,
    retentionPreview: retentionPreview, applyRetention: applyRetention,
    memberDataExport: memberDataExport
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.GSCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
