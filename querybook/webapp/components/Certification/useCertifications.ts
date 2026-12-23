import { useCallback } from 'react';

import { useDictionaryResource } from 'components/Dictionary/useDictionary';
import { CertificationResource } from 'resource/certification';

// Every measure's certification, or one metric's. Refetched after a
// dictionary save, as an edit to a measure's SQL changes where it stands.
export function useCertifications(environmentId: number, metricId?: number) {
    const getCertifications = useCallback(
        () => CertificationResource.get(environmentId, metricId),
        [environmentId, metricId]
    );
    return useDictionaryResource(getCertifications);
}
