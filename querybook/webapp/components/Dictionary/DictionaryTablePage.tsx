import React, { useCallback, useState } from 'react';
import { useSelector } from 'react-redux';

import { IDictionaryField } from 'const/dictionary';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { formatError } from 'lib/utils/error';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { DictionaryResource } from 'resource/dictionary';
import { Button } from 'ui/Button/Button';
import { IconButton } from 'ui/Button/IconButton';
import { Link } from 'ui/Link/Link';
import { Loading } from 'ui/Loading/Loading';

import { EntryModal } from './EntryModal';
import { StatusDot } from './StatusDot';
import { useCanEdit, useDictionaryResource } from './useDictionary';

export const DictionaryTablePage: React.FC<{ tableName: string }> = ({
    tableName,
}) => {
    const environment = useSelector(currentEnvironmentSelector);
    const getTable = useCallback(
        () => DictionaryResource.getTable(environment.id, tableName),
        [environment.id, tableName]
    );
    const { data, error } = useDictionaryResource(getTable);
    const canEdit = useCanEdit();
    const [editing, setEditing] = useState<IDictionaryField | 'new'>(null);
    useBrowserTitle(tableName);

    if (!data) {
        return error ? (
            <div className="MetricPage-empty">
                <h1>Couldn't load the table's notes</h1>
                <p>{formatError(error)}</p>
            </div>
        ) : (
            <Loading fullHeight />
        );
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
                        {canEdit && (
                            <Button
                                icon="Plus"
                                title="Add note"
                                theme="text"
                                size="small"
                                onClick={() => setEditing('new')}
                            />
                        )}
                    </h2>
                    {data.fields.length ? (
                        <div className="DictionaryTable">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Column</th>
                                        <th>Description</th>
                                        <th>Source of truth</th>
                                        <th>Team</th>
                                        {canEdit && <th aria-label="Edit" />}
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.fields.map((field) => (
                                        <tr key={field.id}>
                                            <td className="mono">
                                                <StatusDot
                                                    status={field.status}
                                                />{' '}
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
                                            <td>{field.team}</td>
                                            {canEdit && (
                                                <td>
                                                    <IconButton
                                                        icon="Edit"
                                                        size={16}
                                                        noPadding
                                                        tooltip="Edit note"
                                                        tooltipPos="left"
                                                        onClick={() =>
                                                            setEditing(field)
                                                        }
                                                    />
                                                </td>
                                            )}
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
            {editing && (
                <EntryModal
                    environmentId={environment.id}
                    kind="field"
                    entry={editing === 'new' ? undefined : editing}
                    initialValues={{ table_name: tableName }}
                    canSave={data.can_save}
                    onHide={() => setEditing(null)}
                />
            )}
        </div>
    );
};
