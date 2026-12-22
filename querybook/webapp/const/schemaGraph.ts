// Schema Explorer: the graph the API returns, and the pure helpers the
// canvas uses to index, lay out and search it.

export type RelationshipKind = 'fk' | 'inferred';

export interface IGraphColumn {
    name: string;
    type: string;
}

export interface IGraphTable {
    id: number;
    schema: string;
    name: string;
    primary_key: string[];
    row_estimate: number | null;
    size_bytes: number | null;
    // Columns the metastore's login may not select
    unreadable_columns: string[];
    columns: IGraphColumn[];
}

export interface IGraphRelationship {
    from_table_id: number;
    from_columns: string[];
    to_table_id: number;
    to_columns: string[];
    kind: RelationshipKind;
}

export interface ISchemaGraph {
    synced_at: number | null;
    reads_relationships: boolean;
    tables: IGraphTable[];
    relationships: IGraphRelationship[];
}

export interface IGraphIndex {
    tables: Map<number, IGraphTable>;
    outgoing: Map<number, IGraphRelationship[]>;
    incoming: Map<number, IGraphRelationship[]>;
}

export function indexGraph(graph: ISchemaGraph): IGraphIndex {
    const tables = new Map(graph.tables.map((t) => [t.id, t]));
    const outgoing = new Map<number, IGraphRelationship[]>();
    const incoming = new Map<number, IGraphRelationship[]>();
    for (const r of graph.relationships) {
        if (!tables.has(r.from_table_id) || !tables.has(r.to_table_id)) {
            continue;
        }
        if (!outgoing.has(r.from_table_id)) {
            outgoing.set(r.from_table_id, []);
        }
        outgoing.get(r.from_table_id).push(r);
        if (!incoming.has(r.to_table_id)) {
            incoming.set(r.to_table_id, []);
        }
        incoming.get(r.to_table_id).push(r);
    }
    return { tables, outgoing, incoming };
}

export const SYSTEM_SCHEMAS = ['information_schema', 'pg_catalog'];

export function qualifiedName(table: IGraphTable) {
    return `${table.schema}.${table.name}`;
}

/* ---------- layout ---------- */

export const CARD = { width: 214, height: 56, gap: 12 };
const FAMILY_PADDING = 18;
const FAMILY_TOP = 6;
const FAMILY_GAP = 30;
const ROW_GAP = 34;
const SCHEMA_LABEL_HEIGHT = 96;
const SCHEMA_GAP = 120;
const MAX_ROW_WIDTH = 3800;
export const OTHER_FAMILY = 'Other tables';

export interface IPlacedTable {
    id: number;
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface IPlacedBox {
    x: number;
    y: number;
    width: number;
    height: number;
    label: string;
    count: number;
}

// A heading over a schema band (Everything) or a metric-area lane (core)
export interface IPlacedLabel {
    x: number;
    y: number;
    title: string;
    count: number;
    // Set for a schema band, so the label takes the schema's color
    schema?: string;
    sub?: string;
}

export interface ILayout {
    tables: IPlacedTable[];
    families: IPlacedBox[];
    labels: IPlacedLabel[];
}

/**
 * Group a schema's tables by the word before their first underscore
 * (`jobs_role`, `jobs_task` → `jobs_*`) when at least two tables share it.
 * Everything else lands in one "Other tables" group.
 */
export function familiesOf(names: string[]): Map<string, string[]> {
    const prefix = (name: string) =>
        name.includes('_') ? name.slice(0, name.indexOf('_')) : null;
    const counts = new Map<string, number>();
    for (const name of names) {
        const p = prefix(name);
        if (p) {
            counts.set(p, (counts.get(p) ?? 0) + 1);
        }
    }
    const families = new Map<string, string[]>();
    for (const name of names) {
        const p = prefix(name);
        const key = p && counts.get(p) > 1 ? `${p}_*` : OTHER_FAMILY;
        families.set(key, [...(families.get(key) ?? []), name]);
    }
    return families;
}

/**
 * The "Everything" layout from the Atlas: one band per schema, and inside
 * it a box per table family, largest first, wrapping into rows. Families
 * hold a near-square grid of cards; "Other tables" is up to ten wide.
 */
export function layoutEverything(tables: IGraphTable[]): ILayout {
    const layout: ILayout = { tables: [], families: [], labels: [] };
    const bySchema = new Map<string, IGraphTable[]>();
    for (const t of tables) {
        bySchema.set(t.schema, [...(bySchema.get(t.schema) ?? []), t]);
    }

    let y = 0;
    for (const schema of [...bySchema.keys()].sort()) {
        const schemaTables = bySchema.get(schema);
        const byName = new Map(schemaTables.map((t) => [t.name, t]));
        layout.labels.push({
            x: 0,
            y,
            title: schema,
            schema,
            count: schemaTables.length,
        });
        y += SCHEMA_LABEL_HEIGHT;

        const families = [...familiesOf([...byName.keys()]).entries()].sort(
            ([a, aNames], [b, bNames]) =>
                Number(a === OTHER_FAMILY) - Number(b === OTHER_FAMILY) ||
                bNames.length - aNames.length ||
                a.localeCompare(b)
        );

        let x = 0;
        let rowHeight = 0;
        for (const [label, names] of families) {
            names.sort();
            const columns =
                label === OTHER_FAMILY
                    ? Math.min(10, names.length)
                    : Math.min(5, Math.ceil(Math.sqrt(names.length * 1.4)));
            const rows = Math.ceil(names.length / columns);
            const width =
                columns * CARD.width +
                (columns - 1) * CARD.gap +
                FAMILY_PADDING * 2;
            const height =
                rows * CARD.height +
                (rows - 1) * CARD.gap +
                FAMILY_PADDING * 2 +
                FAMILY_TOP;
            if (x > 0 && x + width > MAX_ROW_WIDTH) {
                x = 0;
                y += rowHeight + ROW_GAP;
                rowHeight = 0;
            }
            layout.families.push({
                x,
                y,
                width,
                height,
                label,
                count: names.length,
            });
            names.forEach((name, i) => {
                layout.tables.push({
                    id: byName.get(name).id,
                    width: CARD.width,
                    height: CARD.height,
                    x:
                        x +
                        FAMILY_PADDING +
                        (i % columns) * (CARD.width + CARD.gap),
                    y:
                        y +
                        FAMILY_PADDING +
                        FAMILY_TOP +
                        Math.floor(i / columns) * (CARD.height + CARD.gap),
                });
            });
            x += width + FAMILY_GAP;
            rowHeight = Math.max(rowHeight, height);
        }
        y += rowHeight + SCHEMA_GAP;
    }
    return layout;
}

/* ---------- join plan ---------- */

// The server's join plan: start at one table, then bring in each table
// through one relationship, tables in between included.
export interface IJoinPlan {
    from_table_id: number;
    joins: Array<{ table_id: number; relationship: IGraphRelationship }>;
}

/* ---------- dictionary core ---------- */

export interface ICoreMetric {
    id: number;
    name: string;
    area: string;
}

export interface ICoreTables {
    tables: Array<{ table_id: number; metrics: ICoreMetric[] }>;
    // Table names metrics use that match nothing in this metastore
    unmatched: string[];
}

function neighborsOf(id: number, index: IGraphIndex) {
    return {
        out: (index.outgoing.get(id) ?? []).map((r) => r.to_table_id),
        in: (index.incoming.get(id) ?? []).map((r) => r.from_table_id),
    };
}

/** Tables outside the core that connect two or more core tables. */
export function linkingTables(
    coreIds: Set<number>,
    index: IGraphIndex
): number[] {
    const linking: number[] = [];
    for (const id of index.tables.keys()) {
        if (coreIds.has(id)) {
            continue;
        }
        const { out, in: incoming } = neighborsOf(id, index);
        const coreNeighbors = new Set(
            [...out, ...incoming].filter((n) => coreIds.has(n))
        );
        if (coreNeighbors.size > 1) {
            linking.push(id);
        }
    }
    return linking.sort((a, b) => a - b);
}

export interface ICoreLane {
    area: string;
    // Core tables first, most-used first; then linking tables
    tableIds: number[];
    metricCount: number;
}

/**
 * One lane per metric area. A core table sits in the area most of its
 * metrics belong to. A linking table sits with a core table it points at
 * (or, failing that, one that points at it), picking the least connected
 * one so it doesn't pile up beside a hub like `users`.
 */
export function coreLanes(
    metricsByTable: Map<number, ICoreMetric[]>,
    linkingIds: number[],
    index: IGraphIndex
): ICoreLane[] {
    const laneOf = new Map<number, string>();
    for (const [id, metrics] of metricsByTable) {
        const counts = new Map<string, number>();
        metrics.forEach((m) =>
            counts.set(m.area, (counts.get(m.area) ?? 0) + 1)
        );
        const [area] = [...counts.entries()].sort(
            ([a, an], [b, bn]) => bn - an || a.localeCompare(b)
        )[0];
        laneOf.set(id, area);
    }
    const linkCount = (id: number) =>
        (index.outgoing.get(id)?.length ?? 0) +
        (index.incoming.get(id)?.length ?? 0);
    for (const id of linkingIds) {
        const { out, in: incoming } = neighborsOf(id, index);
        const pick = (ids: number[]) =>
            ids
                .filter((n) => laneOf.has(n) && metricsByTable.has(n))
                .sort((a, b) => linkCount(a) - linkCount(b) || a - b)[0];
        const anchor = pick(out) ?? pick(incoming);
        if (anchor != null) {
            laneOf.set(id, laneOf.get(anchor));
        }
    }

    const lanes = new Map<string, ICoreLane>();
    for (const [id, area] of laneOf) {
        const lane = lanes.get(area) ?? {
            area,
            tableIds: [],
            metricCount: 0,
        };
        lane.tableIds.push(id);
        lanes.set(area, lane);
    }
    const metricsInArea = new Map<string, Set<number>>();
    for (const metrics of metricsByTable.values()) {
        for (const m of metrics) {
            metricsInArea.set(
                m.area,
                (metricsInArea.get(m.area) ?? new Set()).add(m.id)
            );
        }
    }
    const used = (id: number) => metricsByTable.get(id)?.length ?? 0;
    const name = (id: number) => index.tables.get(id)?.name ?? '';
    for (const lane of lanes.values()) {
        lane.tableIds.sort(
            (a, b) =>
                Number(used(a) === 0) - Number(used(b) === 0) ||
                used(b) - used(a) ||
                name(a).localeCompare(name(b))
        );
        lane.metricCount = metricsInArea.get(lane.area)?.size ?? 0;
    }
    return [...lanes.values()].sort(
        (a, b) =>
            b.tableIds.length - a.tableIds.length ||
            a.area.localeCompare(b.area)
    );
}

export type ColumnTag = 'pk' | 'fk' | 'inferred';

export interface ICardColumn {
    name: string;
    type: string;
    tags: ColumnTag[];
}

// head: padding, name, meta line and borders above the column list (see .full in SchemaExplorer.scss)
export const FULL_CARD = { width: 250, head: 72, row: 20, pad: 10, rows: 8 };

/**
 * The columns a full card lists: keys and linked columns first, then the
 * rest in table order, up to FULL_CARD.rows. `more` counts the rest.
 */
export function cardColumns(table: IGraphTable, index: IGraphIndex) {
    const linked = new Map<string, ColumnTag>();
    for (const r of index.outgoing.get(table.id) ?? []) {
        for (const c of r.from_columns) {
            if (linked.get(c) !== 'fk') {
                linked.set(c, r.kind);
            }
        }
    }
    const primaryKey = new Set(table.primary_key);
    const columns: ICardColumn[] = table.columns.map((c) => ({
        name: c.name,
        type: c.type,
        tags: [
            ...(primaryKey.has(c.name) ? (['pk'] as ColumnTag[]) : []),
            ...(linked.has(c.name) ? [linked.get(c.name)] : []),
        ],
    }));
    const keyed = columns.filter((c) => c.tags.length);
    const shown = [...keyed, ...columns.filter((c) => !c.tags.length)].slice(
        0,
        Math.max(FULL_CARD.rows, keyed.length)
    );
    return { columns: shown, more: columns.length - shown.length };
}

export function fullCardHeight(rows: number, more: number) {
    return (
        FULL_CARD.head + FULL_CARD.row * (rows + (more ? 1 : 0)) + FULL_CARD.pad
    );
}

const LANE_LABEL_HEIGHT = 110;
const LANE_MAX_HEIGHT = 1500;
const LANE_GAP = 90;
const LANE_CARD_GAP = 22;
const LANE_COLUMN_GAP = 30;

// Roughly one character of a lane's 30px heading
const LANE_LABEL_CHAR_WIDTH = 18;

/** Lanes side by side; a tall lane wraps into more columns. */
export function layoutCore(
    lanes: ICoreLane[],
    heights: Map<number, number>
): ILayout {
    const layout: ILayout = { tables: [], families: [], labels: [] };
    let x = 0;
    for (const lane of lanes) {
        const title = lane.area || 'No area';
        let column = 0;
        let y = LANE_LABEL_HEIGHT;
        for (const id of lane.tableIds) {
            const height = heights.get(id);
            if (
                y > LANE_LABEL_HEIGHT &&
                y + height > LANE_LABEL_HEIGHT + LANE_MAX_HEIGHT
            ) {
                column++;
                y = LANE_LABEL_HEIGHT;
            }
            layout.tables.push({
                id,
                x: x + column * (FULL_CARD.width + LANE_COLUMN_GAP),
                y,
                width: FULL_CARD.width,
                height,
            });
            y += height + LANE_CARD_GAP;
        }
        layout.labels.push({
            x,
            y: 0,
            title,
            count: lane.tableIds.length,
            sub: `${lane.metricCount} metric${
                lane.metricCount === 1 ? '' : 's'
            }`,
        });
        const cardsWidth =
            (column + 1) * FULL_CARD.width + column * LANE_COLUMN_GAP;
        // A long area name can be wider than its cards
        const labelWidth =
            `${title} ${lane.tableIds.length}`.length * LANE_LABEL_CHAR_WIDTH;
        x += Math.max(cardsWidth, labelWidth) + LANE_GAP;
    }
    return layout;
}

/* ---------- search ---------- */

export interface ISearchHit {
    table: IGraphTable;
    columns: string[];
}

/**
 * Tables whose name or columns contain `query` (two characters or more).
 * An exact table name comes first, then other name matches, then tables
 * that only match on a column.
 */
export function searchTables(
    tables: IGraphTable[],
    query: string
): ISearchHit[] {
    const q = query.trim().toLowerCase();
    if (q.length < 2) {
        return [];
    }
    const nameMatches = (table: IGraphTable) =>
        qualifiedName(table).toLowerCase().includes(q);
    const rank = (hit: ISearchHit) =>
        hit.table.name.toLowerCase() === q ? 0 : nameMatches(hit.table) ? 1 : 2;
    return tables
        .map((table) => ({
            table,
            columns: table.columns
                .map((c) => c.name)
                .filter((name) => name.toLowerCase().includes(q)),
        }))
        .filter((hit) => hit.columns.length || nameMatches(hit.table))
        .sort(
            (a, b) =>
                rank(a) - rank(b) ||
                qualifiedName(a.table).localeCompare(qualifiedName(b.table))
        );
}

/* ---------- formatting ---------- */

export function formatBytes(bytes: number | null): string {
    if (bytes == null) {
        return 'Unknown';
    }
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value < 10 && unit ? value.toFixed(1) : Math.round(value)} ${
        units[unit]
    }`;
}
