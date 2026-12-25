import React, { useCallback, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import { CertificationModal } from 'components/Certification/CertificationModal';
import { useCertifications } from 'components/Certification/useCertifications';
import { MetricQuality } from 'components/Quality/MetricQuality';
import {
    ago,
    countOf,
    describeChange,
    IMeasure,
    IMetric,
    IMetricFields,
} from 'const/dictionary';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import history from 'lib/router-history';
import { getQueryEngineId } from 'lib/utils';
import { generateFormattedDate } from 'lib/utils/datetime';
import { formatError } from 'lib/utils/error';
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
import { confirmRemove } from './removeEntry';
import { StatusPill } from './StatusDot';
import {
    notifyDictionaryChanged,
    useCanEdit,
    useDictionaryResource,
} from './useDictionary';

function useOpenNotebook(metricId: number) {
    const environment = useSelector(currentEnvironmentSelector);
    const queryEngines = useSelector(queryEngineSelector);
    const defaultEngineId = useSelector((state: IStoreState) =>
        getQueryEngineId(
            state.user.computedSettings['default_query_engine'],
            queryEngines.map(({ id }) => id)
        )
    );
    // A second click while the first is still working would make two
    const opening = useRef(false);
    return useCallback(async () => {
        if (defaultEngineId == null) {
            toast.error(
                "This environment has no query engine, so the notebook can't be made."
            );
            return;
        }
        if (opening.current) {
            return;
        }
        opening.current = true;
        try {
            const { data } = await DictionaryResource.getNotebook(
                environment.id,
                metricId,
                defaultEngineId
            );
            history.push(`/${environment.name}/datadoc/${data.data_doc_id}/`);
        } catch {
            // The reason is already on screen
        } finally {
            opening.current = false;
        }
    }, [metricId, defaultEngineId, environment.id, environment.name]);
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

const MAX_CHANGES_SHOWN = 4;

const ChangeLog: React.FC<{ metricId: number }> = ({ metricId }) => {
    const environment = useSelector(currentEnvironmentSelector);
    const getChanges = useCallback(
        () => DictionaryResource.getMetricChanges(environment.id, metricId),
        [environment.id, metricId]
    );
    const {
        data: changes,
        isLoading,
        error,
    } = useDictionaryResource(getChanges);

    if (isLoading && !changes) {
        return <Loading />;
    }
    if (error) {
        return <p>{formatError(error)}</p>;
    }
    if (!changes) {
        return (
            <p>
                Athena can't read the change log. Its database login needs
                access to it.
            </p>
        );
    }
    if (!changes.length) {
        return <p>No edits yet. Every save records who changed what.</p>;
    }
    return (
        <ul className="DictionaryLog">
            {changes.map((entry) => {
                const more = entry.changes.length - MAX_CHANGES_SHOWN;
                return (
                    <li key={entry.id}>
                        {entry.changes
                            .slice(0, MAX_CHANGES_SHOWN)
                            .map((change, index) => (
                                <div key={index}>
                                    {describeChange(change, entry.status)}
                                </div>
                            ))}
                        {more > 0 && <div>and {more} more</div>}
                        <span>
                            {entry.changed_by || 'Someone'} ·{' '}
                            {ago(entry.created_at)}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
};

const MetricAside: React.FC<{
    metric: IMetric;
    onOpenNotebook: () => void;
}> = ({ metric, onOpenNotebook }) => {
    const measured = metric.measures.filter(
        (measure) => measure.sql_query && !measure.hidden
    );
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
                        ? `${totalRuns === 1 ? 'run' : 'runs'} across ${
                              top.length
                          } of ${countOf(measured.length, 'measure')}`
                        : 'Runs are counted once the notebook exists.'}
                </div>
                {top.length > 0 && (
                    <ul className="DictionaryRank">
                        {top.map((measure) => (
                            <li key={measure.key}>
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
                <p>One query cell per measure, kept in step with the metric.</p>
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
                <ChangeLog metricId={metric.id} />
            </div>
        </aside>
    );
};

const MetricView: React.FC<{
    metric: IMetric;
    envName: string;
    // Left out for people who can't edit
    onEdit?: () => void;
}> = ({ metric, envName, onEdit }) => {
    const openNotebook = useOpenNotebook(metric.id);
    const environment = useSelector(currentEnvironmentSelector);
    const { data: certified } = useCertifications(environment.id, metric.id);
    const certifications = useMemo(
        () =>
            new Map(
                (certified?.metrics[0]?.measures ?? []).map((measure) => [
                    measure.key,
                    measure,
                ])
            ),
        [certified]
    );
    const [certificationKey, setCertificationKey] = useState<string>(null);
    const [showHidden, setShowHidden] = useState(false);
    const visible = metric.measures.filter((measure) => !measure.hidden);
    const hiddenCount = metric.measures.length - visible.length;

    return (
        <div className="MetricPage">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">
                    Metrics <Icon name="ChevronRight" size={14} />
                    {metric.area || 'Uncategorized'}
                    {metric.subdomain && (
                        <>
                            <Icon name="ChevronRight" size={14} />
                            {metric.subdomain}
                        </>
                    )}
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
                            {metric.hidden && (
                                <span className="DictionaryPill neutral">
                                    Hidden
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
                        {onEdit && (
                            <Button
                                icon="Edit"
                                title="Edit"
                                color="accent"
                                onClick={onEdit}
                            />
                        )}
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
                        <span>{visible.length}</span>
                    </div>
                    <div>
                        <label>Data quality</label>
                        <MetricQuality
                            environmentId={environment.id}
                            envName={envName}
                            metricName={metric.name}
                        />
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
                                    key={`${column.table_name}.${column.column_name}`}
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
                            {visible.length}
                        </span>
                    </h2>
                    <MeasureTable
                        measures={showHidden ? metric.measures : visible}
                        onEdit={onEdit}
                        onOpenNotebook={openNotebook}
                        certifications={certifications}
                        onOpenCertification={setCertificationKey}
                    />
                    {hiddenCount > 0 && (
                        <button
                            className="DictionaryMore"
                            onClick={() => setShowHidden((value) => !value)}
                        >
                            {showHidden
                                ? 'Leave out hidden measures'
                                : `Show ${hiddenCount} hidden`}
                        </button>
                    )}
                </section>
            </div>
            <MetricAside metric={metric} onOpenNotebook={openNotebook} />
            {certifications.has(certificationKey) && (
                <CertificationModal
                    environmentId={environment.id}
                    metric={metric}
                    measure={certifications.get(certificationKey)}
                    onHide={() => setCertificationKey(null)}
                />
            )}
        </div>
    );
};

export const MetricPage: React.FC<{ metricId: number }> = ({ metricId }) => {
    const environment = useSelector(currentEnvironmentSelector);
    const canEdit = useCanEdit();
    const getMetric = useCallback(
        () => DictionaryResource.getMetric(environment.id, metricId),
        [environment.id, metricId]
    );
    const { data: metric, error } = useDictionaryResource(getMetric);
    // The version being edited. A refetch meanwhile must not replace it, or
    // saving could overwrite someone else's newer edit.
    const [editing, setEditing] = useState<IMetric>(null);
    useBrowserTitle(metric?.name ?? 'Metrics');

    const save = async (
        fields: Partial<IMetricFields>,
        measures: IMeasure[]
    ) => {
        await DictionaryResource.update(
            environment.id,
            'metric',
            editing,
            fields,
            measures
        );
        notifyDictionaryChanged();
        setEditing(null);
        toast.success('Saved to the dictionary.');
    };

    const remove = () =>
        confirmRemove({
            environmentId: environment.id,
            kind: 'metric',
            entry: editing,
            name: editing.name,
            message:
                'This removes the metric and its measures from the dictionary. Its notebook stays. To keep the metric but take it off the list, hide it instead.',
            onRemoved: () => history.push(`/${environment.name}/`),
        });

    if (editing) {
        return (
            <MetricEditor
                metric={editing}
                onCancel={() => setEditing(null)}
                onRemove={remove}
                onSave={save}
            />
        );
    }
    if (metric) {
        return (
            <MetricView
                metric={metric}
                envName={environment.name}
                onEdit={canEdit ? () => setEditing(metric) : undefined}
            />
        );
    }
    if (error) {
        const isMissing = error.response?.status === 404;
        return (
            <div className="MetricPage-empty">
                <h1>
                    {isMissing
                        ? 'Metric not found'
                        : "Couldn't load the metric"}
                </h1>
                <p>
                    {isMissing
                        ? 'It may have been removed. Pick another from the list.'
                        : formatError(error)}
                </p>
            </div>
        );
    }
    return <Loading fullHeight />;
};
