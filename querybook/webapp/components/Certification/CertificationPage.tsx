import clsx from 'clsx';
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import { ImportButton } from 'components/Dictionary/ImportButton';
import {
    notifyDictionaryChanged,
    useCanEdit,
} from 'components/Dictionary/useDictionary';
import {
    CertificationStanding,
    getStanding,
    STANDING_COLOR,
    STANDING_LABELS,
} from 'const/certification';
import { useBrowserTitle } from 'hooks/useBrowserTitle';
import { generateFormattedDate } from 'lib/utils/datetime';
import { formatError } from 'lib/utils/error';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { CertificationResource } from 'resource/certification';
import { Button } from 'ui/Button/Button';
import { Link } from 'ui/Link/Link';
import { Loading } from 'ui/Loading/Loading';
import { SearchBar } from 'ui/SearchBar/SearchBar';

import {
    CertificationModal,
    describeSignOff,
    StandingPill,
} from './CertificationModal';
import { useCertifications } from './useCertifications';

// The page shares its layout with Who can edit
import 'components/EditMap/EditMap.scss';

const STANDINGS = Object.keys(STANDING_LABELS) as CertificationStanding[];

export const CertificationPage: React.FC = () => {
    const environment = useSelector(currentEnvironmentSelector);
    const { data, error } = useCertifications(environment.id);
    const canEdit = useCanEdit();
    const [standing, setStanding] = useState<CertificationStanding>(null);
    const [query, setQuery] = useState('');
    // Kept by key, so the dialog shows the measure as it is after a sign-off
    const [openKey, setOpenKey] = useState<string>(null);
    useBrowserTitle('Certification');

    const rows = useMemo(
        () =>
            (data?.metrics ?? []).flatMap((metric) =>
                metric.measures.map((measure) => ({
                    id: `${metric.id}:${measure.key}`,
                    metric,
                    measure,
                    standing: getStanding(measure),
                }))
            ),
        [data]
    );

    if (!data) {
        return error ? (
            <div className="MetricPage-empty">
                <h1>Couldn't load certification</h1>
                <p>{formatError(error)}</p>
            </div>
        ) : (
            <Loading fullHeight />
        );
    }

    const q = query.trim().toLowerCase();
    const shown = rows.filter(
        (row) =>
            (!standing || row.standing === standing) &&
            `${row.metric.name} ${row.measure.label}`.toLowerCase().includes(q)
    );
    const open = rows.find((row) => row.id === openKey);

    const importQueries = async (content: unknown) => {
        const queries = (content as { queries?: unknown })?.queries ?? content;
        const { data: imported } =
            await CertificationResource.importClaudeQueries(
                environment.id,
                queries
            );
        toast.success(
            `Claude Data's list now has ${imported.count} certified ${
                imported.count === 1 ? 'query' : 'queries'
            }.`
        );
        notifyDictionaryChanged();
    };

    return (
        <div className="MetricPage single EditMap Certification">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">Dictionary</div>
                <div className="EditMap-title">
                    <h1>Certification</h1>
                    {canEdit && (
                        <ImportButton
                            title="Import Claude Data's list"
                            onContent={importQueries}
                        />
                    )}
                </div>
                <p className="EditMap-intro">
                    An admin certifies a measure by signing off on its SQL. If
                    the SQL changes afterwards, the measure needs another look.
                    Claude Data keeps its own list of certified queries, and
                    each measure is compared with it.{' '}
                    {data.imported_at
                        ? `That list was last imported on ${generateFormattedDate(
                              data.imported_at
                          )}.`
                        : "That list hasn't been imported yet."}
                </p>
                <div className="EditMap-filters">
                    {STANDINGS.map((key) => (
                        <button
                            key={key}
                            className={clsx(
                                'DictionaryPill',
                                STANDING_COLOR[key],
                                { faded: standing && standing !== key }
                            )}
                            aria-pressed={standing === key}
                            onClick={() =>
                                setStanding(standing === key ? null : key)
                            }
                        >
                            {STANDING_LABELS[key]}{' '}
                            {rows.filter((row) => row.standing === key).length}
                        </button>
                    ))}
                    <SearchBar
                        value={query}
                        onSearch={setQuery}
                        placeholder="Search metrics and measures"
                        transparent
                    />
                </div>
                <section>
                    {shown.length ? (
                        <div className="DictionaryTable">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Metric</th>
                                        <th>Measure</th>
                                        <th>Standing</th>
                                        <th>Sign-off</th>
                                        <th aria-label="Open" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {shown.map(({ id, metric, measure }) => (
                                        <tr key={id}>
                                            <td>
                                                <Link
                                                    to={`/${environment.name}/metric/${metric.id}/`}
                                                >
                                                    {metric.name}
                                                </Link>
                                            </td>
                                            <td>{measure.label}</td>
                                            <td>
                                                <StandingPill
                                                    measure={measure}
                                                />
                                            </td>
                                            <td
                                                className={clsx({
                                                    DictionaryFaint:
                                                        measure.state ===
                                                        'none',
                                                })}
                                            >
                                                {measure.state === 'none'
                                                    ? measure.has_sql
                                                        ? 'None yet'
                                                        : 'No SQL to sign off on'
                                                    : describeSignOff(measure)}
                                            </td>
                                            <td>
                                                <Button
                                                    title={
                                                        canEdit
                                                            ? 'Review'
                                                            : 'View'
                                                    }
                                                    theme="text"
                                                    size="small"
                                                    onClick={() =>
                                                        setOpenKey(id)
                                                    }
                                                />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <p className="DictionaryFaint">
                            {rows.length
                                ? 'Nothing matches.'
                                : 'The dictionary has no measures yet.'}
                        </p>
                    )}
                </section>
                {data.unmatched_queries.length > 0 && (
                    <section>
                        <h2>
                            In Claude Data, matching no measure{' '}
                            <span className="DictionaryCount">
                                {data.unmatched_queries.length}
                            </span>
                        </h2>
                        <p className="EditMap-intro">
                            These certified queries name a metric or measure the
                            dictionary doesn't have under that name.
                        </p>
                        <ul className="EditMap-rules">
                            {data.unmatched_queries.map((claudeQuery) => (
                                <li key={claudeQuery.query_id}>
                                    <div>
                                        <b>{claudeQuery.title}</b>
                                        {claudeQuery.description && (
                                            <span className="DictionaryFaint">
                                                {' '}
                                                {claudeQuery.description}
                                            </span>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
            {open && (
                <CertificationModal
                    environmentId={environment.id}
                    metric={open.metric}
                    measure={open.measure}
                    showMetricLink
                    onHide={() => setOpenKey(null)}
                />
            )}
        </div>
    );
};
