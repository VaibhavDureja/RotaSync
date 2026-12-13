import { cleanName, makeShift, newPerson, newSite, palette, rolesFor, template, types, validHours, validTime } from './model.js';

const suggestedRoles = 'Use suggested roles';
const suggestedShifts = 'Use suggested shifts';
const start = 'Set up a workplace';
const generate = 'Generate this month’s rota';
const explain = 'What does the rota check?';

export function freshChat() {
  return {
    step: 'ready',
    draft: {},
    messages: [{ by: 'assistant', text: 'Hi! I can help set up your workplace, add your staff and build a rota around their hours. Where would you like to start?' }],
  };
}

export function suggestions(chat) {
  if (chat.step === 'ready') return [start, generate, explain];
  if (chat.step === 'type') return types;
  if (chat.step === 'roles') return [suggestedRoles];
  if (chat.step === 'shifts') return [suggestedShifts];
  if (chat.step === 'review') return ['Create workplace and rota', 'Start over'];
  return [];
}

const reply = (chat, text) => chat.messages.push({ by: 'assistant', text });

function rolesFrom(input) {
  const roles = [...new Set(input.split(/[,\n]/).map(role => role.trim()).filter(Boolean))];
  if (!roles.length || roles.length > 24) throw new Error('Enter 1–24 roles separated by commas.');
  return roles.map(role => cleanName(role, 'Role', 48));
}

const normalized = value => value.trim().toLowerCase().replace(/\s+/g, ' ').replace(/s$/, '');

function findRole(value, roles) {
  const name = normalized(value);
  const exact = roles.find(role => normalized(role) === name);
  if (exact) return exact;
  if (name === 'assistant') return roles.find(role => normalized(role) === 'assistant manager');
  return undefined;
}

function peopleFrom(input, roles) {
  const lines = input.split(/\n+/).map(line => line.trim()).filter(Boolean);
  const fields = lines.map(line => line.split(/\s*[|,]\s*/));
  if (fields.every(row => row.length === 3 && findRole(row[1], roles) && /^\d+(?:\.\d+)?$/.test(row[2]))) {
    return fields.map(([name, role, hours]) => newPerson(cleanName(name, 'Name'), findRole(role, roles), validHours(hours)));
  }
  const hours = validHours(input.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|h)\b/i)?.[1] || 40);
  const counts = input
    .replace(/[,;]?\s*(?:all (?:at|work) )?\d+(?:\.\d+)?\s*(?:hours?|h)\b.*$/i, '')
    .split(/[,;\n]|\s+and\s+/i).map(part => part.trim()).filter(Boolean);
  const people = [];
  for (const entry of counts) {
    const match = entry.match(/^(\d+)\s+(.+)$/);
    const role = match && findRole(match[2], roles);
    const count = match ? Number(match[1]) : 0;
    if (!role || count < 1 || people.length + count > 120) throw new Error('Use “Alex | Manager | 40” on one line per person, or enter counts for the roles you chose.');
    const existing = people.filter(person => person.role === role).length;
    for (let index = 1; index <= count; index++) people.push(newPerson(role + ' ' + (existing + index), role, hours));
  }
  if (people.length) return people;
  throw new Error('Enter at least one staff member.');
}

function shiftsFrom(input, roles) {
  const rows = input.split(/\n+/).filter(line => line.trim());
  if (!rows.length || rows.length > 30) throw new Error('Enter 1–30 shifts or use suggested shifts.');
  return rows.map((row, index) => {
    const [name, start, end, roleNames, amount = '1'] = row.split('|').map(value => value.trim());
    const allowed = roleNames?.split('+').map(role => findRole(role, roles));
    const count = Number(amount);
    if (!name || !validTime(start) || !validTime(end) || start === end || !allowed?.length ||
        allowed.some(role => !role) || !Number.isInteger(count) || count < 1 || count > 30) {
      throw new Error('Use “Early | 07:00 | 15:00 | Team member | 1”. Put each shift on its own line.');
    }
    return makeShift(cleanName(name, 'Shift name'), start, end, [...new Set(allowed)], { count, color: palette[index % palette.length] });
  });
}

export function answer(chat, input, ready) {
  const text = input.trim();
  if (!text) return null;
  if (chat.messages.length > 50) chat.messages.splice(0, 2);
  chat.messages.push({ by: 'you', text });
  try {
    if (/^start over$/i.test(text)) {
      chat.draft = {};
      chat.step = 'name';
      reply(chat, 'What’s the name of the workplace?');
    } else if (chat.step === 'ready') {
      if (/setup|set up|new|add|create/i.test(text)) {
        chat.step = 'name';
        reply(chat, 'What’s the name of the workplace?');
      } else if (/generate|build|make.*rota/i.test(text)) {
        if (!ready) reply(chat, 'Add staff and shift rules first. I can help you set up a workplace.');
        else {
          reply(chat, 'I’ll use the staff, shifts and coverage rules saved for this location.');
          return { action: 'generate' };
        }
      } else {
        reply(chat, 'I match shifts to eligible roles, cap weekly hours, check availability and rest between shifts, and look for two days off together. The rota shows any coverage gaps or short hours.');
      }
    } else if (chat.step === 'name') {
      chat.draft.name = cleanName(text, 'Workplace name');
      chat.step = 'type';
      reply(chat, 'What kind of workplace is ' + chat.draft.name + '?');
    } else if (chat.step === 'type') {
      const type = types.find(type => type.toLowerCase() === text.toLowerCase());
      if (!type) throw new Error('Choose Hostel, Hotel, Shop, Restaurant or Other.');
      chat.draft.type = type;
      chat.step = 'roles';
      reply(chat, 'For this workplace, I suggest ' + rolesFor(type).join(', ') + '. List your own roles separated by commas, or use these.');
    } else if (chat.step === 'roles') {
      const roles = text === suggestedRoles ? rolesFor(chat.draft.type) : rolesFrom(text);
      chat.draft.roles = roles;
      chat.step = 'people';
      reply(chat, 'Who works here? Enter one person per line as “Name | Role | Weekly hours”. You can also give role counts, such as “1 ' + roles[0] + ', 40 hours”.');
    } else if (chat.step === 'people') {
      const people = peopleFrom(text, chat.draft.roles);
      if (people.length > 120) throw new Error('Choose up to 120 staff for this location.');
      chat.draft.people = people;
      chat.step = 'shifts';
      reply(chat, 'I have ' + people.length + ' staff. Use my suggested shift rules, or give the name, start, end, eligible role and number needed. For example “Opening | 09:00 | 17:00 | ' + chat.draft.roles[0] + ' | 1”. Each line applies daily. You can adjust days after setup.');
    } else if (chat.step === 'shifts') {
      const rules = text === suggestedShifts ? template(chat.draft.type, chat.draft.roles) : shiftsFrom(text, chat.draft.roles);
      chat.draft.rules = rules;
      chat.step = 'review';
      reply(chat, chat.draft.name + '\n' + chat.draft.people.length + ' employees · ' + chat.draft.people.reduce((sum, p) => sum + p.hours, 0) + ' target hours per week\n' + rules.map(rule => rule.name + ' · ' + rule.start + '–' + rule.end + ' · ' + rule.count + (rule.optional ? ' optional' : ' needed')).join('\n') + '\nReady to create this workplace and generate the rota?');
    } else if (chat.step === 'review') {
      if (!/^(?:yes|create workplace and rota|confirm)$/i.test(text)) {
        throw new Error('Choose “Create workplace and rota” to confirm these details, or “Start over” to enter them again.');
      }
      const site = newSite(chat.draft.name, chat.draft.type, chat.draft.roles);
      site.people = chat.draft.people;
      site.rules = chat.draft.rules;
      chat.step = 'ready';
      chat.draft = {};
      reply(chat, site.name + ' is ready. Review the draft rota and any warnings before sharing it with staff.');
      return { action: 'create', site };
    }
  } catch (error) {
    reply(chat, error.message);
  }
  return null;
}
