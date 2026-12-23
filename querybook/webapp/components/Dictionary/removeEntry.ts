import toast from 'react-hot-toast';

import { DictionaryKind } from 'const/dictionary';
import { sendConfirm } from 'lib/querybookUI';
import { DictionaryResource } from 'resource/dictionary';

import { notifyDictionaryChanged } from './useDictionary';

export function confirmRemove({
    environmentId,
    kind,
    entry,
    name,
    message,
    onRemoved,
}: {
    environmentId: number;
    kind: DictionaryKind;
    entry: { id: number; version: string };
    name: string;
    message: string;
    onRemoved: () => void;
}) {
    sendConfirm({
        header: `Remove ${name}?`,
        message,
        confirmText: 'Remove',
        confirmIcon: 'Trash',
        confirmColor: 'cancel',
        cancelColor: 'default',
        onConfirm: async () => {
            await DictionaryResource.remove(environmentId, kind, entry);
            onRemoved();
            notifyDictionaryChanged();
            toast.success(`Removed ${name}.`);
        },
    });
}
