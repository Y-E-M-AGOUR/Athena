import { useMemo } from 'react';

import { getChartStyle, IChartStyle } from 'const/chartStyle';
import { useShallowSelector } from 'hooks/redux/useShallowSelector';
import { IStoreState } from 'redux/store/types';

export function useChartStyle(): IChartStyle {
    const settings = useShallowSelector(({ user }: IStoreState) => ({
        theme: user.computedSettings.theme,
        chart_palette: user.computedSettings.chart_palette,
        chart_gridlines: user.computedSettings.chart_gridlines,
        chart_text_size: user.computedSettings.chart_text_size,
    }));
    return useMemo(() => getChartStyle(settings), [settings]);
}
