/* GatherSteward core tests — node tests/test_core.js */
'use strict';
const C = require('../js/core.js');
const I = require('../js/i18n.js');
let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; } else { fail++; console.error('FAIL:', name); }
}
function eq(a, b, name) { ok(a === b, name + ' (' + a + ' !== ' + b + ')'); }

/* registration capacity + waitlist + promotion */
let s = C.emptyState();
s.events.push({ id: 'e1', title: 'Camp', date: '2026-12-25', time: '10:00', capacity: 2 });
let r1 = C.register(s, 'e1', { name: 'A', phone: '111' });
let r2 = C.register(s, 'e1', { name: 'B', phone: '222' });
let r3 = C.register(s, 'e1', { name: 'C', phone: '333' });
eq(r1.registration.status, 'confirmed', 'first confirmed');
eq(r3.registration.status, 'waitlist', 'third waitlisted');
ok(r3.waitlisted, 'waitlisted flag');
let dup = C.register(s, 'e1', { name: 'A', phone: '111' });
ok(!dup.ok && dup.error === 'duplicate', 'duplicate rejected');
let cancel = C.cancelRegistration(s, r1.registration.id);
ok(cancel.promoted && cancel.promoted.name === 'C', 'waitlist promoted on cancel');
eq(C.confirmedCount(s, 'e1'), 2, 'confirmed count after promotion');
let unlimited = C.emptyState();
unlimited.events.push({ id: 'e', title: 'X', date: '2026-01-01', capacity: 0 });
for (let i = 0; i < 50; i++) C.register(unlimited, 'e', { name: 'P' + i });
eq(C.confirmedCount(unlimited, 'e'), 50, 'unlimited capacity');

/* check-in + code + stats */
s.members.push({ id: 'm1', code: 'GS-0001', name: 'B' });
s.registrations.find(r => r.name === 'B').memberId = 'm1';
let ci = C.checkinByCode(s, 'e1', 'gs-0001');
ok(ci.ok && ci.registration.checkin === 'present', 'checkin by code case-insensitive');
eq(C.checkinByCode(s, 'e1', 'GS-9999').error, 'code-not-found', 'bad code');
C.checkin(s, r3.registration.id, 'late');
let stats = C.attendanceStats(s, 'e1');
eq(stats.attended, 2, 'attended present+late');
eq(stats.rate, 100, 'attendance rate');
eq(C.checkin(s, r1.registration.id, 'present').error, 'cancelled', 'cancelled cannot checkin');

/* donations */
let d = C.emptyState();
d.donations.push(
  { date: '2026-01-05', donor: 'A', fund: '常費', method: '現金', amount: 100.005, status: 'verified' },
  { date: '2026-02-05', donor: '', anonymous: true, fund: '宣教', method: 'FPS', amount: 250, status: 'pending' },
  { date: '2025-12-31', donor: 'B', fund: '常費', method: '現金', amount: 999, status: 'verified' });
let sum = C.donationSummary(d, { year: '2026' });
eq(sum.count, 2, 'donation year filter');
eq(sum.total, 350.01, 'donation total rounded');
eq(sum.verifiedTotal, 100.01, 'verified total');
eq(sum.byFund['宣教'], 250, 'by fund');
let rn1 = C.nextReceiptNo(d, 2026), rn2 = C.nextReceiptNo(d, 2026);
ok(rn1 !== rn2 && /^R2026-\d{5}$/.test(rn1), 'receipt numbers unique format');

/* shifts: conflicts, vacancies, hours */
let v = C.emptyState();
v.shifts.push({ id: 's1', title: '崇拜', role: '招待', date: '2026-12-20', time: '09:00', endTime: '11:00', needed: 2, assignees: ['m1'] });
let conflicts = C.shiftConflicts(v, { date: '2026-12-20', time: '10:00', endTime: '12:00', assignees: ['m1'] });
eq(conflicts.length, 1, 'overlap conflict detected');
eq(C.shiftConflicts(v, { date: '2026-12-20', time: '11:00', endTime: '12:00', assignees: ['m1'] }).length, 0, 'adjacent no conflict');
eq(C.shiftConflicts(v, { id: 's1', date: '2026-12-20', time: '09:00', endTime: '11:00', assignees: ['m1'] }).length, 0, 'self excluded');
eq(C.shiftVacancies(v, '2026-12-01')[0].missing, 1, 'vacancy count');
eq(C.volunteerHours(v, {})['m1'], 2, 'volunteer hours');

/* recurrence */
let weekly = C.expandRecurrence({ id: 'w', title: 'W', date: '2026-12-19', recurrence: 'weekly' }, 3);
eq(weekly.map(e => e.date).join(','), '2026-12-19,2026-12-26,2027-01-02', 'weekly expansion');
let monthly = C.expandRecurrence({ id: 'm', title: 'M', date: '2026-01-15', recurrence: 'monthly' }, 3);
eq(monthly.map(e => e.date).join(','), '2026-01-15,2026-02-15,2026-03-15', 'monthly expansion');
eq(C.expandRecurrence({ id: 'n', date: '2026-01-01', recurrence: 'none' }, 10).length, 1, 'none = single');

/* XSS + CSV injection */
eq(C.escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;', 'escapeHtml');
eq(C.csvCell('=2+5'), "'=2+5", 'csv formula guard =');
eq(C.csvCell('+cmd'), "'+cmd", 'csv formula guard +');
eq(C.csvCell('@SUM(A1)'), "'@SUM(A1)", 'csv formula guard @');
eq(C.csvCell('a"b'), '"a""b"', 'csv quote escape');
let csv = C.toCSV([['name', 'note'], ['陳,小明', 'line1\nline2']]);
let parsed = C.parseCSV(csv);
eq(parsed[1][0], '陳,小明', 'csv roundtrip comma');
eq(parsed[1][1], 'line1\nline2', 'csv roundtrip newline');

/* members CSV import */
let imp = C.membersFromCSV('name,phone,email,group,tags\n陳小明,91234567,a@b.c,青年團契,詩班;招待\n,123,,,', 0);
eq(imp.members.length, 1, 'csv import count');
eq(imp.skipped, 1, 'csv import skipped blank');
eq(imp.members[0].code, 'GS-0001', 'csv import code');
eq(imp.members[0].tags.length, 2, 'csv import tags');
let impZh = C.membersFromCSV('姓名,電話\n李美玲,98765432', 5);
eq(impZh.members[0].code, 'GS-0006', 'csv import zh header + seq');

/* export strips secrets + PIN */
let secretState = C.emptyState();
secretState.settings.pinHash = 'fnv64:abc';
secretState.members.push({ id: 'm', name: 'A', apiKey: 'fake-test-key-should-not-export' });
let exported = C.exportData(secretState);
let exportedStr = JSON.stringify(exported);
ok(exportedStr.indexOf('fake-test-key') < 0, 'export strips apiKey');
eq(exported.data.settings.pinHash, '', 'export strips pinHash');
let round = C.validateImport(exported);
ok(round.ok && round.state.members.length === 1, 'import roundtrip');
ok(!C.validateImport(null).ok, 'import rejects null');
ok(!C.validateImport({ data: { members: 'nope' } }).ok, 'import rejects bad type');
ok(!C.validateImport({ hello: 1 }).ok, 'import rejects no data');
let evil = C.validateImport({ data: { members: [], settings: { pinHash: 'x', lang: 'en' },
  agents: [{ apiKey: 'fake-evil-key' }] } });
ok(evil.ok && evil.state.settings.pinHash === '' &&
  JSON.stringify(evil.state).indexOf('fake-evil') < 0, 'import strips pin + agents');

/* AI helpers */
eq(C.guessProvider('sk-ant-abc'), 'anthropic', 'guess anthropic');
eq(C.guessProvider('gsk_abc'), 'groq', 'guess groq');
eq(C.guessProvider('sk-or-abc'), 'openrouter', 'guess openrouter');
eq(C.guessProvider(''), '', 'guess empty');
let anon = C.anonymizedSummary(s);
ok(!JSON.stringify(anon).includes('B') || anon.members === 1, 'anonymized summary counts only');
ok(!('donationTotal' in anon), 'anonymized summary no donation amounts');

/* PIN hash */
ok(C.hashPin('1234') === C.hashPin('1234'), 'pin hash deterministic');
ok(C.hashPin('1234') !== C.hashPin('1235'), 'pin hash differs');
ok(C.hashPin('1234').indexOf('1234') < 0, 'pin hash hides pin');


/* ---- report centre v1.1.0 ---- */
eq(C.VERSION, '1.4.0', 'version 1.4.0');
/* date range presets: 2026-12-19 is a Saturday */
let rw = C.dateRange('week', '2026-12-19');
eq(rw.from + '~' + rw.to, '2026-12-14~2026-12-20', 'week range Mon-Sun');
let rm = C.dateRange('month', '2026-12-19');
eq(rm.from + '~' + rm.to, '2026-12-01~2026-12-31', 'month range');
let rq = C.dateRange('quarter', '2026-12-19');
eq(rq.from + '~' + rq.to, '2026-10-01~2026-12-31', 'quarter range');
let ry = C.dateRange('year', '2026-12-19');
eq(ry.from + '~' + ry.to, '2026-01-01~2026-12-31', 'year range');
let rc = C.dateRange('custom', '2026-12-19', '2026-12-31', '2026-12-01');
eq(rc.from + '~' + rc.to, '2026-12-01~2026-12-31', 'custom range swaps reversed');
let rfeb = C.dateRange('month', '2024-02-10');
eq(rfeb.to, '2024-02-29', 'leap year Feb month end');
ok(C.inRange('2026-12-19', rm) && !C.inRange('2026-11-30', rm), 'inRange filter');

let rs = C.emptyState();
rs.org.name = '測試堂會';
rs.members.push(
  { id: 'm1', code: 'GS-0001', name: '陳小明', phone: '91234567', email: 'a@b.c',
    group: '青年團契', tags: ['詩班'], consent: true, createdAt: '2026-12-05T10:00:00Z' },
  { id: 'm2', code: 'GS-0002', name: '李美玲', phone: '98765432', email: '',
    group: '婦女團契', tags: ['詩班', '招待'], consent: false, isChild: false,
    createdAt: '2026-06-01T10:00:00Z' },
  { id: 'm3', code: 'GS-0003', name: '小朋友', phone: '', email: '',
    group: '兒童主日學', tags: [], consent: true, isChild: true,
    createdAt: '2026-12-10T10:00:00Z' });
rs.events.push(
  { id: 'e1', title: '主日崇拜', date: '2026-12-06', time: '10:00', capacity: 2 },
  { id: 'e2', title: '舊活動', date: '2026-11-01', time: '10:00', capacity: 0 });
C.register(rs, 'e1', { memberId: 'm1', name: '陳小明' });
C.register(rs, 'e1', { memberId: 'm2', name: '李美玲' });
let waitReg = C.register(rs, 'e1', { memberId: 'm3', name: '小朋友' });
ok(waitReg.waitlisted, 'report fixture waitlist');
C.checkin(rs, rs.registrations[0].id, 'present');
C.checkin(rs, rs.registrations[1].id, 'late');
rs.donations.push(
  { date: '2026-12-06', donor: '陳小明', fund: '常費', method: '現金', amount: 1000, status: 'verified', receiptNo: 'R1' },
  { date: '2026-12-13', donor: '', anonymous: true, fund: '宣教', method: 'FPS', amount: 500, status: 'pending', receiptNo: 'R2' },
  { date: '2026-11-01', donor: '陳小明', fund: '常費', method: '現金', amount: 9999, status: 'verified', receiptNo: 'R0' });
rs.shifts.push(
  { id: 's1', title: '主日崇拜', role: '招待', date: '2026-12-06', time: '09:00', endTime: '11:00', needed: 2, assignees: ['m1'] },
  { id: 's2', title: '主日崇拜', role: '音響', date: '2026-12-06', time: '09:00', endTime: '12:00', needed: 1, assignees: ['m2'] });
rs.announcements.push(
  { id: 'n1', title: '聖誕活動', body: 'x', audience: '青年團契', status: 'sent',
    createdAt: '2026-12-01T10:00:00Z', sentAt: '2026-12-02T10:00:00Z' },
  { id: 'n2', title: '草稿通告', body: 'y', audience: '', status: 'draft',
    createdAt: '2026-12-15T10:00:00Z', sentAt: '' },
  { id: 'n3', title: '舊通告', body: 'z', audience: '', status: 'sent',
    createdAt: '2026-11-01T10:00:00Z', sentAt: '2026-11-01T10:00:00Z' });
const dec = { from: '2026-12-01', to: '2026-12-31' };
function metric(rep, key) { return rep.summary.find(x => x.key === key).value; }

let repSum = C.buildReport(rs, 'summary', dec);
eq(metric(repSum, 'eventCount'), 1, 'summary events in range only');
eq(metric(repSum, 'attendedVisits'), 2, 'summary attended visits');
eq(metric(repSum, 'attendanceRate'), 100, 'summary attendance rate');
eq(metric(repSum, 'newMembers'), 2, 'summary new members in range');
eq(metric(repSum, 'volunteerHours'), 5, 'summary volunteer hours');
eq(metric(repSum, 'donationTotal'), 1500, 'summary donation total in range');
eq(repSum.org, '測試堂會', 'report org header');
ok(repSum.sensitiveAmounts, 'summary flags sensitive amounts');

let repEv = C.buildReport(rs, 'events', dec);
eq(metric(repEv, 'confirmed'), 2, 'events confirmed');
eq(metric(repEv, 'waitlist'), 1, 'events waitlist');
eq(metric(repEv, 'late'), 1, 'events late');
eq(repEv.tables[0].rows[0].rate, 100, 'events per-event rate');

let repMem = C.buildReport(rs, 'members', dec);
eq(metric(repMem, 'memberTotal'), 3, 'members total');
eq(metric(repMem, 'consentCount'), 2, 'members consent count');
eq(metric(repMem, 'childCount'), 1, 'members child count');
ok(!JSON.stringify(repMem).includes('91234567'), 'members default no phone');
ok(!repMem.containsContacts && !repMem.containsPersonal, 'members default not personal');
let repMemDetail = C.buildReport(rs, 'members', Object.assign({}, dec, { includeContacts: true }));
ok(JSON.stringify(repMemDetail).includes('91234567'), 'members opt-in contacts listed');
ok(repMemDetail.containsContacts && repMemDetail.containsPersonal, 'members detail flagged');

let repDon = C.buildReport(rs, 'donations', dec);
eq(metric(repDon, 'donationTotal'), 1500, 'donations total');
eq(metric(repDon, 'pendingVerifyCount'), 1, 'donations pending dual-verify count');
eq(metric(repDon, 'pendingTotal'), 500, 'donations pending total');
ok(!JSON.stringify(repDon).includes('陳小明'), 'donations default anonymous aggregate');
ok(!repDon.containsDonorDetail && !repDon.containsPersonal, 'donations default not personal');
let byMonthTbl = repDon.tables.find(tb => tb.id === 'byMonth');
eq(byMonthTbl.rows[0].label + ':' + byMonthTbl.rows[0].amount, '2026-12:1500', 'donations by month');
let repDonDetail = C.buildReport(rs, 'donations', Object.assign({}, dec, { includeDonorDetail: true }));
ok(JSON.stringify(repDonDetail).includes('陳小明'), 'donations opt-in detail lists donor');
ok(repDonDetail.containsDonorDetail && repDonDetail.containsPersonal, 'donations detail flagged');

let repVol = C.buildReport(rs, 'volunteers', dec);
eq(metric(repVol, 'volunteerHours'), 5, 'volunteers total hours');
eq(metric(repVol, 'vacancyShifts'), 1, 'volunteers vacancy shifts');
eq(metric(repVol, 'missingPeople'), 1, 'volunteers missing people');
eq(metric(repVol, 'fillRate'), 67, 'volunteers fill rate');
eq(repVol.tables[0].rows[0].name, '李美玲', 'volunteers per-person sorted by hours');
ok(repVol.containsPersonal, 'volunteers names flagged personal');

let repNot = C.buildReport(rs, 'notices', dec);
eq(metric(repNot, 'noticeTotal'), 2, 'notices in range');
eq(metric(repNot, 'noticeSent'), 1, 'notices sent');
eq(metric(repNot, 'noticeDraft'), 1, 'notices draft');

let repBad = C.buildReport(rs, 'nonsense', dec);
eq(repBad.type, 'summary', 'unknown report type falls back to summary');
let repEmpty = C.buildReport(C.emptyState(), 'summary', dec);
eq(metric(repEmpty, 'eventCount'), 0, 'empty state report zero');
eq(metric(repEmpty, 'attendanceRate'), 0, 'empty state rate zero no NaN');

/* report CSV: BOM, header, content, formula-injection guard */
rs.events.push({ id: 'e3', title: '=SUM(A1:A9)', date: '2026-12-20', time: '10:00', capacity: 0 });
let repCsv = C.reportToCSV(C.buildReport(rs, 'events', dec),
  { title: '活動報表', org: '測試堂會', range: '2026-12-01 ~ 2026-12-31' });
ok(repCsv.charCodeAt(0) === 0xFEFF, 'report CSV has UTF-8 BOM');
ok(repCsv.includes('活動報表') && repCsv.includes('測試堂會'), 'report CSV header org/title');
ok(repCsv.includes("'=SUM(A1:A9)"), 'report CSV formula injection guard');
ok(!repCsv.includes('91234567'), 'report CSV no contact leak');
let repDonCsv = C.reportToCSV(repDon, { title: '奉獻報表' });
ok(!repDonCsv.includes('陳小明'), 'donation CSV default anonymous');
ok(repDonCsv.includes('1500'), 'donation CSV contains total');

/* ---- v1.2.0 reliability ---- */
let bkState = C.emptyState();
ok(!C.backupStatus(bkState, '2026-12-19').overdue, 'no data no backup nag');
bkState.members.push({ id: 'm1', code: 'GS-0001', name: 'A' });
let bk1 = C.backupStatus(bkState, '2026-12-19');
ok(bk1.never && bk1.overdue, 'never backed up overdue with data');
bkState.settings.lastBackupAt = '2026-12-10T10:00:00Z';
eq(C.backupStatus(bkState, '2026-12-19').daysSince, 9, 'backup days since');
ok(!C.backupStatus(bkState, '2026-12-19').overdue, 'recent backup not overdue');
bkState.settings.backupRemindDays = 7;
ok(C.backupStatus(bkState, '2026-12-19').overdue, 'custom remind days overdue');

let cur = C.emptyState(), inc = C.emptyState();
cur.members.push({ id: 'm1', code: 'GS-0001', name: '舊名' }, { id: 'm2', code: 'GS-0002', name: '保留' });
inc.members.push({ id: 'm1', code: 'GS-0001', name: '新名' }, { id: 'm3', code: 'GS-0003', name: '新增' });
let diff = C.importDiff(cur, inc);
eq(diff.collections.members.added.length, 1, 'import diff added');
eq(diff.collections.members.removed.length, 1, 'import diff removed');
eq(diff.collections.members.changed.length, 1, 'import diff changed');
ok(diff.hasConflict, 'import diff conflict flagged');
let mergedKeep = C.mergeImport(cur, inc, 'merge-keep-current');
eq(mergedKeep.members.length, 3, 'merge keep union count');
eq(mergedKeep.members.find(m => m.id === 'm1').name, '舊名', 'merge keep current wins');
let mergedImp = C.mergeImport(cur, inc, 'merge-use-imported');
eq(mergedImp.members.find(m => m.id === 'm1').name, '新名', 'merge imported wins');
eq(mergedImp.members.length, 3, 'merge imported keeps removed-local record');
eq(C.mergeImport(cur, inc, 'replace').members.length, 2, 'replace uses import only');
eq(cur.members.length, 2, 'merge does not mutate current');

let bad = C.emptyState();
bad.members.push({ id: 'm1', code: 'GS-0001', name: '陳小明', phone: '9123' },
  { id: 'm2', code: 'GS-0001', name: '陳小明', phone: '9123' },
  { id: 'kid', code: '', name: '小朋友', isChild: true });
bad.events.push({ id: 'e1', title: 'E', date: '2026-12-20', capacity: 1 });
bad.registrations.push({ id: 'r1', eventId: 'gone', memberId: 'm1', name: 'X', status: 'confirmed' },
  { id: 'r2', eventId: 'e1', memberId: 'ghost', name: 'Y', status: 'confirmed' },
  { id: 'r3', eventId: 'e1', memberId: 'm1', name: '陳小明', status: 'confirmed' });
bad.donations.push({ id: 'd1', date: '2026-12-01', amount: 0, receiptNo: 'R1' },
  { id: 'd2', date: '2026-12-01', amount: 100, receiptNo: 'R1', memberId: 'ghost' });
bad.shifts.push({ id: 's1', title: 'S', role: '招待', date: '2026-12-20', time: '09:00',
  endTime: '10:00', needed: 1, assignees: ['m1', 'm1', 'ghost'] });
let integ = C.integrityCheck(bad);
let types = integ.issues.map(i => i.type);
['duplicate-member-code','possible-duplicate-member','missing-member-code','child-no-pickup-info',
 'orphan-registration-event','orphan-registration-member','capacity-exceeded',
 'donation-bad-amount','duplicate-receipt','orphan-donation-member',
 'orphan-shift-assignee','duplicate-shift-assignee'].forEach(function (tp) {
  ok(types.indexOf(tp) >= 0, 'integrity detects ' + tp);
});
ok(!integ.ok && integ.errors >= 2, 'integrity errors counted');
let membersBefore = bad.members.length;
let actions = C.repairIntegrity(bad);
ok(actions.length >= 2, 'safe repair actions taken');
eq(bad.members.length, membersBefore, 'repair deletes nothing');
eq(bad.shifts[0].assignees.length, 2, 'repair dedupes assignees');
ok(bad.members.find(m => m.id === 'kid').code, 'repair assigns missing code');
eq(C.integrityCheck(C.emptyState()).issues.length, 0, 'empty state integrity clean');

/* ---- v1.2.0 pickup ---- */
let pk = C.emptyState();
pk.members.push({ id: 'kid', code: 'GS-0001', name: '小朋友', isChild: true,
  pickupPersons: '媽媽', pickupCode: '2468', emergency: '9123' },
  { id: 'adult', code: 'GS-0002', name: '大人' });
pk.events.push({ id: 'e1', title: '主日學', date: '2026-12-20', capacity: 0 });
let pkReg = C.register(pk, 'e1', { memberId: 'kid', name: '小朋友' }).registration;
C.register(pk, 'e1', { memberId: 'adult', name: '大人' });
C.checkin(pk, pkReg.id, 'present');
let plist = C.pickupList(pk, 'e1');
eq(plist.length, 1, 'pickup list children only');
eq(plist[0].pickupPersons, '媽媽', 'pickup authorised person shown');
ok(plist[0].hasPickupCode && !plist[0].warning, 'pickup code flag, no warning');
eq(C.verifyPickup(pk, pkReg.id, '媽媽', '0000').error, 'pickup-code-mismatch', 'pickup wrong code blocked');
ok(!pkReg.pickupStatus, 'failed pickup not recorded');
ok(C.verifyPickup(pk, pkReg.id, '媽媽', '2468').ok, 'pickup verified with code');
eq(C.pickupList(pk, 'e1')[0].pickupStatus, 'verified', 'pickup status recorded');
ok(C.clearPickup(pk, pkReg.id).ok && !pkReg.pickupStatus, 'pickup clear');

/* ---- v1.2.0 barcode ---- */
let bc = C.code39Bars('GS-0001');
eq(bc.text, 'GS-0001', 'code39 text');
ok(bc.bars.length > 20 && bc.width > 50, 'code39 bars generated');
ok(bc.bars.every(b => b.w === 1 || b.w === 3), 'code39 bar widths 1 or 3');
eq(C.code39Bars('').bars.length, 0, 'code39 empty');
eq(C.parseScannedCode('GS-0042').code, 'GS-0042', 'parse scanned member code');
eq(C.parseScannedCode('  gs-0042 ').kind, 'member', 'parse scanned lowercase');
eq(C.parseScannedCode('').kind, 'empty', 'parse scanned empty');

/* ---- v1.2.0 swaps ---- */
let sw = C.emptyState();
sw.members.push({ id: 'a', code: 'GS-0001', name: '甲' }, { id: 'b', code: 'GS-0002', name: '乙' },
  { id: 'c', code: 'GS-0003', name: '丙' });
sw.shifts.push({ id: 's1', title: '崇拜', role: '招待', date: '2026-12-20', time: '09:00',
  endTime: '11:00', needed: 1, assignees: ['a'] },
  { id: 's2', title: '崇拜', role: '音響', date: '2026-12-20', time: '10:00',
  endTime: '12:00', needed: 1, assignees: ['b'] });
eq(C.requestSwap(sw, 's1', 'b', 'c').error, 'from-not-assigned', 'swap from must be assigned');
let swap1 = C.requestSwap(sw, 's1', 'a', 'b');
ok(swap1.ok, 'swap request created');
eq(C.requestSwap(sw, 's1', 'a', 'c').error, 'swap-already-pending', 'swap duplicate pending blocked');
let swapConflict = C.respondSwap(sw, swap1.request.id, true);
ok(!swapConflict.ok && swapConflict.error === 'conflict', 'swap conflict rechecked on accept');
eq(sw.shifts[0].assignees[0], 'a', 'conflicted swap leaves roster unchanged');
ok(C.respondSwap(sw, swap1.request.id, false).ok, 'swap reject');
eq(swap1.request.status, 'rejected', 'swap rejected status');
let swap2 = C.requestSwap(sw, 's1', 'a', 'c');
ok(C.respondSwap(sw, swap2.request.id, true).ok, 'swap accept');
eq(sw.shifts[0].assignees[0], 'c', 'swap roster updated');
eq(C.respondSwap(sw, swap2.request.id, true).error, 'already-decided', 'swap decided once');
let swap3 = C.requestSwap(sw, 's1', 'c', 'a');
ok(C.cancelSwap(sw, swap3.request.id).ok, 'swap cancel');

/* ---- v1.2.0 family / small group + report tables ---- */
let fg = C.emptyState();
fg.members.push({ id: 'm1', code: 'GS-0001', name: '甲', group: '青年團契', family: '陳家', createdAt: '2026-12-01T00:00:00Z' },
  { id: 'm2', code: 'GS-0002', name: '乙', group: '青年團契', family: '陳家', createdAt: '2026-12-01T00:00:00Z' },
  { id: 'm3', code: 'GS-0003', name: '丙', group: '婦女團契', family: '李家', createdAt: '2026-12-01T00:00:00Z' });
fg.events.push({ id: 'e1', title: '崇拜', date: '2026-12-06', capacity: 0 });
['m1','m2','m3'].forEach(function (id) {
  let m = fg.members.find(x => x.id === id);
  C.register(fg, 'e1', { memberId: id, name: m.name });
});
C.checkin(fg, fg.registrations[0].id, 'present');
C.checkin(fg, fg.registrations[2].id, 'late');
let ga = C.groupAttendance(fg, dec);
eq(ga.byGroup.find(r => r.label === '青年團契').attended, 1, 'small group attended');
eq(ga.byGroup.find(r => r.label === '青年團契').rate, 50, 'small group rate');
eq(ga.byFamily.find(r => r.label === '陳家').confirmed, 2, 'family confirmed');
let repFgMem = C.buildReport(fg, 'members', dec);
eq(repFgMem.tables.find(tb => tb.id === 'byFamily').rows.find(r => r.label === '陳家').count, 2,
  'members report by family');
let repFgEv = C.buildReport(fg, 'events', dec);
ok(repFgEv.tables.some(tb => tb.id === 'bySmallGroup'), 'events report small group table');
ok(repFgEv.tables.some(tb => tb.id === 'byFamilyAttendance'), 'events report family table');

/* ---- v1.2.0 templates ---- */
['zh-Hant','zh-Hans','en'].forEach(function (lang) {
  ['worship','event','volunteer','thanksGiving','weather'].forEach(function (k) {
    let tpl = C.NOTICE_TEMPLATES[lang][k];
    ok(tpl && tpl.title && tpl.body, 'template ' + lang + '.' + k);
  });
});
eq(C.fillTemplate('{event} {date} {venue}', { event: '崇拜', date: '2026-12-20', venue: '禮堂' }),
  '崇拜 2026-12-20 禮堂', 'template variables filled');
eq(C.fillTemplate('{event} {missing}', { event: 'X' }), 'X {missing}', 'template missing var kept');

/* v1.2.0 import/export roundtrip keeps swaps, strips secrets */
let rt = C.emptyState();
rt.swapRequests.push({ id: 'w1', shiftId: 's1', fromId: 'a', toId: 'b', status: 'pending' });
rt.settings.lastBackupAt = '2026-12-19T00:00:00Z';
let rtBack = C.validateImport(C.exportData(rt));
ok(rtBack.ok && rtBack.state.swapRequests.length === 1, 'swap requests survive export/import');
eq(rtBack.state.settings.lastBackupAt, '2026-12-19T00:00:00Z', 'last backup survives import');
let csvFam = C.membersFromCSV('name,phone,group,family,pickup\n小朋友,9123,兒童主日學,陳家,媽媽', 0);
eq(csvFam.members[0].family, '陳家', 'csv import family');
eq(csvFam.members[0].pickupPersons, '媽媽', 'csv import pickup person');


/* ---- v1.3.0 QR ---- */
let qr1 = C.qrEncode('GS-A-0001');
eq(qr1.version, 1, 'qr short payload v1');
eq(qr1.size, 21, 'qr v1 size 21');
eq(qr1.modules.length, 21, 'qr modules rows');
ok(qr1.modules[0].slice(0, 7).join('') === '1111111', 'qr finder top row');
ok(qr1.modules[0][7] === 0 && qr1.modules[7][0] === 0, 'qr separator');
eq(C.qrEncode('GSMEMBER:GS-0001').version, 2, 'qr member payload v2');
ok(C.qrEncode('中文資產標籤測試').version >= 1, 'qr utf8 payload');
eq(C.qrEncode('A'.repeat(200)).version, 10, 'qr long payload v10');
eq(C.qrEncode('A'.repeat(400)), null, 'qr oversize returns null');
eq(C.parseScannedCode('GS-A-0123').kind, 'asset', 'scan asset code');
eq(C.parseScannedCode('GSASSET:GS-A-0123').code, 'GS-A-0123', 'scan asset prefix');
eq(C.parseScannedCode('GS-0001').kind, 'member', 'scan member code');
eq(C.parseScannedCode('GSMEMBER:GS-0001').code, 'GS-0001', 'scan member prefix');

/* ---- v1.3.0 assets ---- */
let as = C.emptyState();
as.assets.push({ id: 'a1', code: 'GS-A-0001', name: '音響', category: 'audio',
  floor: '1樓', location: '禮堂', cabinet: 'A櫃', custodian: '阿強', quantity: 2,
  status: 'available', purchaseDate: '2024-01-01', purchasePrice: 10000,
  warrantyUntil: '2020-01-01', usefulLifeYears: 5, salvageValue: 0, custom: {} });
as.assets.push({ id: 'a2', code: 'GS-A-0002', name: '電池', category: 'consumable',
  location: '接待處', quantity: 5, status: 'available', isConsumable: true,
  minQty: 10, purchasePrice: 5, custom: {} });
as.seq.asset = 2;
eq(C.nextAssetCode(as), 'GS-A-0003', 'next asset code');
eq(C.assetLocation(as.assets[0]), '1樓 / 禮堂 / A櫃', 'asset location hierarchy');
let loan1 = C.borrowAsset(as, 'a1', { borrower: '小明', qty: 1, dueDate: '2020-01-01', actor: '幹事' });
ok(loan1.ok, 'borrow ok');
eq(C.assetAvailableQty(as, as.assets[0]), 1, 'available qty after loan');
ok(!C.borrowAsset(as, 'a1', { borrower: '', qty: 1 }).ok, 'borrow needs borrower');
ok(!C.borrowAsset(as, 'a1', { borrower: 'x', qty: 99 }).ok, 'borrow over qty blocked');
eq(C.overdueLoans(as, '2026-12-19').length, 1, 'overdue loan listed');
ok(C.overdueLoans(as, '2026-12-19')[0].daysOverdue > 0, 'overdue days');
ok(C.returnAsset(as, loan1.loan.id, { actor: '幹事' }).ok, 'return ok');
eq(C.assetAvailableQty(as, as.assets[0]), 2, 'qty restored after return');
ok(as.assetAudit.length >= 2, 'asset audit logged');
let maint = C.addMaintenance(as, 'a1', { issue: '雜音', cost: 300, vendor: '維修公司', actor: '幹事' });
eq(as.assets[0].status, 'maintenance', 'maintenance status');
ok(C.completeMaintenance(as, maint.record.id, {}).ok, 'maintenance complete');
eq(as.assets[0].status, 'available', 'status restored after maintenance');
as.assetKits.push({ id: 'k1', name: '音響套裝', assetIds: ['a1', 'a2'] });
let kitRes = C.borrowKit(as, 'k1', { borrower: '敬拜隊', dueDate: '2026-12-25' });
ok(kitRes.ok && kitRes.loans.length === 2, 'kit borrow all');
let kit2 = C.borrowKit(as, 'k1', { borrower: 'y' });
ok(kit2.ok, 'kit second borrow while qty remains');
ok(!C.borrowKit(as, 'k1', { borrower: 'x' }).ok, 'kit all-or-nothing blocked');
kit2.loans.forEach(function (l) { C.returnAsset(as, l.id, {}); });
kitRes.loans.forEach(function (l) { C.returnAsset(as, l.id, {}); });
let resv = C.addReservation(as, { assetId: 'a1', title: '崇拜', date: '2026-12-20',
  time: '09:00', endTime: '11:00', qty: 2 });
ok(resv.ok, 'reservation ok');
ok(C.reservationConflicts(as, { assetId: 'a1', date: '2026-12-20', time: '10:00', endTime: '12:00', qty: 1 }).length >= 1,
  'reservation conflict detected');
eq(C.reservationConflicts(as, { assetId: 'a1', date: '2026-12-20', time: '11:00', endTime: '12:00', qty: 1 }).length, 0,
  'adjacent reservation no conflict');
let dep = C.assetDepreciation(as.assets[0], '2026-01-01');
ok(dep.currentValue < dep.cost && dep.currentValue >= 0, 'depreciation estimate');
let adj = C.adjustAssetQty(as, 'a2', -1, {});
ok(adj.ok && adj.low, 'consumable low stock flag');
let alerts = C.assetAlerts(as, '2026-12-19');
ok(alerts.lowStock.length === 1, 'low stock alert');
ok(alerts.warrantyExpired.length === 1, 'warranty expired alert');
let health = C.assetHealth(as, '2026-12-19');
ok(health.score < 100 && health.score >= 0, 'health score range');
let batch = C.batchUpdateAssets(as, ['a1', 'a2'], { location: '儲物室' }, '幹事');
eq(batch.changed, 2, 'batch update count');
let stock = C.startStocktake(as, { actor: '幹事' });
ok(stock.ok, 'stocktake start');
ok(C.markStocktake(as, stock.session.id, 'GS-A-0001', '副堂').ok, 'stocktake mark');
let srep = C.stocktakeReport(as, stock.session.id);
eq(srep.missing.length, 1, 'stocktake missing');
eq(srep.misplaced.length, 1, 'stocktake misplaced');
C.markStocktake(as, stock.session.id, 'GS-A-9999', '');
eq(C.stocktakeReport(as, stock.session.id).unexpectedCodes.length, 1, 'stocktake unexpected');
ok(C.finishStocktake(as, stock.session.id, '幹事').ok, 'stocktake finish');
let acsv = C.assetsFromCSV('name,category,location,quantity\n投影機,display,副堂,1\n=cmd,other,,2', 2);
eq(acsv.assets.length, 2, 'asset csv import');
eq(acsv.assets[0].code, 'GS-A-0003', 'asset csv code assigned');
ok(C.toCSV([['=HYPERLINK("x")']]).indexOf("'=") >= 0, 'csv formula injection guarded');
let asSum = C.assetSummary(as, '2026-12-19');
eq(asSum.total, 2, 'asset summary total');

/* ---- v1.3.0 claims ---- */
let cs = C.emptyState();
cs.settings.dualApprovalThreshold = 500;
cs.claims.push({ id: 'c1', claimNo: 'CL-0001', claimant: '小明', date: '2026-12-19',
  category: 'supplies', amount: 800, purpose: '物資', receiptNo: 'R1',
  payMethod: 'advance', advanceAmount: 1000, status: 'draft', audit: [] });
ok(!C.transitionClaim(cs, 'c1', 'approve', { actor: '部長' }).ok, 'cannot skip flow');
ok(C.transitionClaim(cs, 'c1', 'submit', { actor: '小明' }).ok, 'claim submit');
ok(!C.transitionClaim(cs, 'c1', 'leaderApprove', { actor: '小明' }).ok,
  'self approval blocked by name');
ok(C.transitionClaim(cs, 'c1', 'leaderApprove', { actor: '部長' }).ok, 'leader approve');
ok(C.transitionClaim(cs, 'c1', 'financeCheck', { actor: '財務' }).ok, 'finance check');
let ap1 = C.transitionClaim(cs, 'c1', 'approve', { actor: '財務' });
ok(ap1.ok && ap1.pendingSecond, 'dual approval pending second over threshold');
eq(cs.claims[0].status, 'financeChecked', 'not approved until second');
ok(!C.transitionClaim(cs, 'c1', 'secondApprove', { actor: '財務' }).ok,
  'second approver must differ');
ok(C.transitionClaim(cs, 'c1', 'secondApprove', { actor: '牧者' }).ok, 'second approve');
eq(cs.claims[0].status, 'approved', 'claim approved');
let settle = C.advanceSettlement(cs.claims[0]);
eq(settle.diff, -200, 'advance refund diff');
eq(settle.direction, 'refund', 'advance refund direction');
ok(C.transitionClaim(cs, 'c1', 'pay', { actor: '財務' }).ok, 'claim pay record');
ok(C.transitionClaim(cs, 'c1', 'complete', { actor: '財務' }).ok, 'claim complete');
ok(cs.claims[0].audit.length >= 6, 'claim audit trail');
cs.claims.push({ id: 'c2', claimNo: 'CL-0002', claimant: '小明', date: '2026-12-19',
  category: 'supplies', amount: 800, receiptNo: 'R1', status: 'draft', audit: [] });
ok(C.duplicateClaimWarnings(cs, cs.claims[1]).length >= 1, 'duplicate claim warning');
cs.settings.budgets = { 'cat:supplies': 1000 };
let bs = C.budgetStatus(cs, 'supplies', '', 800);
ok(bs.hasBudget && bs.over, 'budget over flag');
ok(!C.transitionClaim(cs, 'c2', 'reject', { actor: '部長' }).ok,
  'reject needs reason after submit only');
C.transitionClaim(cs, 'c2', 'submit', { actor: '小明' });
ok(C.transitionClaim(cs, 'c2', 'returnForInfo',
  { actor: '部長', reason: '缺單據' }).ok, 'return for info with reason');
eq(cs.claims[1].status, 'returned', 'claim returned');
let csum = C.claimsSummary(cs, { from: '2026-01-01', to: '2026-12-31' });
eq(csum.count, 2, 'claims summary count');
ok(C.claimsAccountingRows(cs, { from: '2026-01-01', to: '2026-12-31' }, {}).length >= 3,
  'accounting csv rows');

/* ---- v1.3.0 users / permissions ---- */
let us = C.emptyState();
ok(C.userCan(null, 'donations', 'view'), 'single-user mode full access');
let admin = C.makeUser('主任', 'admin', '1234');
let recep = C.makeUser('接待', 'reception', '5678');
us.users.push(admin, recep);
ok(C.verifyUserPin(admin, '1234') && !C.verifyUserPin(admin, '9999'), 'pin hash verify');
ok(admin.pinHash !== '1234', 'pin not stored plain');
ok(C.userCan(admin, 'claims', 'approve'), 'admin all permissions');
ok(C.userCan(recep, 'checkin', 'edit'), 'reception can check in');
ok(!C.userCan(recep, 'donations', 'view'), 'reception cannot view donations');
ok(!C.userCan(recep, 'claims', 'approve'), 'reception cannot approve claims');
recep.disabled = true;
ok(!C.userCan(recep, 'checkin', 'view'), 'disabled user denied');
let exp1 = C.exportData(us);
eq(exp1.data.users[0].pinHash, '', 'export strips pin hash');
let exp2 = C.exportData(cs);
ok(JSON.stringify(exp2).indexOf('clientId') < 0, 'export no client id');
cs.claims[0].receiptPhoto = 'data:image/jpeg;base64,xxx';
eq(C.exportData(cs, { includePhotos: false }).data.claims[0].receiptPhoto, '',
  'export can strip receipt photos');
ok(C.exportData(cs).data.claims[0].receiptPhoto.length > 0, 'export keeps photos by default');
eq(C.backupFileName('2026-12-19', false), 'gathersteward-backup-2026-12-19-v1.4.0.json',
  'backup file name');
eq(C.backupFileName('2026-12-19', true), 'gathersteward-backup-2026-12-19-v1.4.0.gsbak',
  'encrypted backup file name');
C.recordBackup(us, { destination: 'download', fileName: 'x.json', bytes: 10 });
eq(us.backupHistory.length, 1, 'backup history recorded');
ok(!!us.settings.lastBackupAt, 'last backup updated');

/* ---- v1.3.0 popups ---- */
let ps = C.emptyState();
ps.settings.lastBackupAt = '2020-01-01T00:00:00Z';
ps.claims.push({ id: 'pc1', claimNo: 'CL-9', claimant: '甲', amount: 100,
  status: 'submitted', date: '2026-12-19', audit: [] });
let pops = C.collectPopups(ps, '2026-12-19');
ok(pops.some(function (x) { return x.kind === 'backup-overdue'; }), 'popup backup overdue');
ok(pops.some(function (x) { return x.kind === 'claims-pending'; }), 'popup claim pending');
let nowMs = Date.now();
let f1 = C.filterPopups(pops, { now: nowMs, today: '2026-12-19',
  seen: {}, snoozed: {}, dismissedToday: {}, canView: function () { return true; } });
ok(f1.show.length >= 2, 'popups shown by default');
let key0 = C.popupKey(f1.show.find(function (x) { return x.severity !== 'important'; }));
let seen = {}; seen[key0] = nowMs;
let f2 = C.filterPopups(pops, { now: nowMs, today: '2026-12-19',
  seen: seen, snoozed: {}, dismissedToday: {}, canView: function () { return true; } });
ok(f2.show.every(function (x) { return C.popupKey(x) !== key0; }), 'popup dedupe seen');
ok(f2.bellOnly.some(function (x) { return C.popupKey(x.item) === key0; }), 'seen goes to bell');
let snoozed = {}; snoozed[key0] = nowMs + 3600000;
let f3 = C.filterPopups(pops, { now: nowMs, today: '2026-12-19',
  seen: {}, snoozed: snoozed, dismissedToday: {}, canView: function () { return true; } });
ok(f3.show.every(function (x) { return C.popupKey(x) !== key0; }), 'popup snooze');
let dismissed = {}; dismissed[key0] = '2026-12-19';
let f4 = C.filterPopups(pops, { now: nowMs, today: '2026-12-19',
  seen: {}, snoozed: {}, dismissedToday: dismissed, canView: function () { return true; } });
ok(f4.show.every(function (x) { return C.popupKey(x) !== key0; }), 'popup dismissed today');
let f5 = C.filterPopups(pops.concat([{ kind: 'donation-pending', refId: 'd1',
  module: 'donations', severity: 'normal', view: 'donations' }]),
  { now: nowMs, today: '2026-12-19', seen: {},
  snoozed: {}, dismissedToday: {},
  user: C.makeUser('接待', 'reception', '') });
ok(f5.show.every(function (x) { return x.module !== 'donations'; }),
  'popup permission filter');
let f6 = C.filterPopups(pops, { now: nowMs, today: '2026-12-19', seen: {},
  snoozed: {}, dismissedToday: {},
  settings: { gentlePopups: true, reducedMotion: true } });
eq(f6.show.length, 0, 'reduce motion bell only');
ok(f6.bellOnly.length >= 2, 'reduce motion bell list');
ok(C.inQuietHours({ quietHours: { enabled: true, from: '10:00', to: '12:30', days: [0] } },
  new Date('2026-12-20T11:00:00')), 'quiet hours sunday worship');
ok(!C.inQuietHours({ quietHours: { enabled: true, from: '10:00', to: '12:30', days: [0] } },
  new Date('2026-12-21T11:00:00')), 'quiet hours weekday off');

/* ---- v1.3.0 reports / integrity / org types ---- */
ok(C.REPORT_TYPES.indexOf('assets') >= 0, 'asset report type');
ok(C.REPORT_TYPES.indexOf('claims') >= 0, 'claims report type');
let arep = C.buildReport(as, 'assets', { from: '2026-01-01', to: '2026-12-31' }, {});
eq(arep.summary.find(function (x) { return x.key === 'assetTotal'; }).value, 2, 'asset report total');
ok(arep.tables.some(function (tb) { return tb.id === 'assetByCategory'; }),
  'asset report category table');
let crep = C.buildReport(cs, 'claims', { from: '2026-01-01', to: '2026-12-31' }, {});
ok(crep.sensitiveAmounts && crep.containsPersonal, 'claims report sensitive flags');
as.assets.push({ id: 'a9', code: 'GS-A-0001', name: '重複', quantity: 1, status: 'available' });
let integ2 = C.integrityCheck(as, '2026-12-19');
ok(integ2.issues.some(function (i) { return i.type === 'duplicate-asset-code'; }),
  'integrity duplicate asset code');
ok(integ2.issues.some(function (i) { return i.type === 'warranty-expired'; }),
  'integrity warranty expired');
let os = C.emptyState();
os.events.push({ id: 'e1', title: '數學班', date: '2026-12-20', time: '10:00',
  endTime: '11:00', venue: '課室 A' });
eq(C.venueConflicts(os, { date: '2026-12-20', time: '10:30', endTime: '11:30',
  venue: '課室 A' }).length, 1, 'classroom conflict');
eq(C.venueConflicts(os, { date: '2026-12-20', time: '11:00', endTime: '12:00',
  venue: '課室 A' }).length, 0, 'classroom adjacent ok');
os.members.push({ id: 'm1', name: '學生甲', monthlyFee: 800 });
os.feeCharges.push({ id: 'f1', memberId: 'm1', name: '學生甲',
  month: '2026-12', amount: 800, dueDate: '2026-12-07' });
os.donations.push({ id: 'd1', donor: '學生甲', amount: 500, date: '2026-12-05' });
let fs = C.feeSummary(os, '2026-12');
eq(fs.totalOutstanding, 300, 'fee outstanding');
eq(fs.arrearsCount, 1, 'fee arrears count');
let anon2 = C.anonymizedSummary(as);
ok(typeof anon2.assets === 'number' && typeof anon2.claimsPending === 'number',
  'anonymized summary counts only');
let imp130 = C.validateImport(C.exportData(as));
ok(imp130.ok && imp130.state.assets.length === as.assets.length,
  'assets survive export/import');


/* ---- v1.4.0 update / rooms / finance / care / privacy ---- */
{
eq(C.VERSION, '1.4.0', 'version 1.4.0');
eq(C.compareVersion('1.4.0', '1.3.9'), 1, 'compare newer');
eq(C.compareVersion('v1.4.0', '1.4.0'), 0, 'compare equal v prefix');
eq(C.compareVersion('1.3.0', '1.4.0'), -1, 'compare older');
ok(C.shouldShowUpdate('1.3.0', { version: '1.4.0' }, ''), 'update shown');
ok(!C.shouldShowUpdate('1.4.0', { version: '1.4.0' }, ''), 'same version hidden');
ok(!C.shouldShowUpdate('1.3.0', { version: '1.4.0' }, '1.4.0'), 'skipped hidden');
ok(C.shouldShowUpdate('1.3.0', { version: '1.5.0' }, '1.4.0'), 'newer than skipped shown');
ok(!C.shouldShowUpdate('1.3.0', null, ''), 'no remote hidden');

let rs140 = C.emptyState();
rs140.rooms.push({ id: 'rm1', name: '禮堂', capacity: 80 });
rs140.events.push({ id: 'e1', title: '崇拜', date: '2026-12-20', time: '10:00', endTime: '11:30', venue: '禮堂' });
let bk1 = C.addRoomBooking(rs140, { roomId: 'rm1', title: '綵排', date: '2026-12-20', time: '12:00', endTime: '13:00', bookedBy: 'A' });
ok(bk1.ok && bk1.booking.status === 'confirmed', 'room booking confirmed');
let bkClash = C.addRoomBooking(rs140, { roomId: 'rm1', title: '撞', date: '2026-12-20', time: '12:30', endTime: '13:30' });
ok(!bkClash.ok && bkClash.error === 'conflict', 'room booking conflict');
let bkEvent = C.addRoomBooking(rs140, { roomId: 'rm1', title: '撞活動', date: '2026-12-20', time: '10:30', endTime: '11:00' });
ok(!bkEvent.ok && bkEvent.conflicts[0].kind === 'event', 'event occupies room');
rs140.settings.roomApproval = true;
let bkPend = C.addRoomBooking(rs140, { roomId: 'rm1', title: '待批', date: '2026-12-21', time: '10:00', endTime: '11:00' });
eq(bkPend.booking.status, 'pending', 'room approval pending');
let bkApprove = C.respondRoomBooking(rs140, bkPend.booking.id, true, '主任');
ok(bkApprove.ok && bkPend.booking.status === 'confirmed', 'room approve');
eq(C.respondRoomBooking(rs140, bkPend.booking.id, true, 'x').error, 'bad-state', 'room re-approve blocked');
let cal = C.roomCalendarEntries(rs140, '2026-12-20', '2026-12-21');
eq(cal.length, 3, 'room calendar entries incl event');
ok(cal[0].kind === 'event', 'calendar sorted');

let fin140 = C.emptyState();
fin140.settings.budgets = { supplies: 1000 };
fin140.donations.push({ date: '2026-12-05', donor: 'A', fund: '常費', amount: 5000, status: 'verified' },
  { date: '2026-11-05', donor: 'B', fund: '常費', amount: 999, status: 'verified' });
fin140.claims.push({ id: 'c1', date: '2026-12-06', category: 'supplies', amount: 1200, status: 'paid', claimant: 'A' },
  { id: 'c2', date: '2026-12-07', category: 'meals', amount: 300, status: 'submitted', claimant: 'B' });
fin140.assetMaintenance.push({ id: 'm1', date: '2026-12-08', cost: 200 });
let bva = C.budgetVsActual(fin140, '2026-12');
eq(bva.income, 5000, 'budget income month');
eq(bva.claimExpense, 1200, 'budget claim expense paid only');
eq(bva.totalExpense, 1400, 'budget total expense');
eq(bva.net, 3600, 'budget net');
ok(bva.budgetRows[0].over && bva.budgetRows[0].pct === 120, 'budget over flagged');
let mc = C.monthCloseChecklist(fin140, '2026-12');
eq(mc.total, 4, 'month close items');
ok(mc.items.find(i => i.key === 'claimsSettled').done === false, 'month close claims open');
fin140.members.push({ id: 'm1', name: '學生甲', phone: '91234567' });
fin140.feeCharges.push({ id: 'f1', memberId: 'm1', name: '學生甲', month: '2026-12', amount: 800, dueDate: '2026-12-07' });
let arr = C.arrearsFollowups(fin140, '2026-12');
eq(arr.length, 1, 'arrears one');
eq(arr[0].outstanding, 800, 'arrears outstanding');
eq(arr[0].phone, '91234567', 'arrears phone');
let pack = C.annualPackFiles(fin140, '2026');
ok(pack.length >= 5 && pack[0].name.indexOf('2026') === 0, 'annual pack files');
ok(pack.every(f => f.content.indexOf('careRecords') < 0 || f.name.indexOf('summary.txt') >= 0), 'annual pack no care detail');
let zipBytes = C.makeZip(pack);
eq(zipBytes[0], 0x50, 'zip magic P'); eq(zipBytes[1], 0x4b, 'zip magic K');
ok(C.crc32(C.utf8Bytes('123456789')) === 0xCBF43926, 'crc32 known vector');

let care = C.emptyState();
care.members.push({ id: 'm1', code: 'GS-0001', name: '甲', group: '團契', birthday: '12-25' },
  { id: 'm2', code: 'GS-0002', name: '乙', group: '團契', birthday: '2020-12-20' });
for (let i = 0; i < 4; i++) {
  care.events.push({ id: 'e' + i, title: '聚會' + i, date: '2026-11-' + (1 + i * 7), time: '10:00' });
  care.registrations.push({ id: 'r' + i, eventId: 'e' + i, memberId: 'm1', name: '甲', status: 'confirmed', checkin: i === 0 ? 'present' : 'absent' });
  care.registrations.push({ id: 's' + i, eventId: 'e' + i, memberId: 'm2', name: '乙', status: 'confirmed', checkin: 'present' });
}
let abs = C.absenceFollowups(care, 3);
eq(abs.length, 1, 'absence followup one');
eq(abs[0].streak, 3, 'absence streak 3');
eq(abs[0].lastAttended, '2026-11-1', 'absence last attended');
let bd = C.upcomingBirthdays(care, 7, '2026-12-19');
eq(bd.length, 2, 'birthdays within 7d');
eq(bd[0].name, '乙', 'birthday sorted soonest');
let cr = C.addCareRecord(care, { memberId: 'm1', name: '甲', kind: 'visit', note: '探訪', by: '牧者' });
ok(cr.ok && care.careRecords.length === 1, 'care record added');
let pastor = C.makeUser('牧者', 'pastor', '1234');
let secretary = C.makeUser('幹事', 'secretary', '1234');
ok(C.userCan(pastor, 'care', 'view'), 'pastor can care');
ok(!C.userCan(secretary, 'care', 'view'), 'secretary cannot care');
ok(C.userCan(secretary, 'rooms', 'approve'), 'secretary can approve rooms');
let carePopups = C.collectPopups(care, '2026-12-19');
ok(carePopups.some(i => i.kind === 'absence-followup' && i.module === 'care'), 'absence popup care module');
let filteredCare = C.filterPopups(carePopups, { user: secretary, settings: {}, seen: {}, snoozed: {}, dismissedToday: {}, today: '2026-12-19' });
ok(!filteredCare.show.some(i => i.module === 'care'), 'care popup hidden from secretary');

let priv = C.emptyState();
priv.settings.retentionYears = { registrations: 1, careRecords: 1, loginAudit: 1 };
priv.events.push({ id: 'old', title: '舊', date: '2024-01-01', time: '10:00' },
  { id: 'new', title: '新', date: '2026-12-01', time: '10:00' });
priv.registrations.push({ id: 'r1', eventId: 'old', memberId: 'm1', name: '甲', phone: '111', status: 'confirmed' },
  { id: 'r2', eventId: 'new', memberId: 'm1', name: '甲', phone: '111', status: 'confirmed' });
priv.careRecords.push({ id: 'c1', memberId: 'm1', name: '甲', date: '2024-06-01', note: '舊' });
priv.loginAudit.push({ id: 'l1', at: '2024-06-01T00:00:00Z', name: 'A' });
priv.members.push({ id: 'm1', code: 'GS-0001', name: '甲', phone: '111' });
let pv = C.retentionPreview(priv, '2026-12-19');
eq(pv.registrations, 1, 'retention preview regs');
eq(pv.careRecords, 1, 'retention preview care');
let anonRes = C.applyRetention(priv, 'anonymize', '管理員', '2026-12-19');
ok(anonRes.ok && priv.registrations[0].name === '' && priv.registrations[1].name === '甲', 'anonymize old only');
eq(priv.careRecords[0].note, '', 'anonymize care note');
ok(priv.archiveLog.length === 1 && priv.deletionAudit.length === 1, 'retention logged');
let archRes = C.applyRetention(priv, 'archive', '管理員', '2026-12-19');
eq(priv.registrations.length, 1, 'archive removes old regs');
eq(priv.careRecords.length, 0, 'archive removes old care');
let mde = C.memberDataExport(priv, 'm1');
ok(mde.ok && mde.member.name === '甲' && mde.counts.registrations === 1, 'member data export');
eq(C.memberDataExport(priv, 'nope').ok, false, 'member export not found');
let imp140 = C.validateImport(C.exportData(rs140));
ok(imp140.ok && imp140.state.rooms.length === 1 && imp140.state.roomBookings.length === 2, 'rooms survive export/import');
let impCare = C.validateImport(C.exportData(care));
ok(impCare.ok && impCare.state.careRecords.length === 1, 'care survives export/import');
let perf = C.emptyState();
for (let i = 0; i < 3000; i++) perf.members.push({ id: 'm' + i, code: C.memberCode(i + 1), name: '會員' + i, group: 'G' + (i % 20) });
let t0 = Date.now();
let perfAbs = C.absenceFollowups(perf, 3);
let perfBd = C.upcomingBirthdays(perf, 7, '2026-12-19');
ok(Date.now() - t0 < 2000 && perfAbs.length === 0, 'perf 3000 members fast');


}
/* i18n completeness */
let langs = I.langs;
let baseKeys = Object.keys(I.L['zh-Hant']).sort();
ok(baseKeys.length >= 100, 'i18n keys >= 100 (' + baseKeys.length + ')');
langs.forEach(function (lang) {
  let keys = Object.keys(I.L[lang]).sort();
  eq(keys.join(','), baseKeys.join(','), 'i18n keys match ' + lang);
  keys.forEach(function (k) {
    ok(typeof I.L[lang][k] === 'string' && I.L[lang][k].length > 0,
      'i18n non-empty ' + lang + '.' + k);
  });
});

console.log('\nGatherSteward tests: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
