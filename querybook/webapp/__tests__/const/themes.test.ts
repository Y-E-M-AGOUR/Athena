import userSettingsConfig from 'config/user_setting.yaml';
import {
    DEFAULT_THEME,
    getOppositeTheme,
    getThemeClassName,
    THEMES,
} from 'const/themes';

test('every theme option in the settings has a theme, and the reverse', () => {
    const { options, default: defaultTheme } = userSettingsConfig.theme;
    expect([...options].sort()).toEqual(Object.keys(THEMES).sort());
    expect(defaultTheme).toBe(DEFAULT_THEME);
});

test('getThemeClassName', () => {
    expect(getThemeClassName('pursuit-light')).toBe('');
    expect(getThemeClassName('pursuit-dark')).toBe('pursuit-dark-theme');
    expect(getThemeClassName('high-contrast')).toBe('high-contrast-theme');
});

test('getOppositeTheme', () => {
    expect(getOppositeTheme('pursuit-light')).toBe('pursuit-dark');
    expect(getOppositeTheme('pursuit-dark')).toBe('pursuit-light');
    expect(getOppositeTheme('graphite')).toBeUndefined();
});
