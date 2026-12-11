import React, { useCallback } from 'react';
import { useSelector } from 'react-redux';

import { useResource } from 'hooks/useResource';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { DictionaryResource } from 'resource/dictionary';
import { Icon } from 'ui/Icon/Icon';
import { Link } from 'ui/Link/Link';
import { WhatsNew } from 'ui/WhatsNew/WhatsNew';

import './Dictionary.scss';

// Shown at the top of a notebook made from a dictionary metric.
export const MetricNotebookBanner: React.FC<{ dataDocId: number }> = ({
    dataDocId,
}) => {
    const environment = useSelector(currentEnvironmentSelector);
    const getMetric = useCallback(
        () => DictionaryResource.getMetricForDataDoc(dataDocId),
        [dataDocId]
    );
    const { data: metric } = useResource(getMetric);

    if (!metric) {
        return null;
    }
    return (
        <WhatsNew feature="metrics-dictionary">
            <div className="MetricNotebookBanner">
                <Icon name="Info" size={15} />
                <span className="MetricNotebookBanner-text">
                    Made from the <b>{metric.name}</b> metric. To change a
                    definition or query, edit the metric.
                </span>
                <Link to={`/${environment.name}/metric/${metric.id}/`}>
                    Open metric
                </Link>
            </div>
        </WhatsNew>
    );
};
