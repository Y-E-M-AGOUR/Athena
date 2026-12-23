import {
    describeFilters,
    getClaudeLink,
    getClaudePrompt,
    getStanding,
    ICertifiedMeasure,
} from 'const/certification';

function measure(values: Partial<ICertifiedMeasure>): ICertifiedMeasure {
    return {
        key: 'placed',
        label: 'Placed',
        has_sql: true,
        state: 'none',
        certified_by: null,
        certified_at: null,
        certified_sql: null,
        match: 'none',
        claude_query: null,
        ...values,
    };
}

describe('getStanding', () => {
    it('files a measure under how it compares with Claude Data', () => {
        expect(
            getStanding(measure({ state: 'certified', match: 'both' }))
        ).toBe('both');
        expect(getStanding(measure({ match: 'claude_only' }))).toBe(
            'claude_only'
        );
        expect(getStanding(measure({}))).toBe('none');
    });

    it('puts a measure whose SQL changed under needs review, even when Claude Data lists it', () => {
        expect(
            getStanding(
                measure({ state: 'needs_review', match: 'claude_only' })
            )
        ).toBe('needs_review');
        expect(
            getStanding(measure({ state: 'needs_review', match: 'none' }))
        ).toBe('needs_review');
    });
});

describe('describeFilters', () => {
    it('says what each filter is filled in with', () => {
        expect(describeFilters({ group: 'none', city: '' })).toBe(
            'group "none", city left blank'
        );
        expect(describeFilters({})).toBe('');
    });
});

describe('getClaudeLink', () => {
    const prompt = getClaudePrompt(
        'Employment',
        'Placed',
        'SELECT COUNT(*) FROM placements;\n'
    );

    it('opens Claude with the request to certify the query as it is', () => {
        const link = new URL(getClaudeLink(prompt));
        expect(link.origin + link.pathname).toBe('https://claude.ai/new');
        expect(link.searchParams.get('q')).toBe(prompt);
        expect(prompt).toContain('"Placed"');
        expect(prompt).toContain('SELECT COUNT(*) FROM placements;');
    });

    it('leaves a request too long for a link to be pasted instead', () => {
        expect(getClaudeLink(prompt + 'x'.repeat(7000))).toBe(
            'https://claude.ai/new'
        );
    });
});
