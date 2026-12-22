import React, { useCallback } from 'react';
import { ButtonPrimary, SpicetifyIcon, ButtonSecondary } from '@ui/components';

const PanelButton = ({
  icon,
  label,
  onClick,
  disabled,
  primary,
}: {
  icon: Spicetify.Icon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) => {
  const Button = primary ? ButtonPrimary : ButtonSecondary;
  // Spotify's button mounts this as a component, so a new function each render remounts the icon.
  const iconLeading = useCallback(() => <SpicetifyIcon icon={icon} size={14} />, [icon]);
  return (
    <Button buttonSize="sm" iconLeading={iconLeading} onClick={onClick} disabled={disabled}>
      {label}
    </Button>
  );
};

export default PanelButton;
