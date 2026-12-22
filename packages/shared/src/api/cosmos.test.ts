import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimitError, validateResponse } from './cosmos';

test('a 429 that CosmosAsync resolves as a body is a rate limit', () => {
  assert.throws(() => validateResponse({ code: 429 }, 'test'), RateLimitError);
});
