import { t } from '../i18n';
import { FOCUS_RING } from '@ui/styles';
import FriendPicker from './friend-picker';
import React, { useState, useRef } from 'react';
import type { ParsedFile } from '../types/import';
import { cn, notifyError, parseSpotifyRef } from '@shared/lib';
import { TextComponent, Input, SpicetifyIcon } from '@ui/components';
import { parseImportFile, parseImportText, checkFileSize } from '../services/file-parser';

type FileDropZoneProps = {
  onFileSelected: (parsed: ParsedFile) => void;
  onProfileImport: (input: string) => void;
};

// a profile is fetched in-memory; any other http(s) URL is downloaded as an export file
const isProfileInput = (input: string): boolean =>
  !!parseSpotifyRef(input, ['user']) || !/^https?:\/\//i.test(input);

const FileDropZone = ({ onFileSelected, onProfileImport }: FileDropZoneProps) => {
  const [url, setUrl] = useState('');
  const [fetching, setFetching] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    try {
      onFileSelected(await parseImportFile(file));
    } catch (e) {
      notifyError(e);
    }
  };

  const handleUrl = async () => {
    const trimmed = url.trim();
    if (!trimmed) return;

    if (isProfileInput(trimmed)) return onProfileImport(trimmed);

    setFetching(true);
    try {
      const res = await fetch(trimmed, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(t('import.failed'));

      const fileName = trimmed.split('/').pop()?.split('?')[0] || 'import.json';
      const length = Number(res.headers.get('content-length'));
      if (length) checkFileSize(length, fileName);

      const text = await res.text();
      checkFileSize(new Blob([text]).size, fileName);
      onFileSelected(parseImportText(text, fileName));
    } catch (e) {
      notifyError(e);
    } finally {
      setFetching(false);
    }
  };

  return (
    <div className="tw:flex tw:flex-col tw:gap-3">
      <div
        role="button"
        tabIndex={0}
        aria-label={t('dropZone.dropHere')}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files[0];
          if (file) void handleFile(file);
        }}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) =>
          (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), inputRef.current?.click())
        }
        className={cn(
          'tw:flex tw:min-h-[40vh] tw:cursor-pointer tw:flex-col tw:items-center tw:justify-center tw:gap-4 tw:rounded-xl tw:border-2 tw:border-dashed tw:px-12 tw:transition-colors',
          FOCUS_RING,
          dragOver
            ? 'tw:border-spice-button tw:bg-spice-button/10'
            : 'tw:border-spice-subtext/30 tw:bg-spice-card tw:hover:border-spice-subtext/60 tw:hover:bg-spice-highlight',
        )}
      >
        <div
          className={cn(
            'tw:flex tw:size-14 tw:items-center tw:justify-center tw:rounded-full tw:transition-colors',
            dragOver
              ? 'tw:bg-spice-button/20 tw:text-spice-button'
              : 'tw:bg-spice-sidebar tw:text-spice-subtext',
          )}
        >
          <SpicetifyIcon icon="download" size={28} />
        </div>
        <div className="tw:flex tw:flex-col tw:items-center tw:gap-1">
          <TextComponent variant="mesto" weight="bold">
            {t('dropZone.dropHere')}
          </TextComponent>
          <TextComponent variant="minuet" semanticColor="textSubdued">
            {t('dropZone.browse')}
          </TextComponent>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".json"
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
          className="tw:hidden"
        />
      </div>

      <div className="tw:flex tw:items-center tw:gap-3 tw:text-spice-subtext/50">
        <div className="tw:h-px tw:flex-1 tw:bg-current" />
        <TextComponent variant="minuet" semanticColor="textSubdued">
          {t('dropZone.orUrl')}
        </TextComponent>
        <div className="tw:h-px tw:flex-1 tw:bg-current" />
      </div>

      <div className="tw:flex tw:gap-2">
        <Input
          type="text"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleUrl()}
          placeholder={t('dropZone.urlPlaceholder')}
          disabled={fetching}
          aria-label={t('dropZone.urlLabel')}
        />
        <button
          type="button"
          onClick={handleUrl}
          disabled={!url.trim() || fetching}
          aria-busy={fetching}
          className={cn(
            'tw:flex tw:items-center tw:gap-1.5 tw:rounded-md tw:border-0 tw:bg-transparent tw:text-sm tw:font-bold tw:text-spice-subtext tw:transition-colors tw:hover:text-spice-text tw:disabled:opacity-50',
            FOCUS_RING,
          )}
        >
          <SpicetifyIcon
            icon={fetching ? 'repeat' : 'download'}
            size={14}
            className={cn(fetching && 'tw:motion-safe:animate-spin')}
          />
          {fetching ? t('dropZone.fetching') : t('dropZone.fetch')}
        </button>
      </div>
      <FriendPicker value={url} disabled={fetching} onPick={setUrl} />
    </div>
  );
};

export default FileDropZone;
