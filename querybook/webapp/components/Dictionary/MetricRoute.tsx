import React from 'react';
import { Redirect, Route, RouteComponentProps, Switch } from 'react-router-dom';

import { DictionaryTablePage } from './DictionaryTablePage';
import { MetricPage } from './MetricPage';

import './Dictionary.scss';

const MetricRoute: React.FC<RouteComponentProps<{ env: string }>> = ({
    match,
}) => (
    <div className="MetricRoute">
        <Switch>
            <Route
                path="/:env/metric/:id/"
                render={({ match }) => (
                    <MetricPage
                        key={match.params['id']}
                        metricId={Number(match.params['id'])}
                    />
                )}
            />
            <Route
                path="/:env/dictionary/table/:name/"
                render={({ match }) => (
                    <DictionaryTablePage
                        key={match.params['name']}
                        tableName={decodeURIComponent(match.params['name'])}
                    />
                )}
            />
            {/* No metric chosen: the list is in the sidebar, so go home */}
            <Redirect to={`/${match.params.env}/`} />
        </Switch>
    </div>
);

export default MetricRoute;
