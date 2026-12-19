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
eq(C.VERSION, '1.2.0', 'version 1.2.0');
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
