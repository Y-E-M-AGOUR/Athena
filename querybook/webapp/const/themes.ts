// Athena colour themes. Each id here must also be an option of `theme` in
// config/user_setting.yaml, and (except pursuit-light) have a
// `body.<id>-theme` block in stylesheets/_variables.scss. Themes from the design
// files in plugins/design_systems/ are added to them.
//
// The CSS variables carry the interface colours. Chart.js and the code editor
// can't read CSS variables, so the few colours they need live here.
import type { IChartColor } from 'const/chartStyle';
import { getDefaultDesignTheme, getDesignThemes } from 'const/designSystems';

type RGB = [number, number, number];

export interface IThemeConfig {
    dark: boolean;
    chartText: RGB;
    chartFill: string;
    chartTooltip: string;
    // Set by design files only
    chartColors?: IChartColor[];
    logo?: string;
    baseClass?: string;
}

// Its colors are the plain `body` variables, so it has no class
const BASE_THEME = 'pursuit-light';

export const DEFAULT_THEME =
    getDefaultDesignTheme(__DESIGN_SYSTEMS__) ?? BASE_THEME;

const lightChart = {
    chartFill: 'rgba(30, 30, 30, 0.06)',
};
const darkChart = {
    chartFill: 'rgba(255, 255, 255, 0.08)',
};

export const THEMES: Record<string, IThemeConfig> = {
    'pursuit-light': {
        dark: false,
        chartText: [68, 68, 68],
        chartTooltip: 'rgba(255, 255, 255, 0.95)',
        ...lightChart,
    },
    'pursuit-dark': {
        dark: true,
        chartText: [230, 230, 230],
        chartTooltip: 'rgba(30, 30, 30, 0.95)',
        ...darkChart,
    },
    paper: {
        dark: false,
        chartText: [30, 30, 30],
        chartTooltip: 'rgba(255, 255, 255, 0.95)',
        ...lightChart,
    },
    graphite: {
        dark: true,
        chartText: [212, 212, 212],
        chartTooltip: 'rgba(38, 38, 38, 0.95)',
        ...darkChart,
    },
    'high-contrast': {
        dark: false,
        chartText: [0, 0, 0],
        chartTooltip: 'rgba(255, 255, 255, 0.98)',
        ...lightChart,
    },
    ...getDesignThemes(__DESIGN_SYSTEMS__),
};

export function getThemeConfig(theme: string): IThemeConfig {
    return THEMES[theme] ?? THEMES[DEFAULT_THEME];
}

export function getThemeClassName(theme: string): string {
    if (theme === BASE_THEME) {
        return '';
    }
    const baseClass = THEMES[theme]?.baseClass;
    return `${theme}-theme` + (baseClass ? ` ${baseClass}` : '');
}

/** The same theme in the other mode, e.g. pursuit-dark for pursuit-light. */
export function getOppositeTheme(theme: string): string | undefined {
    const opposite = theme.endsWith('-dark')
        ? theme.replace(/-dark$/, '-light')
        : theme.replace(/-light$/, '-dark');
    return opposite !== theme && opposite in THEMES ? opposite : undefined;
}
