import test from 'node:test';
import assert from 'node:assert/strict';
import { demoWorkspace, makeShift, monthWeeks, newPerson, newSite, shiftDate } from '../public/model.js';
import { applyShiftChange, buildMonth, monthCSV, shiftChange, weeklyStats } from '../public/scheduler.js';
import { answer, freshChat } from '../public/assistant.js';

function scheduled(site, month) {
  Object.assign(site.plans, buildMonth(site, month));
  return monthWeeks(month).flatMap(week => site.plans[week].assignments);
}

test('the hostel example covers the month without overtime or short rest', () => {
  const site = demoWorkspace().sites[0];
  const jobs = scheduled(site, '2026-12');
  for (const week of monthWeeks('2026-12')) {
    assert.equal(site.plans[week].gaps.length, 0);
    const stats = weeklyStats(site, week);
    assert(stats.every(row => row.minutes === 2400));
    assert(stats.filter(row => row.pair).length >= 5);
  }
  for (const person of site.people) {
    const shifts = jobs.filter(job => job.personId === person.id).sort((a, b) => a.start - b.start);
    assert.equal(new Set(shifts.map(shift => shift.day)).size, shifts.length);
    shifts.forEach((shift, index) => {
      assert(site.rules.find(rule => rule.id === shift.shiftId).roles.includes(person.role));
      if (index) assert(shift.start - shifts[index - 1].end >= site.restHours * 60);
    });
  }
});

test('an unavailable employee cannot cover an overnight shift into their day off', () => {
  const site = newSite('Night shift site', 'Other', ['Team member']);
  const person = newPerson('Chris', 'Team member', 8);
  person.unavailable = ['2026-12-08'];
  site.people = [person];
  site.rules = [makeShift('Overnight', '22:00', '06:00', site.roles, { days: [0], color: 'mint' })];
  scheduled(site, '2026-12');
  assert.equal(site.plans['2026-12-07'].assignments.length, 0);
  assert.equal(site.plans['2026-12-07'].gaps.length, 1);
});

test('rest is respected across weeks and gaps are reported instead of overtime', () => {
  const site = newSite('Single employee', 'Other', ['Team member']);
  site.people = [newPerson('Chris', 'Team member', 8)];
  site.rules = [
    makeShift('Sunday night', '22:00', '06:00', site.roles, { days: [6], color: 'mint' }),
    makeShift('Monday morning', '08:00', '16:00', site.roles, { days: [0], color: 'mint' }),
  ];
  const jobs = scheduled(site, '2026-12').sort((a, b) => a.start - b.start);
  assert(Object.values(site.plans).every(plan => plan.assignments.length <= 1 && plan.gaps.length >= 1));
  for (let i = 1; i < jobs.length; i++) assert(jobs[i].start - jobs[i - 1].end >= 660);
});

test('CSV includes only the chosen month and prevents spreadsheet formulas in names', () => {
  const site = newSite('CSV test', 'Other', ['Team member']);
  site.people = [newPerson('=2+2', 'Team member', 40)];
  site.rules = [makeShift('Early', '08:00', '16:00', site.roles, { color: 'mint' })];
  scheduled(site, '2026-12');
  const csv = monthCSV(site, '2026-12');
  assert(csv.includes('"\'=2+2"'));
  assert(csv.includes('"Unfilled"'));
  assert(!csv.includes('2026-11-30') && !csv.includes(shiftDate('2026-12-31', 1)));
});

test('manual edits create and fill gaps while respecting overnight availability and roles', () => {
  const site = newSite('Manual edits', 'Other', ['Team member', 'Manager']);
  const original = newPerson('Chris', 'Team member', 8);
  const replacement = newPerson('Jamie', 'Team member', 8);
  const unavailable = newPerson('Alex', 'Team member', 8);
  unavailable.unavailable = ['2026-12-08'];
  site.people = [original, replacement, unavailable, newPerson('Casey', 'Manager', 8)];
  site.rules = [makeShift('Overnight', '22:00', '06:00', ['Team member'], { days: [0], color: 'mint' })];
  scheduled(site, '2026-12');
  const week = '2026-12-07';
  const plan = site.plans[week];
  assert.equal(plan.assignments.length, 1);
  applyShiftChange(site, week, 'assignments', 0, '');
  assert.equal(plan.assignments.length, 0);
  assert.equal(plan.gaps.length, 1);
  assert.deepEqual(shiftChange(site, week, 'gaps', 0).eligible.map(person => person.id), [original.id, replacement.id]);
  assert.throws(() => applyShiftChange(site, week, 'gaps', 0, unavailable.id), /eligible/);
  applyShiftChange(site, week, 'gaps', 0, replacement.id);
  assert.equal(plan.assignments[0].personId, replacement.id);
  assert.equal(plan.gaps.length, 0);
  assert.equal(plan.edited, true);
  assert(monthCSV(site, '2026-12').includes('"2026-12-07","Jamie"'));
});

test('the setup assistant turns role counts into an editable location with a rota', () => {
  const chat = freshChat();
  const dialogue = ['Set up a workplace', 'Pine Hostel', 'Hostel', 'Use suggested roles',
    '1 Manager, 2 Assistant managers, 3 Team members, 40 hours', 'Use suggested shifts'];
  for (const input of dialogue) assert.equal(answer(chat, input, false), null);
  assert.equal(chat.step, 'review');
  const result = answer(chat, 'Create workplace and rota', false);
  assert.equal(result.action, 'create');
  assert.equal(result.site.people.length, 6);
  assert(result.site.people.every(person => person.hours === 40));
  assert(scheduled(result.site, '2026-12').length > 0);
});
