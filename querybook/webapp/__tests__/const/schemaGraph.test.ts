import {
    CARD,
    cardColumns,
    coreLanes,
    familiesOf,
    formatBytes,
    ICoreMetric,
    IGraphRelationship,
    IGraphTable,
    indexGraph,
    layoutCore,
    layoutEverything,
    linkingTables,
    OTHER_FAMILY,
    searchTables,
} from 'const/schemaGraph';

let nextId = 1;
function table(
    schema: string,
    name: string,
    columns: string[] = ['id']
): IGraphTable {
    return {
        id: nextId++,
        schema,
        name,
        primary_key: ['id'],
        row_estimate: null,
        size_bytes: null,
        unreadable_columns: [],
        columns: columns.map((c) => ({ name: c, type: 'int' })),
    };
}

describe('familiesOf', () => {
    test('groups names sharing a prefix and leaves singletons in Other', () => {
        const families = familiesOf([
            'jobs_role',
            'jobs_task',
            'users',
            'audit_log',
        ]);
        expect(Object.fromEntries(families)).toEqual({
            'jobs_*': ['jobs_role', 'jobs_task'],
            [OTHER_FAMILY]: ['users', 'audit_log'],
        });
    });
});

describe('layoutEverything', () => {
    const tables = [
        table('public', 'jobs_role'),
        table('public', 'jobs_task'),
        table('public', 'users'),
        table('ops', 'notes'),
    ];
    const layout = layoutEverything(tables);

    test('places every table once, schemas in name order', () => {
        expect(layout.tables.map((p) => p.id).sort()).toEqual(
            tables.map((t) => t.id).sort()
        );
        expect(layout.labels.map((s) => [s.schema, s.count])).toEqual([
            ['ops', 1],
            ['public', 3],
        ]);
    });

    test('no two cards overlap', () => {
        const boxes = layout.tables;
        for (const a of boxes) {
            for (const b of boxes) {
                if (a !== b) {
                    const apart =
                        Math.abs(a.x - b.x) >= CARD.width ||
                        Math.abs(a.y - b.y) >= CARD.height;
                    expect(apart).toBe(true);
                }
            }
        }
    });

    test('each card sits inside its family box', () => {
        const byId = new Map(tables.map((t) => [t.id, t]));
        for (const p of layout.tables) {
            const box = layout.families.find(
                (f) =>
                    p.x >= f.x &&
                    p.y >= f.y &&
                    p.x + CARD.width <= f.x + f.width &&
                    p.y + CARD.height <= f.y + f.height
            );
            expect(box).toBeDefined();
            if (byId.get(p.id).name.startsWith('jobs_')) {
                expect(box.label).toBe('jobs_*');
            }
        }
    });
});

describe('searchTables', () => {
    const users = table('public', 'users', ['id', 'email']);
    const userNotes = table('ops', 'user_notes', ['id', 'body']);
    const cohorts = table('public', 'cohorts', ['id', 'user_id']);
    const all = [cohorts, userNotes, users];

    test('ranks exact name, then name matches, then column matches', () => {
        expect(searchTables(all, 'USERS').map((h) => h.table)).toEqual([users]);
        expect(searchTables(all, 'user').map((h) => h.table)).toEqual([
            userNotes,
            users,
            cohorts,
        ]);
        expect(searchTables(all, 'user')[2].columns).toEqual(['user_id']);
    });

    test('needs two characters', () => {
        expect(searchTables(all, ' u ')).toEqual([]);
    });
});

describe('indexGraph', () => {
    test('drops relationships to tables the graph does not hold', () => {
        const a = table('public', 'a');
        const b = table('public', 'b');
        const link = {
            from_table_id: a.id,
            from_columns: ['b_id'],
            to_table_id: b.id,
            to_columns: ['id'],
            kind: 'fk' as const,
        };
        const index = indexGraph({
            synced_at: null,
            reads_relationships: true,
            tables: [a, b],
            relationships: [link, { ...link, to_table_id: 9999 }],
        });
        expect(index.outgoing.get(a.id)).toEqual([link]);
        expect(index.incoming.get(b.id)).toEqual([link]);
    });
});

describe('formatBytes', () => {
    test.each([
        [null, 'Unknown'],
        [512, '512 B'],
        [16384, '16 KB'],
        [5 * 1024 * 1024 + 1, '5.0 MB'],
    ])('%p → %s', (bytes, expected) => {
        expect(formatBytes(bytes)).toBe(expected);
    });
});

function link(
    from: IGraphTable,
    to: IGraphTable,
    column: string,
    kind: 'fk' | 'inferred' = 'fk'
): IGraphRelationship {
    return {
        from_table_id: from.id,
        from_columns: [column],
        to_table_id: to.id,
        to_columns: ['id'],
        kind,
    };
}

function graphOf(tables: IGraphTable[], relationships: IGraphRelationship[]) {
    return indexGraph({
        synced_at: null,
        reads_relationships: true,
        tables,
        relationships,
    });
}

function metric(id: number, area: string): ICoreMetric {
    return { id, name: `Metric ${id}`, area };
}

describe('dictionary core', () => {
    const users = table('public', 'users');
    const enrollments = table('public', 'enrollments', ['id', 'user_id']);
    const jobs = table('public', 'jobs', ['id', 'user_id']);
    const placements = table('public', 'placements', [
        'id',
        'user_id',
        'job_id',
    ]);
    const notes = table('public', 'notes', ['id', 'user_id']);
    const index = graphOf(
        [users, enrollments, jobs, placements, notes],
        [
            link(enrollments, users, 'user_id'),
            link(jobs, users, 'user_id'),
            link(placements, users, 'user_id'),
            link(placements, jobs, 'job_id', 'inferred'),
            link(notes, users, 'user_id'),
        ]
    );
    const metricsByTable = new Map([
        // Mostly Enrollment, so users sits in Enrollment
        [
            users.id,
            [
                metric(1, 'Enrollment'),
                metric(2, 'Enrollment'),
                metric(3, 'Jobs'),
            ],
        ],
        [enrollments.id, [metric(1, 'Enrollment')]],
        [jobs.id, [metric(3, 'Jobs')]],
    ]);
    const coreIds = new Set(metricsByTable.keys());

    test('linking tables connect two or more core tables', () => {
        // placements reaches users and jobs; notes reaches only users
        expect(linkingTables(coreIds, index)).toEqual([placements.id]);
    });

    test('lanes follow each table’s main area; linking tables join the least connected table they point at', () => {
        const lanes = coreLanes(metricsByTable, [placements.id], index);
        expect(lanes.map((l) => [l.area, l.tableIds, l.metricCount])).toEqual([
            ['Enrollment', [users.id, enrollments.id], 2],
            ['Jobs', [jobs.id, placements.id], 1],
        ]);
    });

    test('a tie between areas goes to the first area by name', () => {
        const lanes = coreLanes(
            new Map([[users.id, [metric(1, 'Zeta'), metric(2, 'Alpha')]]]),
            [],
            index
        );
        expect(lanes.map((l) => l.area)).toEqual(['Alpha']);
    });

    test('cards list key columns first and count the rest', () => {
        const wide = table('public', 'wide', [
            ...Array.from({ length: 12 }, (_, i) => `c${i}`),
            'id',
            'user_id',
        ]);
        const wideIndex = graphOf(
            [users, wide],
            [link(wide, users, 'user_id', 'inferred')]
        );
        const card = cardColumns(wide, wideIndex);
        expect(card.columns.slice(0, 2)).toEqual([
            { name: 'id', type: 'int', tags: ['pk'] },
            { name: 'user_id', type: 'int', tags: ['inferred'] },
        ]);
        expect(card.columns).toHaveLength(8);
        expect(card.more).toBe(6);
    });

    test('a lane is at least as wide as its heading', () => {
        const layout = layoutCore(
            [
                {
                    area: 'Customer Support and Account Management',
                    tableIds: [1],
                    metricCount: 1,
                },
                { area: 'Jobs', tableIds: [2], metricCount: 1 },
            ],
            new Map([
                [1, 400],
                [2, 400],
            ])
        );
        expect(layout.labels[1].x).toBeGreaterThan(38 * 15);
    });

    test('lanes sit side by side and a tall lane wraps into a new column', () => {
        const ids = Array.from({ length: 6 }, (_, i) => 100 + i);
        const layout = layoutCore(
            [
                { area: 'A', tableIds: ids, metricCount: 1 },
                { area: 'B', tableIds: [200], metricCount: 1 },
            ],
            new Map([...ids, 200].map((id) => [id, 400]))
        );
        const xOf = (id: number) => layout.tables.find((p) => p.id === id).x;
        // Three 400px cards fit under the 1500px cap; the rest wrap
        expect(new Set(ids.slice(0, 3).map(xOf)).size).toBe(1);
        expect(new Set(ids.slice(3).map(xOf)).size).toBe(1);
        expect(xOf(ids[3])).toBeGreaterThan(xOf(ids[0]));
        expect(xOf(200)).toBeGreaterThan(xOf(ids[5]));
        expect(layout.labels.map((l) => [l.title, l.count, l.sub])).toEqual([
            ['A', 6, '1 metric'],
            ['B', 1, '1 metric'],
        ]);
        for (const a of layout.tables) {
            for (const b of layout.tables) {
                if (a !== b) {
                    const apart =
                        a.x + a.width <= b.x ||
                        b.x + b.width <= a.x ||
                        a.y + a.height <= b.y ||
                        b.y + b.height <= a.y;
                    expect(apart).toBe(true);
                }
            }
        }
    });
});
