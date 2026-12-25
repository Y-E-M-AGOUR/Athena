import { ICertifications } from 'const/certification';
import ds from 'lib/datasource';

export const CertificationResource = {
    // Every measure, or one metric's
    get: (environmentId: number, metricId?: number) =>
        ds.fetch<ICertifications>('/certification/', {
            environment_id: environmentId,
            metric_id: metricId,
        }),
    // sqlQuery is what the admin read. The server refuses if it has changed
    certify: (
        environmentId: number,
        metricId: number,
        measureKey: string,
        sqlQuery: string
    ) =>
        ds.save<null>(`/certification/metric/${metricId}/`, {
            environment_id: environmentId,
            measure_key: measureKey,
            sql_query: sqlQuery,
        }),
    remove: (environmentId: number, metricId: number, measureKey: string) =>
        ds.delete(`/certification/metric/${metricId}/`, {
            environment_id: environmentId,
            measure_key: measureKey,
        }),
    importClaudeQueries: (environmentId: number, queries: unknown) =>
        ds.save<{ count: number }>('/certification/claude_data/', {
            environment_id: environmentId,
            queries,
        }),
};
