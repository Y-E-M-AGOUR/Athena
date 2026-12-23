import {
    EditMapEntry,
    EditMapKind,
    EditMapValues,
    IEditCheck,
    IEditMap,
} from 'const/editMap';
import ds from 'lib/datasource';

export const EditMapResource = {
    // Everything, or only what concerns one table
    get: (environmentId: number, tableName?: string) =>
        ds.fetch<IEditMap>('/edit_map/', {
            environment_id: environmentId,
            table_name: tableName,
        }),
    create: (environmentId: number, kind: EditMapKind, values: EditMapValues) =>
        ds.save<EditMapEntry>(`/edit_map/${kind}/`, {
            environment_id: environmentId,
            values,
        }),
    update: (
        environmentId: number,
        kind: EditMapKind,
        id: number,
        values: EditMapValues
    ) =>
        ds.update<EditMapEntry>(`/edit_map/${kind}/${id}/`, {
            environment_id: environmentId,
            values,
        }),
    remove: (environmentId: number, kind: EditMapKind, id: number) =>
        ds.delete(`/edit_map/${kind}/${id}/`, {
            environment_id: environmentId,
        }),
    importMap: (environmentId: number, content: unknown) =>
        ds.save<{ teams: number; fields: number; rules: number }>(
            '/edit_map/import/',
            { environment_id: environmentId, content }
        ),
    check: (
        environmentId: number,
        tableName: string,
        columnName: string,
        value: string,
        reason: string
    ) =>
        ds.save<IEditCheck>('/edit_map/check/', {
            environment_id: environmentId,
            table_name: tableName,
            column_name: columnName,
            value,
            reason,
        }),
};
