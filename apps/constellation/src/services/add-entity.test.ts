import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError } from '@shared/lib';
import { addExternalEntity } from './add-entity';
import { MusicGraph } from '../graph/music-graph';

test('an added entity counts as expanded; a track, which nothing can expand, is refused', async () => {
  Object.assign(globalThis, {
    Spicetify: {
      GraphQL: { Definitions: { getAlbum: 'album' }, Request: async () => ({ data: {} }) },
    },
  });
  const library = { graph: new MusicGraph(), images: new Map(), expanded: new Set<string>() };
  await addExternalEntity(library, 'spotify:album:a');
  assert.deepEqual([...library.expanded], ['spotify:album:a']);
  await assert.rejects(addExternalEntity(library, 'spotify:track:t'), ValidationError);
});
