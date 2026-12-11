import { useCallback, useEffect } from 'react';

import { useResource } from 'hooks/useResource';
import { DictionaryResource } from 'resource/dictionary';

// The sidebar list and the metric page are siblings, so a save on the page
// tells every mounted list to refetch.
const listeners = new Set<() => unknown>();

export function notifyMetricsChanged() {
    listeners.forEach((refetch) => refetch());
}

export function useMetricList(environmentId: number) {
    const getMetrics = useCallback(
        () => DictionaryResource.getMetrics(environmentId),
        [environmentId]
    );
    const { data, isLoading, forceFetch } = useResource(getMetrics);

    useEffect(() => {
        listeners.add(forceFetch);
        return () => {
            listeners.delete(forceFetch);
        };
    }, [forceFetch]);

    return { metrics: data ?? [], isLoading };
}
