import React from 'react';

import {
    setSeeAsViewer,
    useIsAdmin,
    useSeeAsViewer,
} from 'components/Dictionary/useDictionary';

import './AthenaHome.scss';

// Shown on every page while an admin looks at Athena as a viewer does
export const ViewerBanner: React.FC = () => {
    const isAdmin = useIsAdmin();
    const seeAsViewer = useSeeAsViewer();
    if (!isAdmin || !seeAsViewer) {
        return null;
    }
    return (
        <div className="ViewerBanner" role="status">
            You are seeing Athena as a viewer does.
            <button type="button" onClick={() => setSeeAsViewer(false)}>
                Back to admin
            </button>
        </div>
    );
};
