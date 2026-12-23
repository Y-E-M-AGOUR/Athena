import React, { useState } from 'react';

import { Button } from 'ui/Button/Button';

export const MAX_QUESTION = 500;

// The question box, on the home page and on Ask Claude's own page.
export const AskBox: React.FC<{
    initial?: string;
    autoFocus?: boolean;
    onAsk: (question: string) => void;
}> = ({ initial = '', autoFocus, onAsk }) => {
    const [text, setText] = useState(initial);
    const question = text.trim();
    const ask = () => question && onAsk(question);
    return (
        <form
            className="AskBox"
            // Enter in the box submits
            onSubmit={(event) => {
                event.preventDefault();
                ask();
            }}
        >
            <input
                aria-label="Your question"
                placeholder="How many people enrolled this year?"
                value={text}
                maxLength={MAX_QUESTION}
                autoFocus={autoFocus}
                onChange={(event) => setText(event.target.value)}
            />
            <Button
                icon="MessageCircle"
                title="Ask"
                color="confirm"
                disabled={!question}
                onClick={ask}
            />
        </form>
    );
};
