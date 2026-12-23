import clsx from 'clsx';
import React, { useState } from 'react';

import { ICertifiedMeasure } from 'const/certification';
import { IMeasure } from 'const/dictionary';
import { generateFormattedDate } from 'lib/utils/datetime';
import { Button } from 'ui/Button/Button';
import { ThemedCodeHighlight } from 'ui/CodeHighlight/ThemedCodeHighlight';
import { CopyButton } from 'ui/CopyButton/CopyButton';
import { Icon } from 'ui/Icon/Icon';

import { Prose } from './Prose';
import { StatusDot } from './StatusDot';

function formatResultValue(value: unknown) {
    return typeof value === 'object' && value !== null
        ? JSON.stringify(value)
        : String(value);
}

const LatestResult: React.FC<{ measure: IMeasure }> = ({ measure }) => {
    const row = measure.last_result?.rows?.[0];
    if (!row) {
        return <span className="MeasureTable-value none">Not run yet</span>;
    }
    const entries = Object.entries(row);
    return (
        <span
            className="MeasureTable-value"
            title={entries
                .map(([key, value]) => `${key}: ${formatResultValue(value)}`)
                .join('\n')}
        >
            {entries.slice(0, 3).map(([key, value], index) => (
                <React.Fragment key={key}>
                    {index > 0 && ' · '}
                    {key.replace(/_/g, ' ')} <b>{formatResultValue(value)}</b>
                </React.Fragment>
            ))}
        </span>
    );
};

export const MeasureTable: React.FC<{
    measures: IMeasure[];
    // Left out for people who can't edit
    onEdit?: () => void;
    onOpenNotebook: () => void;
    // Where each measure's certification stands, by measure key
    certifications?: Map<string, ICertifiedMeasure>;
    onOpenCertification: (measureKey: string) => void;
}> = ({
    measures,
    onEdit,
    onOpenNotebook,
    certifications,
    onOpenCertification,
}) => {
    const [open, setOpen] = useState<Set<string>>(new Set());
    const toggle = (key: string) =>
        setOpen((current) => {
            const next = new Set(current);
            if (!next.delete(key)) {
                next.add(key);
            }
            return next;
        });

    if (!measures.length) {
        return (
            <div className="DictionaryEmpty">
                <span>This metric has no measures yet.</span>
                {onEdit && (
                    <Button icon="Plus" title="Add measure" onClick={onEdit} />
                )}
            </div>
        );
    }

    const maxRuns = Math.max(1, ...measures.map((m) => m.runs ?? 0));

    return (
        <div className="MeasureTable">
            <div className="MeasureTable-head">
                <span>Measure</span>
                <span>Latest result</span>
                <span>Validated</span>
                <span>Runs · 30 days</span>
                <span />
            </div>
            {measures.map((measure) => {
                const isOpen = open.has(measure.key);
                const certification = certifications?.get(measure.key);
                return (
                    <div
                        key={measure.key}
                        className={clsx('MeasureTable-item', { open: isOpen })}
                    >
                        <button
                            className="MeasureTable-row"
                            aria-expanded={isOpen}
                            onClick={() => toggle(measure.key)}
                        >
                            <span className="MeasureTable-name">
                                <StatusDot status={measure.status} />
                                <span>{measure.label}</span>
                                {measure.hidden && (
                                    <span className="DictionaryPill neutral">
                                        Hidden
                                    </span>
                                )}
                                {certification?.state === 'certified' && (
                                    <span className="DictionaryPill confirmed">
                                        Certified
                                    </span>
                                )}
                                {certification?.state === 'needs_review' && (
                                    <span className="DictionaryPill draft">
                                        Needs review
                                    </span>
                                )}
                            </span>
                            <LatestResult measure={measure} />
                            <span
                                className={clsx('MeasureTable-value', {
                                    none: !measure.last_validated_at,
                                })}
                            >
                                {measure.last_validated_at
                                    ? generateFormattedDate(
                                          measure.last_validated_at
                                      )
                                    : '—'}
                            </span>
                            <span className="MeasureTable-runs">
                                {measure.sql_query ? (
                                    <>
                                        <span>{measure.runs ?? 0}</span>
                                        <span className="DictionaryBar">
                                            <i
                                                style={{
                                                    width: `${
                                                        ((measure.runs ?? 0) /
                                                            maxRuns) *
                                                        100
                                                    }%`,
                                                }}
                                            />
                                        </span>
                                    </>
                                ) : (
                                    <span className="DictionaryFaint">—</span>
                                )}
                            </span>
                            <Icon
                                name="ChevronRight"
                                size={15}
                                className="MeasureTable-chevron"
                            />
                        </button>
                        {isOpen && (
                            <div className="MeasureTable-detail">
                                {measure.definition && (
                                    <Prose text={measure.definition} />
                                )}
                                {measure.sql_query ? (
                                    <>
                                        <div className="MeasureTable-sql">
                                            <ThemedCodeHighlight
                                                value={measure.sql_query}
                                                language="text/x-pgsql"
                                            />
                                        </div>
                                        <div className="MeasureTable-actions">
                                            <Button
                                                icon="Play"
                                                title="Open in notebook"
                                                color="accent"
                                                onClick={onOpenNotebook}
                                            />
                                            <CopyButton
                                                copyText={measure.sql_query}
                                                title="Copy SQL"
                                            />
                                            {certification && (
                                                <Button
                                                    icon="CheckCircle"
                                                    title="Certification"
                                                    theme="text"
                                                    onClick={() =>
                                                        onOpenCertification(
                                                            measure.key
                                                        )
                                                    }
                                                />
                                            )}
                                            {onEdit && (
                                                <Button
                                                    icon="Edit"
                                                    title="Edit"
                                                    theme="text"
                                                    onClick={onEdit}
                                                />
                                            )}
                                            <span className="DictionaryFaint">
                                                Runs from the notebook count
                                                toward this measure
                                            </span>
                                        </div>
                                    </>
                                ) : (
                                    <div className="DictionaryEmpty">
                                        <span>
                                            {onEdit
                                                ? "No query yet. Add one and it becomes a cell in this metric's notebook."
                                                : 'No query yet.'}
                                        </span>
                                        {onEdit && (
                                            <Button
                                                icon="Plus"
                                                title="Add query"
                                                onClick={onEdit}
                                            />
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
};
