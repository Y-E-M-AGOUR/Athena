import { isFeatureNew, NEW_FOR_DAYS, WHATS_NEW } from 'const/whatsNew';
import {
    applySavedShowWhatsNew,
    isShowingWhatsNew,
    setShowWhatsNew,
} from 'ui/WhatsNew/WhatsNew';

const DAY_MS = 24 * 60 * 60 * 1000;

test('every entry has a valid date', () => {
    for (const date of Object.values(WHATS_NEW)) {
        expect(Number.isNaN(Date.parse(date))).toBe(false);
    }
});

test('a feature is new for NEW_FOR_DAYS days after it ships', () => {
    const shipped = Date.parse(WHATS_NEW['pursuit-themes']);
    expect(isFeatureNew('pursuit-themes', shipped)).toBe(true);
    expect(
        isFeatureNew('pursuit-themes', shipped + NEW_FOR_DAYS * DAY_MS - 1)
    ).toBe(true);
    expect(
        isFeatureNew('pursuit-themes', shipped + NEW_FOR_DAYS * DAY_MS)
    ).toBe(false);
});

describe("Show what's new", () => {
    beforeEach(() => window.localStorage.clear());

    test('is on until the user turns it off, and stays off', () => {
        applySavedShowWhatsNew();
        expect(isShowingWhatsNew()).toBe(true);

        setShowWhatsNew(false);
        applySavedShowWhatsNew();
        expect(isShowingWhatsNew()).toBe(false);

        setShowWhatsNew(true);
        applySavedShowWhatsNew();
        expect(isShowingWhatsNew()).toBe(true);
    });

    test('still works when the browser blocks storage', () => {
        const getItem = jest
            .spyOn(Storage.prototype, 'getItem')
            .mockImplementation(() => {
                throw new Error('blocked');
            });
        const setItem = jest
            .spyOn(Storage.prototype, 'setItem')
            .mockImplementation(() => {
                throw new Error('blocked');
            });

        expect(() => applySavedShowWhatsNew()).not.toThrow();
        expect(isShowingWhatsNew()).toBe(true);
        setShowWhatsNew(false);
        expect(isShowingWhatsNew()).toBe(false);

        getItem.mockRestore();
        setItem.mockRestore();
    });
});
