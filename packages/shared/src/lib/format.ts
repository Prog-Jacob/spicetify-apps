export const formatArtists = (artists?: { name: string }[]): string =>
  artists?.map((a) => a.name).join(', ') ?? '';

export const toEpochMs = (value?: string | number): number | undefined => {
  if (value == null) return undefined;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isNaN(ms) ? undefined : ms;
};

const toIso = (ms?: number): string => {
  const d = new Date(ms || NaN);
  return isNaN(d.getTime()) ? '' : d.toISOString();
};

/** ISO `YYYY-MM-DD` (UTC), for data files. UI dates go through `t.date`. */
export const toDateString = (ms?: number): string => toIso(ms).slice(0, 10);

export const toDateTimeString = (ms?: number): string => toIso(ms).slice(0, 16).replace('T', ' ');
