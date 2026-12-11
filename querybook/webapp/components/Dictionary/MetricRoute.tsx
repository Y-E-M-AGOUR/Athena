import React from 'react';
import { Route, RouteComponentProps, Switch } from 'react-router-dom';

import { DictionaryTablePage } from './DictionaryTablePage';
import { MetricPage } from './MetricPage';

import './Dictionary.scss';

const MetricRoute: React.FC<RouteComponentProps> = () => (
    <div className="MetricRoute">
        <Switch>
            <Route
                path="/:env/metric/:id/"
                render={({ match }) => (
                    <MetricPage metricId={Number(match.params['id'])} />
                )}
            />
            <Route
                path="/:env/dictionary/table/:name/"
                render={({ match }) => (
                    <DictionaryTablePage
                        tableName={decodeURIComponent(match.params['name'])}
                    />
                )}
            />
            <Route>
                <div className="MetricPage-empty">
                    <h1>Metrics</h1>
                    <p>
                        Pick a metric from the list to see its definition,
                        measures and notebook.
                    </p>
                </div>
            </Route>
        </Switch>
    </div>
);

export default MetricRoute;
