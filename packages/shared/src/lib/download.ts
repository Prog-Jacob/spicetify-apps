const URL_REVOKE_DELAY_MS = 10_000;

export const toJson = (data: unknown): string => JSON.stringify(data, null, 2);

/** Saves `<name>-<date and time>.<extension>` and returns that file name. */
export const downloadBlob = (blob: Blob, name: string, extension: string): string => {
  // Spotify renames a repeated or odd file name without telling.
  const time = new Date().toLocaleString('sv').replace(/\D/g, '-');
  const file = `${name.replace(/[^\p{L}\p{M}\p{N}._ -]/gu, '_')}-${time}.${extension}`;
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: file }).click();
  setTimeout(() => URL.revokeObjectURL(url), URL_REVOKE_DELAY_MS);
  return file;
};

export const downloadJson = (data: unknown, name: string): string =>
  downloadBlob(new Blob([toJson(data)], { type: 'application/json' }), name, 'json');
