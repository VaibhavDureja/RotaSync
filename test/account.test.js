import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const headers = { 'X-Rota-Request': '1', 'Content-Type': 'application/json' };

test('business accounts keep workspaces isolated and detect unsaved versions', async () => {
  const server = spawn(process.execPath, ['server.mjs'], { env: { ...process.env, HOST: '127.0.0.1', PORT: '0', ROTA_DB_PATH: ':memory:', ROTA_SIGNUP: 'open' } });
  const exited = once(server, 'exit');
  try {
    const [chunk] = await once(server.stdout, 'data');
    const port = String(chunk).match(/port (\d+)/)[1];
    const request = (route, method = 'GET', body, cookie) => fetch(`http://127.0.0.1:${port}/api/${route}`, {
      method, headers: { ...(body ? headers : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const password = 'Test-only password for Rota Studio';
    const one = await request('signup', 'POST', { email: 'one@example.test', name: 'Business One', password });
    const two = await request('signup', 'POST', { email: 'two@example.test', name: 'Business Two', password });
    assert.equal(one.status, 201);
    assert.equal(two.status, 201);
    const cookies = [one, two].map(response => response.headers.get('set-cookie').split(';')[0]);
    const updated = await request('workspace', 'PUT', { workspace: { name: 'Only business one', sites: [], activeSite: null }, revision: 0 }, cookies[0]);
    assert.equal(updated.status, 200);
    const denied = await request('workspace', 'PUT', { workspace: { name: 'Anonymous write', sites: [], activeSite: null }, revision: 0 });
    assert.equal(denied.status, 401);
    const stale = await request('workspace', 'PUT', { workspace: { name: 'Stale tab', sites: [], activeSite: null }, revision: 0 }, cookies[0]);
    assert.equal(stale.status, 409);
    const actual = await Promise.all(cookies.map(async cookie => (await request('session', 'GET', undefined, cookie)).json()));
    assert.equal(actual[0].workspace.name, 'Only business one');
    assert.equal(actual[1].workspace.name, 'Business Two');
    assert.equal((await request('logout', 'POST', {}, cookies[0])).status, 200);
    assert.equal((await (await request('session', 'GET', undefined, cookies[0])).json()).account, null);
    assert.equal((await request('login', 'POST', { email: 'one@example.test', password: 'Incorrect password' })).status, 401);
    const login = await request('login', 'POST', { email: 'one@example.test', password });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).workspace.name, 'Only business one');
  } finally {
    server.kill();
    await exited;
  }
});
