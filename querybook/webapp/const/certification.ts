// Where a measure stands here
export type CertificationState = 'none' | 'certified' | 'needs_review';
// How that compares with Claude Data's list of certified queries
export type CertificationMatch =
    | 'both'
    | 'different'
    | 'athena_only'
    | 'claude_only'
    | 'none';

export interface ICertifiedMeasure {
    key: string;
    label: string;
    has_sql: boolean;
    state: CertificationState;
    certified_by: string | null;
    certified_at: number | null;
    // The SQL signed off on, when the measure has changed since
    certified_sql: string | null;
    match: CertificationMatch;
    claude_query: {
        query_id: string;
        title: string;
        // Only when it differs from the measure's SQL
        sql_query: string | null;
        // What its {{filters}} are filled in with in the measure's SQL, when
        // the two are otherwise the same
        filters: Record<string, string> | null;
    } | null;
}

export interface ICertifiedMetric {
    id: number;
    name: string;
    area: string | null;
    measures: ICertifiedMeasure[];
}

export interface ICertifications {
    metrics: ICertifiedMetric[];
    // In Claude Data's list, matching no measure
    unmatched_queries: Array<{
        query_id: string;
        title: string;
        description: string | null;
    }>;
    imported_at: number | null;
}

// What a measure's row is filed under: needing review comes first, then how
// it compares with Claude Data
export type CertificationStanding =
    | 'both'
    | 'different'
    | 'athena_only'
    | 'claude_only'
    | 'needs_review'
    | 'none';

export const STANDING_LABELS: Record<CertificationStanding, string> = {
    both: 'Certified in both',
    different: 'Different',
    athena_only: 'Only in Athena',
    claude_only: 'Only in Claude Data',
    needs_review: 'Needs review',
    none: 'Not certified',
};

// The dictionary's pill colors, reused
export const STANDING_COLOR: Record<CertificationStanding, string> = {
    both: 'confirmed',
    different: 'blocked',
    athena_only: 'needs_review',
    claude_only: 'draft',
    needs_review: 'draft',
    none: '',
};

export function getStanding(measure: ICertifiedMeasure): CertificationStanding {
    return measure.state === 'needs_review' ? 'needs_review' : measure.match;
}

// How the measure's SQL fills in Claude Data's filters, in words
export function describeFilters(filters: Record<string, string>) {
    return Object.entries(filters)
        .map(
            ([name, value]) => `${name} ${value ? `"${value}"` : 'left blank'}`
        )
        .join(', ');
}

// What to paste into Claude to certify a measure's query there
export function getClaudePrompt(
    metricName: string,
    measureLabel: string,
    sqlQuery: string
) {
    return [
        `Certify this query in Claude Data as "${measureLabel}".`,
        `Description: Dictionary: ${metricName} › ${measureLabel}`,
        'It was signed off in Athena. Keep the SQL exactly as it is.',
        '```sql\n' + sqlQuery.trim() + '\n```',
    ].join('\n\n');
}

// Longer prompts are only copied, as a link can't carry them
const MAX_LINK_PROMPT = 6000;

export function getClaudeLink(prompt: string) {
    const encoded = encodeURIComponent(prompt);
    return encoded.length <= MAX_LINK_PROMPT
        ? `https://claude.ai/new?q=${encoded}`
        : 'https://claude.ai/new';
}
