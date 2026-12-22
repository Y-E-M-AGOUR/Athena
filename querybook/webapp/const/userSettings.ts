import settingsFile from 'config/user_setting.yaml';
import { DEFAULT_THEME, THEMES } from 'const/themes';

/** config/user_setting.yaml, plus the themes of the installed designs. */
export const userSettingsConfig: typeof settingsFile = {
    ...settingsFile,
    theme: {
        ...settingsFile.theme,
        default: DEFAULT_THEME,
        options: Object.keys(THEMES),
    },
};
