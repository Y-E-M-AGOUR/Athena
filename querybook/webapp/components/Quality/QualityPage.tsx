import clsx from 'clsx';
import React, { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import { ImportButton } from 'components/Dictionary/ImportButton';
import { useCanEdit } from 'components/Dictionary/useDictionary';
import { ago, countOf } from 'const/dictionary';
import {
    formatShare,
    groupByMetric,
    IQualityCheck,
    IRecordEdit,
    NO_METRIC,
    QualitySeverity,
    SEVERITY_COLOR,
    SEVERITY_LABELS,
    showValue,
    summarize,
} from 'const/quality';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { useResource } from 'hooks/useResource';
import { sendConfirm } from 'lib/querybookUI';
import { generateFormattedDate } from 'lib/utils/datetime';
import { formatError } from 'lib/utils/error';
import { getQueryString } from 'lib/utils/query-string';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { QualityResource } from 'resource/quality';
import { Button } from 'ui/Button/Button';
import { Loading } from 'ui/Loading/Loading';
import { SearchBar } from 'ui/SearchBar/SearchBar';
import { Tabs } from 'ui/Tabs/Tabs';

import { describeCount, QualityCheckModal } from './QualityCheckModal';
import { QualityCheckForm } from './QualityCheckForm';

// The page shares its layout with Who can edit
import 'components/EditMap/EditMap.scss';
import 'components/Certification/Certification.scss';
import './Quality.scss';

const TABS = [
    { key: 'checks', name: 'Checks' },
    { key: 'log', name: 'Fix log' },
];
const SEVERITIES = Object.keys(SEVERITY_LABELS) as QualitySeverity[];

const Stat: React.FC<{ value: React.ReactNode; label: string }> = ({
    value,
    label,
}) => (
    <div className="Quality-stat">
        <div className="Quality-stat-value">{value}</div>
        <div className="Quality-stat-label">{label}</div>
    </div>
);

const FixLog: React.FC<{
    environmentId: number;
    canEdit: boolean;
    onUndone: () => void;
}> = ({ environmentId, canEdit, onUndone }) => {
    const getEdits = useCallback(
        () => QualityResource.getEdits(environmentId),
        [environmentId]
    );
    const { data: edits, error, forceFetch } = useResource(getEdits);

    if (!edits) {
        return error ? <p>{formatError(error)}</p> : <Loading />;
    }
    if (!edits.length) {
        return (
            <p className="DictionaryFaint Quality-empty">
                No record has been fixed from Athena yet. Every fix is listed
                here with who made it and why, and can be undone.
            </p>
        );
    }

    const undo = (edit: IRecordEdit) => {
        let reason = '';
        sendConfirm({
            header: 'Undo this fix?',
            message: (
                <div className="DictionaryForm">
                    <p>
                        {edit.column_name} goes back to{' '}
                        {showValue(edit.old_value)}. The rules in Who can edit
                        apply to this too.
                    </p>
                    <div className="DictionaryField">
                        <label htmlFor="undo-reason">
                            Reason, if a rule asks for one
                        </label>
                        <input
                            id="undo-reason"
                            maxLength={5000}
                            onChange={(event) => {
                                reason = event.target.value;
                            }}
                        />
                    </div>
                </div>
            ),
            confirmText: 'Undo',
            onConfirm: async () => {
                await QualityResource.undo(environmentId, edit.id, reason);
                toast.success('Undone.');
                forceFetch();
                onUndone();
            },
        });
    };

    return (
        <div className="DictionaryTable Quality-log">
            <table>
                <thead>
                    <tr>
                        <th>Change</th>
                        <th>Who</th>
                        <th>Reason</th>
                        <th aria-label="Undo" />
                    </tr>
                </thead>
                <tbody>
                    {edits.map((edit) => (
                        <tr key={edit.id}>
                            <td>
                                <span className="mono">{edit.column_name}</span>
                                : {showValue(edit.old_value)} →{' '}
                                <b>{showValue(edit.new_value)}</b>
                                <div className="DictionaryFaint mono">
                                    {edit.table_name}, {edit.key_column} ={' '}
                                    {edit.key_value}
                                </div>
                                {edit.check_name && (
                                    <div className="DictionaryFaint">
                                        From {edit.check_name}
                                    </div>
                                )}
                            </td>
                            <td>
                                {edit.edited_by}
                                <div className="DictionaryFaint">
                                    {generateFormattedDate(edit.edited_at)}
                                </div>
                            </td>
                            <td
                                className={clsx({
                                    DictionaryFaint: !edit.reason,
                                })}
                            >
                                {edit.reason ?? 'None given'}
                            </td>
                            <td className="EditMap-actions">
                                {edit.undone_at ? (
                                    <span className="DictionaryFaint">
                                        Undone by {edit.undone_by},{' '}
                                        {generateFormattedDate(edit.undone_at)}
                                        {edit.undone_reason &&
                                            `: ${edit.undone_reason}`}
                                    </span>
                                ) : (
                                    canEdit && (
                                        <Button
                                            icon="RotateCcw"
                                            title="Undo"
                                            theme="text"
                                            size="small"
                                            onClick={() => undo(edit)}
                                        />
                                    )
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

export const QualityPage: React.FC = () => {
    const environment = useSelector(currentEnvironmentSelector);
    const getChecks = useCallback(
        () => QualityResource.get(environment.id),
        [environment.id]
    );
    const { data, error, forceFetch } = useResource(getChecks);
    const canEdit = useCanEdit();
    const [tab, setTab] = useState('checks');
    const [severity, setSeverity] = useState<QualitySeverity>(null);
    // A link from a metric's page shows that metric's checks
    const [pickedMetric, setMetric] = useState<string>(
        () => getQueryString().metric ?? null
    );
    const [query, setQuery] = useState('');
    // A link from a team's message opens its check
    const [openId, setOpenId] = useState<number>(
        () => Number(getQueryString().check) || null
    );
    // The check being edited, or true for a new one
    const [editing, setEditing] = useState<IQualityCheck | true>(null);
    const [runningAll, setRunningAll] = useState(false);
    useBrowserTitle('Data quality');

    if (!data) {
        return error ? (
            <div className="MetricPage-empty">
                <h1>Couldn't load data quality</h1>
                <p>{formatError(error)}</p>
            </div>
        ) : (
            <Loading fullHeight />
        );
    }

    const { checks } = data;
    const summary = summarize(checks);
    const groups = groupByMetric(checks);
    // A metric from a link that no check names any more filters nothing
    const metric = groups.some((group) => group.name === pickedMetric)
        ? pickedMetric
        : null;
    const lastRun = Math.max(0, ...checks.map((c) => c.runs[0]?.run_at ?? 0));
    const q = query.trim().toLowerCase();
    const shown = checks.filter(
        (check) =>
            (!severity || check.severity === severity) &&
            (!metric || (check.metric_name || NO_METRIC) === metric) &&
            `${check.name} ${check.metric_name ?? ''} ${check.owner_team ?? ''}`
                .toLowerCase()
                .includes(q)
    );
    const open = checks.find((check) => check.id === openId);

    const importChecks = async (content: unknown) => {
        const list = (content as { checks?: unknown })?.checks ?? content;
        const { data: imported } = await QualityResource.importChecks(
            environment.id,
            list
        );
        toast.success(
            imported.count
                ? `Added ${countOf(
                      imported.count,
                      'check'
                  )}. Run them to see what they find.`
                : 'Every check in that file is already here.'
        );
        forceFetch();
    };
    const runAll = async () => {
        setRunningAll(true);
        let failed = 0;
        for (const check of checks) {
            try {
                const { data: run } = await QualityResource.run(
                    environment.id,
                    check.id
                );
                failed += run.error ? 1 : 0;
            } catch {
                failed++;
            }
        }
        setRunningAll(false);
        if (failed) {
            toast.error(
                `${failed} of ${countOf(
                    checks.length,
                    'check'
                )} couldn't run. Open one to see why.`
            );
        } else {
            toast.success(`Ran ${countOf(checks.length, 'check')}.`);
        }
        forceFetch();
    };

    return (
        <div className="MetricPage single EditMap Quality">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">Dictionary</div>
                <div className="EditMap-title">
                    <h1>Data quality</h1>
                    {canEdit && (
                        <>
                            {checks.length > 0 && (
                                <Button
                                    icon="RefreshCw"
                                    title="Run all"
                                    onClick={runAll}
                                    isLoading={runningAll}
                                    disabled={runningAll}
                                />
                            )}
                            <Button
                                icon="Plus"
                                title="Add check"
                                onClick={() => setEditing(true)}
                            />
                            <ImportButton
                                title="Import"
                                onContent={importChecks}
                            />
                        </>
                    )}
                </div>
                <p className="EditMap-intro">
                    Each check looks for records with one kind of problem, and
                    says which metric it affects and which team owns the fix.
                    Checks run once a day
                    {canEdit ? ', and whenever you run them' : ''}. Open a check
                    to see the records it flagged
                    {canEdit ? ' and fix them' : ''}.
                </p>
                {checks.length > 0 && (
                    <div className="Quality-summary">
                        <Stat
                            value={
                                summary.passing === null
                                    ? '–'
                                    : formatShare(summary.passing)
                            }
                            label="of checked records pass"
                        />
                        <Stat
                            value={summary.flagged.toLocaleString()}
                            label="records flagged"
                        />
                        <Stat
                            value={`${summary.failing} of ${checks.length}`}
                            label={
                                checks.length === 1
                                    ? 'check found a problem'
                                    : 'checks found a problem'
                            }
                        />
                        <Stat
                            value={lastRun ? ago(lastRun) : 'Never'}
                            label={[
                                'last run',
                                summary.failed &&
                                    `${summary.failed} couldn't run`,
                                summary.notRun &&
                                    `${summary.notRun} not run yet`,
                            ]
                                .filter(Boolean)
                                .join(', ')}
                        />
                        <Stat
                            value={data.alerted_today.toLocaleString()}
                            label={
                                data.alerted_today === 1
                                    ? 'team told today'
                                    : 'teams told today'
                            }
                        />
                        <Stat
                            value={data.fixed_this_month.toLocaleString()}
                            label="fixed this month"
                        />
                    </div>
                )}
                <Tabs
                    items={TABS}
                    selectedTabKey={tab}
                    onSelect={setTab}
                    className="EditMap-tabs"
                />
                {tab === 'log' && (
                    <FixLog
                        environmentId={environment.id}
                        canEdit={canEdit}
                        onUndone={forceFetch}
                    />
                )}
                {tab === 'checks' && checks.length === 0 && (
                    <p className="DictionaryFaint Quality-empty">
                        There are no checks yet.
                        {canEdit
                            ? ' Add one, or import a list.'
                            : ' An admin adds them here.'}
                    </p>
                )}
                {tab === 'checks' && checks.length > 0 && (
                    <>
                        <section>
                            <h2>Health by metric</h2>
                            <div className="Quality-health">
                                {groups.map((group) => (
                                    <button
                                        key={group.name}
                                        className={clsx('Quality-area', {
                                            selected: metric === group.name,
                                            clean: group.flagged === 0,
                                        })}
                                        aria-pressed={metric === group.name}
                                        onClick={() =>
                                            setMetric(
                                                metric === group.name
                                                    ? null
                                                    : group.name
                                            )
                                        }
                                    >
                                        <span className="Quality-area-name">
                                            {group.name}
                                        </span>
                                        <span className="Quality-area-count">
                                            {group.flagged.toLocaleString()}{' '}
                                            flagged
                                        </span>
                                        <span className="DictionaryFaint">
                                            {group.failing} of{' '}
                                            {group.checks.length}{' '}
                                            {group.checks.length === 1
                                                ? 'check'
                                                : 'checks'}
                                            {group.passing !== null &&
                                                ` · ${formatShare(
                                                    group.passing
                                                )} pass`}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </section>
                        <div className="EditMap-filters">
                            {SEVERITIES.map((key) => (
                                <button
                                    key={key}
                                    className={clsx(
                                        'DictionaryPill',
                                        SEVERITY_COLOR[key],
                                        { faded: severity && severity !== key }
                                    )}
                                    aria-pressed={severity === key}
                                    onClick={() =>
                                        setSeverity(
                                            severity === key ? null : key
                                        )
                                    }
                                >
                                    {SEVERITY_LABELS[key]}{' '}
                                    {
                                        checks.filter((c) => c.severity === key)
                                            .length
                                    }
                                </button>
                            ))}
                            <SearchBar
                                value={query}
                                onSearch={setQuery}
                                placeholder="Search checks, metrics and teams"
                                transparent
                            />
                        </div>
                        <section>
                            {shown.length ? (
                                <div className="DictionaryTable">
                                    <table>
                                        <thead>
                                            <tr>
                                                <th>Check</th>
                                                <th>What it does</th>
                                                <th>Flagged</th>
                                                <th>Team</th>
                                                <th>Last run</th>
                                                <th aria-label="Open" />
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {shown.map((check) => (
                                                <tr key={check.id}>
                                                    <td>
                                                        {check.name}
                                                        {check.metric_name && (
                                                            <div className="DictionaryFaint">
                                                                {
                                                                    check.metric_name
                                                                }
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <span
                                                            className={`DictionaryPill ${
                                                                SEVERITY_COLOR[
                                                                    check
                                                                        .severity
                                                                ]
                                                            }`}
                                                        >
                                                            {
                                                                SEVERITY_LABELS[
                                                                    check
                                                                        .severity
                                                                ]
                                                            }
                                                        </span>
                                                    </td>
                                                    <td className="Quality-count">
                                                        {describeCount(check)}
                                                    </td>
                                                    <td>{check.owner_team}</td>
                                                    <td className="DictionaryFaint Quality-count">
                                                        {check.runs[0]
                                                            ? ago(
                                                                  check.runs[0]
                                                                      .run_at
                                                              )
                                                            : ''}
                                                    </td>
                                                    <td>
                                                        <Button
                                                            title="Open"
                                                            theme="text"
                                                            size="small"
                                                            onClick={() =>
                                                                setOpenId(
                                                                    check.id
                                                                )
                                                            }
                                                        />
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <p className="DictionaryFaint">
                                    Nothing matches.
                                </p>
                            )}
                        </section>
                    </>
                )}
            </div>
            {open && !editing && (
                <QualityCheckModal
                    environmentId={environment.id}
                    check={open}
                    canEdit={canEdit}
                    canSend={data.can_send}
                    onChanged={forceFetch}
                    onEdit={() => setEditing(open)}
                    onHide={() => setOpenId(null)}
                />
            )}
            {editing && (
                <QualityCheckForm
                    environmentId={environment.id}
                    check={editing === true ? undefined : editing}
                    onSaved={forceFetch}
                    onRemoved={() => {
                        setOpenId(null);
                        forceFetch();
                    }}
                    onHide={() => setEditing(null)}
                />
            )}
        </div>
    );
};
