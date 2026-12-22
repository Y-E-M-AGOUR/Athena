import chartPalettes from 'config/chart_palettes.yaml';
import userSettingsConfig from 'config/user_setting.yaml';
import {
    CHART_TEXT_SIZE,
    getChartStyle,
    getSeriesColorIndex,
} from 'const/chartStyle';
import { THEMES } from 'const/themes';

const settings = {
    theme: 'pursuit-light',
    chart_palette: 'match-theme',
    chart_gridlines: 'value-axis',
    chart_text_size: 'medium',
};

test('every option in the settings exists, and the reverse', () => {
    const { chart_palette: palette, chart_text_size: size } =
        userSettingsConfig;
    expect(palette.options).toEqual([
        'match-theme',
        ...Object.keys(chartPalettes),
    ]);
    expect(palette.default).toBe('match-theme');
    expect(size.options).toEqual(Object.keys(CHART_TEXT_SIZE));
});

test('every color is #rrggbb, and dark lists the same names as light', () => {
    for (const { light, dark } of Object.values(chartPalettes)) {
        for (const { color } of [...light, ...(dark ?? [])]) {
            expect(color).toMatch(/^#[0-9a-f]{6}$/);
        }
        if (dark) {
            expect(dark.map((c) => c.name)).toEqual(light.map((c) => c.name));
        }
    }
});

test('dark themes use the dark colors, or light when there are none', () => {
    const dark = { ...settings, theme: 'pursuit-dark' };
    expect(getChartStyle(settings).palette).toBe(chartPalettes.pursuit.light);
    expect(getChartStyle(dark).palette).toBe(chartPalettes.pursuit.dark);
    expect(getChartStyle({ ...dark, chart_palette: 'classic' }).palette).toBe(
        chartPalettes.classic.light
    );
});

test("match-theme uses a design's own colors, and a picked palette wins", () => {
    const chartColors = [{ name: 'green', color: '#0b6e4f' }];
    THEMES['acme-light'] = { ...THEMES['pursuit-light'], chartColors };
    const acme = { ...settings, theme: 'acme-light' };
    expect(getChartStyle(acme).palette).toBe(chartColors);
    expect(getChartStyle({ ...acme, chart_palette: 'classic' }).palette).toBe(
        chartPalettes.classic.light
    );
    delete THEMES['acme-light'];
});

test('getSeriesColorIndex', () => {
    // The first drawn column gets the first color, wherever the x axis is
    expect(getSeriesColorIndex(1, 0, undefined, 8)).toBe(0);
    expect(getSeriesColorIndex(0, 2, undefined, 8)).toBe(0);
    expect(getSeriesColorIndex(3, 2, undefined, 8)).toBe(2);
    expect(getSeriesColorIndex(1, 0, 5, 8)).toBe(5);
    // Picked from a 16-color palette, now showing an 8-color one
    expect(getSeriesColorIndex(1, 0, 13, 8)).toBe(5);
});
