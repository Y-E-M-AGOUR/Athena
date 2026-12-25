import React, { useState } from 'react';
import toast from 'react-hot-toast';

import {
    CHECK_TEMPLATES,
    IQualityCheck,
    IQualityCheckValues,
    QualitySeverity,
    SEVERITY_LABELS,
} from 'const/quality';
import { sendConfirm } from 'lib/querybookUI';
import { QualityResource } from 'resource/quality';
import { Button } from 'ui/Button/Button';
import { Modal } from 'ui/Modal/Modal';

interface IFormField {
    name: Exclude<keyof IQualityCheckValues, 'severity' | 'key'>;
    label: string;
    multiline?: boolean;
    mono?: boolean;
    hint?: string;
}

const ABOUT: IFormField[] = [
    { name: 'name', label: 'Name' },
    {
        name: 'metric_name',
        label: 'Metric it affects',
        hint: 'As the dictionary names it.',
    },
    { name: 'owner_team', label: 'Team that owns the fix' },
    {
        name: 'slack_channel',
        label: "The team's Slack channel",
        hint: 'Such as #data-team. Athena posts there if it has a Slack token.',
    },
    { name: 'description', label: 'Why it matters', multiline: true },
    { name: 'suggested_fix', label: 'Suggested fix', multiline: true },
];
const QUERIES: IFormField[] = [
    {
        name: 'sql_query',
        label: 'Query that finds the records',
        multiline: true,
        mono: true,
        hint: 'One row for each record with the problem. It only reads.',
    },
    {
        name: 'total_sql',
        label: 'Query that counts the records checked',
        multiline: true,
        mono: true,
        hint: 'One number. Leave empty to show only how many are flagged.',
    },
];
const FIX: IFormField[] = [
    {
        name: 'fix_table',
        label: 'Table to fix',
        mono: true,
        hint: 'Leave these three empty if records are fixed somewhere else.',
    },
    {
        name: 'fix_key',
        label: 'Column that identifies a record',
        mono: true,
        hint: "Also a column of the first query's rows.",
    },
    {
        name: 'fix_columns',
        label: 'Columns to change',
        mono: true,
        hint: 'Separate with commas. Each must be on the list in Who can edit.',
    },
];
const FIELDS = [...ABOUT, ...QUERIES, ...FIX];

// Adds a check or edits one. For admins.
export const QualityCheckForm: React.FC<{
    environmentId: number;
    // The check to edit. Leave it out to add a new one.
    check?: IQualityCheck;
    onSaved: () => void;
    onRemoved: () => void;
    onHide: () => void;
}> = ({ environmentId, check, onSaved, onRemoved, onHide }) => {
    const [values, setValues] = useState<Record<string, string>>(() =>
        Object.fromEntries(
            FIELDS.map(({ name }) => [
                name,
                name === 'fix_columns'
                    ? (check?.fix_columns ?? []).join(', ')
                    : check?.[name] ?? '',
            ])
        )
    );
    const [severity, setSeverity] = useState<QualitySeverity>(
        check?.severity ?? 'figure'
    );
    const [saving, setSaving] = useState(false);
    // A ready-made check being filled in: its key, table, column and extra
    const [template, setTemplate] = useState({
        key: '',
        table: '',
        column: '',
        extra: '',
    });
    const picked = CHECK_TEMPLATES.find(({ key }) => key === template.key);
    const useTemplate = () => {
        const [table, column, extra] = [
            template.table.trim(),
            template.column.trim(),
            template.extra.trim(),
        ];
        if (!table || !column || (picked.extra && !extra)) {
            toast.error('Fill in the table, the column and the rest.');
            return;
        }
        if (picked.extra?.pattern && !picked.extra.pattern.test(extra)) {
            toast.error(picked.extra.hint);
            return;
        }
        setValues({
            ...values,
            ...picked.build(table, column, extra),
            fix_table: table,
        });
        setTemplate({ ...template, key: '' });
    };

    const save = async () => {
        const missing = [ABOUT[0], QUERIES[0]].find(
            ({ name }) => !values[name].trim()
        );
        if (missing) {
            toast.error(`Fill in the ${missing.label.toLowerCase()}.`);
            return;
        }
        const toSave = {
            ...values,
            severity,
            fix_columns: values.fix_columns
                .split(',')
                .map((column) => column.trim())
                .filter(Boolean),
        } as unknown as IQualityCheckValues;
        setSaving(true);
        try {
            if (check) {
                await QualityResource.update(environmentId, check.id, toSave);
            } else {
                await QualityResource.create(environmentId, toSave);
            }
        } catch {
            // The reason is already on screen. Keep what was typed.
            setSaving(false);
            return;
        }
        toast.success('Saved. Run the check to see what it finds.');
        onSaved();
        onHide();
    };

    const remove = () =>
        sendConfirm({
            header: 'Remove this check?',
            message:
                'Its history goes with it. Fixes already made stay in the fix log.',
            confirmText: 'Remove',
            confirmIcon: 'Trash',
            confirmColor: 'cancel',
            cancelColor: 'default',
            onConfirm: async () => {
                await QualityResource.remove(environmentId, check.id);
                toast.success('Removed the check.');
                onRemoved();
                onHide();
            },
        });

    const renderField = ({
        name,
        label,
        multiline,
        mono,
        hint,
    }: IFormField) => {
        const props = {
            id: `quality-${name}`,
            className: mono ? 'mono' : undefined,
            value: values[name],
            onChange: (
                event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
            ) => setValues({ ...values, [name]: event.target.value }),
        };
        return (
            <div className="DictionaryField" key={name}>
                <label htmlFor={props.id}>{label}</label>
                {multiline ? (
                    <textarea rows={mono ? 6 : 2} {...props} />
                ) : (
                    <input {...props} />
                )}
                {hint && <span className="EditMap-hint">{hint}</span>}
            </div>
        );
    };

    return (
        <Modal onHide={onHide} title={check ? 'Edit check' : 'Add check'}>
            <div className="DictionaryForm Quality-form">
                {!check && (
                    <div className="DictionaryField">
                        <label htmlFor="quality-template">Start from</label>
                        <select
                            id="quality-template"
                            value={template.key}
                            onChange={(event) =>
                                setTemplate({
                                    ...template,
                                    key: event.target.value,
                                })
                            }
                        >
                            <option value="">A query of your own</option>
                            {CHECK_TEMPLATES.map(({ key, name }) => (
                                <option key={key} value={key}>
                                    {name}
                                </option>
                            ))}
                        </select>
                        {picked && (
                            <div className="Quality-template">
                                <span className="EditMap-hint">
                                    {picked.about} Fill these in and Athena
                                    writes the queries, which you can then
                                    change.
                                </span>
                                {(
                                    [
                                        ['table', 'Table', 'public.people'],
                                        ['column', 'Column', 'city'],
                                    ] as const
                                ).map(([name, label, example]) => (
                                    <input
                                        key={name}
                                        className="mono"
                                        aria-label={label}
                                        placeholder={`${label}, such as ${example}`}
                                        value={template[name]}
                                        onChange={(event) =>
                                            setTemplate({
                                                ...template,
                                                [name]: event.target.value,
                                            })
                                        }
                                    />
                                ))}
                                {picked.extra && (
                                    <>
                                        <input
                                            aria-label={picked.extra.label}
                                            placeholder={picked.extra.label}
                                            value={template.extra}
                                            onChange={(event) =>
                                                setTemplate({
                                                    ...template,
                                                    extra: event.target.value,
                                                })
                                            }
                                        />
                                        <span className="EditMap-hint">
                                            {picked.extra.hint}
                                        </span>
                                    </>
                                )}
                                <Button
                                    title="Write the queries"
                                    onClick={useTemplate}
                                />
                            </div>
                        )}
                    </div>
                )}
                {ABOUT.slice(0, 2).map(renderField)}
                <div className="DictionaryField">
                    <label htmlFor="quality-severity">What it does</label>
                    <select
                        id="quality-severity"
                        value={severity}
                        onChange={(event) =>
                            setSeverity(event.target.value as QualitySeverity)
                        }
                    >
                        {Object.entries(SEVERITY_LABELS).map(
                            ([value, label]) => (
                                <option key={value} value={value}>
                                    {label}
                                </option>
                            )
                        )}
                    </select>
                </div>
                {ABOUT.slice(2).map(renderField)}
                {QUERIES.map(renderField)}
                <h3>Fixing a flagged record</h3>
                {FIX.map(renderField)}
                <div className="DictionaryForm-actions">
                    {check && (
                        <Button
                            icon="Trash"
                            title="Remove"
                            theme="text"
                            disabled={saving}
                            onClick={remove}
                        />
                    )}
                    <span className="DictionaryForm-space" />
                    <Button title="Cancel" onClick={onHide} />
                    <Button
                        icon="Save"
                        title="Save"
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
