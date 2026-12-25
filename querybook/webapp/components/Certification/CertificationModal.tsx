import clsx from 'clsx';
import React, { useCallback, useState } from 'react';
import toast from 'react-hot-toast';

import {
    notifyDictionaryChanged,
    useCanEdit,
    useDictionaryResource,
} from 'components/Dictionary/useDictionary';
import {
    describeFilters,
    getClaudeLink,
    getClaudePrompt,
    getStanding,
    ICertifiedMeasure,
    STANDING_COLOR,
    STANDING_LABELS,
} from 'const/certification';
import { copy } from 'lib/utils';
import { generateFormattedDate } from 'lib/utils/datetime';
import { formatError } from 'lib/utils/error';
import { navigateWithinEnv } from 'lib/utils/query-string';
import { CertificationResource } from 'resource/certification';
import { DictionaryResource } from 'resource/dictionary';
import { Button } from 'ui/Button/Button';
import { ThemedCodeHighlight } from 'ui/CodeHighlight/ThemedCodeHighlight';
import { Loading } from 'ui/Loading/Loading';
import { Modal } from 'ui/Modal/Modal';

import './Certification.scss';

export const StandingPill: React.FC<{ measure: ICertifiedMeasure }> = ({
    measure,
}) => {
    const standing = getStanding(measure);
    return (
        <span className={clsx('DictionaryPill', STANDING_COLOR[standing])}>
            {STANDING_LABELS[standing]}
        </span>
    );
};

export function describeSignOff(measure: ICertifiedMeasure) {
    if (measure.state === 'none') {
        return 'Nobody has signed off on this measure yet.';
    }
    const signedOff = `Signed off by ${
        measure.certified_by
    } on ${generateFormattedDate(measure.certified_at)}.`;
    return measure.state === 'certified'
        ? signedOff
        : `${signedOff} Its SQL has changed since, so it needs another look.`;
}

function describeClaudeData(measure: ICertifiedMeasure) {
    if (!measure.claude_query) {
        return "Not on Claude Data's certified list.";
    }
    const listed = `On Claude Data's certified list as "${measure.claude_query.title}".`;
    if (measure.match === 'both') {
        const filters = describeFilters(measure.claude_query.filters ?? {});
        return filters
            ? `${listed} Its SQL there is the same, with its filters filled in: ${filters}.`
            : `${listed} Its SQL there is the same.`;
    }
    return measure.match === 'different'
        ? `${listed} Its SQL there is different.`
        : `${listed} Sign off here to compare the two.`;
}

const Sql: React.FC<{ title: string; value: string }> = ({ title, value }) => (
    <>
        <h3>{title}</h3>
        <div className="MeasureTable-sql">
            <ThemedCodeHighlight value={value} language="text/x-pgsql" />
        </div>
    </>
);

// One measure's certification: what was signed off, how it compares with
// Claude Data, and for admins the sign-off itself.
export const CertificationModal: React.FC<{
    environmentId: number;
    metric: { id: number; name: string };
    measure: ICertifiedMeasure;
    // Left out on the metric's own page
    showMetricLink?: boolean;
    onHide: () => void;
}> = ({ environmentId, metric, measure, showMetricLink, onHide }) => {
    const canEdit = useCanEdit();
    const getMetric = useCallback(
        () => DictionaryResource.getMetric(environmentId, metric.id),
        [environmentId, metric.id]
    );
    const { data, error } = useDictionaryResource(getMetric);
    const [saving, setSaving] = useState(false);
    const sqlQuery = data?.measures.find(
        (m) => m.key === measure.key
    )?.sql_query;

    const run = async (action: () => Promise<unknown>, message: string) => {
        setSaving(true);
        try {
            await action();
        } catch {
            // The reason is already on screen
            setSaving(false);
            return;
        }
        setSaving(false);
        notifyDictionaryChanged();
        toast.success(message);
    };

    const signOff = () =>
        run(
            () =>
                CertificationResource.certify(
                    environmentId,
                    metric.id,
                    measure.key,
                    sqlQuery
                ),
            `Signed off on ${measure.label}.`
        );
    const removeSignOff = () =>
        run(
            () =>
                CertificationResource.remove(
                    environmentId,
                    metric.id,
                    measure.key
                ),
            `Removed the sign-off on ${measure.label}.`
        );
    const certifyInClaude = () => {
        // The SQL as it was signed off, in case it has changed since
        const prompt = getClaudePrompt(
            metric.name,
            measure.label,
            measure.certified_sql
        );
        copy(prompt);
        window.open(getClaudeLink(prompt), '_blank', 'noopener');
        toast.success(
            "Copied the request. Paste it into Claude if it isn't there already."
        );
    };

    return (
        <Modal onHide={onHide} title={`${metric.name} › ${measure.label}`}>
            <div className="Certification-modal">
                <div className="Certification-summary">
                    <StandingPill measure={measure} />
                    <p>{describeSignOff(measure)}</p>
                    <p>{describeClaudeData(measure)}</p>
                </div>
                {!data ? (
                    error ? (
                        <p>{formatError(error)}</p>
                    ) : (
                        <Loading />
                    )
                ) : sqlQuery ? (
                    <Sql title="SQL now" value={sqlQuery} />
                ) : (
                    <p className="DictionaryFaint">
                        This measure has no SQL yet, so there is nothing to sign
                        off on.
                    </p>
                )}
                {measure.state === 'needs_review' && (
                    <Sql
                        title="SQL that was signed off"
                        value={measure.certified_sql}
                    />
                )}
                {measure.claude_query?.sql_query && (
                    <Sql
                        title="SQL in Claude Data"
                        value={measure.claude_query.sql_query}
                    />
                )}
                <div className="DictionaryForm-actions">
                    {canEdit && measure.state !== 'none' && (
                        <Button
                            title="Remove sign-off"
                            theme="text"
                            disabled={saving}
                            onClick={removeSignOff}
                        />
                    )}
                    <span className="DictionaryForm-space" />
                    {showMetricLink && (
                        <Button
                            title="Open metric"
                            onClick={() => {
                                onHide();
                                navigateWithinEnv(`/metric/${metric.id}/`);
                            }}
                        />
                    )}
                    {canEdit &&
                        sqlQuery &&
                        measure.state === 'certified' &&
                        measure.match !== 'both' && (
                            <Button
                                icon="ExternalLink"
                                title="Certify in Claude"
                                color="accent"
                                onClick={certifyInClaude}
                            />
                        )}
                    {canEdit && sqlQuery && measure.state !== 'certified' && (
                        <Button
                            icon="CheckCircle"
                            title="Sign off on this SQL"
                            color="accent"
                            isLoading={saving}
                            disabled={saving}
                            onClick={signOff}
                        />
                    )}
                </div>
            </div>
        </Modal>
    );
};
