import { capitalize } from 'lodash';

import { fromNow } from 'lib/utils/datetime';

export type DictionaryStatus =
    | 'draft'
    | 'needs_review'
    | 'confirmed'
    | 'blocked';

export const STATUS_LABELS: Record<DictionaryStatus, string> = {
    draft: 'Draft',
    needs_review: 'Needs review',
    confirmed: 'Confirmed',
    blocked: 'Blocked',
};

export type SegmentStatus = 'ready' | 'partial' | 'missing';

export const SEGMENT_STATUS_LABELS: Record<SegmentStatus, string> = {
    ready: 'Ready',
    partial: 'Partial',
    missing: 'Missing',
};

export type DictionaryKind = 'metric' | 'segment' | 'field';
export type DictionaryValues = Record<string, string | boolean | null>;

export interface IMetricSummary {
    id: number;
    name: string;
    area: string;
    status: DictionaryStatus;
    is_north_star: boolean;
    hidden: boolean;
}

export interface IDictionary {
    // False when no query engine in the environment holds a dictionary
    configured: boolean;
    // False when the dictionary's database is view-only
    can_save: boolean;
    metrics: IMetricSummary[];
}

export interface IMeasure {
    // Given by the server, so a new measure has none until it's saved
    key?: string;
    label: string;
    status: DictionaryStatus;
    is_rate: boolean;
    hidden: boolean;
    definition: string | null;
    sql_query: string | null;
    last_result?: { rows?: Array<Record<string, unknown>> } | null;
    last_validated_at?: number | null;
    runs?: number;
}

export interface IMetricColumn {
    table_name: string;
    column_name: string | null;
    role: string | null;
    note: string | null;
}

export interface IMetricChange {
    id: number;
    changed_by: string | null;
    created_at: number;
    changes: string[];
    // The metric's status after the change
    status: DictionaryStatus | null;
}

export interface IMetric extends IMetricSummary {
    subdomain: string | null;
    owner: string | null;
    team: string | null;
    definition: string | null;
    population: string | null;
    caveats: string | null;
    data_doc_id: number | null;
    updated_at: number;
    // Sent back with an edit, so it can't overwrite a newer one
    version: string;
    can_save: boolean;
    measures: IMeasure[];
    columns: IMetricColumn[];
}

export type IMetricFields = Pick<
    IMetric,
    | 'name'
    | 'area'
    | 'subdomain'
    | 'status'
    | 'is_north_star'
    | 'hidden'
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
    status: SegmentStatus;
    caveats: string | null;
    version: string;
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
    status: DictionaryStatus;
    team: string | null;
    source_of_truth: string | null;
    version: string;
}

export interface ITableDictionary {
    fields: IDictionaryField[];
    metrics: IMetricSummary[];
    can_save: boolean;
}

const FIELD_LABELS: Record<string, string> = {
    is_north_star: 'North star',
    hidden: 'Visibility',
    label: 'Name',
    is_rate: 'Rate',
    sql_query: 'SQL',
    mappings: 'Columns used',
    last_result: 'Latest result',
    last_validated_at: 'Validation date',
};

function getFieldLabel(field: string) {
    return FIELD_LABELS[field] ?? capitalize(field.replace(/_/g, ' '));
}

// The server names each change as a field ("definition"), "added", "removed",
// "measures" when only their order changed, or
// "measure:<label>:<field|added|removed>".
export function describeChange(
    change: string,
    status: DictionaryStatus | null
): string {
    if (change.startsWith('measure:')) {
        const action = change.slice(change.lastIndexOf(':') + 1);
        const label = change.slice('measure:'.length, change.lastIndexOf(':'));
        if (action === 'added' || action === 'removed') {
            return `Measure ${action}: ${label}`;
        }
        return `${label}: ${getFieldLabel(action)} edited`;
    }
    switch (change) {
        case 'added':
        case 'removed':
            return `Metric ${change}`;
        case 'measures':
            return 'Measures reordered';
        case 'status':
            return `Status set to ${STATUS_LABELS[status] ?? status}`;
        default:
            return `${getFieldLabel(change)} edited`;
    }
}

// A number with its noun: "1 check", "1,204 records"
export function countOf(n: number, noun: string, plural = `${noun}s`) {
    return `${n.toLocaleString()} ${n === 1 ? noun : plural}`;
}

// How long ago, in words. A clock a little ahead of the server's never
// reads as the future.
export function ago(time: number) {
    return fromNow(Math.min(time, Math.floor(Date.now() / 1000)));
}
