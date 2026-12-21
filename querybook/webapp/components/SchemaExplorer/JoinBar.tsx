import clsx from 'clsx';
import React from 'react';

import { IGraphIndex } from 'const/schemaGraph';
import { buildJoinQuery } from 'const/schemaSql';
import { formatError } from 'lib/utils/error';
import { SchemaGraphResource } from 'resource/schemaGraph';
import { Button } from 'ui/Button/Button';
import { IconButton } from 'ui/Button/IconButton';
import { CopyButton } from 'ui/CopyButton/CopyButton';

import { useOpenQuery } from './useOpenQuery';

interface IProps {
    metastoreId: number;
    index: IGraphIndex;
    // Picked tables, in the order they were picked
    pickedIds: number[];
    engineId?: number;
    // The detail drawer covers the stage's right side
    hasDrawer: boolean;
    onClear: () => void;
}

type PlanState =
    | { status: 'loading' }
    | { status: 'ready'; sql: string; between: number }
    | { status: 'error'; message: string };

/** Shown while tables are picked: writes the query joining them. */
export const JoinBar: React.FC<IProps> = ({
    metastoreId,
    index,
    pickedIds,
    engineId,
    hasDrawer,
    onClear,
}) => {
    const { openInAdhoc, openInNewDataDoc } = useOpenQuery(engineId);
    const [plan, setPlan] = React.useState<PlanState>({ status: 'loading' });

    const canJoin = pickedIds.length > 1;
    React.useEffect(() => {
        if (!canJoin) {
            return;
        }
        let current = true;
        setPlan({ status: 'loading' });
        SchemaGraphResource.planJoins(metastoreId, pickedIds).then(
            ({ data }) => {
                if (current) {
                    setPlan({
                        status: 'ready',
                        sql: buildJoinQuery(data, pickedIds, index),
                        between: data.joins.filter(
                            (j) => !pickedIds.includes(j.table_id)
                        ).length,
                    });
                }
            },
            (error) => {
                if (current) {
                    setPlan({ status: 'error', message: formatError(error) });
                }
            }
        );
        return () => {
            current = false;
        };
    }, [canJoin, metastoreId, index, pickedIds]);

    const names = pickedIds.map((id) => index.tables.get(id).name);
    const sql = canJoin && plan.status === 'ready' ? plan.sql : '';
    const title = `Join ${names.join(', ')}`;

    return (
        <div
            className={clsx('SchemaJoinBar', { 'with-drawer': hasDrawer })}
            role="region"
            aria-label="Join query"
        >
            <div className="SchemaJoinBar-text">
                <b>
                    {pickedIds.length} table{canJoin ? 's' : ''} picked
                </b>
                <span className="mono">{names.join(' · ')}</span>
                <span className="SchemaJoinBar-status">
                    {!canJoin
                        ? 'Shift-click another table to join it'
                        : plan.status === 'loading'
                        ? 'Finding how they connect…'
                        : plan.status === 'error'
                        ? plan.message
                        : plan.between
                        ? `Joins through ${plan.between} table${
                              plan.between === 1 ? '' : 's'
                          } in between`
                        : 'Joined directly'}
                </span>
            </div>
            <Button
                icon="Play"
                title="Open in Adhoc"
                color="accent"
                disabled={!sql || !engineId}
                onClick={() => openInAdhoc(sql)}
            />
            <Button
                icon="Plus"
                title="New DataDoc"
                disabled={!sql || !engineId}
                onClick={() => openInNewDataDoc(sql, title)}
            />
            <CopyButton copyText={sql} title="Copy" disabled={!sql} />
            <IconButton
                icon="X"
                tooltip="Clear picked tables"
                onClick={onClear}
            />
        </div>
    );
};
