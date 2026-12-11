export type DictionaryStatus = 'draft' | 'confirmed' | 'blocked';

export const DICTIONARY_STATUSES: DictionaryStatus[] = [
    'draft',
    'confirmed',
    'blocked',
];

export const STATUS_LABELS: Record<DictionaryStatus, string> = {
    draft: 'Draft',
    confirmed: 'Confirmed',
    blocked: 'Blocked',
};

export interface IMetricSummary {
    id: number;
    name: string;
    area: string;
    status: DictionaryStatus;
    is_north_star: boolean;
}

export interface IMeasure {
    id?: number;
    label: string;
    status: DictionaryStatus;
    is_rate: boolean;
    definition: string | null;
    sql_query: string | null;
    last_result?: { rows?: Array<Record<string, unknown>> } | null;
    last_validated_at?: number | null;
    data_cell_id?: number | null;
    runs?: number;
}

export interface IMetricColumn {
    id: number;
    table_name: string;
    column_name: string | null;
    role: string | null;
    note: string | null;
}

export interface IMetricChange {
    id: number;
    uid: number | null;
    created_at: number;
    field: string;
    old_value: string | null;
    new_value: string | null;
}

export interface IMetric extends IMetricSummary {
    owner: string | null;
    team: string | null;
    definition: string | null;
    population: string | null;
    caveats: string | null;
    data_doc_id: number | null;
    updated_at: number;
    updated_by: number | null;
    measures: IMeasure[];
    columns: IMetricColumn[];
    changes: IMetricChange[];
}

export type IMetricFields = Pick<
    IMetric,
    | 'name'
    | 'area'
    | 'status'
    | 'is_north_star'
    | 'owner'
    | 'team'
    | 'definition'
    | 'population'
    | 'caveats'
>;

export interface ISegment {
    id: number;
    name: string;
    table_name: string | null;
    column_name: string | null;
    description: string | null;
    status: string | null;
}

export interface IFieldTable {
    table_name: string;
    count: number;
}

export interface IDictionaryField {
    id: number;
    table_name: string;
    column_name: string;
    description: string | null;
    status: string | null;
    team: string | null;
    source_of_truth: string | null;
}

export interface ITableDictionary {
    fields: IDictionaryField[];
    metrics: IMetricSummary[];
}

const FIELD_LABELS: Record<string, string> = {
    name: 'Name',
    area: 'Area',
    status: 'Status',
    is_north_star: 'North star',
    owner: 'Owner',
    team: 'Team',
    definition: 'Definition',
    population: 'Population',
    caveats: 'Caveats',
    label: 'Name',
    is_rate: 'Rate',
    sql_query: 'SQL',
};

// Change log entries store the field as "definition" for a metric field, or
// "measure:<label>:<field|added|removed>" for a measure.
export function describeChange({
    field,
    new_value: newValue,
}: IMetricChange): string {
    if (field.startsWith('measure:')) {
        const action = field.slice(field.lastIndexOf(':') + 1);
        const label = field.slice('measure:'.length, field.lastIndexOf(':'));
        if (action === 'added') {
            return `Measure added: ${label}`;
        }
        if (action === 'removed') {
            return `Measure removed: ${label}`;
        }
        return `${label}: ${FIELD_LABELS[action] ?? action} edited`;
    }
    if (field === 'status') {
        return `Status set to ${STATUS_LABELS[newValue] ?? newValue}`;
    }
    return `${FIELD_LABELS[field] ?? field} edited`;
}
