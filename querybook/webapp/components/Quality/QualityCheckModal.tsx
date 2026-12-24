import React, { useCallback, useState } from 'react';
import toast from 'react-hot-toast';

import {
    getSlackMessage,
    IQualityCheck,
    RecordValue,
    SEVERITY_COLOR,
    SEVERITY_LABELS,
} from 'const/quality';
import { useResource } from 'hooks/useResource';
import { copy } from 'lib/utils';
import { generateFormattedDate } from 'lib/utils/datetime';
import { formatError } from 'lib/utils/error';
import { QualityResource } from 'resource/quality';
import { Button } from 'ui/Button/Button';
import { ThemedCodeHighlight } from 'ui/CodeHighlight/ThemedCodeHighlight';
import { Loading } from 'ui/Loading/Loading';
import { Modal } from 'ui/Modal/Modal';

import { FixRecordModal } from './FixRecordModal';

// How many flagged records are listed at once
const SHOWN = 100;

export function describeCount(check: IQualityCheck) {
    const run = check.runs[0];
    if (!run) {
        return 'Not run yet';
    }
    if (run.error) {
        return "Couldn't run";
    }
    return run.total_count
        ? `${run.failing_count.toLocaleString()} of ${run.total_count.toLocaleString()}`
        : run.failing_count.toLocaleString();
}

// One check: why it matters, what its latest run flagged, and its history.
export const QualityCheckModal: React.FC<{
    environmentId: number;
    check: IQualityCheck;
    // Where this check opens, for the message to its team
    link: string;
    canEdit: boolean;
    onChanged: () => void;
    onEdit: () => void;
    onHide: () => void;
}> = ({ environmentId, check, link, canEdit, onChanged, onEdit, onHide }) => {
    const getCheck = useCallback(
        () => QualityResource.getCheck(environmentId, check.id),
        [environmentId, check.id]
    );
    const { data, error, forceFetch } = useResource(getCheck);
    const [running, setRunning] = useState(false);
    const [showAll, setShowAll] = useState(false);
    const [showMessage, setShowMessage] = useState(false);
    const [fixing, setFixing] = useState<{ keyValue: RecordValue }>(null);

    const refresh = () => {
        forceFetch();
        onChanged();
    };
    const runNow = async () => {
        setRunning(true);
        try {
            const { data: run } = await QualityResource.run(
                environmentId,
                check.id
            );
            if (run.error) {
                toast.error("The check couldn't run. The reason is below.");
            } else {
                toast.success(
                    `Flagged ${run.failing_count} ${
                        run.failing_count === 1 ? 'record' : 'records'
                    }.`
                );
            }
            refresh();
        } catch {
            // The reason is already on screen
        }
        setRunning(false);
    };

    const latest = check.runs[0];
    const run = data?.run;
    const keyIndex = run?.columns.indexOf(check.fix_key) ?? -1;
    const canFix = canEdit && Boolean(check.fix_table) && keyIndex >= 0;
    const rows = run?.rows ?? [];
    const shown = showAll ? rows : rows.slice(0, SHOWN);
    const message = getSlackMessage(check, link);

    return (
        <Modal onHide={onHide} title={check.name}>
            <div className="Certification-modal Quality-check">
                <div className="Certification-summary">
                    <span
                        className={`DictionaryPill ${
                            SEVERITY_COLOR[check.severity]
                        }`}
                    >
                        {SEVERITY_LABELS[check.severity]}
                    </span>
                    {check.description && <p>{check.description}</p>}
                </div>
                <dl className="DictionaryDetails Quality-details">
                    {check.metric_name && (
                        <>
                            <dt>Metric it affects</dt>
                            <dd>{check.metric_name}</dd>
                        </>
                    )}
                    {check.owner_team && (
                        <>
                            <dt>Team that owns the fix</dt>
                            <dd>{check.owner_team}</dd>
                        </>
                    )}
                    {check.suggested_fix && (
                        <>
                            <dt>Suggested fix</dt>
                            <dd>{check.suggested_fix}</dd>
                        </>
                    )}
                </dl>
                <div className="DictionaryForm-actions Quality-actions">
                    {canEdit && (
                        <Button
                            icon="RefreshCw"
                            title="Run now"
                            onClick={runNow}
                            isLoading={running}
                            disabled={running}
                        />
                    )}
                    <Button
                        icon="MessageSquare"
                        title="Message the team"
                        onClick={() => setShowMessage(!showMessage)}
                    />
                    <span className="DictionaryForm-space" />
                    {canEdit && (
                        <Button
                            icon="Edit"
                            title="Edit check"
                            theme="text"
                            onClick={onEdit}
                        />
                    )}
                </div>
                {showMessage && (
                    <div className="Quality-message">
                        <p className="EditMap-hint">
                            Copy this into the team's Slack channel. It has the
                            counts and a link, and no records.
                        </p>
                        <pre>{message}</pre>
                        <Button
                            icon="Copy"
                            title="Copy message"
                            color="accent"
                            onClick={() => {
                                copy(message);
                                toast.success('Copied. Paste it into Slack.');
                            }}
                        />
                    </div>
                )}

                <h3>
                    Flagged records{' '}
                    <span className="DictionaryCount">
                        {describeCount(check)}
                    </span>
                </h3>
                {latest?.error ? (
                    <p className="Quality-error">{latest.error}</p>
                ) : !data ? (
                    error ? (
                        <p>{formatError(error)}</p>
                    ) : (
                        <Loading />
                    )
                ) : !run ? (
                    <p className="DictionaryFaint">
                        This check hasn't run yet.
                        {canEdit ? ' Click Run now.' : ''}
                    </p>
                ) : rows.length === 0 ? (
                    <p className="DictionaryFaint">
                        Nothing is flagged. Every record passes.
                    </p>
                ) : (
                    <>
                        <div className="DictionaryTable Quality-records">
                            <table>
                                <thead>
                                    <tr>
                                        {run.columns.map((column) => (
                                            <th key={column}>{column}</th>
                                        ))}
                                        {canFix && <th aria-label="Fix" />}
                                    </tr>
                                </thead>
                                <tbody>
                                    {shown.map((row, index) => (
                                        <tr key={index}>
                                            {row.map((value, column) => (
                                                <td key={column}>
                                                    {value === null ? (
                                                        <span className="DictionaryFaint">
                                                            empty
                                                        </span>
                                                    ) : (
                                                        String(value)
                                                    )}
                                                </td>
                                            ))}
                                            {canFix && (
                                                <td>
                                                    <Button
                                                        title="Fix"
                                                        theme="text"
                                                        size="small"
                                                        onClick={() =>
                                                            setFixing({
                                                                keyValue:
                                                                    row[
                                                                        keyIndex
                                                                    ],
                                                            })
                                                        }
                                                    />
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {(rows.length > shown.length ||
                            run.failing_count > rows.length) && (
                            <p className="EditMap-hint">
                                Showing {shown.length} of{' '}
                                {run.failing_count.toLocaleString()}.{' '}
                                {rows.length > shown.length && (
                                    <Button
                                        title={`Show ${rows.length}`}
                                        theme="text"
                                        size="small"
                                        onClick={() => setShowAll(true)}
                                    />
                                )}
                            </p>
                        )}
                    </>
                )}

                <h3>History</h3>
                {check.runs.length ? (
                    <ul className="EditMap-rules">
                        {check.runs.slice(0, 10).map((past) => (
                            <li key={past.id}>
                                <div>
                                    {generateFormattedDate(past.run_at)}
                                    <span className="DictionaryFaint">
                                        {' '}
                                        by {past.run_by}
                                    </span>
                                </div>
                                <span>
                                    {past.error
                                        ? "Couldn't run"
                                        : `${past.failing_count} flagged`}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="DictionaryFaint">No runs yet.</p>
                )}
                <details className="Quality-sql">
                    <summary>The query</summary>
                    <div className="MeasureTable-sql">
                        <ThemedCodeHighlight
                            value={check.sql_query}
                            language="text/x-pgsql"
                        />
                    </div>
                </details>
            </div>
            {fixing && (
                <FixRecordModal
                    environmentId={environmentId}
                    check={check}
                    keyValue={fixing.keyValue}
                    onSaved={refresh}
                    onHide={() => setFixing(null)}
                />
            )}
        </Modal>
    );
};
