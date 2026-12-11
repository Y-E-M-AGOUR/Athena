import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useSelector } from 'react-redux';

import {
    DICTIONARY_STATUSES,
    DictionaryStatus,
    IMeasure,
    IMetric,
    IMetricFields,
    STATUS_LABELS,
} from 'const/dictionary';
import { currentEnvironmentSelector } from 'redux/environment/selector';
import { Button } from 'ui/Button/Button';
import { Icon } from 'ui/Icon/Icon';

import { useMetricList } from './useMetricList';

const FIELD_KEYS: Array<keyof IMetricFields> = [
    'name',
    'area',
    'status',
    'is_north_star',
    'owner',
    'team',
    'definition',
    'population',
    'caveats',
];

function editableMeasure(measure: IMeasure): IMeasure {
    return {
        id: measure.id,
        label: measure.label,
        status: measure.status,
        is_rate: measure.is_rate,
        definition: measure.definition,
        sql_query: measure.sql_query,
    };
}

const StatusSelect: React.FC<{
    value: DictionaryStatus;
    onChange: (status: DictionaryStatus) => void;
    id?: string;
}> = ({ value, onChange, id }) => (
    <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as DictionaryStatus)}
    >
        {DICTIONARY_STATUSES.map((status) => (
            <option key={status} value={status}>
                {STATUS_LABELS[status]}
            </option>
        ))}
    </select>
);

export const MetricEditor: React.FC<{
    metric: IMetric;
    onCancel: () => void;
    onSave: (
        id: number,
        fields: Partial<IMetricFields>,
        measures: IMeasure[]
    ) => Promise<void>;
}> = ({ metric, onCancel, onSave }) => {
    const environment = useSelector(currentEnvironmentSelector);
    const { metrics } = useMetricList(environment.id);
    const areas = useMemo(
        () => [...new Set(metrics.map((m) => m.area).filter(Boolean))].sort(),
        [metrics]
    );

    const [fields, setFields] = useState<IMetricFields>(() => ({
        name: metric.name,
        area: metric.area,
        status: metric.status,
        is_north_star: metric.is_north_star,
        owner: metric.owner,
        team: metric.team,
        definition: metric.definition,
        population: metric.population,
        caveats: metric.caveats,
    }));
    const [measures, setMeasures] = useState<IMeasure[]>(() =>
        metric.measures.map(editableMeasure)
    );
    const [saving, setSaving] = useState(false);

    const setField = <K extends keyof IMetricFields>(
        key: K,
        value: IMetricFields[K]
    ) => setFields((current) => ({ ...current, [key]: value }));

    const setMeasure = (index: number, values: Partial<IMeasure>) =>
        setMeasures((current) =>
            current.map((measure, i) =>
                i === index ? { ...measure, ...values } : measure
            )
        );

    const save = async () => {
        if (!fields.name?.trim()) {
            toast.error('A metric needs a name.');
            return;
        }
        if (measures.some((measure) => !measure.label?.trim())) {
            toast.error('Every measure needs a name.');
            return;
        }
        const changed = Object.fromEntries(
            FIELD_KEYS.filter((key) => fields[key] !== metric[key]).map(
                (key) => [key, fields[key]]
            )
        );
        setSaving(true);
        try {
            await onSave(metric.id, changed, measures);
        } catch {
            setSaving(false);
        }
    };

    return (
        <div className="MetricPage single">
            <div className="MetricPage-main">
                <div className="DictionaryCrumb">
                    Metrics <Icon name="ChevronRight" size={14} />
                    {metric.area || 'Uncategorized'}
                    <Icon name="ChevronRight" size={14} />
                    Editing
                </div>
                <div className="DictionaryField">
                    <label htmlFor="metric-name">Name</label>
                    <input
                        id="metric-name"
                        className="MetricEditor-title"
                        value={fields.name ?? ''}
                        onChange={(e) => setField('name', e.target.value)}
                    />
                </div>
                <div className="MetricEditor-grid">
                    <div className="DictionaryField">
                        <label htmlFor="metric-status">Status</label>
                        <StatusSelect
                            id="metric-status"
                            value={fields.status}
                            onChange={(status) => setField('status', status)}
                        />
                    </div>
                    <div className="DictionaryField">
                        <label htmlFor="metric-area">Area</label>
                        <input
                            id="metric-area"
                            list="metric-areas"
                            value={fields.area ?? ''}
                            onChange={(e) => setField('area', e.target.value)}
                        />
                        <datalist id="metric-areas">
                            {areas.map((area) => (
                                <option key={area} value={area} />
                            ))}
                        </datalist>
                    </div>
                    <div className="DictionaryField">
                        <label htmlFor="metric-team">Team</label>
                        <input
                            id="metric-team"
                            value={fields.team ?? ''}
                            onChange={(e) => setField('team', e.target.value)}
                        />
                    </div>
                    <div className="DictionaryField">
                        <label htmlFor="metric-owner">Owner</label>
                        <input
                            id="metric-owner"
                            value={fields.owner ?? ''}
                            onChange={(e) => setField('owner', e.target.value)}
                        />
                    </div>
                </div>
                <label className="MetricEditor-check">
                    <input
                        type="checkbox"
                        checked={fields.is_north_star}
                        onChange={(e) =>
                            setField('is_north_star', e.target.checked)
                        }
                    />
                    North star metric
                </label>
                <div className="DictionaryField">
                    <label htmlFor="metric-definition">
                        Definition · plain English, so a teammate could work it
                        out by hand
                    </label>
                    <textarea
                        id="metric-definition"
                        rows={8}
                        value={fields.definition ?? ''}
                        onChange={(e) => setField('definition', e.target.value)}
                    />
                </div>
                <div className="DictionaryField">
                    <label htmlFor="metric-population">
                        Population · who's counted before any measure-specific
                        filter
                    </label>
                    <textarea
                        id="metric-population"
                        rows={3}
                        value={fields.population ?? ''}
                        onChange={(e) => setField('population', e.target.value)}
                    />
                </div>
                <div className="DictionaryField">
                    <label htmlFor="metric-caveats">
                        Caveats · blank lines separate them
                    </label>
                    <textarea
                        id="metric-caveats"
                        rows={5}
                        value={fields.caveats ?? ''}
                        onChange={(e) => setField('caveats', e.target.value)}
                    />
                </div>

                <h2 className="MetricEditor-measures">Measures</h2>
                {measures.map((measure, index) => (
                    <div
                        key={measure.id ?? `new-${index}`}
                        className="MetricEditor-measure"
                    >
                        <div className="MetricEditor-measure-head">
                            <input
                                aria-label="Measure name"
                                placeholder="Measure name"
                                value={measure.label ?? ''}
                                onChange={(e) =>
                                    setMeasure(index, { label: e.target.value })
                                }
                            />
                            <StatusSelect
                                value={measure.status}
                                onChange={(status) =>
                                    setMeasure(index, { status })
                                }
                            />
                            <Button
                                icon="Trash"
                                theme="text"
                                aria-label="Remove measure"
                                onClick={() =>
                                    setMeasures((current) =>
                                        current.filter((_, i) => i !== index)
                                    )
                                }
                            />
                        </div>
                        <textarea
                            aria-label="Measure definition"
                            placeholder="What this measure counts"
                            rows={2}
                            value={measure.definition ?? ''}
                            onChange={(e) =>
                                setMeasure(index, {
                                    definition: e.target.value,
                                })
                            }
                        />
                        <textarea
                            aria-label="Measure SQL"
                            placeholder="SQL. It becomes a cell in the notebook."
                            className="mono"
                            rows={8}
                            value={measure.sql_query ?? ''}
                            onChange={(e) =>
                                setMeasure(index, { sql_query: e.target.value })
                            }
                        />
                    </div>
                ))}
                <Button
                    icon="Plus"
                    title="Add measure"
                    onClick={() =>
                        setMeasures((current) => [
                            ...current,
                            {
                                label: '',
                                status: 'draft',
                                is_rate: false,
                                definition: '',
                                sql_query: '',
                            },
                        ])
                    }
                />

                <div className="MetricEditor-savebar">
                    <span className="MetricEditor-savebar-note">
                        Saving updates the dictionary and this metric's
                        notebook, and records the change.
                    </span>
                    <Button title="Cancel" onClick={onCancel} />
                    <Button
                        title="Save changes"
                        color="accent"
                        onClick={save}
                        isLoading={saving}
                        disabled={saving}
                    />
                </div>
            </div>
        </div>
    );
};
