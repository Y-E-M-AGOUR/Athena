import React, { useCallback } from 'react';

import { countOf } from 'const/dictionary';
import { summarize } from 'const/quality';
import { useResource } from 'hooks/useResource';
import { QualityResource } from 'resource/quality';
import { Link } from 'ui/Link/Link';

// On a metric's page: what the checks that affect it last flagged, with a
// link to them.
export const MetricQuality: React.FC<{
    environmentId: number;
    envName: string;
    metricName: string;
}> = ({ environmentId, envName, metricName }) => {
    const getChecks = useCallback(
        () => QualityResource.get(environmentId),
        [environmentId]
    );
    const { data } = useResource(getChecks);
    const checks = (data?.checks ?? []).filter(
        (check) => check.metric_name === metricName
    );
    if (checks.length === 0) {
        return <span>{data ? 'No checks' : '—'}</span>;
    }
    const { flagged, failing, notRun, failed } = summarize(checks);
    const ran = checks.length - notRun - failed;
    if (ran === 0) {
        return (
            <span>{failed ? "Checks couldn't run" : 'Checks not run yet'}</span>
        );
    }
    return (
        <Link
            to={`/${envName}/dictionary/quality/?metric=${encodeURIComponent(
                metricName
            )}`}
        >
            {flagged > 0
                ? `${flagged.toLocaleString()} flagged by ${failing} of ${countOf(
                      checks.length,
                      'check'
                  )}`
                : `Nothing flagged by ${countOf(ran, 'check')}`}
            {ran < checks.length && `, ${checks.length - ran} didn't run`}
        </Link>
    );
};
