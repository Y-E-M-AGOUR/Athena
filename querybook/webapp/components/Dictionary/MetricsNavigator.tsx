import clsx from 'clsx';
import React, { useCallback, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { useRouteMatch } from 'react-router-dom';

import {
    DictionaryKind,
    IMetricSummary,
    ISegment,
    SEGMENT_STATUS_LABELS,
} from 'const/dictionary';
import history from 'lib/router-history';
import { formatError } from 'lib/utils/error';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { DictionaryResource } from 'resource/dictionary';
import { IconButton } from 'ui/Button/IconButton';
import { Icon } from 'ui/Icon/Icon';
import { Link } from 'ui/Link/Link';
import { Loading } from 'ui/Loading/Loading';
import { SearchBar } from 'ui/SearchBar/SearchBar';
import { Tabs } from 'ui/Tabs/Tabs';

import { EntryModal } from './EntryModal';
import { StatusDot } from './StatusDot';
import {
    useCanEdit,
    useDictionary,
    useDictionaryResource,
} from './useDictionary';

import './Dictionary.scss';

const TABS = ['Metrics', 'Segments', 'Fields'] as const;
type Tab = typeof TABS[number];

const NEW_ENTRY: Record<Tab, { kind: DictionaryKind; label: string }> = {
    Metrics: { kind: 'metric', label: 'New metric' },
    Segments: { kind: 'segment', label: 'New segment' },
    Fields: { kind: 'field', label: 'New column note' },
};

const SEGMENT_DOT = {
    ready: 'confirmed',
    partial: 'draft',
    missing: 'blocked',
} as const;

function matches(text: string, query: string) {
    return text.toLowerCase().includes(query.toLowerCase());
}

const LoadError: React.FC<{ error: any }> = ({ error }) => (
    <div className="empty-section-message">{formatError(error)}</div>
);

const MetricList: React.FC<{
    envName: string;
    metrics: IMetricSummary[];
    query: string;
    selectedId: number;
}> = ({ envName, metrics, query, selectedId }) => {
    const [showHidden, setShowHidden] = useState(false);
    const hiddenCount = metrics.filter((metric) => metric.hidden).length;
    const byArea = useMemo(() => {
        const groups = new Map<string, IMetricSummary[]>();
        metrics
            .filter(
                (metric) =>
                    (showHidden || !metric.hidden) &&
                    matches(metric.name, query)
            )
            .forEach((metric) => {
                const area = metric.area || 'Uncategorized';
                groups.set(area, [...(groups.get(area) ?? []), metric]);
            });
        return [...groups.entries()];
    }, [metrics, query, showHidden]);

    return (
        <>
            {!byArea.length && (
                <div className="empty-section-message">
                    {query ? 'No matching metrics' : 'No metrics yet'}
                </div>
            )}
            {byArea.map(([area, areaMetrics]) => (
                <div key={area}>
                    <div className="DictionaryNav-group">{area}</div>
                    {areaMetrics.map((metric) => (
                        <Link
                            key={metric.id}
                            to={`/${envName}/metric/${metric.id}/`}
                            className={clsx('DictionaryNav-item', {
                                selected: metric.id === selectedId,
                                faint: metric.hidden,
                            })}
                        >
                            <StatusDot status={metric.status} />
                            <span className="DictionaryNav-name">
                                {metric.name}
                            </span>
                            {metric.is_north_star && (
                                <span
                                    className="DictionaryNav-star"
                                    aria-label="North star"
                                    data-balloon-pos="left"
                                >
                                    <Icon name="Star" size={14} />
                                </span>
                            )}
                        </Link>
                    ))}
                </div>
            ))}
            {hiddenCount > 0 && (
                <button
                    className="DictionaryMore"
                    onClick={() => setShowHidden((value) => !value)}
                >
                    {showHidden
                        ? 'Leave out hidden metrics'
                        : `Show ${hiddenCount} hidden`}
                </button>
            )}
        </>
    );
};

const SegmentList: React.FC<{
    environmentId: number;
    query: string;
    canSave: boolean;
}> = ({ environmentId, query, canSave }) => {
    const [opened, setOpened] = useState<ISegment>(null);
    const getSegments = useCallback(
        () => DictionaryResource.getSegments(environmentId),
        [environmentId]
    );
    const { data, error } = useDictionaryResource(getSegments);
    if (!data) {
        return error ? <LoadError error={error} /> : <Loading />;
    }
    const segments = data.filter((segment) => matches(segment.name, query));
    return (
        <>
            <div className="DictionaryNav-group">
                <span>Segments</span>
                <span>{segments.length}</span>
            </div>
            {segments.map((segment) => (
                <button
                    key={segment.id}
                    className="DictionaryNav-item"
                    title={segment.description ?? undefined}
                    onClick={() => setOpened(segment)}
                >
                    <StatusDot
                        status={SEGMENT_DOT[segment.status]}
                        label={SEGMENT_STATUS_LABELS[segment.status]}
                    />
                    <span className="DictionaryNav-name">{segment.name}</span>
                </button>
            ))}
            {opened && (
                <EntryModal
                    environmentId={environmentId}
                    kind="segment"
                    entry={opened}
                    canSave={canSave}
                    onHide={() => setOpened(null)}
                />
            )}
        </>
    );
};

const FieldTableList: React.FC<{
    environmentId: number;
    envName: string;
    query: string;
}> = ({ environmentId, envName, query }) => {
    const getFieldTables = useCallback(
        () => DictionaryResource.getFieldTables(environmentId),
        [environmentId]
    );
    const { data, error } = useDictionaryResource(getFieldTables);
    if (!data) {
        return error ? <LoadError error={error} /> : <Loading />;
    }
    return (
        <>
            <div className="DictionaryNav-group">Tables with column notes</div>
            {data
                .filter((table) => matches(table.table_name, query))
                .map((table) => (
                    <Link
                        key={table.table_name}
                        to={`/${envName}/dictionary/table/${encodeURIComponent(
                            table.table_name
                        )}/`}
                        className="DictionaryNav-item"
                    >
                        <Icon name="Sheet" size={14} />
                        <span className="DictionaryNav-name">
                            {table.table_name}
                        </span>
                        <span className="DictionaryNav-meta">
                            {table.count}
                        </span>
                    </Link>
                ))}
        </>
    );
};

export const MetricsNavigator: React.FC = () => {
    const environment = useSelector(currentEnvironmentSelector);
    const [tab, setTab] = useState<Tab>('Metrics');
    const [query, setQuery] = useState('');
    const [adding, setAdding] = useState(false);
    const { data: dictionary, error } = useDictionary(environment.id);
    const canEdit = useCanEdit();
    const match = useRouteMatch<{ id: string }>('/:env/metric/:id/');
    const selectedId = match ? Number(match.params.id) : null;
    const page = useRouteMatch<{ page: string }>('/:env/dictionary/:page/')
        ?.params.page;

    const selectTab = useCallback((key: string) => {
        setTab(key as Tab);
        setQuery('');
    }, []);

    let list: React.ReactNode;
    if (!dictionary) {
        list = error ? <LoadError error={error} /> : <Loading />;
    } else if (!dictionary.configured) {
        list = (
            <div className="empty-section-message">
                This environment has no dictionary yet. An admin can set its
                location on a query engine.
            </div>
        );
    } else if (tab === 'Segments') {
        list = (
            <SegmentList
                environmentId={environment.id}
                query={query}
                canSave={dictionary.can_save}
            />
        );
    } else if (tab === 'Fields') {
        list = (
            <FieldTableList
                environmentId={environment.id}
                envName={environment.name}
                query={query}
            />
        );
    } else {
        list = (
            <MetricList
                envName={environment.name}
                metrics={dictionary.metrics}
                query={query}
                selectedId={selectedId}
            />
        );
    }

    return (
        <div className="MetricsNavigator SidebarNavigator">
            <div className="list-header flex-row">
                <SearchBar
                    value={query}
                    onSearch={setQuery}
                    placeholder={`Search ${tab.toLowerCase()}`}
                    transparent
                />
                {canEdit && dictionary?.configured && (
                    <IconButton
                        icon="Plus"
                        tooltip={NEW_ENTRY[tab].label}
                        tooltipPos="left"
                        onClick={() => setAdding(true)}
                    />
                )}
            </div>
            <Tabs
                items={TABS}
                selectedTabKey={tab}
                onSelect={selectTab}
                wide
                className="list-header"
            />
            <div className="list-content">{list}</div>
            {dictionary?.configured && (
                <nav className="DictionaryNav-pages">
                    <Link
                        to={`/${environment.name}/dictionary/certification/`}
                        className={clsx('DictionaryNav-item', {
                            selected: page === 'certification',
                        })}
                    >
                        <Icon name="CheckCircle" size={14} />
                        <span className="DictionaryNav-name">
                            Certification
                        </span>
                    </Link>
                    <Link
                        to={`/${environment.name}/dictionary/quality/`}
                        className={clsx('DictionaryNav-item', {
                            selected: page === 'quality',
                        })}
                    >
                        <Icon name="Activity" size={14} />
                        <span className="DictionaryNav-name">Data quality</span>
                    </Link>
                    <Link
                        to={`/${environment.name}/dictionary/who_can_edit/`}
                        className={clsx('DictionaryNav-item', {
                            selected: page === 'who_can_edit',
                        })}
                    >
                        <Icon name="Users" size={14} />
                        <span className="DictionaryNav-name">Who can edit</span>
                    </Link>
                </nav>
            )}
            {adding && (
                <EntryModal
                    environmentId={environment.id}
                    kind={NEW_ENTRY[tab].kind}
                    canSave={dictionary.can_save}
                    onHide={() => setAdding(false)}
                    onCreated={(id) => {
                        if (tab === 'Metrics') {
                            history.push(`/${environment.name}/metric/${id}/`);
                        }
                    }}
                />
            )}
        </div>
    );
};
