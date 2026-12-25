import clsx from 'clsx';
import React from 'react';
import { Handle, NodeProps, Position } from 'reactflow';

import { countOf } from 'const/dictionary';
import {
    ICardColumn,
    IGraphTable,
    IPlacedBox,
    IPlacedLabel,
} from 'const/schemaGraph';

export type TableNodeState = 'none' | 'selected' | 'neighbor' | 'dimmed';

interface ITableNodeData {
    table: IGraphTable;
    color: string;
    state: TableNodeState;
    isMatch: boolean;
    isPicked: boolean;
    // Present on full cards only
    card?: { columns: ICardColumn[]; more: number };
    metricCount: number;
    isLinking: boolean;
}

const TAG_LABEL = { pk: 'PK', fk: 'FK', inferred: '~FK' };

export const TableNode = React.memo<NodeProps<ITableNodeData>>(
    ({
        data: {
            table,
            color,
            state,
            isMatch,
            isPicked,
            card,
            metricCount,
            isLinking,
        },
    }) => (
        <div
            className={clsx('SchemaTableNode', state, {
                match: isMatch,
                picked: isPicked,
                full: !!card,
            })}
            title={`${table.schema}.${table.name}`}
            role="button"
            aria-label={`Table ${table.schema}.${table.name}`}
        >
            {/* Edges attach here; the handles themselves are hidden */}
            <Handle type="target" position={Position.Left} />
            <div className="SchemaTableNode-name">
                <span
                    className="SchemaExplorer-dot"
                    style={{ background: color }}
                />
                <span className="SchemaTableNode-title">{table.name}</span>
                {metricCount > 0 && (
                    <span
                        className="SchemaTableNode-metrics"
                        title={`Used by ${metricCount} dictionary metric${
                            metricCount === 1 ? '' : 's'
                        }`}
                    >
                        {metricCount}
                    </span>
                )}
            </div>
            <div className="SchemaTableNode-meta">
                {table.row_estimate == null
                    ? 'Rows unknown'
                    : countOf(table.row_estimate, 'row')}
                {' · '}
                {table.columns.length} cols
                {card && isLinking && ' · linking table'}
            </div>
            {card && (
                <ul className="SchemaTableNode-columns">
                    {card.columns.map((column) => (
                        <li key={column.name}>
                            <span className="mono">{column.name}</span>
                            {column.tags.map((tag) => (
                                <span key={tag} className={`SchemaTag ${tag}`}>
                                    {TAG_LABEL[tag]}
                                </span>
                            ))}
                            <span className="SchemaTableNode-type">
                                {column.type}
                            </span>
                        </li>
                    ))}
                    {card.more > 0 && (
                        <li className="SchemaTableNode-more">
                            + {card.more} more
                        </li>
                    )}
                </ul>
            )}
            <Handle type="source" position={Position.Right} />
        </div>
    )
);

export const FamilyNode = React.memo<NodeProps<IPlacedBox>>(({ data }) => (
    <div className="SchemaFamilyNode">
        <span>
            {data.label} · {data.count}
        </span>
    </div>
));

export const LabelNode = React.memo<
    NodeProps<IPlacedLabel & { color: string | null }>
>(({ data }) => (
    <div className={clsx('SchemaLabelNode', { lane: !data.schema })}>
        <div>
            <span style={data.color ? { color: data.color } : undefined}>
                {data.title}
            </span>{' '}
            <span className="SchemaLabelNode-count">{data.count}</span>
        </div>
        {data.sub && <small>{data.sub}</small>}
    </div>
));
