import { describeChange } from 'const/dictionary';

describe('describeChange', () => {
    test.each([
        ['owner', 'Owner edited'],
        ['source_of_truth', 'Source of truth edited'],
        ['status', 'Status set to Needs review'],
        ['added', 'Metric added'],
        ['measures', 'Measures reordered'],
        ['measure:Placed:added', 'Measure added: Placed'],
        ['measure:Placed:removed', 'Measure removed: Placed'],
        // Measure names can contain colons
        ['measure:Rate: L3:sql_query', 'Rate: L3: SQL edited'],
    ])('%s', (change, expected) => {
        expect(describeChange(change, 'needs_review')).toBe(expected);
    });
});
