import React, { useCallback } from 'react';
import { useSelector } from 'react-redux';

import { AskBox } from 'components/Ask/AskBox';
import { IHomeChange, IHomeSummary } from 'const/ask';
import { ago, countOf } from 'const/dictionary';
import { useResource } from 'hooks/useResource';
import { navigateWithinEnv } from 'lib/utils/query-string';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { HomeResource } from 'resource/home';
import { Icon } from 'ui/Icon/Icon';
import { Link } from 'ui/Link/Link';

import 'components/Ask/Ask.scss';
import './AthenaHome.scss';

const STATIONS = [
    ['schema/', 'Schema Explorer', 'Network', 'Tables and how they link'],
    [
        'dictionary/certification/',
        'Certification',
        'CheckCircle',
        'Measures an admin has signed off on',
    ],
    [
        'dictionary/quality/',
        'Data quality',
        'Activity',
        'Records that need a fix',
    ],
    [
        'dictionary/who_can_edit/',
        'Who can edit',
        'Users',
        'Fields that may be edited, and by whom',
    ],
] as const;

const Stat: React.FC<{
    to: string;
    value: React.ReactNode;
    label: string;
    note?: string;
}> = ({ to, value, label, note }) => (
    <Link to={to} className="AthenaHome-stat">
        <div className="AthenaHome-stat-value">{value}</div>
        <div className="AthenaHome-stat-label">{label}</div>
        {note && <div className="AthenaHome-stat-note">{note}</div>}
    </Link>
);

function getChangeLink(envName: string, change: IHomeChange) {
    if (change.kind === 'fix') {
        return `/${envName}/dictionary/quality/`;
    }
    return change.metric_id && `/${envName}/metric/${change.metric_id}/`;
}

const Stats: React.FC<{ envName: string; summary: IHomeSummary }> = ({
    envName,
    summary: { dictionary, quality },
}) => (
    <div className="AthenaHome-stats">
        {dictionary && (
            <Stat
                to={`/${envName}/dictionary/certification/`}
                value={`${dictionary.certified} of ${dictionary.measures}`}
                label="Measures certified"
                note={
                    dictionary.needs_review > 0
                        ? `${dictionary.needs_review} ${
                              dictionary.needs_review === 1 ? 'needs' : 'need'
                          } another look`
                        : `Across ${countOf(dictionary.metrics, 'metric')}`
                }
            />
        )}
        <Stat
            to={`/${envName}/dictionary/quality/`}
            value={quality.flagged.toLocaleString()}
            label="Records needing a fix"
            note={
                quality.checks > 0
                    ? `Flagged by ${quality.failing_checks} of ${countOf(
                          quality.checks,
                          'check'
                      )}`
                    : 'No checks yet'
            }
        />
    </div>
);

// The dictionary's part of the home page: ask a question, see where things
// stand, and get to each page.
export const AthenaHome: React.FC = () => {
    const environment = useSelector(currentEnvironmentSelector);
    const getSummary = useCallback(
        () => HomeResource.get(environment.id),
        [environment.id]
    );
    const { data: summary } = useResource(getSummary);
    const envName = environment.name;
    // Ask Claude and Certification read the dictionary
    const hasDictionary = !!summary?.dictionary;

    return (
        <div className="AthenaHome">
            {hasDictionary && (
                <>
                    <div className="Landing-section-title">Ask Claude</div>
                    <AskBox
                        onAsk={(question) =>
                            navigateWithinEnv(
                                `/dictionary/ask/?q=${encodeURIComponent(
                                    question
                                )}`
                            )
                        }
                    />
                </>
            )}
            {summary && <Stats envName={envName} summary={summary} />}
            <div className="AthenaHome-stations">
                {STATIONS.filter(
                    ([path]) =>
                        hasDictionary || path !== 'dictionary/certification/'
                ).map(([path, name, icon, about]) => (
                    <Link
                        key={path}
                        to={`/${envName}/${path}`}
                        className="AthenaHome-station"
                    >
                        <Icon name={icon} size={16} />
                        <span>
                            <span className="AthenaHome-station-name">
                                {name}
                            </span>
                            <span className="AthenaHome-station-about">
                                {about}
                            </span>
                        </span>
                    </Link>
                ))}
            </div>
            {summary?.changes.length > 0 && (
                <>
                    <div className="Landing-section-title">Recent changes</div>
                    <div className="AthenaHome-changes">
                        {summary.changes.map((change, index) => {
                            const to = getChangeLink(envName, change);
                            return (
                                <div key={index} className="AthenaHome-change">
                                    <span>
                                        {change.by} {change.what}{' '}
                                        {to ? (
                                            <Link to={to}>{change.name}</Link>
                                        ) : (
                                            change.name
                                        )}
                                    </span>
                                    <span className="AthenaHome-change-time">
                                        {ago(change.at)}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </>
            )}
        </div>
    );
};
