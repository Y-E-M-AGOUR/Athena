import clsx from 'clsx';
import React, { useCallback, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { useRouteMatch } from 'react-router-dom';

import { IMetricSummary } from 'const/dictionary';
import { useResource } from 'hooks/useResource';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { DictionaryResource } from 'resource/dictionary';
import { Icon } from 'ui/Icon/Icon';
import { Link } from 'ui/Link/Link';
import { Loading } from 'ui/Loading/Loading';
import { SearchBar } from 'ui/SearchBar/SearchBar';
import { Tabs } from 'ui/Tabs/Tabs';

import { StatusDot } from './StatusDot';
import { useMetricList } from './useMetricList';

import './Dictionary.scss';

const TABS = ['Metrics', 'Segments', 'Fields'] as const;
type Tab = typeof TABS[number];

const SEGMENT_STATUS = { ready: 'confirmed', partial: 'draft' } as const;

function matches(text: string, query: string) {
    return text.toLowerCase().includes(query.toLowerCase());
}

const MetricList: React.FC<{
    envName: string;
    metrics: IMetricSummary[];
    query: string;
    selectedId: number;
}> = ({ envName, metrics, query, selectedId }) => {
    const byArea = useMemo(() => {
        const groups = new Map<string, IMetricSummary[]>();
        metrics
            .filter((metric) => matches(metric.name, query))
            .forEach((metric) => {
                const area = metric.area || 'Uncategorized';
                groups.set(area, [...(groups.get(area) ?? []), metric]);
            });
        return [...groups.entries()];
    }, [metrics, query]);

    if (!byArea.length) {
        return (
            <div className="empty-section-message">
                {query ? 'No matching metrics' : 'No metrics yet'}
            </div>
        );
    }

    return (
        <>
            {byArea.map(([area, areaMetrics]) => (
                <div key={area}>
                    <div className="DictionaryNav-group">{area}</div>
                    {areaMetrics.map((metric) => (
                        <Link
                            key={metric.id}
                            to={`/${envName}/metric/${metric.id}/`}
                            className={clsx('DictionaryNav-item', {
                                selected: metric.id === selectedId,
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
        </>
    );
};

const SegmentList: React.FC<{ environmentId: number; query: string }> = ({
    environmentId,
    query,
}) => {
    const getSegments = useCallback(
        () => DictionaryResource.getSegments(environmentId),
        [environmentId]
    );
    const { data, isLoading } = useResource(getSegments);
    if (isLoading) {
        return <Loading />;
    }
    const segments = (data ?? []).filter((segment) =>
        matches(segment.name, query)
    );
    return (
        <>
            <div className="DictionaryNav-group">
                <span>Segments</span>
                <span>{segments.length}</span>
            </div>
            {segments.map((segment) => (
                <div
                    key={segment.id}
                    className="DictionaryNav-item static"
                    title={segment.description ?? undefined}
                >
                    <StatusDot
                        status={SEGMENT_STATUS[segment.status] ?? 'blocked'}
                        label={segment.status}
                    />
                    <span className="DictionaryNav-name">{segment.name}</span>
                </div>
            ))}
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
    const { data, isLoading } = useResource(getFieldTables);
    if (isLoading) {
        return <Loading />;
    }
    return (
        <>
            <div className="DictionaryNav-group">Tables with column notes</div>
            {(data ?? [])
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
    const { metrics, isLoading } = useMetricList(environment.id);
    const match = useRouteMatch<{ id: string }>('/:env/metric/:id/');
    const selectedId = match ? Number(match.params.id) : null;

    const selectTab = useCallback((key: string) => {
        setTab(key as Tab);
        setQuery('');
    }, []);

    let list: React.ReactNode;
    if (tab === 'Segments') {
        list = <SegmentList environmentId={environment.id} query={query} />;
    } else if (tab === 'Fields') {
        list = (
            <FieldTableList
                environmentId={environment.id}
                envName={environment.name}
                query={query}
            />
        );
    } else if (isLoading && !metrics.length) {
        list = <Loading />;
    } else {
        list = (
            <MetricList
                envName={environment.name}
                metrics={metrics}
                query={query}
                selectedId={selectedId}
            />
        );
    }

    return (
        <div className="MetricsNavigator SidebarNavigator">
            <div className="list-header">
                <SearchBar
                    value={query}
                    onSearch={setQuery}
                    placeholder={`Search ${tab.toLowerCase()}`}
                    transparent
                />
            </div>
            <Tabs
                items={TABS}
                selectedTabKey={tab}
                onSelect={selectTab}
                wide
                className="list-header"
            />
            <div className="list-content">{list}</div>
        </div>
    );
};
