// What a problem does to the numbers
export type QualitySeverity = 'figure' | 'gap' | 'info';

export const SEVERITY_LABELS: Record<QualitySeverity, string> = {
    figure: 'Changes a number',
    gap: 'Missing data',
    info: 'Worth knowing',
};
// A dictionary pill's colours
export const SEVERITY_COLOR: Record<QualitySeverity, string> = {
    figure: 'blocked',
    gap: 'draft',
    info: '',
};

export type RecordValue = string | number | boolean | null;

export interface IQualityRun {
    id: number;
    run_at: number;
    // A person's name, or "Schedule"
    run_by: string;
    // Why the run failed. The counts are empty then
    error: string | null;
    failing_count: number | null;
    total_count: number | null;
}

export interface IQualityCheckValues {
    key?: string;
    name: string;
    description: string | null;
    // The dictionary metric it affects, by name
    metric_name: string | null;
    severity: QualitySeverity;
    owner_team: string | null;
    suggested_fix: string | null;
    sql_query: string;
    total_sql: string | null;
    // Where a flagged record is fixed
    fix_table: string | null;
    fix_key: string | null;
    fix_columns: string[];
    // Where its team is told, such as #data-team
    slack_channel: string | null;
}

export interface IQualityCheck extends IQualityCheckValues {
    id: number;
    key: string;
    // The last time its team was told, and by whom
    alerted_at: number | null;
    alerted_by: string | null;
    // Newest first
    runs: IQualityRun[];
}

export interface IQualityChecks {
    checks: IQualityCheck[];
    // Whether Athena can change records in this environment's database
    can_save: boolean;
    // Whether Athena can post to Slack itself
    can_send: boolean;
    // Checks whose team was told today
    alerted_today: number;
    fixed_this_month: number;
}

// One check with the records its latest run flagged
export interface IQualityCheckDetail extends IQualityCheckValues {
    id: number;
    run:
        | (IQualityRun & {
              columns: string[];
              rows: RecordValue[][];
          })
        | null;
    // What to post to the owning team: counts and a link, no records
    message: string;
}

export interface ISuggestedFixes {
    saved: number;
    // Why records were left as they are, and how many for each reason
    refused: Array<{ message: string; count: number }>;
}

export interface IFixField {
    column: string;
    old_value: string | null;
    new_value: string | null;
    changed: boolean;
    allowed: boolean;
    problems: string[];
    linked_changes: string[];
}

export interface IFixPreview {
    table_name: string;
    key_column: string;
    key_value: RecordValue;
    fields: IFixField[];
    can_save: boolean;
}

export interface IRecordEdit {
    id: number;
    check_id: number | null;
    check_name: string | null;
    table_name: string;
    key_column: string;
    key_value: string;
    column_name: string;
    old_value: string | null;
    new_value: string | null;
    reason: string | null;
    edited_by: string;
    edited_at: number;
    undone_by: string | null;
    undone_at: number | null;
    undone_reason: string | null;
}

// A record's value as shown in a change
export function showValue(value: string | null) {
    return value === null ? 'empty' : value;
}

// A check's latest run that worked, if it has run
export function getLatestCount(check: IQualityCheck) {
    const run = check.runs[0];
    return run && !run.error ? run : null;
}

export interface IQualitySummary {
    flagged: number;
    // Checks with at least one flagged record
    failing: number;
    notRun: number;
    // Checks whose latest run couldn't finish
    failed: number;
    // Share of checked records that pass, from 0 to 1. Null when no check
    // says how many records it looked at
    passing: number | null;
}

export function summarize(checks: IQualityCheck[]): IQualitySummary {
    let flagged = 0;
    let failing = 0;
    let notRun = 0;
    let failed = 0;
    let checked = 0;
    let flaggedOfChecked = 0;
    for (const check of checks) {
        const run = getLatestCount(check);
        if (!run) {
            if (check.runs[0]) {
                failed++;
            } else {
                notRun++;
            }
            continue;
        }
        flagged += run.failing_count;
        failing += run.failing_count > 0 ? 1 : 0;
        if (run.total_count) {
            checked += run.total_count;
            flaggedOfChecked += Math.min(run.failing_count, run.total_count);
        }
    }
    return {
        flagged,
        failing,
        notRun,
        failed,
        passing: checked ? 1 - flaggedOfChecked / checked : null,
    };
}

export const NO_METRIC = 'No metric';

// The checks grouped by the metric they affect, most flagged records first
export function groupByMetric(checks: IQualityCheck[]) {
    const groups = new Map<string, IQualityCheck[]>();
    for (const check of checks) {
        const name = check.metric_name || NO_METRIC;
        groups.set(name, [...(groups.get(name) ?? []), check]);
    }
    return [...groups.entries()]
        .map(([name, group]) => ({ name, ...summarize(group), checks: group }))
        .sort((a, b) => b.flagged - a.flagged || a.name.localeCompare(b.name));
}

// Whole percent, never rounded up to 100 or down to 0 when it isn't
export function formatShare(share: number) {
    const percent = share * 100;
    if (percent > 99 && percent < 100) {
        return '99%+';
    }
    return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`;
}

// A check's row can suggest a field's new value in a column with this start
const SUGGESTED = 'suggested_';

// What one flagged record's row suggests for each column the check can fix
export function getSuggestion(
    check: Pick<IQualityCheckValues, 'fix_columns'>,
    columns: string[],
    row: RecordValue[]
) {
    const lower = columns.map((column) => column.toLowerCase());
    const suggestion: Record<string, string> = {};
    for (const column of check.fix_columns) {
        const value = row[lower.indexOf(SUGGESTED + column.toLowerCase())];
        if (value !== null && value !== undefined) {
            suggestion[column] = String(value);
        }
    }
    return suggestion;
}

// Ready-made checks: fill in the names and the form writes the queries
export interface ICheckTemplate {
    key: string;
    name: string;
    about: string;
    // What to ask for besides the table and column
    extra?: { label: string; hint: string };
    build: (
        table: string,
        column: string,
        extra: string
    ) => Pick<
        IQualityCheckValues,
        'name' | 'description' | 'sql_query' | 'total_sql'
    >;
}

const countOfTable = (table: string) => `select count(*) from ${table}`;
const asList = (values: string) =>
    values
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
        .map((value) => `'${value.replace(/'/g, "''")}'`)
        .join(', ');

export const CHECK_TEMPLATES: ICheckTemplate[] = [
    {
        key: 'missing',
        name: 'Missing value',
        about: 'Records where a column is empty.',
        build: (table, column) => ({
            name: `${table}: no ${column}`,
            description: `${column} is empty on these records.`,
            sql_query: `select * from ${table} where ${column} is null`,
            total_sql: countOfTable(table),
        }),
    },
    {
        key: 'duplicate',
        name: 'Duplicate value',
        about: 'Values of a column that more than one record has.',
        build: (table, column) => ({
            name: `${table}: ${column} used more than once`,
            description: `More than one record has the same ${column}.`,
            sql_query: `select ${column}, count(*) as records from ${table} where ${column} is not null group by ${column} having count(*) > 1`,
            total_sql: `select count(distinct ${column}) from ${table}`,
        }),
    },
    {
        key: 'allowed',
        name: 'Value outside a list',
        about: 'Records whose value is not one of the values you allow.',
        extra: {
            label: 'Allowed values',
            hint: 'Separate with commas, such as active, left, finished.',
        },
        build: (table, column, extra) => ({
            name: `${table}: unexpected ${column}`,
            description: `${column} should be one of: ${extra}.`,
            sql_query: `select * from ${table} where ${column} not in (${asList(
                extra
            )})`,
            total_sql: `select count(*) from ${table} where ${column} is not null`,
        }),
    },
    {
        key: 'orphan',
        name: 'Link to a missing record',
        about: 'Records that point to a record that is not there.',
        extra: {
            label: 'Where the column points',
            hint: 'The other table and its column, such as public.city.id.',
        },
        build: (table, column, extra) => {
            const other = extra.trim();
            const dot = other.lastIndexOf('.');
            const [otherTable, otherColumn] = [
                other.slice(0, dot),
                other.slice(dot + 1),
            ];
            return {
                name: `${table}: ${column} points nowhere`,
                description: `${column} names a record of ${otherTable} that doesn't exist.`,
                sql_query: `select t.* from ${table} t where t.${column} is not null and not exists (select 1 from ${otherTable} o where o.${otherColumn} = t.${column})`,
                total_sql: `select count(*) from ${table} where ${column} is not null`,
            };
        },
    },
    {
        key: 'future',
        name: 'Date in the future',
        about: 'Records whose date is later than today.',
        build: (table, column) => ({
            name: `${table}: ${column} in the future`,
            description: `${column} is later than today on these records.`,
            sql_query: `select * from ${table} where ${column} > current_date`,
            total_sql: `select count(*) from ${table} where ${column} is not null`,
        }),
    },
];
