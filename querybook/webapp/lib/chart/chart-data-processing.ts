import {
    BarControllerDatasetOptions,
    ChartData,
    ChartDataset,
    FillerControllerDatasetOptions,
} from 'chart.js';

import {
    getSeriesColorIndex,
    IChartColor,
    translucent,
} from 'const/chartStyle';
import { IDataChartCellMeta } from 'const/datadoc';
import { ChartScaleType } from 'const/dataDocChart';
import { getThemeConfig } from 'const/themes';

function processDataPoint(val: any, scale: ChartScaleType) {
    // val type validation
    if (val == null) {
        return null;
    }

    // Convert data by Axis type
    if (scale === 'category') {
        return val;
    } else if ((scale === 'time' || scale === 'date') && isNaN(val)) {
        return val;
    }

    // by default, a point is a number
    return Number(val);
}

export function processChartJSData(
    data: any[][],
    meta: IDataChartCellMeta,
    theme: string,
    palette: IChartColor[],
    xAxesScaleType: ChartScaleType,
    yAxesScaleType: ChartScaleType
): ChartData {
    // The default input for all chart type is wide
    if (!data.length) {
        return { labels: [], datasets: [] };
    }

    const { chart: chartMeta } = meta;

    const xAxisIdx = chartMeta.x_axis.col_idx;
    const seriesNames: string[] = data[0];
    const dataRows = data.slice(1);

    // hide hidden series
    const hiddenSeriesIndices = new Set();
    for (const [key, val] of Object.entries(chartMeta.y_axis.series || {})) {
        if (val.hidden) {
            hiddenSeriesIndices.add(Number(key));
        }
    }

    let firstDataset = true;
    const coloredSeries: Record<number, number> = {};
    for (const seriesIdx in chartMeta.y_axis.series) {
        if ('color' in (chartMeta.y_axis.series[seriesIdx] || {})) {
            coloredSeries[seriesIdx] = chartMeta.y_axis.series[seriesIdx].color;
        }
    }

    const useXYDataPoint =
        xAxesScaleType === 'linear' ||
        xAxesScaleType === 'logarithmic' ||
        chartMeta.type === 'scatter';

    const chartDatasets = seriesNames
        .map((seriesName, idx) => {
            if (idx === xAxisIdx || hiddenSeriesIndices.has(idx)) {
                return null;
            }

            const dataset: Partial<ChartDataset> = {
                label: seriesName,
                borderWidth: 2,
            };

            // scatter and bubble has a different data structure
            if (useXYDataPoint) {
                dataset['data'] = dataRows.map((row) => ({
                    x: processDataPoint(row[xAxisIdx], xAxesScaleType),
                    y: processDataPoint(row[idx], yAxesScaleType),
                }));
            } else if (chartMeta.type === 'bubble') {
                const rAxisIdx = chartMeta.z_axis?.col_idx ?? 2;
                dataset['data'] = dataRows.map((row) => ({
                    x: processDataPoint(row[xAxisIdx], xAxesScaleType),
                    y: processDataPoint(row[idx], yAxesScaleType),
                    r: Number(row[rAxisIdx]),
                }));
            } else {
                dataset['data'] =
                    yAxesScaleType === 'time'
                        ? (dataset['data'] = dataRows.map((row) => ({
                              x: processDataPoint(
                                  row[xAxisIdx],
                                  xAxesScaleType
                              ),
                              y: processDataPoint(row[idx], yAxesScaleType),
                          })))
                        : dataRows.map((row) =>
                              processDataPoint(row[idx], yAxesScaleType)
                          );
            }

            // Assign colors -----------------------------------------------
            const { color } =
                palette[
                    getSeriesColorIndex(
                        idx,
                        xAxisIdx,
                        coloredSeries[idx],
                        palette.length
                    )
                ];
            if (chartMeta.type === 'pie' || chartMeta.type === 'doughnut') {
                // TODO: add custom color support in future?
                dataset.backgroundColor = dataRows.map(
                    (_, rowColorIdx) =>
                        palette[rowColorIdx % palette.length].color
                );
            } else {
                const isBar =
                    chartMeta.type === 'bar' || chartMeta.type === 'histogram';
                dataset.borderColor = color;
                dataset.backgroundColor = isBar
                    ? color
                    : ['area', 'bubble', 'scatter'].includes(chartMeta.type)
                    ? translucent(color)
                    : getThemeConfig(theme).chartFill;
                if (isBar) {
                    dataset.borderWidth = 0;
                    (dataset as BarControllerDatasetOptions).borderRadius = 4;
                }
                if (
                    chartMeta.type === 'bubble' ||
                    chartMeta.type === 'scatter'
                ) {
                    dataset.borderWidth = 1;
                    dataset.hoverBorderWidth = 1;
                }
            }

            // only area gets fill
            (dataset as FillerControllerDatasetOptions).fill =
                chartMeta.type === 'area'
                    ? firstDataset
                        ? 'origin'
                        : '-1'
                    : false;
            firstDataset = false;

            return dataset as ChartDataset;
        })
        .filter((dataset) => dataset);

    const chartData: ChartData = {
        datasets: chartDatasets,
    };

    if (!(chartMeta.type === 'bubble' || chartMeta.type === 'scatter')) {
        chartData['labels'] = dataRows.map((row) =>
            processDataPoint(row[xAxisIdx], xAxesScaleType)
        );
    }

    return chartData;
}
