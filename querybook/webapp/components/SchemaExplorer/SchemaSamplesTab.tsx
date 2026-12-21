import React from 'react';
import { useDispatch } from 'react-redux';

import { DataTableViewSamples } from 'components/DataTableViewSamples/DataTableViewSamples';
import { useShallowSelector } from 'hooks/redux/useShallowSelector';
import { fetchDataTableIfNeeded } from 'redux/dataSources/action';
import { fullTableSelector } from 'redux/dataSources/selector';
import { Dispatch } from 'redux/store/types';
import { Loading } from 'ui/Loading/Loading';

// Querybook's own Row Samples, so sampling runs with the viewer's access.
export const SchemaSamplesTab: React.FC<{ tableId: number }> = ({
    tableId,
}) => {
    const dispatch: Dispatch = useDispatch();
    React.useEffect(() => {
        dispatch(fetchDataTableIfNeeded(tableId));
    }, [dispatch, tableId]);

    const { table, schema, tableColumns } = useShallowSelector((state) => {
        const full = fullTableSelector(state, tableId);
        return {
            table: full.table,
            schema: full.schema,
            tableColumns: full.tableColumns,
        };
    });

    if (!table || !schema || !tableColumns) {
        return <Loading />;
    }
    return (
        <DataTableViewSamples
            table={table}
            schema={schema}
            tableColumns={tableColumns}
        />
    );
};
