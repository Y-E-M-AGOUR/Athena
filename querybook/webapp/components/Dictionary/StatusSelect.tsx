import React from 'react';

export function StatusSelect<T extends string>({
    value,
    labels,
    onChange,
    id,
}: {
    value: T;
    labels: Record<T, string>;
    onChange: (status: T) => void;
    id?: string;
}) {
    return (
        <select
            id={id}
            aria-label={id ? undefined : 'Status'}
            value={value}
            onChange={(event) => onChange(event.target.value as T)}
        >
            {Object.entries<string>(labels).map(([status, label]) => (
                <option key={status} value={status}>
                    {label}
                </option>
            ))}
        </select>
    );
}
