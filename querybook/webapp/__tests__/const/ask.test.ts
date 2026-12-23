import {
    getCertifiedAnswers,
    getFirstLine,
    IAskContext,
    IAskMeasure,
} from 'const/ask';

function measure(
    key: string,
    certified: boolean,
    matches: boolean
): IAskMeasure {
    return {
        key,
        label: key,
        definition: null,
        certified,
        sql_query: certified ? 'SELECT 1' : null,
        matches,
    };
}

function context(measures: IAskMeasure[][]): IAskContext {
    return {
        metrics: measures.map((list, index) => ({
            id: index + 1,
            name: `Metric ${index + 1}`,
            area: 'Program',
            definition: null,
            population: null,
            caveats: null,
            tables: [],
            measures: list,
        })),
        prompt: '',
    };
}

describe('getCertifiedAnswers', () => {
    it('lists certified measures, the ones named in the question first', () => {
        const answers = getCertifiedAnswers(
            context([
                [measure('other', true, false), measure('draft', false, true)],
                [measure('asked', true, true)],
            ])
        );

        expect(
            answers.map((answer) => [answer.metric.id, answer.measure.key])
        ).toEqual([
            [2, 'asked'],
            [1, 'other'],
        ]);
    });

    it('is empty when nothing found is certified', () => {
        expect(
            getCertifiedAnswers(context([[measure('draft', false, true)]]))
        ).toEqual([]);
    });
});

describe('getFirstLine', () => {
    it('keeps the first paragraph without its Markdown marks', () => {
        expect(
            getFirstLine('From **0** to `ten_max`.\n\nA second paragraph.')
        ).toBe('From 0 to ten_max.');
    });

    it('is empty for a missing definition', () => {
        expect(getFirstLine(null)).toBe('');
    });
});
