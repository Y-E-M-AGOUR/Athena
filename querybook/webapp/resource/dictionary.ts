import {
    IFieldTable,
    IMeasure,
    IMetric,
    IMetricFields,
    IMetricSummary,
    ISegment,
    ITableDictionary,
} from 'const/dictionary';
import ds from 'lib/datasource';

export const DictionaryResource = {
    getMetrics: (environmentId: number) =>
        ds.fetch<IMetricSummary[]>('/dictionary/metric/', {
            environment_id: environmentId,
        }),
    getMetric: (id: number) => ds.fetch<IMetric>(`/dictionary/metric/${id}/`),
    updateMetric: (
        id: number,
        fields: Partial<IMetricFields>,
        measures?: IMeasure[]
    ) =>
        ds.update<IMetric>(`/dictionary/metric/${id}/`, {
            ...fields,
            measures,
        }),
    getNotebook: (id: number, engineId: number) =>
        ds.save<{ data_doc_id: number }>(`/dictionary/metric/${id}/notebook/`, {
            engine_id: engineId,
        }),
    getMetricForDataDoc: (dataDocId: number) =>
        ds.fetch<{ id: number; name: string } | null>(
            `/dictionary/data_doc/${dataDocId}/metric/`
        ),
    getSegments: (environmentId: number) =>
        ds.fetch<ISegment[]>('/dictionary/segment/', {
            environment_id: environmentId,
        }),
    getFieldTables: (environmentId: number) =>
        ds.fetch<IFieldTable[]>('/dictionary/field_table/', {
            environment_id: environmentId,
        }),
    getTable: (environmentId: number, tableName: string) =>
        ds.fetch<ITableDictionary>('/dictionary/table/', {
            environment_id: environmentId,
            table_name: tableName,
        }),
};
