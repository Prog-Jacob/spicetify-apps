import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testGraph } from './test-graph';
import { deriveCollaborations } from './collaboration';
import { detectCommunities } from './community-detection';

test('co-credited artists are linked once; a solo track links nobody', () => {
  const links = ['t performed_by a1', 't performed_by a2', 'solo performed_by a1'];
  const collab = deriveCollaborations(testGraph({ track: ['t', 'solo'] }, links));
  assert.deepEqual(collab, [{ source: 'a1', target: 'a2', type: 'collaborated' }]);
});

test('community detection separates disconnected clusters', () => {
  const triangle = (a: string, b: string, c: string) => [
    `${a} saved ${b}`,
    `${b} saved ${c}`,
    `${a} saved ${c}`,
  ];
  const community = detectCommunities(
    testGraph({}, [...triangle('a', 'b', 'c'), ...triangle('x', 'y', 'z')]),
  );
  assert.equal(community.get('a'), community.get('c'));
  assert.equal(community.get('x'), community.get('z'));
  assert.notEqual(community.get('a'), community.get('x'));
});
