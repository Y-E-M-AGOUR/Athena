// Starter queries for one table, ported from the Atlas's SQL library.
// They are written for PostgreSQL.

import {
    IGraphIndex,
    IGraphRelationship,
    IGraphTable,
    IJoinPlan,
} from './schemaGraph';

const RESERVED = new Set(
    (
        'all,analyse,analyze,and,any,array,as,asc,asymmetric,between,both,by,' +
        'case,cast,check,collate,column,constraint,create,current_date,' +
        'current_time,current_timestamp,current_user,default,deferrable,desc,' +
        'distinct,do,else,end,except,false,fetch,for,foreign,from,grant,group,' +
        'having,in,initially,intersect,into,is,join,lateral,leading,left,like,' +
        'limit,localtime,localtimestamp,not,null,offset,on,only,or,order,' +
        'placing,primary,references,returning,right,select,session_user,some,' +
        'symmetric,table,then,to,trailing,true,union,unique,user,using,' +
        'variadic,when,where,window,with'
    ).split(',')
);

/** A Postgres identifier, quoted only when it has to be. */
export function quoteIdent(name: string): string {
    return /^[a-z_][a-z0-9_]*$/.test(name) && !RESERVED.has(name)
        ? name
        : `"${name.replace(/"/g, '""')}"`;
}

export function quoteTable(table: IGraphTable): string {
    return `${quoteIdent(table.schema)}.${quoteIdent(table.name)}`;
}

export function readableColumns(table: IGraphTable) {
    return table.columns.filter(
        (c) => !table.unreadable_columns.includes(c.name)
    );
}

/** What to select for "every column". Postgres refuses `*` when the login
 * may not read one of them, so then the readable ones are listed. */
function selectAll(table: IGraphTable, alias?: string): string {
    const prefix = alias ? `${alias}.` : '';
    const readable = readableColumns(table);
    return table.unreadable_columns.length && readable.length
        ? readable.map((c) => `${prefix}${quoteIdent(c.name)}`).join(', ')
        : `${prefix}*`;
}

function literal(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

/** `a.x = b.y`, one line per column of a composite key. `from` is the
 * alias of the relationship's from-table, `to` of its to-table. */
function joinCondition(r: IGraphRelationship, from: string, to: string) {
    return r.from_columns
        .map(
            (c, i) =>
                `${from}.${quoteIdent(c)} = ${to}.${quoteIdent(
                    r.to_columns[i]
                )}`
        )
        .join('\n   and ');
}

export type SqlGroup = 'Explore' | 'Quality' | 'Activity' | 'Relationships';

export interface ISqlItem {
    group: SqlGroup;
    key: string;
    label: string;
    // Quality queries run on one column the reader picks
    usesColumn: boolean;
    sql: (column: string) => string;
}

const MAX_RELATIONSHIP_QUERIES = 24;
const MAX_NULL_COLUMNS = 60;

export function buildSqlLibrary(table: IGraphTable, index: IGraphIndex) {
    const tn = quoteTable(table);
    const q = quoteIdent;
    const columns = readableColumns(table);
    // Sorting by a key the login may not read would fail too
    const pk = table.primary_key.filter((name) =>
        columns.some((c) => c.name === name)
    );
    const isTime = (type: string) => /timestamp|date/i.test(type);
    const created =
        columns.find((c) =>
            /^(created_at|inserted_at|created|created_on)$/i.test(c.name)
        ) ?? columns.find((c) => /_at$/.test(c.name) && isTime(c.type));
    const updated = columns.find((c) =>
        /^(updated_at|modified_at)$/i.test(c.name)
    );
    const orderColumn = created?.name ?? pk[0] ?? columns[0]?.name;
    const defaultColumn =
        pk[0] ??
        (
            columns.find((c) =>
                /(status|type|stage|source|role|category|state)$/i.test(c.name)
            ) ?? columns[0]
        )?.name;
    const schemaAndName = `where table_schema = ${literal(
        table.schema
    )} and table_name = ${literal(table.name)}`;

    const items: ISqlItem[] = [];
    const add = (
        group: SqlGroup,
        key: string,
        label: string,
        sql: (column: string) => string,
        usesColumn = false
    ) => items.push({ group, key, label, sql, usesColumn });

    add(
        'Explore',
        'preview',
        'First 10 rows',
        () => `select ${selectAll(table)}\nfrom ${tn}\nlimit 10;`
    );
    if (created || pk.length) {
        add(
            'Explore',
            'newest',
            'Newest 20',
            () =>
                `-- Newest rows, ordered by ${orderColumn}\nselect ${selectAll(
                    table
                )}\nfrom ${tn}\norder by ${q(orderColumn)} desc\nlimit 20;`
        );
    }
    add(
        'Explore',
        'count',
        'Row count',
        () =>
            `-- Exact row count (the map shows the database's estimate)\nselect count(*) as row_count\nfrom ${tn};`
    );
    add(
        'Explore',
        'columns',
        'Column list',
        () =>
            `select column_name, data_type, is_nullable, column_default\nfrom information_schema.columns\n${schemaAndName}\norder by ordinal_position;`
    );

    if (columns.length) {
        add('Quality', 'nulls', 'NULLs per column', () => {
            const listed = columns.slice(0, MAX_NULL_COLUMNS);
            const counts = listed
                .map(
                    (c) =>
                        `  count(*) filter (where ${q(c.name)} is null) as ${q(
                            `${c.name}_nulls`
                        )}`
                )
                .join(',\n');
            const note =
                columns.length > MAX_NULL_COLUMNS
                    ? `\n-- first ${MAX_NULL_COLUMNS} of ${columns.length} columns`
                    : '';
            return `-- How many rows leave each column empty\nselect\n  count(*) as total_rows,\n${counts}\nfrom ${tn};${note}`;
        });
        add(
            'Quality',
            'top',
            'Top values',
            (col) =>
                `select ${q(col)}, count(*) as n\nfrom ${tn}\ngroup by ${q(
                    col
                )}\norder by n desc\nlimit 25;`,
            true
        );
        add(
            'Quality',
            'distinct',
            'Distinct and NULL',
            (col) =>
                `select\n  count(*) as total_rows,\n  count(distinct ${q(
                    col
                )}) as distinct_values,\n  count(*) filter (where ${q(
                    col
                )} is null) as nulls\nfrom ${tn};`,
            true
        );
        add(
            'Quality',
            'dupes',
            'Duplicates',
            (col) =>
                `-- Values of ${col} that appear more than once\nselect ${q(
                    col
                )}, count(*) as n\nfrom ${tn}\ngroup by ${q(
                    col
                )}\nhaving count(*) > 1\norder by n desc\nlimit 50;`,
            true
        );
        add(
            'Quality',
            'range',
            'Min and max',
            (col) =>
                `select min(${q(col)}) as min_value, max(${q(
                    col
                )}) as max_value\nfrom ${tn};`,
            true
        );
    }

    if (created) {
        const c = q(created.name);
        add(
            'Activity',
            'monthly',
            'Rows per month',
            () =>
                `select date_trunc('month', ${c}) as month, count(*) as new_rows\nfrom ${tn}\ngroup by 1\norder by 1 desc\nlimit 24;`
        );
        add(
            'Activity',
            'recent',
            'Last 30 days',
            () =>
                `select count(*) as rows_last_30_days\nfrom ${tn}\nwhere ${c} >= now() - interval '30 days';`
        );
    }
    if (created || updated) {
        const parts = [
            created && `max(${q(created.name)}) as newest_created`,
            updated && `max(${q(updated.name)}) as newest_updated`,
        ].filter(Boolean);
        add(
            'Activity',
            'fresh',
            'Freshness',
            () =>
                `-- When was this table last written to?\nselect ${parts.join(
                    ', '
                )}\nfrom ${tn};`
        );
    }
    add(
        'Activity',
        'stats',
        'Reads and writes',
        () =>
            `-- Postgres activity counters for this table\nselect n_live_tup, n_dead_tup, seq_scan, idx_scan,\n       n_tup_ins, n_tup_upd, n_tup_del,\n       last_autovacuum, last_autoanalyze\nfrom pg_stat_user_tables\nwhere schemaname = ${literal(
                table.schema
            )} and relname = ${literal(table.name)};`
    );
    add(
        'Activity',
        'size',
        'Size on disk',
        () =>
            `select pg_size_pretty(pg_total_relation_size(${literal(
                tn
            )}::regclass)) as total_size,\n       pg_size_pretty(pg_relation_size(${literal(
                tn
            )}::regclass)) as table_only;`
    );

    const note = (r: IGraphRelationship) =>
        r.kind === 'inferred'
            ? ' (inferred link: no constraint in the database)'
            : '';
    (index.outgoing.get(table.id) ?? [])
        .slice(0, MAX_RELATIONSHIP_QUERIES)
        .forEach((r, i) => {
            const parent = index.tables.get(r.to_table_id);
            const via = r.from_columns.join(', ');
            add(
                'Relationships',
                `join-${i}`,
                `Join to ${parent.name}`,
                () =>
                    `-- ${table.name} → ${parent.name} via ${via}${note(
                        r
                    )}\nselect ${selectAll(table, 'a')}, ${selectAll(
                        parent,
                        'b'
                    )}\nfrom ${tn} a\njoin ${quoteTable(
                        parent
                    )} b\n  on ${joinCondition(r, 'a', 'b')}\nlimit 20;`
            );
            add(
                'Relationships',
                `orphans-${i}`,
                `Orphans vs ${parent.name}`,
                () =>
                    `-- ${table.name} rows whose ${via} matches no ${
                        parent.name
                    } row${note(
                        r
                    )}\nselect count(*) as orphan_rows\nfrom ${tn} a\nleft join ${quoteTable(
                        parent
                    )} b\n  on ${joinCondition(
                        r,
                        'a',
                        'b'
                    )}\nwhere ${r.from_columns
                        .map((c) => `a.${q(c)} is not null`)
                        .join(' and ')}\n  and b.${q(r.to_columns[0])} is null;`
            );
        });
    (index.incoming.get(table.id) ?? [])
        .slice(0, MAX_RELATIONSHIP_QUERIES)
        .forEach((r, i) => {
            const child = index.tables.get(r.from_table_id);
            add(
                'Relationships',
                `children-${i}`,
                `Children in ${child.name}`,
                () =>
                    `-- How many ${child.name} rows point at each ${
                        table.name
                    } row${note(r)}\nselect ${r.to_columns
                        .map((c) => `p.${q(c)}`)
                        .join(', ')}, count(c.${q(
                        r.from_columns[0]
                    )}) as child_rows\nfrom ${tn} p\nleft join ${quoteTable(
                        child
                    )} c\n  on ${joinCondition(
                        r,
                        'c',
                        'p'
                    )}\ngroup by ${r.to_columns
                        .map((_, n) => n + 1)
                        .join(', ')}\norder by child_rows desc\nlimit 20;`
            );
        });

    return { items, defaultColumn };
}

/** Short aliases from a table's initials (`jobs_application` → `ja`),
 * numbered when two tables would share one. */
export function tableAliases(tables: IGraphTable[]): Map<number, string> {
    const used = new Set<string>();
    const aliases = new Map<number, string>();
    for (const table of tables) {
        let base = table.name
            .split(/[^a-zA-Z0-9]+/)
            .filter(Boolean)
            .map((word) => word[0])
            .join('')
            .toLowerCase();
        if (!/^[a-z]/.test(base)) {
            base = `t${base}`;
        }
        let alias = base;
        for (let n = 2; used.has(alias) || RESERVED.has(alias); n++) {
            alias = `${base}${n}`;
        }
        used.add(alias);
        aliases.set(table.id, alias);
    }
    return aliases;
}

const JOIN_ROW_LIMIT = 100;

/**
 * One query joining the picked tables along the plan's relationships.
 * Tables the plan adds in between are joined but not selected.
 */
export function buildJoinQuery(
    plan: IJoinPlan,
    pickedIds: number[],
    index: IGraphIndex
): string {
    const ordered = [
        plan.from_table_id,
        ...plan.joins.map((j) => j.table_id),
    ].map((id) => index.tables.get(id));
    const alias = tableAliases(ordered);
    const picked = new Set(pickedIds);
    const columns = ordered
        .filter((t) => picked.has(t.id))
        .map((t) => `  ${selectAll(t, alias.get(t.id))}`)
        .join(',\n');
    const joins = plan.joins.map(({ table_id: id, relationship: r }) => {
        const table = index.tables.get(id);
        const notes = [
            !picked.has(id) && 'in between',
            r.kind === 'inferred' &&
                'inferred link: no constraint in the database',
        ].filter(Boolean);
        return `${
            notes.length ? `-- ${notes.join('; ')}\n` : ''
        }join ${quoteTable(table)} ${alias.get(id)}\n  on ${joinCondition(
            r,
            alias.get(r.from_table_id),
            alias.get(r.to_table_id)
        )}`;
    });
    const first = ordered[0];
    return [
        `select\n${columns}`,
        `from ${quoteTable(first)} ${alias.get(first.id)}`,
        ...joins,
        `limit ${JOIN_ROW_LIMIT};`,
    ].join('\n');
}
