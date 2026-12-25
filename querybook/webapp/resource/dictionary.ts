import {
    DictionaryKind,
    DictionaryValues,
    IDictionary,
    IFieldTable,
    IMeasure,
    IMetric,
    IMetricChange,
    ISegment,
    ITableDictionary,
} from 'const/dictionary';
import ds from 'lib/datasource';

export const DictionaryResource = {
    getDictionary: (environmentId: number) =>
        ds.fetch<IDictionary>('/dictionary/', {
            environment_id: environmentId,
        }),
    getMetric: (environmentId: number, id: number) =>
        ds.fetch<IMetric>(`/dictionary/metric/${id}/`, {
            environment_id: environmentId,
        }),
    // Null when Athena may not read the change log
    getMetricChanges: (environmentId: number, id: number) =>
        ds.fetch<IMetricChange[] | null>(`/dictionary/metric/${id}/change/`, {
            environment_id: environmentId,
        }),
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

    create: (
        environmentId: number,
        kind: DictionaryKind,
        values: DictionaryValues
    ) =>
        ds.save<{ id: number }>(`/dictionary/${kind}/`, {
            environment_id: environmentId,
            values,
        }),
    update: (
        environmentId: number,
        kind: DictionaryKind,
        { id, version }: { id: number; version: string },
        values: DictionaryValues,
        measures?: IMeasure[]
    ) =>
        ds.update<null>(`/dictionary/${kind}/${id}/`, {
            environment_id: environmentId,
            version,
            values,
            measures,
        }),
    remove: (
        environmentId: number,
        kind: DictionaryKind,
        { id, version }: { id: number; version: string }
    ) =>
        ds.delete(`/dictionary/${kind}/${id}/`, {
            environment_id: environmentId,
            version,
        }),

    getNotebook: (environmentId: number, metricId: number, engineId: number) =>
        ds.save<{ data_doc_id: number }>(
            `/dictionary/metric/${metricId}/notebook/`,
            { environment_id: environmentId, engine_id: engineId }
        ),
    getMetricForDataDoc: (dataDocId: number) =>
        ds.fetch<{ id: number; name: string } | null>(
            `/dictionary/data_doc/${dataDocId}/metric/`
        ),
};
