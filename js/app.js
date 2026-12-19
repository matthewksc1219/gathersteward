/* 聚好管家 GatherSteward — app */
(function () {
'use strict';
var C = window.GSCore, I = window.GSI18n;
var LS_KEY = 'gathersteward-state-v1';
var LS_AGENTS = 'gathersteward-agents-v1';
var SS_AGENTS = 'gathersteward-agents-session';

var state = load() || C.emptyState();
var view = 'today';
var checkinEventId = '';
var memberQuery = '', memberGroup = '';
var reportType = 'summary', reportPreset = 'month';
var reportFrom = '', reportTo = '';
var reportDonorDetail = false, reportContacts = false;
var unlocked =!state.settings.pinHash;
var undoSnapshot = null;
var idleTimer = null;

function load() {
try {
var raw = localStorage.getItem(LS_KEY);
if (!raw) return null;
var v = C.validateImport(JSON.parse(raw));
if (!v.ok) return null;
var s = v.state;
var saved = JSON.parse(raw);
if (saved.settings && saved.settings.pinHash) s.settings.pinHash = saved.settings.pinHash;
return s;
} catch (e) { return null;}
}
function save() {
try { localStorage.setItem(LS_KEY, JSON.stringify(state));} catch (e) { /* quota */}
}
function lang() { return state.settings.lang || 'zh-Hant';}
var ORG_TERMS = {
  tutoring: {
    'zh-Hant': { navMembers: '學生名冊', navEvents: '課程班別', navVolunteers: '導師排班',
      navDonations: '學費收費', addMember: '新增學生', addEvent: '新增班別',
      memberCode: '學生編號', donor: '繳費者', fund: '課程／類別',
      checkinTitle: '學生出席', roleAdmin: '中心主任', roleVolunteerLead: '導師',
      appSub: '補習中心管理', tagline: '學生、課程、點名、學費、資產、報銷，一個程式搞掂' },
    'zh-Hans': { navMembers: '学生名册', navEvents: '课程班别', navVolunteers: '导师排班',
      navDonations: '学费收费', addMember: '新增学生', addEvent: '新增班别',
      memberCode: '学生编号', donor: '缴费者', fund: '课程／类别',
      checkinTitle: '学生出席', roleAdmin: '中心主任', roleVolunteerLead: '导师',
      appSub: '补习中心管理', tagline: '学生、课程、点名、学费、资产、报销，一个程式搞定' },
    'en': { navMembers: 'Students', navEvents: 'Classes', navVolunteers: 'Tutor roster',
      navDonations: 'Tuition fees', addMember: 'Add student', addEvent: 'Add class',
      memberCode: 'Student code', donor: 'Payer', fund: 'Course / category',
      checkinTitle: 'Student attendance', roleAdmin: 'Centre director',
      roleVolunteerLead: 'Tutor', appSub: 'Tutoring centre manager',
      tagline: 'Students, classes, attendance, fees, assets and claims in one app' }
  },
  activity: {
    'zh-Hant': { navMembers: '參加者名冊', navVolunteers: '導師／義工排班',
      navDonations: '活動收費', addMember: '新增參加者', donor: '繳費者',
      appSub: '活動中心管理', tagline: '活動報名、點名、場地器材、收費、報銷，一個程式搞掂' },
    'zh-Hans': { navMembers: '参加者名册', navVolunteers: '导师／义工排班',
      navDonations: '活动收费', addMember: '新增参加者', donor: '缴费者',
      appSub: '活动中心管理', tagline: '活动报名、点名、场地器材、收费、报销，一个程式搞定' },
    'en': { navMembers: 'Participants', navVolunteers: 'Instructor / volunteer roster',
      navDonations: 'Activity fees', addMember: 'Add participant', donor: 'Payer',
      appSub: 'Activity centre manager',
      tagline: 'Registration, check-in, venues, equipment, fees and claims in one app' }
  },
  ngo: {
    'zh-Hant': { appSub: '社區機構管理' },
    'zh-Hans': { appSub: '社区机构管理' },
    'en': { appSub: 'Community organisation manager' }
  }
};
function orgType() { return state.settings.orgType || 'church'; }
function t(k) {
  var terms = ORG_TERMS[orgType()];
  if (terms && terms[lang()] && terms[lang()][k]) return terms[lang()][k];
  return I.t(lang(), k);
}
function esc(s) { return C.escapeHtml(s);}
function mode() { return state.settings.mode || 'general';}
function isAdv() { return mode() === 'advanced';}
function $(sel, root) { return (root || document).querySelector(sel);}
function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel));}

function toast(msg, withUndo) {
var el = $('#toast');
el.innerHTML = esc(msg) + (withUndo
? ' <button class="btn btn-sm" id="undoBtn" type="button">' + esc(t('undo')) + '</button>': '');
el.hidden = false;
if (withUndo) $('#undoBtn').onclick = function () {
if (undoSnapshot) { state = undoSnapshot; undoSnapshot = null; save(); render();}
el.hidden = true;
};
clearTimeout(el._timer);
el._timer = setTimeout(function () { el.hidden = true;}, withUndo? 8000: 3200);
}
function snapshot() { undoSnapshot = JSON.parse(JSON.stringify(state));}
function download(name, content, type) {
var blob = new Blob([content], { type: type || 'text/plain;charset=utf-8'});
var a = document.createElement('a');
a.href = URL.createObjectURL(blob); a.download = name;
document.body.appendChild(a); a.click();
setTimeout(function () { URL.revokeObjectURL(a.href); a.remove();}, 500);
}
function copyText(text) {
function done() { toast(t('copied'));}
if (navigator.clipboard && navigator.clipboard.writeText) {
navigator.clipboard.writeText(text).then(done, function () { fallback();});
} else fallback();
function fallback() {
var ta = document.createElement('textarea');
ta.value = text; document.body.appendChild(ta); ta.select();
try { document.execCommand('copy'); done();} catch (e) { toast(t('error'));}
ta.remove();
}
}
function memberById(id) { return state.members.find(function (m) { return m.id === id;});}
function eventById(id) { return state.events.find(function (e) { return e.id === id;});}
function groups() {
return Array.from(new Set(state.members.map(function (m) { return m.group;}).filter(Boolean))).sort();
}
function sortedEvents() {
return state.events.slice().sort(function (a, b) {
return (a.date + a.time) < (b.date + b.time)? -1: 1;
});
}

/* ---------- modal ---------- */
function openModal(title, bodyHtml, onSubmit) {
var root = $('#modalRoot');
root.innerHTML = '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="' +
esc(title) + '"><h2>' + esc(title) + '</h2><form id="modalForm">' + bodyHtml +
'<div class="row" style="margin-top:1.2rem">' +
'<button class="btn btn-primary btn-big" type="submit">' + esc(t('save')) + '</button>' +
'<button class="btn btn-big" type="button" id="modalCancel">' + esc(t('cancel')) + '</button>' +
'</div></form></div></div>';
var form = $('#modalForm');
$('#modalCancel').onclick = closeModal;
$('.modal-backdrop').addEventListener('click', function (e) {
if (e.target.classList.contains('modal-backdrop')) closeModal();
});
form.addEventListener('submit', function (e) {
e.preventDefault();
var data = {};
$all('[name]', form).forEach(function (el) {
data[el.name] = el.type === 'checkbox'? el.checked: el.value.trim();
});
if (onSubmit(data, form)!== false) closeModal();
});
var first = $('input,select,textarea', form);
if (first) first.focus();
form.addEventListener('keydown', function (e) {
if (e.key === 'Escape') { closeModal(); return; }
if (e.key !== 'Tab') return;
var focusables = $all('input,select,textarea,button,a[href]', form)
.filter(function (el) { return !el.disabled && el.offsetParent !== null; });
if (!focusables.length) return;
var firstEl = focusables[0], lastEl = focusables[focusables.length - 1];
if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
});
return form;
}
function closeModal() { $('#modalRoot').innerHTML = '';}
function field(label, name, value, attrs) {
return '<label class="field"><span>' + esc(label) + '</span><input name="' + name +
'" value="' + esc(value == null? '': value) + '" ' + (attrs || '') + '></label>';
}
function areaField(label, name, value, attrs) {
return '<label class="field"><span>' + esc(label) + '</span><textarea name="' + name +
'" ' + (attrs || '') + '>' + esc(value == null? '': value) + '</textarea></label>';
}
function selectField(label, name, options, value) {
return '<label class="field"><span>' + esc(label) + '</span><select name="' + name + '">' +
options.map(function (o) {
return '<option value="' + esc(o.value) + '"' +
(String(o.value) === String(value)? ' selected': '') + '>' + esc(o.label) + '</option>';
}).join('') + '</select></label>';
}
function checkField(label, name, checked) {
return '<label class="check-field"><input type="checkbox" name="' + name + '"' +
(checked? ' checked': '') + '> ' + esc(label) + '</label>';
}
function confirmAction(msg, fn, okLabel) {
var form = openModal(msg, '', function () { fn();});
if (okLabel) { var b = $('button[type="submit"]', form); if (b) b.textContent = okLabel; }
}

/* ---------- chrome ---------- */
var NAV = [
{ id: 'today', key: 'navToday', adv: false},
{ id: 'events', key: 'navEvents', adv: false},
{ id: 'checkin', key: 'navCheckin', adv: false},
{ id: 'volunteers', key: 'navVolunteers', adv: false},
{ id: 'notices', key: 'navNotices', adv: false},
{ id: 'assets', key: 'navAssets', adv: false},
{ id: 'claims', key: 'navClaims', adv: false},
{ id: 'members', key: 'navMembers', adv: true},
{ id: 'donations', key: 'navDonations', adv: true},
{ id: 'reports', key: 'navReports', adv: true},
{ id: 'ai', key: 'navAI', adv: true},
{ id: 'rooms', key: 'navRooms', adv: false},
{ id: 'care', key: 'navCare', adv: true},
{ id: 'learn', key: 'navLearn', adv: false},
{ id: 'settings', key: 'navSettings', adv: false}
];
function renderChrome() {
document.documentElement.lang = lang();
document.body.classList.toggle('contrast',!!state.settings.contrast);
document.body.classList.toggle('reduced-motion',!!state.settings.reducedMotion);
document.documentElement.style.setProperty('--font-scale', state.settings.fontScale || 1);
$('#brandName').textContent = t('appName') +
(state.org.name? ' · ' + state.org.name: '');
$('#brandSub').textContent = t('appSub');
$('#langSel').value = lang();
$('#modeBtn').textContent = (isAdv()? t('advancedMode'): t('generalMode')) + ' ⇄';
$('#modeBtn').setAttribute('aria-label', t('switchMode'));
$('#lockBtn').hidden =!state.settings.pinHash;
$('#footerNote').textContent = t('privacyNote') + ' ' + t('offlineNote') +
' GatherSteward v' + C.VERSION;
var NAV_MODULE = { events: 'events', checkin: 'checkin', members: 'members',
donations: 'donations', claims: 'claims', assets: 'assets', notices: 'notices',
reports: 'reports', settings: 'settings', volunteers: 'events', ai: 'settings',
rooms: 'rooms', care: 'care', learn: null };
var nav = NAV.filter(function (n) {
return (isAdv() ||!n.adv) && (!NAV_MODULE[n.id] || can(NAV_MODULE[n.id], 'view'));
});
if (view !== 'kiosk' && !nav.some(function (n) { return n.id === view;})) view = 'today';
$('#mainNav').innerHTML = nav.map(function (n) {
return '<button type="button" class="nav-btn" data-view="' + n.id + '"' +
(view === n.id? ' aria-current="page"': '') + '>' + esc(t(n.key)) + '</button>';
}).join('');
$all('#mainNav .nav-btn').forEach(function (b) {
b.onclick = function () { view = b.dataset.view; render();};
});
}

/* ---------- views ---------- */
function eventMeta(ev) {
var conf = C.confirmedCount(state, ev.id);
var cap = ev.capacity > 0
? conf + '/' + ev.capacity + ' ' + t('people') +
(conf >= ev.capacity? ' · ' + t('full'): ' · ' + t('spotsLeft') + ' ' + (ev.capacity - conf))
: conf + ' ' + t('people');
return ev.date + ' ' + (ev.time || '') + (ev.venue? ' · ' + ev.venue: '') + ' · ' + cap;
}
function viewToday() {
var today = C.todayStr();
var upcoming = sortedEvents().filter(function (e) { return e.date >= today;});
var todayEvents = upcoming.filter(function (e) { return e.date === today;});
var waitlist = state.registrations.filter(function (r) { return r.status === 'waitlist';}).length;
var gaps = C.shiftVacancies(state, today);
var hideAmt =!isAdv() && state.settings.hideAmounts;
var recent = C.donationSummary(state, { from: C.addDays(today, -30), to: today});
var html = '<h1>' + esc(t('todayTitle')) + '</h1><p class="lead">' + esc(t('tagline')) + '</p>';
if (!state.events.length &&!state.members.length) {
html += '<div class="notice-box"><strong>' + esc(t('firstRun')) + '</strong>' +
'<div class="row" style="margin-top:.8rem">' +
'<button class="btn btn-accent btn-big" id="demoBtn" type="button">' + esc(t('loadDemo')) + '</button>' +
'<button class="btn btn-big" id="firstEventBtn" type="button">' + esc(t('addEvent')) + '</button></div></div>';
}
var bk = C.backupStatus(state, today);
if (bk.overdue) {
html += '<div class="notice-box warn-box" role="alert"><strong>⚠ ' + esc(t('backupOverdue')) +
'</strong> <span>' + esc(t('lastBackup')) + '：' +
esc(bk.never? t('neverBackedUp'): bk.lastBackupAt.slice(0, 10) + '（' + bk.daysSince + ' ' + t('daysAgo') + '）') +
'</span> <button class="btn btn-sm btn-primary" id="backupNowBtn" type="button">' +
esc(t('backupNow')) + '</button></div>';
}
var pendSwaps = (state.swapRequests || []).filter(function (w) { return w.status === 'pending';}).length;
if (pendSwaps) {
html += '<div class="notice-box"><strong>' + esc(t('pendingSwaps')) + '：' + pendSwaps +
'</strong> <button class="btn btn-sm" data-goto="volunteers" type="button">' + esc(t('viewAll')) + '</button></div>';
}
var assetAlertCount = 0, claimsPendingCount = 0;
try {
var aa = C.assetAlerts(state, today);
assetAlertCount = aa.overdue.length + aa.maintenanceOpen.length +
aa.warrantyExpired.length + aa.lowStock.length;
claimsPendingCount = C.claimsSummary(state,
{ from: '0000-01-01', to: '9999-12-31' }).pendingApproval +
C.claimsSummary(state, { from: '0000-01-01', to: '9999-12-31' }).pendingPayment;
} catch (e) { /* ignore */ }
if (assetAlertCount && can('assets', 'view')) {
html += '<div class="notice-box warn-box"><strong>⚠ ' + esc(t('todayAssetAlerts')) +
'：' + assetAlertCount + '</strong> <button class="btn btn-sm" data-goto="assets" type="button">' +
esc(t('viewAll')) + '</button></div>';
}
if (claimsPendingCount && can('claims', 'view')) {
html += '<div class="notice-box"><strong>' + esc(t('todayClaimsPending')) + '：' +
claimsPendingCount + '</strong> <button class="btn btn-sm" data-goto="claims" type="button">' +
esc(t('viewAll')) + '</button></div>';
}
html += '<div class="grid grid-3">' +
statCard(t('upcomingEvents'), upcoming.length, 'events') +
statCard(t('pendingRegs') + '（' + t('waitlist') + '）', waitlist, 'events') +
statCard(t('volunteerGaps'), gaps.length, 'volunteers') +
'</div>';
html += '<h2>' + esc(t('navToday')) + '</h2><div class="card">';
if (!todayEvents.length) html += '<p>' + esc(t('noEventsToday')) + '</p>';
html += todayEvents.map(eventRow).join('') + '</div>';
html += '<h2>' + esc(t('upcomingEvents')) + '</h2><div class="card">' +
(upcoming.slice(0, 5).map(eventRow).join('') || '<p>' + esc(t('noData')) + '</p>') +
'<div class="row" style="margin-top:1rem"><button class="btn" data-goto="events" type="button">' +
esc(t('viewAll')) + '</button>' +
'<button class="btn btn-primary" id="quickEvent" type="button">＋ ' + esc(t('addEvent')) + '</button></div></div>';
if (gaps.length) {
html += '<h2>' + esc(t('volunteerGaps')) + '</h2><div class="card">' +
gaps.slice(0, 5).map(function (g) {
return '<div class="list-item"><div><div class="item-title">' + esc(g.shift.title) +
' · ' + esc(g.shift.role) + '</div><div class="item-meta">' + esc(g.shift.date) + ' ' +
esc(g.shift.time) + '</div></div><span class="badge badge-warn">' + esc(t('vacancy')) +
' ' + g.missing + '</span></div>';
}).join('') + '</div>';
}
html += '<h2>' + esc(t('recentDonations')) + '</h2><div class="card">' +
(hideAmt
? '<p>' + esc(t('amountsHidden')) + ' · ' + recent.count + ' ' + esc(t('count')) + '</p>'
: '<div class="big-number">' + esc(C.fmtMoney(recent.total, state.org.currency)) + '</div>' +
'<p class="item-meta">' + recent.count + ' ' + esc(t('count')) + ' · ' +
esc(t('donationDisclaimer')) + '</p>') + '</div>';
return html;
}
function statCard(label, value, goto) {
return '<button type="button" class="card" data-goto="' + goto +
'" style="text-align:left;cursor:pointer;font:inherit;color:inherit">' +
'<div class="card-label">' + esc(label) + '</div><div class="big-number">' + value + '</div></button>';
}
function eventRow(ev) {
return '<div class="list-item"><div><div class="item-title">' + esc(ev.title) +
'</div><div class="item-meta">' + esc(eventMeta(ev)) + '</div></div>' +
'<div class="row"><button class="btn btn-sm" data-reg="' + ev.id + '" type="button">' +
esc(t('register')) + '</button><button class="btn btn-sm" data-checkin="' + ev.id +
'" type="button">' + esc(t('navCheckin')) + '</button></div></div>';
}

function viewEvents() {
var evs = sortedEvents().slice().reverse();
var html = '<h1>' + esc(t('navEvents')) + '</h1><div class="row" style="margin-bottom:1.1rem">' +
'<button class="btn btn-primary btn-big" id="addEventBtn" type="button">＋ ' + esc(t('addEvent')) + '</button></div>';
if (!evs.length) html += '<div class="card"><p>' + esc(t('noData')) + '</p></div>';
html += evs.map(function (ev) {
var regs = state.registrations.filter(function (r) {
return r.eventId === ev.id && r.status!== 'cancelled';
});
var regList = regs.map(function (r) {
return '<div class="list-item"><div><span class="item-title">' + esc(r.name) + '</span> ' +
'<span class="badge' + (r.status === 'waitlist'? ' badge-warn': ' badge-ok') + '">' +
esc(t(r.status)) + '</span><div class="item-meta">' + esc(r.phone) +
(r.answers? ' · ' + esc(r.answers): '') + '</div></div>' +
'<button class="btn btn-sm btn-danger" data-cancelreg="' + r.id + '" type="button">' +
esc(t('cancelReg')) + '</button></div>';
}).join('');
return '<section class="card"><div class="row-between"><div><div class="item-title">' +
esc(ev.title) + '</div><div class="item-meta">' + esc(eventMeta(ev)) + '</div>' +
(ev.desc? '<p>' + esc(ev.desc) + '</p>': '') + '</div>' +
'<div class="row"><button class="btn btn-primary" data-reg="' + ev.id + '" type="button">' +
esc(t('register')) + '</button>' +
'<button class="btn" data-editevent="' + ev.id + '" type="button">' + esc(t('edit')) + '</button>' +
(isAdv()? '<button class="btn" data-dupevent="' + ev.id + '" type="button">' + esc(t('duplicate')) + '</button>' +
'<button class="btn btn-danger" data-delevent="' + ev.id + '" type="button">' + esc(t('delete')) + '</button>': '') +
'</div></div><details style="margin-top:.8rem"><summary>' + esc(t('registrations')) +
'（' + regs.length + '）</summary>' + (regList || '<p>' + esc(t('noData')) + '</p>') +
'</details></section>';
}).join('');
return html;
}

function eventForm(ev) {
ev = ev || { title: '', date: C.todayStr(), time: '10:00', endTime: '11:30', venue: '',
capacity: 0, desc: '', fields: '', recurrence: 'none'};
return '<div class="form-grid">' +
field(t('eventTitle') + ' *', 'title', ev.title, 'required') +
field(t('date') + ' *', 'date', ev.date, 'type="date" required') +
field(t('startTime'), 'time', ev.time, 'type="time"') +
field(t('endTime'), 'endTime', ev.endTime, 'type="time"') +
field(t('venue'), 'venue', ev.venue) +
field(t('capacity'), 'capacity', ev.capacity, 'type="number" min="0"') +
selectField(t('recurrence'), 'recurrence', [
{ value: 'none', label: t('recurNone')}, { value: 'weekly', label: t('recurWeekly')},
{ value: 'biweekly', label: t('recurBiweekly')}, { value: 'monthly', label: t('recurMonthly')}
], ev.recurrence || 'none') +
field(t('recurCount'), 'recurCount', 4, 'type="number" min="1" max="52"') +
'</div>' + areaField(t('description'), 'desc', ev.desc) +
areaField(t('regFields'), 'fields', ev.fields);
}
function openEventForm(ev) {
openModal(ev? t('editEvent'): t('addEvent'), eventForm(ev), function (d) {
if (!d.title ||!d.date) { toast(t('required')); return false;}
var data = { title: d.title, date: d.date, time: d.time, endTime: d.endTime,
venue: d.venue, capacity: Math.max(0, parseInt(d.capacity, 10) || 0),
desc: d.desc, fields: d.fields, recurrence: d.recurrence};
if (ev) { Object.assign(ev, data);}
else {
data.id = C.uid('ev');
var list = C.expandRecurrence(data, data.recurrence === 'none'? 1: (parseInt(d.recurCount, 10) || 1));
var venueClash = list.some(function (e) {
return C.venueConflicts(state, e).length > 0;});
list.forEach(function (e) { state.events.push(e);});
if (venueClash) setTimeout(function () { toast('⚠ ' + t('venueConflict')); }, 50);
}
save(); render(); toast(t('saved'));
});
}
function openRegisterForm(ev) {
var memberOpts = [{ value: '', label: '—'}].concat(state.members.map(function (m) {
return { value: m.id, label: m.name + '（' + m.code + '）'};
}));
var questions = String(ev.fields || '').split('\n').map(function (s) { return s.trim();}).filter(Boolean);
openModal(t('register') + ' · ' + ev.title,
selectField(t('navMembers'), 'memberId', memberOpts, '') +
field(t('name') + ' *', 'name', '', 'required') +
field(t('phone'), 'phone', '', 'type="tel"') +
questions.map(function (q, i) { return field(q, 'q' + i, '');}).join(''),
function (d) {
var member = d.memberId? memberById(d.memberId): null;
var name = d.name || (member && member.name) || '';
if (!name) { toast(t('required')); return false;}
var answers = questions.map(function (q, i) {
return d['q' + i]? q + ': ' + d['q' + i]: '';
}).filter(Boolean).join('；');
var res = C.register(state, ev.id, {
memberId: d.memberId, name: name,
phone: d.phone || (member && member.phone) || '', answers: answers
});
if (!res.ok) { toast(t('duplicateReg')); return false;}
save(); render();
toast(res.waitlisted? t('waitlist'): t('confirmed'));
});
var sel = $('select[name="memberId"]');
if (sel) sel.onchange = function () {
var m = memberById(sel.value);
if (m) { $('input[name="name"]').value = m.name; $('input[name="phone"]').value = m.phone || '';}
};
}

function viewCheckin() {
var evs = sortedEvents();
if (!checkinEventId ||!eventById(checkinEventId)) {
var today = C.todayStr();
var pick = evs.find(function (e) { return e.date >= today;}) || evs[evs.length - 1];
checkinEventId = pick? pick.id: '';
}
var html = '<h1>' + esc(t('checkinTitle')) + '</h1>';
html += '<div class="card"><label class="field"><span>' + esc(t('selectEvent')) +
'</span><select id="checkinEventSel">' + evs.map(function (e) {
return '<option value="' + e.id + '"' + (e.id === checkinEventId? ' selected': '') + '>' +
esc(e.date + ' ' + e.title) + '</option>';
}).join('') + '</select></label>' +
'<div class="row"><input id="codeInput" placeholder="' + esc(t('codeCheckin')) +
'" style="flex:1;min-width:200px" aria-label="' + esc(t('codeCheckin')) + '">' +
'<button class="btn btn-primary btn-big" id="codeBtn" type="button">' + esc(t('present')) + '</button>' +
'<button class="btn btn-accent btn-big" id="scanBtn" type="button">📷 ' + esc(t('scanCode')) + '</button>' +
'<button class="btn" id="printSheetBtn" type="button">' + esc(t('printSheet')) + '</button>' +
'<button class="btn btn-accent" id="kioskStartBtn" type="button">🖥 ' + esc(t('kioskStart')) + '</button></div>' +
"<p class=\"item-meta\">" + esc(t('qrNote')) + ' ' + esc(t('scanLimitNote')) + '</p></div>';
var ev = eventById(checkinEventId);
if (!ev) return html + '<div class="card"><p>' + esc(t('noData')) + '</p></div>';
var stats = C.attendanceStats(state, ev.id);
html += '<div class="grid grid-3">' +
statCard(t('confirmed'), stats.confirmed, 'checkin') +
statCard(t('attended'), stats.attended, 'checkin') +
statCard(t('attendanceRate'), stats.rate + '%', 'checkin') + '</div>';
var regs = state.registrations.filter(function (r) {
return r.eventId === ev.id && r.status === 'confirmed';
});
html += '<div class="card">' + (regs.map(function (r) {
var m = r.memberId? memberById(r.memberId): null;
return '<div class="list-item"><div><span class="item-title">' + esc(r.name) + '</span>' +
(m? ' <span class="badge">' + esc(m.code) + '</span>': '') +
(m && m.isChild? ' <span class="badge badge-warn">' + esc(t('isChild')) + '</span>': '') +
'<div class="item-meta">' + esc(r.checkin? t(r.checkin): t('notMarked')) +
(m && m.childNote? ' · ' + esc(m.childNote): '') + '</div></div>' +
'<div class="row">' + ['present', 'late', 'early', 'absent'].map(function (s) {
return '<button class="btn btn-sm" data-mark="' + r.id + ':' + s + '" aria-pressed="' +
(r.checkin === s) + '" type="button">' + esc(t(s)) + '</button>';
}).join('') + '</div></div>';
}).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
var pickups = C.pickupList(state, ev.id);
if (pickups.length) {
var unverified = pickups.filter(function (x) { return x.checkedIn && x.pickupStatus!== 'verified';}).length;
html += '<div class="card"><h2 style="margin-top:0">' + esc(t('pickupTitle')) +
(unverified? ' <span class="badge badge-warn">' + esc(t('pickupUnverified')) + ' ' + unverified + '</span>': '') +
'</h2><div class="notice-box">' + esc(t('pickupNote')) + '</div>' +
pickups.map(function (x) {
return '<div class="list-item"><div><span class="item-title">' + esc(x.name) + '</span> ' +
'<span class="badge">' + esc(x.code) + '</span> ' +
(x.pickupStatus === 'verified'
? '<span class="badge badge-ok">✓ ' + esc(t('pickupVerified')) + ' · ' + esc(x.pickupBy) + '</span>'
: '<span class="badge badge-warn">' + esc(t('pickupUnverified')) + '</span>') +
'<div class="item-meta">' + esc(t('pickupPersons')) + '：' +
esc(x.pickupPersons || x.childNote || '—') +
(x.emergency? ' · ' + esc(t('emergency')) + '：' + esc(x.emergency): '') +
(x.warning? '<br>⚠ ' + esc(t('pickupWarn')): '') + '</div></div>' +
'<div class="row">' + (x.pickupStatus === 'verified'
? '<button class="btn btn-sm" data-clearpickup="' + x.regId + '" type="button">' + esc(t('pickupClear')) + '</button>'
: '<button class="btn btn-sm btn-primary" data-verifypickup="' + x.regId + '" type="button">' + esc(t('pickupVerify')) + '</button>') +
'</div></div>';
}).join('') +
'<div class="row" style="margin-top:1rem"><button class="btn" id="printPickupBtn" type="button">' +
esc(t('printPickup')) + '</button></div></div>';
}
html += '<div class="card"><h2 style="margin-top:0">' + esc(t('walkIn')) + '</h2>' +
'<div class="row"><input id="walkInName" placeholder="' + esc(t('name')) +
'" style="flex:1;min-width:180px" aria-label="' + esc(t('name')) + '">' +
'<input id="walkInPhone" placeholder="' + esc(t('phone')) +
'" style="flex:1;min-width:160px" aria-label="' + esc(t('phone')) + '">' +
'<button class="btn btn-accent btn-big" id="walkInBtn" type="button">' + esc(t('addWalkIn')) +
'</button></div></div>';
return html;
}

function viewMembers() {
var list = state.members.filter(function (m) {
if (memberGroup && m.group!== memberGroup) return false;
if (!memberQuery) return true;
var q = memberQuery.toLowerCase();
return [m.name, m.phone, m.email, m.code, m.group].join(' ').toLowerCase().indexOf(q) >= 0;
});
var html = '<h1>' + esc(t('navMembers')) + '（' + state.members.length + '）</h1>' +
'<div class="card"><div class="row">' +
'<input id="memberSearch" placeholder="' + esc(t('searchPlaceholder')) + '" value="' +
esc(memberQuery) + '" style="flex:2;min-width:200px" aria-label="' + esc(t('search')) + '">' +
'<select id="memberGroupSel" style="flex:1;min-width:150px" aria-label="' + esc(t('group')) + '">' +
'<option value="">' + esc(t('allGroups')) + '</option>' +
groups().map(function (g) {
return '<option' + (g === memberGroup? ' selected': '') + '>' + esc(g) + '</option>';
}).join('') + '</select>' +
'<button class="btn btn-primary" id="addMemberBtn" type="button">＋ ' + esc(t('addMember')) + '</button>' +
'<button class="btn" id="exportMembersBtn" type="button">' + esc(t('exportCSV')) + '</button>' +
'<label class="btn" style="display:inline-flex;align-items:center">' + esc(t('importCSV')) +
'<input type="file" id="importMembersFile" accept=".csv,text/csv" hidden></label></div>' +
'<p class="item-meta">' + esc(t('importHint')) + '</p></div>';
html += '<div class="card">' + (list.length > 200 ? '<p class="item-meta">' + esc(t('showingFirst')) + ' 200/' + list.length + ' — ' + esc(t('searchRefine')) + '</p>' : '') + (list.slice(0, 200).map(function (m) {
return '<div class="list-item"><div><span class="item-title">' + esc(m.name) + '</span> ' +
'<span class="badge">' + esc(m.code) + '</span>' +
(m.group? ' <span class="badge">' + esc(m.group) + '</span>': '') +
(m.family? ' <span class="badge">' + esc(t('family')) + '：' + esc(m.family) + '</span>': '') +
(m.isChild? ' <span class="badge badge-warn">' + esc(t('isChild')) + '</span>': '') +
'<div class="item-meta">' + esc([m.phone, m.email].filter(Boolean).join(' · ')) +
(m.consent? '': ' · ⚠ ' + esc(t('consent'))) + '</div></div>' +
'<div class="row"><button class="btn btn-sm" data-barcode="' + m.id + '" type="button">' +
esc(t('showQR')) + '</button><button class="btn btn-sm" data-editmember="' + m.id + '" type="button">' +
esc(t('edit')) + '</button><button class="btn btn-sm btn-danger" data-delmember="' + m.id +
'" type="button">' + esc(t('delete')) + '</button></div></div>';
}).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
return html;
}
function openMemberForm(m) {
m = m || { name: '', phone: '', email: '', group: '', tags: [], consent: false,
emergency: '', childNote: '', isChild: false, note: ''};
openModal(m.id? t('edit'): t('addMember'),
'<div class="form-grid">' + field(t('name') + ' *', 'name', m.name, 'required') +
field(t('phone'), 'phone', m.phone, 'type="tel"') +
field(t('email'), 'email', m.email, 'type="email"') +
field(t('group'), 'group', m.group) +
field(t('family'), 'family', m.family || '') +
field(t('tags'), 'tags', (m.tags || []).join(';')) +
field(t('emergency'), 'emergency', m.emergency) + '</div>' +
field(t('monthlyFee'), 'monthlyFee', m.monthlyFee || '', 'type="number" min="0" step="0.01"') +
field(t('birthday'), 'birthday', m.birthday || '', 'placeholder="MM-DD"') +
field(t('pickupPersons'), 'pickupPersons', m.pickupPersons || '') +
field(t('pickupCode'), 'pickupCode', m.pickupCode || '') +
checkField(t('consent'), 'consent', m.consent) +
checkField(t('isChild'), 'isChild', m.isChild) +
areaField(t('childNote'), 'childNote', m.childNote) +
areaField(t('note'), 'note', m.note),
function (d) {
if (!d.name) { toast(t('required')); return false;}
var data = { name: d.name, phone: d.phone, email: d.email, group: d.group,
family: d.family, monthlyFee: C.round2(C.num(d.monthlyFee)), birthday: d.birthday,
pickupPersons: d.pickupPersons, pickupCode: d.pickupCode,
tags: d.tags.split(/[;；]/).map(function (s) { return s.trim();}).filter(Boolean),
consent: d.consent, emergency: d.emergency, childNote: d.childNote,
isChild: d.isChild, note: d.note};
if (m.id) Object.assign(m, data);
else {
state.seq.member = (state.seq.member || 0) + 1;
data.id = C.uid('mem'); data.code = C.memberCode(state.seq.member);
data.createdAt = new Date().toISOString();
state.members.push(data);
}
save(); render(); toast(t('saved'));
});
}

function viewDonations() {
var year = C.todayStr().slice(0, 4);
var sum = C.donationSummary(state, { year: year});
var list = state.donations.slice().sort(function (a, b) { return a.date < b.date? 1: -1;});
var html = '<h1>' + esc(t('navDonations')) + '</h1>' +
'<div class="notice-box">' + esc(t('donationDisclaimer')) + '</div>' +
'<div class="grid grid-3">' + statCard(t('yearTotal'), C.fmtMoney(sum.total, state.org.currency), 'donations') +
statCard(t('verified'), C.fmtMoney(sum.verifiedTotal, state.org.currency), 'donations') +
statCard(t('pendingVerify'), C.fmtMoney(sum.pendingTotal, state.org.currency), 'donations') + '</div>' +
'<div class="row" style="margin-bottom:1.1rem">' +
'<button class="btn btn-primary btn-big" id="addDonationBtn" type="button">＋ ' + esc(t('addDonation')) + '</button>' +
'<button class="btn" id="exportDonationsBtn" type="button">' + esc(t('exportCSV')) + '</button></div>';
html += '<div class="card"><div class="table-wrap"><table><thead><tr>' +
[t('date'), t('donor'), t('fund'), t('method'), t('amount'), t('receiptNo'), t('status'), '']
.map(function (h) { return '<th>' + esc(h) + '</th>';}).join('') +
'</tr></thead><tbody>' + list.map(function (d) {
return '<tr><td>' + esc(d.date) + '</td><td>' +
esc(d.anonymous? t('anonymous'): d.donor) + '</td><td>' + esc(d.fund) +
'</td><td>' + esc(d.method) + '</td><td>' + esc(C.fmtMoney(d.amount, state.org.currency)) +
'</td><td>' + esc(d.receiptNo) + '</td><td><span class="badge' +
(d.status === 'verified'? ' badge-ok': ' badge-warn') + '">' + esc(t(d.status === 'verified'? 'verified': 'pendingVerify')) +
'</span>' + (d.verifiedBy? '<div class="item-meta">' + esc(d.verifiedBy) + '</div>': '') +
'</td><td><div class="row">' +
(d.status!== 'verified'? '<button class="btn btn-sm" data-verifydon="' + d.id + '" type="button">' + esc(t('verified')) + '</button>': '') +
'<button class="btn btn-sm" data-receipt="' + d.id + '" type="button">' + esc(t('printReceipt')) + '</button>' +
'<button class="btn btn-sm btn-danger" data-deldon="' + d.id + '" type="button">' + esc(t('delete')) + '</button>' +
'</div></td></tr>';
}).join('') + '</tbody></table></div>' +
(list.length? '': '<p>' + esc(t('noData')) + '</p>') + '</div>';
return html + feeChargesHtml();
}
function feeChargesHtml() {
if (orgType() !== 'tutoring' && orgType() !== 'activity') return '';
var fs = C.feeSummary(state, C.todayStr().slice(0, 7));
return '<h2>' + esc(t('feeCharges')) + '（' + esc(fs.month) + '）</h2>' +
'<div class="card"><p class="item-meta">' + esc(t('feeNote')) + '</p>' +
'<div class="row"><button class="btn btn-primary" id="addFeeChargeBtn" type="button">' +
esc(t('addFeeCharges')) + '</button><span>' + esc(t('feeArrears')) + '：' +
fs.arrearsCount + ' · ' + esc(t('feeOutstanding')) + ' ' +
esc(C.fmtMoney(fs.totalOutstanding, state.org.currency)) + '</span></div>' +
fs.rows.map(function (r) {
return '<div class="list-item"><div><span class="item-title">' + esc(r.name) + '</span>' +
(r.overdue ? ' <span class="badge badge-warn">' + esc(t('feeArrears')) + '</span>' : '') +
'<div class="item-meta">' + esc(t('claimAmount')) + ' ' +
esc(C.fmtMoney(r.amount, state.org.currency)) + ' · ' + esc(t('feePaid')) + ' ' +
esc(C.fmtMoney(r.paid, state.org.currency)) + ' · ' + esc(t('feeOutstanding')) + ' ' +
esc(C.fmtMoney(r.outstanding, state.org.currency)) + '</div></div></div>';
}).join('') + '</div>';
}
function openDonationForm() {
var funds = Array.from(new Set(state.donations.map(function (d) { return d.fund;}).filter(Boolean)));
openModal(t('addDonation'),
'<div class="form-grid">' +
field(t('date') + ' *', 'date', C.todayStr(), 'type="date" required') +
field(t('donor'), 'donor', '') +
field(t('fund'), 'fund', funds[0] || '常費', 'list="fundList"') +
'<datalist id="fundList">' + funds.map(function (f) { return '<option value="' + esc(f) + '">';}).join('') + '</datalist>' +
selectField(t('method'), 'method', ['現金', '轉數快 FPS', '銀行轉帳', '支票', '信用卡', '其他']
.map(function (m) { return { value: m, label: m};}), '現金') +
field(t('amount') + ' *', 'amount', '', 'type="number" min="0" step="0.01" required') +
field(t('verifiedBy'), 'verifiedBy', '') + '</div>' +
checkField(t('anonymous'), 'anonymous', false) +
areaField(t('note'), 'note', ''),
function (d) {
if (!d.date ||!(parseFloat(d.amount) > 0)) { toast(t('required')); return false;}
state.donations.push({
id: C.uid('don'), date: d.date, donor: d.anonymous? '': d.donor,
anonymous: d.anonymous, fund: d.fund, method: d.method,
amount: C.round2(parseFloat(d.amount)),
receiptNo: C.nextReceiptNo(state, d.date.slice(0, 4)),
verifiedBy: d.verifiedBy, status: d.verifiedBy? 'verified': 'pending',
note: d.note
});
save(); render(); toast(t('saved'));
});
}

function viewVolunteers() {
var shifts = state.shifts.slice().sort(function (a, b) {
return (a.date + a.time) < (b.date + b.time)? -1: 1;
});
var html = '<h1>' + esc(t('navVolunteers')) + '</h1>' +
'<div class="row" style="margin-bottom:1.1rem">' +
'<button class="btn btn-primary btn-big" id="addShiftBtn" type="button">＋ ' + esc(t('addShift')) + '</button>' +
'<button class="btn" id="printRosterBtn" type="button">' + esc(t('printRoster')) + '</button>' +
'<button class="btn" id="exportShiftsBtn" type="button">' + esc(t('exportCSV')) + '</button></div>';
html += '<div class="card">' + (shifts.map(function (s) {
var names = (s.assignees || []).map(function (id) {
var m = memberById(id); return m? m.name: id;
});
var missing = (s.needed || 1) - names.length;
return '<div class="list-item"><div><span class="item-title">' + esc(s.title) + ' · ' +
esc(s.role) + '</span> ' + (missing > 0
? '<span class="badge badge-warn">' + esc(t('vacancy')) + ' ' + missing + '</span>'
: '<span class="badge badge-ok">✓</span>') +
'<div class="item-meta">' + esc(s.date) + ' ' + esc(s.time) + '–' + esc(s.endTime) +
' · ' + esc(names.join('、') || '—') + '</div></div>' +
'<div class="row"><button class="btn btn-sm" data-swapshift="' + s.id + '" type="button">' +
esc(t('swapRequest')) + '</button><button class="btn btn-sm" data-editshift="' + s.id + '" type="button">' +
esc(t('edit')) + '</button><button class="btn btn-sm" data-remindshift="' + s.id +
'" type="button">' + esc(t('reminderText')) + '</button>' +
'<button class="btn btn-sm btn-danger" data-delshift="' + s.id + '" type="button">' +
esc(t('delete')) + '</button></div></div>';
}).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
var swaps = (state.swapRequests || []).slice().reverse();
if (swaps.length) {
html += '<h2>' + esc(t('swapTitle')) + '</h2><div class="card">' + swaps.map(function (w) {
var sh = state.shifts.find(function (x) { return x.id === w.shiftId;});
var from = memberById(w.fromId), to = memberById(w.toId);
var statusKey = w.status === 'accepted'? 'swapAccepted': w.status === 'rejected'? 'swapRejected':
w.status === 'cancelled'? 'swapCancelled': 'swapPending';
return '<div class="list-item"><div><span class="item-title">' +
esc(sh? sh.title + ' · ' + sh.role + ' · ' + sh.date + ' ' + sh.time: '—') + '</span> ' +
'<span class="badge' + (w.status === 'pending'? ' badge-warn': w.status === 'accepted'? ' badge-ok': '') + '">' +
esc(t(statusKey)) + '</span><div class="item-meta">' +
esc((from? from.name: w.fromId) + ' → ' + (to? to.name: w.toId)) +
(w.note? ' · ' + esc(w.note): '') + '</div></div>' +
(w.status === 'pending'
? '<div class="row"><button class="btn btn-sm btn-primary" data-swapaccept="' + w.id + '" type="button">' + esc(t('swapAccept')) + '</button>' +
'<button class="btn btn-sm btn-danger" data-swapreject="' + w.id + '" type="button">' + esc(t('swapReject')) + '</button>' +
'<button class="btn btn-sm" data-swapcancel="' + w.id + '" type="button">' + esc(t('swapCancel')) + '</button>' +
'<button class="btn btn-sm" data-swapremind="' + w.id + '" type="button">' + esc(t('copySwapReminder')) + '</button></div>'
: '') + '</div>';
}).join('') + '</div>';
}
return html;
}
function openSwapForm(shift) {
var fromOpts = (shift.assignees || []).map(function (id) {
var m = memberById(id); return { value: id, label: m? m.name: id};
});
var toOpts = state.members.filter(function (m) {
return (shift.assignees || []).indexOf(m.id) < 0;
}).map(function (m) { return { value: m.id, label: m.name + (m.group? '（' + m.group + '）': '')};});
openModal(t('swapRequest') + ' · ' + shift.title + ' ' + shift.date,
selectField(t('swapFrom'), 'fromId', fromOpts, fromOpts[0] && fromOpts[0].value) +
selectField(t('swapTo'), 'toId', toOpts, toOpts[0] && toOpts[0].value) +
areaField(t('swapNote'), 'note', ''),
function (d) {
var res = C.requestSwap(state, shift.id, d.fromId, d.toId, d.note);
if (!res.ok) { toast(t('error') + '：' + res.error); return false;}
save(); render(); toast(t('saved'));
});
}
function openShiftForm(s) {
s = s || { title: '', role: '', date: C.todayStr(), time: '09:00', endTime: '11:00',
needed: 2, assignees: [], note: ''};
var memberChecks = state.members.map(function (m) {
return '<label class="check-field"><input type="checkbox" name="asg_' + m.id + '"' +
((s.assignees || []).indexOf(m.id) >= 0? ' checked': '') + '> ' +
esc(m.name) + (m.group? '（' + esc(m.group) + '）': '') + '</label>';
}).join('');
openModal(s.id? t('edit'): t('addShift'),
'<div class="form-grid">' + field(t('eventTitle') + ' *', 'title', s.title, 'required') +
field(t('role') + ' *', 'role', s.role, 'required') +
field(t('date') + ' *', 'date', s.date, 'type="date" required') +
field(t('startTime'), 'time', s.time, 'type="time"') +
field(t('endTime'), 'endTime', s.endTime, 'type="time"') +
field(t('needed'), 'needed', s.needed, 'type="number" min="1"') + '</div>' +
'<h3>' + esc(t('assignees')) + '</h3>' + (memberChecks || '<p>' + esc(t('noData')) + '</p>') +
areaField(t('note'), 'note', s.note),
function (d) {
if (!d.title ||!d.role ||!d.date) { toast(t('required')); return false;}
var assignees = state.members.filter(function (m) { return d['asg_' + m.id];})
.map(function (m) { return m.id;});
var candidate = { id: s.id || '', date: d.date, time: d.time, endTime: d.endTime, assignees: assignees};
var conflicts = C.shiftConflicts(state, candidate);
var data = { title: d.title, role: d.role, date: d.date, time: d.time,
endTime: d.endTime, needed: Math.max(1, parseInt(d.needed, 10) || 1),
assignees: assignees, note: d.note};
if (s.id) Object.assign(s, data);
else { data.id = C.uid('shift'); state.shifts.push(data);}
save(); render();
toast(conflicts.length? t('conflictWarn'): t('saved'));
});
}

var TEMPLATES = {
tplEvent: { title: '', body: '誠邀你參加我哋嘅活動！\n日期：\n時間：\n地點：\n報名請回覆此訊息，名額有限。'},
tplReminder: { title: '', body: '溫馨提醒：你已報名嘅活動將於明日舉行，記得準時到場。如未能出席請通知我哋。'},
tplThanks: { title: '', body: '多謝你嘅參與同支持！願主祝福你。'},
tplUrgent: { title: '', body: '因應突發情況，活動安排有所更改，詳情如下：'}
};
function libTemplates() {
var base = [{ id: 'event', key: 'tplEvent'},
{ id: 'volunteer', key: 'tplVolunteer'}, { id: 'weather', key: 'tplWeather'}];
if (orgType() === 'tutoring') return [
{ id: 'classCancel', key: 'tplClassCancel'}, { id: 'classMove', key: 'tplClassMove'},
{ id: 'parentNotice', key: 'tplParentNotice'}].concat(base);
if (orgType() === 'activity') return [
{ id: 'activityCancel', key: 'tplActivityCancel'}].concat(base);
return [{ id: 'worship', key: 'tplWorship'},
{ id: 'thanksGiving', key: 'tplThanksGiving'}].concat(base);
}
function openTemplatePicker(tplId) {
var lib = (C.NOTICE_TEMPLATES[lang()] || C.NOTICE_TEMPLATES['zh-Hant'])[tplId];
if (!lib) return;
var evOpts = [{ value: '', label: '—'}].concat(sortedEvents()
.filter(function (e) { return e.date >= C.todayStr();})
.map(function (e) { return { value: e.id, label: e.date + ' ' + e.title};}));
openModal(t('templateLibrary'),
selectField(t('templateEvent'), 'eventId', evOpts, evOpts[1]? evOpts[1].value: ''),
function (d) {
var ev = d.eventId? eventById(d.eventId): null;
var vars = { org: state.org.name || t('appName'),
event: ev? ev.title: '', date: ev? ev.date: '',
time: ev? ev.time: '', venue: ev? ev.venue: ''};
openNoticeForm(null, { title: C.fillTemplate(lib.title, vars),
body: C.fillTemplate(lib.body, vars)});
return false;
});
}
function viewNotices() {
var list = state.announcements.slice().sort(function (a, b) {
return a.createdAt < b.createdAt? 1: -1;
});
var html = '<h1>' + esc(t('navNotices')) + '</h1>' +
'<div class="row" style="margin-bottom:1.1rem">' +
'<button class="btn btn-primary btn-big" id="addNoticeBtn" type="button">＋ ' + esc(t('addNotice')) + '</button>' +
'</div><div class="card"><h2 style="margin-top:0">' + esc(t('templateLibrary')) + '</h2>' +
'<div class="row">' + libTemplates().map(function (tp) {
return '<button class="btn" data-libtemplate="' + tp.id + '" type="button">' + esc(t(tp.key)) + '</button>';
}).join('') + Object.keys(TEMPLATES).map(function (k) {
return '<button class="btn" data-template="' + k + '" type="button">' + esc(t(k)) + '</button>';
}).join('') + '</div></div>';
html += '<div class="card">' + (list.map(function (n) {
return '<div class="list-item"><div style="flex:1;min-width:240px"><span class="item-title">' +
esc(n.title) + '</span> <span class="badge' + (n.status === 'sent'? ' badge-ok': '') + '">' +
esc(t(n.status)) + '</span>' + (n.audience? ' <span class="badge">' + esc(n.audience) + '</span>': '') +
'<p style="white-space:pre-wrap;margin:.4rem 0">' + esc(n.body) + '</p></div>' +
'<div class="row"><button class="btn btn-sm btn-accent" data-copynotice="' + n.id +
'" type="button">' + esc(t('copyWhatsApp')) + '</button>' +
(n.status!== 'sent'? '<button class="btn btn-sm" data-sentnotice="' + n.id +
'" type="button">' + esc(t('markSent')) + '</button>': '') +
'<button class="btn btn-sm" data-polishnotice="' + n.id + '" type="button">' + esc(t('polish')) + '</button>' +
'<button class="btn btn-sm" data-editnotice="' + n.id + '" type="button">' + esc(t('edit')) + '</button>' +
'<button class="btn btn-sm btn-danger" data-delnotice="' + n.id + '" type="button">' +
esc(t('delete')) + '</button></div></div>';
}).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
return html;
}
function openNoticeForm(n, tpl) {
n = n || { title: tpl? tpl.title: '', body: tpl? tpl.body: '', audience: '', status: 'draft'};
var audOpts = [{ value: '', label: t('allGroups')}].concat(groups().map(function (g) {
return { value: g, label: g};
}));
openModal(n.id? t('edit'): t('addNotice'),
field(t('noticeTitle') + ' *', 'title', n.title, 'required') +
selectField(t('audience'), 'audience', audOpts, n.audience) +
areaField(t('noticeBody') + ' *', 'body', n.body, 'required') +
'<div class="row"><button class="btn" type="button" id="voiceBtn">🎙 ' + esc(t('voiceInput')) + '</button></div>',
function (d) {
if (!d.title ||!d.body) { toast(t('required')); return false;}
if (n.id) { n.title = d.title; n.body = d.body; n.audience = d.audience;}
else state.announcements.push({ id: C.uid('notice'), title: d.title, body: d.body,
audience: d.audience, status: 'draft', createdAt: new Date().toISOString(), sentAt: ''});
save(); render(); toast(t('saved'));
});
var vb = $('#voiceBtn');
if (vb) vb.onclick = function () { voiceInput($('textarea[name="body"]'));};
}
function voiceInput(target) {
var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!SR) { toast(t('voiceUnsupported')); return;}
var rec = new SR();
rec.lang = 'yue-Hant-HK';
rec.onresult = function (e) {
var txt = e.results[0][0].transcript;
if (target) target.value += txt;
};
rec.onerror = function () { toast(t('voiceUnsupported'));};
rec.start();
}

function barChart(title, obj, fmt) {
var keys = Object.keys(obj);
if (!keys.length) return '';
var max = Math.max.apply(null, keys.map(function (k) { return obj[k];})) || 1;
return '<h2>' + esc(title) + '</h2><div class="card">' + keys.map(function (k) {
return '<div class="bar-row"><span>' + esc(k) + '</span><div class="bar-track" role="img" aria-label="' +
esc(k) + ' ' + esc(fmt(obj[k])) + '"><div class="bar-fill" style="width:' +
Math.round(obj[k] / max * 100) + '%"></div></div>' +
'<strong>' + esc(fmt(obj[k])) + '</strong></div>';
}).join('') + '</div>';
}

/* ---------- report centre (v1.1.0) ---------- */
var REPORT_TYPE_KEYS = { summary: 'repSummary', events: 'repEvents', members: 'repMembers',
donations: 'repDonations', volunteers: 'repVolunteers', notices: 'repNotices',
assets: 'repAssets', claims: 'repClaims'};
var REPORT_SUMMARY_KEYS = { eventCount: 'mEventCount', attendedVisits: 'mAttendedVisits',
attendanceRate: 'attendanceRate', newMembers: 'mNewMembers', volunteerHours: 'volunteerHours',
donationCount: 'mDonationCount', donationTotal: 'mDonationTotal', confirmed: 'confirmed',
waitlist: 'waitlist', late: 'late', absent: 'absent', memberTotal: 'mMemberTotal',
groupCount: 'mGroupCount', consentCount: 'mConsentCount', consentRate: 'mConsentRate',
childCount: 'mChildCount', verifiedTotal: 'mVerifiedTotal',
pendingVerifyCount: 'mPendingVerifyCount', pendingTotal: 'mPendingTotal',
shiftCount: 'mShiftCount', volunteerCount: 'mVolunteerCount',
vacancyShifts: 'mVacancyShifts', missingPeople: 'mMissingPeople', fillRate: 'mFillRate',
noticeTotal: 'mNoticeTotal', noticeSent: 'mNoticeSent', noticeDraft: 'mNoticeDraft',
assetTotal: 'mAssetTotal', assetAvailable: 'mAssetAvailable',
assetBorrowed: 'mAssetBorrowed', assetOverdue: 'mAssetOverdue',
assetMaintenanceOpen: 'mAssetMaintenanceOpen', assetHealthScore: 'mAssetHealthScore',
assetTotalCost: 'mAssetTotalCost', assetCurrentValue: 'mAssetCurrentValue',
maintenanceCost: 'mMaintenanceCost', claimCount: 'mClaimCount',
claimTotal: 'mClaimTotal', claimPendingApproval: 'mClaimPendingApproval',
claimPendingApprovalAmt: 'mClaimPendingApprovalAmt',
claimPendingPayment: 'mClaimPendingPayment',
claimPendingPaymentAmt: 'mClaimPendingPaymentAmt', claimPaidAmt: 'mClaimPaidAmt'};
var REPORT_TABLE_KEYS = { byFund: 'byFund', byMethod: 'byMethod', byMonth: 'month',
events: 'navEvents', byGroup: 'tblByGroup', byTag: 'tblByTag',
memberDetail: 'tblMemberDetail', donationDetail: 'tblDonationDetail',
perVolunteer: 'tblPerVolunteer', vacancies: 'tblVacancies', notices: 'tblNotices',
byAudience: 'tblByAudience', attendedByEvent: 'chartAttendedByEvent', byRole: 'chartByRole',
byFamily: 'tblByFamily', bySmallGroup: 'tblBySmallGroup', byFamilyAttendance: 'tblByFamilyAttendance',
assetByCategory: 'tblAssetByCategory', assetByLocation: 'tblAssetByLocation',
assetByStatus: 'tblAssetByStatus', assetOverdueLoans: 'tblAssetOverdueLoans',
assetMaintenance: 'tblAssetMaintenance', stocktakeResult: 'tblStocktakeResult',
claimsByCategory: 'tblClaimsByCategory', claimsByEvent: 'tblClaimsByEvent',
claimsByClaimant: 'tblClaimsByClaimant', claimsByStatus: 'tblClaimsByStatus',
claimDetail: 'tblClaimDetail'};
var REPORT_COL_KEYS = { label: 'colLabel', amount: 'amount', count: 'count', title: 'colTitle',
date: 'date', confirmed: 'confirmed', waitlist: 'waitlist', attended: 'attended',
late: 'late', absent: 'absent', rate: 'colRate', code: 'memberCode', name: 'name',
group: 'group', phone: 'phone', email: 'email', consent: 'consent', donor: 'donor',
fund: 'fund', method: 'method', receiptNo: 'receiptNo', status: 'status', role: 'role',
hours: 'volunteerHours', shifts: 'colShifts', needed: 'needed', assigned: 'colAssigned',
missing: 'colMissing', audience: 'audience', family: 'family',
borrower: 'colBorrower', dueDate: 'colDueDate', daysOverdue: 'colDaysOverdue',
issue: 'colIssue', vendor: 'colVendor', claimNo: 'colClaimNo',
claimant: 'colClaimant', category: 'colCategory'};
function reportRange() {
if (reportPreset === 'custom' && reportFrom && reportTo) {
return C.dateRange('custom', C.todayStr(), reportFrom, reportTo);
}
var r = C.dateRange(reportPreset, C.todayStr());
reportFrom = r.from; reportTo = r.to;
return r;
}
function currentReport() {
var r = reportRange();
return C.buildReport(state, reportType, { from: r.from, to: r.to,
includeDonorDetail: reportDonorDetail, includeContacts: reportContacts});
}
function reportValueText(item) {
if (item.money) return C.fmtMoney(item.value, state.org.currency);
return String(item.value) + (item.suffix || '');
}
function reportCellText(col, val) {
if (val == null || val === '') return col === 'donor'? t('anonymous'): '—';
if (col === 'amount') return C.fmtMoney(val, state.org.currency);
if (col === 'rate') return val + '%';
if (col === 'consent') return val === 'Y'? t('yes'): t('no');
if (col === 'category') return claimCatLabel(val);
if (col === 'label' && C.ASSET_CATEGORIES.indexOf(val) >= 0) return catLabel(val);
if (col === 'label' && C.ASSET_STATUSES.indexOf(val) >= 0) return assetStatusLabel(val);
if (col === 'label' && C.CLAIM_CATEGORIES.indexOf(val) >= 0) return claimCatLabel(val);
if (col === 'status') {
if (['draft','submitted','leaderApproved','financeChecked','approved','paid','completed','returned','rejected'].indexOf(val) >= 0)
return claimStatusLabel(val);
return t(val === 'verified'? 'verified':
val === 'sent'? 'sent': val === 'draft'? 'draft': 'pendingVerify');
}
return String(val);
}
function reportTableHtml(tb) {
var head = tb.columns.map(function (c) {
return '<th scope="col">' + esc(t(REPORT_COL_KEYS[c] || c)) + '</th>';
}).join('');
var body = tb.rows.map(function (r) {
return '<tr>' + tb.columns.map(function (c) {
return '<td>' + esc(reportCellText(c, r[c])) + '</td>';
}).join('') + '</tr>';
}).join('');
return '<h2>' + esc(t(REPORT_TABLE_KEYS[tb.id] || tb.id)) + '</h2>' +
'<div class="card"><div class="table-wrap"><table><thead><tr>' + head +
'</tr></thead><tbody>' + (body || '<tr><td colspan="' + tb.columns.length + '">' +
esc(t('noData')) + '</td></tr>') + '</tbody></table></div></div>';
}
function reportLabels(rep) {
var labels = { title: t(REPORT_TYPE_KEYS[rep.type]),
org: state.org.name || t('appName'),
range: t('dateRangeLabel') + '：' + rep.from + ' ~ ' + rep.to,
summary: {}, tables: {}, columns: {}};
Object.keys(REPORT_SUMMARY_KEYS).forEach(function (k) {
labels.summary[k] = t(REPORT_SUMMARY_KEYS[k]);});
Object.keys(REPORT_TABLE_KEYS).forEach(function (k) {
labels.tables[k] = t(REPORT_TABLE_KEYS[k]);});
Object.keys(REPORT_COL_KEYS).forEach(function (k) {
labels.columns[k] = t(REPORT_COL_KEYS[k]);});
return labels;
}
function reportSummaryText(rep) {
var lines = [(state.org.name || t('appName')) + '｜' + t(REPORT_TYPE_KEYS[rep.type]),
t('dateRangeLabel') + '：' + rep.from + ' ~ ' + rep.to];
rep.summary.forEach(function (item) {
lines.push('• ' + t(REPORT_SUMMARY_KEYS[item.key] || item.key) + '：' +
reportValueText(item));
});
rep.tables.forEach(function (tb) {
if (!tb.rows.length) return;
lines.push('');
lines.push('【' + t(REPORT_TABLE_KEYS[tb.id] || tb.id) + '】');
tb.rows.slice(0, 30).forEach(function (r) {
lines.push(tb.columns.map(function (c) {
return reportCellText(c, r[c]);
}).join('｜'));
});
});
lines.push('');
lines.push(t('generatedOn') + '：' + C.todayStr() + ' · ' + t('appName') + ' GatherSteward');
return lines.join('\n');
}
function guardPersonal(rep, fn) {
if (rep.containsPersonal || rep.containsContacts || rep.containsDonorDetail) {
confirmAction(t('exportPersonalWarn'), fn, t('confirmExport'));
} else fn();
}
function viewReports() {
var rep = currentReport();
var presets = [['week', 'rangeWeek'], ['month', 'rangeMonth'],
['quarter', 'rangeQuarter'], ['year', 'rangeYear'], ['custom', 'rangeCustom']];
var html = '<h1>' + esc(t('reportCentre')) + '</h1><p class="lead">' +
esc(t('reportLead')) + '</p>';
html += '<div class="card"><div class="form-grid">' +
field(t('orgForReport'), 'reportOrg', state.org.name) +
'<div class="field"><span style="display:block;margin-bottom:.35rem;font-weight:600">&nbsp;</span>' +
'<button class="btn" id="saveReportOrgBtn" type="button">' + esc(t('saveOrg')) + '</button></div>' +
'</div>';
html += '<div class="field" role="group" aria-label="' + esc(t('rangePreset')) + '">' +
'<span style="display:block;margin-bottom:.5rem;font-weight:600">' + esc(t('rangePreset')) + '</span>' +
'<div class="row">' + presets.map(function (pr) {
return '<button class="btn" type="button" data-report-preset="' + pr[0] +
'" aria-pressed="' + (reportPreset === pr[0]) + '">' + esc(t(pr[1])) + '</button>';
}).join('') + '</div></div>';
html += '<div class="form-grid">' +
field(t('rangeFrom'), 'reportFrom', rep.from, 'type="date"') +
field(t('rangeTo'), 'reportTo', rep.to, 'type="date"') + '</div>';
html += '<div class="field" role="group" aria-label="' + esc(t('reportType')) + '">' +
'<span style="display:block;margin-bottom:.5rem;font-weight:600">' + esc(t('reportType')) + '</span>' +
'<div class="report-type-grid">' + C.REPORT_TYPES.map(function (tp) {
return '<button class="btn report-type-btn" type="button" data-report-type="' + tp +
'" aria-pressed="' + (reportType === tp) + '">' + esc(t(REPORT_TYPE_KEYS[tp])) + '</button>';
}).join('') + '</div></div>';
if (reportType === 'donations') {
html += checkField(t('includeDonorDetail'), 'reportDonorDetail', reportDonorDetail) +
'<div class="notice-box" role="note">' + esc(t('donorDetailWarn')) + '</div>';
}
if (reportType === 'members') {
html += checkField(t('includeContacts'), 'reportContacts', reportContacts) +
'<div class="notice-box" role="note">' + esc(t('contactsWarn')) + '</div>';
}
html += '<p class="item-meta">' + esc(t('privacyDefaultNote')) + '</p></div>';
/* preview */
html += '<section aria-label="' + esc(t('previewLabel')) + '">' +
'<div class="card report-head"><div class="item-meta">' +
esc(state.org.name || t('appName')) + '</div>' +
'<h2 style="margin:.2rem 0">' + esc(t(REPORT_TYPE_KEYS[rep.type])) + '</h2>' +
'<div class="item-meta">' + esc(t('dateRangeLabel')) + '：' + esc(rep.from) + ' ~ ' +
esc(rep.to) + ' · ' + esc(t('generatedOn')) + '：' + esc(C.todayStr()) + '</div>' +
'<div class="row" style="margin-top:1rem">' +
'<button class="btn btn-primary" id="exportReportBtn" type="button">' + esc(t('exportReport')) + '</button>' +
'<button class="btn" id="printReportBtn" type="button">' + esc(t('printPDF')) + '</button>' +
'<button class="btn btn-accent" id="copyReportBtn" type="button">' + esc(t('copySummary')) + '</button>' +
'</div></div>';
html += '<div class="grid grid-3">' + rep.summary.map(function (item) {
return '<div class="card" style="margin-bottom:0"><div class="card-label">' +
esc(t(REPORT_SUMMARY_KEYS[item.key] || item.key)) + '</div>' +
'<div class="big-number">' + esc(reportValueText(item)) + '</div></div>';
}).join('') + '</div>';
rep.charts.forEach(function (ch) {
html += barChart(t(REPORT_TABLE_KEYS[ch.id] || ch.id), ch.data, function (v) {
if (ch.format === 'money') return C.fmtMoney(v, state.org.currency);
if (ch.format === 'hours') return v + ' ' + t('hours');
return String(v);
});
});
rep.tables.forEach(function (tb) { html += reportTableHtml(tb);});
html += '</section>' + financeHtml();
return html;
}

/* ---------- AI ---------- */
var PROVIDERS = [
{ id: 'ollama', name: 'Ollama（本地）', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', tier: 'localFirst', steps: '1. ollama.com 下載安裝 2. 終端機 ollama pull llama3.1 3. 本頁揀 Ollama，唔使 Key'},
{ id: 'lmstudio', name: 'LM Studio（本地）', baseUrl: 'http://localhost:1234/v1', model: 'local-model', tier: 'localFirst', steps: '1. lmstudio.ai 下載 2. 下載模型並 Start Server 3. 本頁揀 LM Studio，唔使 Key'},
{ id: 'jan', name: 'Jan（本地）', baseUrl: 'http://localhost:1337/v1', model: 'jan-model', tier: 'localFirst', steps: '1. jan.ai 下載 2. 開啟 Local API Server 3. 本頁填 Base URL'},
{ id: 'gpt4all', name: 'GPT4All（本地）', baseUrl: 'http://localhost:4891/v1', model: 'gpt4all-model', tier: 'localFirst', steps: '1. gpt4all.io 下載 2. Settings 開啟 API Server 3. 本頁填 Base URL'},
{ id: 'llamacpp', name: 'llama.cpp（本地）', baseUrl: 'http://localhost:8080/v1', model: 'llama', tier: 'localFirst', steps: '1. 下載 llama.cpp 2. llama-server -m model.gguf 3. 本頁填 Base URL'},
{ id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', tier: 'freeTier', steps: '1. console.groq.com 註冊（免費唔綁卡）2. API Keys 建立 Key 3. 貼入本頁'},
{ id: 'openrouter', name: 'OpenRouter（免費模型）', baseUrl: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free', tier: 'freeTier', steps: '1. openrouter.ai 註冊 2. Keys 建立 Key 3. 揀:free 模型唔使綁卡'},
{ id: 'cohere', name: 'Cohere Trial', baseUrl: 'https://api.cohere.com/compatibility/v1', model: 'command-r', tier: 'freeTier', steps: '1. cohere.com 註冊 Trial 2. 建立 API Key 3. 貼入本頁'},
{ id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', tier: 'paidOptional', steps: '付費：platform.openai.com 註冊、綁卡、建立 Key。費用自付。'},
{ id: 'anthropic', name: 'Anthropic Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest', tier: 'paidOptional', steps: '付費：console.anthropic.com 註冊、綁卡、建立 Key。費用自付。'},
{ id: 'custom', name: '自訂 Endpoint', baseUrl: '', model: '', tier: 'freeTier', steps: '填任何 OpenAI 相容 Base URL、模型同 Key。'}
];
function loadAgents() {
try {
var local = JSON.parse(localStorage.getItem(LS_AGENTS) || '[]');
var sess = JSON.parse(sessionStorage.getItem(SS_AGENTS) || '[]');
return local.concat(sess);
} catch (e) { return [];}
}
function saveAgents(agents) {
var local = agents.filter(function (a) { return a.remember;});
var sess = agents.filter(function (a) { return!a.remember;});
try {
localStorage.setItem(LS_AGENTS, JSON.stringify(local));
sessionStorage.setItem(SS_AGENTS, JSON.stringify(sess));
} catch (e) { /* ignore */}
}
function viewAI() {
var agents = loadAgents();
var html = '<h1>' + esc(t('aiTitle')) + '</h1><p class="lead">' + esc(t('aiNote')) + '</p>';
html += '<div class="card"><h2 style="margin-top:0">' + esc(t('guideTitle')) + '</h2>' +
'<div class="form-grid">' +
selectField(t('guidePurpose'), 'gPurpose', [
{ value: 'notice', label: t('purposeNotice')}, { value: 'copy', label: t('purposeCopy')},
{ value: 'insight', label: t('purposeInsight')}], 'notice') +
selectField(t('guideBudget'), 'gBudget', [
{ value: 'free', label: t('budgetFree')}, { value: 'paid', label: t('budgetPaid')}], 'free') +
selectField(t('guidePrivacy'), 'gPrivacy', [
{ value: 'local', label: t('privacyLocal')}, { value: 'cloud', label: t('privacyCloud')}], 'local') +
'</div><div id="guideResult"></div></div>';
html += '<div class="row" style="margin-bottom:1.1rem">' +
'<button class="btn btn-primary btn-big" id="addAgentBtn" type="button"' +
(agents.length >= 5? ' disabled': '') + '>＋ ' + esc(t('addAgent')) +
'（' + agents.length + '/5）</button></div>';
html += '<div class="card">' + (agents.map(function (a, i) {
var p = PROVIDERS.find(function (x) { return x.id === a.provider;});
return '<div class="list-item"><div><span class="item-title">' + esc(a.name) + '</span> ' +
'<span class="badge">' + esc(p? t(p.tier): '') + '</span>' +
'<div class="item-meta">' + esc(a.baseUrl) + ' · ' + esc(a.model) +
(a.apiKey? ' · Key ••••' + esc(a.apiKey.slice(-4)): ' · ' + esc(t('localFirst'))) +
'</div></div><div class="row">' +
'<button class="btn btn-sm" data-testagent="' + i + '" type="button">' + esc(t('testConn')) + '</button>' +
'<button class="btn btn-sm btn-danger" data-delagent="' + i + '" type="button">' + esc(t('delete')) + '</button>' +
'</div></div>';
}).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
html += '<div class="card"><h2 style="margin-top:0">' + esc(t('purposeInsight')) + '</h2>' +
'<pre style="white-space:pre-wrap">' + esc(JSON.stringify(C.anonymizedSummary(state), null, 2)) +
'</pre><p class="item-meta">' + esc(t('previewSend')) + '</p></div>';
return html;
}
function guideRecommend() {
var purpose = $('select[name="gPurpose"]').value;
var budget = $('select[name="gBudget"]').value;
var privacy = $('select[name="gPrivacy"]').value;
var picks;
if (privacy === 'local' || purpose === 'insight') picks = ['ollama', 'lmstudio', 'jan'];
else if (budget === 'free') picks = ['groq', 'openrouter', 'ollama'];
else picks = ['openai', 'anthropic', 'groq'];
$('#guideResult').innerHTML = '<h3>' + esc(t('recommend')) + '</h3>' + picks.map(function (id, i) {
var p = PROVIDERS.find(function (x) { return x.id === id;});
return '<div class="list-item"><div><span class="item-title">' + (i + 1) + '. ' + esc(p.name) +
'</span> <span class="badge">' + esc(t(p.tier)) + '</span>' +
'<div class="item-meta">' + esc(t('applySteps')) + '：' + esc(p.steps) + '</div></div>' +
'<button class="btn btn-sm btn-primary" data-useprovider="' + p.id + '" type="button">＋</button></div>';
}).join('');
$all('[data-useprovider]').forEach(function (b) {
b.onclick = function () { openAgentForm(b.dataset.useprovider);};
});
}
function openAgentForm(providerId) {
var p = PROVIDERS.find(function (x) { return x.id === providerId;}) || PROVIDERS[0];
openModal(t('addAgent'),
selectField(t('provider'), 'provider', PROVIDERS.map(function (x) {
return { value: x.id, label: x.name + '（' + t(x.tier) + '）'};
}), p.id) +
field(t('agentName'), 'name', p.name) +
field(t('baseUrl'), 'baseUrl', p.baseUrl) +
field(t('model'), 'model', p.model) +
field(t('apiKey'), 'apiKey', '', 'type="password" autocomplete="off"') +
checkField(t('rememberKey'), 'remember', false) +
'<p class="item-meta" id="providerSteps">' + esc(p.steps) + '</p>',
function (d) {
var agents = loadAgents();
if (agents.length >= 5) { toast(t('error')); return false;}
agents.push({ name: d.name || d.provider, provider: d.provider, baseUrl: d.baseUrl,
model: d.model, apiKey: d.apiKey, remember: d.remember});
saveAgents(agents); render(); toast(t('saved'));
});
var sel = $('select[name="provider"]');
sel.onchange = function () {
var np = PROVIDERS.find(function (x) { return x.id === sel.value;});
$('input[name="name"]').value = np.name;
$('input[name="baseUrl"]').value = np.baseUrl;
$('input[name="model"]').value = np.model;
$('#providerSteps').textContent = np.steps;
};
var keyInput = $('input[name="apiKey"]');
keyInput.onchange = function () {
var guess = C.guessProvider(keyInput.value);
if (guess && guess!== 'custom' && PROVIDERS.some(function (x) { return x.id === guess;})) {
sel.value = guess; sel.onchange();
}
};
}
function aiChat(agent, prompt) {
var url = agent.baseUrl.replace(/\/$/, '') + '/chat/completions';
var headers = { 'Content-Type': 'application/json'};
if (agent.apiKey) headers.Authorization = 'Bearer ' + agent.apiKey;
return fetch(url, {
method: 'POST', headers: headers,
body: JSON.stringify({ model: agent.model,
messages: [{ role: 'user', content: prompt}], temperature: 0.6})
}).then(function (r) {
if (!r.ok) throw new Error('HTTP ' + r.status);
return r.json();
}).then(function (j) {
return j.choices && j.choices[0] && j.choices[0].message
? j.choices[0].message.content: '';
});
}
function polishNotice(notice) {
var agents = loadAgents();
if (!agents.length) { view = 'ai'; render(); toast(t('aiNote')); return;}
var prompt = '請用繁體中文（香港用字）潤飾以下教會／機構通告，保持原意、溫暖清晰、唔好加新資料：\n\n' +
notice.title + '\n' + notice.body;
openModal(t('previewSend'),
'<p class="item-meta">' + esc(agents[0].name) + ' · ' + esc(agents[0].baseUrl) + '</p>' +
'<pre style="white-space:pre-wrap">' + esc(prompt) + '</pre>',
function () {
toast(t('aiWorking'));
aiChat(agents[0], prompt).then(function (text) {
if (text) { notice.body = text.trim(); save(); render(); toast(t('saved'));}
else toast(t('aiFail'));
}).catch(function () { toast(t('aiFail'));});
});
var submit = $('#modalForm button[type="submit"]');
if (submit) submit.textContent = t('confirmSend');
}

/* ================= v1.3.0 assets / claims / users / cloud / mobile ================= */
var assetQuery = '', assetCat = '', assetStatusFilter = '';
var selectedAssets = {};
var selectedAssetId = '';
var claimStatusFilter = '';
var stocktakeLocation = '';
var LS_CLOUD = 'gathersteward-cloud-v1';
var cloudTokens = { google: '', microsoft: '' };
var deferredInstall = null;
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault(); deferredInstall = e;
});
function curUser() {
  var id = sessionStorage.getItem('gathersteward-current-user') ||
    state.settings.currentUserId || '';
  return (state.users || []).find(function (u) { return u.id === id && !u.disabled; }) || null;
}
function can(mod, act) { return C.userCan(curUser(), mod, act || 'view'); }
function actor() {
  var u = curUser();
  return u ? u.name : (state.settings.actorName || '');
}
function needPerm(mod, act) {
  if (can(mod, act)) return true;
  toast(t('noPermission')); return false;
}
function catLabel(cat) {
  var map = { audio: 'catAudio', display: 'catDisplay', instrument: 'catInstrument',
    computer: 'catComputer', furniture: 'catFurniture', kitchen: 'catKitchen',
    children: 'catChildren', consumable: 'catConsumable', other: 'catOther' };
  return t(map[cat] || 'catOther');
}
function assetStatusLabel(st) {
  var map = { available: 'stAvailable', borrowed: 'stBorrowed',
    maintenance: 'stMaintenance', lost: 'stLost', retired: 'stRetired' };
  return t(map[st] || 'stAvailable');
}
function claimCatLabel(cat) {
  var map = { supplies: 'ccSupplies', transport: 'ccTransport', meals: 'ccMeals',
    venue: 'ccVenue', av: 'ccAv', repair: 'ccRepair',
    stationery: 'ccStationery', other: 'ccOther' };
  return map[cat] ? t(map[cat]) : cat;
}
function claimStatusLabel(st) {
  var map = { draft: 'csDraft', submitted: 'csSubmitted',
    leaderApproved: 'csLeaderApproved', financeChecked: 'csFinanceChecked',
    approved: 'csApproved', paid: 'csPaid', completed: 'csCompleted',
    returned: 'csReturned', rejected: 'csRejected' };
  return t(map[st] || 'csDraft');
}
function roleLabel(role) {
  var map = { admin: 'roleAdmin', pastor: 'rolePastor', secretary: 'roleSecretary',
    finance: 'roleFinance', volunteerLead: 'roleVolunteerLead',
    reception: 'roleReception', readonly: 'roleReadonly' };
  return t(map[role] || 'roleReadonly');
}
function pricesVisible() {
  if (!isAdv() && state.settings.hideAmounts) return false;
  if (state.settings.pinHash && state.settings.lockSensitive && !unlocked) return false;
  return can('assets', 'view');
}
function qrSvg(text, px) {
  var q = C.qrEncode(text);
  if (!q) return '';
  var size = q.size, border = 2, total = size + border * 2;
  var d = '';
  for (var r = 0; r < size; r++) {
    var c = 0;
    while (c < size) {
      if (q.modules[r][c]) {
        var start = c;
        while (c < size && q.modules[r][c]) c++;
        d += 'M' + (start + border) + ' ' + (r + border) + 'h' + (c - start) + 'v1h-' + (c - start) + 'z';
      } else c++;
    }
  }
  return '<svg class="qr-svg" width="' + (px || 180) + '" height="' + (px || 180) +
    '" viewBox="0 0 ' + total + ' ' + total + '" role="img" aria-label="QR ' +
    esc(text) + '" style="background:#fff"><path d="' + d + '" fill="#111"/></svg>';
}
function showAssetQR(a) {
  openModal(t('assetQR') + ' · ' + a.name,
    '<div style="text-align:center">' + qrSvg('GSASSET:' + a.code, 220) +
    '<div class="item-title">' + esc(a.code) + '</div><div class="item-meta">' +
    esc(a.name) + (C.assetLocation(a) ? ' · ' + esc(C.assetLocation(a)) : '') +
    '</div>' + barcodeSvg(a.code) +
    '<p class="item-meta">' + esc(t('qrNote')) + '</p></div>',
    function () { return true; });
  var submit = $('#modalForm button[type="submit"]');
  if (submit) submit.textContent = t('close');
}
function assetLabelHtml(a) {
  return '<div class="asset-label">' + qrSvg('GSASSET:' + a.code, 120) +
    '<div><div class="item-title">' + esc(a.code) + '</div><div>' + esc(a.name) +
    '</div><div class="item-meta">' + esc(C.assetLocation(a)) + '</div></div></div>';
}
function printAssetLabels(list) {
  printHtml(t('printLabels'),
    '<div class="label-grid">' + list.map(assetLabelHtml).join('') + '</div>');
}
function openAssetDetail(a) {
  if (!a) { toast(t('assetNotFound')); return; }
  selectedAssetId = a.id;
  var loans = C.activeLoans(state, a.id);
  var dep = C.assetDepreciation(a, C.todayStr());
  var body = '<div style="text-align:center">' + qrSvg('GSASSET:' + a.code, 170) +
    '<div class="item-title">' + esc(a.code) + ' · ' + esc(a.name) + '</div>' +
    '<div class="item-meta">' + esc(catLabel(a.category)) + ' · ' +
    esc(assetStatusLabel(a.status)) + ' · ' + esc(t('availableQty')) + ' ' +
    C.assetAvailableQty(state, a) + '/' + (a.quantity || 1) + '<br>' +
    esc(C.assetLocation(a)) + (a.custodian ? ' · ' + esc(a.custodian) : '') +
    (pricesVisible() && a.purchasePrice ? '<br>' + esc(t('purchasePrice')) + ' ' +
      esc(C.fmtMoney(a.purchasePrice, state.org.currency)) + ' · ' +
      esc(t('currentValue')) + ' ' + esc(C.fmtMoney(dep.currentValue, state.org.currency)) : '') +
    '</div></div>' +
    (loans.length ? '<div class="notice-box warn-box">' + loans.map(function (l) {
      return esc(l.borrower) + ' · ' + esc(t('dueDate')) + ' ' + esc(l.dueDate || '—');
    }).join('<br>') + '</div>' : '') +
    '<div class="row" style="margin-top:1rem">' +
    (loans.length
      ? '<button class="btn btn-primary btn-big" id="detailReturnBtn" type="button">' + esc(t('returnAsset')) + '</button>'
      : '<button class="btn btn-primary btn-big" id="detailBorrowBtn" type="button">' + esc(t('borrow')) + '</button>') +
    '<button class="btn btn-big" id="detailMaintBtn" type="button">' + esc(t('maintenance')) + '</button>' +
    '<button class="btn btn-big" id="detailStockBtn" type="button">' + esc(t('stocktake')) + '</button></div>';
  openModal(t('openAsset'), body, function () { return true; });
  var submit = $('#modalForm button[type="submit"]');
  if (submit) submit.textContent = t('close');
  var bb = $('#detailBorrowBtn');
  if (bb) bb.onclick = function () { closeModal(); openBorrowForm(a); };
  var rb = $('#detailReturnBtn');
  if (rb) rb.onclick = function () {
    loans.forEach(function (l) { C.returnAsset(state, l.id, { actor: actor() }); });
    save(); closeModal(); render(); toast(t('returnAsset') + ' ✓');
  };
  var mb = $('#detailMaintBtn');
  if (mb) mb.onclick = function () { closeModal(); openMaintenanceForm(a); };
  var sb = $('#detailStockBtn');
  if (sb) sb.onclick = function () {
    closeModal(); view = 'assets'; render();
    var open = (state.stocktakes || []).find(function (s) { return s.status === 'open'; });
    if (open) {
      var res = C.markStocktake(state, open.id, a.code, '', actor());
      save(); render(); toast(res.ok ? t('stocktakeChecked') + '：' + a.code : t('error'));
    } else toast(t('startStocktake'));
  };
}
function handleScanned(raw) {
  var parsed = C.parseScannedCode(raw);
  if (parsed.kind === 'asset') {
    var a = C.assetByCode(state, parsed.code);
    if (a) { openAssetDetail(a); return true; }
    toast(t('assetNotFound') + ' ' + parsed.code); return true;
  }
  if (parsed.kind === 'member') {
    if (checkinEventId) {
      var res = C.checkinByCode(state, checkinEventId, parsed.code);
      if (res.ok) { save(); render(); toast(t('present') + '：' + res.registration.name); }
      else toast(t(res.error === 'not-registered' ? 'notRegistered' : 'codeNotFound'));
    } else { view = 'checkin'; render(); toast(parsed.code); }
    return true;
  }
  return false;
}
function startScanGeneric(onCode, title) {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia) {
    toast(t('scanUnsupported')); return;
  }
  var detector;
  try {
    detector = new window.BarcodeDetector({ formats: ['qr_code', 'code_39', 'code_128'] });
  } catch (e) { toast(t('scanUnsupported')); return; }
  openModal(title || t('scanCenter'),
    '<p class="item-meta">' + esc(t('scanHint')) + '<br>' + esc(t('scanLimitNote')) + '</p>' +
    '<video id="scanVideo" playsinline muted style="width:100%;border-radius:12px;background:#000"></video>',
    function () { stopScan(); });
  var submit = $('#modalForm button[type="submit"]');
  if (submit) submit.textContent = t('scanStop');
  var cancelBtn = $('#modalCancel');
  if (cancelBtn) cancelBtn.onclick = stopScan;
  navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
    .then(function (stream) {
      scanStream = stream;
      var video = $('#scanVideo');
      if (!video) { stopScan(); return; }
      video.srcObject = stream; video.play();
      scanTimer = setInterval(function () {
        detector.detect(video).then(function (codes) {
          if (!codes.length) return;
          var raw = codes[0].rawValue;
          stopScan();
          if (onCode) onCode(raw); else handleScanned(raw);
        }).catch(function () { /* frame not ready */ });
      }, 350);
    }).catch(function () { toast(t('scanUnsupported')); closeModal(); });
}
function assetRowHtml(a) {
  var avail = C.assetAvailableQty(state, a);
  var dep = C.assetDepreciation(a, C.todayStr());
  var low = a.isConsumable && a.minQty > 0 && a.quantity <= a.minQty;
  return '<div class="list-item asset-item"><div>' +
    (isAdv() ? '<label class="check-field" style="display:inline-flex"><input type="checkbox" data-assetselect="' +
      a.id + '"' + (selectedAssets[a.id] ? ' checked' : '') + ' aria-label="' + esc(a.code) + '"></label> ' : '') +
    '<span class="item-title">' + esc(a.name) + '</span> <span class="badge">' + esc(a.code) + '</span> ' +
    '<span class="badge">' + esc(catLabel(a.category)) + '</span> ' +
    '<span class="badge' + (a.status === 'available' ? ' badge-ok' : ' badge-warn') + '">' +
    esc(assetStatusLabel(a.status)) + '</span>' +
    (low ? ' <span class="badge badge-warn">⚠ ' + esc(t('lowStock')) + '</span>' : '') +
    '<div class="item-meta">' + esc(C.assetLocation(a) || '—') +
    (a.custodian ? ' · ' + esc(a.custodian) : '') + ' · ' + esc(t('quantity')) + ' ' +
    (a.quantity || 1) + ' · ' + esc(t('availableQty')) + ' ' + avail +
    (a.warrantyUntil ? ' · ' + esc(t('warrantyUntil')) + ' ' + esc(a.warrantyUntil) : '') +
    (pricesVisible() && a.purchasePrice ? ' · ' + esc(C.fmtMoney(dep.currentValue, state.org.currency)) : '') +
    (a.custom && Object.keys(a.custom).length ? '<br>' + esc(Object.keys(a.custom).map(function (k) {
      return k + '=' + a.custom[k]; }).join(' · ')) : '') +
    '</div></div><div class="row">' +
    '<button class="btn btn-sm" data-assetqr="' + a.id + '" type="button">' + esc(t('showQR')) + '</button>' +
    (avail > 0
      ? '<button class="btn btn-sm btn-primary" data-assetborrow="' + a.id + '" type="button">' + esc(t('borrow')) + '</button>'
      : '') +
    (C.activeLoans(state, a.id).length
      ? '<button class="btn btn-sm btn-accent" data-assetreturn="' + a.id + '" type="button">' + esc(t('returnAsset')) + '</button>'
      : '') +
    (isAdv() ? '<button class="btn btn-sm" data-assetmaint="' + a.id + '" type="button">' + esc(t('maintenance')) + '</button>' +
      '<button class="btn btn-sm" data-assetreserve="' + a.id + '" type="button">' + esc(t('reservations')) + '</button>' +
      (a.isConsumable ? '<button class="btn btn-sm" data-assetconsume="' + a.id + '" type="button">' + esc(t('consume')) + '</button>' +
        '<button class="btn btn-sm" data-assetrestock="' + a.id + '" type="button">' + esc(t('restock')) + '</button>' : '') +
      '<button class="btn btn-sm" data-assetedit="' + a.id + '" type="button">' + esc(t('edit')) + '</button>' +
      '<button class="btn btn-sm btn-danger" data-assetdel="' + a.id + '" type="button">' + esc(t('delete')) + '</button>' : '') +
    '</div></div>';
}
function viewAssets() {
  var today = C.todayStr();
  var alerts = C.assetAlerts(state, today);
  var health = C.assetHealth(state, today);
  var html = '<h1>' + esc(t('assetsTitle')) + '（' + (state.assets || []).length + '）</h1>' +
    '<p class="lead">' + esc(t('assetLead')) + '</p>';
  if (!can('assets', 'view')) return html + '<div class="card"><p>' + esc(t('noPermission')) + '</p></div>';
  html += '<div class="card scan-card"><div class="row">' +
    '<button class="btn btn-accent btn-big scan-big" id="assetScanBtn" type="button">📷 ' +
    esc(t('scanAsset')) + '</button>' +
    '<input id="assetCodeInput" placeholder="' + esc(t('enterAssetCode')) +
    '" style="flex:1;min-width:180px" aria-label="' + esc(t('enterAssetCode')) + '">' +
    '<button class="btn btn-primary btn-big" id="assetCodeBtn" type="button">' + esc(t('openAsset')) + '</button></div>' +
    '<p class="item-meta">' + esc(isAdv() ? t('scanLimitNote') : t('generalScanHint')) + '</p></div>';
  var alertCount = alerts.overdue.length + alerts.maintenanceOpen.length +
    alerts.warrantyExpired.length + alerts.lowStock.length + alerts.lost.length;
  if (alertCount) {
    html += '<div class="notice-box warn-box" role="alert"><strong>⚠ ' + esc(t('assetAlerts')) +
      '</strong><br>' +
      (alerts.overdue.length ? esc(t('overdue')) + ' ' + alerts.overdue.length + '：' +
        alerts.overdue.slice(0, 5).map(function (o) {
          return esc((o.asset ? o.asset.name : o.loan.code) + '（' + o.loan.borrower + '）');
        }).join('、') + '<br>' : '') +
      (alerts.maintenanceOpen.length ? esc(t('maintenanceOpen')) + ' ' + alerts.maintenanceOpen.length + '<br>' : '') +
      (alerts.warrantyExpired.length ? esc(t('warrantyExpired')) + ' ' + alerts.warrantyExpired.length + '<br>' : '') +
      (alerts.warrantySoon.length ? esc(t('warrantySoon')) + ' ' + alerts.warrantySoon.length + '<br>' : '') +
      (alerts.lowStock.length ? esc(t('lowStock')) + '：' +
        alerts.lowStock.map(function (a) { return esc(a.name); }).join('、') + '<br>' : '') +
      (alerts.lost.length ? esc(t('stLost')) + ' ' + alerts.lost.length : '') +
      '</div>';
  }
  if (!isAdv()) {
    var simple = (state.assets || []).filter(function (a) { return a.status !== 'retired'; });
    html += '<div class="card">' + (simple.map(assetRowHtml).join('') ||
      '<p>' + esc(t('noData')) + '</p>') + '</div>';
    return html;
  }
  var asum = C.assetSummary(state, { from: '0000-01-01', to: '9999-12-31' }, today);
  html += '<div class="grid grid-3">' +
    statCard(t('healthScore'), health.score, 'assets') +
    statCard(t('mAssetAvailable'), asum.available, 'assets') +
    statCard(t('mAssetBorrowed'), asum.borrowed, 'assets') + '</div>';
  if (pricesVisible()) {
    html += '<div class="card"><div class="row"><span>' + esc(t('totalCost')) + '：<strong>' +
      esc(C.fmtMoney(asum.totalCost, state.org.currency)) + '</strong></span><span>' +
      esc(t('currentValue')) + '：<strong>' + esc(C.fmtMoney(asum.currentValue, state.org.currency)) +
      '</strong></span></div><p class="item-meta">' + esc(t('depreciationNote')) + '</p></div>';
  } else {
    html += '<p class="item-meta">' + esc(t('priceHidden')) + '</p>';
  }
  html += '<div class="card"><div class="row">' +
    '<input id="assetSearch" placeholder="' + esc(t('searchAssets')) + '" value="' + esc(assetQuery) +
    '" style="flex:2;min-width:200px" aria-label="' + esc(t('search')) + '">' +
    '<select id="assetCatSel" aria-label="' + esc(t('assetCategory')) + '"><option value="">' +
    esc(t('allCategories')) + '</option>' + C.ASSET_CATEGORIES.map(function (c) {
      return '<option value="' + c + '"' + (c === assetCat ? ' selected' : '') + '>' + esc(catLabel(c)) + '</option>';
    }).join('') + '</select>' +
    '<select id="assetStatusSel" aria-label="' + esc(t('assetStatus')) + '"><option value="">' +
    esc(t('allStatuses')) + '</option>' + C.ASSET_STATUSES.map(function (st) {
      return '<option value="' + st + '"' + (st === assetStatusFilter ? ' selected' : '') + '>' +
        esc(assetStatusLabel(st)) + '</option>';
    }).join('') + '</select>' +
    '<button class="btn btn-primary" id="addAssetBtn" type="button">＋ ' + esc(t('addAsset')) + '</button>' +
    '<button class="btn" id="exportAssetsBtn" type="button">' + esc(t('exportCSV')) + '</button>' +
    '<label class="btn" style="display:inline-flex;align-items:center">' + esc(t('importCSV')) +
    '<input type="file" id="importAssetsFile" accept=".csv,text/csv" hidden></label>' +
    '<button class="btn" id="printAllLabelsBtn" type="button">' + esc(t('printLabels')) + '</button>' +
    '</div><p class="item-meta">' + esc(t('importAssetsHint')) + '</p>' +
    '<div class="row"><span>' + esc(t('selectedCount')) + '：<strong id="assetSelCount">' +
    Object.keys(selectedAssets).filter(function (k) { return selectedAssets[k]; }).length +
    '</strong></span><button class="btn btn-sm" id="batchAssetBtn" type="button">' +
    esc(t('batchUpdate')) + '</button><button class="btn btn-sm" id="batchLabelsBtn" type="button">' +
    esc(t('printLabels')) + '</button><span class="item-meta">' + esc(t('batchHint')) + '</span></div></div>';
  var list = (state.assets || []).filter(function (a) {
    if (assetCat && a.category !== assetCat) return false;
    if (assetStatusFilter && a.status !== assetStatusFilter) return false;
    if (!assetQuery) return true;
    var q = assetQuery.toLowerCase();
    return [a.code, a.name, a.location, a.floor, a.cabinet, a.custodian, a.serial]
      .join(' ').toLowerCase().indexOf(q) >= 0;
  });
  var detail = selectedAssetId ? C.assetById(state, selectedAssetId) : null;
  html += '<div class="split-layout"><div class="split-list"><div class="card">' +
    (list.map(assetRowHtml).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div></div>' +
    '<div class="split-detail"><div class="card"><h2 style="margin-top:0">' + esc(t('openAsset')) + '</h2>' +
    (detail ? '<div style="text-align:center">' + qrSvg('GSASSET:' + detail.code, 160) +
      '<div class="item-title">' + esc(detail.code) + ' · ' + esc(detail.name) + '</div>' +
      '<div class="item-meta">' + esc(C.assetLocation(detail)) + ' · ' +
      esc(assetStatusLabel(detail.status)) + '</div></div>'
      : '<p class="item-meta">' + esc(t('scanAsset')) + ' / ' + esc(t('enterAssetCode')) + '</p>') +
    '</div></div></div>';
  /* kits */
  html += '<h2>' + esc(t('kits')) + '</h2><div class="card">' +
    ((state.assetKits || []).map(function (k) {
      return '<div class="list-item"><div><span class="item-title">' + esc(k.name) + '</span>' +
        '<div class="item-meta">' + (k.assetIds || []).map(function (id) {
          var a = C.assetById(state, id); return a ? esc(a.name) : id;
        }).join('、') + '</div></div><div class="row">' +
        '<button class="btn btn-sm btn-primary" data-borrowkit="' + k.id + '" type="button">' +
        esc(t('borrowKit')) + '</button>' +
        '<button class="btn btn-sm btn-danger" data-delkit="' + k.id + '" type="button">' +
        esc(t('delete')) + '</button></div></div>';
    }).join('') || '<p>' + esc(t('noData')) + '</p>') +
    '<div class="row" style="margin-top:1rem"><button class="btn" id="addKitBtn" type="button">＋ ' +
    esc(t('addKit')) + '</button></div></div>';
  /* reservations */
  var upcomingResv = (state.assetReservations || []).filter(function (r) {
    return r.status !== 'cancelled' && r.date >= today;
  }).sort(function (a, b) { return (a.date + a.time) < (b.date + b.time) ? -1 : 1; });
  html += '<h2>' + esc(t('reservations')) + '</h2><div class="card">' +
    (upcomingResv.map(function (r) {
      var a = C.assetById(state, r.assetId);
      return '<div class="list-item"><div><span class="item-title">' +
        esc(a ? a.name : r.code) + '</span> · ' + esc(r.title) +
        '<div class="item-meta">' + esc(r.date) + ' ' + esc(r.time) + '–' + esc(r.endTime) +
        ' · x' + r.qty + (r.requestedBy ? ' · ' + esc(r.requestedBy) : '') + '</div></div>' +
        '<button class="btn btn-sm btn-danger" data-delresv="' + r.id + '" type="button">' +
        esc(t('cancel')) + '</button></div>';
    }).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
  /* loans + maintenance */
  var loans = (state.assetLoans || []).slice().sort(function (a, b) {
    return a.borrowedAt < b.borrowedAt ? 1 : -1;
  }).slice(0, 30);
  html += '<h2>' + esc(t('loanHistory')) + '</h2><div class="card">' +
    (loans.map(function (l) {
      var a = C.assetById(state, l.assetId);
      var od = !l.returnedAt && l.dueDate && l.dueDate < today;
      return '<div class="list-item"><div><span class="item-title">' +
        esc(a ? a.name : l.code) + '</span> → ' + esc(l.borrower) +
        (od ? ' <span class="badge badge-warn">' + esc(t('overdue')) + '</span>' : '') +
        '<div class="item-meta">' + esc(l.borrowedAt) + ' · ' + esc(t('dueDate')) + ' ' +
        esc(l.dueDate || '—') + (l.eventTitle ? ' · ' + esc(l.eventTitle) : '') +
        (l.returnedAt ? ' · ' + esc(t('returnAsset')) + ' ' + esc(l.returnedAt) : '') +
        '</div></div>' + (!l.returnedAt
          ? '<button class="btn btn-sm btn-accent" data-returnloan="' + l.id + '" type="button">' +
            esc(t('returnAsset')) + '</button>' : '') + '</div>';
    }).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
  var maint = (state.assetMaintenance || []).slice().sort(function (a, b) {
    return a.date < b.date ? 1 : -1;
  }).slice(0, 30);
  html += '<h2>' + esc(t('maintenance')) + '</h2><div class="card">' +
    (maint.map(function (m) {
      var a = C.assetById(state, m.assetId);
      return '<div class="list-item"><div><span class="item-title">' +
        esc(a ? a.name : m.code) + '</span> · ' + esc(m.issue) +
        '<div class="item-meta">' + esc(m.date) + (m.vendor ? ' · ' + esc(m.vendor) : '') +
        (pricesVisible() && m.cost ? ' · ' + esc(C.fmtMoney(m.cost, state.org.currency)) : '') +
        ' · ' + esc(m.done ? t('maintDone') : t('maintenanceOpen')) + '</div></div>' +
        (!m.done ? '<button class="btn btn-sm btn-primary" data-donemaint="' + m.id +
          '" type="button">' + esc(t('completeMaint')) + '</button>' : '') + '</div>';
    }).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
  /* stocktake */
  var openStock = (state.stocktakes || []).find(function (s) { return s.status === 'open'; });
  html += '<h2>' + esc(t('stocktake')) + '</h2><div class="card">';
  if (openStock) {
    var srep = C.stocktakeReport(state, openStock.id);
    html += '<p><strong>' + esc(t('stocktakeChecked')) + ' ' + srep.checked + '/' +
      srep.expected + '</strong> · ' + esc(t('stocktakeMissing')) + ' ' + srep.missing.length +
      ' · ' + esc(t('stocktakeExtra')) + ' ' + srep.extra.length + ' · ' +
      esc(t('stocktakeMisplaced')) + ' ' + srep.misplaced.length + '</p>' +
      (srep.missing.length ? '<p class="item-meta">' + esc(t('stocktakeMissing')) + '：' +
        srep.missing.slice(0, 20).map(function (a) { return esc(a.code + ' ' + a.name); }).join('、') + '</p>' : '') +
      (srep.misplaced.length ? '<p class="item-meta">' + esc(t('stocktakeMisplaced')) + '：' +
        srep.misplaced.map(function (m) {
          return esc(m.asset.code + ' ' + m.recorded + '→' + m.observed);
        }).join('、') + '</p>' : '') +
      (srep.unexpectedCodes.length ? '<p class="item-meta">' + esc(t('unexpectedCode')) + '：' +
        esc(srep.unexpectedCodes.join('、')) + '</p>' : '') +
      '<div class="row"><input id="stockCodeInput" placeholder="' + esc(t('enterAssetCode')) +
      '" style="flex:1;min-width:180px" aria-label="' + esc(t('enterAssetCode')) + '">' +
      '<input id="stockLocInput" placeholder="' + esc(t('observedLocation')) +
      '" style="flex:1;min-width:140px" aria-label="' + esc(t('observedLocation')) + '">' +
      '<button class="btn btn-primary" id="stockMarkBtn" type="button">' + esc(t('stocktakeChecked')) + '</button>' +
      '<button class="btn btn-accent" id="stockScanBtn" type="button">📷 ' + esc(t('scanAsset')) + '</button>' +
      '<button class="btn" id="stockPrintBtn" type="button">' + esc(t('printPDF')) + '</button>' +
      '<button class="btn btn-danger" id="stockFinishBtn" type="button">' + esc(t('finishStocktake')) + '</button></div>';
  } else {
    html += '<div class="row"><input id="stockLocFilter" placeholder="' + esc(t('room')) +
      '" value="' + esc(stocktakeLocation) + '" style="flex:1;min-width:180px" aria-label="' +
      esc(t('room')) + '"><button class="btn btn-primary btn-big" id="stockStartBtn" type="button">' +
      esc(t('startStocktake')) + '</button></div>';
  }
  html += '</div>';
  /* audit */
  var audit = (state.assetAudit || []).slice(-30).reverse();
  html += '<h2>' + esc(t('auditLog')) + '</h2><div class="card">' +
    (audit.map(function (x) {
      return '<div class="list-item"><div>' + esc(x.action) + ' ' + esc(x.code) +
        '<div class="item-meta">' + esc(x.at.slice(0, 16).replace('T', ' ')) +
        (x.actor ? ' · ' + esc(x.actor) : '') +
        (x.detail ? ' · ' + esc(x.detail) : '') + '</div></div></div>';
    }).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
  return html;
}
function openAssetForm(a) {
  if (!needPerm('assets', 'edit')) return;
  a = a || { name: '', category: 'other', floor: '', location: '', cabinet: '',
    custodian: '', quantity: 1, status: 'available', purchaseDate: '',
    purchasePrice: '', warrantyUntil: '', serial: '', usefulLifeYears: '',
    salvageValue: '', isConsumable: false, minQty: '', custom: {}, note: '' };
  var customText = Object.keys(a.custom || {}).map(function (k) {
    return k + '=' + a.custom[k];
  }).join('\n');
  openModal(a.id ? t('edit') + ' · ' + a.code : t('addAsset'),
    '<div class="form-grid">' +
    field(t('assetName') + ' *', 'name', a.name, 'required') +
    selectField(t('assetCategory'), 'category', C.ASSET_CATEGORIES.map(function (c) {
      return { value: c, label: catLabel(c) };
    }), a.category) +
    field(t('floor'), 'floor', a.floor) + field(t('room'), 'location', a.location) +
    field(t('cabinet'), 'cabinet', a.cabinet) + field(t('custodian'), 'custodian', a.custodian) +
    field(t('quantity'), 'quantity', a.quantity, 'type="number" min="0"') +
    selectField(t('assetStatus'), 'status', C.ASSET_STATUSES.map(function (st) {
      return { value: st, label: assetStatusLabel(st) };
    }), a.status) +
    field(t('purchaseDate'), 'purchaseDate', a.purchaseDate, 'type="date"') +
    field(t('purchasePrice'), 'purchasePrice', a.purchasePrice, 'type="number" min="0" step="0.01"') +
    field(t('warrantyUntil'), 'warrantyUntil', a.warrantyUntil, 'type="date"') +
    field(t('serialNo'), 'serial', a.serial) +
    field(t('usefulLife'), 'usefulLifeYears', a.usefulLifeYears, 'type="number" min="0" step="0.5"') +
    field(t('salvageValue'), 'salvageValue', a.salvageValue, 'type="number" min="0" step="0.01"') +
    field(t('minQty'), 'minQty', a.minQty, 'type="number" min="0"') + '</div>' +
    checkField(t('isConsumable'), 'isConsumable', a.isConsumable) +
    areaField(t('customFields'), 'custom', customText) +
    areaField(t('note'), 'note', a.note),
    function (d) {
      if (!d.name) { toast(t('required')); return false; }
      var custom = {};
      String(d.custom || '').split('\n').forEach(function (line) {
        var i = line.indexOf('=');
        if (i > 0) custom[line.slice(0, i).trim()] = line.slice(i + 1).trim();
      });
      var data = { name: d.name, category: d.category, floor: d.floor,
        location: d.location, cabinet: d.cabinet, custodian: d.custodian,
        quantity: Math.max(0, Math.floor(C.num(d.quantity)) || 0),
        status: d.status, purchaseDate: d.purchaseDate,
        purchasePrice: C.round2(C.num(d.purchasePrice)),
        warrantyUntil: d.warrantyUntil, serial: d.serial,
        usefulLifeYears: C.num(d.usefulLifeYears),
        salvageValue: C.round2(C.num(d.salvageValue)),
        isConsumable: d.isConsumable, minQty: Math.max(0, Math.floor(C.num(d.minQty))),
        custom: custom, note: d.note };
      if (a.id) {
        Object.assign(a, data);
        C.logAsset(state, actor(), 'update', a, a.name);
      } else {
        data.id = C.uid('asset'); data.code = C.nextAssetCode(state);
        data.createdAt = new Date().toISOString();
        state.assets.push(data);
        C.logAsset(state, actor(), 'create', data, data.name);
      }
      save(); render(); toast(t('saved'));
    });
}
function openBorrowForm(a, kit) {
  var evOpts = [{ value: '', label: '—' }].concat(sortedEvents()
    .filter(function (e) { return e.date >= C.todayStr(); })
    .map(function (e) { return { value: e.id, label: e.date + ' ' + e.title }; }));
  openModal(t('borrow') + ' · ' + (kit ? kit.name : a.name),
    field(t('borrower') + ' *', 'borrower', actor(), 'required') +
    selectField(t('relatedEvent'), 'eventId', evOpts, '') +
    field(t('dueDate'), 'dueDate', C.addDays(C.todayStr(), 7), 'type="date"') +
    (kit ? '' : field(t('quantity'), 'qty', 1, 'type="number" min="1"')) +
    field(t('note'), 'note', ''),
    function (d) {
      var ev = d.eventId ? eventById(d.eventId) : null;
      var opts = { borrower: d.borrower, eventId: d.eventId,
        eventTitle: ev ? ev.title : '', dueDate: d.dueDate,
        qty: C.num(d.qty) || 1, note: d.note, actor: actor() };
      var res = kit ? C.borrowKit(state, kit.id, opts)
        : C.borrowAsset(state, a.id, opts);
      if (!res.ok) {
        toast(res.error === 'kit-incomplete' ? t('kitIncomplete') : t('notAvailable'));
        return false;
      }
      save(); render(); toast(t('borrow') + ' ✓');
    });
}
function openMaintenanceForm(a) {
  openModal(t('maintenance') + ' · ' + a.name,
    field(t('date'), 'date', C.todayStr(), 'type="date"') +
    field(t('maintIssue') + ' *', 'issue', '', 'required') +
    field(t('maintVendor'), 'vendor', '') +
    field(t('maintCost'), 'cost', '', 'type="number" min="0" step="0.01"') +
    checkField(t('maintDone'), 'done', false) + field(t('note'), 'note', ''),
    function (d) {
      var res = C.addMaintenance(state, a.id, { date: d.date, issue: d.issue,
        vendor: d.vendor, cost: d.cost, done: d.done, note: d.note, actor: actor() });
      if (!res.ok) { toast(t('error')); return false; }
      save(); render(); toast(t('saved'));
    });
}
function openReservationForm(a) {
  var evOpts = [{ value: '', label: '—' }].concat(sortedEvents()
    .filter(function (e) { return e.date >= C.todayStr(); })
    .map(function (e) { return { value: e.id, label: e.date + ' ' + e.title }; }));
  openModal(t('addReservation') + ' · ' + a.name,
    selectField(t('relatedEvent'), 'eventId', evOpts, '') +
    field(t('reserveFor'), 'title', '') +
    '<div class="form-grid">' + field(t('date'), 'date', C.todayStr(), 'type="date"') +
    field(t('startTime'), 'time', '09:00', 'type="time"') +
    field(t('endTime'), 'endTime', '11:00', 'type="time"') +
    field(t('quantity'), 'qty', 1, 'type="number" min="1"') + '</div>' +
    field(t('borrower'), 'requestedBy', actor()),
    function (d) {
      var ev = d.eventId ? eventById(d.eventId) : null;
      var res = C.addReservation(state, { assetId: a.id, eventId: d.eventId,
        title: d.title || (ev ? ev.title : ''), date: d.date, time: d.time,
        endTime: d.endTime, qty: C.num(d.qty) || 1,
        requestedBy: d.requestedBy, actor: actor() });
      if (!res.ok) { toast(t('conflictFound')); return false; }
      save(); render(); toast(t('saved'));
    });
}
function openKitForm() {
  var checks = (state.assets || []).filter(function (a) { return a.status !== 'retired'; })
    .map(function (a) {
      return checkField(a.code + ' ' + a.name, 'kit_' + a.id, false);
    }).join('');
  openModal(t('addKit'),
    field(t('kitName') + ' *', 'name', '', 'required') +
    '<p class="item-meta">' + esc(t('kitAssets')) + '</p>' + checks,
    function (d) {
      var ids = (state.assets || []).filter(function (a) { return d['kit_' + a.id]; })
        .map(function (a) { return a.id; });
      if (!d.name || !ids.length) { toast(t('required')); return false; }
      state.assetKits.push({ id: C.uid('kit'), name: d.name, assetIds: ids, note: '' });
      C.logAsset(state, actor(), 'kit-create', null, d.name);
      save(); render(); toast(t('saved'));
    });
}
/* ---------- claims ---------- */
function claimRowHtml(c) {
  var hideAmt = !isAdv() && actor() && c.claimant !== actor();
  var settle = C.advanceSettlement(c);
  var canApprove = can('claims', 'approve');
  var btns = '';
  function btn(action, label, cls) {
    return '<button class="btn btn-sm ' + (cls || '') + '" data-claimaction="' +
      c.id + ':' + action + '" type="button">' + esc(label) + '</button>';
  }
  if (['draft', 'returned'].indexOf(c.status) >= 0) {
    btns += btn('submit', t('submitClaim'), 'btn-primary');
    btns += '<button class="btn btn-sm" data-claimedit="' + c.id + '" type="button">' + esc(t('edit')) + '</button>';
  }
  if (canApprove && c.status === 'submitted') btns += btn('leaderApprove', t('leaderApprove'), 'btn-primary');
  if (canApprove && c.status === 'leaderApproved') btns += btn('financeCheck', t('financeCheck'), 'btn-primary');
  if (canApprove && c.status === 'financeChecked' && !c.approvedBy) btns += btn('approve', t('approveClaim'), 'btn-primary');
  if (canApprove && c.status === 'financeChecked' && c.approvedBy) btns += btn('secondApprove', t('secondApprove'), 'btn-primary');
  if (canApprove && c.status === 'approved') btns += btn('pay', t('payClaim'), 'btn-accent');
  if (canApprove && c.status === 'paid') btns += btn('complete', t('completeClaim'), 'btn-primary');
  if (canApprove && ['submitted', 'leaderApproved', 'financeChecked'].indexOf(c.status) >= 0) {
    btns += btn('returnForInfo', t('returnForInfo'));
    btns += btn('reject', t('rejectClaim'), 'btn-danger');
  }
  btns += '<button class="btn btn-sm" data-claimprint="' + c.id + '" type="button">' + esc(t('printClaim')) + '</button>';
  btns += '<button class="btn btn-sm" data-claimaudit="' + c.id + '" type="button">' + esc(t('claimAudit')) + '</button>';
  return '<div class="list-item"><div>' +
    (c.receiptPhoto ? '<img src="' + c.receiptPhoto + '" alt="" class="receipt-thumb"> ' : '') +
    '<span class="item-title">' + esc(c.claimNo || '') + ' ' + esc(c.claimant) + '</span> ' +
    '<span class="badge">' + esc(claimCatLabel(c.category)) + '</span> ' +
    '<span class="badge' + (c.status === 'completed' ? ' badge-ok' :
      c.status === 'rejected' ? ' badge-warn' : '') + '">' + esc(claimStatusLabel(c.status)) + '</span>' +
    '<div class="item-meta">' + esc(c.date) + ' · ' +
    (hideAmt ? esc(t('amountsHidden')) : esc(C.fmtMoney(c.amount, state.org.currency))) +
    (c.purpose ? ' · ' + esc(c.purpose) : '') +
    (c.eventTitle ? ' · ' + esc(c.eventTitle) : '') +
    (c.receiptNo ? ' · ' + esc(t('receiptNo')) + ' ' + esc(c.receiptNo) : '') +
    (settle.advance ? ' · ' + esc(t('advanceAmount')) + ' ' +
      esc(C.fmtMoney(settle.advance, state.org.currency)) + ' · ' + esc(t('settlement')) + ' ' +
      esc(t(settle.direction === 'top-up' ? 'settleTopUp' :
        settle.direction === 'refund' ? 'settleRefund' : 'settleDone')) + ' ' +
      esc(C.fmtMoney(Math.abs(settle.diff), state.org.currency)) : '') +
    (c.decisionReason ? '<br>' + esc(t('decisionReason')) + '：' + esc(c.decisionReason) : '') +
    '</div></div><div class="row">' + btns + '</div></div>';
}
function viewClaims() {
  var html = '<h1>' + esc(t('claimsTitle')) + '</h1><p class="lead">' + esc(t('claimLead')) + '</p>';
  if (!can('claims', 'view')) return html + '<div class="card"><p>' + esc(t('noPermission')) + '</p></div>';
  var sum = C.claimsSummary(state, { from: '0000-01-01', to: '9999-12-31' });
  if (!isAdv()) {
    html += '<div class="notice-box">' + esc(t('generalClaimHint')) + '</div>' +
      '<div class="row" style="margin-bottom:1.1rem"><button class="btn btn-primary btn-big" id="addClaimBtn" type="button">＋ ' +
      esc(t('addClaim')) + '</button></div>';
  } else {
    html += '<div class="grid grid-3">' +
      statCard(t('pendingApproval'), sum.pendingApproval, 'claims') +
      statCard(t('pendingPayment'), sum.pendingPayment, 'claims') +
      statCard(t('mClaimPaidAmt'), C.fmtMoney(sum.paidAmt, state.org.currency), 'claims') + '</div>' +
      '<div class="card"><div class="row">' +
      '<select id="claimStatusSel" aria-label="' + esc(t('status')) + '"><option value="">' +
      esc(t('allStatuses')) + '</option>' +
      ['draft', 'submitted', 'leaderApproved', 'financeChecked', 'approved', 'paid',
        'completed', 'returned', 'rejected'].map(function (st) {
        return '<option value="' + st + '"' + (st === claimStatusFilter ? ' selected' : '') +
          '>' + esc(claimStatusLabel(st)) + '</option>';
      }).join('') + '</select>' +
      '<button class="btn btn-primary" id="addClaimBtn" type="button">＋ ' + esc(t('addClaim')) + '</button>' +
      '<button class="btn" id="claimAccountingBtn" type="button">' + esc(t('accountingCSV')) + '</button>' +
      '<button class="btn" id="claimPayListBtn" type="button">' + esc(t('printPayList')) + '</button>' +
      '<button class="btn" id="claimSettingsBtn" type="button">' + esc(t('settingsTitle')) + '</button>' +
      '</div><p class="item-meta">' + esc(t('ocrNote')) + '</p></div>';
  }
  var list = (state.claims || []).filter(function (c) {
    return !claimStatusFilter || c.status === claimStatusFilter;
  }).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  html += '<div class="card">' + (list.map(claimRowHtml).join('') ||
    '<p>' + esc(t('noData')) + '</p>') + '</div>';
  return html;
}
function compressPhoto(file, cb) {
  var img = new Image();
  var url = URL.createObjectURL(file);
  img.onload = function () {
    var max = 800;
    var scale = Math.min(1, max / Math.max(img.width, img.height));
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    cb(canvas.toDataURL('image/jpeg', 0.7));
  };
  img.onerror = function () { URL.revokeObjectURL(url); cb(''); };
  img.src = url;
}
function openClaimForm(c) {
  if (!needPerm('claims', 'edit')) return;
  c = c || { claimant: actor(), date: C.todayStr(), category: 'supplies',
    amount: '', purpose: '', eventId: '', assetId: '', receiptNo: '',
    payMethod: 'self', advanceAmount: '', receiptPhoto: '' };
  var evOpts = [{ value: '', label: '—' }].concat(sortedEvents().map(function (e) {
    return { value: e.id, label: e.date + ' ' + e.title };
  }));
  var assetOpts = [{ value: '', label: '—' }].concat((state.assets || []).map(function (a) {
    return { value: a.id, label: a.code + ' ' + a.name };
  }));
  var cats = C.CLAIM_CATEGORIES.concat(state.settings.claimCategories || []);
  var photoData = c.receiptPhoto || '';
  var form = openModal(c.id ? t('edit') + ' · ' + (c.claimNo || '') : t('addClaim'),
    '<div class="form-grid">' +
    field(t('claimant') + ' *', 'claimant', c.claimant, 'required') +
    field(t('date'), 'date', c.date, 'type="date"') +
    selectField(t('claimCategory'), 'category', cats.map(function (cat) {
      return { value: cat, label: claimCatLabel(cat) };
    }), c.category) +
    field(t('customCategory'), 'customCategory', '') +
    field(t('claimAmount') + ' *', 'amount', c.amount, 'type="number" min="0" step="0.01" required') +
    selectField(t('relatedEvent'), 'eventId', evOpts, c.eventId) +
    selectField(t('relatedAsset'), 'assetId', assetOpts, c.assetId) +
    field(t('receiptNo'), 'receiptNo', c.receiptNo) +
    selectField(t('payMethodClaim'), 'payMethod', [
      { value: 'self', label: t('paySelf') },
      { value: 'orgCard', label: t('payOrgCard') },
      { value: 'advance', label: t('payAdvance') }], c.payMethod || 'self') +
    field(t('advanceAmount'), 'advanceAmount', c.advanceAmount, 'type="number" min="0" step="0.01"') +
    '</div>' + areaField(t('purpose'), 'purpose', c.purpose) +
    '<label class="field"><span>' + esc(t('receiptPhoto')) + '</span>' +
    '<input type="file" id="claimPhotoFile" accept="image/*" capture="environment"></label>' +
    '<div id="claimPhotoPreview">' + (photoData
      ? '<img src="' + photoData + '" alt="" class="receipt-thumb">' : '') + '</div>' +
    '<p class="item-meta">' + esc(t('photoNote')) + '</p>' +
    '<label class="check-field"><input type="checkbox" name="submitNow"> ' +
    esc(t('submitClaim')) + '</label>',
    function (d) {
      if (!d.claimant || !(C.num(d.amount) > 0)) { toast(t('required')); return false; }
      var category = d.customCategory ? d.customCategory : d.category;
      if (d.customCategory &&
          (state.settings.claimCategories || []).indexOf(d.customCategory) < 0) {
        if (!state.settings.claimCategories) state.settings.claimCategories = [];
        state.settings.claimCategories.push(d.customCategory);
      }
      var ev = d.eventId ? eventById(d.eventId) : null;
      var data = { claimant: d.claimant,
        claimantUserId: curUser() && d.claimant === curUser().name ? curUser().id : '',
        date: d.date, category: category, amount: C.round2(C.num(d.amount)),
        purpose: d.purpose, eventId: d.eventId, eventTitle: ev ? ev.title : '',
        assetId: d.assetId, receiptNo: d.receiptNo, payMethod: d.payMethod,
        advanceAmount: C.round2(C.num(d.advanceAmount)), receiptPhoto: photoData };
      var warnings = [];
      var dup = C.duplicateClaimWarnings(state,
        Object.assign({ id: c.id || '' }, data));
      if (dup.length) warnings.push(t('duplicateWarn'));
      var budget = C.budgetStatus(state, category, d.eventId, c.id ? 0 : data.amount);
      if (budget.hasBudget && budget.over)
        warnings.push(t('budgetWarn') + ' ' + budget.pct + '% (' +
          C.fmtMoney(budget.used, state.org.currency) + '/' +
          C.fmtMoney(budget.limit, state.org.currency) + ')');
      if (!data.receiptNo && !data.receiptPhoto) warnings.push(t('noReceiptWarn'));
      function saveClaim() {
        var claim;
        if (c.id) { Object.assign(c, data); claim = c; }
        else {
          claim = Object.assign({ id: C.uid('claim'),
            claimNo: C.nextClaimNo(state), status: 'draft', audit: [],
            createdAt: new Date().toISOString() }, data);
          state.claims.push(claim);
          C.logClaim(claim, actor() || data.claimant, 'create', '');
        }
        if (d.submitNow) {
          var res = C.transitionClaim(state, claim.id, 'submit',
            { actor: actor() || data.claimant });
          if (!res.ok) { toast(t('error')); }
        }
        save(); render(); toast(t('saved'));
      }
      if (warnings.length) {
        confirmAction(warnings.join('\n'), saveClaim, t('confirmExport'));
      } else saveClaim();
    });
  var pf = $('#claimPhotoFile', form);
  if (pf) pf.onchange = function () {
    if (!pf.files[0]) return;
    compressPhoto(pf.files[0], function (dataUrl) {
      photoData = dataUrl;
      var prev = $('#claimPhotoPreview', form);
      if (prev) prev.innerHTML = dataUrl
        ? '<img src="' + dataUrl + '" alt="" class="receipt-thumb">' : '';
    });
  };
}
function openClaimSettings() {
  var budgets = state.settings.budgets || {};
  var budgetText = Object.keys(budgets).map(function (k) {
    return k.replace(/^cat:/, '') + '=' + budgets[k];
  }).join('\n');
  openModal(t('claimsTitle') + ' · ' + t('settingsTitle'),
    field(t('dualThreshold'), 'dualApprovalThreshold',
      state.settings.dualApprovalThreshold || 500, 'type="number" min="0"') +
    areaField(t('budgetSettings'), 'budgets', budgetText),
    function (d) {
      state.settings.dualApprovalThreshold = Math.max(0, C.num(d.dualApprovalThreshold));
      var out = {};
      String(d.budgets || '').split('\n').forEach(function (line) {
        var i = line.lastIndexOf('=');
        if (i <= 0) return;
        var k = line.slice(0, i).trim(), v = C.num(line.slice(i + 1));
        if (k && v > 0) out[k.indexOf('event:') === 0 ? k : 'cat:' + k] = v;
      });
      state.settings.budgets = out;
      save(); render(); toast(t('saved'));
    });
}
function printClaim(c) {
  var settle = C.advanceSettlement(c);
  printHtml(t('printClaim') + ' ' + (c.claimNo || ''),
    '<table><tbody>' +
    [[t('claimant'), c.claimant], [t('date'), c.date],
     [t('claimCategory'), claimCatLabel(c.category)],
     [t('claimAmount'), C.fmtMoney(c.amount, state.org.currency)],
     [t('purpose'), c.purpose || ''], [t('relatedEvent'), c.eventTitle || ''],
     [t('receiptNo'), c.receiptNo || ''], [t('status'), claimStatusLabel(c.status)],
     [t('advanceAmount'), C.fmtMoney(settle.advance, state.org.currency)],
     [t('settlement'), C.fmtMoney(settle.diff, state.org.currency)],
     [t('paidDate'), c.paidDate || ''], [t('paidBy'), c.paidBy || '']
    ].map(function (r) {
      return '<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>';
    }).join('') + '</tbody></table>' +
    (c.receiptPhoto ? '<p><img src="' + c.receiptPhoto + '" style="max-width:320px"></p>' : '') +
    '<p>' + esc(t('claimLead')) + '</p>');
}
/* ---------- users & permissions UI ---------- */
function usersHtml() {
  var u = curUser();
  var html = '<div class="card"><h2 style="margin-top:0">' + esc(t('usersTitle')) + '</h2>' +
    '<p class="item-meta">' + esc(t('usersLead')) + '<br>' + esc(t('pinExportNote')) + '</p>' +
    '<p>' + esc(t('currentUser')) + '：<strong>' +
    esc(u ? u.name + '（' + roleLabel(u.role) + '）' : t('singleUserMode')) + '</strong></p>';
  html += ((state.users || []).map(function (x) {
    return '<div class="list-item"><div><span class="item-title">' + esc(x.name) + '</span> ' +
      '<span class="badge">' + esc(roleLabel(x.role)) + '</span>' +
      (x.disabled ? ' <span class="badge badge-warn">' + esc(t('userDisabled')) + '</span>' : '') +
      '<div class="item-meta">' + (x.lastLoginAt
        ? esc(x.lastLoginAt.slice(0, 16).replace('T', ' ')) : '') + '</div></div>' +
      '<div class="row"><button class="btn btn-sm btn-primary" data-switchuser="' + x.id +
      '" type="button">' + esc(t('switchUser')) + '</button>' +
      '<button class="btn btn-sm" data-permuser="' + x.id + '" type="button">' + esc(t('permMatrix')) + '</button>' +
      '<button class="btn btn-sm" data-resetpin="' + x.id + '" type="button">' + esc(t('resetPin')) + '</button>' +
      '<button class="btn btn-sm" data-toggleuser="' + x.id + '" type="button">' +
      esc(x.disabled ? t('enableUser') : t('disableUser')) + '</button></div></div>';
  }).join('') || '<p>' + esc(t('singleUserMode')) + '</p>');
  html += '<div class="row" style="margin-top:1rem"><button class="btn btn-primary" id="addUserBtn" type="button">＋ ' +
    esc(t('addUser')) + '</button></div>';
  var audit = (state.loginAudit || []).slice(-15).reverse();
  if (audit.length) {
    html += '<h3>' + esc(t('loginAudit')) + '</h3>' + audit.map(function (x) {
      return '<div class="item-meta">' + esc(x.at.slice(0, 16).replace('T', ' ')) +
        ' · ' + esc(x.name) + ' · ' + esc(x.action) + '</div>';
    }).join('');
  }
  return html + '</div>';
}
function adminGate(fn) {
  var admins = (state.users || []).filter(function (x) {
    return x.role === 'admin' && !x.disabled && x.pinHash;
  });
  var u = curUser();
  if (!admins.length || (u && u.role === 'admin')) { fn(); return; }
  openModal(t('adminPinRequired'),
    field('PIN', 'adminPin', '', 'type="password" inputmode="numeric"'),
    function (d) {
      var ok = admins.some(function (x) { return C.verifyUserPin(x, d.adminPin); });
      if (!ok) { toast(t('pinWrong')); return false; }
      fn();
    });
}
function openUserForm() {
  openModal(t('addUser'),
    field(t('userName') + ' *', 'name', '', 'required') +
    selectField(t('role'), 'role', Object.keys(C.ROLE_TEMPLATES).map(function (r) {
      return { value: r, label: roleLabel(r) };
    }), 'secretary') +
    field(t('userPin'), 'pin', '', 'type="password" inputmode="numeric" maxlength="8"'),
    function (d) {
      if (!d.name) { toast(t('required')); return false; }
      if (d.pin && !/^\d{4,8}$/.test(d.pin)) { toast(t('required')); return false; }
      state.users.push(C.makeUser(d.name, d.role, d.pin));
      save(); render(); toast(t('saved'));
    });
}
function switchToUser(x) {
  function doSwitch() {
    sessionStorage.setItem('gathersteward-current-user', x.id);
    state.settings.currentUserId = x.id;
    x.lastLoginAt = new Date().toISOString();
    C.logLogin(state, x, 'login');
    unlocked = true;
    save(); render(); toast(t('currentUser') + '：' + x.name);
  }
  if (x.pinHash) {
    openModal(t('enterUserPin') + ' · ' + x.name,
      field('PIN', 'pin', '', 'type="password" inputmode="numeric" maxlength="8"'),
      function (d) {
        if (!C.verifyUserPin(x, d.pin)) { toast(t('pinWrong')); return false; }
        doSwitch();
      });
  } else doSwitch();
}
function openPermMatrix(x) {
  var perms = x.permissions || C.rolePermissions(x.role);
  var modLabels = { events: 'navEvents', checkin: 'navCheckin', members: 'navMembers',
    donations: 'navDonations', claims: 'modClaims', assets: 'modAssets',
    notices: 'navNotices', reports: 'navReports', settings: 'navSettings',
    backup: 'modBackup', rooms: 'modRooms', care: 'modCare' };
  var body = '<div class="table-wrap"><table><thead><tr><th></th>' +
    C.PERM_ACTIONS.map(function (a) {
      return '<th>' + esc(t('perm' + a.charAt(0).toUpperCase() + a.slice(1))) + '</th>';
    }).join('') + '</tr></thead><tbody>' +
    C.PERM_MODULES.map(function (m) {
      return '<tr><td>' + esc(t(modLabels[m])) + '</td>' + C.PERM_ACTIONS.map(function (a) {
        return '<td><input type="checkbox" name="perm_' + m + '_' + a + '"' +
          (perms[m] && perms[m][a] ? ' checked' : '') +
          ' aria-label="' + esc(m + ' ' + a) + '"></td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
  openModal(t('permMatrix') + ' · ' + x.name, body, function (d) {
    var out = {};
    C.PERM_MODULES.forEach(function (m) {
      out[m] = {};
      C.PERM_ACTIONS.forEach(function (a) { out[m][a] = !!d['perm_' + m + '_' + a]; });
    });
    x.permissions = out;
    save(); render(); toast(t('saved'));
  });
}
/* ---------- cloud backup (Drive / OneDrive / share / folder / encrypted) ---------- */
function cloudConfig() {
  try { return JSON.parse(localStorage.getItem(LS_CLOUD) || '{}'); }
  catch (e) { return {}; }
}
function saveCloudConfig(cfg) {
  try { localStorage.setItem(LS_CLOUD, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
}
function backupPayload(includePhotos) {
  return JSON.stringify(C.exportData(state, { includePhotos: includePhotos }), null, 2);
}
function recordAndSave(entry) {
  C.recordBackup(state, entry);
  save();
}
function shareBackupFile(name, content, type) {
  var file = new File([content], name, { type: type || 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    return navigator.share({ files: [file], title: name }).then(function () {
      recordAndSave({ destination: 'share', fileName: name, bytes: content.length });
      render(); toast(t('saved'));
    }).catch(function () { /* user cancelled */ });
  }
  download(name, content, type || 'application/json');
  recordAndSave({ destination: 'download', fileName: name, bytes: content.length });
  render(); toast(t('saved'));
  return Promise.resolve();
}
function b64encode(buf) {
  var bytes = new Uint8Array(buf), s = '';
  bytes.forEach(function (b) { s += String.fromCharCode(b); });
  return btoa(s);
}
function b64decode(str) {
  var s = atob(str), bytes = new Uint8Array(s.length);
  for (var i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes.buffer;
}
function deriveKey(password, salt) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(password),
    'PBKDF2', false, ['deriveKey']).then(function (base) {
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: 150000, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  });
}
function encryptBackup(plain, password) {
  var salt = crypto.getRandomValues(new Uint8Array(16));
  var iv = crypto.getRandomValues(new Uint8Array(12));
  return deriveKey(password, salt).then(function (key) {
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key,
      new TextEncoder().encode(plain));
  }).then(function (cipher) {
    return JSON.stringify({ app: 'GatherSteward', encrypted: true,
      version: C.VERSION, kdf: 'PBKDF2-SHA256-150k', cipher: 'AES-GCM-256',
      salt: b64encode(salt.buffer), iv: b64encode(iv.buffer),
      data: b64encode(cipher) });
  });
}
function decryptBackup(text, password) {
  var obj = JSON.parse(text);
  if (!obj.encrypted) return Promise.resolve(text);
  return deriveKey(password, new Uint8Array(b64decode(obj.salt))).then(function (key) {
    return crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(b64decode(obj.iv)) }, key,
      b64decode(obj.data));
  }).then(function (plain) { return new TextDecoder().decode(plain); });
}
function restoreFromText(text, strategy) {
  var v = C.validateImport(JSON.parse(text));
  if (!v.ok) { toast(t('error') + '：' + v.error); return false; }
  snapshot();
  var preName = C.backupFileName(C.todayStr(), false);
  download('pre-restore-' + preName, backupPayload(true), 'application/json');
  var keepLang = lang(), keepMode = mode(), keepPin = state.settings.pinHash;
  if (strategy === 'replace') state = v.state;
  else state = C.mergeImport(state, v.state, 'merge-keep-current');
  state.settings.lang = keepLang; state.settings.mode = keepMode;
  state.settings.pinHash = keepPin;
  recordAndSave({ destination: 'restore', fileName: preName, bytes: text.length });
  render(); toast(t('saved'), true);
  return true;
}
function askRestoreStrategy(text) {
  openModal(t('conflictChoice'),
    '<p class="item-meta">' + esc(t('restoreConfirm')) + '</p>' +
    selectField(t('importStrategy'), 'strategy', [
      { value: 'merge', label: t('mergeCloud') },
      { value: 'replace', label: t('restoreCloud') },
      { value: 'keep', label: t('keepLocal') }], 'merge'),
    function (d) {
      if (d.strategy === 'keep') { toast(t('saved')); return; }
      restoreFromText(text, d.strategy);
    });
}
function loadScript(src) {
  return new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = reject;
    document.head.appendChild(s);
  });
}
function googleToken() {
  var cfg = cloudConfig();
  if (!cfg.googleClientId) return Promise.reject(new Error('no-client-id'));
  if (cloudTokens.google) return Promise.resolve(cloudTokens.google);
  return loadScript('https://accounts.google.com/gsi/client').then(function () {
    return new Promise(function (resolve, reject) {
      var client = google.accounts.oauth2.initTokenClient({
        client_id: cfg.googleClientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: function (resp) {
          if (resp.access_token) {
            cloudTokens.google = resp.access_token;
            resolve(resp.access_token);
          } else reject(new Error('oauth-failed'));
        }
      });
      client.requestAccessToken();
    });
  });
}
function googleUpload(name, content) {
  return googleToken().then(function (token) {
    var boundary = 'gs' + Date.now();
    var body = '--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' +
      JSON.stringify({ name: name }) + '\r\n--' + boundary +
      '\r\nContent-Type: application/json\r\n\r\n' + content +
      '\r\n--' + boundary + '--';
    return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token,
        'Content-Type': 'multipart/related; boundary=' + boundary },
      body: body
    });
  }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    recordAndSave({ destination: 'google-drive', fileName: name, bytes: content.length });
    render(); toast(t('saved'));
  }).catch(function (e) {
    recordAndSave({ destination: 'google-drive', fileName: name,
      bytes: content.length, ok: false, detail: String(e.message || e) });
    toast(t('error') + '：' + (e.message || e));
  });
}
function googleDownloadLatest() {
  return googleToken().then(function (token) {
    var q = encodeURIComponent("name contains 'gathersteward-backup' and trashed=false");
    return fetch('https://www.googleapis.com/drive/v3/files?q=' + q +
      '&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name,modifiedTime)',
      { headers: { Authorization: 'Bearer ' + token } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.files || !j.files.length) throw new Error('no-backup-found');
        return fetch('https://www.googleapis.com/drive/v3/files/' + j.files[0].id +
          '?alt=media', { headers: { Authorization: 'Bearer ' + token } })
          .then(function (r) { return r.text(); });
      });
  }).then(function (text) { askRestoreStrategy(text); })
    .catch(function (e) { toast(t('error') + '：' + (e.message || e)); });
}
var msalApp = null;
function microsoftToken() {
  var cfg = cloudConfig();
  if (!cfg.microsoftClientId) return Promise.reject(new Error('no-client-id'));
  if (cloudTokens.microsoft) return Promise.resolve(cloudTokens.microsoft);
  return loadScript('https://alcdn.msauth.net/browser/2.38.0/js/msal-browser.min.js')
    .then(function () {
      msalApp = new msal.PublicClientApplication({
        auth: { clientId: cfg.microsoftClientId,
          redirectUri: location.origin + location.pathname }
      });
      return msalApp.initialize ? msalApp.initialize() : null;
    }).then(function () {
      return msalApp.loginPopup({ scopes: ['Files.ReadWrite.AppFolder'] });
    }).then(function (resp) {
      cloudTokens.microsoft = resp.accessToken;
      return resp.accessToken;
    });
}
function microsoftUpload(name, content) {
  return microsoftToken().then(function (token) {
    return fetch('https://graph.microsoft.com/v1.0/me/drive/special/approot:/' +
      encodeURIComponent(name) + ':/content', {
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json' },
      body: content
    });
  }).then(function (r) {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    recordAndSave({ destination: 'onedrive', fileName: name, bytes: content.length });
    render(); toast(t('saved'));
  }).catch(function (e) {
    recordAndSave({ destination: 'onedrive', fileName: name,
      bytes: content.length, ok: false, detail: String(e.message || e) });
    toast(t('error') + '：' + (e.message || e));
  });
}
function microsoftDownloadLatest() {
  return microsoftToken().then(function (token) {
    return fetch('https://graph.microsoft.com/v1.0/me/drive/special/approot/children?' +
      '$orderby=lastModifiedDateTime desc&$top=20',
      { headers: { Authorization: 'Bearer ' + token } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var f = (j.value || []).find(function (x) {
          return x.name.indexOf('gathersteward-backup') === 0;
        });
        if (!f) throw new Error('no-backup-found');
        return fetch('https://graph.microsoft.com/v1.0/me/drive/items/' + f.id + '/content',
          { headers: { Authorization: 'Bearer ' + token } })
          .then(function (r) { return r.text(); });
      });
  }).then(function (text) { askRestoreStrategy(text); })
    .catch(function (e) { toast(t('error') + '：' + (e.message || e)); });
}
function cloudHtml() {
  var cfg = cloudConfig();
  var hist = (state.backupHistory || []).slice(-10).reverse();
  return '<div class="card"><h2 style="margin-top:0">' + esc(t('cloudTitle')) + '</h2>' +
    '<p class="item-meta">' + esc(t('cloudLead')) + '</p>' +
    '<div class="row"><button class="btn btn-primary" id="shareBackupBtn" type="button">' +
    esc(t('shareBackup')) + ' / ' + esc(t('saveToFiles')) + '</button>' +
    '<button class="btn" id="encryptedBackupBtn" type="button">' + esc(t('encryptedBackup')) + '</button>' +
    '<label class="btn" style="display:inline-flex;align-items:center">' + esc(t('backupImport')) +
    '<input type="file" id="importEncryptedFile" accept=".json,.gsbak,application/json" hidden></label>' +
    (window.showDirectoryPicker
      ? '<button class="btn" id="pickFolderBtn" type="button">' + esc(t('pickFolder')) + '</button>' : '') +
    '</div><p class="item-meta">' + esc(t('fileAccessNote')) + ' ' + esc(t('encryptNote')) + '</p>' +
    checkField(t('includePhotos'), 'includePhotos', true) +
    '<div class="form-grid">' +
    field('Google ' + t('clientId'), 'googleClientId', cfg.googleClientId || '') +
    field('Microsoft ' + t('clientId'), 'microsoftClientId', cfg.microsoftClientId || '') +
    '</div><div class="row"><button class="btn" id="saveCloudCfgBtn" type="button">' + esc(t('save')) + '</button>' +
    '<span class="badge">' + esc(cfg.googleClientId || cfg.microsoftClientId
      ? t('cloudConnected') + ' (Client ID)' : t('cloudNotConnected')) + '</span></div>' +
    '<p class="item-meta">' + esc(t('cloudGuideGoogle')) + '<br>' + esc(t('cloudGuideMs')) +
    '<br>' + esc(t('cloudUnverified')) + '</p>' +
    '<div class="row">' +
    '<button class="btn" id="googleUploadBtn" type="button">' + esc(t('connectGoogle')) + ' · ' + esc(t('uploadBackup')) + '</button>' +
    '<button class="btn" id="googleDownloadBtn" type="button">' + esc(t('downloadBackup')) + ' (Google)</button>' +
    '<button class="btn" id="msUploadBtn" type="button">' + esc(t('connectMicrosoft')) + ' · ' + esc(t('uploadBackup')) + '</button>' +
    '<button class="btn" id="msDownloadBtn" type="button">' + esc(t('downloadBackup')) + ' (OneDrive)</button>' +
    '<button class="btn btn-danger" id="cloudDisconnectBtn" type="button">' + esc(t('disconnect')) + '</button></div>' +
    checkField(t('autoBackup'), 'cloudAutoBackup', !!state.settings.cloudAutoBackup) +
    field(t('keepN'), 'backupKeepN', state.settings.backupKeepN || 7, 'type="number" min="1" max="50"') +
    (hist.length ? '<h3>' + esc(t('backupHistory')) + '</h3>' + hist.map(function (h) {
      return '<div class="item-meta">' + esc(h.at.slice(0, 16).replace('T', ' ')) + ' · ' +
        esc(h.destination) + ' · ' + esc(h.fileName) + ' · ' + h.bytes + ' B · ' +
        (h.ok ? '✓' : '✗ ' + esc(h.detail)) + '</div>';
    }).join('') : '') + '</div>';
}
function mobileHtml() {
  return '<div class="card"><h2 style="margin-top:0">' + esc(t('installTitle')) + '</h2>' +
    '<p class="item-meta">' + esc(t('installIOS')) + '<br>' + esc(t('installAndroid')) +
    '<br>' + esc(t('mobileGuide')) + '<br>' + esc(t('scanLimitNote')) + '</p>' +
    '<p class="item-meta" id="onlineStatus">' +
    esc(navigator.onLine ? t('onlineNow') : t('offlineNow')) + '</p>' +
    (deferredInstall
      ? '<button class="btn btn-primary" id="installBtn" type="button">' + esc(t('installTitle')) + '</button>'
      : '') + '</div>';
}

/* ---------- gentle pop-ups + bell + bottom nav ---------- */
var LS_POPUP = 'gathersteward-popup-v1';
var popupQueue = [], popupShowing = null, popupTimer = null;
function popupState() {
  try {
    return JSON.parse(localStorage.getItem(LS_POPUP) || '{}');
  } catch (e) { return {}; }
}
function savePopupState(ps) {
  try { localStorage.setItem(LS_POPUP, JSON.stringify(ps)); } catch (e) { /* ignore */ }
}
var POPUP_TITLES = { 'backup-overdue': 'popupBackupOverdue',
  'claims-pending': 'popupClaimsPending', 'claim-returned': 'popupClaimReturned',
  'asset-overdue': 'popupAssetOverdue', 'warranty': 'popupWarranty',
  'low-stock': 'popupLowStock', 'swap-pending': 'popupSwapPending',
  'waitlist': 'popupWaitlist', 'pickup-unverified': 'popupPickup',
  'cloud-backup-failed': 'popupCloudFailed', 'integrity': 'popupIntegrity',
  'guide-install': 'guideInstall', 'guide-users': 'guideUsers',
  'guide-cloud': 'guideCloud', 'room-pending': 'popupRoomPending',
  'birthdays': 'popupBirthdays', 'absence-followup': 'popupAbsence' };
function popupTitle(item) {
  return t(POPUP_TITLES[item.kind] || 'bellTitle') +
    (item.count ? '（' + item.count + '）' : '') +
    (item.detail ? '：' + item.detail : '');
}
function guidePopups() {
  var ps = popupState(), done = ps.guidesDone || {}, out = [];
  var standalone = window.matchMedia &&
    window.matchMedia('(display-mode: standalone)').matches;
  if (!done.install && !standalone)
    out.push({ kind: 'guide-install', refId: 'install', severity: 'normal', view: 'settings' });
  if (!done.users && !(state.users || []).length)
    out.push({ kind: 'guide-users', refId: 'users', severity: 'normal', view: 'settings' });
  var cfg = cloudConfig();
  if (!done.cloud && !cfg.googleClientId && !cfg.microsoftClientId)
    out.push({ kind: 'guide-cloud', refId: 'cloud', severity: 'normal', view: 'settings' });
  return out;
}
function checkPopups() {
  var ps = popupState();
  ps.seen = ps.seen || {}; ps.snoozed = ps.snoozed || {};
  ps.dismissedToday = ps.dismissedToday || {};
  var items = C.collectPopups(state, C.todayStr()).concat(guidePopups());
  var filtered = C.filterPopups(items, { user: curUser(),
    settings: state.settings, seen: ps.seen, snoozed: ps.snoozed,
    dismissedToday: ps.dismissedToday, today: C.todayStr() });
  var badge = $('#bellBadge');
  var total = filtered.show.length + filtered.bellOnly.length;
  if (badge) { badge.textContent = total; badge.hidden = !total; }
  filtered.show.forEach(function (item) {
    if (!popupQueue.some(function (q) { return C.popupKey(q) === C.popupKey(item); }) &&
        (!popupShowing || C.popupKey(popupShowing) !== C.popupKey(item)))
      popupQueue.push(item);
  });
  showNextPopup();
  return filtered;
}
function showNextPopup() {
  if (popupShowing || !popupQueue.length) return;
  var item = popupQueue.shift();
  popupShowing = item;
  var ps = popupState();
  ps.seen = ps.seen || {};
  ps.seen[C.popupKey(item)] = Date.now();
  savePopupState(ps);
  var root = $('#popupRoot');
  if (!root) { popupShowing = null; return; }
  root.innerHTML = '<div class="popup-card" role="status" aria-live="polite">' +
    '<div class="popup-title">' + esc(popupTitle(item)) + '</div>' +
    '<div class="row">' +
    '<button class="btn btn-sm btn-primary" id="popupOpenBtn" type="button">' + esc(t('popupOpen')) + '</button>' +
    '<button class="btn btn-sm" id="popupSnoozeBtn" type="button">' + esc(t('popupSnooze')) + '</button>' +
    '<button class="btn btn-sm" id="popupDismissBtn" type="button">' + esc(t('popupDismissToday')) + '</button>' +
    '<button class="btn btn-sm" id="popupCloseBtn" type="button" aria-label="' + esc(t('close')) + '">✕</button>' +
    '</div></div>';
  function closePopup() {
    root.innerHTML = '';
    popupShowing = null;
    clearTimeout(popupTimer);
    document.removeEventListener('keydown', escHandler);
    showNextPopup();
  }
  function escHandler(e) { if (e.key === 'Escape') closePopup(); }
  document.addEventListener('keydown', escHandler);
  $('#popupCloseBtn').onclick = closePopup;
  $('#popupOpenBtn').onclick = function () {
    var ps2 = popupState();
    if (item.kind.indexOf('guide-') === 0) {
      ps2.guidesDone = ps2.guidesDone || {};
      ps2.guidesDone[item.refId] = true; savePopupState(ps2);
    }
    closePopup();
    if (item.view) { view = item.view; render(); }
  };
  $('#popupSnoozeBtn').onclick = function () {
    var ps2 = popupState();
    ps2.snoozed = ps2.snoozed || {};
    ps2.snoozed[C.popupKey(item)] = Date.now() + 4 * 3600 * 1000;
    savePopupState(ps2); closePopup(); checkPopups();
  };
  $('#popupDismissBtn').onclick = function () {
    var ps2 = popupState();
    ps2.dismissedToday = ps2.dismissedToday || {};
    ps2.dismissedToday[C.popupKey(item)] = C.todayStr();
    if (item.kind.indexOf('guide-') === 0) {
      ps2.guidesDone = ps2.guidesDone || {};
      ps2.guidesDone[item.refId] = true;
    }
    savePopupState(ps2); closePopup(); checkPopups();
  };
  var openBtn = $('#popupOpenBtn');
  if (openBtn && !state.settings.reducedMotion) openBtn.focus();
  if (item.severity !== 'important') {
    popupTimer = setTimeout(closePopup, 15000);
  }
}
function openNotificationCenter() {
  var ps = popupState();
  var items = C.collectPopups(state, C.todayStr()).concat(guidePopups())
    .filter(function (item) {
      return !item.module || can(item.module, 'view');
    });
  openModal(t('bellTitle'),
    items.length ? items.map(function (item, i) {
      return '<div class="list-item"><div>' + esc(popupTitle(item)) + '</div>' +
        '<button class="btn btn-sm btn-primary" data-notifopen="' + i +
        '" type="button">' + esc(t('popupOpen')) + '</button></div>';
    }).join('') : '<p>' + esc(t('noNotifications')) + '</p>',
    function () { return true; });
  var submit = $('#modalForm button[type="submit"]');
  if (submit) submit.textContent = t('close');
  $all('[data-notifopen]').forEach(function (b) {
    b.onclick = function () {
      var item = items[+b.dataset.notifopen];
      closeModal();
      if (item && item.view) { view = item.view; render(); }
    };
  });
}
function renderBottomNav() {
  var el = $('#bottomNav');
  if (!el) return;
  var items = [
    { id: 'today', label: t('navToday'), icon: '🏠' },
    { id: 'events', label: t('navEvents'), icon: '📅' },
    { id: '__scan', label: t('quickScan'), icon: '📷', center: true },
    { id: 'assets', label: t('navAssets'), icon: '🧰' },
    { id: '__more', label: t('navMore'), icon: '☰' }
  ];
  el.innerHTML = items.map(function (it) {
    return '<button type="button" class="bottom-nav-btn' + (it.center ? ' bottom-nav-center' : '') +
      '" data-bottomnav="' + it.id + '"' +
      (view === it.id ? ' aria-current="page"' : '') +
      '><span class="bottom-nav-icon" aria-hidden="true">' + it.icon + '</span>' +
      '<span>' + esc(it.label) + '</span></button>';
  }).join('');
  $all('[data-bottomnav]', el).forEach(function (b) {
    b.onclick = function () {
      var id = b.dataset.bottomnav;
      if (id === '__scan') { startScanGeneric(null, t('scanCenter')); return; }
      if (id === '__more') { openMoreMenu(); return; }
      view = id; render();
    };
  });
}
function openMoreMenu() {
  var nav = NAV.filter(function (n) { return isAdv() || !n.adv; });
  openModal(t('navMore'), '<div class="more-grid">' + nav.map(function (n) {
    return '<button class="btn btn-big" data-moreview="' + n.id + '" type="button">' +
      esc(t(n.key)) + '</button>';
  }).join('') + '</div>', function () { return true; });
  var submit = $('#modalForm button[type="submit"]');
  if (submit) submit.textContent = t('close');
  $all('[data-moreview]').forEach(function (b) {
    b.onclick = function () { closeModal(); view = b.dataset.moreview; render(); };
  });
}
window.addEventListener('online', function () { toast(t('onlineNow')); checkPopups(); });
window.addEventListener('offline', function () { toast(t('offlineNow')); });

/* ================= v1.4.0 rooms / kiosk / learn / finance / care / privacy / update ================= */
var roomViewMode = 'week', roomAnchor = '';
var faqQuery = '';
var kioskEventId = '', kioskMsg = '', kioskTimer = null;
var VERSION_URL = 'https://raw.githubusercontent.com/matthewksc1219/gathersteward/main/version.json';

function mondayOf(dateStr) {
  var p = dateStr.split('-');
  var d = new Date(+p[0], +p[1] - 1, +p[2]);
  var dow = (d.getDay() + 6) % 7;
  return C.addDays(dateStr, -dow);
}
function viewRooms() {
  if (!roomAnchor) roomAnchor = C.todayStr();
  var from, to;
  if (roomViewMode === 'month') {
    from = roomAnchor.slice(0, 7) + '-01';
    var p = roomAnchor.split('-');
    to = C.todayStr(new Date(+p[0], +p[1], 0));
  } else { from = mondayOf(roomAnchor); to = C.addDays(from, 6); }
  var entries = C.roomCalendarEntries(state, from, to);
  var html = '<h1>' + esc(t('roomsTitle')) + '</h1><p class="lead">' +
    esc(t('roomsLead')) + '</p>';
  html += '<div class="card"><div class="row">' +
    '<button class="btn btn-primary" id="addRoomBtn" type="button">＋ ' + esc(t('addRoom')) + '</button>' +
    '<button class="btn btn-accent" id="addBookingBtn" type="button">＋ ' + esc(t('addBooking')) + '</button>' +
    '<button class="btn" data-roommode="week" aria-pressed="' + (roomViewMode === 'week') + '" type="button">' + esc(t('weekView')) + '</button>' +
    '<button class="btn" data-roommode="month" aria-pressed="' + (roomViewMode === 'month') + '" type="button">' + esc(t('monthView')) + '</button>' +
    '<button class="btn" id="roomPrevBtn" type="button">◀ ' + esc(t('prevPeriod')) + '</button>' +
    '<button class="btn" id="roomNextBtn" type="button">' + esc(t('nextPeriod')) + ' ▶</button>' +
    '<button class="btn" id="printWeekBtn" type="button">' + esc(t('printWeekTable')) + '</button></div>' +
    '<p class="item-meta">' + esc(from) + ' ~ ' + esc(to) + '</p>' +
    ((state.rooms || []).length ? (state.rooms || []).map(function (r) {
      return '<span class="badge">' + esc(r.name) +
        (r.capacity ? ' · ' + r.capacity + esc(t('people')) : '') + '</span> ' +
        '<button class="btn btn-sm btn-danger" data-delroom="' + r.id + '" type="button" aria-label="' +
        esc(t('delete') + ' ' + r.name) + '">✕</button> ';
    }).join('') : '<p>' + esc(t('noRooms')) + '</p>') + '</div>';
  var byDay = {};
  entries.forEach(function (e) { (byDay[e.date] = byDay[e.date] || []).push(e); });
  var days = [];
  for (var d = from; d <= to; d = C.addDays(d, 1)) days.push(d);
  html += '<div class="grid grid-2">' + days.map(function (day) {
    var list = byDay[day] || [];
    return '<section class="card" aria-label="' + esc(day) + '"><h2 style="margin-top:0">' +
      esc(day) + '</h2>' + (list.map(function (e) {
        return '<div class="list-item"><div><span class="item-title">' + esc(e.room) +
          '</span> <span class="badge' + (e.status === 'pending' ? ' badge-warn' : ' badge-ok') + '">' +
          esc(e.kind === 'event' ? t('eventOccupies') :
            t(e.status === 'pending' ? 'bookingPending' : 'bookingConfirmed')) + '</span>' +
          '<div class="item-meta">' + esc(e.time) + '–' + esc(e.endTime || '') + ' · ' +
          esc(e.title) + (e.bookedBy ? ' · ' + esc(e.bookedBy) : '') + '</div></div>' +
          (e.status === 'pending' && can('rooms', 'approve')
            ? '<div class="row"><button class="btn btn-sm btn-primary" data-roomapprove="' + e.id +
              '" type="button">' + esc(t('approve')) + '</button>' +
              '<button class="btn btn-sm btn-danger" data-roomreject="' + e.id +
              '" type="button">' + esc(t('reject')) + '</button></div>' : '') +
          '</div>';
      }).join('') || '<p class="item-meta">' + esc(t('noData')) + '</p>') + '</section>';
  }).join('') + '</div>';
  return html;
}
function openRoomForm() {
  openModal(t('addRoom'),
    field(t('roomName') + ' *', 'name', '', 'required') +
    '<div class="form-grid">' + field(t('roomFloor'), 'floor', '') +
    field(t('roomCapacity'), 'capacity', '', 'type="number" min="0"') + '</div>',
    function (d) {
      if (!d.name) { toast(t('required')); return false; }
      state.rooms = state.rooms || [];
      state.rooms.push({ id: C.uid('roomdef'), name: d.name, floor: d.floor,
        capacity: Math.max(0, parseInt(d.capacity, 10) || 0) });
      save(); render(); toast(t('saved'));
    });
}
function openBookingForm() {
  var roomOpts = (state.rooms || []).map(function (r) {
    return { value: r.id, label: r.name };
  });
  openModal(t('addBooking'),
    (roomOpts.length ? selectField(t('roomName'), 'roomId', roomOpts, roomOpts[0].value)
      : field(t('roomName') + ' *', 'roomName', '', 'required')) +
    field(t('bookingTitle') + ' *', 'title', '', 'required') +
    '<div class="form-grid">' +
    field(t('date'), 'date', C.todayStr(), 'type="date" required') +
    field(t('startTime'), 'time', '10:00', 'type="time" required') +
    field(t('endTime'), 'endTime', '11:00', 'type="time"') +
    field(t('bookedBy'), 'bookedBy', actor()) + '</div>' +
    areaField(t('note'), 'note', ''),
    function (d) {
      var room = (state.rooms || []).find(function (r) { return r.id === d.roomId; });
      var res = C.addRoomBooking(state, { roomId: d.roomId || '',
        roomName: room ? room.name : (d.roomName || ''), title: d.title,
        date: d.date, time: d.time, endTime: d.endTime || d.time,
        bookedBy: d.bookedBy, note: d.note,
        approved: can('rooms', 'approve') && !state.settings.roomApproval });
      if (!res.ok) {
        toast(res.error === 'conflict' ? '⚠ ' + t('roomConflict') + '：' +
          res.conflicts.map(function (c) { return c.title + ' ' + c.time; }).join('、')
          : t('required'));
        return false;
      }
      save(); render(); toast(t('saved'));
    });
}

/* ---- kiosk ---- */
function kioskResetIdle() {
  clearTimeout(kioskTimer);
  var sec = Math.max(15, state.settings.kioskIdleSec || 60);
  kioskTimer = setTimeout(function () {
    kioskMsg = ''; if (view === 'kiosk') render();
  }, sec * 1000);
}
function viewKiosk() {
  var ev = eventById(kioskEventId);
  if (!ev) return '<div class="card"><p>' + esc(t('noData')) + '</p></div>';
  var stats = C.attendanceStats(state, ev.id);
  var pickups = C.pickupList(state, ev.id).filter(function (x) {
    return x.checkedIn && x.pickupStatus !== 'verified';
  });
  return '<section class="kiosk" aria-label="' + esc(t('kioskTitle')) + '">' +
    '<h1 style="font-size:2.2rem;text-align:center">' + esc(t('kioskWelcome')) + '</h1>' +
    '<p style="text-align:center;font-size:1.4rem"><strong>' + esc(ev.title) + '</strong> · ' +
    esc(ev.date) + ' ' + esc(ev.time || '') + ' · ' + esc(t('attended')) + ' ' +
    stats.attended + '/' + stats.confirmed + '</p>' +
    (kioskMsg ? '<div class="notice-box" role="status" style="text-align:center;font-size:1.5rem">' +
      esc(kioskMsg) + '</div>' : '') +
    '<div class="card"><div class="row" style="justify-content:center">' +
    '<input id="kioskCode" placeholder="GS-0001" aria-label="' + esc(t('kioskCode')) +
    '" style="flex:1;min-width:220px;font-size:1.6rem;text-align:center" autocomplete="off">' +
    '<button class="btn btn-primary btn-big" id="kioskCodeBtn" type="button">' + esc(t('present')) + '</button>' +
    '<button class="btn btn-accent btn-big" id="kioskScanBtn" type="button">📷 ' + esc(t('kioskScan')) + '</button>' +
    '</div><p class="item-meta" style="text-align:center">' + esc(t('scanLimitNote')) + '</p></div>' +
    (pickups.length ? '<div class="card"><h2 style="margin-top:0">' + esc(t('kioskPickup')) +
      '</h2>' + pickups.map(function (x) {
        return '<div class="list-item"><div><span class="item-title">' + esc(x.name) +
          '</span><div class="item-meta">' + esc(t('pickupPersons')) + '：' +
          esc(x.pickupPersons || x.childNote || '—') + '</div></div>' +
          '<button class="btn btn-primary btn-big" data-kioskpickup="' + x.regId +
          '" type="button">' + esc(t('pickupVerify')) + '</button></div>';
      }).join('') + '</div>' : '') +
    '<div class="row" style="justify-content:center;margin-top:1.5rem">' +
    '<button class="btn" id="kioskExitBtn" type="button">🔒 ' + esc(t('kioskExit')) + '</button></div></section>';
}
function kioskCheckin(code) {
  var parsed = C.parseScannedCode(code);
  var res = C.checkinByCode(state, kioskEventId, parsed.code || code);
  if (res.ok) {
    kioskMsg = '✓ ' + res.registration.name + ' — ' + t('kioskDone');
    save();
  } else {
    kioskMsg = '⚠ ' + t(res.error === 'not-registered' ? 'kioskNotReg' : 'codeNotFound');
  }
  render();
}
function exitKiosk() {
  function done() {
    kioskEventId = ''; kioskMsg = ''; clearTimeout(kioskTimer);
    view = 'checkin'; render();
  }
  var admins = (state.users || []).filter(function (u) { return u.pinHash && !u.disabled; });
  if (!state.settings.pinHash && !admins.length) { confirmAction(t('kioskExit'), done); return; }
  openModal(t('kioskExit'), field('PIN', 'pin', '',
    'type="password" inputmode="numeric" maxlength="8"'), function (d) {
    var ok = (state.settings.pinHash && C.hashPin(d.pin) === state.settings.pinHash) ||
      admins.some(function (u) { return C.verifyUserPin(u, d.pin); });
    if (!ok) { toast(t('pinWrong')); return false; }
    done();
  });
}

/* ---- learning centre ---- */
var FAQ_KEYS = [['faq1Q', 'faq1A'], ['faq2Q', 'faq2A'], ['faq3Q', 'faq3A'],
  ['faq4Q', 'faq4A'], ['faq5Q', 'faq5A'], ['faq6Q', 'faq6A']];
var TASK_KEYS = ['taskReception', 'taskSecretary', 'taskFinance', 'taskVolunteer', 'taskPastor'];
function viewLearn() {
  var q = faqQuery.toLowerCase();
  var faqs = FAQ_KEYS.filter(function (pair) {
    return !q || (t(pair[0]) + t(pair[1])).toLowerCase().indexOf(q) >= 0;
  });
  return '<h1>' + esc(t('learnTitle')) + '</h1><p class="lead">' + esc(t('learnLead')) + '</p>' +
    '<div class="card"><h2 style="margin-top:0">' + esc(t('wizardTitle')) + '</h2>' +
    '<ol><li>' + esc(t('wizardOrg')) + '</li><li>' + esc(t('wizardUsers')) + '</li><li>' +
    esc(t('wizardBackup')) + '</li><li>' + esc(t('wizardDemo')) + '</li></ol>' +
    '<div class="row"><button class="btn btn-primary btn-big" id="wizardBtn" type="button">' +
    esc(t('wizardStart')) + '</button>' +
    '<button class="btn btn-big" id="printQuickBtn" type="button">' + esc(t('printQuickCard')) +
    '</button></div></div>' +
    '<h2>' + esc(t('taskCards')) + '</h2><div class="grid grid-2">' +
    TASK_KEYS.map(function (k, i) {
      return '<div class="card"><p style="font-size:1.1rem">' + esc(t(k)) + '</p>' +
        '<button class="btn" data-readtask="' + i + '" type="button">🔊 ' +
        esc(t('readTask')) + '</button></div>';
    }).join('') + '</div>' +
    '<div class="card"><h2 style="margin-top:0">' + esc(t('faqTitle')) + '</h2>' +
    '<input id="faqSearch" placeholder="' + esc(t('faqSearch')) + '" value="' + esc(faqQuery) +
    '" aria-label="' + esc(t('faqSearch')) + '">' +
    (faqs.map(function (pair) {
      return '<details style="margin-top:1rem"><summary style="font-weight:700;cursor:pointer;min-height:44px">' +
        esc(t(pair[0])) + '</summary><p>' + esc(t(pair[1])) + '</p></details>';
    }).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>' +
    '<div class="card"><h2 style="margin-top:0">' + esc(t('knownLimits')) + '</h2><ul>' +
    ['limit1', 'limit2', 'limit3', 'limit4', 'limit5', 'limit6'].map(function (k) {
      return '<li>' + esc(t(k)) + '</li>';
    }).join('') + '</ul></div>';
}
function openWizard(step) {
  step = step || 0;
  if (step === 0) {
    openModal(t('wizardTitle') + ' · ' + t('wizardOrg'),
      selectField(t('orgType'), 'orgType', C.ORG_TYPES.map(function (ot) {
        return { value: ot, label: t('org' + ot.charAt(0).toUpperCase() + ot.slice(1)) };
      }), orgType()), function (d) {
        state.settings.orgType = d.orgType; save(); openWizard(1); return false;
      });
  } else if (step === 1) {
    openModal(t('wizardTitle') + ' · ' + t('wizardUsers'),
      '<p>' + esc(t('usersLead')) + '</p>', function () { openWizard(2); return false; });
  } else if (step === 2) {
    openModal(t('wizardTitle') + ' · ' + t('wizardBackup'),
      '<p>' + esc(t('privacyNote')) + '</p><p>' + esc(t('updateNote')) + '</p>',
      function () { openWizard(3); return false; });
  } else {
    openModal(t('wizardTitle') + ' · ' + t('wizardDemo'),
      '<p>' + esc(t('firstRun')) + '</p>' +
      checkField(t('loadDemo'), 'loadDemoNow', !C.hasAnyData(state)),
      function (d) {
        state.settings.tutorialDone = true;
        if (d.loadDemoNow) loadDemo();
        save(); closeModal(); view = 'today'; render(); toast(t('wizardDone'));
        return false;
      });
  }
  var submit = $('#modalForm button[type="submit"]');
  if (submit && step < 3) submit.textContent = t('nextPeriod');
  if (submit && step === 3) submit.textContent = t('wizardDone');
}

/* ---- finance plus (in reports) ---- */
function financeHtml() {
  if (!can('donations', 'view') && !can('claims', 'view')) return '';
  var month = C.todayStr().slice(0, 7), year = C.todayStr().slice(0, 4);
  var fin = C.budgetVsActual(state, month);
  var close = C.monthCloseChecklist(state, month);
  var arrears = C.arrearsFollowups(state, month);
  var money = function (n) { return C.fmtMoney(n, state.org.currency); };
  var closeLabels = { donationsVerified: 'closeDonations', claimsSettled: 'closeClaims',
    feesCollected: 'closeFees', backupFresh: 'closeBackup' };
  return '<div class="card"><h2 style="margin-top:0">' + esc(t('finTitle')) + ' · ' +
    esc(t('budgetVsActual')) + '（' + esc(month) + '）</h2>' +
    '<div class="grid grid-3">' +
    statCard(t('income'), money(fin.income), 'reports') +
    statCard(t('expense'), money(fin.totalExpense), 'reports') +
    statCard(t('net'), money(fin.net), 'reports') + '</div>' +
    '<p class="item-meta">' + esc(t('claimExpense')) + ' ' + esc(money(fin.claimExpense)) +
    ' · ' + esc(t('maintExpense')) + ' ' + esc(money(fin.maintenanceExpense)) + '</p>' +
    (fin.budgetRows.length ? '<div class="table-wrap"><table><thead><tr><th>' +
      esc(t('colCategory')) + '</th><th>' + esc(t('budgetVsActual')) + '</th><th>%</th></tr></thead><tbody>' +
      fin.budgetRows.map(function (r) {
        return '<tr><td>' + esc(claimCatLabel(r.category)) + '</td><td>' +
          esc(money(r.actual)) + ' / ' + esc(money(r.budget)) + '</td><td>' +
          (r.over ? '⚠ ' : '') + r.pct + '%</td></tr>';
      }).join('') + '</tbody></table></div>' : '') +
    '<h3>' + esc(t('monthClose')) + '（' + close.doneCount + '/' + close.total + '）</h3>' +
    close.items.map(function (i) {
      return '<div class="item-meta">' + (i.done ? '✓' : '○') + ' ' +
        esc(t(closeLabels[i.key])) + (i.count > 0 ? '（' + i.count + '）' : '') + '</div>';
    }).join('') +
    '<h3>' + esc(t('arrearsFollow')) + '（' + arrears.length + '）</h3>' +
    (arrears.map(function (a, i) {
      return '<div class="list-item"><div><span class="item-title">' + esc(a.name) +
        '</span>' + (a.overdue ? ' <span class="badge badge-danger">' + esc(t('feeArrears')) + '</span>' : '') +
        '<div class="item-meta">' + esc(t('feeOutstanding')) + ' ' + esc(money(a.outstanding)) +
        (a.dueDate ? ' · ' + esc(a.dueDate) : '') + '</div></div>' +
        '<button class="btn btn-sm" data-arrearsmsg="' + i + '" type="button">' +
        esc(t('copyArrearsMsg')) + '</button></div>';
    }).join('') || '<p class="item-meta">' + esc(t('noData')) + '</p>') +
    '<h3>' + esc(t('annualPack')) + ' ' + esc(year) + '</h3>' +
    '<p class="item-meta">' + esc(t('annualPackNote')) + '</p>' +
    '<button class="btn btn-primary btn-big" id="annualPackBtn" type="button">' +
    esc(t('downloadAnnual')) + '</button></div>';
}

/* ---- care ---- */
function viewCare() {
  if (!can('care', 'view'))
    return '<h1>' + esc(t('careTitle')) + '</h1><div class="card"><p>🔒 ' +
      esc(t('noPermission')) + '</p></div>';
  var absent = C.absenceFollowups(state, 3);
  var bdays = state.settings.birthdayReminders === false ? [] :
    C.upcomingBirthdays(state, 7, C.todayStr());
  var records = (state.careRecords || []).slice().sort(function (a, b) {
    return a.date < b.date ? 1 : -1;
  });
  var kindLabel = { visit: 'careVisit', call: 'careCall', prayer: 'carePrayer', other: 'careOther' };
  return '<h1>' + esc(t('careTitle')) + '</h1><p class="lead">' + esc(t('careLead')) + '</p>' +
    '<div class="card"><h2 style="margin-top:0">' + esc(t('absenceList')) + '</h2>' +
    (absent.map(function (a) {
      return '<div class="list-item"><div><span class="item-title">' + esc(a.name) +
        '</span> <span class="badge badge-warn">' + esc(t('absenceStreak')) + ' ' + a.streak +
        '</span><div class="item-meta">' + esc(a.group) + ' · ' + esc(t('lastAttended')) +
        '：' + esc(a.lastAttended || '—') + ' · ' + esc(a.lastEvent) + ' ' +
        esc(a.lastDate) + '</div></div>' +
        '<button class="btn btn-sm btn-primary" data-carefor="' + a.memberId +
        '" type="button">＋ ' + esc(t('addCare')) + '</button></div>';
    }).join('') || '<p>' + esc(t('noAbsence')) + '</p>') + '</div>' +
    '<div class="card"><h2 style="margin-top:0">🎂 ' + esc(t('birthdaysSoon')) + '</h2>' +
    (bdays.map(function (b) {
      return '<div class="list-item"><div><span class="item-title">' + esc(b.name) +
        '</span><div class="item-meta">' + esc(b.date) + '（' + esc(b.birthday) +
        '）</div></div></div>';
    }).join('') || '<p class="item-meta">' + esc(t('noData')) + '</p>') + '</div>' +
    '<div class="card"><div class="row-between"><h2 style="margin:0">' + esc(t('careTitle')) +
    '（' + records.length + '）</h2><div class="row">' +
    '<button class="btn btn-primary" id="addCareBtn" type="button">＋ ' + esc(t('addCare')) + '</button>' +
    (can('care', 'export') || !curUser()
      ? '<button class="btn" id="exportCareBtn" type="button">' + esc(t('exportCSV')) + '</button>' : '') +
    '</div></div>' +
    (records.slice(0, 200).map(function (r) {
      var m = r.memberId ? memberById(r.memberId) : null;
      return '<div class="list-item"><div><span class="item-title">' +
        esc(m ? m.name : r.name) + '</span> <span class="badge">' +
        esc(t(kindLabel[r.kind] || 'careOther')) + '</span>' +
        '<div class="item-meta">' + esc(r.date) + (r.by ? ' · ' + esc(r.by) : '') +
        (r.nextFollowUp ? ' · ' + esc(t('nextFollowUp')) + ' ' + esc(r.nextFollowUp) : '') +
        (r.note ? '<br>' + esc(r.note) : '') + '</div></div>' +
        '<button class="btn btn-sm btn-danger" data-delcare="' + r.id + '" type="button">' +
        esc(t('delete')) + '</button></div>';
    }).join('') || '<p>' + esc(t('noData')) + '</p>') + '</div>';
}
function openCareForm(memberId) {
  var opts = state.members.map(function (m) { return { value: m.id, label: m.name }; });
  openModal(t('addCare'),
    (opts.length ? selectField(t('name'), 'memberId', opts, memberId || opts[0].value)
      : field(t('name'), 'name', '')) +
    '<div class="form-grid">' +
    selectField(t('careKind'), 'kind', [
      { value: 'visit', label: t('careVisit') }, { value: 'call', label: t('careCall') },
      { value: 'prayer', label: t('carePrayer') }, { value: 'other', label: t('careOther') }], 'visit') +
    field(t('date'), 'date', C.todayStr(), 'type="date"') +
    field(t('nextFollowUp'), 'nextFollowUp', '', 'type="date"') + '</div>' +
    areaField(t('careNote'), 'note', ''),
    function (d) {
      var m = d.memberId ? memberById(d.memberId) : null;
      var res = C.addCareRecord(state, { memberId: d.memberId || '',
        name: m ? m.name : (d.name || ''), kind: d.kind, date: d.date,
        note: d.note, by: actor(), nextFollowUp: d.nextFollowUp });
      if (!res.ok) { toast(t('required')); return false; }
      save(); render(); toast(t('saved'));
    });
}

/* ---- update check + privacy (settings) ---- */
function showUpdatePopup(remote) {
  var notes = (remote.notes && (remote.notes[lang()] || remote.notes['zh-Hant'])) || '';
  var root = $('#popupRoot');
  if (!root) return;
  root.innerHTML = '<div class="popup-card" role="status" aria-live="polite">' +
    '<div class="popup-title">⬆ ' + esc(t('updateAvailable')) + ' v' + esc(remote.version) +
    '</div><div class="item-meta">' + esc(t('currentVersion')) + ' v' + esc(C.VERSION) +
    (notes ? '<br>' + esc(t('whatsNew')) + '：' + esc(notes) : '') + '</div>' +
    '<div class="row"><button class="btn btn-sm btn-primary" id="updNowBtn" type="button">' +
    esc(t('updateNow')) + '</button>' +
    '<button class="btn btn-sm" id="updLaterBtn" type="button">' + esc(t('updateLater')) + '</button>' +
    '<button class="btn btn-sm" id="updSkipBtn" type="button">' + esc(t('updateSkip')) + '</button>' +
    '<button class="btn btn-sm" id="updCloseBtn" type="button" aria-label="' + esc(t('close')) + '">✕</button></div></div>';
  function close() { root.innerHTML = ''; }
  $('#updCloseBtn').onclick = close;
  $('#updLaterBtn').onclick = function () {
    var ps = popupState(); ps.snoozed = ps.snoozed || {};
    ps.snoozed['update:' + remote.version] = Date.now() + 24 * 3600 * 1000;
    savePopupState(ps); close();
  };
  $('#updSkipBtn').onclick = function () {
    state.settings.skippedVersion = remote.version; save(); close();
  };
  $('#updNowBtn').onclick = function () {
    close();
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg) reg.update();
        setTimeout(function () { location.reload(); }, 600);
      }).catch(function () { location.reload(); });
    } else location.reload();
  };
}
function checkForUpdate(manual) {
  if (!navigator.onLine) { if (manual) toast(t('updateOffline')); return; }
  if (manual) toast(t('updateChecking'));
  fetch(VERSION_URL, { cache: 'no-store' }).then(function (res) {
    if (!res.ok) throw new Error('http');
    return res.json();
  }).then(function (remote) {
    state.settings.lastUpdateCheckAt = new Date().toISOString(); save();
    if (C.shouldShowUpdate(C.VERSION, remote, state.settings.skippedVersion)) {
      var ps = popupState();
      var snoozedUntil = (ps.snoozed || {})['update:' + remote.version] || 0;
      if (manual || snoozedUntil <= Date.now()) showUpdatePopup(remote);
    } else if (manual) toast('✓ ' + t('updateLatest') + ' v' + C.VERSION);
  }).catch(function () { if (manual) toast(t('updateOffline')); });
}
function v140SettingsHtml() {
  var s = state.settings;
  var ret = s.retentionYears || {};
  var delLog = (state.deletionAudit || []).slice(-10).reverse();
  var archLog = (state.archiveLog || []).slice(-5).reverse();
  return '<div class="card"><h2 style="margin-top:0">⬆ ' + esc(t('updateTitle')) + '</h2>' +
    '<p class="item-meta">' + esc(t('currentVersion')) + ' v' + esc(C.VERSION) + '<br>' +
    esc(t('updateNote')) + '</p>' +
    checkField(t('updateAuto'), 'updateCheck', s.updateCheck !== false) +
    '<button class="btn btn-primary" id="checkUpdateBtn" type="button">' +
    esc(t('updateCheck')) + '</button></div>' +
    '<div class="card"><h2 style="margin-top:0">🔐 ' + esc(t('privacyTitle')) + '</h2>' +
    '<p class="item-meta">' + esc(t('retentionNote')) + '</p><div class="form-grid">' +
    field(t('retentionRegs'), 'retRegs', ret.registrations == null ? 3 : ret.registrations, 'type="number" min="0" max="30"') +
    field(t('retentionCare'), 'retCare', ret.careRecords == null ? 2 : ret.careRecords, 'type="number" min="0" max="30"') +
    field(t('retentionLogin'), 'retLogin', ret.loginAudit == null ? 1 : ret.loginAudit, 'type="number" min="0" max="30"') +
    '</div><div class="row"><button class="btn" id="retentionPreviewBtn" type="button">' +
    esc(t('retentionPreviewBtn')) + '</button>' +
    '<button class="btn btn-accent" id="retentionArchiveBtn" type="button">' + esc(t('retentionArchive')) + '</button>' +
    '<button class="btn" id="retentionAnonBtn" type="button">' + esc(t('retentionAnonymize')) + '</button></div>' +
    '<div id="retentionResult"></div>' +
    '<h3>' + esc(t('memberDataExport')) + '</h3><p class="item-meta">' +
    esc(t('memberDataNote')) + '</p><div class="row">' +
    '<select id="memberExportSel" style="flex:1;min-width:200px" aria-label="' +
    esc(t('memberDataExport')) + '">' + state.members.map(function (m) {
      return '<option value="' + m.id + '">' + esc(m.name + ' ' + m.code) + '</option>';
    }).join('') + '</select>' +
    '<button class="btn" id="memberExportBtn" type="button">' + esc(t('exportCSV')) + ' JSON</button></div>' +
    (delLog.length ? '<h3>' + esc(t('deletionAudit')) + '</h3>' + delLog.map(function (x) {
      return '<div class="item-meta">' + esc(String(x.at).slice(0, 16).replace('T', ' ')) +
        ' · ' + esc(x.actor) + ' · ' + esc(x.kind) + ' · ' + esc(x.label) + '</div>';
    }).join('') : '') +
    (archLog.length ? '<h3>' + esc(t('archiveLog')) + '</h3>' + archLog.map(function (x) {
      return '<div class="item-meta">' + esc(String(x.at).slice(0, 16).replace('T', ' ')) +
        ' · ' + esc(x.mode) + ' · ' + esc(JSON.stringify(x.counts)) + '</div>';
    }).join('') : '') + '</div>' +
    '<div class="card"><h2 style="margin-top:0">' + esc(t('knownLimits')) + '</h2><ul>' +
    ['limit1', 'limit2', 'limit3', 'limit4', 'limit5', 'limit6'].map(function (k) {
      return '<li>' + esc(t(k)) + '</li>';
    }).join('') + '</ul></div>';
}
function wireV140() {
  /* rooms */
  var arb = $('#addRoomBtn'); if (arb) arb.onclick = function () {
    if (needPerm('rooms', 'edit')) openRoomForm();
  };
  var abb = $('#addBookingBtn'); if (abb) abb.onclick = function () {
    if (needPerm('rooms', 'edit')) openBookingForm();
  };
  on('[data-roommode]', function (el) { roomViewMode = el.dataset.roommode; render(); });
  var rpv = $('#roomPrevBtn'); if (rpv) rpv.onclick = function () {
    roomAnchor = roomViewMode === 'month'
      ? C.addDays(roomAnchor.slice(0, 7) + '-01', -1) : C.addDays(roomAnchor, -7);
    render();
  };
  var rnx = $('#roomNextBtn'); if (rnx) rnx.onclick = function () {
    if (roomViewMode === 'month') {
      var p = roomAnchor.split('-');
      roomAnchor = C.todayStr(new Date(+p[0], +p[1], 1));
    } else roomAnchor = C.addDays(roomAnchor, 7);
    render();
  };
  on('[data-delroom]', function (el) {
    confirmAction(t('confirmDelete'), function () {
      snapshot();
      var room = (state.rooms || []).find(function (r) { return r.id === el.dataset.delroom; });
      C.logDeletion(state, actor(), 'room', el.dataset.delroom, room ? room.name : '');
      state.rooms = (state.rooms || []).filter(function (r) { return r.id !== el.dataset.delroom; });
      save(); render(); toast(t('deleted'), true);
    });
  });
  on('[data-roomapprove]', function (el) {
    var res = C.respondRoomBooking(state, el.dataset.roomapprove, true, actor());
    if (!res.ok) toast(res.error === 'conflict' ? '⚠ ' + t('roomConflict') : t('error'));
    else { save(); render(); toast(t('bookingConfirmed')); }
  });
  on('[data-roomreject]', function (el) {
    C.respondRoomBooking(state, el.dataset.roomreject, false, actor());
    save(); render(); toast(t('bookingRejected'));
  });
  var pwb = $('#printWeekBtn'); if (pwb) pwb.onclick = function () {
    var from = mondayOf(roomAnchor || C.todayStr()), to = C.addDays(from, 6);
    var entries = C.roomCalendarEntries(state, from, to);
    printHtml(t('roomsTitle') + ' ' + from + ' ~ ' + to,
      '<table><tr><th>' + esc(t('date')) + '</th><th>' + esc(t('startTime')) +
      '</th><th>' + esc(t('roomName')) + '</th><th>' + esc(t('bookingTitle')) +
      '</th><th>' + esc(t('bookedBy')) + '</th></tr>' +
      entries.map(function (e) {
        return '<tr><td>' + esc(e.date) + '</td><td>' + esc(e.time) + '–' +
          esc(e.endTime || '') + '</td><td>' + esc(e.room) + '</td><td>' +
          esc(e.title) + '</td><td>' + esc(e.bookedBy) + '</td></tr>';
      }).join('') + '</table>');
  };
  /* kiosk */
  var ksb = $('#kioskStartBtn'); if (ksb) ksb.onclick = function () {
    kioskEventId = checkinEventId; kioskMsg = ''; view = 'kiosk'; render();
  };
  var kcb = $('#kioskCodeBtn'); if (kcb) kcb.onclick = function () {
    kioskCheckin($('#kioskCode').value);
  };
  var kci = $('#kioskCode'); if (kci) {
    kci.focus();
    kci.onkeydown = function (e) { if (e.key === 'Enter') kioskCheckin(kci.value); };
  }
  var ksc = $('#kioskScanBtn'); if (ksc) ksc.onclick = function () {
    startScanGeneric(function (raw) { kioskCheckin(raw); }, t('kioskScan'));
  };
  on('[data-kioskpickup]', function (el) {
    var x = C.pickupList(state, kioskEventId).find(function (p) {
      return p.regId === el.dataset.kioskpickup;
    });
    openModal(t('kioskPickup') + ' · ' + (x ? x.name : ''),
      field(t('pickupPersons'), 'byName', x ? (x.pickupPersons || '') : '') +
      field(t('pickupCode'), 'code', ''),
      function (d) {
        var res = C.verifyPickup(state, el.dataset.kioskpickup, d.byName, d.code);
        if (!res.ok) { toast(t('pickupMismatch')); return false; }
        kioskMsg = '✓ ' + t('pickupVerified') + '：' + (x ? x.name : '');
        save(); render();
      });
  });
  var keb = $('#kioskExitBtn'); if (keb) keb.onclick = exitKiosk;
  if (view === 'kiosk') kioskResetIdle();
  /* learn */
  var wb = $('#wizardBtn'); if (wb) wb.onclick = function () { openWizard(0); };
  var fs2 = $('#faqSearch'); if (fs2) fs2.oninput = function () {
    faqQuery = fs2.value;
    var pos = fs2.selectionStart; render();
    var again = $('#faqSearch');
    if (again) { again.focus(); again.setSelectionRange(pos, pos); }
  };
  on('[data-readtask]', function (el) {
    if (!('speechSynthesis' in window)) { toast(t('error')); return; }
    var u = new SpeechSynthesisUtterance(t(TASK_KEYS[+el.dataset.readtask]));
    u.lang = 'zh-HK'; u.rate = 0.95;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
  var pqb = $('#printQuickBtn'); if (pqb) pqb.onclick = function () {
    printHtml(t('learnTitle'), TASK_KEYS.map(function (k) {
      return '<p>' + esc(t(k)) + '</p>';
    }).join('') + FAQ_KEYS.map(function (pair) {
      return '<h2>' + esc(t(pair[0])) + '</h2><p>' + esc(t(pair[1])) + '</p>';
    }).join(''));
  };
  /* finance */
  var apb = $('#annualPackBtn'); if (apb) apb.onclick = function () {
    var year = C.todayStr().slice(0, 4);
    var zip = C.makeZip(C.annualPackFiles(state, year));
    var blob = new Blob([zip], { type: 'application/zip' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gathersteward-annual-' + year + '.zip';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast(t('saved'));
  };
  on('[data-arrearsmsg]', function (el) {
    var a = C.arrearsFollowups(state, C.todayStr().slice(0, 7))[+el.dataset.arrearsmsg];
    if (!a) return;
    copyText((state.org.name || t('appName')) + '\n' + a.name + ' ' + t('feeArrears') +
      '（' + a.month + '）：' + t('feeOutstanding') + ' ' +
      C.fmtMoney(a.outstanding, state.org.currency) +
      (a.dueDate ? '\n' + t('dueDate') + '：' + a.dueDate : '') +
      '\n多謝你，請盡快處理，如有困難請聯絡我哋。');
  });
  /* care */
  var acb2 = $('#addCareBtn'); if (acb2) acb2.onclick = function () {
    if (needPerm('care', 'edit')) openCareForm('');
  };
  on('[data-carefor]', function (el) { openCareForm(el.dataset.carefor); });
  on('[data-delcare]', function (el) {
    confirmAction(t('confirmDelete'), function () {
      snapshot();
      C.logDeletion(state, actor(), 'careRecord', el.dataset.delcare, '');
      state.careRecords = (state.careRecords || []).filter(function (r) {
        return r.id !== el.dataset.delcare;
      });
      save(); render(); toast(t('deleted'), true);
    });
  });
  var ecb = $('#exportCareBtn'); if (ecb) ecb.onclick = function () {
    confirmAction(t('exportCareWarn'), function () {
      var rows = [['date', 'name', 'kind', 'by', 'nextFollowUp', 'note']]
        .concat((state.careRecords || []).map(function (r) {
          var m = r.memberId ? memberById(r.memberId) : null;
          return [r.date, m ? m.name : r.name, r.kind, r.by, r.nextFollowUp, r.note];
        }));
      download('care-records-sensitive.csv', '\uFEFF' + C.toCSV(rows),
        'text/csv;charset=utf-8');
    }, t('confirmExport'));
  };
  /* update + privacy */
  var cub = $('#checkUpdateBtn'); if (cub) cub.onclick = function () { checkForUpdate(true); };
  function saveRetention() {
    state.settings.retentionYears = {
      registrations: Math.max(0, parseInt(($('#retRegs') || {}).value, 10) || 0),
      careRecords: Math.max(0, parseInt(($('#retCare') || {}).value, 10) || 0),
      loginAudit: Math.max(0, parseInt(($('#retLogin') || {}).value, 10) || 0) };
    var uc = $('input[name="updateCheck"]');
    if (uc) state.settings.updateCheck = uc.checked;
    save();
  }
  var rpb = $('#retentionPreviewBtn'); if (rpb) rpb.onclick = function () {
    saveRetention();
    var pv = C.retentionPreview(state, C.todayStr());
    $('#retentionResult').innerHTML = '<div class="notice-box">' +
      esc(t('retentionRegs')) + '：' + pv.registrations + ' · ' +
      esc(t('retentionCare')) + '：' + pv.careRecords + ' · ' +
      esc(t('retentionLogin')) + '：' + pv.loginAudit + '</div>';
  };
  [['#retentionArchiveBtn', 'archive'], ['#retentionAnonBtn', 'anonymize']]
    .forEach(function (pair) {
      var btn = $(pair[0]); if (!btn) return;
      btn.onclick = function () {
        saveRetention();
        var pv = C.retentionPreview(state, C.todayStr());
        confirmAction(t(pair[1] === 'archive' ? 'retentionArchive' : 'retentionAnonymize') +
          '：' + pv.registrations + '/' + pv.careRecords + '/' + pv.loginAudit,
          function () {
            snapshot();
            C.applyRetention(state, pair[1], actor(), C.todayStr());
            save(); render(); toast(t('saved'), true);
          });
      };
    });
  var meb = $('#memberExportBtn'); if (meb) meb.onclick = function () {
    var sel = $('#memberExportSel'); if (!sel || !sel.value) return;
    confirmAction(t('exportCareWarn'), function () {
      var out = C.memberDataExport(state, sel.value);
      if (!out.ok) { toast(t('error')); return; }
      download('member-data-' + out.member.code + '.json',
        JSON.stringify(out, null, 2), 'application/json;charset=utf-8');
    }, t('confirmExport'));
  };
}


/* ---------- v1.3.0 wiring ---------- */
function wireV130() {
  /* assets */
  var asb = $('#assetScanBtn');
  if (asb) asb.onclick = function () { startScanGeneric(null, t('scanAsset')); };
  var acb = $('#assetCodeBtn');
  if (acb) acb.onclick = function () {
    var parsed = C.parseScannedCode($('#assetCodeInput').value);
    var a = C.assetByCode(state, parsed.code);
    if (a) openAssetDetail(a); else toast(t('assetNotFound'));
  };
  var asearch = $('#assetSearch');
  if (asearch) asearch.oninput = function () {
    assetQuery = asearch.value;
    var pos = asearch.selectionStart; render();
    var again = $('#assetSearch');
    if (again) { again.focus(); again.setSelectionRange(pos, pos); }
  };
  var acat = $('#assetCatSel');
  if (acat) acat.onchange = function () { assetCat = acat.value; render(); };
  var ast = $('#assetStatusSel');
  if (ast) ast.onchange = function () { assetStatusFilter = ast.value; render(); };
  var aab = $('#addAssetBtn'); if (aab) aab.onclick = function () { openAssetForm(null); };
  on('[data-assetselect]', function (el) {
    selectedAssets[el.dataset.assetselect] = el.checked;
    var c = $('#assetSelCount');
    if (c) c.textContent = Object.keys(selectedAssets)
      .filter(function (k) { return selectedAssets[k]; }).length;
  });
  on('[data-assetqr]', function (el) { showAssetQR(C.assetById(state, el.dataset.assetqr)); });
  on('[data-assetborrow]', function (el) { openBorrowForm(C.assetById(state, el.dataset.assetborrow)); });
  on('[data-assetreturn]', function (el) {
    C.activeLoans(state, el.dataset.assetreturn).forEach(function (l) {
      C.returnAsset(state, l.id, { actor: actor() });
    });
    save(); render(); toast(t('returnAsset') + ' ✓', true);
  });
  on('[data-assetmaint]', function (el) { openMaintenanceForm(C.assetById(state, el.dataset.assetmaint)); });
  on('[data-assetreserve]', function (el) { openReservationForm(C.assetById(state, el.dataset.assetreserve)); });
  on('[data-assetedit]', function (el) { openAssetForm(C.assetById(state, el.dataset.assetedit)); });
  on('[data-assetconsume]', function (el) {
    var r = C.adjustAssetQty(state, el.dataset.assetconsume, -1, { actor: actor() });
    save(); render(); toast(r.low ? '⚠ ' + t('lowStock') : t('saved'));
  });
  on('[data-assetrestock]', function (el) {
    openModal(t('restock'), field(t('quantity'), 'qty', 10, 'type="number" min="1"'),
      function (d) {
        C.adjustAssetQty(state, el.dataset.assetrestock,
          Math.max(1, Math.floor(C.num(d.qty) || 1)), { actor: actor() });
        save(); render(); toast(t('saved'));
      });
  });
  on('[data-assetdel]', function (el) {
    if (!needPerm('assets', 'edit')) return;
    confirmAction(t('confirmDelete'), function () {
      snapshot();
      state.assets = state.assets.filter(function (a) { return a.id !== el.dataset.assetdel; });
      save(); render(); toast(t('deleted'), true);
    });
  });
  on('[data-returnloan]', function (el) {
    C.returnAsset(state, el.dataset.returnloan, { actor: actor() });
    save(); render(); toast(t('returnAsset') + ' ✓');
  });
  on('[data-donemaint]', function (el) {
    C.completeMaintenance(state, el.dataset.donemaint, { actor: actor() });
    save(); render(); toast(t('maintDone') + ' ✓');
  });
  var eab = $('#exportAssetsBtn');
  if (eab) eab.onclick = function () {
    if (!needPerm('assets', 'export')) return;
    var rows = [['code', 'name', 'category', 'floor', 'location', 'cabinet',
      'custodian', 'quantity', 'status', 'purchaseDate', 'purchasePrice',
      'warrantyUntil', 'serial', 'note']].concat((state.assets || []).map(function (a) {
      return [a.code, a.name, a.category, a.floor, a.location, a.cabinet,
        a.custodian, a.quantity, a.status, a.purchaseDate,
        pricesVisible() ? a.purchasePrice : '', a.warrantyUntil, a.serial, a.note];
    }));
    download('assets.csv', '\uFEFF' + C.toCSV(rows), 'text/csv;charset=utf-8');
  };
  var iaf = $('#importAssetsFile');
  if (iaf) iaf.onchange = function () {
    var file = iaf.files[0]; if (!file) return;
    file.text().then(function (text) {
      var res = C.assetsFromCSV(text, state.seq.asset || 0);
      state.assets = state.assets.concat(res.assets);
      state.seq.asset = res.seq;
      save(); render(); toast(t('saved') + ' +' + res.assets.length);
    });
  };
  var pal = $('#printAllLabelsBtn');
  if (pal) pal.onclick = function () { printAssetLabels(state.assets || []); };
  var blb = $('#batchLabelsBtn');
  if (blb) blb.onclick = function () {
    var list = (state.assets || []).filter(function (a) { return selectedAssets[a.id]; });
    if (!list.length) { toast(t('required')); return; }
    printAssetLabels(list);
  };
  var bab = $('#batchAssetBtn');
  if (bab) bab.onclick = function () {
    var ids = Object.keys(selectedAssets).filter(function (k) { return selectedAssets[k]; });
    if (!ids.length) { toast(t('required')); return; }
    openModal(t('batchUpdate') + '（' + ids.length + '）',
      field(t('floor'), 'floor', '') + field(t('room'), 'location', '') +
      field(t('cabinet'), 'cabinet', '') + field(t('custodian'), 'custodian', ''),
      function (d) {
        var r = C.batchUpdateAssets(state, ids, d, actor());
        save(); render(); toast(t('saved') + ' ' + r.changed);
      });
  };
  var akb = $('#addKitBtn'); if (akb) akb.onclick = openKitForm;
  on('[data-borrowkit]', function (el) {
    var kit = (state.assetKits || []).find(function (k) { return k.id === el.dataset.borrowkit; });
    openBorrowForm(null, kit);
  });
  on('[data-delkit]', function (el) {
    confirmAction(t('confirmDelete'), function () {
      snapshot();
      state.assetKits = state.assetKits.filter(function (k) { return k.id !== el.dataset.delkit; });
      save(); render(); toast(t('deleted'), true);
    });
  });
  on('[data-delresv]', function (el) {
    var r = (state.assetReservations || []).find(function (x) { return x.id === el.dataset.delresv; });
    if (r) r.status = 'cancelled';
    save(); render(); toast(t('saved'));
  });
  var ssb = $('#stockStartBtn');
  if (ssb) ssb.onclick = function () {
    stocktakeLocation = ($('#stockLocFilter') || {}).value || '';
    C.startStocktake(state, { location: stocktakeLocation.trim(), actor: actor() });
    save(); render(); toast(t('stocktake') + ' ✓');
  };
  function openStock() {
    return (state.stocktakes || []).find(function (s) { return s.status === 'open'; });
  }
  var smb = $('#stockMarkBtn');
  if (smb) smb.onclick = function () {
    var session = openStock(); if (!session) return;
    var parsed = C.parseScannedCode($('#stockCodeInput').value);
    var res = C.markStocktake(state, session.id, parsed.code,
      ($('#stockLocInput') || {}).value.trim(), actor());
    save(); render();
    toast(res.ok ? t('stocktakeChecked') + '：' + res.asset.code
      : t('unexpectedCode') + ' ' + parsed.code);
  };
  var scb2 = $('#stockScanBtn');
  if (scb2) scb2.onclick = function () {
    startScanGeneric(function (raw) {
      var session = openStock(); if (!session) return;
      var parsed = C.parseScannedCode(raw);
      var res = C.markStocktake(state, session.id, parsed.code, '', actor());
      save(); render();
      toast(res.ok ? t('stocktakeChecked') + '：' + res.asset.code
        : t('unexpectedCode') + ' ' + parsed.code);
    }, t('stocktake'));
  };
  var spb2 = $('#stockPrintBtn');
  if (spb2) spb2.onclick = function () {
    var session = openStock(); if (!session) return;
    var rep = C.stocktakeReport(state, session.id);
    printHtml(t('stocktake'),
      '<p>' + esc(t('stocktakeChecked')) + ' ' + rep.checked + '/' + rep.expected + '</p>' +
      '<h2>' + esc(t('stocktakeMissing')) + '</h2><table>' + rep.missing.map(function (a) {
        return '<tr><td>' + esc(a.code) + '</td><td>' + esc(a.name) + '</td><td>' +
          esc(C.assetLocation(a)) + '</td></tr>';
      }).join('') + '</table><h2>' + esc(t('stocktakeMisplaced')) + '</h2><table>' +
      rep.misplaced.map(function (m) {
        return '<tr><td>' + esc(m.asset.code) + '</td><td>' + esc(m.recorded) +
          '</td><td>' + esc(m.observed) + '</td></tr>';
      }).join('') + '</table>');
  };
  var sfb = $('#stockFinishBtn');
  if (sfb) sfb.onclick = function () {
    var session = openStock(); if (!session) return;
    confirmAction(t('finishStocktake'), function () {
      C.finishStocktake(state, session.id, actor());
      save(); render(); toast(t('stocktake') + ' ✓');
    });
  };
  /* claims */
  var acb2 = $('#addClaimBtn'); if (acb2) acb2.onclick = function () { openClaimForm(null); };
  var css = $('#claimStatusSel');
  if (css) css.onchange = function () { claimStatusFilter = css.value; render(); };
  var csb = $('#claimSettingsBtn'); if (csb) csb.onclick = openClaimSettings;
  var cab = $('#claimAccountingBtn');
  if (cab) cab.onclick = function () {
    if (!needPerm('claims', 'export')) return;
    var rows = C.claimsAccountingRows(state,
      { from: '0000-01-01', to: '9999-12-31' },
      { categories: {} });
    download('claims-accounting.csv', '\uFEFF' + C.toCSV(rows), 'text/csv;charset=utf-8');
  };
  var cpl = $('#claimPayListBtn');
  if (cpl) cpl.onclick = function () {
    var list = (state.claims || []).filter(function (c) { return c.status === 'approved'; });
    printHtml(t('printPayList'), '<table><thead><tr><th>' + esc(t('claimNo')) +
      '</th><th>' + esc(t('claimant')) + '</th><th>' + esc(t('claimAmount')) +
      '</th><th>' + esc(t('settlement')) + '</th></tr></thead><tbody>' +
      list.map(function (c) {
        var s = C.advanceSettlement(c);
        return '<tr><td>' + esc(c.claimNo) + '</td><td>' + esc(c.claimant) +
          '</td><td>' + esc(C.fmtMoney(c.amount, state.org.currency)) + '</td><td>' +
          esc(C.fmtMoney(s.diff, state.org.currency)) + '</td></tr>';
      }).join('') + '</tbody></table>');
  };
  on('[data-claimedit]', function (el) { openClaimForm(C.claimById(state, el.dataset.claimedit)); });
  on('[data-claimprint]', function (el) { printClaim(C.claimById(state, el.dataset.claimprint)); });
  on('[data-claimaudit]', function (el) {
    var c = C.claimById(state, el.dataset.claimaudit);
    openModal(t('claimAudit') + ' · ' + (c.claimNo || ''),
      (c.audit || []).map(function (x) {
        return '<div class="item-meta">' + esc(x.at.slice(0, 16).replace('T', ' ')) +
          ' · ' + esc(x.actor) + ' · ' + esc(x.action) +
          (x.detail ? ' · ' + esc(x.detail) : '') + '</div>';
      }).join('') || '<p>' + esc(t('noData')) + '</p>',
      function () { return true; });
    var submit = $('#modalForm button[type="submit"]');
    if (submit) submit.textContent = t('close');
  });
  on('[data-claimaction]', function (el) {
    var parts = el.dataset.claimaction.split(':');
    var claim = C.claimById(state, parts[0]), action = parts[1];
    function doAction(reason) {
      var res = C.transitionClaim(state, claim.id, action,
        { actor: actor(), actorUserId: curUser() ? curUser().id : '',
          reason: reason || '', date: C.todayStr() });
      if (!res.ok) {
        toast(res.error === 'self-approval' ? t('selfApprovalWarn')
          : res.error === 'actor-required' ? t('actorName') : t('error'));
        return;
      }
      save(); render();
      toast(res.pendingSecond ? t('pendingSecond') : claimStatusLabel(claim.status) + ' ✓');
      checkPopups();
    }
    if (action === 'returnForInfo' || action === 'reject') {
      openModal(t(action === 'reject' ? 'rejectClaim' : 'returnForInfo'),
        field(t('decisionReason') + ' *', 'reason', '', 'required'),
        function (d) { doAction(d.reason); });
    } else if (action === 'approve' || action === 'pay') {
      confirmAction(claimStatusLabel(claim.status) + ' → ' +
        t(action === 'pay' ? 'payClaim' : 'approveClaim') + '：' +
        C.fmtMoney(claim.amount, state.org.currency) + ' ' + claim.claimant,
        function () { doAction(''); }, t('confirmExport'));
    } else doAction('');
  });
  /* users */
  var aub = $('#addUserBtn');
  if (aub) aub.onclick = function () { adminGate(openUserForm); };
  on('[data-switchuser]', function (el) {
    var x = (state.users || []).find(function (u) { return u.id === el.dataset.switchuser; });
    if (x && !x.disabled) switchToUser(x);
  });
  on('[data-permuser]', function (el) {
    var x = (state.users || []).find(function (u) { return u.id === el.dataset.permuser; });
    adminGate(function () { openPermMatrix(x); });
  });
  on('[data-toggleuser]', function (el) {
    var x = (state.users || []).find(function (u) { return u.id === el.dataset.toggleuser; });
    adminGate(function () {
      x.disabled = !x.disabled;
      C.logLogin(state, x, x.disabled ? 'disabled' : 'enabled');
      save(); render(); toast(t('saved'));
    });
  });
  on('[data-resetpin]', function (el) {
    var x = (state.users || []).find(function (u) { return u.id === el.dataset.resetpin; });
    adminGate(function () {
      openModal(t('resetPin') + ' · ' + x.name,
        field(t('userPin'), 'pin', '', 'type="password" inputmode="numeric" maxlength="8"'),
        function (d) {
          if (d.pin && !/^\d{4,8}$/.test(d.pin)) { toast(t('required')); return false; }
          x.pinHash = d.pin ? C.hashPin(d.pin) : '';
          save(); render(); toast(t('saved'));
        });
    });
  });
  /* cloud / backup */
  function includePhotos() {
    var el = $('input[name="includePhotos"]');
    return !el || el.checked;
  }
  var shb = $('#shareBackupBtn');
  if (shb) shb.onclick = function () {
    if (!needPerm('backup', 'export')) return;
    var name = C.backupFileName(C.todayStr(), false);
    shareBackupFile(name, backupPayload(includePhotos()), 'application/json');
  };
  var ebb = $('#encryptedBackupBtn');
  if (ebb) ebb.onclick = function () {
    if (!needPerm('backup', 'export')) return;
    openModal(t('encryptedBackup'),
      '<p class="item-meta">' + esc(t('encryptNote')) + '</p>' +
      field(t('masterPassword') + ' *', 'password', '', 'type="password" required'),
      function (d) {
        if (!d.password) { toast(t('required')); return false; }
        encryptBackup(backupPayload(includePhotos()), d.password).then(function (text) {
          var name = C.backupFileName(C.todayStr(), true);
          download(name, text, 'application/json');
          recordAndSave({ destination: 'encrypted-download', fileName: name,
            bytes: text.length, encrypted: true });
          render(); toast(t('saved'));
        }).catch(function () { toast(t('error')); });
      });
  };
  var ief = $('#importEncryptedFile');
  if (ief) ief.onchange = function () {
    var file = ief.files[0]; if (!file) return;
    file.text().then(function (text) {
      var parsed = null;
      try { parsed = JSON.parse(text); } catch (e) { /* ignore */ }
      if (parsed && parsed.encrypted) {
        openModal(t('decryptPrompt'),
          field(t('masterPassword'), 'password', '', 'type="password"'),
          function (d) {
            decryptBackup(text, d.password).then(function (plain) {
              askRestoreStrategy(plain);
            }).catch(function () { toast(t('wrongPassword')); });
          });
      } else askRestoreStrategy(text);
    });
  };
  var pfb = $('#pickFolderBtn');
  if (pfb) pfb.onclick = function () {
    window.showDirectoryPicker().then(function (dir) {
      var name = C.backupFileName(C.todayStr(), false);
      return dir.getFileHandle(name, { create: true }).then(function (fh) {
        return fh.createWritable();
      }).then(function (w) {
        var content = backupPayload(includePhotos());
        return w.write(content).then(function () { return w.close(); })
          .then(function () {
            recordAndSave({ destination: 'folder', fileName: name, bytes: content.length });
            render(); toast(t('saved'));
          });
      });
    }).catch(function () { toast(t('error')); });
  };
  var scc = $('#saveCloudCfgBtn');
  if (scc) scc.onclick = function () {
    saveCloudConfig({
      googleClientId: $('input[name="googleClientId"]').value.trim(),
      microsoftClientId: $('input[name="microsoftClientId"]').value.trim()
    });
    var auto = $('input[name="cloudAutoBackup"]');
    state.settings.cloudAutoBackup = !!(auto && auto.checked);
    var keep = $('input[name="backupKeepN"]');
    if (keep) state.settings.backupKeepN = Math.max(1, Math.floor(C.num(keep.value) || 7));
    save(); render(); toast(t('saved'));
  };
  function cloudUpload(provider) {
    if (!needPerm('backup', 'export')) return;
    var name = C.backupFileName(C.todayStr(), false);
    var content = backupPayload(includePhotos());
    confirmAction(t('uploadSummary') + '：' + name + '（' + content.length + ' B）',
      function () {
        if (provider === 'google') googleUpload(name, content);
        else microsoftUpload(name, content);
      }, t('confirmExport'));
  }
  var gub = $('#googleUploadBtn'); if (gub) gub.onclick = function () { cloudUpload('google'); };
  var mub = $('#msUploadBtn'); if (mub) mub.onclick = function () { cloudUpload('microsoft'); };
  var gdb = $('#googleDownloadBtn'); if (gdb) gdb.onclick = googleDownloadLatest;
  var mdb = $('#msDownloadBtn'); if (mdb) mdb.onclick = microsoftDownloadLatest;
  var cdb = $('#cloudDisconnectBtn');
  if (cdb) cdb.onclick = function () {
    cloudTokens = { google: '', microsoft: '' };
    saveCloudConfig({});
    render(); toast(t('disconnect') + ' ✓');
  };
  var ib2 = $('#installBtn');
  if (ib2) ib2.onclick = function () {
    if (deferredInstall) deferredInstall.prompt();
  };
  /* org type + fee charges */
  var ots = $('#orgTypeSel');
  if (ots) ots.onchange = function () {
    state.settings.orgType = ots.value;
    save(); render(); toast(t('saved'));
  };
  var afc = $('#addFeeChargeBtn');
  if (afc) afc.onclick = function () {
    var month = C.todayStr().slice(0, 7);
    var created = 0;
    (state.members || []).forEach(function (m) {
      if (!(C.num(m.monthlyFee) > 0)) return;
      var exists = (state.feeCharges || []).some(function (f) {
        return f.memberId === m.id && f.month === month;
      });
      if (exists) return;
      state.feeCharges.push({ id: C.uid('fee'), memberId: m.id,
        name: m.name, month: month, amount: C.round2(C.num(m.monthlyFee)),
        dueDate: month + '-07' });
      created++;
    });
    save(); render(); toast(t('saved') + ' +' + created);
  };
}

/* ---------- settings ---------- */
function backupStatusHtml() {
var bk = C.backupStatus(state, C.todayStr());
return '<div class="notice-box' + (bk.overdue? ' warn-box': '') + '" role="status">' +
'<strong>' + esc(t('backupStatus')) + '</strong>：' + esc(t('lastBackup')) + ' ' +
esc(bk.never? t('neverBackedUp'): bk.lastBackupAt.slice(0, 10) + '（' + bk.daysSince + ' ' + t('daysAgo') + '）') +
' · ' + esc(bk.overdue? t('backupOverdue'): t('backupOk')) +
'<div class="row" style="margin-top:.6rem"><label>' + esc(t('backupRemindDays')) +
' <input id="backupRemindDays" type="number" min="1" max="365" value="' + bk.remindDays +
'" style="max-width:100px"></label></div></div>';
}
function doBackup() {
var name = C.backupFileName(C.todayStr(), false);
var content = backupPayload(true);
download(name, content, 'application/json');
recordAndSave({ destination: 'download', fileName: name, bytes: content.length });
}
var ISSUE_KEYS = { 'orphan-registration-event': 'issueOrphanRegEvent',
'orphan-registration-member': 'issueOrphanRegMember', 'possible-duplicate-member': 'issueDupMember',
'duplicate-member-code': 'issueDupCode', 'missing-member-code': 'issueMissingCode',
'child-no-pickup-info': 'issueChildNoPickup', 'capacity-exceeded': 'issueCapacity',
'duplicate-receipt': 'issueDupReceipt', 'donation-bad-amount': 'issueBadAmount',
'orphan-donation-member': 'issueOrphanDonation', 'orphan-shift-assignee': 'issueOrphanShift',
'duplicate-shift-assignee': 'issueDupShift', 'duplicate-registration': 'issueDupReg',
'orphan-swap-shift': 'issueOrphanSwap',
'duplicate-asset-code': 'issueDupAssetCode', 'missing-asset-code': 'issueMissingAssetCode',
'loan-no-borrower': 'issueLoanNoBorrower', 'loan-overdue': 'issueLoanOverdue',
'warranty-expired': 'issueWarrantyExpired', 'orphan-loan-asset': 'issueOrphanLoan',
'orphan-maintenance-asset': 'issueOrphanMaint', 'asset-bad-qty': 'issueAssetBadQty',
'claim-bad-amount': 'issueClaimBadAmount', 'duplicate-claim-no': 'issueDupClaimNo',
'claim-no-receipt': 'issueClaimNoReceipt'};
function showIntegrity() {
var res = C.integrityCheck(state);
var box = $('#integrityResult');
if (!box) return;
if (!res.issues.length) {
box.innerHTML = '<div class="notice-box">✓ ' + esc(t('integrityOk')) + '</div>';
return;
}
box.innerHTML = '<div class="notice-box warn-box"><strong>' + esc(t('integrityIssues')) +
'：' + res.issues.length + '</strong><ul>' + res.issues.slice(0, 50).map(function (i) {
return '<li>' + esc(t(ISSUE_KEYS[i.type] || 'issueOther')) +
(i.detail? ' · ' + esc(i.detail): '') + '</li>';
}).join('') + '</ul><button class="btn btn-primary" id="integrityRepairBtn" type="button">' +
esc(t('integrityRepair')) + '</button></div>';
$('#integrityRepairBtn').onclick = function () {
snapshot();
var actions = C.repairIntegrity(state);
save(); render(); toast(t('integrityRepaired') + '（' + actions.length + '）', true);
};
}
function barcodeSvg(code) {
var b = C.code39Bars(code);
if (!b.bars.length) return '';
var h = 64, scale = 2;
var rects = b.bars.map(function (bar) {
return '<rect x="' + (bar.x * scale) + '" y="0" width="' + (bar.w * scale) +
'" height="' + h + '" fill="#111"></rect>';
}).join('');
return '<div class="barcode-box"><svg width="' + (b.width * scale) + '" height="' + h +
'" role="img" aria-label="' + esc(b.text) + '" style="background:#fff;max-width:100%">' +
rects + '</svg><div class="barcode-text">' + esc(b.text) + '</div></div>';
}
function showMemberBarcode(m) {
openModal(t('memberQR') + ' · ' + m.name,
'<div style="text-align:center">' + qrSvg('GSMEMBER:' + m.code, 220) +
'<div class="item-title">' + esc(m.code) + '</div>' + barcodeSvg(m.code) + '</div>' +
'<p class="item-meta">' + esc(t('qrNote')) + ' ' + esc(t('barcodeNote')) + '</p>',
function () { return true;});
var submit = $('#modalForm button[type="submit"]');
if (submit) submit.textContent = t('close');
}
var scanStream = null, scanTimer = null;
function stopScan() {
if (scanTimer) { clearInterval(scanTimer); scanTimer = null;}
if (scanStream) { scanStream.getTracks().forEach(function (tr) { tr.stop();}); scanStream = null;}
closeModal();
}
function startScan() {
if (!('BarcodeDetector' in window) ||!navigator.mediaDevices ||
!navigator.mediaDevices.getUserMedia) { toast(t('scanUnsupported')); return;}
var detector;
try { detector = new window.BarcodeDetector({ formats: ['qr_code', 'code_39', 'code_128']});}
catch (e) { toast(t('scanUnsupported')); return;}
openModal(t('scanCode'),
'<p class="item-meta">' + esc(t('scanHint')) + '</p>' +
'<video id="scanVideo" playsinline muted style="width:100%;border-radius:12px;background:#000"></video>',
function () { stopScan();});
var submit = $('#modalForm button[type="submit"]');
if (submit) submit.textContent = t('scanStop');
var cancelBtn = $('#modalCancel');
if (cancelBtn) cancelBtn.onclick = stopScan;
navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment'}, audio: false})
.then(function (stream) {
scanStream = stream;
var video = $('#scanVideo');
if (!video) { stopScan(); return;}
video.srcObject = stream; video.play();
scanTimer = setInterval(function () {
detector.detect(video).then(function (codes) {
if (!codes.length) return;
var parsed = C.parseScannedCode(codes[0].rawValue);
if (parsed.kind!== 'member') return;
stopScan();
var res = C.checkinByCode(state, checkinEventId, parsed.code);
if (!res.ok) toast(t(res.error === 'not-registered'? 'notRegistered': 'codeNotFound'));
else { save(); render(); toast(t('present') + '：' + res.registration.name);}
}).catch(function () { /* frame not ready */});
}, 350);
}).catch(function () { toast(t('scanUnsupported')); closeModal();});
}
function viewSettings() {
var s = state.settings;
return '<h1>' + esc(t('settingsTitle')) + '</h1>' +
'<div class="card"><div class="form-grid">' +
field(t('orgName'), 'orgName', state.org.name) +
field(t('currency'), 'currency', state.org.currency) +
selectField(t('fontSize'), 'fontScale', [
{ value: '1', label: t('fontNormal')}, { value: '1.15', label: t('fontLarge')},
{ value: '1.35', label: t('fontXL')}], String(s.fontScale)) +
field(t('idleLock'), 'idleLockMin', s.idleLockMin, 'type="number" min="0" max="120"') +
'</div>' +
checkField(t('highContrast'), 'contrast', s.contrast) +
checkField(t('reducedMotion'), 'reducedMotion', s.reducedMotion) +
checkField(t('hideAmounts'), 'hideAmounts', s.hideAmounts) +
checkField(t('lockSensitive'), 'lockSensitive', s.lockSensitive) +
selectField(t('orgType'), 'orgType', C.ORG_TYPES.map(function (ot) {
return { value: ot, label: t('org' + ot.charAt(0).toUpperCase() + ot.slice(1)) };
}), orgType()) +
'<p class="item-meta">' + esc(t('orgTypeNote')) + '</p>' +
field(t('actorName'), 'actorName', s.actorName || '') +
checkField(t('gentlePopups'), 'gentlePopups', s.gentlePopups !== false) +
checkField(t('focusMode'), 'focusMode', !!s.focusMode) +
checkField(t('birthdayReminders'), 'birthdayReminders', s.birthdayReminders !== false) +
checkField(t('roomApproval'), 'roomApproval', !!s.roomApproval) +
field(t('kioskIdle'), 'kioskIdleSec', s.kioskIdleSec || 60, 'type="number" min="15" max="600"') +
checkField(t('quietHours'), 'quietEnabled', !!(s.quietHours && s.quietHours.enabled)) +
'<div class="form-grid">' +
field(t('startTime'), 'quietFrom', (s.quietHours || {}).from || '10:00', 'type="time"') +
field(t('endTime'), 'quietTo', (s.quietHours || {}).to || '12:30', 'type="time"') +
'</div><p class="item-meta">' + esc(t('quietWorship')) + '</p>' +
'<div class="row"><button class="btn btn-primary btn-big" id="saveSettingsBtn" type="button">' +
esc(t('save')) + '</button>' +
'<button class="btn btn-big" id="readAloudBtn" type="button">🔊 ' + esc(t('readAloud')) + '</button></div></div>' +
'<div class="card"><h2 style="margin-top:0">' + esc(t('pinTitle')) + '</h2>' +
'<p class="item-meta">' + esc(t('pinNote')) + '</p>' +
'<div class="row"><input id="pinInput" type="password" inputmode="numeric" maxlength="8" ' +
'placeholder="PIN" style="max-width:200px" aria-label="PIN">' +
'<button class="btn btn-primary" id="setPinBtn" type="button">' + esc(t('pinSet')) + '</button>' +
(s.pinHash? '<button class="btn btn-danger" id="removePinBtn" type="button">' +
esc(t('pinRemove')) + '</button><button class="btn" id="lockNowBtn" type="button">' +
esc(t('lockNow')) + '</button>': '') + '</div></div>' +
'<div class="card"><h2 style="margin-top:0">' + esc(t('dataTitle')) + '</h2>' +
'<div class="row">' +
'<button class="btn btn-primary" id="backupBtn" type="button">' + esc(t('backupExport')) + '</button>' +
'<label class="btn" style="display:inline-flex;align-items:center">' + esc(t('backupImport')) +
'<input type="file" id="importFile" accept=".json,application/json" hidden></label>' +
'<button class="btn" id="demoBtn2" type="button">' + esc(t('loadDemo')) + '</button>' +
'<button class="btn btn-danger" id="clearAllBtn" type="button">' + esc(t('clearAll')) + '</button>' +
'</div>' + backupStatusHtml() +
'<div class="row" style="margin-top:1rem"><button class="btn" id="integrityBtn" type="button">' +
esc(t('integrityRun')) + '</button></div><div id="integrityResult"></div>' +
"<p class=\"item-meta\">" + esc(t('privacyNote')) + '</p></div>' +
usersHtml() + cloudHtml() + mobileHtml() + v140SettingsHtml();
}

/* ---------- demo data ---------- */
function loadDemo() {
snapshot();
var today = C.todayStr();
var names = [['陳小明', '青年團契'], ['李美玲', '婦女團契'], ['黃志強', '弟兄團契'],
['張小芬', '婦女團契'], ['劉家豪', '青年團契'], ['何嘉欣', '兒童主日學'],
['吳子健', '弟兄團契'], ['周詠詩', '詩班']];
names.forEach(function (n, i) {
if (state.members.some(function (m) { return m.name === n[0];})) return;
state.seq.member = (state.seq.member || 0) + 1;
state.members.push({ id: 'demo-mem-' + i, code: C.memberCode(state.seq.member),
name: n[0], phone: '9' + (1000000 + i * 137), email: '', group: n[1], tags: [],
consent: true, emergency: i === 5? '媽媽 91230000': '', childNote: i === 5? '由媽媽接送': '',
isChild: i === 5, note: '示範', family: i < 2? '陳李家庭': '',
pickupPersons: i === 5? '媽媽（何太）': '', pickupCode: i === 5? '2468': '',
birthday: i === 1 ? C.addDays(today, 3).slice(5) : '',
createdAt: new Date().toISOString()});
});
var ev1 = { id: 'demo-ev-1', title: '主日崇拜', date: C.addDays(today, 2), time: '10:00',
endTime: '11:30', venue: '禮堂', capacity: 0, desc: '示範活動', fields: '', recurrence: 'weekly'};
var ev2 = { id: 'demo-ev-2', title: '社區探訪日', date: C.addDays(today, 6), time: '14:00',
endTime: '16:30', venue: '社區中心', capacity: 3, desc: '探訪長者，名額有限',
fields: '飲食需要\n交通安排', recurrence: 'none'};
[ev1, ev2].forEach(function (e) {
if (!eventById(e.id)) state.events.push(e);
});
state.members.slice(0, 5).forEach(function (m) {
C.register(state, ev2.id, { memberId: m.id, name: m.name, phone: m.phone});
});
var demoChild = state.members.find(function (m) { return m.isChild;});
if (demoChild) C.register(state, ev1.id, { memberId: demoChild.id, name: demoChild.name, phone: demoChild.phone});
if (!state.shifts.some(function (s) { return s.id === 'demo-shift-1';})) {
state.shifts.push({ id: 'demo-shift-1', title: '主日崇拜', role: '招待',
date: ev1.date, time: '09:15', endTime: '11:45', needed: 3,
assignees: state.members.slice(0, 1).map(function (m) { return m.id;}), note: '示範'});
state.shifts.push({ id: 'demo-shift-2', title: '主日崇拜', role: '音響',
date: ev1.date, time: '09:00', endTime: '12:00', needed: 1, assignees: [], note: '示範'});
}
if (!state.donations.length) {
state.donations.push({ id: 'demo-don-1', date: today, donor: '陳小明', anonymous: false,
fund: '常費', method: '轉數快 FPS', amount: 1000,
receiptNo: C.nextReceiptNo(state, today.slice(0, 4)),
verifiedBy: '司庫', status: 'verified', note: '示範'});
state.donations.push({ id: 'demo-don-2', date: today, donor: '', anonymous: true,
fund: '宣教', method: '現金', amount: 500,
receiptNo: C.nextReceiptNo(state, today.slice(0, 4)),
verifiedBy: '', status: 'pending', note: '示範'});
}
if (!state.announcements.length) {
state.announcements.push({ id: 'demo-notice-1', title: '',
body: '誠邀你今個主日一齊崇拜，上午十時禮堂見！', audience: '',
status: 'draft', createdAt: new Date().toISOString(), sentAt: ''});
}
if (!(state.assets || []).length) {
var demoAssets = orgType() === 'tutoring'
? [['平板電腦', 'computer', '課室 A'], ['教材套裝', 'children', '教材櫃'],
['投影機', 'display', '課室 B'], ['電池 AA', 'consumable', '文具櫃']]
: orgType() === 'activity'
? [['藍牙喇叭', 'audio', '活動室'], ['摺枱', 'furniture', '儲物室'],
['投影機', 'display', '活動室'], ['紙巾', 'consumable', '接待處']]
: [['音響套裝主機', 'audio', '禮堂'], ['無線咪', 'audio', '禮堂'],
['投影機', 'display', '副堂'], ['摺椅', 'furniture', '儲物室'],
['電池 AA', 'consumable', '接待處']];
demoAssets.forEach(function (da, i) {
state.assets.push({ id: 'demo-asset-' + i, code: C.nextAssetCode(state),
name: da[0], category: da[1], floor: '', location: da[2], cabinet: '',
custodian: '', quantity: da[1] === 'consumable' ? 8 : 1,
status: 'available', purchaseDate: C.addDays(today, -365),
purchasePrice: da[1] === 'consumable' ? 5 : 2000,
warrantyUntil: C.addDays(today, 180), serial: '',
usefulLifeYears: 5, salvageValue: 0,
isConsumable: da[1] === 'consumable', minQty: da[1] === 'consumable' ? 10 : 0,
custom: {}, note: '示範', createdAt: new Date().toISOString()});
});
if (state.assets.length >= 2) {
state.assetKits.push({ id: 'demo-kit-1',
name: orgType() === 'tutoring' ? '課堂套裝' : '崇拜音響套裝',
assetIds: state.assets.slice(0, 2).map(function (a) { return a.id; }), note: '示範' });
}
}
if (!(state.claims || []).length) {
state.claims.push({ id: 'demo-claim-1', claimNo: C.nextClaimNo(state),
claimant: '陳小明', date: today, category: 'supplies', amount: 128,
purpose: '示範：活動物資', eventId: '', eventTitle: '', assetId: '',
receiptNo: 'DEMO-001', payMethod: 'self', advanceAmount: 0,
receiptPhoto: '', status: 'submitted', audit: [],
createdAt: new Date().toISOString() });
}
if (!(state.rooms || []).length) {
state.rooms = [{ id: 'demo-room-1', name: orgType() === 'tutoring' ? '課室 A' : '禮堂', floor: '', capacity: 80 },
{ id: 'demo-room-2', name: orgType() === 'tutoring' ? '課室 B' : '副堂', floor: '', capacity: 30 }];
C.addRoomBooking(state, { roomId: 'demo-room-2', roomName: state.rooms[1].name,
title: '示範預訂', date: C.addDays(today, 3), time: '14:00', endTime: '16:00',
bookedBy: '示範', approved: true });
}
save(); render(); toast(t('saved'), true);
}

/* ---------- print ---------- */
function printHtml(title, inner) {
$('#printArea').innerHTML = '<h1>' + esc(title) + '</h1>' +
'<p>' + esc(state.org.name || t('appName')) + ' · ' + esc(C.todayStr()) + '</p>' + inner;
window.print();
}

/* ---------- render + wiring ---------- */
var VIEWS = { today: viewToday, events: viewEvents, checkin: viewCheckin,
members: viewMembers, donations: viewDonations, volunteers: viewVolunteers,
notices: viewNotices, reports: viewReports, ai: viewAI, settings: viewSettings,
assets: viewAssets, claims: viewClaims, rooms: viewRooms, care: viewCare,
learn: viewLearn, kiosk: viewKiosk};

function sensitiveLocked() {
return state.settings.pinHash && state.settings.lockSensitive &&!unlocked &&
(view === 'donations' || view === 'members' || view === 'reports' || view === 'claims' || view === 'care');
}
function render() {
renderChrome();
if (sensitiveLocked()) { showLock(); return;}
$('#main').innerHTML = VIEWS[view]();
wire();
wireV130();
wireV140();
renderBottomNav();
resetIdle();
setTimeout(checkPopups, 600);
}
function on(sel, fn) { $all(sel).forEach(function (el) { el.onclick = function () { fn(el);};});}

function wire() {
on('[data-goto]', function (el) { view = el.dataset.goto; render();});
on('[data-reg]', function (el) { openRegisterForm(eventById(el.dataset.reg));});
on('[data-checkin]', function (el) { checkinEventId = el.dataset.checkin; view = 'checkin'; render();});
var demoBtn = $('#demoBtn'); if (demoBtn) demoBtn.onclick = loadDemo;
var bnb = $('#backupNowBtn');
if (bnb) bnb.onclick = function () { doBackup(); render(); toast(t('saved'));};
var demoBtn2 = $('#demoBtn2'); if (demoBtn2) demoBtn2.onclick = loadDemo;
var fe = $('#firstEventBtn'); if (fe) fe.onclick = function () { openEventForm(null);};
var qe = $('#quickEvent'); if (qe) qe.onclick = function () { openEventForm(null);};
var ae = $('#addEventBtn'); if (ae) ae.onclick = function () { openEventForm(null);};
on('[data-editevent]', function (el) { openEventForm(eventById(el.dataset.editevent));});
on('[data-dupevent]', function (el) {
var ev = eventById(el.dataset.dupevent);
var copy = JSON.parse(JSON.stringify(ev));
copy.id = C.uid('ev'); copy.date = C.addDays(ev.date, 7);
state.events.push(copy); save(); render(); toast(t('saved'));
});
on('[data-delevent]', function (el) {
confirmAction(t('confirmDelete'), function () {
snapshot();
state.events = state.events.filter(function (e) { return e.id!== el.dataset.delevent;});
state.registrations = state.registrations.filter(function (r) { return r.eventId!== el.dataset.delevent;});
save(); render(); toast(t('deleted'), true);
});
});
on('[data-cancelreg]', function (el) {
var res = C.cancelRegistration(state, el.dataset.cancelreg);
save(); render();
toast(res.promoted? t('promoted') + '：' + res.promoted.name: t('cancelled'));
});
/* check-in */
var ces = $('#checkinEventSel');
if (ces) ces.onchange = function () { checkinEventId = ces.value; render();};
var codeBtn = $('#codeBtn');
if (codeBtn) codeBtn.onclick = function () {
var res = C.checkinByCode(state, checkinEventId, $('#codeInput').value);
if (!res.ok) toast(t(res.error === 'not-registered'? 'notRegistered': 'codeNotFound'));
else { save(); render(); toast(t('present') + '：' + res.registration.name);}
};
var scb = $('#scanBtn'); if (scb) scb.onclick = function () { startScanGeneric(null, t('scanCode')); };
on('[data-verifypickup]', function (el) {
var regId = el.dataset.verifypickup;
var item = C.pickupList(state, checkinEventId).find(function (x) { return x.regId === regId;});
openModal(t('pickupVerify') + (item? ' · ' + item.name: ''),
'<div class="notice-box">' + esc(t('pickupNote')) + '</div>' +
field(t('pickupPersons'), 'authorized', item? (item.pickupPersons || item.childNote): '', 'readonly') +
field(t('pickupBy') + ' *', 'byName', '', 'required') +
(item && item.hasPickupCode? field(t('pickupEnterCode') + ' *', 'code', '', 'inputmode="numeric" required'): ''),
function (d) {
var res = C.verifyPickup(state, regId, d.byName, d.code || '');
if (!res.ok) {
toast(res.error === 'pickup-code-mismatch'? t('pickupMismatch'): t('required'));
return false;
}
save(); render(); toast(t('pickupVerified'));
});
});
on('[data-clearpickup]', function (el) {
C.clearPickup(state, el.dataset.clearpickup); save(); render(); toast(t('saved'));
});
var ppb = $('#printPickupBtn');
if (ppb) ppb.onclick = function () {
var ev = eventById(checkinEventId);
printHtml(t('pickupTitle') + ' · ' + ev.title,
'<p>' + esc(t('pickupNote')) + '</p><table><tr><th>' + esc(t('name')) + '</th><th>' +
esc(t('pickupPersons')) + '</th><th>' + esc(t('pickupBy')) + '</th><th>' +
esc(t('status')) + '</th></tr>' +
C.pickupList(state, ev.id).map(function (x) {
return '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.pickupPersons || x.childNote) +
'</td><td>' + esc(x.pickupBy) + '</td><td>' +
esc(x.pickupStatus === 'verified'? t('pickupVerified'): t('pickupUnverified')) +
'</td></tr>';
}).join('') + '</table>');
};
on('[data-mark]', function (el) {
var parts = el.dataset.mark.split(':');
C.checkin(state, parts[0], parts[1]); save(); render();
});
var wi = $('#walkInBtn');
if (wi) wi.onclick = function () {
var name = $('#walkInName').value.trim();
if (!name) { toast(t('required')); return;}
var res = C.register(state, checkinEventId,
{ name: name, phone: $('#walkInPhone').value.trim()});
if (res.ok && res.registration.status === 'confirmed') {
C.checkin(state, res.registration.id, 'present');
}
save(); render(); toast(res.waitlisted? t('waitlist'): t('present'));
};
var ps = $('#printSheetBtn');
if (ps) ps.onclick = function () {
var ev = eventById(checkinEventId);
var regs = state.registrations.filter(function (r) {
return r.eventId === ev.id && r.status === 'confirmed';
});
printHtml(t('printSheet') + ' · ' + ev.title,
'<p>' + esc(ev.date) + ' ' + esc(ev.time) + ' ' + esc(ev.venue) + '</p><table><tr><th>' +
esc(t('name')) + '</th><th>' + esc(t('memberCode')) + '</th><th>' + esc(t('present')) +
'</th><th>' + esc(t('note')) + '</th></tr>' + regs.map(function (r) {
var m = r.memberId? memberById(r.memberId): null;
return '<tr><td>' + esc(r.name) + '</td><td>' + esc(m? m.code: '') +
'</td><td>' + esc(r.checkin? t(r.checkin): '☐') + '</td><td></td></tr>';
}).join('') + '</table>');
};
/* members */
var ms = $('#memberSearch');
if (ms) ms.oninput = function () {
memberQuery = ms.value;
var pos = ms.selectionStart;
render();
var again = $('#memberSearch');
again.focus(); again.setSelectionRange(pos, pos);
};
var mg = $('#memberGroupSel');
if (mg) mg.onchange = function () { memberGroup = mg.value; render();};
var am = $('#addMemberBtn'); if (am) am.onclick = function () { openMemberForm(null);};
on('[data-barcode]', function (el) { showMemberBarcode(memberById(el.dataset.barcode));});
on('[data-editmember]', function (el) { openMemberForm(memberById(el.dataset.editmember));});
on('[data-delmember]', function (el) {
confirmAction(t('confirmDelete'), function () {
snapshot();
var delMem = memberById(el.dataset.delmember);
C.logDeletion(state, actor(), 'member', el.dataset.delmember, delMem ? delMem.name : '');
state.members = state.members.filter(function (m) { return m.id!== el.dataset.delmember;});
save(); render(); toast(t('deleted'), true);
});
});
var em = $('#exportMembersBtn');
if (em) em.onclick = function () {
var rows = [['code', 'name', 'phone', 'email', 'group', 'tags', 'consent']].concat(
state.members.map(function (m) {
return [m.code, m.name, m.phone, m.email, m.group, (m.tags || []).join(';'), m.consent? 'yes': 'no'];
}));
download('members.csv', '\uFEFF' + C.toCSV(rows), 'text/csv;charset=utf-8');
};
var imf = $('#importMembersFile');
if (imf) imf.onchange = function () {
var file = imf.files[0]; if (!file) return;
file.text().then(function (text) {
var res = C.membersFromCSV(text, state.seq.member || 0);
state.members = state.members.concat(res.members);
state.seq.member = res.seq;
save(); render(); toast(t('saved') + ' +' + res.members.length);
});
};
/* donations */
var ad = $('#addDonationBtn'); if (ad) ad.onclick = openDonationForm;
var ed = $('#exportDonationsBtn');
if (ed) ed.onclick = function () {
var rows = [['date', 'donor', 'fund', 'method', 'amount', 'receiptNo', 'status', 'verifiedBy']]
.concat(state.donations.map(function (d) {
return [d.date, d.anonymous? t('anonymous'): d.donor, d.fund, d.method,
d.amount, d.receiptNo, d.status, d.verifiedBy];
}));
download('donations.csv', '\uFEFF' + C.toCSV(rows), 'text/csv;charset=utf-8');
};
on('[data-verifydon]', function (el) {
openModal(t('verified'), field(t('verifiedBy') + ' *', 'verifiedBy', '', 'required'),
function (d) {
var don = state.donations.find(function (x) { return x.id === el.dataset.verifydon;});
don.status = 'verified'; don.verifiedBy = d.verifiedBy;
save(); render(); toast(t('saved'));
});
});
on('[data-receipt]', function (el) {
var d = state.donations.find(function (x) { return x.id === el.dataset.receipt;});
printHtml(t('printReceipt'),
'<table><tr><th>' + esc(t('receiptNo')) + '</th><td>' + esc(d.receiptNo) + '</td></tr>' +
'<tr><th>' + esc(t('date')) + '</th><td>' + esc(d.date) + '</td></tr>' +
'<tr><th>' + esc(t('donor')) + '</th><td>' + esc(d.anonymous? t('anonymous'): d.donor) + '</td></tr>' +
'<tr><th>' + esc(t('fund')) + '</th><td>' + esc(d.fund) + '</td></tr>' +
'<tr><th>' + esc(t('amount')) + '</th><td>' + esc(C.fmtMoney(d.amount, state.org.currency)) + '</td></tr></table>' +
'<p>' + esc(t('thanksLetter')) + '：多謝你嘅奉獻支持！</p><p>' + esc(t('donationDisclaimer')) + '</p>');
});
on('[data-deldon]', function (el) {
confirmAction(t('confirmDelete'), function () {
snapshot();
state.donations = state.donations.filter(function (d) { return d.id!== el.dataset.deldon;});
save(); render(); toast(t('deleted'), true);
});
});
/* volunteers */
var ash = $('#addShiftBtn'); if (ash) ash.onclick = function () { openShiftForm(null);};
on('[data-editshift]', function (el) {
openShiftForm(state.shifts.find(function (s) { return s.id === el.dataset.editshift;}));
});
on('[data-delshift]', function (el) {
confirmAction(t('confirmDelete'), function () {
snapshot();
state.shifts = state.shifts.filter(function (s) { return s.id!== el.dataset.delshift;});
save(); render(); toast(t('deleted'), true);
});
});
on('[data-remindshift]', function (el) {
var s = state.shifts.find(function (x) { return x.id === el.dataset.remindshift;});
var names = (s.assignees || []).map(function (id) {
var m = memberById(id); return m? m.name: '';
}).filter(Boolean).join('、');
copyText('' + s.title + ' · ' + s.role + '\n日期：' + s.date + ' ' +
s.time + '–' + s.endTime + '\n義工：' + names + '\n多謝你嘅服侍，請準時到場。');
});
var pr = $('#printRosterBtn');
if (pr) pr.onclick = function () {
printHtml(t('printRoster'), '<table><tr><th>' + esc(t('date')) + '</th><th>' +
esc(t('eventTitle')) + '</th><th>' + esc(t('role')) + '</th><th>' + esc(t('assignees')) +
'</th></tr>' + state.shifts.map(function (s) {
return '<tr><td>' + esc(s.date) + ' ' + esc(s.time) + '</td><td>' + esc(s.title) +
'</td><td>' + esc(s.role) + '</td><td>' + esc((s.assignees || []).map(function (id) {
var m = memberById(id); return m? m.name: id;
}).join('、')) + '</td></tr>';
}).join('') + '</table>');
};
var es = $('#exportShiftsBtn');
if (es) es.onclick = function () {
var rows = [['date', 'time', 'endTime', 'title', 'role', 'needed', 'assignees']]
.concat(state.shifts.map(function (s) {
return [s.date, s.time, s.endTime, s.title, s.role, s.needed,
(s.assignees || []).map(function (id) {
var m = memberById(id); return m? m.name: id;
}).join(';')];
}));
download('roster.csv', '\uFEFF' + C.toCSV(rows), 'text/csv;charset=utf-8');
};
on('[data-swapshift]', function (el) {
openSwapForm(state.shifts.find(function (x) { return x.id === el.dataset.swapshift;}));
});
on('[data-swapaccept]', function (el) {
var res = C.respondSwap(state, el.dataset.swapaccept, true);
if (!res.ok) toast(res.error === 'conflict'? t('swapConflict'): t('error'));
else { save(); render(); toast(t('swapDone'));}
});
on('[data-swapreject]', function (el) {
C.respondSwap(state, el.dataset.swapreject, false); save(); render(); toast(t('swapRejected'));
});
on('[data-swapcancel]', function (el) {
C.cancelSwap(state, el.dataset.swapcancel); save(); render(); toast(t('swapCancelled'));
});
on('[data-swapremind]', function (el) {
var w = (state.swapRequests || []).find(function (x) { return x.id === el.dataset.swapremind;});
var sh = state.shifts.find(function (x) { return x.id === w.shiftId;});
var from = memberById(w.fromId), to = memberById(w.toId);
copyText(t('swapRequest') + '：' + (sh? sh.title + ' · ' + sh.role + '\n' + sh.date + ' ' + sh.time: '') +
'\n' + (from? from.name: '') + ' → ' + (to? to.name: '') +
(w.note? '\n' + w.note: '') + '\n請回覆是否接受換班，多謝！');
});
/* notices */
var an = $('#addNoticeBtn'); if (an) an.onclick = function () { openNoticeForm(null);};
on('[data-libtemplate]', function (el) { openTemplatePicker(el.dataset.libtemplate);});
on('[data-template]', function (el) { openNoticeForm(null, TEMPLATES[el.dataset.template]);});
on('[data-copynotice]', function (el) {
var n = state.announcements.find(function (x) { return x.id === el.dataset.copynotice;});
copyText(n.title + '\n' + n.body);
});
on('[data-sentnotice]', function (el) {
var n = state.announcements.find(function (x) { return x.id === el.dataset.sentnotice;});
n.status = 'sent'; n.sentAt = new Date().toISOString();
save(); render(); toast(t('saved'));
});
on('[data-editnotice]', function (el) {
openNoticeForm(state.announcements.find(function (x) { return x.id === el.dataset.editnotice;}));
});
on('[data-polishnotice]', function (el) {
polishNotice(state.announcements.find(function (x) { return x.id === el.dataset.polishnotice;}));
});
on('[data-delnotice]', function (el) {
confirmAction(t('confirmDelete'), function () {
snapshot();
state.announcements = state.announcements.filter(function (n) { return n.id!== el.dataset.delnotice;});
save(); render(); toast(t('deleted'), true);
});
});
/* reports */
on('[data-report-preset]', function (el) {
reportPreset = el.dataset.reportPreset;
if (reportPreset !== 'custom') { reportFrom = ''; reportTo = '';}
render();
});
on('[data-report-type]', function (el) { reportType = el.dataset.reportType; render();});
['reportFrom', 'reportTo'].forEach(function (name) {
var inp = $('input[name="' + name + '"]');
if (inp) inp.onchange = function () {
if (name === 'reportFrom') reportFrom = inp.value; else reportTo = inp.value;
reportPreset = 'custom'; render();
};
});
var rdd = $('input[name="reportDonorDetail"]');
if (rdd) rdd.onchange = function () { reportDonorDetail = rdd.checked; render();};
var rct = $('input[name="reportContacts"]');
if (rct) rct.onchange = function () { reportContacts = rct.checked; render();};
var sro = $('#saveReportOrgBtn');
if (sro) sro.onclick = function () {
state.org.name = $('input[name="reportOrg"]').value.trim();
save(); render(); toast(t('saved'));
};
var er = $('#exportReportBtn');
if (er) er.onclick = function () {
var rep = currentReport();
guardPersonal(rep, function () {
download('gathersteward-' + rep.type + '-report-' + rep.from + '_' + rep.to + '.csv',
C.reportToCSV(rep, reportLabels(rep)), 'text/csv;charset=utf-8');
});
};
var prep = $('#printReportBtn');
if (prep) prep.onclick = function () {
var rep = currentReport();
guardPersonal(rep, function () {
var inner = '<p>' + esc(t('dateRangeLabel')) + '：' + esc(rep.from) + ' ~ ' +
esc(rep.to) + ' · ' + esc(t('generatedOn')) + '：' + esc(C.todayStr()) + '</p>' +
'<h2>' + esc(t('summaryLabel')) + '</h2><table><tbody>' +
rep.summary.map(function (item) {
return '<tr><th>' + esc(t(REPORT_SUMMARY_KEYS[item.key] || item.key)) +
'</th><td>' + esc(reportValueText(item)) + '</td></tr>';
}).join('') + '</tbody></table>' +
rep.tables.map(function (tb) {
return '<h2>' + esc(t(REPORT_TABLE_KEYS[tb.id] || tb.id)) + '</h2><table><thead><tr>' +
tb.columns.map(function (c) {
return '<th>' + esc(t(REPORT_COL_KEYS[c] || c)) + '</th>';
}).join('') + '</tr></thead><tbody>' +
(tb.rows.map(function (r) {
return '<tr>' + tb.columns.map(function (c) {
return '<td>' + esc(reportCellText(c, r[c])) + '</td>';
}).join('') + '</tr>';
}).join('') || '<tr><td>' + esc(t('noData')) + '</td></tr>') +
'</tbody></table>';
}).join('');
printHtml(t(REPORT_TYPE_KEYS[rep.type]), inner);
});
};
var crb = $('#copyReportBtn');
if (crb) crb.onclick = function () {
var rep = currentReport();
guardPersonal(rep, function () { copyText(reportSummaryText(rep));});
};
/* AI */
if ($('#guideResult')) {
guideRecommend();
['gPurpose', 'gBudget', 'gPrivacy'].forEach(function (name) {
$('select[name="' + name + '"]').onchange = guideRecommend;
});
}
var aa = $('#addAgentBtn'); if (aa) aa.onclick = function () { openAgentForm('ollama');};
on('[data-delagent]', function (el) {
var agents = loadAgents();
agents.splice(+el.dataset.delagent, 1);
saveAgents(agents); render(); toast(t('deleted'));
});
on('[data-testagent]', function (el) {
var agent = loadAgents()[+el.dataset.testagent];
toast(t('aiWorking'));
aiChat(agent, '回覆「OK」兩個字就得。').then(function (text) {
toast(text? '✓ ' + text.slice(0, 40): t('aiFail'));
}).catch(function () { toast(t('aiFail'));});
});
/* settings */
var ss = $('#saveSettingsBtn');
if (ss) ss.onclick = function () {
state.org.name = $('input[name="orgName"]').value.trim();
state.org.currency = $('input[name="currency"]').value.trim() || 'HK$';
state.settings.fontScale = parseFloat($('select[name="fontScale"]').value) || 1;
state.settings.idleLockMin = Math.max(0, parseInt($('input[name="idleLockMin"]').value, 10) || 0);
state.settings.contrast = $('input[name="contrast"]').checked;
state.settings.reducedMotion = $('input[name="reducedMotion"]').checked;
state.settings.hideAmounts = $('input[name="hideAmounts"]').checked;
state.settings.lockSensitive = $('input[name="lockSensitive"]').checked;
var otsEl = $('select[name="orgType"]');
if (otsEl) state.settings.orgType = otsEl.value;
var anEl = $('input[name="actorName"]');
if (anEl) state.settings.actorName = anEl.value.trim();
var bdEl = $('input[name="birthdayReminders"]');
if (bdEl) state.settings.birthdayReminders = bdEl.checked;
var raEl = $('input[name="roomApproval"]');
if (raEl) state.settings.roomApproval = raEl.checked;
var kiEl = $('input[name="kioskIdleSec"]');
if (kiEl) state.settings.kioskIdleSec = Math.max(15, parseInt(kiEl.value, 10) || 60);
var ucEl = $('input[name="updateCheck"]');
if (ucEl) state.settings.updateCheck = ucEl.checked;
var gpEl = $('input[name="gentlePopups"]');
if (gpEl) state.settings.gentlePopups = gpEl.checked;
var fmEl = $('input[name="focusMode"]');
if (fmEl) state.settings.focusMode = fmEl.checked;
state.settings.quietHours = {
enabled: !!($('input[name="quietEnabled"]') || {}).checked,
from: ($('input[name="quietFrom"]') || {}).value || '10:00',
to: ($('input[name="quietTo"]') || {}).value || '12:30', days: [0]};
save(); render(); toast(t('saved'));
};
var ra = $('#readAloudBtn');
if (ra) ra.onclick = function () {
if (!('speechSynthesis' in window)) { toast(t('error')); return;}
var u = new SpeechSynthesisUtterance($('#main').innerText.slice(0, 800));
u.lang = 'zh-HK'; u.rate = 0.95;
speechSynthesis.cancel(); speechSynthesis.speak(u);
};
var sp = $('#setPinBtn');
if (sp) sp.onclick = function () {
var pin = $('#pinInput').value.trim();
if (!/^\d{4,8}$/.test(pin)) { toast(t('required')); return;}
state.settings.pinHash = C.hashPin(pin);
unlocked = true; save(); render(); toast(t('saved'));
};
var rp = $('#removePinBtn');
if (rp) rp.onclick = function () {
state.settings.pinHash = ''; unlocked = true; save(); render(); toast(t('saved'));
};
var ln = $('#lockNowBtn'); if (ln) ln.onclick = function () { unlocked = false; showLock();};
var bk = $('#backupBtn');
if (bk) bk.onclick = function () { doBackup(); render(); toast(t('saved'));};
var brd = $('#backupRemindDays');
if (brd) brd.onchange = function () {
state.settings.backupRemindDays = Math.max(1, Math.min(365, parseInt(brd.value, 10) || 14));
save(); render();
};
var ib = $('#integrityBtn'); if (ib) ib.onclick = showIntegrity;
var imp = $('#importFile');
if (imp) imp.onchange = function () {
var file = imp.files[0]; if (!file) return;
file.text().then(function (text) {
try {
var v = C.validateImport(JSON.parse(text));
if (!v.ok) { toast(t('error') + '：' + v.error); return;}
var diff = C.importDiff(state, v.state);
var rowsHtml = C.COLLECTIONS.map(function (k) {
var c = diff.collections[k];
return '<tr><td>' + esc(k) + '</td><td>' + c.current + '</td><td>' + c.incoming +
'</td><td>+' + c.added.length + '</td><td>' + c.changed.length + '</td><td>' +
c.removed.length + '</td></tr>';
}).join('');
openModal(t('importPreview'),
'<table><thead><tr><th></th><th>' + esc(t('total')) + '</th><th>→</th><th>' +
esc(t('importAdded')) + '</th><th>' + esc(t('importChanged')) + '</th><th>' +
esc(t('importRemoved')) + '</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>' +
selectField(t('importStrategy'), 'strategy', [
{ value: 'merge-keep-current', label: t('strategyMergeKeep')},
{ value: 'merge-use-imported', label: t('strategyMergeImported')},
{ value: 'replace', label: t('strategyReplace')},
{ value: 'keep', label: t('strategyKeepCurrent')}], 'merge-keep-current'),
function (d) {
if (d.strategy === 'keep') { toast(t('saved')); return;}
snapshot();
var keepLang = lang(), keepMode = mode(), keepPin = state.settings.pinHash;
var keepBackup = state.settings.lastBackupAt;
state = C.mergeImport(state, v.state, d.strategy);
state.settings.lang = keepLang; state.settings.mode = keepMode;
state.settings.pinHash = keepPin;
if (!state.settings.lastBackupAt) state.settings.lastBackupAt = keepBackup;
unlocked = true; save(); render(); toast(t('saved'), true);
});
} catch (e) { toast(t('error'));}
});
};
var ca = $('#clearAllBtn');
if (ca) ca.onclick = function () {
confirmAction(t('confirmClear'), function () {
snapshot();
var keep = { lang: lang(), mode: mode()};
state = C.emptyState();
state.settings.lang = keep.lang; state.settings.mode = keep.mode;
unlocked = true; save(); render(); toast(t('deleted'), true);
});
};
}

/* ---------- lock / idle ---------- */
function showLock() {
$('#lockTitle').textContent = t('pinEnter');
$('#lockError').textContent = '';
$('#lockPin').value = '';
$('#lockScreen').hidden = false;
$('#lockPin').focus();
}
$('#lockForm').addEventListener('submit', function (e) {
e.preventDefault();
if (C.hashPin($('#lockPin').value.trim()) === state.settings.pinHash) {
unlocked = true;
$('#lockScreen').hidden = true;
render();
} else {
$('#lockError').textContent = t('pinWrong');
}
});
function resetIdle() {
clearTimeout(idleTimer);
var mins = state.settings.idleLockMin;
if (mins > 0 && state.settings.pinHash) {
idleTimer = setTimeout(function () { unlocked = false; showLock();}, mins * 60000);
}
}
['click', 'keydown', 'touchstart'].forEach(function (ev) {
document.addEventListener(ev, resetIdle, { passive: true});
});

/* ---------- boot ---------- */
$('#langSel').onchange = function () {
state.settings.lang = this.value; save(); render();
};
$('#modeBtn').onclick = function () {
state.settings.mode = isAdv()? 'general': 'advanced';
save(); render();
toast(isAdv()? t('advancedMode'): t('generalMode'));
};
$('#lockBtn').onclick = function () { unlocked = false; showLock();};
var bellBtn = $('#bellBtn');
if (bellBtn) bellBtn.onclick = openNotificationCenter;

if (location.search.indexOf('autotest=1') >= 0) {
window.__GS_AUTOTEST__ = function () {
var s = C.emptyState();
s.events.push({ id: 'e1', title: 'T', date: C.todayStr(), time: '10:00', capacity: 1});
var r1 = C.register(s, 'e1', { name: 'A'});
var r2 = C.register(s, 'e1', { name: 'B'});
var c = C.cancelRegistration(s, r1.registration.id);
var rep = C.buildReport(s, 'summary', { from: C.todayStr(), to: C.todayStr()});
var bc = C.code39Bars('GS-0001');
var integ = C.integrityCheck(s);
return { ok: r1.ok && r2.waitlisted &&!!c.promoted && rep.summary.length > 0 &&
bc.bars.length > 10 && integ.issues.length >= 0 &&
C.qrEncode('GS-A-0001').size === 21 &&
C.parseScannedCode('GS-A-0001').kind === 'asset' &&
C.compareVersion('1.4.0', '1.3.0') === 1 &&
C.makeZip([{ name: 'a.txt', content: 'hi' }]).length > 50, version: C.VERSION};
};
}
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
navigator.serviceWorker.register('sw.js').then(function (reg) {
reg.addEventListener('updatefound', function () {
var nw = reg.installing;
if (!nw) return;
nw.addEventListener('statechange', function () {
if (nw.state === 'installed' && navigator.serviceWorker.controller) {
showUpdatePopup({ version: 'new', notes: {} });
}
});
});
}).catch(function () { /* offline optional */});
}
if (state.settings.updateCheck !== false && navigator.onLine) {
var lastCheck = state.settings.lastUpdateCheckAt || '';
if (!lastCheck || Date.now() - new Date(lastCheck).getTime() > 24 * 3600 * 1000) {
setTimeout(function () { checkForUpdate(false); }, 4000);
}
}
render();
if (state.settings.pinHash &&!unlocked) showLock();
})();
