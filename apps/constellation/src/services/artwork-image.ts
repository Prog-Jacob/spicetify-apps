import { readArtwork, storeArtwork } from './artwork-store';

const ALBUM_COVER = /\/image\/ab67616d0000(?:b273|1e02|4851)/;
const ARTIST_IMAGE = /\/image\/ab6761610000(?:e5eb|5174|f178)/;
const CONTENT_ADDRESSED = /^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{40}$/i;
const RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
type Size = 'small' | 'large';
type Artwork = { image: HTMLImageElement; blob?: Blob };

/** Known Spotify covers have distinct addresses for the map thumbnail and the close-up. */
export const coverUrl = (url: string, size: Size): string =>
  url
    .replace(ALBUM_COVER, `/image/ab67616d0000${size === 'small' ? '4851' : '1e02'}`)
    .replace(ARTIST_IMAGE, `/image/ab6761610000${size === 'small' ? 'f178' : '5174'}`);

function decode(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

async function fromBlob(blob?: Blob): Promise<Artwork | null> {
  if (!blob?.size) return null;
  const src = URL.createObjectURL(blob);
  try {
    const image = await decode(src);
    return image && { image, blob };
  } finally {
    URL.revokeObjectURL(src);
  }
}

async function download(url: string): Promise<Artwork | null> {
  if (/^https?:\/\//i.test(url) && typeof indexedDB !== 'undefined') {
    try {
      const response = await fetch(url, { credentials: 'omit' });
      if (!response.ok) return null;
      const asset = await fromBlob(await response.blob());
      if (asset?.blob) await storeArtwork(url, asset.blob);
      return asset;
    } catch {
      // Some image hosts allow an img element but do not expose a readable fetch response.
    }
  }
  const image = await decode(url);
  return image && { image };
}

const pending = new Map<string, Promise<Artwork | null>>();

function loadSize(url: string, candidates: Set<string>): Promise<Artwork | null> {
  const running = pending.get(url);
  if (running) return running;
  const load = async () => {
    const entry = await readArtwork([...candidates]);
    const cached = await fromBlob(entry?.blob);
    if (globalThis.navigator?.onLine === false) return cached;
    // Hashed covers change URL with their content. Some avatars and playlists reuse an address.
    if (
      cached &&
      entry &&
      (CONTENT_ADDRESSED.test(entry.url) || Date.now() - entry.savedAt < RECHECK_MS)
    )
      return cached;
    return (await download(url)) ?? cached;
  };
  const task = load().finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}

async function artworkFor(url: string, original: string): Promise<Artwork | null> {
  const small = coverUrl(original, 'small');
  const candidates = new Set([url]);
  if (original !== small || url === small) candidates.add(original);
  candidates.add(coverUrl(original, 'large'));
  const asset = await loadSize(url, candidates);
  if (asset) return asset;
  if (url !== original) {
    const fallback = await loadSize(original, new Set([original]));
    if (fallback) return fallback;
  }
  // A close-up can still show the thumbnail from an earlier visit while offline.
  return !candidates.has(small) ? fromBlob((await readArtwork([small]))?.blob) : null;
}

export const loadCoverImage = (
  url: string,
  original: string,
  done: (image: HTMLImageElement | null) => void,
): void => {
  void artworkFor(url, original).then(
    (asset) => done(asset?.image ?? null),
    () => done(null),
  );
};

/** DOM consumers own their blob URL until their picture changes or leaves the view. */
export function watchArtwork(
  original: string,
  size: Size,
  show: (src: string) => void,
): () => void {
  let active = true;
  let src: string | undefined;
  void artworkFor(coverUrl(original, size), original).then(
    (asset) => {
      if (!active) return;
      if (asset?.blob) src = URL.createObjectURL(asset.blob);
      show(src ?? asset?.image.src ?? original);
    },
    () => {
      if (active) show(original);
    },
  );
  return () => {
    active = false;
    if (src) URL.revokeObjectURL(src);
  };
}
