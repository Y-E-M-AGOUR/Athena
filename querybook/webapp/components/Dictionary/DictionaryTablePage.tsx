import React, { useCallback } from 'react';
import { useSelector } from 'react-redux';

import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { useResource } from 'hooks/useResource';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { DictionaryResource } from 'resource/dictionary';
import { Link } from 'ui/Link/Link';
import { Loading } from 'ui/Loading/Loading';

import { StatusDot } from './StatusDot';

import './Dictionary.scss';

export const DictionaryTablePage: React.FC<{ tableName: string }> = ({
    tableName,
}) => {
    const environment = useSelector(currentEnvironmentSelector);
    const getTable = useCallback(
        () => DictionaryResource.getTable(environment.id, tableName),
        [environment.id, tableName]
    );
    const { data, isLoading } = useResource(getTable);
    useBrowserTitle(tableName);

    if (isLoading && !data) {
        return <Loading fullHeight />;
    }

    return (
        <div className="MetricPage single">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">Table</div>
                <h1 className="mono">{tableName}</h1>
                {data.metrics.length > 0 && (
                    <section>
                        <h2>Used by metrics</h2>
                        <div className="DictionaryChips">
                            {data.metrics.map((metric) => (
                                <Link
                                    key={metric.id}
                                    className="DictionaryChip"
                                    to={`/${environment.name}/metric/${metric.id}/`}
                                >
                                    <StatusDot status={metric.status} />
                                    {metric.name}
                                </Link>
                            ))}
                        </div>
                    </section>
                )}
                <section>
                    <h2>
                        Column notes{' '}
                        <span className="DictionaryCount">
                            {data.fields.length}
                        </span>
                    </h2>
                    {data.fields.length ? (
                        <div className="DictionaryTable">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Column</th>
                                        <th>Description</th>
                                        <th>Source of truth</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.fields.map((field) => (
                                        <tr key={field.id}>
                                            <td className="mono">
                                                {field.column_name}
                                            </td>
                                            <td>
                                                {field.description || (
                                                    <span className="DictionaryFaint">
                                                        No description yet
                                                    </span>
                                                )}
                                            </td>
                                            <td>{field.source_of_truth}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <p className="DictionaryFaint">
                            The dictionary has no notes on this table's columns
                            yet.
                        </p>
                    )}
                </section>
            </div>
        </div>
    );
};
