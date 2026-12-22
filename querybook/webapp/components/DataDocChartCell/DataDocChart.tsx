import { Chart, ChartOptions } from 'chart.js';
import 'chartjs-adapter-moment';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import React, { MutableRefObject, useMemo } from 'react';
import { Bar, Bubble, Doughnut, Line, Pie, Scatter } from 'react-chartjs-2';
import { useSelector } from 'react-redux';

import { IDataChartCellMeta } from 'const/datadoc';
import { ChartScaleType, chartTypeToAllowedAxisType } from 'const/dataDocChart';
import { getThemeConfig } from 'const/themes';
import { useChartStyle } from 'hooks/redux/useChartStyle';
import { processChartJSData } from 'lib/chart/chart-data-processing';
import { mapMetaToChartOptions } from 'lib/chart/chart-meta-processing';
import {
    getAutoDetectedScaleType,
    getDefaultScaleType,
} from 'lib/chart/chart-utils';
import { isCellValNull } from 'lib/query-result/helper';
import { IStoreState } from 'redux/store/types';

import { DataDocChartWrapper } from './DataDocChartWrapper';

interface IDataDocChartProps {
    meta: IDataChartCellMeta;
    data?: any[][];
    chartJSOptions?: ChartOptions;
    chartJSRef?: MutableRefObject<Chart>;
}

Chart.registry.remove(ChartDataLabels);

const useChartScale = (meta: IDataChartCellMeta, data?: any[][]) => {
    const chartType = meta?.chart?.type;
    const { x: allowedXAxisType, y: allowedYAxisType } = useMemo(
        () => chartTypeToAllowedAxisType[chartType] ?? { x: [], y: [] },
        [chartType]
    );

    const xScale = meta?.chart?.x_axis?.scale;
    const xIndex = meta?.chart?.x_axis?.col_idx;
    const xAxesScaleType: ChartScaleType = React.useMemo(() => {
        if (xScale != null && allowedXAxisType.includes(xScale)) {
            return xScale;
        } else if (data?.length < 2) {
            // no data
            return null;
        }

        if (allowedXAxisType.length === 1) {
            // If there is only 1 allowed scale type then return immediately
            return allowedXAxisType[0];
        }

        let defaultScale: ChartScaleType = null;
        for (let i = 1; i < data.length; i++) {
            const row = data[i];
            if (!isCellValNull(row?.[xIndex])) {
                defaultScale = getDefaultScaleType(row?.[xIndex]);
                break;
            }
        }

        // since chart js's linear chart has very awkward scale display
        // use category whenever possible
        defaultScale = defaultScale === 'linear' ? 'category' : defaultScale;

        // If the configured scale is not allowed, then just pick the first
        // one from the allowed axis type
        return getAutoDetectedScaleType(allowedXAxisType, defaultScale);
    }, [data, xIndex, xScale, allowedXAxisType]);

    const yScale = meta?.chart?.y_axis?.scale;
    const ySeries = meta?.chart?.y_axis?.series;
    const yAxesScaleType = React.useMemo(() => {
        if (yScale != null && allowedYAxisType.includes(yScale)) {
            return yScale;
        } else if (data?.length < 2) {
            return null;
        }

        if (allowedYAxisType.length === 1) {
            // If there is only 1 allowed scale type then return immediately
            return allowedYAxisType[0];
        }

        for (let i = 1; i < data.length; i++) {
            for (const [j, val] of data[i].entries()) {
                if (
                    !ySeries?.[j]?.hidden &&
                    j !== xIndex &&
                    !isCellValNull(val)
                ) {
                    return getAutoDetectedScaleType(
                        allowedYAxisType,
                        getDefaultScaleType(val)
                    );
                }
            }
        }
        return null;
    }, [data, yScale, ySeries, xIndex, allowedYAxisType]);
    return [xAxesScaleType, yAxesScaleType];
};

export const DataDocChart = React.memo<IDataDocChartProps>(
    ({ meta, data = [], chartJSOptions = {}, chartJSRef }) => {
        const theme = useSelector(
            (state: IStoreState) => state.user.computedSettings.theme
        );

        const chartStyle = useChartStyle();

        // A layout effect, so the defaults are set before the chart is drawn
        React.useLayoutEffect(() => {
            Chart.defaults.color = `rgb(${getThemeConfig(theme).chartText})`;
            Chart.defaults.font = {
                family: getComputedStyle(document.body).getPropertyValue(
                    '--font-sans-serif'
                ),
                size: chartStyle.textSize,
                style: 'normal',
                weight: undefined,
                lineHeight: 1.2,
            };
            Chart.defaults.plugins.filler.propagate = true;
        }, [theme, chartStyle.textSize]);

        const [xAxesScaleType, yAxesScaleType] = useChartScale(meta, data);
        const chartData = processChartJSData(
            data,
            meta,
            theme,
            chartStyle.palette,
            xAxesScaleType,
            yAxesScaleType
        );
        const combinedChartJSOptions = useMemo(
            () => ({
                ...mapMetaToChartOptions(
                    meta,
                    theme,
                    chartStyle,
                    xAxesScaleType,
                    yAxesScaleType
                ),
                ...chartJSOptions,
            }),
            [
                meta,
                theme,
                chartStyle,
                xAxesScaleType,
                yAxesScaleType,
                chartJSOptions,
            ]
        );

        const chartProps = {
            data: chartData,
            plugins: [ChartDataLabels],
            options: combinedChartJSOptions,
            ref: chartJSRef,
        };
        let chartDOM = null;
        if (meta.chart.type === 'line' || meta.chart.type === 'area') {
            chartDOM = <Line {...chartProps} />;
        } else if (
            meta.chart.type === 'bar' ||
            meta.chart.type === 'histogram'
        ) {
            chartDOM = <Bar {...chartProps} />;
        } else if (meta.chart.type === 'pie') {
            chartDOM = <Pie {...chartProps} />;
        } else if (meta.chart.type === 'doughnut') {
            chartDOM = <Doughnut {...chartProps} />;
        } else if (meta.chart.type === 'scatter') {
            chartDOM = <Scatter {...chartProps} />;
        } else if (meta.chart.type === 'bubble') {
            chartDOM = <Bubble {...chartProps} />;
        }

        return (
            <DataDocChartWrapper size={meta.visual.size}>
                {chartDOM}
            </DataDocChartWrapper>
        );
    }
);
