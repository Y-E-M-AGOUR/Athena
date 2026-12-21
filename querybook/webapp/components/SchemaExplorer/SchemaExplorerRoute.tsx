import React from 'react';
import { useSelector } from 'react-redux';
import { Redirect, RouteComponentProps } from 'react-router-dom';

import { queryMetastoresSelector } from 'redux/dataSources/selector';
import { Message } from 'ui/Message/Message';

import { SchemaExplorer } from './SchemaExplorer';

import './SchemaExplorer.scss';

type Props = RouteComponentProps<{ env: string; metastoreId?: string }>;

const SchemaExplorerRoute: React.FC<Props> = ({ match }) => {
    const metastores = useSelector(queryMetastoresSelector);
    const { env, metastoreId } = match.params;

    if (!metastores.length) {
        return (
            <div className="SchemaExplorer-empty">
                <Message
                    type="info"
                    title="No database connected"
                    message="Schema Explorer maps a metastore's tables. Ask an admin to connect one to this environment."
                />
            </div>
        );
    }
    const metastore = metastores.find((m) => String(m.id) === metastoreId);
    if (!metastore) {
        return <Redirect to={`/${env}/schema/${metastores[0].id}/`} />;
    }
    return (
        <SchemaExplorer
            key={metastore.id}
            metastore={metastore}
            metastores={metastores}
            envName={env}
        />
    );
};

export default SchemaExplorerRoute;
