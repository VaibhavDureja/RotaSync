import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { cleanName, emptyWorkspace, validDate, validHours, validTime } from './public/model.js';

const root = dirname(fileURLToPath(import.meta.url));
const publicRoot = resolve(root, 'public');
const dbPath = process.env.ROTA_DB_PATH || resolve(root, 'data', 'rota.sqlite3');
const signupAllowed = process.env.ROTA_SIGNUP !== 'closed';
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA foreign_keys=ON;
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, secret TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workspaces (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  );
`);

const scryptAsync = promisify(scrypt);
const sessionAge = 14 * 24 * 60 * 60;
const hash = value => createHash('sha256').update(value).digest('hex');
const requests = new Map();
const security = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'",
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function json(response, status, value, headers = {}) {
  response.writeHead(status, { ...security, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  response.end(JSON.stringify(value));
}

async function body(request, maxBytes = 6 * 1024 * 1024) {
  if (request.headers['x-rota-request'] !== '1' || !request.headers['content-type']?.startsWith('application/json')) {
    fail(403, 'Please send requests through the app.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) fail(413, 'This request is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    fail(400, 'That request could not be read.');
  }
}

function cookie(request, token, age) {
  const secure = process.env.ROTA_SECURE_COOKIE === '1' || request.socket.encrypted || request.headers['x-forwarded-proto'] === 'https';
  return `rota_session=${token}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

function session(request) {
  const token = request.headers.cookie?.match(/(?:^|; )rota_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return null;
  return db.prepare(`SELECT a.id, a.email FROM sessions s JOIN accounts a ON a.id=s.account_id
    WHERE s.token=? AND s.expires>?`).get(hash(token), Date.now()) || null;
}

function limit(request) {
  const now = Date.now();
  const key = request.socket.remoteAddress;
  for (const [address, entry] of requests) if (entry.until <= now) requests.delete(address);
  if (requests.size >= 1024 && !requests.has(key)) fail(429, 'Too many sign-in attempts. Try again shortly.');
  const entry = requests.get(key) || { count: 0, until: now + 60000 };
  if (++entry.count > 12) fail(429, 'Too many sign-in attempts. Try again in a minute.');
  requests.set(key, entry);
}

function readWorkspace(accountId) {
  const row = db.prepare('SELECT data,revision FROM workspaces WHERE account_id=?').get(accountId);
  return { workspace: JSON.parse(row.data), revision: row.revision };
}

function validateWorkspace(workspace) {
  const validId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
  const bad = () => fail(400, 'Review the workplace settings before saving.');
  const unique = values => new Set(values).size === values.length;
  try {
    cleanName(workspace.name, 'Business name', 96);
    if (!Array.isArray(workspace.sites) || workspace.sites.length > 30 ||
        !unique(workspace.sites.map(site => site.id))) bad();
    if (workspace.activeSite !== null && !workspace.sites.some(site => site.id === workspace.activeSite)) bad();
    for (const site of workspace.sites) {
      cleanName(site.name, 'Workplace name');
      if (!validId(site.id) || !Number.isSafeInteger(site.version) || site.version < 1 ||
          !Number.isFinite(site.restHours) || site.restHours < 0 || site.restHours > 24 ||
          typeof site.preferPair !== 'boolean' || typeof site.type !== 'string' || site.type.length > 30 ||
          !Array.isArray(site.roles) || site.roles.length < 1 || site.roles.length > 24 ||
          !unique(site.roles) || !Array.isArray(site.people) || site.people.length > 120 ||
          !unique(site.people.map(p => p.id)) || !Array.isArray(site.rules) || site.rules.length > 30 ||
          !unique(site.rules.map(r => r.id))) bad();
      for (const role of site.roles) cleanName(role, 'Role', 48);
      for (const person of site.people) {
        cleanName(person.name, 'Name');
        validHours(person.hours);
        if (!validId(person.id) || !site.roles.includes(person.role) ||
            !Array.isArray(person.unavailable) || person.unavailable.length > 366 ||
            !person.unavailable.every(validDate) || !Array.isArray(person.daysOff) ||
            !person.daysOff.every(day => Number.isInteger(day) && day >= 0 && day < 7)) bad();
      }
      for (const rule of site.rules) {
        cleanName(rule.name, 'Shift');
        if (!validId(rule.id) || !validTime(rule.start) || !validTime(rule.end) || rule.start === rule.end ||
            !Array.isArray(rule.roles) || !rule.roles.length || !rule.roles.every(role => site.roles.includes(role)) ||
            !Number.isInteger(rule.count) || rule.count < 1 || rule.count > 30 ||
            !Array.isArray(rule.days) || !rule.days.length ||
            !rule.days.every(day => Number.isInteger(day) && day >= 0 && day < 7) ||
            typeof rule.optional !== 'boolean' || !['mint','violet','peach','blue'].includes(rule.color)) bad();
      }
      if (!site.plans || Array.isArray(site.plans) || Object.keys(site.plans).length > 160) bad();
      for (const [week, plan] of Object.entries(site.plans)) {
        if (!validDate(week) || plan.week !== week || !Number.isSafeInteger(plan.version) ||
            !Array.isArray(plan.assignments) || plan.assignments.length > 900 ||
            !Array.isArray(plan.gaps) || plan.gaps.length > 6300 || !Number.isSafeInteger(plan.required) ||
            (plan.edited !== undefined && typeof plan.edited !== 'boolean')) bad();
        for (const shift of plan.assignments) {
          if (!validDate(shift.day) || !validId(shift.personId) || !validId(shift.shiftId) ||
              !validTime(shift.from) || !validTime(shift.to) || !Number.isInteger(shift.minutes) ||
              shift.minutes < 1 || shift.minutes >= 1440 || !Number.isFinite(shift.start) ||
              shift.end !== shift.start + shift.minutes || typeof shift.spill !== 'boolean' ||
              typeof shift.name !== 'string' || shift.name.length > 64 ||
              !['mint','violet','peach','blue'].includes(shift.color)) bad();
        }
        for (const gap of plan.gaps) {
          if (!validDate(gap.day) || !validTime(gap.from) || !validTime(gap.to) ||
              typeof gap.name !== 'string' || gap.name.length > 64) bad();
        }
      }
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail(400, 'Review the workplace settings before saving.');
  }
}

async function authenticate(request, response, create) {
  if (create && !signupAllowed) fail(403, 'Account registration is closed on this server.');
  limit(request);
  const input = await body(request, 16 * 1024);
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input?.password === 'string' ? input.password : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 128) {
    fail(400, 'Enter a valid email and password.');
  }
  let account = db.prepare('SELECT * FROM accounts WHERE email=?').get(email);
  if (create) {
    if (password.length < 10) fail(400, 'Choose a password with at least 10 characters.');
    let name;
    try { name = cleanName(input.name, 'Business name', 96); }
    catch (error) { fail(400, error.message); }
    if (account) fail(409, 'This email already has an account. Sign in to continue.');
    const id = randomUUID();
    const salt = randomBytes(16).toString('hex');
    const secret = (await scryptAsync(password, salt, 64)).toString('hex');
    db.exec('BEGIN');
    try {
      db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(id, email, salt, secret);
      db.prepare('INSERT INTO workspaces(account_id,data) VALUES (?,?)').run(id, JSON.stringify(emptyWorkspace(name)));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      if (db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email)) fail(409, 'This email already has an account. Sign in to continue.');
      throw error;
    }
    account = { id, email };
  } else {
    const candidate = await scryptAsync(password, account?.salt || 'unavailable-account', 64);
    if (!account || !timingSafeEqual(candidate, Buffer.from(account.secret, 'hex'))) fail(401, 'Email or password is incorrect.');
  }
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(token), account.id, Date.now() + sessionAge * 1000);
  return json(response, create ? 201 : 200, { account: { email }, ...readWorkspace(account.id) }, { 'Set-Cookie': cookie(request, token, sessionAge) });
}

async function api(request, response, path) {
  const method = request.method;
  if (method === 'POST' && path === '/api/signup') return authenticate(request, response, true);
  if (method === 'POST' && path === '/api/login') return authenticate(request, response, false);
  const account = session(request);
  if (method === 'GET' && path === '/api/session') {
    return json(response, 200, account
      ? { account: { email: account.email }, ...readWorkspace(account.id), signupAllowed }
      : { account: null, signupAllowed });
  }
  if (method === 'POST' && path === '/api/logout') {
    await body(request, 16 * 1024);
    const token = request.headers.cookie?.match(/(?:^|; )rota_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));
    return json(response, 200, { ok: true }, { 'Set-Cookie': cookie(request, '', 0) });
  }
  if (method === 'PUT' && path === '/api/workspace') {
    if (!account) fail(401, 'Sign in to save to your business workspace.');
    const input = await body(request);
    if (!Number.isSafeInteger(input?.revision) || input.revision < 0) fail(400, 'The workspace version is invalid.');
    validateWorkspace(input.workspace);
    const saved = db.prepare('UPDATE workspaces SET data=?,revision=revision+1 WHERE account_id=? AND revision=?')
      .run(JSON.stringify(input.workspace), account.id, input.revision);
    if (!saved.changes) fail(409, 'This workspace was updated in another tab. Reload before saving.');
    return json(response, 200, { revision: input.revision + 1 });
  }
  fail(404, 'That page could not be found.');
}

const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path.startsWith('/api/')) return await api(request, response, path);
    if (!['GET', 'HEAD'].includes(request.method)) fail(405, 'Method not supported.');
    const file = resolve(publicRoot, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)));
    if (!file.startsWith(publicRoot + sep) || !mime[extname(file)]) fail(404, 'That page could not be found.');
    const content = await readFile(file);
    response.writeHead(200, { ...security, 'Content-Type': mime[extname(file)], 'Cache-Control': 'no-cache' });
    return response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : error.code === 'ENOENT' ? 404 : 500;
    if (status === 500) console.error(error);
    return json(response, status, { error: status === 500 ? 'Something went wrong. Try again shortly.' : error instanceof HttpError ? error.message : 'That page could not be found.' });
  }
});
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => {
  console.log('Rota Studio listening on port', server.address().port);
});
