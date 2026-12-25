import {
    formatShare,
    getSuggestion,
    CHECK_TEMPLATES,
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
        slack_channel: null,
        alerted_at: null,
        alerted_by: null,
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

describe('getSuggestion', () => {
    const fixes = { fix_columns: ['left_on', 'Status'] };

    it('reads the suggested value of each column the check can fix', () => {
        expect(
            getSuggestion(
                fixes,
                ['id', 'suggested_left_on', 'SUGGESTED_STATUS', 'suggested_x'],
                [7, '2026-02-10', 'left', 'ignored']
            )
        ).toEqual({ left_on: '2026-02-10', Status: 'left' });
    });

    it('leaves out a column with nothing suggested', () => {
        expect(
            getSuggestion(fixes, ['id', 'suggested_left_on'], [7, null])
        ).toEqual({});
        expect(getSuggestion(fixes, ['id'], [7])).toEqual({});
    });
});

describe('CHECK_TEMPLATES', () => {
    const build = (key: string, extra = '') =>
        CHECK_TEMPLATES.find((template) => template.key === key).build(
            'main.people',
            'city',
            extra
        );

    it('writes a query that finds the records and one that counts them', () => {
        expect(build('missing')).toEqual({
            name: 'main.people: no city',
            description: 'city is empty on these records.',
            sql_query: 'select * from main.people where city is null',
            total_sql: 'select count(*) from main.people',
        });
    });

    it('quotes the allowed values', () => {
        expect(build('allowed', "Lima, O'Higgins ,").sql_query).toBe(
            "select * from main.people where city not in ('Lima', 'O''Higgins')"
        );
    });

    it('splits where a link points into its table and column', () => {
        expect(build('orphan', 'main.city.name').sql_query).toBe(
            'select t.* from main.people t where t.city is not null and not exists (select 1 from main.city o where o.name = t.city)'
        );
    });

    it('writes one statement that reads, for every template', () => {
        for (const template of CHECK_TEMPLATES) {
            const { sql_query: query, total_sql: total } = template.build(
                'main.people',
                'city',
                'main.city.name'
            );
            for (const sql of [query, total]) {
                expect(sql).toMatch(/^select /);
                expect(sql).not.toContain(';');
            }
        }
    });
});
