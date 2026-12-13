import { daysInWeek, dateAt, duration, monthWeeks, shiftDate, timeMinutes } from './model.js';

function randomFrom(seed) {
  let value = seed | 0;
  return () => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) / 4294967296;
  };
}

const dayNumber = day => +dateAt(day) / 86400000;
const endDay = job => job.spill ? shiftDate(job.day, 1) : job.day;

function isAvailable(person, day, index) {
  return !person.unavailable.includes(day) && !person.daysOff.includes(index);
}

function overlaps(job, other, rest) {
  return job.day === other.day || (job.start < other.end + rest && other.start < job.end + rest);
}

function makeAssignment(day, rule, personId) {
  const start = dayNumber(day) * 1440 + timeMinutes(rule.start);
  const minutes = duration(rule);
  return {
    day, personId, shiftId: rule.id, optional: rule.optional, name: rule.name, color: rule.color,
    from: rule.start, to: rule.end, minutes, start, end: start + minutes,
    spill: timeMinutes(rule.start) + minutes > 1440,
  };
}

function makeSlots(site, week) {
  const slots = [];
  for (const [index, day] of daysInWeek(week).entries()) {
    for (const rule of site.rules.filter(rule => rule.days.includes(index))) {
      const start = dayNumber(day) * 1440 + timeMinutes(rule.start);
      const minutes = duration(rule);
      const spill = timeMinutes(rule.start) + minutes > 1440;
      const candidates = site.people.filter(person =>
        rule.roles.includes(person.role) && isAvailable(person, day, index) &&
        (!spill || isAvailable(person, shiftDate(day, 1), (index + 1) % 7))
      );
      for (let slot = 0; slot < rule.count; slot++) {
        slots.push({ day, index, rule, minutes, start, end: start + minutes, spill, candidates });
      }
    }
  }
  return slots;
}

function includesPair(days, worked) {
  return days.slice(0, -1).some((day, index) => !worked.has(day) && !worked.has(days[index + 1]));
}

function possiblePair(person, days, random) {
  const options = days.slice(0, -1).map((day, index) => {
    const indices = [index, index + 1];
    const requested = indices.filter(i => !isAvailable(person, days[i], i)).length;
    return { indices, priority: 2 * requested + random() };
  });
  return options.sort((a, b) => b.priority - a.priority)[0].indices;
}

function tally(plan, people, days) {
  const minutes = new Map(people.map(person => [person.id, 0]));
  const worked = new Map(people.map(person => [person.id, new Set()]));
  for (const shift of plan) {
    if (!minutes.has(shift.personId)) continue;
    minutes.set(shift.personId, minutes.get(shift.personId) + shift.minutes);
    worked.get(shift.personId).add(shift.day);
    if (shift.spill) worked.get(shift.personId).add(endDay(shift));
  }
  return people.map(person => ({
    person,
    minutes: minutes.get(person.id),
    target: Math.round(person.hours * 60),
    pair: includesPair(days, worked.get(person.id)),
  }));
}

function improvePairs(site, days, plan, boundary) {
  if (!site.preferPair) return;
  const all = plan.assignments;
  const roles = new Map(site.rules.map(rule => [rule.id, rule.roles]));
  const people = new Map(site.people.map(person => [person.id, person]));
  const rest = site.restHours * 60;
  const carry = boundary.filter(job => job.spill && endDay(job) === days[0]);
  const hasPair = (jobs, person) => includesPair(days, new Set([
    ...carry.filter(job => job.personId === person).map(endDay),
    ...jobs.flatMap(job => job.spill ? [job.day, endDay(job)] : [job.day]),
  ]));
  const canTake = (person, job, current) => {
    const index = days.indexOf(job.day);
    return roles.get(job.shiftId).includes(person.role) && isAvailable(person, job.day, index) &&
      (!job.spill || isAvailable(person, endDay(job), (index + 1) % 7)) &&
      ![...current, ...boundary.filter(other => other.personId === person.id)].some(other => overlaps(job, other, rest));
  };

  // Equal-length swaps preserve filled shifts and each employee’s weekly total.
  for (const person of site.people) {
    const own = all.filter(job => job.personId === person.id);
    if (hasPair(own, person.id)) continue;
    let improved = false;
    for (const a of own) {
      const remaining = own.filter(job => job !== a);
      for (const b of all) {
        if (b.personId === person.id || a.minutes !== b.minutes || a.day === b.day ||
            !hasPair([...remaining, b], person.id) || !canTake(person, b, remaining)) continue;
        const other = people.get(b.personId);
        const theirs = all.filter(job => job.personId === other.id && job !== b);
        if ((hasPair([...theirs, b], other.id) && !hasPair([...theirs, a], other.id)) || !canTake(other, a, theirs)) continue;
        [a.personId, b.personId] = [b.personId, a.personId];
        improved = true;
        break;
      }
      if (improved) break;
    }
  }
}

function weekPlan(site, week, prior = [], following = []) {
  const days = daysInWeek(week);
  const slots = makeSlots(site, week);
  const seed = dayNumber(week) * 131 + site.people.length * 1009;
  const priorEnd = prior.filter(shift => shift.day >= shiftDate(week, -2));
  const followingStart = following.filter(shift => shift.day <= shiftDate(week, 8));
  const weekendLoad = new Map(site.people.map(person => [person.id, 0]));
  for (const shift of prior) {
    if (dayNumber(shift.day) % 7 >= 2 && dayNumber(shift.day) % 7 <= 3) {
      weekendLoad.set(shift.personId, (weekendLoad.get(shift.personId) || 0) + 1);
    }
  }
  const rest = site.restHours * 60;
  const attempts = Math.max(8, Math.min(120, Math.floor(150000 / Math.max(1, slots.length * site.people.length))));
  let best, bestScore = Infinity;

  for (let attempt = 0; attempt < attempts; attempt++) {
    const random = randomFrom(seed + 379 * (attempt + 1));
    const employee = new Map(site.people.map(person => [person.id, {
      quota: Math.round(person.hours * 60), used: 0,
      preferred: site.preferPair ? possiblePair(person, days, random) : [],
      busy: [...priorEnd, ...followingStart].filter(shift => shift.personId === person.id),
    }]));
    const assignments = [];
    const gaps = [];
    const pressure = days.map((_, day) => slots.filter(slot => slot.index === day && !slot.rule.optional).length);
    const ordering = slots.map(slot => ({
      slot, rank: slot.candidates.length - pressure[slot.index] * 0.25 + random() * 2.4,
    }));
    ordering.sort((a, b) => Number(a.slot.rule.optional) - Number(b.slot.rule.optional) || a.rank - b.rank);

    for (const { slot } of ordering) {
      let winner, cost = Infinity;
      for (const person of slot.candidates) {
        const state = employee.get(person.id);
        if (state.used + slot.minutes > state.quota ||
            state.busy.some(job => overlaps(slot, job, rest))) continue;
        const usesPreferred = state.preferred.includes(slot.index) || (slot.spill && state.preferred.includes(slot.index + 1));
        if (usesPreferred && attempt % 3 === 1) continue;
        const preference = usesPreferred ? (attempt % 4 === 0 ? 2 : 9) : 0;
        const weekend = slot.index >= 5 ? (weekendLoad.get(person.id) || 0) * 0.12 : 0;
        const score = preference + (state.used + slot.minutes) / state.quota * 4 + weekend + random() * 1.4;
        if (score < cost) { winner = person; cost = score; }
      }
      if (winner) {
        const state = employee.get(winner.id);
        const shift = makeAssignment(slot.day, slot.rule, winner.id);
        state.used += slot.minutes;
        state.busy.push(shift);
        assignments.push(shift);
      } else if (!slot.rule.optional) {
        gaps.push({ day: slot.day, name: slot.rule.name, from: slot.rule.start, to: slot.rule.end, shiftId: slot.rule.id });
      }
    }
    const stats = tally([...priorEnd.filter(shift => shift.spill && endDay(shift) === week).map(shift => ({ ...shift, minutes: 0 })), ...assignments], site.people, days);
    const score = gaps.length * 10000 + stats.reduce((sum, row) =>
      sum + (1 - row.minutes / row.target) ** 2 * 80 + (site.preferPair && !row.pair ? 8 : 0), 0);
    if (score < bestScore) {
      bestScore = score;
      best = { week, version: site.version, assignments, gaps, required: slots.filter(slot => !slot.rule.optional).length };
    }
    if (!score) break;
  }
  improvePairs(site, days, best, [...priorEnd, ...followingStart]);
  return best;
}

export function buildMonth(site, month) {
  const weeks = monthWeeks(month);
  const prior = [];
  for (let i = 4; i >= 1; i--) prior.push(...(site.plans[shiftDate(weeks[0], -7 * i)]?.assignments || []));
  const following = site.plans[shiftDate(weeks[weeks.length - 1], 7)]?.assignments || [];
  const plans = {};
  for (const week of weeks) {
    const plan = weekPlan(site, week, prior, week === weeks[weeks.length - 1] ? following : []);
    plans[week] = plan;
    prior.push(...plan.assignments);
  }
  return plans;
}

export function weeklyStats(site, week) {
  const plan = site.plans[week];
  const previous = site.plans[shiftDate(week, -7)]?.assignments || [];
  const overnight = previous.filter(shift => shift.spill && endDay(shift) === week).map(shift => ({ ...shift, minutes: 0 }));
  return tally([...overnight, ...(plan?.assignments || [])], site.people, daysInWeek(week));
}

export function shiftChange(site, week, source, index) {
  const plan = site.plans[week];
  const entry = plan?.[source]?.[index];
  const rule = site.rules.find(item => item.id === entry?.shiftId);
  if (!rule || plan.version !== site.version) return null;
  const current = source === 'assignments' ? entry : null;
  const job = makeAssignment(entry.day, rule, null);
  const dayIndex = daysInWeek(week).indexOf(entry.day);
  const adjacent = [
    ...(site.plans[shiftDate(week, -7)]?.assignments || []),
    ...(site.plans[shiftDate(week, 7)]?.assignments || []),
  ];
  const sameWeek = plan.assignments.filter(item => item !== current);
  const eligible = site.people.filter(person => {
    const own = sameWeek.filter(item => item.personId === person.id);
    const minutes = own.reduce((sum, item) => sum + item.minutes, job.minutes);
    return rule.roles.includes(person.role) && isAvailable(person, job.day, dayIndex) &&
      (!job.spill || isAvailable(person, endDay(job), (dayIndex + 1) % 7)) &&
      minutes <= Math.round(person.hours * 60) &&
      !own.some(item => overlaps(job, item, site.restHours * 60)) &&
      !adjacent.some(item => item.personId === person.id && overlaps(job, item, site.restHours * 60));
  });
  return { job, current, eligible };
}

export function applyShiftChange(site, week, source, index, personId) {
  const change = shiftChange(site, week, source, index);
  if (!change || (personId ? !change.eligible.some(person => person.id === personId) : !change.current)) {
    throw new Error('Choose an eligible staff member for this shift.');
  }
  if (change.current?.personId === personId) return;
  const plan = site.plans[week];
  const { job } = change;
  plan[source].splice(index, 1);
  if (personId) {
    plan.assignments.push({ ...job, personId });
  } else if (!job.optional) {
    const { day, name, from, to, shiftId } = job;
    plan.gaps.push({ day, name, from, to, shiftId });
  }
  plan.edited = true;
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\t\r\n]|^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function monthCSV(site, month) {
  const names = new Map(site.people.map(person => [person.id, person]));
  const records = [['Date', 'Employee', 'Role', 'Shift', 'Start', 'End', 'Hours', 'Status']];
  for (const week of monthWeeks(month)) {
    const plan = site.plans[week];
    if (!plan || plan.version !== site.version) continue;
    const rows = [
      ...plan.assignments.filter(shift => shift.day.startsWith(month) && names.has(shift.personId)).map(shift => {
        const person = names.get(shift.personId);
        return [shift.day, person.name, person.role, shift.name, shift.from, shift.to, shift.minutes / 60, 'Scheduled'];
      }),
      ...plan.gaps.filter(gap => gap.day.startsWith(month)).map(gap =>
        [gap.day, '', '', gap.name, gap.from, gap.to, '', 'Unfilled']),
    ];
    rows.sort((a, b) => a[0].localeCompare(b[0]) || a[4].localeCompare(b[4]));
    records.push(...rows);
  }
  return '\ufeff' + records.map(row => row.map(csvCell).join(',')).join('\r\n');
}
