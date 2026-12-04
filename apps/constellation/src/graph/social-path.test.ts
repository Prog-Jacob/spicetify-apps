import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDGE_TYPE, NODE_TYPE } from '../constants';
import { profilePinGroups } from './profile-pins';
import { MusicGraph } from './music-graph';
import { socialPath, socialTree } from './social-path';

test('the shortest profile chain follows both directions and ignores non-social shortcuts', () => {
  const graph = new MusicGraph();
  const people = ['me', 'friend', 'distant', 'target', 'shortcut'];
  for (const uri of people) graph.addNode({ uri, label: uri, type: NODE_TYPE.USER });
  graph.addEdge('friend', 'me', EDGE_TYPE.FOLLOWS);
  graph.addEdge('friend', 'distant', EDGE_TYPE.FOLLOWS);
  graph.addEdge('target', 'distant', EDGE_TYPE.FOLLOWS);
  graph.addEdge('me', 'shortcut', EDGE_TYPE.FOLLOWS);
  graph.addEdge('shortcut', 'target', EDGE_TYPE.COLLABORATED);
  graph.addEdge('shortcut', 'distant', EDGE_TYPE.FOLLOWS);

  const full = new Set(people);
  assert.deepEqual(socialPath(socialTree(graph, 'me', full), 'target'), [
    'me',
    'friend',
    'distant',
    'target',
  ]);
  full.delete('friend');
  assert.deepEqual(socialPath(socialTree(graph, 'me', full), 'target'), [
    'me',
    'shortcut',
    'distant',
    'target',
  ]);
  full.delete('distant');
  assert.deepEqual(socialPath(socialTree(graph, 'me', full), 'target'), []);
});

test('pin groups respect direction, reciprocal edges and independently refreshed lists', () => {
  const g = new MusicGraph();
  for (const uri of ['me', 'both', 'out', 'in', 'indirect'])
    g.addNode({ uri, label: uri, type: NODE_TYPE.USER });
  g.addEdge('both', 'me', EDGE_TYPE.FOLLOWS);
  g.addEdge('me', 'both', EDGE_TYPE.FOLLOWS);
  g.addEdge('me', 'out', EDGE_TYPE.FOLLOWS);
  g.addEdge('in', 'me', EDGE_TYPE.FOLLOWS);
  g.addEdge('out', 'indirect', EDGE_TYPE.FOLLOWS);
  assert.deepEqual(Object.fromEntries(profilePinGroups(g, 'me')), {
    both: 'friends',
    out: 'contacts',
    in: 'ignored',
  });
  assert.deepEqual(
    Object.fromEntries(profilePinGroups(g, 'me', new Set(['both', 'in']), new Set(['in']))),
    { both: 'contacts', in: 'friends' },
  );
  assert.deepEqual(Object.fromEntries(profilePinGroups(g, 'me', undefined, new Set())), {
    both: 'contacts',
    out: 'contacts',
  });
});
