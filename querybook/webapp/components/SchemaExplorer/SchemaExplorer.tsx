import clsx from 'clsx';
import React from 'react';
import { useSelector } from 'react-redux';

import { IQueryMetastore } from 'const/metastore';
import {
    cardColumns,
    coreLanes,
    fullCardHeight,
    ICoreMetric,
    IGraphTable,
    indexGraph,
    layoutCore,
    layoutEverything,
    linkingTables,
    searchTables,
    SYSTEM_SCHEMAS,
} from 'const/schemaGraph';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { useEvent } from 'hooks/useEvent';
import { useResource } from 'hooks/useResource';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { queryEngineSelector } from 'redux/queryEngine/selector';
import { SchemaGraphResource } from 'resource/schemaGraph';
import { Loading } from 'ui/Loading/Loading';
import { Message } from 'ui/Message/Message';

import { JoinBar } from './JoinBar';
import { SchemaCanvas } from './SchemaCanvas';
import { schemaColor } from './schemaColor';
import { SchemaSidebar } from './SchemaSidebar';
import { TableDrawer } from './TableDrawer';

type View = 'core' | 'everything';

interface IProps {
    metastore: IQueryMetastore;
    metastores: IQueryMetastore[];
    envName: string;
}

const NO_METRICS: ICoreMetric[] = [];

export const SchemaExplorer: React.FC<IProps> = ({
    metastore,
    metastores,
    envName,
}) => {
    useBrowserTitle('Schema Explorer');
    const environment = useSelector(currentEnvironmentSelector);
    const engines = useSelector(queryEngineSelector);
    const engineId = engines.find((e) => e.metastore_id === metastore.id)?.id;

    const graphResource = useResource(
        React.useCallback(
            () => SchemaGraphResource.getGraph(metastore.id),
            [metastore.id]
        )
    );
    // The core view is optional: if it fails, Everything still works.
    const coreResource = useResource(
        React.useCallback(
            () => SchemaGraphResource.getCore(metastore.id, environment.id),
            [metastore.id, environment.id]
        )
    );
    const graph = graphResource.data;
    const index = React.useMemo(() => graph && indexGraph(graph), [graph]);
    const schemas = React.useMemo(
        () => [...new Set(graph?.tables.map((t) => t.schema))].sort(),
        [graph]
    );
    const metricsByTable = React.useMemo(
        () =>
            new Map(
                (coreResource.data?.tables ?? [])
                    .filter((t) => index?.tables.has(t.table_id))
                    .map((t) => [t.table_id, t.metrics])
            ),
        [coreResource.data, index]
    );
    const metricCounts = React.useMemo(
        () =>
            new Map(
                [...metricsByTable].map(([id, metrics]) => [id, metrics.length])
            ),
        [metricsByTable]
    );
    const linkingIds = React.useMemo(
        () =>
            index ? linkingTables(new Set(metricsByTable.keys()), index) : [],
        [metricsByTable, index]
    );
    const linkingSet = React.useMemo(() => new Set(linkingIds), [linkingIds]);

    // The database's own catalog schemas start hidden
    const [hiddenSchemas, setHiddenSchemas] = React.useState<Set<string>>(
        () => new Set(SYSTEM_SCHEMAS)
    );
    const [chosenView, setView] = React.useState<View>(null);
    const view: View =
        chosenView ?? (metricsByTable.size ? 'core' : 'everything');
    const [selectedId, setSelectedId] = React.useState<number>(null);
    // Shift-clicked tables for the join query, in the order picked
    const [pickedIds, setPickedIds] = React.useState<number[]>([]);
    const [focus, setFocus] = React.useState({ id: null as number, n: 0 });
    const [query, setQuery] = React.useState('');
    const [showAllEdges, setShowAllEdges] = React.useState(false);
    const [showInferred, setShowInferred] = React.useState(true);
    const [showLinking, setShowLinking] = React.useState(false);

    const isShown = React.useCallback(
        (t: IGraphTable) => !hiddenSchemas.has(t.schema),
        [hiddenSchemas]
    );
    const { layout, cards } = React.useMemo(() => {
        if (!index) {
            return { layout: null, cards: undefined };
        }
        if (view === 'everything') {
            return {
                layout: layoutEverything(graph.tables.filter(isShown)),
                cards: undefined,
            };
        }
        const shownMetrics = new Map(
            [...metricsByTable].filter(([id]) => isShown(index.tables.get(id)))
        );
        const shownLinking = showLinking
            ? linkingIds.filter((id) => isShown(index.tables.get(id)))
            : [];
        const lanes = coreLanes(shownMetrics, shownLinking, index);
        const coreCards = new Map(
            lanes
                .flatMap((lane) => lane.tableIds)
                .map((id) => [id, cardColumns(index.tables.get(id), index)])
        );
        const heights = new Map(
            [...coreCards].map(([id, card]) => [
                id,
                fullCardHeight(card.columns.length, card.more),
            ])
        );
        return { layout: layoutCore(lanes, heights), cards: coreCards };
    }, [index, graph, view, isShown, metricsByTable, linkingIds, showLinking]);

    const pickedSet = React.useMemo(() => new Set(pickedIds), [pickedIds]);
    const onMap = React.useMemo(
        () => new Set(layout?.tables.map((p) => p.id)),
        [layout]
    );
    const hits = React.useMemo(
        () => searchTables(graph?.tables ?? [], query),
        [graph, query]
    );
    const matches = React.useMemo(
        () =>
            new Set(hits.map((h) => h.table.id).filter((id) => onMap.has(id))),
        [hits, onMap]
    );

    const focusTable = (id: number) => {
        const table = index?.tables.get(id);
        if (!table) {
            return;
        }
        if (!onMap.has(id)) {
            // Not on the core map: show it in Everything instead
            if (view === 'core' && !metricsByTable.has(id)) {
                setView('everything');
            }
            setHiddenSchemas((hidden) => {
                const next = new Set(hidden);
                next.delete(table.schema);
                return next;
            });
        }
        setSelectedId(id);
        setFocus(({ n }) => ({ id, n: n + 1 }));
    };

    useEvent(
        'keydown',
        React.useCallback((event: KeyboardEvent) => {
            const target = event.target as HTMLElement;
            if (
                event.key === 'Escape' &&
                !/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
            ) {
                setSelectedId(null);
                setPickedIds([]);
            }
        }, [])
    );

    const onCanvasSelect = (id: number | null, extend: boolean) => {
        if (!extend) {
            setSelectedId(id);
            return;
        }
        // Shift-click: the open table counts as the first pick
        setPickedIds((picked) => {
            const start =
                picked.length || selectedId == null || selectedId === id
                    ? picked
                    : [selectedId];
            return start.includes(id)
                ? start.filter((p) => p !== id)
                : [...start, id];
        });
    };

    if (graphResource.isLoading || coreResource.isLoading) {
        return <Loading fullHeight />;
    }
    if (graphResource.isError || !graph) {
        return (
            <div className="SchemaExplorer-empty">
                <Message
                    type="error"
                    title="Couldn't load this schema"
                    message="Try again, or ask an admin to check the metastore."
                />
            </div>
        );
    }

    const links = graph.relationships.filter(
        (r) => onMap.has(r.from_table_id) && onMap.has(r.to_table_id)
    );
    const metricTotal = new Set(
        [...metricsByTable.values()].flat().map((m) => m.id)
    ).size;
    const stats: Array<[number, string]> = [
        [onMap.size, 'Tables'],
        [links.filter((r) => r.kind === 'fk').length, 'Declared links'],
        [links.filter((r) => r.kind === 'inferred').length, 'Inferred links'],
        ...(metricTotal ? [[metricTotal, 'Metrics'] as [number, string]] : []),
    ];
    const toggles: Array<[string, boolean, (on: boolean) => void]> =
        view === 'core'
            ? [
                  [
                      `Show ${linkingIds.length} linking table${
                          linkingIds.length === 1 ? '' : 's'
                      }`,
                      showLinking,
                      setShowLinking,
                  ],
                  ['Include inferred links', showInferred, setShowInferred],
              ]
            : [
                  ['Show all relationships', showAllEdges, setShowAllEdges],
                  ['Include inferred links', showInferred, setShowInferred],
              ];
    const selected = selectedId != null ? index.tables.get(selectedId) : null;

    let stage: React.ReactNode;
    if (!graph.tables.length) {
        stage = (
            <Message
                type="info"
                title="No tables yet"
                message="This metastore hasn't synced any tables. An admin can run its sync from the admin page."
            />
        );
    } else if (view === 'core' && !metricsByTable.size) {
        stage = (
            <Message
                type="info"
                title="No metrics read these tables"
                message={
                    coreResource.isError
                        ? "Couldn't load the dictionary. Everything still shows every table."
                        : 'The core view shows the tables dictionary metrics read. None of this environment’s metrics name a table in this metastore yet.'
                }
            />
        );
    }

    return (
        <div className="SchemaExplorer">
            <SchemaSidebar
                graph={graph}
                metastore={metastore}
                metastores={metastores}
                envName={envName}
                schemas={schemas}
                hiddenSchemas={hiddenSchemas}
                onToggleSchema={(schema) =>
                    setHiddenSchemas((hidden) => {
                        const next = new Set(hidden);
                        if (!next.delete(schema)) {
                            next.add(schema);
                        }
                        return next;
                    })
                }
                query={query}
                onQueryChange={setQuery}
                hits={hits}
                onPick={focusTable}
                unmatched={
                    view === 'core' ? coreResource.data?.unmatched ?? [] : []
                }
            />

            <main className="SchemaExplorer-stage">
                {stage ? (
                    <div className="SchemaExplorer-empty">{stage}</div>
                ) : (
                    <SchemaCanvas
                        graph={graph}
                        index={index}
                        layout={layout}
                        schemas={schemas}
                        cards={cards}
                        metricCounts={metricCounts}
                        linkingIds={linkingSet}
                        showAllEdges={view === 'core' || showAllEdges}
                        showInferred={showInferred}
                        matches={matches}
                        selectedId={selectedId}
                        focus={focus}
                        pickedIds={pickedSet}
                        onSelect={onCanvasSelect}
                    />
                )}
                <div className="SchemaExplorer-hud">
                    <div className="SchemaExplorer-views" role="tablist">
                        {(
                            [
                                [
                                    'core',
                                    'Dictionary core',
                                    metricsByTable.size,
                                ],
                                [
                                    'everything',
                                    'Everything',
                                    graph.tables.length,
                                ],
                            ] as Array<[View, string, number]>
                        ).map(([key, label, count]) => (
                            <button
                                key={key}
                                type="button"
                                role="tab"
                                aria-selected={view === key}
                                className={clsx({ active: view === key })}
                                onClick={() => setView(key)}
                            >
                                {label} <span>{count.toLocaleString()}</span>
                            </button>
                        ))}
                    </div>
                    {stats.map(([n, label]) => (
                        <div key={label} className="SchemaExplorer-stat">
                            <b>{n.toLocaleString()}</b>
                            <span>{label}</span>
                        </div>
                    ))}
                </div>
                <div className="SchemaExplorer-toggles">
                    {toggles.map(([label, on, set]) => (
                        <label key={label} className="SchemaExplorer-pill">
                            <input
                                type="checkbox"
                                checked={on}
                                onChange={(e) => set(e.target.checked)}
                            />
                            {label}
                        </label>
                    ))}
                </div>
                {pickedIds.length > 0 && (
                    <JoinBar
                        metastoreId={metastore.id}
                        index={index}
                        pickedIds={pickedIds}
                        engineId={engineId}
                        hasDrawer={!!selected}
                        onClear={() => setPickedIds([])}
                    />
                )}
                {selected && (
                    <TableDrawer
                        key={selected.id}
                        table={selected}
                        index={index}
                        color={schemaColor(schemas, selected.schema)}
                        metrics={metricsByTable.get(selected.id) ?? NO_METRICS}
                        engineId={engineId}
                        onFocus={focusTable}
                        onClose={() => setSelectedId(null)}
                    />
                )}
            </main>
        </div>
    );
};
