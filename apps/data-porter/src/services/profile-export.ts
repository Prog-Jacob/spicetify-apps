import { t } from '../i18n';
import type { ProgressInfo } from '@shared/types';
import type { ExportData, ExportResult } from '../types/export';
import { createExport, emptyLibrary, readPlaylists } from './exporter';
import { parseUserId, ValidationError, SPOTIFY_URI } from '@shared/lib';
import { getProfile, getFollowing, listPublicPlaylists } from '@shared/api';

export async function exportPublicProfile(
  userInput: string,
  onProgress: (progress: ProgressInfo) => void,
  signal: AbortSignal,
): Promise<ExportResult> {
  const userId = parseUserId(userInput);
  if (!userId) throw new ValidationError(t('error.invalidProfile'));

  onProgress({ current: 0, total: 0, label: t('progress.fetchingProfile') });
  const { name } = await getProfile(userId);

  const data: ExportData = {};
  const { part, warnings } = createExport(onProgress, signal);

  await part('progress.fetchingPlaylistList', t('dataType.playlists'), async () => {
    const label = t('progress.fetchingPlaylistList');
    const rows = await listPublicPlaylists(userId, { label, signal, onProgress });
    if (rows.length) data.playlists = await readPlaylists(rows, warnings, onProgress, signal);
  });

  await part('progress.fetchingArtists', t('dataType.artists'), async () => {
    const artists = (await getFollowing(userId)).flatMap(({ uri, name }) =>
      uri?.startsWith(SPOTIFY_URI.ARTIST) ? [{ name: name ?? uri, uri }] : [],
    );
    if (artists.length) data.library = { ...emptyLibrary(), artists };
  });

  if (!data.playlists && !data.library && !warnings.size) warnings.add(t('warn.noPublicData'));

  return { data, warnings: [...warnings], userName: name || userId };
}
