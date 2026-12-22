import type { ReactNode } from 'react';
import { errorMessage } from './errors';

// A prefix written as a full sentence keeps its own stop instead of taking a colon.
const joinDetail = (prefix: string, detail: string) =>
  /[.!?…؟]$/.test(prefix) ? `${prefix} ${detail}` : `${prefix}: ${detail}`;

export const notifyError = (e: unknown, prefix?: string) => {
  const msg = errorMessage(e);
  console.error(`[${__APP_NAME__}] ${prefix ?? 'Error'}:`, e);
  Spicetify.showNotification(prefix ? joinDetail(prefix, msg) : msg, true);
};

export const notifyDone = (message: ReactNode) => Spicetify.showNotification(message);

// Spotify has no warning style; its error style marks what the user should act on.
export const notifyWarning = (message: string) => Spicetify.showNotification(message, true);
