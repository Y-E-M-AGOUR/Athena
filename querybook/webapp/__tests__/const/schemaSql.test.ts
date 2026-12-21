import { IGraphTable, indexGraph } from 'const/schemaGraph';
import {
    buildJoinQuery,
    buildSqlLibrary,
    quoteIdent,
    tableAliases,
} from 'const/schemaSql';

function table(
    id: number,
    schema: string,
    name: string,
    columns: Array<[string, string]>,
    primaryKey: string[] = []
): IGraphTable {
    return {
        id,
        schema,
        name,
        primary_key: primaryKey,
        row_estimate: null,
        size_bytes: null,
        columns: columns.map(([n, type]) => ({ name: n, type })),
    };
}

describe('quoteIdent', () => {
    test.each([
        ['users', 'users'],
        ['user', '"user"'],
        ['Order', '"Order"'],
        ['has space', '"has space"'],
        ['say "hi"', '"say ""hi"""'],
        ['2fa', '"2fa"'],
    ])('%s → %s', (name, quoted) => {
        expect(quoteIdent(name)).toBe(quoted);
    });
});

describe('buildSqlLibrary', () => {
    const parent = table(
        1,
        'public',
        'user',
        [
            ['tenant', 'int'],
            ['id', 'int'],
        ],
        ['tenant', 'id']
    );
    const child = table(
        2,
        'Sales',
        'orders',
        [
            ['id', 'int'],
            ['tenant', 'int'],
            ['user_id', 'int'],
            ['status', 'text'],
            ['created_at', 'timestamp without time zone'],
            ['updated_at', 'timestamp without time zone'],
        ],
        ['id']
    );
    const index = indexGraph({
        synced_at: null,
        reads_relationships: true,
        tables: [parent, child],
        relationships: [
            {
                from_table_id: child.id,
                from_columns: ['tenant', 'user_id'],
                to_table_id: parent.id,
                to_columns: ['tenant', 'id'],
                kind: 'inferred',
            },
        ],
    });
    const sql = (t: IGraphTable, key: string, column?: string) =>
        buildSqlLibrary(t, index)
            .items.find((i) => i.key === key)
            .sql(column);

    test('quotes names that need it, in the query and in literals', () => {
        expect(sql(child, 'preview')).toBe(
            'select *\nfrom "Sales".orders\nlimit 10;'
        );
        expect(sql(child, 'columns')).toContain(
            "where table_schema = 'Sales' and table_name = 'orders'"
        );
        expect(sql(child, 'size')).toContain(
            `pg_total_relation_size('"Sales".orders'::regclass)`
        );
    });

    test('joins on every column of a composite link and notes inferred links', () => {
        const join = sql(child, 'join-0');
        expect(join).toContain('(inferred link');
        expect(join).toContain(
            'join public."user" b\n' +
                '  on a.tenant = b.tenant\n' +
                '   and a.user_id = b.id'
        );
        const children = sql(parent, 'children-0');
        expect(children).toContain(
            'on c.tenant = p.tenant\n   and c.user_id = p.id'
        );
        expect(children).toContain('group by 1, 2');
    });

    test('picks the time column and offers activity queries only with one', () => {
        expect(sql(child, 'newest')).toContain('order by created_at desc');
        expect(sql(child, 'fresh')).toContain(
            'max(created_at) as newest_created, max(updated_at) as newest_updated'
        );
        const parentKeys = buildSqlLibrary(parent, index).items.map(
            (i) => i.key
        );
        expect(parentKeys).not.toContain('monthly');
        expect(parentKeys).not.toContain('fresh');
    });

    test('column queries default to the primary key and use the chosen column', () => {
        const library = buildSqlLibrary(child, index);
        expect(library.defaultColumn).toBe('id');
        expect(sql(child, 'top', 'status')).toContain('group by status');
    });
});

describe('tableAliases', () => {
    test('uses initials, numbers clashes and avoids reserved words', () => {
        const aliases = tableAliases([
            table(1, 'public', 'jobs_application', []),
            table(2, 'public', 'jobs_archive', []),
            table(3, 'public', 'order_summary', []),
            table(4, 'public', '2fa', []),
        ]);
        expect([...aliases.values()]).toEqual(['ja', 'ja2', 'os', 't2']);
        expect(tableAliases([table(5, 'public', 'as_of', [])]).get(5)).toBe(
            'ao'
        );
        expect(tableAliases([table(6, 'public', 'on', [])]).get(6)).toBe('o');
        expect(
            tableAliases([table(7, 'public', 'other_note', [])]).get(7)
        ).toBe('on2');
    });
});

describe('buildJoinQuery', () => {
    const users = table(1, 'public', 'users', [['id', 'int']], ['id']);
    const apps = table(2, 'public', 'applications', [
        ['id', 'int'],
        ['user_id', 'int'],
        ['role_id', 'int'],
    ]);
    const roles = table(3, 'Hiring', 'roles', [['id', 'int']], ['id']);
    const index = indexGraph({
        synced_at: null,
        reads_relationships: true,
        tables: [users, apps, roles],
        relationships: [],
    });
    const plan = {
        from_table_id: users.id,
        joins: [
            {
                table_id: apps.id,
                relationship: {
                    from_table_id: apps.id,
                    from_columns: ['user_id'],
                    to_table_id: users.id,
                    to_columns: ['id'],
                    kind: 'fk' as const,
                },
            },
            {
                table_id: roles.id,
                relationship: {
                    from_table_id: apps.id,
                    from_columns: ['role_id'],
                    to_table_id: roles.id,
                    to_columns: ['id'],
                    kind: 'inferred' as const,
                },
            },
        ],
    };

    test('joins along the plan, selects only picked tables and flags what was added', () => {
        expect(buildJoinQuery(plan, [users.id, roles.id], index)).toBe(
            [
                'select',
                '  u.*,',
                '  r.*',
                'from public.users u',
                '-- in between',
                'join public.applications a',
                '  on a.user_id = u.id',
                '-- inferred link: no constraint in the database',
                'join "Hiring".roles r',
                '  on a.role_id = r.id',
                'limit 100;',
            ].join('\n')
        );
    });
});
