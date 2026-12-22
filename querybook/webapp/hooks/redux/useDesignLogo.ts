import { useSelector } from 'react-redux';

import { getThemeConfig } from 'const/themes';
import { IStoreState } from 'redux/store/types';

/** The logo of the design system the current theme comes from, if it has one. */
export function useDesignLogo(): string | undefined {
    return useSelector(
        (state: IStoreState) =>
            getThemeConfig(state.user.computedSettings.theme).logo
    );
}
