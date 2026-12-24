import { countOf } from 'const/dictionary';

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
}

export interface IQualityCheck extends IQualityCheckValues {
    id: number;
    key: string;
    // Newest first
    runs: IQualityRun[];
}

export interface IQualityChecks {
    checks: IQualityCheck[];
    // Whether Athena can change records in this environment's database
    can_save: boolean;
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

// What to post to the owning team. Counts and a link only: no records.
export function getSlackMessage(check: IQualityCheck, link: string) {
    const run = getLatestCount(check);
    const count = run
        ? run.total_count
            ? `Flagged: ${run.failing_count.toLocaleString()} of ${countOf(
                  run.total_count,
                  'record'
              )}`
            : `Flagged: ${countOf(run.failing_count, 'record')}`
        : check.runs[0]
        ? "Its last run couldn't finish"
        : 'It has not run yet';
    return [
        `*Data quality: ${check.name}*`,
        check.owner_team && `For: ${check.owner_team}`,
        `${count}.${
            check.metric_name ? ` This affects ${check.metric_name}.` : ''
        }`,
        check.description && `Why it matters: ${check.description}`,
        check.suggested_fix && `Suggested fix: ${check.suggested_fix}`,
        `See the records in Athena: ${link}`,
    ]
        .filter(Boolean)
        .join('\n');
}
