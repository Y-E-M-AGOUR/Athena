// What Ask Claude found for a question, and the text it hands to Claude.
export interface IAskMeasure {
    key: string;
    label: string;
    definition: string | null;
    certified: boolean;
    // Only for certified measures
    sql_query: string | null;
    // Whether its name shares a word with the question
    matches: boolean;
}

export interface IAskMetric {
    id: number;
    name: string;
    area: string;
    definition: string | null;
    population: string | null;
    caveats: string | null;
    tables: Array<{ table_name: string; columns: string[] }>;
    measures: IAskMeasure[];
}

export interface IAskContext {
    metrics: IAskMetric[];
    prompt: string;
}

export interface IHomeChange {
    kind: 'dictionary' | 'certification' | 'fix';
    by: string;
    at: number;
    what: string;
    name: string;
    metric_id: number | null;
}

export interface IHomeSummary {
    // Left out when the environment has no dictionary, or it can't be read
    dictionary: {
        metrics: number;
        measures: number;
        certified: number;
        needs_review: number;
    } | null;
    quality: {
        checks: number;
        failing_checks: number;
        flagged: number;
        fixed_this_month: number;
        // The checks with the most flagged records
        top: Array<{
            id: number;
            name: string;
            owner_team: string | null;
            flagged: number;
        }>;
    };
    // How much of Who can edit is filled in
    access: { teams: number; fields: number };
    changes: IHomeChange[];
}

// A definition's first paragraph, for one line in a list. Definitions are
// written in Markdown.
export function getFirstLine(text: string | null) {
    return (text ?? '')
        .trim()
        .split('\n')[0]
        .replace(/\*\*|`/g, '');
}

export interface ICertifiedAnswer {
    metric: IAskMetric;
    measure: IAskMeasure;
}

// The certified measures that may already answer the question: the ones
// whose name matches it first, then the rest of what was found.
export function getCertifiedAnswers(context: IAskContext): ICertifiedAnswer[] {
    const answers = context.metrics.flatMap((metric) =>
        metric.measures
            .filter((measure) => measure.certified)
            .map((measure) => ({ metric, measure }))
    );
    return [
        ...answers.filter((answer) => answer.measure.matches),
        ...answers.filter((answer) => !answer.measure.matches),
    ];
}
