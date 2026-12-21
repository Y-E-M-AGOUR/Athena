import { ICoreTables, IJoinPlan, ISchemaGraph } from 'const/schemaGraph';
import ds from 'lib/datasource';

export const SchemaGraphResource = {
    getGraph: (metastoreId: number) =>
        ds.fetch<ISchemaGraph>(`/metastore/${metastoreId}/graph/`),
    getCore: (metastoreId: number, environmentId: number) =>
        ds.fetch<ICoreTables>(`/metastore/${metastoreId}/graph/core/`, {
            environment_id: environmentId,
        }),
    // The join bar says when tables aren't connected, so no error toast
    planJoins: (metastoreId: number, tableIds: number[]) =>
        ds.save<IJoinPlan>(
            `/metastore/${metastoreId}/graph/join_plan/`,
            { table_ids: tableIds },
            { notifyOnError: false }
        ),
    refresh: (metastoreId: number) =>
        ds.save<null>(`/metastore/${metastoreId}/graph/refresh/`),
};
