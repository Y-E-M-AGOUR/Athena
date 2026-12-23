import React, { useState } from 'react';
import toast from 'react-hot-toast';

import {
    DictionaryKind,
    DictionaryValues,
    IDictionaryField,
    ISegment,
    SEGMENT_STATUS_LABELS,
    STATUS_LABELS,
} from 'const/dictionary';
import { DictionaryResource } from 'resource/dictionary';
import { Button } from 'ui/Button/Button';
import { Modal } from 'ui/Modal/Modal';

import { confirmRemove } from './removeEntry';
import { StatusSelect } from './StatusSelect';
import { notifyDictionaryChanged, useCanEdit } from './useDictionary';
import { ViewOnlyNote } from './ViewOnlyNote';

interface IFormField {
    name: string;
    label: string;
    required?: boolean;
    multiline?: boolean;
    mono?: boolean;
}

const FORMS: Record<
    DictionaryKind,
    {
        title: string;
        fields: IFormField[];
        statuses: Record<string, string>;
        defaultStatus: string;
        removeMessage: string;
    }
> = {
    metric: {
        title: 'metric',
        fields: [
            { name: 'name', label: 'Name', required: true },
            { name: 'area', label: 'Area' },
            { name: 'definition', label: 'Definition', multiline: true },
        ],
        statuses: STATUS_LABELS,
        defaultStatus: 'draft',
        removeMessage: '',
    },
    segment: {
        title: 'segment',
        fields: [
            { name: 'name', label: 'Name', required: true },
            { name: 'description', label: 'Description', multiline: true },
            { name: 'table_name', label: 'Table', mono: true },
            { name: 'column_name', label: 'Column', mono: true },
            { name: 'caveats', label: 'Caveats', multiline: true },
        ],
        statuses: SEGMENT_STATUS_LABELS,
        defaultStatus: 'missing',
        removeMessage: 'This removes the segment from the dictionary.',
    },
    field: {
        title: 'column note',
        fields: [
            { name: 'table_name', label: 'Table', required: true, mono: true },
            {
                name: 'column_name',
                label: 'Column',
                required: true,
                mono: true,
            },
            { name: 'description', label: 'Description', multiline: true },
            {
                name: 'source_of_truth',
                label: 'Source of truth',
                multiline: true,
            },
            { name: 'team', label: 'Team' },
        ],
        statuses: STATUS_LABELS,
        defaultStatus: 'draft',
        removeMessage:
            'This removes the note from the dictionary. The column itself stays.',
    },
};

interface IProps {
    environmentId: number;
    kind: DictionaryKind;
    // The entry to open. Leave it out to add a new one.
    entry?: ISegment | IDictionaryField;
    // What a new entry starts with
    initialValues?: DictionaryValues;
    canSave: boolean;
    onHide: () => void;
    onCreated?: (id: number) => void;
}

const EntryDetails: React.FC<Pick<IProps, 'kind' | 'entry'>> = ({
    kind,
    entry,
}) => {
    const { fields, statuses } = FORMS[kind];
    return (
        <dl className="DictionaryDetails">
            <dt>Status</dt>
            <dd>{statuses[entry.status] ?? entry.status}</dd>
            {fields
                .filter(({ name }) => name !== 'name' && entry[name])
                .map(({ name, label, mono }) => (
                    <React.Fragment key={name}>
                        <dt>{label}</dt>
                        <dd className={mono ? 'mono' : undefined}>
                            {entry[name]}
                        </dd>
                    </React.Fragment>
                ))}
        </dl>
    );
};

const EntryForm: React.FC<IProps> = ({
    environmentId,
    kind,
    entry,
    initialValues,
    canSave,
    onHide,
    onCreated,
}) => {
    const { title, fields, statuses, defaultStatus, removeMessage } =
        FORMS[kind];
    const [values, setValues] = useState<DictionaryValues>(() => ({
        status: entry?.status ?? defaultStatus,
        ...Object.fromEntries(
            fields.map(({ name }) => [
                name,
                entry?.[name] ?? initialValues?.[name] ?? '',
            ])
        ),
    }));
    const [saving, setSaving] = useState(false);

    const setValue = (name: string, value: string) =>
        setValues((current) => ({ ...current, [name]: value }));

    const save = async () => {
        const missing = fields.find(
            ({ name, required }) => required && !String(values[name]).trim()
        );
        if (missing) {
            toast.error(`Fill in the ${missing.label.toLowerCase()}.`);
            return;
        }
        setSaving(true);
        try {
            if (entry) {
                const changed = Object.fromEntries(
                    Object.entries(values).filter(
                        ([name, value]) => value !== (entry[name] ?? '')
                    )
                );
                await DictionaryResource.update(
                    environmentId,
                    kind,
                    entry,
                    changed
                );
            } else {
                const { data } = await DictionaryResource.create(
                    environmentId,
                    kind,
                    values
                );
                onCreated?.(data.id);
            }
        } catch {
            // The reason is already on screen. Keep what was typed.
            setSaving(false);
            return;
        }
        notifyDictionaryChanged();
        toast.success('Saved to the dictionary.');
        onHide();
    };

    return (
        <div className="DictionaryForm">
            {!canSave && <ViewOnlyNote />}
            {fields.map(({ name, label, multiline, mono }) => {
                const props = {
                    id: `entry-${name}`,
                    className: mono ? 'mono' : undefined,
                    value: values[name] as string,
                    onChange: (
                        event: React.ChangeEvent<
                            HTMLInputElement | HTMLTextAreaElement
                        >
                    ) => setValue(name, event.target.value),
                };
                return (
                    <div className="DictionaryField" key={name}>
                        <label htmlFor={props.id}>{label}</label>
                        {multiline ? (
                            <textarea rows={3} {...props} />
                        ) : (
                            <input {...props} />
                        )}
                    </div>
                );
            })}
            <div className="DictionaryField">
                <label htmlFor="entry-status">Status</label>
                <StatusSelect
                    id="entry-status"
                    value={values.status as string}
                    labels={statuses}
                    onChange={(status) => setValue('status', status)}
                />
            </div>
            <div className="DictionaryForm-actions">
                {entry && (
                    <Button
                        icon="Trash"
                        title="Remove"
                        theme="text"
                        onClick={() =>
                            confirmRemove({
                                environmentId,
                                kind,
                                entry,
                                name:
                                    'name' in entry
                                        ? entry.name
                                        : entry.column_name,
                                message: removeMessage,
                                onRemoved: onHide,
                            })
                        }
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
    );
};

// One dictionary entry in a dialog: a form for admins, plain text for others.
export const EntryModal: React.FC<IProps> = (props) => {
    const { kind, entry, onHide } = props;
    const canEdit = useCanEdit();
    const { title } = FORMS[kind];
    const entryName = entry && 'name' in entry ? entry.name : `Edit ${title}`;
    return (
        <Modal
            onHide={onHide}
            className="message-size"
            title={entry ? entryName : `New ${title}`}
        >
            {canEdit ? (
                <EntryForm {...props} />
            ) : (
                <EntryDetails kind={kind} entry={entry} />
            )}
        </Modal>
    );
};
