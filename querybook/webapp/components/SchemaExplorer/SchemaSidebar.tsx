import React from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import { countOf } from 'const/dictionary';
import { IQueryMetastore } from 'const/metastore';
import { ISchemaGraph, ISearchHit, qualifiedName } from 'const/schemaGraph';
import history from 'lib/router-history';
import { IStoreState } from 'redux/store/types';
import { SchemaGraphResource } from 'resource/schemaGraph';
import { TextButton } from 'ui/Button/Button';
import { Message } from 'ui/Message/Message';

import { schemaColor } from './schemaColor';

const MAX_RESULTS = 8;

interface IProps {
    graph: ISchemaGraph;
    metastore: IQueryMetastore;
    metastores: IQueryMetastore[];
    envName: string;
    schemas: string[];
    hiddenSchemas: Set<string>;
    onToggleSchema: (schema: string) => void;
    query: string;
    onQueryChange: (query: string) => void;
    hits: ISearchHit[];
    onPick: (tableId: number) => void;
    // Table names metrics use that Athena hasn't synced
    unmatched: string[];
}

export const SchemaSidebar: React.FC<IProps> = ({
    graph,
    metastore,
    metastores,
    envName,
    schemas,
    hiddenSchemas,
    onToggleSchema,
    query,
    onQueryChange,
    hits,
    onPick,
    unmatched,
}) => {
    const isAdmin = useSelector(
        (state: IStoreState) => state.user.myUserInfo.isAdmin
    );
    const [refreshing, setRefreshing] = React.useState(false);
    const refresh = async () => {
        setRefreshing(true);
        try {
            await SchemaGraphResource.refresh(metastore.id);
            toast.success(
                'Reading relationships again. Reload this page in a minute to see the changes.'
            );
        } finally {
            setRefreshing(false);
        }
    };

    const countBySchema = React.useMemo(() => {
        const counts = new Map<string, number>();
        graph.tables.forEach((t) =>
            counts.set(t.schema, (counts.get(t.schema) ?? 0) + 1)
        );
        return counts;
    }, [graph]);

    return (
        <aside className="SchemaExplorer-side">
            <header>
                <h1>Schema Explorer</h1>
                {metastores.length > 1 ? (
                    <select
                        aria-label="Metastore"
                        value={metastore.id}
                        onChange={(e) =>
                            history.push(
                                `/${envName}/schema/${e.target.value}/`
                            )
                        }
                    >
                        {metastores.map((m) => (
                            <option key={m.id} value={m.id}>
                                {m.name}
                            </option>
                        ))}
                    </select>
                ) : (
                    <p>{metastore.name}</p>
                )}
                <p className="SchemaExplorer-synced">
                    {graph.synced_at
                        ? `Relationships as of ${new Date(
                              graph.synced_at * 1000
                          ).toLocaleString()}`
                        : 'Relationships not read yet'}
                </p>
                {isAdmin && graph.reads_relationships && (
                    <TextButton
                        className="SchemaExplorer-refresh"
                        icon="RefreshCw"
                        title={
                            refreshing ? 'Starting…' : 'Refresh relationships'
                        }
                        size="small"
                        disabled={refreshing}
                        onClick={refresh}
                    />
                )}
            </header>

            {!graph.reads_relationships && (
                <Message
                    type="warning"
                    size="small"
                    message="This metastore's loader doesn't read relationships, so no links are drawn. An admin can switch it to AthenaSqlAlchemyMetastoreLoader and sync again."
                />
            )}

            <section>
                <input
                    className="SchemaExplorer-search"
                    type="search"
                    placeholder="Find a table or column"
                    value={query}
                    onChange={(e) => onQueryChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && hits.length) {
                            onPick(hits[0].table.id);
                        }
                    }}
                />
                {query.trim().length >= 2 && (
                    <ul className="SchemaExplorer-results">
                        {hits
                            .slice(0, MAX_RESULTS)
                            .map(({ table, columns }) => (
                                <li key={table.id}>
                                    <button
                                        type="button"
                                        onClick={() => onPick(table.id)}
                                    >
                                        <span className="mono">
                                            {qualifiedName(table)}
                                        </span>
                                        <span>
                                            {columns.length
                                                ? `Column: ${columns
                                                      .slice(0, 3)
                                                      .join(', ')}${
                                                      columns.length > 3
                                                          ? ' …'
                                                          : ''
                                                  }`
                                                : countOf(
                                                      table.columns.length,
                                                      'column'
                                                  )}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        {hits.length > MAX_RESULTS && (
                            <li className="SchemaExplorer-more">
                                {hits.length - MAX_RESULTS} more highlighted on
                                the map
                            </li>
                        )}
                        {!hits.length && (
                            <li className="SchemaExplorer-more">
                                No table or column matches “{query.trim()}”.
                            </li>
                        )}
                    </ul>
                )}
            </section>

            <section>
                <h2>Schemas</h2>
                {schemas.map((schema) => (
                    <label key={schema} className="SchemaExplorer-check">
                        <input
                            type="checkbox"
                            checked={!hiddenSchemas.has(schema)}
                            onChange={() => onToggleSchema(schema)}
                        />
                        <span
                            className="SchemaExplorer-dot"
                            style={{ background: schemaColor(schemas, schema) }}
                        />
                        {schema}
                        <span className="SchemaExplorer-count">
                            {countBySchema.get(schema)}
                        </span>
                    </label>
                ))}
            </section>

            {unmatched.length > 0 && (
                <section>
                    <h2>Not on the map</h2>
                    <p className="SchemaExplorer-foot">
                        Dictionary metrics name{' '}
                        {unmatched.length === 1
                            ? 'a table'
                            : `${unmatched.length} tables`}{' '}
                        Athena hasn't synced from this metastore:{' '}
                        <span className="mono">{unmatched.join(', ')}</span>
                    </p>
                </section>
            )}

            <section>
                <h2>How to read it</h2>
                <dl className="SchemaExplorer-legend">
                    <dt>
                        <span className="SchemaTag pk">PK</span>
                    </dt>
                    <dd>Primary key: the row's unique id</dd>
                    <dt>
                        <svg viewBox="0 0 34 10">
                            <path d="M1 5h32" />
                        </svg>
                    </dt>
                    <dd>Foreign key declared in the database</dd>
                    <dt>
                        <svg viewBox="0 0 34 10">
                            <path d="M1 5h32" className="inferred" />
                        </svg>
                    </dt>
                    <dd>
                        Inferred link: an <code>_id</code> column with no
                        constraint
                    </dd>
                    <dt>
                        <span className="SchemaTableNode-metrics">3</span>
                    </dt>
                    <dd>Dictionary metrics that read the table</dd>
                </dl>
                <p className="SchemaExplorer-foot">
                    Arrows point at the referenced table. Row counts are the
                    database's estimate. Shift-click tables to write a query
                    that joins them.
                </p>
            </section>
        </aside>
    );
};
