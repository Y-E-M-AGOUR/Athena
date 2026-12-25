import React, { useState } from 'react';

import { IEditCheck, IEditField } from 'const/editMap';
import { EditMapResource } from 'resource/editMap';
import { Button } from 'ui/Button/Button';
import { Icon } from 'ui/Icon/Icon';
import { Modal } from 'ui/Modal/Modal';

// Tries a change against the rules without changing anything.
export const CheckChangeModal: React.FC<{
    environmentId: number;
    field: IEditField;
    onHide: () => void;
}> = ({ environmentId, field, onHide }) => {
    const [value, setValue] = useState('');
    const [reason, setReason] = useState('');
    const [checking, setChecking] = useState(false);
    const [result, setResult] = useState<IEditCheck>(null);

    const check = async () => {
        setChecking(true);
        try {
            const { data } = await EditMapResource.check(
                environmentId,
                field.table_name,
                field.column_name,
                value,
                reason
            );
            setResult(data);
        } catch {
            // The reason is already on screen
        }
        setChecking(false);
    };

    return (
        <Modal onHide={onHide} className="message-size" title="Check a change">
            <div className="DictionaryForm">
                <p className="EditMap-intro">
                    See whether the rules would let a change to{' '}
                    <span className="mono">
                        {field.table_name}.{field.column_name}
                    </span>{' '}
                    through if you made it. Nothing is changed. You have to be
                    on one of the field's teams, and the rules are the same for
                    everyone, admins included.
                </p>
                <div className="DictionaryField">
                    <label htmlFor="check-value">New value</label>
                    <input
                        id="check-value"
                        className="mono"
                        value={value}
                        onChange={(event) => setValue(event.target.value)}
                    />
                </div>
                <div className="DictionaryField">
                    <label htmlFor="check-reason">Reason</label>
                    <input
                        id="check-reason"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                    />
                </div>
                {result && (
                    <div
                        className={`EditMap-result ${
                            result.allowed ? 'allowed' : 'refused'
                        }`}
                        role="status"
                    >
                        <div className="EditMap-verdict">
                            <Icon
                                name={result.allowed ? 'CheckCircle' : 'Lock'}
                                size={16}
                            />
                            {result.allowed
                                ? 'This change would go through.'
                                : 'This change would be refused.'}
                        </div>
                        {result.problems.length > 0 && (
                            <ul>
                                {result.problems.map((problem) => (
                                    <li key={problem}>{problem}</li>
                                ))}
                            </ul>
                        )}
                        {result.linked_changes.length > 0 && (
                            <>
                                <div className="EditMap-also">
                                    A change to this field also sets off:
                                </div>
                                <ul>
                                    {result.linked_changes.map((change) => (
                                        <li key={change}>{change}</li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </div>
                )}
                <div className="DictionaryForm-actions">
                    <span className="DictionaryForm-space" />
                    <Button title="Close" onClick={onHide} />
                    <Button
                        title="Check"
                        color="accent"
                        onClick={check}
                        isLoading={checking}
                        disabled={checking}
                    />
                </div>
            </div>
        </Modal>
    );
};
