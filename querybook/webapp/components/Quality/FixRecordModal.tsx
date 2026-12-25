import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

import { ViewOnlyNote } from 'components/Dictionary/ViewOnlyNote';
import {
    IFixPreview,
    IQualityCheck,
    RecordValue,
    showValue,
} from 'const/quality';
import { QualityResource } from 'resource/quality';
import { Button } from 'ui/Button/Button';
import { Icon } from 'ui/Icon/Icon';
import { Loading } from 'ui/Loading/Loading';
import { Modal } from 'ui/Modal/Modal';

// Fixes one flagged record: type the new values, preview them against the
// rules in Who can edit, then save.
export const FixRecordModal: React.FC<{
    environmentId: number;
    check: IQualityCheck;
    keyValue: RecordValue;
    // What the check's row suggests for each field, if anything
    suggested: Record<string, string>;
    onSaved: () => void;
    onHide: () => void;
}> = ({ environmentId, check, keyValue, suggested, onSaved, onHide }) => {
    // The record as it is now
    const [record, setRecord] = useState<IFixPreview>(null);
    const [values, setValues] = useState<Record<string, string>>({});
    const [reason, setReason] = useState('');
    // What the values typed would change. Cleared when they change
    const [preview, setPreview] = useState<IFixPreview>(null);
    const [busy, setBusy] = useState(false);
    const hide = useRef(onHide);
    hide.current = onHide;

    useEffect(() => {
        let gone = false;
        QualityResource.previewFix(environmentId, check.id, keyValue).then(
            ({ data }) => {
                if (!gone) {
                    setValues(
                        Object.fromEntries(
                            data.fields.map((field) => [
                                field.column,
                                field.old_value ?? '',
                            ])
                        )
                    );
                    setRecord(data);
                }
            },
            // The reason is already on screen
            () => !gone && hide.current()
        );
        return () => {
            gone = true;
        };
    }, [environmentId, check.id, keyValue]);

    if (!record) {
        return (
            <Modal onHide={onHide} className="message-size" title="Fix record">
                <Loading />
            </Modal>
        );
    }

    const changes = Object.fromEntries(
        record.fields
            .filter((field) => values[field.column] !== (field.old_value ?? ''))
            .map((field) => [field.column, values[field.column]])
    );
    const changed = preview?.fields.filter((field) => field.changed) ?? [];
    const canSave = changed.length > 0 && changed.every((f) => f.allowed);

    const run = async (action: () => Promise<unknown>) => {
        setBusy(true);
        try {
            await action();
        } catch {
            // The reason is already on screen. Keep what was typed.
        }
        setBusy(false);
    };
    const showPreview = () =>
        run(async () => {
            const { data } = await QualityResource.previewFix(
                environmentId,
                check.id,
                keyValue,
                changes,
                reason
            );
            setPreview(data);
        });
    const save = () =>
        run(async () => {
            await QualityResource.saveFix(
                environmentId,
                check.id,
                keyValue,
                changes,
                reason,
                Object.fromEntries(
                    record.fields
                        .filter((field) => field.column in changes)
                        .map((field) => [field.column, field.old_value])
                )
            );
            toast.success('Saved. The change is in the fix log.');
            onSaved();
            onHide();
        });

    return (
        <Modal onHide={onHide} className="message-size" title="Fix record">
            <div className="DictionaryForm">
                <p className="EditMap-intro">
                    <span className="mono">{record.table_name}</span> where{' '}
                    <span className="mono">
                        {record.key_column} = {String(keyValue)}
                    </span>
                    . The change is saved right away and logged with your name,
                    so it can be undone. The rules in Who can edit apply.
                </p>
                {!record.can_save && (
                    <ViewOnlyNote>
                        Athena has view-only access to this database, so fixes
                        won't save yet.
                    </ViewOnlyNote>
                )}
                {record.fields.map((field) => (
                    <div className="DictionaryField" key={field.column}>
                        <label htmlFor={`fix-${field.column}`}>
                            <span className="mono">{field.column}</span>
                        </label>
                        <input
                            id={`fix-${field.column}`}
                            className="mono"
                            value={values[field.column]}
                            placeholder="Empty"
                            onChange={(event) => {
                                setValues({
                                    ...values,
                                    [field.column]: event.target.value,
                                });
                                setPreview(null);
                            }}
                        />
                        {field.column in suggested &&
                            values[field.column] !==
                                suggested[field.column] && (
                                <span className="EditMap-hint">
                                    Suggested:{' '}
                                    <span className="mono">
                                        {suggested[field.column]}
                                    </span>{' '}
                                    <Button
                                        title="Use it"
                                        theme="text"
                                        size="small"
                                        onClick={() => {
                                            setValues({
                                                ...values,
                                                [field.column]:
                                                    suggested[field.column],
                                            });
                                            setPreview(null);
                                        }}
                                    />
                                </span>
                            )}
                    </div>
                ))}
                <div className="DictionaryField">
                    <label htmlFor="fix-reason">Reason</label>
                    <input
                        id="fix-reason"
                        value={reason}
                        onChange={(event) => {
                            setReason(event.target.value);
                            setPreview(null);
                        }}
                    />
                </div>
                {preview && (
                    <div
                        className={`EditMap-result ${
                            canSave ? 'allowed' : 'refused'
                        }`}
                        role="status"
                    >
                        <div className="EditMap-verdict">
                            <Icon
                                name={canSave ? 'CheckCircle' : 'Lock'}
                                size={16}
                            />
                            {changed.length === 0
                                ? 'Nothing would change.'
                                : canSave
                                ? 'This fix would go through.'
                                : 'This fix would be refused.'}
                        </div>
                        <ul>
                            {changed.map((field) => (
                                <li key={field.column}>
                                    <span className="mono">{field.column}</span>
                                    : {showValue(field.old_value)} →{' '}
                                    <b>{showValue(field.new_value)}</b>
                                    {[
                                        ...field.problems,
                                        ...field.linked_changes.map(
                                            (change) =>
                                                `Also sets off: ${change}`
                                        ),
                                    ].map((note) => (
                                        <div key={note}>{note}</div>
                                    ))}
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
                <div className="DictionaryForm-actions">
                    <span className="DictionaryForm-space" />
                    <Button title="Cancel" onClick={onHide} />
                    {preview && canSave ? (
                        <Button
                            icon="Save"
                            title="Save fix"
                            color="accent"
                            onClick={save}
                            isLoading={busy}
                            disabled={busy}
                        />
                    ) : (
                        <Button
                            title="Preview"
                            color="accent"
                            onClick={showPreview}
                            isLoading={busy}
                            disabled={busy}
                        />
                    )}
                </div>
            </div>
        </Modal>
    );
};
