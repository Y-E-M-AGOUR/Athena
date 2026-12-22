// How charts look: the palettes in config/chart_palettes.yaml and the choices
// on the Charts tab of the user settings.
import chartPalettes from 'config/chart_palettes.yaml';
import { getThemeConfig } from 'const/themes';

export interface IChartColor {
    name: string;
    color: string;
}

// For the default option, match-theme, when the theme has no chart colors
const BASE_CHART_PALETTE = 'pursuit';

export type ChartGridlines = 'value-axis' | 'both' | 'none';

export const CHART_TEXT_SIZE: Record<string, number> = {
    small: 12,
    medium: 14,
    large: 17,
};

export interface IChartStyle {
    palette: IChartColor[];
    gridlines: ChartGridlines;
    textSize: number;
}

export function getChartStyle(settings: Record<string, string>): IChartStyle {
    const theme = getThemeConfig(settings.theme);
    const picked = chartPalettes[settings.chart_palette];
    const { light, dark } = picked ?? chartPalettes[BASE_CHART_PALETTE];
    const palette = theme.dark ? dark ?? light : light;
    return {
        palette: picked ? palette : theme.chartColors ?? palette,
        gridlines: settings.chart_gridlines as ChartGridlines,
        textSize:
            CHART_TEXT_SIZE[settings.chart_text_size] ?? CHART_TEXT_SIZE.medium,
    };
}

/**
 * The palette index of a chart column: the one picked for it, or its place
 * among the columns that are drawn. A picked index can come from a longer
 * palette than the current one, so it wraps.
 */
export function getSeriesColorIndex(
    columnIdx: number,
    xAxisIdx: number,
    picked: number | undefined,
    paletteSize: number
): number {
    const place = columnIdx > xAxisIdx ? columnIdx - 1 : columnIdx;
    return (picked ?? place) % paletteSize;
}

/** `#rrggbb` with 25% opacity, for areas and bubbles that overlap. */
export function translucent(color: string): string {
    return `${color}40`;
}
