import clsx from 'clsx';
import React, { useCallback, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import { ImportButton } from 'components/Dictionary/ImportButton';
import { useCanEdit } from 'components/Dictionary/useDictionary';
import {
    EDIT_STATUS_COLOR,
    EDIT_STATUS_HELP,
    EDIT_STATUS_LABELS,
    EditMapEntry,
    EditMapKind,
    EditMapValues,
    EditStatus,
    IEditField,
    IEditMap,
    IEditRule,
    RULE_KIND_LABELS,
} from 'const/editMap';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { useResource } from 'hooks/useResource';
import { formatError } from 'lib/utils/error';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { EditMapResource } from 'resource/editMap';
import { Button } from 'ui/Button/Button';
import { IconButton } from 'ui/Button/IconButton';
import { Loading } from 'ui/Loading/Loading';
import { SearchBar } from 'ui/SearchBar/SearchBar';
import { Tabs } from 'ui/Tabs/Tabs';

import { CheckChangeModal } from './CheckChangeModal';
import { EditMapModal } from './EditMapModal';

import './EditMap.scss';

const TABS = [
    { key: 'fields', name: 'Fields' },
    { key: 'teams', name: 'Teams' },
    { key: 'general', name: 'Rules for every edit' },
];
const STATUSES = Object.keys(EDIT_STATUS_LABELS) as EditStatus[];

interface IEditing {
    kind: EditMapKind;
    entry?: EditMapEntry;
    initialValues?: EditMapValues;
}

function count(n: number, noun: string) {
    return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

export const EditStatusPill: React.FC<{ status: EditStatus }> = ({
    status,
}) => (
    <span
        className={clsx('DictionaryPill', EDIT_STATUS_COLOR[status])}
        title={EDIT_STATUS_HELP[status]}
    >
        {EDIT_STATUS_LABELS[status]}
    </span>
);

export const RuleList: React.FC<{
    rules: IEditRule[];
    onEdit?: (rule: IEditRule) => void;
}> = ({ rules, onEdit }) => (
    <ul className="EditMap-rules">
        {rules.map((rule) => (
            <li key={rule.id}>
                <span className="DictionaryPill">
                    {RULE_KIND_LABELS[rule.kind]}
                </span>
                <div>
                    {rule.column_names && rule.column_names !== '*' && (
                        <span className="mono EditMap-columns">
                            {rule.column_names}
                        </span>
                    )}
                    {rule.rule}
                    {rule.source && (
                        <span className="DictionaryFaint">
                            {' '}
                            ({rule.source})
                        </span>
                    )}
                </div>
                {onEdit && (
                    <IconButton
                        icon="Edit"
                        size={16}
                        noPadding
                        tooltip="Edit rule"
                        tooltipPos="left"
                        onClick={() => onEdit(rule)}
                    />
                )}
            </li>
        ))}
    </ul>
);

const FieldsTab: React.FC<{
    map: IEditMap;
    canEdit: boolean;
    onEdit: (editing: IEditing) => void;
    onCheck: (field: IEditField) => void;
}> = ({ map, canEdit, onEdit, onCheck }) => {
    const [status, setStatus] = useState<EditStatus>(null);
    const [query, setQuery] = useState('');

    const teamNames = useMemo(
        () => new Map(map.teams.map((team) => [team.id, team.name])),
        [map.teams]
    );
    const tables = useMemo(() => {
        const q = query.trim().toLowerCase();
        const names = new Set([
            ...map.fields.map((field) => field.table_name),
            ...map.rules
                .filter((rule) => rule.table_name)
                .map((rule) => rule.table_name),
        ]);
        return (
            [...names]
                .map((name) => {
                    const tableMatches = name.toLowerCase().includes(q);
                    return {
                        name,
                        fields: map.fields.filter(
                            (field) =>
                                field.table_name === name &&
                                (!status || field.status === status) &&
                                (tableMatches ||
                                    field.column_name.toLowerCase().includes(q))
                        ),
                        rules: map.rules.filter(
                            (rule) => rule.table_name === name
                        ),
                        tableMatches,
                    };
                })
                .filter(
                    (table) =>
                        table.fields.length > 0 ||
                        (!status && table.tableMatches)
                )
                // Tables with fields that can be edited come first
                .sort(
                    (a, b) =>
                        Number(!a.fields.length) - Number(!b.fields.length) ||
                        a.name.localeCompare(b.name)
                )
        );
    }, [map, status, query]);

    return (
        <>
            <div className="EditMap-filters">
                {STATUSES.map((key) => (
                    <button
                        key={key}
                        className={clsx(
                            'DictionaryPill',
                            EDIT_STATUS_COLOR[key],
                            { faded: status && status !== key }
                        )}
                        aria-pressed={status === key}
                        title={EDIT_STATUS_HELP[key]}
                        onClick={() => setStatus(status === key ? null : key)}
                    >
                        {EDIT_STATUS_LABELS[key]}{' '}
                        {map.fields.filter((f) => f.status === key).length}
                    </button>
                ))}
                <SearchBar
                    value={query}
                    onSearch={setQuery}
                    placeholder="Search tables and columns"
                    transparent
                />
            </div>
            {!tables.length && (
                <p className="DictionaryFaint">
                    {map.fields.length || map.rules.length
                        ? 'Nothing matches.'
                        : canEdit
                        ? 'No fields are listed yet. Add one, or import an exported map.'
                        : 'No fields are listed yet, so nothing can be edited here.'}
                </p>
            )}
            {tables.map((table) => (
                <section key={table.name}>
                    <h2>
                        <span className="mono">{table.name}</span>
                        {canEdit && (
                            <>
                                <Button
                                    icon="Plus"
                                    title="Add field"
                                    theme="text"
                                    size="small"
                                    onClick={() =>
                                        onEdit({
                                            kind: 'field',
                                            initialValues: {
                                                table_name: table.name,
                                                status: 'proposed',
                                            },
                                        })
                                    }
                                />
                                <Button
                                    icon="Plus"
                                    title="Add rule"
                                    theme="text"
                                    size="small"
                                    onClick={() =>
                                        onEdit({
                                            kind: 'rule',
                                            initialValues: {
                                                table_name: table.name,
                                                kind: 'check',
                                            },
                                        })
                                    }
                                />
                            </>
                        )}
                    </h2>
                    {table.fields.length > 0 ? (
                        <div className="DictionaryTable">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Column</th>
                                        <th>Status</th>
                                        <th>Who can edit</th>
                                        <th>Reach</th>
                                        <th>Note</th>
                                        <th aria-label="Actions" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {table.fields.map((field) => (
                                        <tr key={field.id}>
                                            <td className="mono">
                                                {field.column_name}
                                            </td>
                                            <td>
                                                <EditStatusPill
                                                    status={field.status}
                                                />
                                            </td>
                                            <td>
                                                {field.team_ids
                                                    .map((id) =>
                                                        teamNames.get(id)
                                                    )
                                                    .join(', ') || (
                                                    <span className="DictionaryFaint">
                                                        Nobody yet
                                                    </span>
                                                )}
                                            </td>
                                            <td className="EditMap-reach">
                                                {field.reach}
                                            </td>
                                            <td>{field.note}</td>
                                            <td className="EditMap-actions">
                                                <IconButton
                                                    icon="CheckCircle"
                                                    size={16}
                                                    noPadding
                                                    tooltip="Check a change"
                                                    tooltipPos="left"
                                                    onClick={() =>
                                                        onCheck(field)
                                                    }
                                                />
                                                {canEdit && (
                                                    <IconButton
                                                        icon="Edit"
                                                        size={16}
                                                        noPadding
                                                        tooltip="Edit field"
                                                        tooltipPos="left"
                                                        onClick={() =>
                                                            onEdit({
                                                                kind: 'field',
                                                                entry: field,
                                                            })
                                                        }
                                                    />
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <p className="DictionaryFaint">
                            No field of this table is listed, so none can be
                            edited here.
                        </p>
                    )}
                    {table.rules.length > 0 && (
                        <>
                            <h3>Rules · {table.rules.length}</h3>
                            <RuleList
                                rules={table.rules}
                                onEdit={
                                    canEdit
                                        ? (rule) =>
                                              onEdit({
                                                  kind: 'rule',
                                                  entry: rule,
                                              })
                                        : undefined
                                }
                            />
                        </>
                    )}
                </section>
            ))}
        </>
    );
};

const TeamsTab: React.FC<{
    map: IEditMap;
    canEdit: boolean;
    onEdit: (editing: IEditing) => void;
}> = ({ map, canEdit, onEdit }) =>
    map.teams.length ? (
        <div className="DictionaryTable">
            <table>
                <thead>
                    <tr>
                        <th>Team</th>
                        <th>What it is for</th>
                        <th>Members</th>
                        <th>Fields</th>
                        {canEdit && <th aria-label="Edit" />}
                    </tr>
                </thead>
                <tbody>
                    {map.teams.map((team) => (
                        <tr key={team.id}>
                            <td className="EditMap-team">{team.name}</td>
                            <td>{team.description}</td>
                            <td>
                                {team.members_source && (
                                    <div>
                                        From{' '}
                                        <span className="mono">
                                            {team.members_source}
                                        </span>
                                    </div>
                                )}
                                {team.everyone ? (
                                    'Everyone in this environment'
                                ) : team.members.length ? (
                                    team.members.join(', ')
                                ) : (
                                    <span className="DictionaryFaint">
                                        Nobody listed, so nobody can edit
                                    </span>
                                )}
                            </td>
                            <td>
                                {
                                    map.fields.filter((field) =>
                                        field.team_ids.includes(team.id)
                                    ).length
                                }
                            </td>
                            {canEdit && (
                                <td>
                                    <IconButton
                                        icon="Edit"
                                        size={16}
                                        noPadding
                                        tooltip="Edit team"
                                        tooltipPos="left"
                                        onClick={() =>
                                            onEdit({
                                                kind: 'team',
                                                entry: team,
                                            })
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
        <p className="DictionaryFaint">No teams yet.</p>
    );

const GENERAL_SECTIONS = [
    {
        kind: 'general',
        title: 'For every edit',
        intro: 'These hold for any field, whoever makes the change.',
    },
    {
        kind: 'app_only',
        title: 'Leave these in the apps',
        intro: 'Changes with too many linked steps to make safely from here.',
    },
] as const;

const GeneralTab: React.FC<{
    map: IEditMap;
    canEdit: boolean;
    onEdit: (editing: IEditing) => void;
}> = ({ map, canEdit, onEdit }) => (
    <>
        {GENERAL_SECTIONS.map(({ kind, title, intro }) => {
            const rules = map.rules.filter((rule) => rule.kind === kind);
            return (
                <section key={kind}>
                    <h2>
                        {title}
                        {canEdit && (
                            <Button
                                icon="Plus"
                                title="Add rule"
                                theme="text"
                                size="small"
                                onClick={() =>
                                    onEdit({
                                        kind: 'rule',
                                        initialValues: { kind },
                                    })
                                }
                            />
                        )}
                    </h2>
                    <p className="EditMap-intro">{intro}</p>
                    {rules.length ? (
                        <ol className="EditMap-general">
                            {rules.map((rule) => (
                                <li key={rule.id}>
                                    <div>
                                        {rule.title && <b>{rule.title}. </b>}
                                        {rule.rule}
                                    </div>
                                    {canEdit && (
                                        <IconButton
                                            icon="Edit"
                                            size={16}
                                            noPadding
                                            tooltip="Edit rule"
                                            tooltipPos="left"
                                            onClick={() =>
                                                onEdit({
                                                    kind: 'rule',
                                                    entry: rule,
                                                })
                                            }
                                        />
                                    )}
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p className="DictionaryFaint">None yet.</p>
                    )}
                </section>
            );
        })}
    </>
);

export const EditMapPage: React.FC = () => {
    const environment = useSelector(currentEnvironmentSelector);
    const getMap = useCallback(
        () => EditMapResource.get(environment.id),
        [environment.id]
    );
    const { data: map, error, forceFetch } = useResource(getMap);
    const canEdit = useCanEdit();
    const [tab, setTab] = useState('fields');
    const [editing, setEditing] = useState<IEditing>(null);
    const [checking, setChecking] = useState<IEditField>(null);
    useBrowserTitle('Who can edit');

    if (!map) {
        return error ? (
            <div className="MetricPage-empty">
                <h1>Couldn't load who can edit</h1>
                <p>{formatError(error)}</p>
            </div>
        ) : (
            <Loading fullHeight />
        );
    }

    const importMap = async (content: unknown) => {
        const { data } = await EditMapResource.importMap(
            environment.id,
            content
        );
        toast.success(
            `Added ${count(data.teams, 'team')}, ${count(
                data.fields,
                'field'
            )} and ${count(data.rules, 'rule')}.`
        );
        forceFetch();
    };

    return (
        <div className="MetricPage single EditMap">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">Dictionary</div>
                <div className="EditMap-title">
                    <h1>Who can edit</h1>
                    {canEdit && (
                        <>
                            {tab === 'teams' && (
                                <Button
                                    icon="Plus"
                                    title="Add team"
                                    onClick={() => setEditing({ kind: 'team' })}
                                />
                            )}
                            {tab === 'fields' && (
                                <Button
                                    icon="Plus"
                                    title="Add field"
                                    onClick={() =>
                                        setEditing({
                                            kind: 'field',
                                            initialValues: {
                                                status: 'proposed',
                                            },
                                        })
                                    }
                                />
                            )}
                            <ImportButton
                                title="Import"
                                onContent={importMap}
                            />
                        </>
                    )}
                </div>
                <p className="EditMap-intro">
                    The fields that can be edited outside the apps that own
                    them, the teams that may edit each one, and the rules an
                    edit has to follow. Only someone on one of a field's teams
                    can edit it, and the rules hold for everyone, admins
                    included: a locked field stays locked, and records are never
                    deleted.
                </p>
                <Tabs
                    items={TABS}
                    selectedTabKey={tab}
                    onSelect={setTab}
                    className="EditMap-tabs"
                />
                {tab === 'fields' && (
                    <FieldsTab
                        map={map}
                        canEdit={canEdit}
                        onEdit={setEditing}
                        onCheck={setChecking}
                    />
                )}
                {tab === 'teams' && (
                    <TeamsTab map={map} canEdit={canEdit} onEdit={setEditing} />
                )}
                {tab === 'general' && (
                    <GeneralTab
                        map={map}
                        canEdit={canEdit}
                        onEdit={setEditing}
                    />
                )}
            </div>
            {editing && (
                <EditMapModal
                    environmentId={environment.id}
                    teams={map.teams}
                    onSaved={forceFetch}
                    onHide={() => setEditing(null)}
                    {...editing}
                />
            )}
            {checking && (
                <CheckChangeModal
                    environmentId={environment.id}
                    field={checking}
                    onHide={() => setChecking(null)}
                />
            )}
        </div>
    );
};
