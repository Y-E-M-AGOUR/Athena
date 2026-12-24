import {
    formatShare,
    getSlackMessage,
    groupByMetric,
    IQualityCheck,
    NO_METRIC,
    summarize,
} from 'const/quality';

function check(
    values: Partial<IQualityCheck>,
    failing?: number,
    total: number = null,
    error: string = null
): IQualityCheck {
    return {
        id: 1,
        key: 'k',
        name: 'Left with no leave date',
        description: null,
        metric_name: null,
        severity: 'figure',
        owner_team: null,
        suggested_fix: null,
        sql_query: 'select 1',
        total_sql: null,
        fix_table: null,
        fix_key: null,
        fix_columns: [],
        runs:
            failing === undefined
                ? []
                : [
                      {
                          id: 1,
                          run_at: 1,
                          run_by: 'Ana',
                          error,
                          failing_count: error ? null : failing,
                          total_count: error ? null : total,
                      },
                  ],
        ...values,
    };
}

describe('summarize', () => {
    it('counts flagged records and the share that pass', () => {
        const summary = summarize([
            check({}, 5, 100),
            check({}, 0, 100),
            // No total, so it can't count towards the share
            check({}, 7),
            check({}),
            check({}, 3, 10, 'refused'),
        ]);

        expect(summary).toEqual({
            flagged: 12,
            failing: 2,
            notRun: 1,
            failed: 1,
            passing: 0.975,
        });
    });

    it('has no share when no check says how many records it looked at', () => {
        expect(summarize([check({}, 7)]).passing).toBeNull();
    });

    it('never lets one check flag more than it looked at', () => {
        expect(summarize([check({}, 12, 10)]).passing).toBe(0);
    });
});

describe('groupByMetric', () => {
    it('puts the metric with the most flagged records first', () => {
        const groups = groupByMetric([
            check({ metric_name: 'Attendance' }, 2, 10),
            check({ metric_name: 'Jobs' }, 4, 10),
            check({ metric_name: 'Jobs' }, 1, 10),
            check({}, 0, 10),
        ]);

        expect(groups.map((g) => [g.name, g.flagged, g.checks.length])).toEqual(
            [
                ['Jobs', 5, 2],
                ['Attendance', 2, 1],
                [NO_METRIC, 0, 1],
            ]
        );
    });
});

describe('formatShare', () => {
    it.each([
        [1, '100%'],
        [0.9996, '99%+'],
        [0.974, '97%'],
        [0.004, '<1%'],
        [0, '0%'],
    ])('shows %s as %s', (share, text) => {
        expect(formatShare(share)).toBe(text);
    });
});

describe('getSlackMessage', () => {
    const link = 'https://athena.example.org/demo/dictionary/quality/?check=1';

    it('gives the counts, the reason, the fix and the link', () => {
        const message = getSlackMessage(
            check(
                {
                    metric_name: 'Completion',
                    owner_team: 'Coaches',
                    description: 'They still count as enrolled.',
                    suggested_fix: 'Enter the last day attended.',
                },
                4,
                120
            ),
            link
        );

        expect(message).toBe(
            [
                '*Data quality: Left with no leave date*',
                'For: Coaches',
                'Flagged: 4 of 120 records. This affects Completion.',
                'Why it matters: They still count as enrolled.',
                'Suggested fix: Enter the last day attended.',
                `See the records in Athena: ${link}`,
            ].join('\n')
        );
    });

    it('leaves out what the check does not have', () => {
        expect(getSlackMessage(check({}, 1), link)).toBe(
            [
                '*Data quality: Left with no leave date*',
                'Flagged: 1 record.',
                `See the records in Athena: ${link}`,
            ].join('\n')
        );
        expect(getSlackMessage(check({}), link)).toContain(
            'It has not run yet.'
        );
        expect(getSlackMessage(check({}, 3, 10, 'refused'), link)).toContain(
            "Its last run couldn't finish."
        );
        expect(getSlackMessage(check({}, 1204, 30000), link)).toContain(
            'Flagged: 1,204 of 30,000 records.'
        );
    });
});
