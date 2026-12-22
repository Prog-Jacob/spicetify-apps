import { t } from '../i18n';
import React, { useState } from 'react';
import { SECTION_LABEL } from '@ui/styles';
import type { GraphNode } from '../types/graph';
import { Input, ButtonPrimary } from '@ui/components';
import type { GraphExplorer } from '../hooks/use-graph-explorer';

type Props = {
  job: GraphExplorer['job'];
  onAdd: (input: string) => Promise<GraphNode | null>;
  onAdded: (node: GraphNode) => void;
};

const AddToGraphBox = ({ job, onAdd, onAdded }: Props) => {
  const [value, setValue] = useState('');
  const adding = job === 'add';

  const add = async (raw: string) => {
    const input = raw.trim();
    if (!input || job) return;
    const node = await onAdd(input);
    if (node) {
      setValue('');
      onAdded(node);
    }
  };

  return (
    <div className="tw:flex tw:flex-col tw:gap-1.5">
      <label className={SECTION_LABEL}>{t('add.label')}</label>
      <div className="tw:flex tw:gap-1.5">
        <Input
          type="text"
          value={value}
          disabled={adding}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void add(value)}
          placeholder={t('add.placeholder')}
          aria-label={t('add.label')}
        />
        <ButtonPrimary
          buttonSize="sm"
          onClick={() => void add(value)}
          disabled={job !== null || !value.trim()}
        >
          {adding ? t('add.adding') : t('add.button')}
        </ButtonPrimary>
      </div>
    </div>
  );
};

export default AddToGraphBox;
