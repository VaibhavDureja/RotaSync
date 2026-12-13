export const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const types = ['Hostel', 'Hotel', 'Shop', 'Restaurant', 'Other'];
export function uid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function iso(date) {
  return date.toISOString().slice(0, 10);
}

export function dateAt(day) {
  return new Date(day + 'T00:00:00Z');
}

export function shiftDate(day, amount) {
  const date = dateAt(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return iso(date);
}

export function monday(day) {
  return shiftDate(day, -((dateAt(day).getUTCDay() + 6) % 7));
}

export const daysInWeek = week => weekdays.map((_, index) => shiftDate(week, index));

export function monthWeeks(month) {
  const first = month + '-01';
  const next = dateAt(first);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const weeks = [];
  for (let day = monday(first); day < iso(next); day = shiftDate(day, 7)) weeks.push(day);
  return weeks;
}

export function timeMinutes(value) {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

export function duration(rule) {
  const difference = timeMinutes(rule.end) - timeMinutes(rule.start);
  return difference < 0 ? difference + 1440 : difference;
}

export function formatHours(minutes) {
  return Number((minutes / 60).toFixed(2)) + 'h';
}

export function makeShift(name, start, end, roles, options = {}) {
  return { id: uid(), name, start, end, roles, count: 1, days: [0, 1, 2, 3, 4, 5, 6], optional: false, ...options };
}

export function template(type, roles) {
  if (type === 'Shop' || type === 'Restaurant') {
    return [
      makeShift('Opening', '09:00', '17:00', roles, { color: 'mint' }),
      makeShift('Closing', '12:00', '20:00', roles, { color: 'peach' }),
      makeShift('Support', '11:00', '19:00', roles, { optional: true, count: 3, color: 'blue' }),
    ];
  }
  const lead = roles.filter(role => /manager|supervisor|lead/i.test(role));
  const team = roles.filter(role => !lead.includes(role));
  return [
    makeShift('Early', '07:00', '15:00', team.length ? team : roles, { color: 'mint' }),
    makeShift('Duty lead', '09:00', '17:00', lead.length ? lead : roles, { color: 'violet' }),
    makeShift('Late', '15:00', '23:00', team.length ? team : roles, { color: 'peach' }),
    makeShift('Support', '10:00', '18:00', roles, { optional: true, count: 3, color: 'blue' }),
  ];
}

export function rolesFor(type) {
  if (type === 'Shop') return ['Store manager', 'Supervisor', 'Sales associate'];
  if (type === 'Restaurant') return ['Manager', 'Supervisor', 'Front of house', 'Kitchen'];
  if (type === 'Other') return ['Manager', 'Team member'];
  return ['Manager', 'Assistant manager', 'Team member'];
}

export function newSite(name, type = 'Hostel', roles = rolesFor(type)) {
  return { id: uid(), name, type, roles, people: [], rules: template(type, roles), restHours: 11, preferPair: true, version: 1, plans: {} };
}

export const newPerson = (name, role, hours = 40) => ({ id: uid(), name, role, hours, unavailable: [], daysOff: [] });

export function demoWorkspace() {
  const site = newSite('Harbour House', 'Hostel');
  site.people = [
    newPerson('Avery Morgan', 'Manager'),
    newPerson('Ellis Patel', 'Assistant manager'),
    newPerson('Olivia Reed', 'Assistant manager'),
    newPerson('Leo Bennett', 'Team member'),
    newPerson('Maya Ellis', 'Team member'),
    newPerson('Sam Wilson', 'Team member'),
  ];
  return { name: 'Harbour House Group', activeSite: site.id, sites: [site] };
}

export function emptyWorkspace(name) {
  return { name, activeSite: null, sites: [] };
}

export function cleanName(value, label, max = 64) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > max) throw new Error(label + ' must be 1–' + max + ' characters.');
  return text;
}

export function validHours(value) {
  const hours = Number(value);
  if (value === '' || !Number.isFinite(hours) || hours <= 0 || hours > 60 || !Number.isInteger(hours * 60)) {
    throw new Error('Enter weekly hours greater than 0 and up to 60, using whole minutes.');
  }
  return hours;
}

export const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export const validDate = value => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(+dateAt(value)) && iso(dateAt(value)) === value;
export const palette = ['mint', 'violet', 'peach', 'blue'];
