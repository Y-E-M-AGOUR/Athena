import clsx from 'clsx';
import React from 'react';

import { IGraphIndex, IGraphTable } from 'const/schemaGraph';
import { buildSqlLibrary, SqlGroup } from 'const/schemaSql';
import { Button } from 'ui/Button/Button';
import { ThemedCodeHighlight } from 'ui/CodeHighlight/ThemedCodeHighlight';
import { CopyButton } from 'ui/CopyButton/CopyButton';

import { useOpenQuery } from './useOpenQuery';

const GROUPS: SqlGroup[] = ['Explore', 'Quality', 'Activity'];

interface IProps {
    table: IGraphTable;
    index: IGraphIndex;
    // The environment's engine for this metastore, if it has one
    engineId?: number;
}

export const SchemaSqlTab: React.FC<IProps> = ({ table, index, engineId }) => {
    const { openInAdhoc, openInNewDataDoc } = useOpenQuery(engineId);
    const library = React.useMemo(
        () => buildSqlLibrary(table, index),
        [table, index]
    );
    const [key, setKey] = React.useState('preview');
    const [column, setColumn] = React.useState(library.defaultColumn);
    React.useEffect(() => {
        setKey('preview');
        setColumn(library.defaultColumn);
    }, [library]);

    const item = library.items.find((i) => i.key === key) ?? library.items[0];
    const sql = item.sql(column);
    const relationships = library.items.filter(
        (i) => i.group === 'Relationships'
    );

    return (
        <div className="SchemaSql">
            {GROUPS.map((group) => {
                const groupItems = library.items.filter(
                    (i) => i.group === group
                );
                return groupItems.length ? (
                    <div key={group} className="SchemaSql-row">
                        <span className="SchemaSql-label">{group}</span>
                        <div className="SchemaSql-chips">
                            {groupItems.map((i) => (
                                <button
                                    key={i.key}
                                    type="button"
                                    aria-pressed={i.key === item.key}
                                    className={clsx('SchemaSql-chip', {
                                        active: i.key === item.key,
                                    })}
                                    onClick={() => setKey(i.key)}
                                >
                                    {i.label}
                                </button>
                            ))}
                        </div>
                    </div>
                ) : null;
            })}
            {relationships.length > 0 && (
                <div className="SchemaSql-row">
                    <span className="SchemaSql-label">Relationships</span>
                    <select
                        aria-label="Join, orphan and child-count queries"
                        value={item.group === 'Relationships' ? item.key : ''}
                        onChange={(e) =>
                            e.target.value && setKey(e.target.value)
                        }
                    >
                        <option value="">
                            Joins, orphan checks and child counts (
                            {relationships.length})
                        </option>
                        {relationships.map((i) => (
                            <option key={i.key} value={i.key}>
                                {i.label}
                            </option>
                        ))}
                    </select>
                </div>
            )}
            {item.usesColumn && (
                <div className="SchemaSql-row">
                    <span className="SchemaSql-label">Column</span>
                    <select
                        aria-label="Column for this query"
                        value={column}
                        onChange={(e) => setColumn(e.target.value)}
                    >
                        {table.columns.map((c) => (
                            <option key={c.name} value={c.name}>
                                {c.name} · {c.type}
                            </option>
                        ))}
                    </select>
                </div>
            )}

            <ThemedCodeHighlight
                className="SchemaSql-code"
                language="text/x-pgsql"
                value={sql}
            />

            <div className="SchemaSql-actions">
                <Button
                    icon="Play"
                    title="Open in Adhoc"
                    color="accent"
                    disabled={!engineId}
                    onClick={() => openInAdhoc(sql)}
                />
                <Button
                    icon="Plus"
                    title="New DataDoc"
                    disabled={!engineId}
                    onClick={() => openInNewDataDoc(sql, item.label)}
                />
                <CopyButton copyText={sql} title="Copy" />
            </div>
            <p className="SchemaSql-note">
                {engineId
                    ? 'Written for PostgreSQL. Queries run with your own access.'
                    : 'No query engine in this environment uses this metastore, so these queries can only be copied.'}
            </p>
        </div>
    );
};
