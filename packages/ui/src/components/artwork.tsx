import React, { useState } from 'react';
import { cn, coverSources } from '@shared/lib';

type ArtworkProps = {
  src?: string;
  size: number;
  shape?: 'square' | 'circle';
  fallback?: React.ReactNode;
  className?: string;
};

// A small album cover is 64 pixels wide, so it stays sharp up to 32 CSS pixels on a 2x screen.
const SMALL_COVER_MAX = 32;

export const Artwork = ({ src, size, shape = 'square', fallback, className }: ArtworkProps) => {
  const [failed, setFailed] = useState({ src, count: 0 });
  const count = failed.src === src ? failed.count : 0;
  const shown = coverSources(src, size > SMALL_COVER_MAX ? 'large' : 'small')[count];
  return (
    <span
      className={cn(
        'tw:flex tw:shrink-0 tw:items-center tw:justify-center tw:overflow-hidden tw:bg-spice-highlight/40 tw:text-spice-subtext',
        shape === 'circle' ? 'tw:rounded-full' : 'tw:rounded-md',
        className,
      )}
      style={{ width: size, height: size }}
    >
      {shown ? (
        <img
          src={shown}
          alt=""
          loading="lazy"
          width={size}
          height={size}
          onError={() => setFailed({ src, count: count + 1 })}
          className="tw:size-full tw:object-cover"
        />
      ) : (
        fallback
      )}
    </span>
  );
};
