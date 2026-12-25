import React from 'react';
import { useSelector } from 'react-redux';

import { RuleList, EditStatusPill } from 'components/EditMap/EditMapPage';

import { IEditField } from 'const/editMap';
import {
    formatBytes,
    ICoreMetric,
    IGraphIndex,
    IGraphRelationship,
    IGraphTable,
    qualifiedName,
} from 'const/schemaGraph';
import { useResource } from 'hooks/useResource';
import { navigateWithinEnv } from 'lib/utils/query-string';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { EditMapResource } from 'resource/editMap';
import { IconButton } from 'ui/Button/IconButton';
import { Tabs } from 'ui/Tabs/Tabs';

import { SchemaSamplesTab } from './SchemaSamplesTab';
import { SchemaSqlTab } from './SchemaSqlTab';

type DrawerTab = 'overview' | 'samples' | 'sql';

const TABS = [
    { key: 'overview', name: 'Overview' },
    { key: 'samples', name: 'Sample rows' },
    { key: 'sql', name: 'SQL' },
];

interface IProps {
    table: IGraphTable;
    index: IGraphIndex;
    color: string;
    // Dictionary metrics that read this table
    metrics: ICoreMetric[];
    engineId?: number;
    onFocus: (tableId: number) => void;
    onClose: () => void;
}

export const TableDrawer: React.FC<IProps> = ({
    table,
    index,
    color,
    metrics,
    engineId,
    onFocus,
    onClose,
}) => {
    const [tab, setTab] = React.useState<DrawerTab>('overview');
    const outgoing = index.outgoing.get(table.id) ?? [];
    const incoming = index.incoming.get(table.id) ?? [];
    const linkedColumns = new Map(
        outgoing.flatMap((r) => r.from_columns.map((c) => [c, r.kind]))
    );
    const primaryKey = new Set(table.primary_key);
    const environment = useSelector(currentEnvironmentSelector);
    const tableName = qualifiedName(table);
    const getEditMap = React.useCallback(
        () => EditMapResource.get(environment.id, tableName),
        [environment.id, tableName]
    );
    // Who can edit this table's fields, and under which rules
    const { data: editMap } = useResource(getEditMap);
    const editFields = new Map(
        (editMap?.fields ?? []).map((field) => [field.column_name, field])
    );
    const teamNames = new Map(
        (editMap?.teams ?? []).map((team) => [team.id, team.name])
    );

    return (
        <aside className="SchemaDrawer" aria-label={qualifiedName(table)}>
            <header>
                <div>
                    <div className="SchemaDrawer-schema">
                        <span
                            className="SchemaExplorer-dot"
                            style={{ background: color }}
                        />
                        {table.schema}
                    </div>
                    <h2>{table.name}</h2>
                </div>
                <IconButton icon="X" tooltip="Close" onClick={onClose} />
            </header>
            <Tabs
                className="SchemaDrawer-tabs"
                items={TABS}
                selectedTabKey={tab}
                onSelect={(key) => setTab(key as DrawerTab)}
                size="small"
            />

            <div className="SchemaDrawer-body">
                {tab === 'samples' && <SchemaSamplesTab tableId={table.id} />}
                {tab === 'sql' && (
                    // Keyed so another table starts on its own defaults
                    <SchemaSqlTab
                        key={table.id}
                        table={table}
                        index={index}
                        engineId={engineId}
                    />
                )}
                {tab === 'overview' && (
                    <>
                        <dl className="SchemaDrawer-facts">
                            <div>
                                <dt>Rows (estimate)</dt>
                                <dd>
                                    {table.row_estimate == null
                                        ? 'Unknown'
                                        : table.row_estimate.toLocaleString()}
                                </dd>
                            </div>
                            <div>
                                <dt>Size</dt>
                                <dd>{formatBytes(table.size_bytes)}</dd>
                            </div>
                            <div>
                                <dt>Primary key</dt>
                                <dd className="mono">
                                    {table.primary_key.join(', ') || 'None'}
                                </dd>
                            </div>
                        </dl>

                        <button
                            type="button"
                            className="SchemaDrawer-open"
                            onClick={() =>
                                navigateWithinEnv(`/table/${table.id}/`, {
                                    isModal: true,
                                })
                            }
                        >
                            Open table page: stats, lineage and docs
                        </button>

                        {metrics.length > 0 && (
                            <>
                                <h3>Used by metrics · {metrics.length}</h3>
                                <ul className="SchemaDrawer-links">
                                    {metrics.map((metric) => (
                                        <li key={metric.id}>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    navigateWithinEnv(
                                                        `/metric/${metric.id}/`
                                                    )
                                                }
                                            >
                                                <span>{metric.name}</span>
                                                <span className="SchemaDrawer-area">
                                                    {metric.area}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}

                        <RelationshipList
                            title="References"
                            empty="This table doesn't point at any other table."
                            relationships={outgoing}
                            otherEnd={(r) => r.to_table_id}
                            describe={(r) =>
                                `${r.from_columns.join(
                                    ', '
                                )} → ${r.to_columns.join(', ')}`
                            }
                            index={index}
                            onFocus={onFocus}
                        />
                        <RelationshipList
                            title="Referenced by"
                            empty="No other table points at this one."
                            relationships={incoming}
                            otherEnd={(r) => r.from_table_id}
                            describe={(r) => r.from_columns.join(', ')}
                            index={index}
                            onFocus={onFocus}
                        />

                        {editMap?.rules.length > 0 && (
                            <>
                                <h3>Edit rules · {editMap.rules.length}</h3>
                                <RuleList rules={editMap.rules} />
                                <button
                                    type="button"
                                    className="SchemaDrawer-open"
                                    onClick={() =>
                                        navigateWithinEnv(
                                            '/dictionary/who_can_edit/'
                                        )
                                    }
                                >
                                    Open who can edit
                                </button>
                            </>
                        )}

                        <h3>Columns · {table.columns.length}</h3>
                        <table className="SchemaDrawer-columns">
                            <tbody>
                                {table.columns.map((column) => (
                                    <tr key={column.name}>
                                        <td className="mono">
                                            {column.name}
                                            {primaryKey.has(column.name) && (
                                                <span className="SchemaTag pk">
                                                    PK
                                                </span>
                                            )}
                                            {linkedColumns.has(column.name) && (
                                                <span
                                                    className={`SchemaTag ${linkedColumns.get(
                                                        column.name
                                                    )}`}
                                                >
                                                    {linkedColumns.get(
                                                        column.name
                                                    ) === 'fk'
                                                        ? 'FK'
                                                        : '~FK'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="mono SchemaDrawer-type">
                                            {column.type}
                                        </td>
                                        {editFields.size > 0 && (
                                            <td className="SchemaDrawer-edit">
                                                {editFields.has(
                                                    column.name
                                                ) && (
                                                    <EditCell
                                                        field={editFields.get(
                                                            column.name
                                                        )}
                                                        teamNames={teamNames}
                                                    />
                                                )}
                                            </td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </>
                )}
            </div>
        </aside>
    );
};

// Whether a column can be edited outside its app, and by whom
const EditCell: React.FC<{
    field: IEditField;
    teamNames: Map<number, string>;
}> = ({ field, teamNames }) => {
    const teams = field.team_ids.map((id) => teamNames.get(id)).join(', ');
    return (
        <span
            title={[teams && `Edited by ${teams}`, field.reach, field.note]
                .filter(Boolean)
                .join('. ')}
        >
            <EditStatusPill status={field.status} />
        </span>
    );
};

const RelationshipList: React.FC<{
    title: string;
    empty: string;
    relationships: IGraphRelationship[];
    otherEnd: (r: IGraphRelationship) => number;
    describe: (r: IGraphRelationship) => string;
    index: IGraphIndex;
    onFocus: (tableId: number) => void;
}> = ({ title, empty, relationships, otherEnd, describe, index, onFocus }) => (
    <>
        <h3>
            {title} · {relationships.length}
        </h3>
        {relationships.length ? (
            <ul className="SchemaDrawer-links">
                {relationships.map((r) => {
                    const other = index.tables.get(otherEnd(r));
                    return (
                        <li
                            key={`${r.from_table_id}:${r.from_columns}>${r.to_table_id}`}
                        >
                            <button
                                type="button"
                                onClick={() => onFocus(other.id)}
                            >
                                <span className="mono">
                                    {qualifiedName(other)}
                                </span>
                                <span className="SchemaDrawer-via">
                                    {describe(r)}
                                    {r.kind === 'inferred' && (
                                        <span className="SchemaTag inferred">
                                            inferred
                                        </span>
                                    )}
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
        ) : (
            <p className="SchemaDrawer-empty">{empty}</p>
        )}
    </>
);
