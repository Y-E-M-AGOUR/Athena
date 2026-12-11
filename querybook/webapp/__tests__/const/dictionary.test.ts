import { describeChange, IMetricChange } from 'const/dictionary';

function change(field: string, newValue: string = null): IMetricChange {
    return {
        id: 1,
        uid: 1,
        created_at: 0,
        field,
        old_value: null,
        new_value: newValue,
    };
}

describe('describeChange', () => {
    test.each([
        [change('owner'), 'Owner edited'],
        [change('status', 'confirmed'), 'Status set to Confirmed'],
        [change('measure:Placed:added'), 'Measure added: Placed'],
        [change('measure:Placed:removed'), 'Measure removed: Placed'],
        // Measure names can contain colons
        [change('measure:Rate: L3:sql_query'), 'Rate: L3: SQL edited'],
    ])('%j', (input, expected) => {
        expect(describeChange(input)).toBe(expected);
    });
});
