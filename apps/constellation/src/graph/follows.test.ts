import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testGraph } from './test-graph';
import { socialPath, socialTree, profileGroups } from './follows';

test('pin groups follow link direction; follow chains run both ways through visible profiles', () => {
  const people = ['me', 'both', 'out', 'in', 'far'];
  const graph = testGraph({ user: people }, [
    'both follows me',
    'me follows both',
    'me follows out',
    'in follows me',
    'out follows far',
    'far follows in',
    'me collaborated far',
  ]);
  assert.deepEqual(
    [...profileGroups(graph, 'me', new Set(['followers']))],
    [
      ['me', 'self'],
      ['both', 'mutual'],
      ['out', 'following'],
    ],
  );
  assert.equal(profileGroups(graph, 'me', new Set()).get('in'), 'followers');
  const visible = new Set(people);
  const chain = () => socialPath(socialTree(graph, 'me', visible), 'far');
  assert.deepEqual(chain(), ['me', 'out', 'far']);
  visible.delete('out');
  assert.deepEqual(chain(), ['me', 'in', 'far']);
  visible.delete('in');
  assert.deepEqual(chain(), []);
});
