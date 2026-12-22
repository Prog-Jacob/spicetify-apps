import test from 'node:test';
import { notifyError } from './notify';
import assert from 'node:assert/strict';

test('a sentence prefix keeps its stop; a bare label takes a colon', (t) => {
  const shown: string[] = [];
  t.mock.method(Spicetify, 'showNotification', (message: string) => shown.push(message));
  t.mock.method(console, 'error', () => {});
  notifyError(new Error('offline'), 'Could not read.');
  notifyError(new Error('offline'), 'Export');
  assert.deepEqual(shown, ['Could not read. offline', 'Export: offline']);
});
