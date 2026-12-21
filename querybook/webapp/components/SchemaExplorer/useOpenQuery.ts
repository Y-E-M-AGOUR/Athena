import React from 'react';
import toast from 'react-hot-toast';
import { useDispatch, useSelector } from 'react-redux';

import { sendConfirm } from 'lib/querybookUI';
import { navigateWithinEnv } from 'lib/utils/query-string';
import { receiveAdhocQuery } from 'redux/adhocQuery/action';
import { createDataDoc } from 'redux/dataDoc/action';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { Dispatch, IStoreState } from 'redux/store/types';

/** Send a query to Adhoc or to a new DataDoc, on `engineId`. */
export function useOpenQuery(engineId?: number) {
    const dispatch: Dispatch = useDispatch();
    const environment = useSelector(currentEnvironmentSelector);
    const adhocQuery = useSelector(
        (state: IStoreState) => state.adhocQuery[environment.id]?.query
    );

    const openInAdhoc = React.useCallback(
        (sql: string) => {
            const open = () => {
                dispatch(
                    receiveAdhocQuery(
                        { query: sql, engineId, executionId: null },
                        environment.id
                    )
                );
                navigateWithinEnv('/adhoc/');
            };
            if (adhocQuery?.trim() && adhocQuery !== sql) {
                sendConfirm({
                    header: 'Replace your Adhoc query?',
                    message:
                        'Adhoc holds one query at a time. Opening this one replaces the query that is there now.',
                    onConfirm: open,
                    confirmText: 'Replace',
                });
            } else {
                open();
            }
        },
        [dispatch, engineId, environment.id, adhocQuery]
    );

    const openInNewDataDoc = React.useCallback(
        async (sql: string, title: string) => {
            // The server reads `type`, as QueryComposer sends it
            const cell = {
                type: 'query',
                context: sql,
                meta: { engine: engineId, title },
            };
            try {
                const doc = await dispatch(createDataDoc([cell]));
                navigateWithinEnv(`/datadoc/${doc.id}/`);
            } catch (error) {
                toast.error("Couldn't create the DataDoc.");
            }
        },
        [dispatch, engineId]
    );

    return { openInAdhoc, openInNewDataDoc };
}
