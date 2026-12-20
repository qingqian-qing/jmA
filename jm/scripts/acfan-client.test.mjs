// Run with Node >=22.18: node --test scripts/acfan-client.test.mjs
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';

const publicKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' });
const ok = data => Response.json({ code: 200, data });
const refresh = () => new Response(null, { status: 301, headers: { 'refresh-authorization': 'renewed' } });
let run = 0;
const fallback = 'ach5wathf0f.fzce44pz.work';
const reloadClient = () => import(`../src/acfan/client.ts?test=${++run}`);
async function client(t, handler, token = 'token', account = 'member') {
  const stored = new Map([['jm_acfan_token', token], ['jm_acfan_account', account]]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key),
  }});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { hostname, pathname } = new URL(url);
    assert.equal(init.redirect, 'manual');
    if (hostname === 'acfan.com') return Response.redirect('https://landing.work');
    if (hostname === 'landing.work') return ok([{ remark: '在线H5观看', domain: ' https://api.work/' }]);
    assert.ok(['api.work', fallback].includes(hostname));
    if (pathname === '/api/user/public-key/v1') return ok({ publicKey });
    return handler(pathname, init, hostname);
  });
  return reloadClient();
}

test('account errors never downgrade to guest or replay POST', async t => {
  let requests = 0;
  const c = await client(t, () => {
    requests++;
    return Response.json({ code: requests === 1 ? 1001 : 1003 }, { status: requests === 1 ? 200 : 403 });
  });
  await assert.rejects(c.acfanRequest('detail'), { code: 1001 });
  await assert.rejects(c.acfanRequest('comment', { method: 'POST', body: {} }), { code: 1003 });
  assert.equal(requests, 2);
  assert.equal(c.acfanMe().account, 'member');
});

test('POST is not repeated on token rotation, network loss or gateway failure', async t => {
  let requests = 0;
  const c = await client(t, () => {
    requests++;
    if (requests === 1) return refresh();
    if (requests === 2) throw Error('reset');
    return new Response(null, { status: 502 });
  });
  for (let i = 0; i < 3; i++) await assert.rejects(c.acfanRequest('comment', { method: 'POST', body: {} }), /确认操作/);
  assert.equal(requests, 3);
  assert.equal(localStorage.getItem('jm_acfan_token'), 'renewed');
});

test('parallel playback coalesces time/key reads and handles token rotation', async t => {
  let times = 0, keys = 0;
  const c = await client(t, (path, { headers }) => {
    if (path.endsWith('/time')) {
      times++;
      assert.equal(headers.aut, undefined);
      return ok({ unixMilliseconds: Date.now() });
    }
    if (++keys === 1) return refresh();
    assert.equal(headers.aut, 'renewed');
    return ok({ signKey: 'key' });
  });
  const urls = await Promise.all(['a','b'].map(path => c.buildAcfanPlaybackUrl(path, '')));
  assert.equal(times, 1);
  assert.equal(keys, 2);
  for (const url of urls) assert.equal(new URL(url).searchParams.get('token'), 'renewed');
});

test('late guest login cannot overwrite a successful account login', async t => {
  const started = Promise.withResolvers(), guest = Promise.withResolvers();
  const c = await client(t, (path, { headers }) => {
    if (path.includes('/traveler/')) { started.resolve(); return guest.promise; }
    assert.equal(path, '/api/user/account/login/v2');
    assert.equal(headers.aut, undefined);
    return ok({ token: 'account' });
  }, '', '');
  const pending = c.acfanRequest('detail');
  await started.promise;
  await c.acfanLogin('member', 'example');
  guest.resolve(ok({ token: 'guest' }));
  await assert.rejects(pending, /会话已更新/);
  assert.equal(localStorage.getItem('jm_acfan_token'), 'account');
});

test('account login retains guest context but does not replay rejected credentials', async t => {
  let count = 0;
  const c = await client(t, (_path, { headers }) => {
    count++;
    if (count === 2) {
      assert.equal(headers.aut, undefined);
      return ok({ token: 'member-token' });
    }
    assert.equal(headers.aut, 'guest');
    return Response.json({ code: 1001 });
  }, 'guest', '');
  await assert.rejects(c.acfanLogin('member', 'example'), { code: 1001 });
  assert.equal(count, 1);
  assert.equal(await c.acfanLogin('member', 'example'), 'member');
  assert.equal(count, 2);
});

test('a failed GET switches host once, and the playback URL uses the recovered host', async t => {
  const attempts = [];
  const c = await client(t, (path, {headers}, host) => {
    if (path.endsWith('/time')) return ok({unixMilliseconds: Date.now()});
    attempts.push([host, headers.aut]);
    if (host === 'api.work') return new Response('<html>gateway</html>');
    return ok({signKey:'test'});
  });
  const url = await c.buildAcfanPlaybackUrl('path', '');
  assert.equal(new URL(url).hostname, fallback);
  assert.deepEqual(attempts, [['api.work', 'token'], [fallback, 'token']]);
  assert.equal(localStorage.getItem('jm_acfan_verified_base_v1'), undefined);
});

test('only validated endpoints are cached and cold starts respect expiration', async t => {
  const c = await client(t, () => ok({}));
  const discoveryCount = () => fetch.mock.calls.filter(call => new URL(call.arguments[0]).hostname === 'acfan.com').length;
  await c.acfanRequest('detail');
  assert.equal(discoveryCount(), 1);
  await (await reloadClient()).acfanRequest('detail');
  assert.equal(discoveryCount(), 1);
  for (const [origin, expires] of [['https://api.work',Date.now()-1],['http://bad.work',Date.now()+5000],['https://api.work@evil.org',Date.now()+5000]]) {
    localStorage.setItem('jm_acfan_verified_base_v1', JSON.stringify({origin,expires}));
    await (await reloadClient()).acfanRequest('detail');
  }
  assert.equal(discoveryCount(), 4);
});

test('concurrent reads survive a single token rotation; stale replies cannot overwrite it', async t => {
  const late = Promise.withResolvers(), ready = Promise.withResolvers();
  const c = await client(t, (path, {headers}) => {
    if (headers.aut === 'renewed') return ok({path});
    if (path.endsWith('slow')) { ready.resolve(); return late.promise; }
    return refresh();
  });
  const slow = c.acfanRequest('slow');
  await ready.promise;
  await c.acfanRequest('fast');
  late.resolve(new Response(null, {status:301,headers:{'refresh-authorization':'obsolete'}}));
  assert.equal((await slow).value.path, '/api/slow');
  assert.equal(localStorage.getItem('jm_acfan_token'), 'renewed');
});

test('a failed read never retries under a different identity', async t => {
  let calls = 0;
  const c = await client(t, () => { calls++; c.acfanLogout(); throw Error('reset'); });
  await assert.rejects(c.acfanRequest('private'), /账号已切换/);
  assert.equal(calls, 1);
});

test('explicit logout wins over an outstanding login', async t => {
  const started = Promise.withResolvers(), login = Promise.withResolvers();
  const c = await client(t, () => { started.resolve(); return login.promise; });
  const pending = c.acfanLogin('member', 'example');
  await started.promise;
  c.acfanLogout();
  login.resolve(ok({ token: 'late' }));
  await assert.rejects(pending, /取消/);
  assert.equal(c.acfanMe().loggedIn, false);
});

test('stalled transport has a deadline even if it ignores abort', async t => {
  const c = await client(t, () => new Promise(() => {}));
  const realTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', callback => realTimeout(callback, 1));
  await assert.rejects(c.buildAcfanPlaybackUrl('path', ''), /超时/);
  assert.equal(c.acfanMe().loggedIn, true);
});
