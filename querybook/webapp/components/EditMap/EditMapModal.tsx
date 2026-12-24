import React, { useState } from 'react';
import toast from 'react-hot-toast';

import {
    EDIT_STATUS_LABELS,
    EditMapEntry,
    EditMapKind,
    EditMapValues,
    IEditTeam,
    RULE_KIND_LABELS,
} from 'const/editMap';
import { sendConfirm } from 'lib/querybookUI';
import { EditMapResource } from 'resource/editMap';
import { Button } from 'ui/Button/Button';
import { Modal } from 'ui/Modal/Modal';

type FieldType =
    | 'text'
    | 'multiline'
    | 'select'
    | 'list'
    | 'teams'
    | 'reason'
    | 'checkbox';

interface IFormField {
    name: string;
    label: string;
    type?: FieldType;
    required?: boolean;
    mono?: boolean;
    hint?: string;
    options?: Record<string, string>;
    // Shown only for rules about one table, or only for rules about every edit
    scope?: 'table' | 'general';
}

const FORMS: Record<
    EditMapKind,
    { title: string; fields: IFormField[]; removeMessage: string }
> = {
    field: {
        title: 'field',
        fields: [
            { name: 'table_name', label: 'Table', required: true, mono: true },
            {
                name: 'column_name',
                label: 'Column',
                required: true,
                mono: true,
            },
            {
                name: 'status',
                label: 'Status',
                type: 'select',
                options: EDIT_STATUS_LABELS,
            },
            {
                name: 'team_ids',
                label: 'Teams that can edit it',
                type: 'teams',
            },
            {
                name: 'reach',
                label: 'Reach',
                hint: 'Which rows a team may edit, such as "All rows" or "Their own record only".',
            },
            { name: 'note', label: 'Note', type: 'multiline' },
        ],
        removeMessage:
            'This takes the field off the list, so nobody can edit it. The column itself stays.',
    },
    team: {
        title: 'team',
        fields: [
            { name: 'name', label: 'Name', required: true },
            { name: 'description', label: 'What it is for', type: 'multiline' },
            {
                name: 'members_source',
                label: 'Members come from',
                mono: true,
                hint: 'Where the members are kept, for reference. Only the people listed below can edit.',
            },
            {
                name: 'everyone',
                label: 'Everyone in this environment is on this team',
                type: 'checkbox',
            },
            {
                name: 'members',
                label: 'Members',
                type: 'list',
                hint: "Each person's email or username, one per line.",
            },
        ],
        removeMessage: 'This also takes the team off every field it can edit.',
    },
    rule: {
        title: 'rule',
        fields: [
            {
                name: 'kind',
                label: 'Kind',
                type: 'select',
                options: RULE_KIND_LABELS,
            },
            { name: 'title', label: 'Title', scope: 'general' },
            {
                name: 'table_name',
                label: 'Table',
                required: true,
                mono: true,
                scope: 'table',
            },
            {
                name: 'column_names',
                label: 'Columns',
                mono: true,
                scope: 'table',
                hint: 'Separate with commas. Leave empty for the whole table.',
            },
            { name: 'rule', label: 'Rule', type: 'multiline', required: true },
            {
                name: 'source',
                label: 'Where it comes from',
                hint: 'Such as the app that applies it today.',
            },
            {
                name: 'allowed_values',
                label: 'Allowed values',
                type: 'list',
                scope: 'table',
                hint: 'One per line. Leave empty when any value will do.',
            },
            {
                name: 'reason_values',
                label: 'Reason',
                type: 'reason',
                scope: 'table',
            },
        ],
        removeMessage: 'Edits will no longer be checked against this rule.',
    },
};

const REASON_MODES = {
    none: 'No reason needed',
    always: 'Every change needs a reason',
    values: 'Only these new values need a reason',
};
type ReasonMode = keyof typeof REASON_MODES;

function toLines(value: unknown) {
    return Array.isArray(value) ? value.join('\n') : '';
}

function toList(text: string) {
    return text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
}

interface IProps {
    environmentId: number;
    kind: EditMapKind;
    // The entry to edit. Leave it out to add a new one.
    entry?: EditMapEntry;
    // What a new entry starts with
    initialValues?: EditMapValues;
    teams: IEditTeam[];
    onSaved: () => void;
    onHide: () => void;
}

export const EditMapModal: React.FC<IProps> = ({
    environmentId,
    kind,
    entry,
    initialValues,
    teams,
    onSaved,
    onHide,
}) => {
    const { title, fields, removeMessage } = FORMS[kind];
    const start = { ...initialValues, ...entry } as Record<string, any>;
    const [values, setValues] = useState<Record<string, any>>(() => ({
        ...Object.fromEntries(
            fields.map(({ name, type, options }) => [
                name,
                type === 'list' || type === 'reason'
                    ? toLines(start[name])
                    : type === 'teams'
                    ? start[name] ?? []
                    : type === 'checkbox'
                    ? start[name] ?? false
                    : start[name] ?? (options ? Object.keys(options)[0] : ''),
            ])
        ),
    }));
    const [reasonMode, setReasonMode] = useState<ReasonMode>(
        start.reason_values == null
            ? 'none'
            : start.reason_values.length
            ? 'values'
            : 'always'
    );
    const [saving, setSaving] = useState(false);

    const isGeneral = values.kind === 'general' || values.kind === 'app_only';
    const shown = fields.filter(
        ({ scope }) => !scope || (scope === 'general') === isGeneral
    );
    const setValue = (name: string, value: unknown) =>
        setValues((current) => ({ ...current, [name]: value }));

    const save = async () => {
        const missing = shown.find(
            ({ name, required }) => required && !String(values[name]).trim()
        );
        if (missing) {
            toast.error(`Fill in the ${missing.label.toLowerCase()}.`);
            return;
        }
        const noValues = shown.find(
            ({ name, type }) =>
                type === 'reason' &&
                reasonMode === 'values' &&
                toList(values[name]).length === 0
        );
        if (noValues) {
            // An empty list would mean every change needs a reason
            toast.error('List at least one value that needs a reason.');
            return;
        }
        const toSave: EditMapValues = {};
        shown.forEach(({ name, type }) => {
            if (type === 'reason') {
                toSave[name] =
                    reasonMode === 'none'
                        ? null
                        : reasonMode === 'always'
                        ? []
                        : toList(values[name]);
            } else if (type === 'list') {
                const list = toList(values[name]);
                toSave[name] =
                    name === 'allowed_values' && !list.length ? null : list;
            } else {
                toSave[name] = values[name];
            }
        });
        setSaving(true);
        try {
            if (entry) {
                await EditMapResource.update(
                    environmentId,
                    kind,
                    entry.id,
                    toSave
                );
            } else {
                await EditMapResource.create(environmentId, kind, toSave);
            }
        } catch {
            // The reason is already on screen. Keep what was typed.
            setSaving(false);
            return;
        }
        toast.success('Saved.');
        onSaved();
        onHide();
    };

    const remove = () =>
        sendConfirm({
            header: `Remove this ${title}?`,
            message: removeMessage,
            confirmText: 'Remove',
            confirmIcon: 'Trash',
            confirmColor: 'cancel',
            cancelColor: 'default',
            onConfirm: async () => {
                await EditMapResource.remove(environmentId, kind, entry.id);
                toast.success(`Removed the ${title}.`);
                onSaved();
                onHide();
            },
        });

    const renderInput = ({ name, type, mono, options }: IFormField) => {
        const id = `edit-map-${name}`;
        const className = mono ? 'mono' : undefined;
        if (type === 'select') {
            return (
                <select
                    id={id}
                    value={values[name]}
                    onChange={(event) => setValue(name, event.target.value)}
                >
                    {Object.entries(options).map(([value, label]) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
            );
        }
        if (type === 'checkbox') {
            return (
                <input
                    id={id}
                    type="checkbox"
                    checked={values[name]}
                    onChange={(event) => setValue(name, event.target.checked)}
                />
            );
        }
        if (type === 'teams') {
            const selected: number[] = values[name];
            return teams.length ? (
                <div className="EditMap-checks">
                    {teams.map((team) => (
                        <label key={team.id}>
                            <input
                                type="checkbox"
                                checked={selected.includes(team.id)}
                                onChange={(event) =>
                                    setValue(
                                        name,
                                        event.target.checked
                                            ? [...selected, team.id]
                                            : selected.filter(
                                                  (id) => id !== team.id
                                              )
                                    )
                                }
                            />
                            {team.name}
                        </label>
                    ))}
                </div>
            ) : (
                <span className="DictionaryFaint">
                    No teams yet. Add one on the Teams tab.
                </span>
            );
        }
        if (type === 'reason') {
            return (
                <>
                    <select
                        id={id}
                        value={reasonMode}
                        onChange={(event) =>
                            setReasonMode(event.target.value as ReasonMode)
                        }
                    >
                        {Object.entries(REASON_MODES).map(([mode, label]) => (
                            <option key={mode} value={mode}>
                                {label}
                            </option>
                        ))}
                    </select>
                    {reasonMode === 'values' && (
                        <textarea
                            rows={3}
                            aria-label="Values that need a reason, one per line"
                            placeholder="One value per line"
                            value={values[name]}
                            onChange={(event) =>
                                setValue(name, event.target.value)
                            }
                        />
                    )}
                </>
            );
        }
        const props = {
            id,
            className,
            value: values[name],
            onChange: (
                event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
            ) => setValue(name, event.target.value),
        };
        return type === 'multiline' || type === 'list' ? (
            <textarea rows={3} {...props} />
        ) : (
            <input {...props} />
        );
    };

    return (
        <Modal
            onHide={onHide}
            className="message-size"
            title={entry ? `Edit ${title}` : `New ${title}`}
        >
            <div className="DictionaryForm">
                {shown.map((field) => (
                    <div
                        className={
                            field.type === 'checkbox'
                                ? 'DictionaryField EditMap-check'
                                : 'DictionaryField'
                        }
                        key={field.name}
                    >
                        <label htmlFor={`edit-map-${field.name}`}>
                            {field.label}
                        </label>
                        {renderInput(field)}
                        {field.hint && (
                            <span className="EditMap-hint">{field.hint}</span>
                        )}
                    </div>
                ))}
                <div className="DictionaryForm-actions">
                    {entry && (
                        <Button
                            icon="Trash"
                            title="Remove"
                            theme="text"
                            onClick={remove}
                        />
                    )}
                    <span className="DictionaryForm-space" />
                    <Button title="Cancel" onClick={onHide} />
                    <Button
                        title={entry ? 'Save changes' : `Add ${title}`}
                        color="accent"
                        onClick={save}
                        isLoading={saving}
                        disabled={saving}
                    />
                </div>
            </div>
        </Modal>
    );
};
