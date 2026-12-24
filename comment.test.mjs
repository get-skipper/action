import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marker, render, upsertComment } from './comment.mjs';

const now = new Date('2026-01-01T12:00:00Z');
const ok = { checks: [{ name: 'Schema valid', status: 'ok' }], errors: 0 };

test('lists suppressed tests and those expiring within a week', () => {
  const body = render(
    { ...ok, suppressed: [{ testId: 'soon`\n@x', disabledUntil: '2026-01-07' }, { testId: 'late', disabledUntil: '2026-01-08' }] },
    '',
    now,
  );
  assert.match(body, /Expiring this week \(1\)\n\n- `soon @x` until 2026-01-07/);
  assert.match(body, /Suppressed tests \(2\)/);
});

test('does not claim "none" when doctor failed', () => {
  const body = render({ checks: [{ name: 'Credentials parsed', status: 'error' }], errors: 1, suppressed: [] }, '', now);
  assert.match(body, /unavailable/);
  assert.doesNotMatch(body, /None/);
});

test('caps the list', () => {
  const suppressed = Array.from({ length: 150 }, (_, i) => ({ testId: `t${i}`, disabledUntil: '2030-01-01' }));
  assert.match(render({ ...ok, suppressed }, '', now), /and 50 more/);
});

async function run(pages) {
  const calls = [];
  const fetch = async (url, { method }) => {
    calls.push(`${method} ${url.split('/issues/')[1]}`);
    const page = Number(new URL(url).searchParams.get('page'));
    return { ok: true, json: async () => (method === 'GET' ? pages[page - 1] : {}) };
  };
  await upsertComment({ api: 'https://api.test', repo: 'o/r', number: 1, token: 't', body: 'b', sheet: 'a', fetch });
  return calls.at(-1);
}

test('updates its own comment, even on a later page', async () => {
  const filler = Array.from({ length: 100 }, (_, id) => ({ id, body: 'x', user: { type: 'User' } }));
  assert.equal(await run([filler, [{ id: 7, body: marker('a'), user: { type: 'Bot' } }]]), 'PATCH comments/7');
});

test('ignores markers from users or other sheets', async () => {
  const others = [{ id: 1, body: marker('a'), user: { type: 'User' } }, { id: 2, body: marker('b'), user: { type: 'Bot' } }];
  assert.equal(await run([others]), 'POST 1/comments');
});
