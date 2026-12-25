-- The tables of Athena's metrics dictionary, for Postgres.
-- Run this once in your own database, then set the query engine's
-- dictionary_location to the start the table names share: dictionary_
-- To use another start or a schema, change every table name the same way,
-- such as analytics.dictionary_metrics, and set dictionary_location to
-- analytics.dictionary_
-- Athena fills in ids, defaults and timestamps itself, and logs every edit
-- in dictionary_change_history.

CREATE TABLE dictionary_change_history (
    id BIGSERIAL NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    entity_name TEXT,
    operation TEXT NOT NULL,
    changed_fields TEXT[],
    old_value JSONB,
    new_value JSONB,
    changed_by TEXT NOT NULL,
    changed_by_label TEXT,
    changed_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE dictionary_fields (
    field_id SERIAL NOT NULL,
    table_name TEXT NOT NULL,
    column_name TEXT NOT NULL,
    description TEXT,
    source_of_truth TEXT,
    owner_team TEXT,
    values JSONB NOT NULL,
    has_check BOOLEAN NOT NULL,
    status TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (field_id),
    UNIQUE (table_name, column_name)
);

CREATE TABLE dictionary_metrics (
    metric_id SERIAL NOT NULL,
    name TEXT NOT NULL,
    stage TEXT NOT NULL,
    subdomain TEXT,
    status TEXT NOT NULL,
    is_north_star BOOLEAN NOT NULL,
    hidden BOOLEAN NOT NULL,
    owner_team TEXT,
    owner_person TEXT,
    definition TEXT,
    base_population TEXT,
    caveats TEXT,
    mappings JSONB NOT NULL,
    cuts JSONB NOT NULL,
    sort_order INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (metric_id)
);

CREATE TABLE dictionary_segments (
    segment_id SERIAL NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    table_name TEXT,
    column_name TEXT,
    status TEXT NOT NULL,
    caveats TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (segment_id),
    UNIQUE (name)
);
