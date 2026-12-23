import React from 'react';

import { Icon } from 'ui/Icon/Icon';

export const ViewOnlyNote: React.FC = () => (
    <div className="DictionaryViewOnly">
        <Icon name="Lock" size={15} />
        <span>
            Athena has view-only access to the dictionary's database, so edits
            won't save yet.
        </span>
    </div>
);
