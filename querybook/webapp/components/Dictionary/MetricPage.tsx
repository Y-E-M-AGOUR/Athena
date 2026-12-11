import React, { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import { UserName } from 'components/UserBadge/UserName';
import { describeChange, IMetric } from 'const/dictionary';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { useResource } from 'hooks/useResource';
import history from 'lib/router-history';
import { getQueryEngineId } from 'lib/utils';
import { fromNow, generateFormattedDate } from 'lib/utils/datetime';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { queryEngineSelector } from 'redux/queryEngine/selector';
import { IStoreState } from 'redux/store/types';
import { DictionaryResource } from 'resource/dictionary';
import { Button } from 'ui/Button/Button';
import { Icon } from 'ui/Icon/Icon';
import { Link } from 'ui/Link/Link';
import { Loading } from 'ui/Loading/Loading';

import { MeasureTable } from './MeasureTable';
import { MetricEditor } from './MetricEditor';
import { Prose, splitParagraphs } from './Prose';
import { StatusPill } from './StatusDot';
import { notifyMetricsChanged } from './useMetricList';

import './Dictionary.scss';

function useOpenNotebook(metricId: number) {
    const environment = useSelector(currentEnvironmentSelector);
    const queryEngines = useSelector(queryEngineSelector);
    const defaultEngineId = useSelector((state: IStoreState) =>
        getQueryEngineId(
            state.user.computedSettings['default_query_engine'],
            queryEngines.map(({ id }) => id)
        )
    );
    return useCallback(async () => {
        if (defaultEngineId == null) {
            toast.error(
                "This environment has no query engine, so the notebook can't be made."
            );
            return;
        }
        const { data } = await DictionaryResource.getNotebook(
            metricId,
            defaultEngineId
        );
        history.push(`/${environment.name}/datadoc/${data.data_doc_id}/`);
    }, [metricId, defaultEngineId, environment.name]);
}

const Caveats: React.FC<{ text: string }> = ({ text }) => {
    const [showAll, setShowAll] = useState(false);
    const paragraphs = splitParagraphs(text);
    return (
        <section>
            <h2>Caveats</h2>
            <Prose text={showAll ? text : paragraphs[0]} />
            {paragraphs.length > 1 && (
                <button
                    className="DictionaryMore"
                    onClick={() => setShowAll((value) => !value)}
                >
                    {showAll ? 'Show less' : 'Show all caveats'}
                </button>
            )}
        </section>
    );
};

const MetricAside: React.FC<{
    metric: IMetric;
    onOpenNotebook: () => void;
}> = ({ metric, onOpenNotebook }) => {
    const measured = metric.measures.filter((measure) => measure.sql_query);
    const totalRuns = measured.reduce((sum, m) => sum + (m.runs ?? 0), 0);
    const maxRuns = Math.max(1, ...measured.map((m) => m.runs ?? 0));
    const top = [...measured]
        .filter((m) => m.runs)
        .sort((a, b) => b.runs - a.runs)
        .slice(0, 5);

    return (
        <aside className="MetricPage-aside">
            <div className="DictionaryCard">
                <h3>Usage · last 30 days</h3>
                <p>Runs of this metric's notebook cells.</p>
                <div className="DictionaryCard-big">{totalRuns}</div>
                <div className="DictionaryFaint">
                    {metric.data_doc_id
                        ? `runs across ${top.length} of ${measured.length} measures`
                        : 'Runs are counted once the notebook exists.'}
                </div>
                {top.length > 0 && (
                    <ul className="DictionaryRank">
                        {top.map((measure) => (
                            <li key={measure.id}>
                                <span>{measure.label}</span>
                                <span>{measure.runs}</span>
                                <span className="DictionaryBar">
                                    <i
                                        style={{
                                            width: `${
                                                (measure.runs / maxRuns) * 100
                                            }%`,
                                        }}
                                    />
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            <div className="DictionaryCard">
                <h3>
                    <Icon name="File" size={15} />
                    Notebook
                </h3>
                <p>
                    One query cell per measure. Saving this metric updates it.
                </p>
                <button className="DictionaryLinkRow" onClick={onOpenNotebook}>
                    <span>
                        {metric.name}
                        <small>
                            {metric.data_doc_id
                                ? 'Open the notebook'
                                : 'Made the first time you open it'}
                        </small>
                    </span>
                    <Icon name="ChevronRight" size={15} />
                </button>
            </div>
            <div className="DictionaryCard">
                <h3>
                    <Icon name="History" size={15} />
                    Change log
                </h3>
                {metric.changes.length ? (
                    <ul className="DictionaryLog">
                        {metric.changes.map((change) => (
                            <li key={change.id}>
                                {describeChange(change)}
                                <span>
                                    {change.uid ? (
                                        <UserName uid={change.uid} />
                                    ) : (
                                        'Someone'
                                    )}
                                    <span>· {fromNow(change.created_at)}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>
                        No edits in Athena yet. Every save records who changed
                        what, with the old and new values.
                    </p>
                )}
            </div>
        </aside>
    );
};

const MetricView: React.FC<{
    metric: IMetric;
    envName: string;
    onEdit: () => void;
}> = ({ metric, envName, onEdit }) => {
    const openNotebook = useOpenNotebook(metric.id);

    return (
        <div className="MetricPage">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">
                    Metrics <Icon name="ChevronRight" size={14} />
                    {metric.area || 'Uncategorized'}
                </div>
                <div className="MetricPage-title">
                    <div>
                        <h1>{metric.name}</h1>
                        <div className="MetricPage-pills">
                            <StatusPill status={metric.status} />
                            {metric.is_north_star && (
                                <span className="DictionaryPill neutral">
                                    <Icon name="Star" size={13} />
                                    North star
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="MetricPage-actions">
                        <Button
                            icon="File"
                            title="Open notebook"
                            onClick={openNotebook}
                        />
                        <Button
                            icon="Edit"
                            title="Edit"
                            color="accent"
                            onClick={onEdit}
                        />
                    </div>
                </div>
                <div className="MetricPage-meta">
                    <div>
                        <label>Owner</label>
                        <span>
                            {metric.owner || (
                                <span className="DictionaryFaint">
                                    Unassigned
                                </span>
                            )}
                        </span>
                    </div>
                    <div>
                        <label>Team</label>
                        <span>{metric.team || '—'}</span>
                    </div>
                    <div>
                        <label>Measures</label>
                        <span>{metric.measures.length}</span>
                    </div>
                    <div>
                        <label>Last edited</label>
                        <span>{generateFormattedDate(metric.updated_at)}</span>
                    </div>
                </div>
                <section>
                    <h2>Definition</h2>
                    {metric.definition ? (
                        <Prose text={metric.definition} />
                    ) : (
                        <p className="DictionaryFaint">No definition yet.</p>
                    )}
                </section>
                {metric.population && (
                    <section>
                        <h2>Population</h2>
                        <Prose text={metric.population} />
                    </section>
                )}
                {metric.columns.length > 0 && (
                    <section>
                        <h2>Columns used</h2>
                        <div className="DictionaryChips">
                            {metric.columns.map((column) => (
                                <Link
                                    key={column.id}
                                    className="DictionaryChip mono"
                                    to={`/${envName}/dictionary/table/${encodeURIComponent(
                                        column.table_name
                                    )}/`}
                                    title={column.note ?? undefined}
                                >
                                    {column.column_name
                                        ? `${column.table_name}.${column.column_name}`
                                        : column.table_name}
                                    {column.role && <em>{column.role}</em>}
                                </Link>
                            ))}
                        </div>
                    </section>
                )}
                {metric.caveats && <Caveats text={metric.caveats} />}
                <section>
                    <h2>
                        Measures{' '}
                        <span className="DictionaryCount">
                            {metric.measures.length}
                        </span>
                    </h2>
                    <MeasureTable
                        measures={metric.measures}
                        onEdit={onEdit}
                        onOpenNotebook={openNotebook}
                    />
                </section>
            </div>
            <MetricAside metric={metric} onOpenNotebook={openNotebook} />
        </div>
    );
};

export const MetricPage: React.FC<{ metricId: number }> = ({ metricId }) => {
    const environment = useSelector(currentEnvironmentSelector);
    const getMetric = useCallback(
        () => DictionaryResource.getMetric(metricId),
        [metricId]
    );
    const {
        data: metric,
        isLoading,
        isError,
        forceFetch,
    } = useResource(getMetric);
    const [editing, setEditing] = useState(false);
    useBrowserTitle(metric?.name ?? 'Metrics');

    React.useEffect(() => setEditing(false), [metricId]);

    const save = useCallback(
        async (...args: Parameters<typeof DictionaryResource.updateMetric>) => {
            await DictionaryResource.updateMetric(...args);
            await forceFetch();
            notifyMetricsChanged();
            setEditing(false);
            toast.success(
                'Saved. The notebook is updated and the change is logged.'
            );
        },
        [forceFetch]
    );

    if (isError) {
        return (
            <div className="MetricPage-empty">
                <h1>Metric not found</h1>
                <p>It may have been removed. Pick another from the list.</p>
            </div>
        );
    }
    if (isLoading && !metric) {
        return <Loading fullHeight />;
    }

    return editing ? (
        <MetricEditor
            metric={metric}
            onCancel={() => setEditing(false)}
            onSave={save}
        />
    ) : (
        <MetricView
            metric={metric}
            envName={environment.name}
            onEdit={() => setEditing(true)}
        />
    );
};
