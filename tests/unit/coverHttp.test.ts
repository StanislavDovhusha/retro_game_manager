import '../helpers/env.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { REPOSITORY_URL } from '../../shared/app-info.ts';
import { HOST_SPACING_MS, hostDelay } from '../../src/services/covers/http.ts';
import { currentVersion, userAgent } from '../../src/utils/appVersion.ts';

test('the User-Agent names the application, its version and the project address, nothing about the user', async () => {
  const agent = await userAgent();
  assert.equal(agent, `RetroGameManager/${await currentVersion()} (+${REPOSITORY_URL})`);
  assert.match(agent, /^RetroGameManager\/\d+\.\d+\.\d+/);
});

test('requests to the same site are spaced out; other sites do not wait', () => {
  const slots = new Map<string, number>();
  assert.equal(hostDelay('raw.githubusercontent.com', 1000, slots), 0);
  assert.equal(hostDelay('raw.githubusercontent.com', 1000, slots), HOST_SPACING_MS);
  assert.equal(hostDelay('raw.githubusercontent.com', 1000, slots), 2 * HOST_SPACING_MS);
  assert.equal(hostDelay('art.gametdb.com', 1000, slots), 0, 'another site');
  assert.equal(hostDelay('raw.githubusercontent.com', 5000, slots), 0, 'after a pause no wait');
  assert.ok(!slots.has('art.gametdb.com'), 'old entries are dropped');
});
