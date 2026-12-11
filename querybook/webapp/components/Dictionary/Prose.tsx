import React from 'react';

// Dictionary text is plain text with blank lines between paragraphs, and
// **bold** and `code` inline. Rendered as React elements, never as HTML.
const INLINE = /(\*\*[^*]+\*\*|`[^`]+`)/g;

function renderInline(text: string) {
    return text.split(INLINE).map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return <strong key={index}>{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return <code key={index}>{part.slice(1, -1)}</code>;
        }
        return part;
    });
}

export function splitParagraphs(text: string): string[] {
    return text
        .split(/\n{2,}/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean);
}

export const Prose: React.FC<{ text: string; className?: string }> = ({
    text,
    className,
}) => (
    <div
        className={
            className ? `DictionaryProse ${className}` : 'DictionaryProse'
        }
    >
        {splitParagraphs(text).map((paragraph, index) => (
            <p key={index}>{renderInline(paragraph)}</p>
        ))}
    </div>
);
