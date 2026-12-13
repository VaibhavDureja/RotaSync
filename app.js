import { applyShiftChange, buildMonth, monthCSV, shiftChange, weeklyStats } from './scheduler.js';
import { answer, freshChat, suggestions } from './assistant.js';
import { cleanName, dateAt, daysInWeek, demoWorkspace, formatHours, iso, makeShift, monday, monthWeeks, newPerson, newSite, palette, shiftDate, types, validDate, validHours, validTime, weekdays } from './model.js';

const mount = document.querySelector('#app');
const editor = document.querySelector('#editor');
const notice = document.querySelector('#notice');
const offline = document.documentElement.hasAttribute('data-offline-demo');
const demoKey = offline ? 'rota-studio-offline-v1' : 'rota-studio-demo-v1';
const today = iso(new Date());
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });
const state = {
  workspace: restoreDemo(),
  account: null,
  revision: 0,
  view: 'rota',
  month: today.slice(0, 7),
  weekIndex: Math.max(0, monthWeeks(today.slice(0, 7)).indexOf(monday(today))),
  assistantOpen: matchMedia('(min-width: 1080px)').matches,
  chat: freshChat(),
  signupAllowed: !offline,
  saving: false,
  saveProblem: '',
  dirty: false,
};

function restoreDemo() {
  try {
    const saved = localStorage.getItem(demoKey);
    if (saved) {
      const data = JSON.parse(saved);
      if (Array.isArray(data.sites) && data.sites.length && data.sites.every(site => site.plans && site.rules && site.people)) return data;
    }
  } catch {
    // The example is still usable when browser storage is unavailable.
  }
  const workspace = demoWorkspace();
  const site = workspace.sites[0];
  site.plans = buildMonth(site, today.slice(0, 7));
  return workspace;
}

const h = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const glyph = (symbol, extra = '') => `<span aria-hidden="true" class="glyph ${extra}">${symbol}</span>`;
const currentSite = () => state.workspace.sites.find(site => site.id === state.workspace.activeSite);
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
const option = (value, label, chosen) => `<option value="${h(value)}"${value === chosen ? ' selected' : ''}>${h(label)}</option>`;
const checked = value => value ? ' checked' : '';
const color = (site, role) => palette[Math.max(0, site.roles.indexOf(role)) % palette.length];
const buttons = (action, label, style = 'primary', icon = '', extra = '') =>
  `<button type="button" class="button ${style}" data-action="${action}" ${extra}>${icon ? glyph(icon) : ''}${h(label)}</button>`;

function flash(message) {
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => { notice.hidden = true; }, 4500);
}

async function request(path, method = 'GET', data) {
  const headers = data ? { 'X-Rota-Request': '1', 'Content-Type': 'application/json' } : undefined;
  const response = await fetch('/api/' + path, { method, headers, body: data ? JSON.stringify(data) : undefined });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'The request failed.');
  return result;
}

function updateSaveStatus() {
  const banner = mount.querySelector('#save-status');
  if (!banner) return;
  banner.hidden = !state.saveProblem;
  banner.querySelector('span').textContent = state.saveProblem;
  const retry = banner.querySelector('button');
  retry.hidden = !state.account;
  retry.disabled = state.saving;
}

function save() {
  if (!state.account) {
    try {
      localStorage.setItem(demoKey, JSON.stringify(state.workspace));
      state.saveProblem = '';
    } catch {
      state.saveProblem = 'Browser storage is full or unavailable. Export the rota before closing this tab.';
    }
    updateSaveStatus();
    return;
  }
  state.dirty = true;
  if (!state.saving) void flushSave();
}

async function flushSave() {
  state.saving = true;
  updateSaveStatus();
  while (state.dirty) {
    state.dirty = false;
    try {
      const response = await request('workspace', 'PUT', { workspace: state.workspace, revision: state.revision });
      state.revision = response.revision;
      state.saveProblem = '';
    } catch (error) {
      state.dirty = true;
      state.saveProblem = error.message;
      break;
    }
  }
  state.saving = false;
  updateSaveStatus();
}

function sidebar(site) {
  const nav = [
    ['rota', '▦', 'Staff rota'],
    ['team', '♧', 'Team'],
    ['settings', '≛', 'Workplace setup'],
  ];
  return `<aside class="sidebar">
    <button type="button" class="brand" data-action="rota"><span class="brand-icon" aria-hidden="true"><span></span><span></span><span></span></span><span>Rota Studio</span></button>
    <div class="location-block">
      <label for="location" class="nav-label">Workplace</label>
      <div class="location-control"><span class="location-icon" aria-hidden="true">⌂</span>
        <select id="location" aria-label="Choose workplace">${site ? state.workspace.sites.map(item => option(item.id, item.name, site.id)).join('') : '<option>No workplaces yet</option>'}</select>
        <span class="select-caret" aria-hidden="true">⌄</span>
      </div>
      ${buttons('add-site', 'Add workplace', 'side-ghost', '+')}
    </div>
    <nav aria-label="Workspace" class="navigation">${nav.map(([key, icon, label]) =>
      `<button type="button" data-action="${key}" class="nav-item${state.view === key ? ' current' : ''}" ${state.view === key ? 'aria-current="page"' : ''}>${glyph(icon)}${label}</button>`
    ).join('')}</nav>
    <div class="sidebar-end">
      <button type="button" data-action="toggle-assistant" class="nav-item assistant-toggle" aria-expanded="${state.assistantOpen}">${glyph('✦')}Setup assistant</button>
      <div class="account-summary"><span class="account-icon" aria-hidden="true">${h(state.account ? initials(state.workspace.name) : 'D')}</span><div><strong>${h(state.account ? state.workspace.name : offline ? 'Offline demo' : 'Example workspace')}</strong><small>${state.account ? h(state.account.email) : offline ? 'Saved in this browser' : 'Fictional data'}</small></div></div>
      ${offline ? '' : state.account ? buttons('logout', 'Sign out', 'side-ghost') : buttons('login', 'Sign in', 'side-ghost')}
    </div>
  </aside>`;
}

function header(site, title, description, actions) {
  return `<div class="topbar">
    <div class="breadcrumbs"><span>Workspace</span><span aria-hidden="true">/</span><strong>${h(site?.name || state.workspace.name)}</strong></div>
    ${offline ? '<span class="demo-label">Browser demo</span>' : state.account || !state.signupAllowed ? '' : buttons('signup', 'Create business account', 'top-create')}
  </div>
  <header class="page-heading"><div><h1>${h(title)}</h1><p>${h(description)}</p></div><div class="page-actions">${actions}</div></header>
  <div class="warning" id="save-status" role="status" ${state.saveProblem ? '' : 'hidden'}><span>${h(state.saveProblem)}</span>
    <button class="button secondary small" type="button" data-action="retry-save" ${state.account ? '' : 'hidden'} ${state.saving ? 'disabled' : ''}>Retry save</button></div>`;
}

function empty() {
  return `${header(null, 'Staff rota', 'Plan shifts and hours for each of your workplaces.', '')}
  <section class="panel empty"><div class="empty-icon" aria-hidden="true">▦</div><h2>Set up your first workplace</h2><p>Add a workplace and its team, or let the setup assistant ask for the details.</p><div class="page-actions">${buttons('add-site', 'Add workplace', 'primary', '+')}${buttons('start-chat', 'Use setup assistant', 'secondary', '✦')}</div></section>`;
}

const metric = (icon, title, value, detail, variant) => `<article class="stat panel"><span class="stat-icon ${variant}" aria-hidden="true">${icon}</span><div><p>${title}</p><strong>${value}</strong><small>${detail}</small></div></article>`;

function dateLabel(week) {
  const last = shiftDate(week, 6);
  if (week.slice(0, 7) === last.slice(0, 7)) return Number(week.slice(-2)) + '–' + dayFormat.format(dateAt(last));
  return dayFormat.format(dateAt(week)) + ' – ' + dayFormat.format(dateAt(last));
}

function displayShift(shift, person, plan, editable) {
  const label = h(shift.name + ', ' + person.name + ', ' + dayFormat.format(dateAt(shift.day)) + ', ' + shift.from + '–' + shift.to);
  const details = `<strong>${h(shift.name)}</strong><span>${h(shift.from)}–${h(shift.to)}${shift.spill ? ' ⁺¹' : ''}</span>`;
  const style = 'shift-card ' + h(shift.color);
  return editable
    ? `<button type="button" class="${style}" title="Edit ${label}" aria-label="Edit ${label}" data-action="edit-assignment" data-id="${plan.assignments.indexOf(shift)}">${details}</button>`
    : `<div class="${style}" title="${label}">${details}</div>`;
}

function scheduleTable(site, plan, days, stats) {
  const previous = site.plans[shiftDate(days[0], -7)]?.assignments || [];
  const overnight = [...previous, ...(plan?.assignments || [])].filter(shift => shift.spill);
  return `<div class="table-scroll" tabindex="0" aria-label="Weekly rota. Scroll horizontally on smaller screens.">
    <table class="schedule">
      <thead><tr><th scope="col" class="person-col">Employee</th>${days.map((day, index) =>
        `<th scope="col" class="${index >= 5 ? 'weekend ' : ''}${day.startsWith(state.month) ? '' : 'outside'}"><span>${weekdays[index]}</span><strong>${Number(day.slice(-2))}</strong></th>`).join('')}<th scope="col" class="hours-col">Hours</th></tr></thead>
      <tbody>${stats.map(row => {
        const person = row.person;
        const assignments = new Map((plan?.assignments || []).filter(shift => shift.personId === person.id).map(shift => [shift.day, shift]));
        return `<tr><th scope="row" class="person-col"><div class="person"><span class="avatar ${color(site, person.role)}">${h(initials(person.name))}</span><div><strong>${h(person.name)}</strong><small>${h(person.role)}</small></div></div></th>
        ${days.map((day, index) => {
          const shift = assignments.get(day);
          const spill = overnight.find(job => job.personId === person.id && shiftDate(job.day, 1) === day);
          const label = shift ? displayShift(shift, person, plan, plan.version === site.version) : spill ? `<span class="off">Ends ${h(spill.to)}</span>` :
            plan ? '<span class="off">Off</span>' : '<span class="off">—</span>';
          return `<td class="${index >= 5 ? 'weekend ' : ''}${day.startsWith(state.month) ? '' : 'outside'}">${label}</td>`;
        }).join('')}<td class="hours-col"><strong>${formatHours(row.minutes)}</strong><small> / ${formatHours(row.target)}</small></td></tr>`;
      }).join('')}</tbody>
    </table></div>`;
}

function rota(site) {
  const weeks = monthWeeks(state.month);
  const week = weeks[state.weekIndex];
  const days = daysInWeek(week);
  const plan = site.plans[week];
  const stats = weeklyStats(site, week);
  const hours = stats.reduce((sum, row) => sum + row.minutes, 0);
  const target = stats.reduce((sum, row) => sum + row.target, 0);
  const staffed = stats.filter(row => row.minutes > 0).length;
  const pairs = stats.filter(row => row.pair).length;
  const required = plan?.required || 0;
  const filled = required - (plan?.gaps.length || 0);
  const fresh = weeks.every(day => site.plans[day]?.version === site.version);
  const stale = weeks.some(day => site.plans[day] && site.plans[day].version !== site.version);
  const unders = plan ? stats.filter(row => row.minutes < row.target) : [];
  const splitDays = plan && site.preferPair ? stats.filter(row => !row.pair) : [];
  const coverage = required ? Math.round(filled / required * 100) + '%' : '—';
  return `${header(site, 'Staff rota', 'Plan a month of shifts around your team’s hours and coverage.',
    buttons('export', 'Export CSV', 'secondary', '↓', fresh ? '' : 'disabled') + buttons('generate', 'Generate rota', 'primary', '✦'))}
    <div class="stats">
      ${metric('♧', 'Staff scheduled', plan ? staffed : '—', site.people.length + ' on this team', 'violet')}
      ${metric('◷', 'Planned hours', plan ? formatHours(hours) : '—', formatHours(target) + ' weekly target', 'blue')}
      ${metric('✓', 'Shift coverage', coverage, required ? filled + ' of ' + required + ' required shifts' : 'Required shifts', 'mint')}
      ${metric('▣', 'Days off together', plan ? pairs + ' / ' + stats.length : '—', 'Staff with two days together', 'peach')}
    </div>
    ${stale ? '<p class="warning">Staff or shift rules have changed. Generate a new rota to update this draft.</p>' : ''}
    <section class="panel rota-panel" aria-labelledby="month-heading">
      <div class="rota-top"><div><h2 id="month-heading">${monthFormat.format(dateAt(state.month + '-01'))}</h2><p>${h(dateLabel(week))} <span aria-hidden="true">·</span> Week ${state.weekIndex + 1} of ${weeks.length}</p></div>
        <div class="week-actions"><label class="month-picker"><span class="visually-hidden">Choose month</span><input type="month" id="month" value="${h(state.month)}" min="2000-01" max="2099-12"></label>
          <div class="week-buttons">${buttons('prev', '', 'square', '‹', 'aria-label="Previous week"' + (state.weekIndex === 0 ? ' disabled' : ''))}${buttons('next', '', 'square', '›', 'aria-label="Next week"' + (state.weekIndex === weeks.length - 1 ? ' disabled' : ''))}</div>
        </div>
      </div>
      ${site.people.length ? scheduleTable(site, plan, days, stats) :
        `<div class="empty compact"><h3>Add staff to get started</h3><p>Set their roles and weekly hours before generating a draft.</p>${buttons('add-person', 'Add staff', 'primary', '+')}</div>`}
      <div class="rota-bottom">
        <div class="legend">${site.rules.map(rule => `<span><i class="swatch ${h(rule.color)}"></i>${h(rule.name)}</span>`).join('')}</div>
        <span class="draft-label">${plan ? 'Draft rota' : 'Week awaiting a rota'}</span>
      </div>
    </section>
    ${plan?.gaps.length || unders.length || splitDays.length ? `<details class="panel review"><summary><strong>Review this week</strong><span>${plan.gaps.length} unfilled · ${unders.length} below target${splitDays.length ? ' · ' + splitDays.length + ' with split days off' : ''}</span></summary>
      ${plan.gaps.length ? '<ul>' + plan.gaps.map((gap, index) => `<li class="gap-row">${h(dayFormat.format(dateAt(gap.day)))} · ${h(gap.name)} ${h(gap.from)}–${h(gap.to)} needs cover
        ${plan.version === site.version ? buttons('fill-gap', 'Assign cover', 'secondary small', '', 'data-id="' + index + '"') : ''}</li>`).join('') + '</ul>' : ''}
      ${unders.length ? '<ul>' + unders.map(row => `<li>${h(row.person.name)} · ${formatHours(row.target - row.minutes)} below target</li>`).join('') + '</ul>' : ''}
      ${splitDays.length ? '<ul>' + splitDays.map(row => `<li>${h(row.person.name)} · days off are split this week</li>`).join('') + '</ul>' : ''}
    </details>` : ''}
    <p class="planner-note">Weekly totals include the full Monday–Sunday week. Exports include the selected month.</p>`;
}

function team(site) {
  return `${header(site, 'Team', 'Set each person’s role, target hours and availability.',
    buttons('add-person', 'Add staff', 'primary', '+'))}
    <section class="panel entry-list">${site.people.length ? site.people.map(person =>
    `<div class="entry"><div class="person"><span class="avatar ${color(site, person.role)}">${h(initials(person.name))}</span><div><strong>${h(person.name)}</strong><small>${h(person.role)}</small></div></div>
    <span>${h(person.hours)} hours/week</span><span class="entry-detail">${person.daysOff.length ? h(person.daysOff.map(day => weekdays[day]).join(', ')) + ' unavailable' : 'No recurring restrictions'}${person.unavailable.length ? ' · ' + person.unavailable.length + ' date exceptions' : ''}</span>
    ${buttons('edit-person', 'Edit', 'secondary small', '', 'data-id="' + h(person.id) + '"')}</div>`
  ).join('') : `<div class="empty compact"><h2>Your team is empty</h2><p>Add the people who work at ${h(site.name)}.</p></div>`}</section>`;
}

function setup(site) {
  return `${header(site, 'Workplace setup', 'Choose the rules this location uses to build its rota.',
    buttons('edit-site', 'Edit settings', 'secondary') + buttons('add-shift', 'Add shift', 'primary', '+'))}
    <section class="panel setup-box"><div class="setup-title"><h2>Planning rules</h2><p>Rules apply to new drafts.</p></div>
      <div class="rule-overview"><div><small>Workplace type</small><strong>${h(site.type)}</strong></div><div><small>Minimum rest</small><strong>${h(site.restHours)} hours</strong></div><div><small>Consecutive days off</small><strong>${site.preferPair ? 'Prioritised' : 'Flexible'}</strong></div></div>
      <div class="roles-row"><span>Roles</span>${site.roles.map(role => `<span class="role-chip">${h(role)}</span>`).join('')}${buttons('add-role', 'Add role', 'secondary small', '+')}</div>
    </section>
    <section class="panel entry-list"><div class="setup-title"><h2>Shift rules</h2><p>Required shifts need cover. Optional shifts help people reach their target hours.</p></div>
    ${site.rules.map(rule => `<div class="entry shift-entry"><div class="person"><span class="avatar ${h(rule.color)}">◷</span><div><strong>${h(rule.name)}</strong><small>${h(rule.start)}–${h(rule.end)} · ${rule.optional ? 'Optional' : 'Required'}</small></div></div>
    <span>${rule.count} / day</span><span class="entry-detail">${h(rule.roles.join(', '))}<small>${rule.days.length === 7 ? 'Every day' : h(rule.days.map(day => weekdays[day]).join(', '))}</small></span>
    ${buttons('edit-shift', 'Edit', 'secondary small', '', 'data-id="' + h(rule.id) + '"')}</div>`).join('')}
    </section>`;
}

function assistant() {
  if (!state.assistantOpen) return '';
  return `<aside class="assistant-panel panel" aria-labelledby="assistant-heading">
    <header class="assistant-header"><span class="assistant-mark" aria-hidden="true">✦</span><div><h2 id="assistant-heading">Setup assistant</h2><p>Build a rota by answering questions</p></div>
      <button type="button" class="close-button" data-action="toggle-assistant" aria-label="Close setup assistant">×</button></header>
    <div class="conversation" id="conversation" aria-label="Conversation" aria-live="polite">${state.chat.messages.map(message =>
      `<div class="message ${message.by}"><span class="message-label">${message.by === 'you' ? 'You' : 'Assistant'}</span><p>${h(message.text)}</p></div>`).join('')}
      <div class="suggestions">${suggestions(state.chat).map(text => `<button type="button" data-action="suggestion" data-text="${h(text)}">${h(text)} ${glyph('›')}</button>`).join('')}</div>
    </div>
    <form class="chat-form" id="chat-form"><label class="visually-hidden" for="chat-input">Message to setup assistant</label>
      <textarea id="chat-input" name="message" rows="2" maxlength="12000" placeholder="Type your answer…"></textarea><button type="submit" aria-label="Send message">↑</button></form>
    <p class="assistant-note">Guided setup · Review the draft before sharing.</p>
  </aside>`;
}

function render(chatFocus = false) {
  const site = currentSite();
  const content = site ? state.view === 'team' ? team(site) : state.view === 'settings' ? setup(site) : rota(site) : empty();
  mount.innerHTML = `<div class="shell">${sidebar(site)}<div class="workspace${state.assistantOpen ? ' with-assistant' : ''}">
    <main id="main">${content}</main>${assistant()}</div></div>`;
  const conversation = mount.querySelector('#conversation');
  if (conversation) conversation.scrollTop = conversation.scrollHeight;
  if (chatFocus) mount.querySelector('#chat-input')?.focus();
}

function input(label, name, value = '', kind = 'text', extra = '') {
  return `<label>${label}<input type="${kind}" name="${name}" value="${h(value)}" ${extra}></label>`;
}

function choices(name, options, active, label) {
  return `<fieldset><legend>${label}</legend><div class="choices">${options.map(([value, text]) =>
    `<label><input type="checkbox" name="${name}" value="${h(value)}"${checked(active.includes(value))}> ${h(text)}</label>`).join('')}</div></fieldset>`;
}

function openForm(title, purpose, body, submit, id = '', remove = false) {
  editor.innerHTML = `<form data-purpose="${purpose}" data-id="${h(id)}">
    <div class="dialog-heading"><h2 id="dialog-heading">${title}</h2><button type="button" class="close-button" data-action="close" aria-label="Close">×</button></div>
    <div class="dialog-body">${body}<p class="form-error" role="alert" hidden></p></div>
    <div class="dialog-actions">${remove ? buttons('remove-' + purpose, 'Remove', 'danger', '', 'data-id="' + h(id) + '"') : ''}
      ${buttons('close', 'Cancel', 'secondary')}<button type="submit" class="button primary">${submit}</button></div>
  </form>`;
  if (!editor.open) editor.showModal();
}

function openSite(site) {
  const name = input('Name', 'name', site?.name, 'text', 'required maxlength="64"');
  const type = `<label>Workplace type<select name="type">${types.map(item => option(item, item, site?.type)).join('')}</select></label>`;
  const rules = site ? `${input('Minimum hours between shifts', 'restHours', site.restHours, 'number', 'required min="0" max="24" step=".5"')}
    <label class="check-line"><input type="checkbox" name="preferPair"${checked(site.preferPair)}> Prioritise two consecutive days off</label>` : '';
  openForm(site ? 'Workplace settings' : 'Add a workplace', 'site', name + type + rules, site ? 'Save settings' : 'Add workplace', site?.id);
}

function openPerson(site, person) {
  openForm(person ? 'Edit staff member' : 'Add staff member', 'person',
    input('Full name', 'name', person?.name, 'text', 'required maxlength="64"') +
    `<label>Role<select name="role">${site.roles.map(role => option(role, role, person?.role)).join('')}</select></label>` +
    input('Weekly hours', 'hours', person?.hours ?? 40, 'number', 'required min=".25" max="60" step="any"') +
    choices('daysOff', weekdays.map((day, index) => [index, day]), person?.daysOff || [], 'Unavailable every week') +
    `<label>Specific unavailable dates<textarea name="unavailable" rows="2" placeholder="2027-01-06, 2027-01-07">${h(person?.unavailable.join(', '))}</textarea><small>Use YYYY-MM-DD and separate dates with commas.</small></label>`, 'Save staff member', person?.id, Boolean(person));
}

function openShift(site, rule) {
  openForm(rule ? 'Edit shift rule' : 'Add shift rule', 'shift',
    input('Shift name', 'name', rule?.name, 'text', 'required maxlength="64"') +
    `<div class="form-pair">${input('Start', 'start', rule?.start || '09:00', 'time', 'required')}${input('End', 'end', rule?.end || '17:00', 'time', 'required')}</div>` +
    input('People per day', 'count', rule?.count ?? 1, 'number', 'required min="1" max="30"') +
    choices('days', weekdays.map((day, index) => [index, day]), rule?.days || [0, 1, 2, 3, 4, 5, 6], 'Days needed') +
    choices('roles', site.roles.map(role => [role, role]), rule?.roles || site.roles, 'Eligible roles') +
    `<label class="check-line"><input type="checkbox" name="optional"${checked(rule?.optional)}> Optional shift for topping up hours</label>`,
    'Save shift rule', rule?.id, Boolean(rule));
}

function openAssignment(site, action, index) {
  const week = monthWeeks(state.month)[state.weekIndex];
  const source = action === 'fill-gap' ? 'gaps' : 'assignments';
  const change = shiftChange(site, week, source, index);
  if (!change) return;
  const { job, current, eligible } = change;
  if (!current && !eligible.length) {
    flash('No staff member can take this shift with the current rules and rota.');
    return;
  }
  openForm('Assign shift', 'assignment',
    `<p>${h(dayFormat.format(dateAt(job.day)))} · ${h(job.name)} · ${h(job.from)}–${h(job.to)}</p>
      <label>Staff member<select name="person" ${current ? '' : 'required'}>
      <option value="">${current ? 'Leave unassigned' : 'Choose a staff member'}</option>
      ${eligible.map(person => option(person.id, person.name + ' · ' + person.role, current?.personId)).join('')}
      </select></label>`, 'Save assignment', String(index));
  const form = editor.querySelector('form');
  form.dataset.source = source;
  form.dataset.week = week;
}

function openAuth(create) {
  openForm(create ? 'Create business account' : 'Sign in to Rota Studio', create ? 'signup' : 'login',
    (create ? input('Business name', 'name', '', 'text', 'required maxlength="96"') : '') +
    input('Email', 'email', '', 'email', 'required autocomplete="email"') +
    input('Password', 'password', '', 'password', `required maxlength="128" autocomplete="${create ? 'new-password' : 'current-password'}"`) +
    (create ? '<p class="form-note">Use at least 10 characters. Your business starts with a private, empty workspace.</p>' : ''), create ? 'Create account' : 'Sign in');
}

function versionChanged(site) {
  site.version++;
  save();
  render();
}

function createSite(site) {
  if (state.workspace.sites.length >= 30) throw new Error('This business has reached its 30-location limit.');
  state.workspace.sites.push(site);
  state.workspace.activeSite = site.id;
  state.view = 'rota';
  save();
}

function generate(announce = true) {
  const site = currentSite();
  if (!site?.people.length || !site.rules.length) {
    flash('Add at least one person and one shift rule first.');
    return false;
  }
  if (monthWeeks(state.month).some(week => site.plans[week]?.edited) &&
      !confirm('Replace manual shift edits in the weeks covered by this month?')) return false;
  Object.assign(site.plans, buildMonth(site, state.month));
  state.view = 'rota';
  save();
  if (announce) flash('Draft rota generated for ' + monthFormat.format(dateAt(state.month + '-01')) + '.');
  return true;
}

function exportRota() {
  const site = currentSite();
  if (!site || !monthWeeks(state.month).every(day => site.plans[day]?.version === site.version)) return;
  const url = URL.createObjectURL(new Blob([monthCSV(site, state.month)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = (site.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rota') + '-' + state.month + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function chatSend(text) {
  const site = currentSite();
  try {
    const result = answer(state.chat, text, Boolean(site?.people.length && site.rules.length));
    if (result?.action === 'create') { createSite(result.site); generate(false); }
    if (result?.action === 'generate') generate(false);
  } catch (error) {
    flash(error.message);
  }
  render(true);
}

function setAccount(result) {
  state.account = result.account;
  state.workspace = result.workspace;
  state.revision = result.revision;
  state.view = 'rota';
  state.chat = freshChat();
  state.saveProblem = '';
  state.dirty = false;
  render();
}

function allNumbers(form, name) { return form.getAll(name).map(Number); }

async function submitEditor(form, data) {
  const site = currentSite();
  const id = form.dataset.id;
  const purpose = form.dataset.purpose;
  if (purpose === 'signup' || purpose === 'login') {
    const result = await request(purpose, 'POST', Object.fromEntries(data));
    setAccount(result);
    flash(purpose === 'signup' ? 'Your business workspace is ready.' : 'Signed in.');
  } else if (purpose === 'site') {
    if (!id) {
      createSite(newSite(cleanName(data.get('name'), 'Workplace name'), data.get('type')));
      render();
    } else {
      const restHours = Number(data.get('restHours'));
      if (!Number.isFinite(restHours) || restHours < 0 || restHours > 24) throw Error('Enter a rest period from 0 to 24 hours.');
      const preferPair = data.has('preferPair');
      if (restHours !== site.restHours || preferPair !== site.preferPair) site.version++;
      Object.assign(site, { name: cleanName(data.get('name'), 'Workplace name'), type: data.get('type'), restHours, preferPair });
      save();
      render();
    }
  } else if (purpose === 'role') {
    const name = cleanName(data.get('name'), 'Role', 48);
    if (site.roles.some(role => role.toLowerCase() === name.toLowerCase())) throw Error('That role already exists.');
    if (site.roles.length >= 24) throw Error('This workplace supports up to 24 roles.');
    site.roles.push(name);
    save();
    render();
  } else if (purpose === 'person') {
    const name = cleanName(data.get('name'), 'Name');
    const role = data.get('role');
    const hours = validHours(data.get('hours'));
    const unavailable = [...new Set(data.get('unavailable').split(/[,\s]+/).filter(Boolean))];
    if (!unavailable.every(validDate) || unavailable.length > 366) throw Error('Enter dates in YYYY-MM-DD format.');
    const values = { name, role, hours, unavailable, daysOff: allNumbers(data, 'daysOff') };
    if (id) Object.assign(site.people.find(person => person.id === id), values);
    else {
      if (site.people.length >= 120) throw Error('This workplace supports up to 120 staff.');
      site.people.push({ ...newPerson(name, role, hours), ...values });
    }
    versionChanged(site);
  } else if (purpose === 'shift') {
    const name = cleanName(data.get('name'), 'Shift');
    const start = data.get('start'), end = data.get('end'), count = Number(data.get('count'));
    const roles = data.getAll('roles'), days = allNumbers(data, 'days');
    if (!validTime(start) || !validTime(end) || start === end) throw Error('Choose different start and end times.');
    if (!Number.isInteger(count) || count < 1 || count > 30 || !roles.length || !days.length) throw Error('Choose eligible roles, days and 1–30 people per day.');
    const values = { name, start, end, count, roles, days, optional: data.has('optional') };
    if (id) Object.assign(site.rules.find(rule => rule.id === id), values);
    else {
      if (site.rules.length >= 30) throw Error('This workplace supports up to 30 shift rules.');
      site.rules.push({ ...makeShift(name, start, end, roles), ...values, color: palette[site.rules.length % palette.length] });
    }
    versionChanged(site);
  } else if (purpose === 'assignment') {
    applyShiftChange(site, form.dataset.week, form.dataset.source, Number(id), data.get('person'));
    save();
    render();
    flash('Shift assignment updated in this draft.');
  }
  editor.close();
}

document.addEventListener('submit', async event => {
  if (event.target.id === 'chat-form') {
    event.preventDefault();
    chatSend(new FormData(event.target).get('message'));
  } else if (editor.contains(event.target)) {
    event.preventDefault();
    const form = event.target;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try { await submitEditor(form, new FormData(form)); }
    catch (error) {
      const output = form.querySelector('.form-error');
      output.textContent = error.message;
      output.hidden = false;
    } finally { submit.disabled = false; }
  }
});

document.addEventListener('click', async event => {
  const control = event.target.closest('button[data-action]');
  if (!control) return;
  const action = control.dataset.action;
  const site = currentSite();
  const id = control.dataset.id;
  if (['rota', 'team', 'settings'].includes(action)) { state.view = action; render(); }
  else if (action === 'toggle-assistant') { state.assistantOpen = !state.assistantOpen; render(); }
  else if (action === 'start-chat') { state.assistantOpen = true; chatSend('Set up a workplace'); }
  else if (action === 'suggestion') chatSend(control.dataset.text);
  else if (action === 'generate') { generate(); render(); }
  else if (action === 'export') exportRota();
  else if (action === 'prev' || action === 'next') { state.weekIndex += action === 'prev' ? -1 : 1; render(); }
  else if (action === 'add-site' || action === 'edit-site') openSite(action === 'edit-site' ? site : null);
  else if (action === 'add-person' || action === 'edit-person') openPerson(site, site.people.find(person => person.id === id));
  else if (action === 'add-shift' || action === 'edit-shift') openShift(site, site.rules.find(rule => rule.id === id));
  else if (action === 'edit-assignment' || action === 'fill-gap') openAssignment(site, action, Number(id));
  else if (action === 'add-role') openForm('Add a role', 'role', input('Role name', 'name', '', 'text', 'required maxlength="48"'), 'Add role');
  else if (action === 'close') editor.close();
  else if (action === 'login' || action === 'signup') openAuth(action === 'signup');
  else if (action === 'retry-save' && state.account && state.dirty && !state.saving) void flushSave();
  else if (action === 'remove-person' || action === 'remove-shift') {
    if (!confirm(action === 'remove-person' ? 'Remove this staff member from the workplace?' : 'Remove this shift rule from the workplace?')) return;
    if (action === 'remove-person') site.people = site.people.filter(person => person.id !== id);
    else site.rules = site.rules.filter(rule => rule.id !== id);
    editor.close();
    versionChanged(site);
  } else if (action === 'logout') {
    if (state.saving || state.dirty) { flash(state.saveProblem || 'Wait for your workspace to finish saving.'); return; }
    try {
      await request('logout', 'POST', {});
      setAccount({ account: null, workspace: restoreDemo(), revision: 0 });
    } catch (error) { flash(error.message); }
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'month' && /^20\d{2}-(?:0[1-9]|1[0-2])$/.test(event.target.value)) {
    state.month = event.target.value;
    state.weekIndex = 0;
    render();
  } else if (event.target.id === 'location' && state.workspace.sites.some(site => site.id === event.target.value)) {
    state.workspace.activeSite = event.target.value;
    save();
    render();
  }
});

render();
if (!offline) {
  request('session').then(result => {
    state.signupAllowed = result.signupAllowed !== false;
    if (result.account) setAccount(result);
    else if (!state.signupAllowed) render();
  }).catch(() => {
    flash('Account service is unavailable. The example workspace is still available.');
  });
}
