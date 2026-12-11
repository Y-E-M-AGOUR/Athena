import clsx from 'clsx';
import React from 'react';

import { DictionaryStatus, STATUS_LABELS } from 'const/dictionary';

export const StatusDot: React.FC<{
    status: DictionaryStatus;
    label?: string;
}> = ({ status, label }) => {
    const text = label ?? STATUS_LABELS[status];
    return (
        <span
            className={clsx('StatusDot', status)}
            role="img"
            aria-label={text}
            title={text}
        />
    );
};

export const StatusPill: React.FC<{ status: DictionaryStatus }> = ({
    status,
}) => (
    <span className={clsx('DictionaryPill', status)}>
        {STATUS_LABELS[status]}
    </span>
);
