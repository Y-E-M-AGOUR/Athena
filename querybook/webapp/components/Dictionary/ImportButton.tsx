import React, { useRef, useState } from 'react';
import toast from 'react-hot-toast';

import { Button } from 'ui/Button/Button';

// Picks a JSON file and hands over what's in it.
export const ImportButton: React.FC<{
    title: string;
    onContent: (content: unknown) => Promise<unknown>;
}> = ({ title, onContent }) => {
    const input = useRef<HTMLInputElement>(null);
    const [importing, setImporting] = useState(false);

    const readFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) {
            return;
        }
        let content: unknown;
        try {
            content = JSON.parse(await file.text());
        } catch {
            toast.error("That file isn't JSON. Pick the exported file.");
            return;
        }
        setImporting(true);
        try {
            await onContent(content);
        } catch {
            // The reason is already on screen
        }
        setImporting(false);
    };

    return (
        <>
            <input
                ref={input}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={readFile}
            />
            <Button
                icon="Upload"
                title={title}
                isLoading={importing}
                disabled={importing}
                onClick={() => input.current.click()}
            />
        </>
    );
};
