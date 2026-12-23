import type { MessageValue } from '@shared/i18n';

const en = {
  tryAgain: 'Try Again',
  cancel: 'Cancel',
  copy: 'Copy',
  copied: 'Copied!',
  copyFailed: 'Could not copy',
  saved: 'Saved to your Downloads folder:',
  'filter.placeholder': 'Filter by name…',
  'filter.showing': '{filtered} of {total}',
  'filter.clear': 'Clear search',
  'update.available': 'A new version of {appName} is available',
  'update.update': 'Update',
  'update.release': 'Release',
  'progress.counter': '{current} / {total}',
  'progress.label': '{label}…',
  'update.copyCommand': 'Copy install command',
  'update.viewRelease': 'View release',
  'update.dismiss': 'Dismiss',
} as const;

export type UiMessages = Record<keyof typeof en, MessageValue>;
export default en;
