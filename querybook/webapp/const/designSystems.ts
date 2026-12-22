// Turns the design files in plugins/design_systems/ into themes. Each file
// gives a few colors per mode. The rest of the interface's shades are mixed
// from them, in the same steps as the Pursuit themes.
import type { IChartColor } from 'const/chartStyle';
import type { IThemeConfig } from 'const/themes';

type RGB = [number, number, number];
type Mode = 'light' | 'dark';

export interface IDesignMode {
    background: string;
    text: string;
    accent: string;
    charts?: IChartColor[];
    // Any CSS variable from stylesheets/_variables.scss, without the dashes
    variables?: Record<string, string>;
}

export interface IDesignSystem {
    id: string;
    default?: boolean;
    logo?: string;
    fonts: {
        body?: string;
        heading?: string;
        code?: string;
        files: Array<{ family: string; src: string; weight?: string | number }>;
    };
    light?: IDesignMode;
    dark?: IDesignMode;
}

// How far each shade sits from the background towards the text color
const SHADES: Record<string, number> = {
    'color-primary': 0,
    'color-primary-0': 0.025,
    'color-primary-1': 0.045,
    'color-primary-2': 0.07,
    'color-primary-3': 0.11,
    'color-primary-4': 0.2,
    'color-primary-5': 0.33,
    'color-invert-5': 0.66,
    'color-invert-4': 0.71,
    'color-invert-3': 0.78,
    'color-invert-2': 0.86,
    'color-invert-1': 0.95,
    'color-invert': 1,
};

const FONT_VARIABLES = [
    ['font-sans-serif', 'body', 'var(--font-system)'],
    ['font-accent', 'heading', 'var(--font-sans-serif)'],
    ['font-monospace', 'code', 'monospace'],
] as const;

function toRgb(hex: string): RGB {
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
}

function mix(from: string, to: string, weight: number): string {
    const [a, b] = [toRgb(from), toRgb(to)];
    return `rgb(${a
        .map((value, i) => Math.round(value + (b[i] - value) * weight))
        .join(', ')})`;
}

function rgba(hex: string, alpha: number): string {
    return `rgba(${toRgb(hex).join(', ')}, ${alpha})`;
}

function getVariables(
    { background, text, accent, variables }: IDesignMode,
    fonts: IDesignSystem['fonts']
): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [name, weight] of Object.entries(SHADES)) {
        result[name] = mix(background, text, weight);
    }
    result['color-accent'] = accent;
    result['color-accent-dark'] = mix(accent, text, 0.2);
    result['color-accent-darkest'] = mix(accent, text, 0.4);
    result['color-accent-light'] = mix(background, accent, 0.3);
    result['color-accent-lightest'] = mix(background, accent, 0.14);
    result['color-accent-lightest-0'] = mix(background, accent, 0.07);
    result['color-accent-transp-lightest'] = rgba(accent, 0.22);
    result['color-accent-transp-lightest-0'] = rgba(accent, 0.11);
    for (const [name, key, fallback] of FONT_VARIABLES) {
        if (fonts[key]) {
            result[name] = `'${fonts[key]}', ${fallback}`;
        }
    }
    return { ...result, ...variables };
}

function getModes(design: IDesignSystem): Array<[string, Mode, IDesignMode]> {
    return (['light', 'dark'] as const)
        .filter((mode) => design[mode])
        .map((mode) => [`${design.id}-${mode}`, mode, design[mode]]);
}

export function getDesignThemes(
    designs: IDesignSystem[]
): Record<string, IThemeConfig> {
    const themes: Record<string, IThemeConfig> = {};
    for (const design of designs) {
        for (const [themeId, mode, colors] of getModes(design)) {
            const dark = mode === 'dark';
            themes[themeId] = {
                dark,
                chartText: toRgb(colors.text),
                chartFill: rgba(colors.text, dark ? 0.08 : 0.06),
                chartTooltip: rgba(colors.background, 0.95),
                chartColors: colors.charts,
                logo: design.logo,
                // The status colors shared by every dark theme
                baseClass: dark ? 'dark-design' : undefined,
            };
        }
    }
    return themes;
}

export function getDesignCss(designs: IDesignSystem[]): string {
    const rules: string[] = [];
    for (const design of designs) {
        for (const { family, src, weight } of design.fonts.files) {
            rules.push(
                `@font-face { font-family: '${family}'; src: url("${src}"); ` +
                    `font-weight: ${weight ?? 'normal'}; font-display: swap; }`
            );
        }
        for (const [themeId, , colors] of getModes(design)) {
            const body = Object.entries(getVariables(colors, design.fonts))
                .map(([name, value]) => `--${name}: ${value};`)
                .join(' ');
            // Twice, so it wins over .dark-design wherever its styles load
            rules.push(`body.${themeId}-theme.${themeId}-theme { ${body} }`);
        }
    }
    return rules.join('\n');
}

/** The theme new users start on, when a design file says `default: true`. */
export function getDefaultDesignTheme(
    designs: IDesignSystem[]
): string | undefined {
    const design = designs.find((d) => d.default);
    return design && getModes(design)[0][0];
}
