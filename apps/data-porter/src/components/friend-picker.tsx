import { t } from '../i18n';
import { parseUserId } from '@shared/lib';
import React, { useEffect, useState } from 'react';
import { listSocialGraph, type ProfileRef } from '@shared/api';
import { Artwork, SpicetifyIcon, TextComponent, ToggleChip } from '@ui/components';

type FriendPickerProps = {
  value: string;
  disabled: boolean;
  onPick: (value: string) => void;
};

// Friends are who you follow plus who follows you; if neither loads, the picker stays hidden.
const FriendPicker = ({ value, disabled, onPick }: FriendPickerProps) => {
  const [friends, setFriends] = useState<ProfileRef[]>([]);
  const picked = parseUserId(value);

  useEffect(() => {
    let alive = true;
    listSocialGraph().then(
      ({ friends }) => {
        if (!alive) return;
        setFriends(
          [...friends].sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
          ),
        );
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);

  if (!friends.length) return null;

  return (
    <fieldset disabled={disabled} className="tw:m-0 tw:min-w-0 tw:border-0 tw:p-0">
      <legend className="tw:mb-2 tw:p-0">
        <TextComponent variant="mesto" weight="bold" semanticColor="textSubdued">
          {t('export.friends')}
        </TextComponent>
      </legend>
      {/* padded so focus rings aren't clipped by the scroll box */}
      <div className="tw:-m-1 tw:flex tw:max-h-40 tw:flex-wrap tw:gap-2 tw:overflow-y-auto tw:p-1">
        {friends.map(({ uri, name, imageUrl }) => {
          const active = parseUserId(uri) === picked;
          return (
            <ToggleChip
              key={uri}
              active={active}
              onToggle={() => onPick(active ? '' : uri)}
              className="tw:ps-1"
            >
              <Artwork
                src={imageUrl}
                size={20}
                shape="circle"
                fallback={<SpicetifyIcon icon="artist" size={12} />}
              />
              <bdi className="tw:max-w-48 tw:truncate" title={name}>
                {name}
              </bdi>
            </ToggleChip>
          );
        })}
      </div>
    </fieldset>
  );
};

export default FriendPicker;
