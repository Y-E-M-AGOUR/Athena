import React from 'react';

import { isFeatureNew, WhatsNewFeature } from 'const/whatsNew';

import './WhatsNew.scss';

// The outline is pure CSS keyed off this attribute on <html>, so markers need
// no state of their own. It is on unless the user turned it off.
const ATTRIBUTE = 'data-show-whats-new';
const STORAGE_KEY = 'show_whats_new';

// Browsers that block site storage throw on any localStorage access. This
// runs at app start, so a failure must not stop Athena from loading.
function readSaved(): string | null {
    try {
        return window.localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

export function applySavedShowWhatsNew() {
    document.documentElement.toggleAttribute(ATTRIBUTE, readSaved() !== 'off');
}

export function isShowingWhatsNew(): boolean {
    return document.documentElement.hasAttribute(ATTRIBUTE);
}

export function setShowWhatsNew(show: boolean) {
    document.documentElement.toggleAttribute(ATTRIBUTE, show);
    try {
        window.localStorage.setItem(STORAGE_KEY, show ? 'on' : 'off');
    } catch {
        // Not remembered across reloads, but still applies now.
    }
}

// The wrapper div stays after the feature stops being new, so the layout
// doesn't shift when the marker expires.
export const WhatsNew: React.FC<{ feature: WhatsNewFeature }> = ({
    feature,
    children,
}) => (
    <div className={isFeatureNew(feature) ? 'WhatsNew' : undefined}>
        {children}
    </div>
);
