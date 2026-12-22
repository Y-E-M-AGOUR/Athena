import clsx from 'clsx';
import React from 'react';
import ReactFlow, {
    Background,
    BackgroundVariant,
    Controls,
    Edge,
    MarkerType,
    Node,
    ReactFlowProvider,
    useReactFlow,
    useStore,
} from 'reactflow';

import 'reactflow/dist/style.css';

import {
    ICardColumn,
    IGraphIndex,
    ILayout,
    ISchemaGraph,
} from 'const/schemaGraph';

import { schemaColor } from './schemaColor';
import { FamilyNode, LabelNode, TableNode, TableNodeState } from './TableNode';

interface IProps {
    graph: ISchemaGraph;
    index: IGraphIndex;
    layout: ILayout;
    schemas: string[];
    // Full cards list columns (core view); mini cards don't (Everything)
    cards?: Map<number, { columns: ICardColumn[]; more: number }>;
    metricCounts: Map<number, number>;
    linkingIds: Set<number>;
    // Otherwise only the selected table's links are drawn
    showAllEdges: boolean;
    showInferred: boolean;
    matches: Set<number>;
    // Tables shift-clicked for a join query
    pickedIds: Set<number>;
    selectedId: number | null;
    // A new `n` asks the camera to fly to table `id`
    focus: { id: number; n: number };
    // `extend` is true for a shift-click
    onSelect: (id: number | null, extend: boolean) => void;
}

const nodeTypes = {
    table: TableNode,
    family: FamilyNode,
    label: LabelNode,
};

// The detail drawer covers this much of the stage's right side.
const DRAWER_WIDTH = 460;

export const SchemaCanvas: React.FC<IProps> = (props) => (
    <ReactFlowProvider>
        <Canvas {...props} />
    </ReactFlowProvider>
);

const Canvas: React.FC<IProps> = ({
    graph,
    index,
    layout,
    schemas,
    cards,
    metricCounts,
    linkingIds,
    showAllEdges,
    showInferred,
    matches,
    pickedIds,
    selectedId,
    focus,
    onSelect,
}) => {
    const { fitView, getZoom, setCenter } = useReactFlow();
    const positions = React.useMemo(
        () => new Map(layout.tables.map((p) => [p.id, p])),
        [layout]
    );

    const links = React.useMemo(
        () =>
            graph.relationships.filter(
                (r) =>
                    r.from_table_id !== r.to_table_id &&
                    positions.has(r.from_table_id) &&
                    positions.has(r.to_table_id) &&
                    (showInferred || r.kind === 'fk')
            ),
        [graph, positions, showInferred]
    );

    const neighbors = React.useMemo(() => {
        const ids = new Set<number>();
        for (const r of links) {
            if (r.from_table_id === selectedId) {
                ids.add(r.to_table_id);
            } else if (r.to_table_id === selectedId) {
                ids.add(r.from_table_id);
            }
        }
        return ids;
    }, [links, selectedId]);

    const nodes = React.useMemo<Node[]>(() => {
        const stateOf = (id: number): TableNodeState =>
            selectedId == null
                ? 'none'
                : id === selectedId
                ? 'selected'
                : neighbors.has(id)
                ? 'neighbor'
                : 'dimmed';
        return [
            ...layout.labels.map((label, i) => ({
                id: `label:${i}`,
                type: 'label',
                position: { x: label.x, y: label.y },
                data: {
                    ...label,
                    color: label.schema
                        ? schemaColor(schemas, label.schema)
                        : null,
                },
                selectable: false,
            })),
            ...layout.families.map((f, i) => ({
                id: `family:${i}`,
                type: 'family',
                position: { x: f.x, y: f.y },
                style: { width: f.width, height: f.height },
                data: f,
                selectable: false,
                zIndex: -1,
            })),
            ...layout.tables.map((p) => {
                const table = index.tables.get(p.id);
                return {
                    id: String(p.id),
                    type: 'table',
                    position: { x: p.x, y: p.y },
                    style: { width: p.width, height: p.height },
                    data: {
                        table,
                        color: schemaColor(schemas, table.schema),
                        state: stateOf(p.id),
                        isMatch: matches.has(p.id),
                        isPicked: pickedIds.has(p.id),
                        card: cards?.get(p.id),
                        metricCount: metricCounts.get(p.id) ?? 0,
                        isLinking: linkingIds.has(p.id),
                    },
                };
            }),
        ];
    }, [
        layout,
        index,
        schemas,
        cards,
        metricCounts,
        linkingIds,
        selectedId,
        neighbors,
        matches,
        pickedIds,
    ]);

    const edges = React.useMemo<Edge[]>(
        () =>
            links
                .filter(
                    (r) =>
                        showAllEdges ||
                        r.from_table_id === selectedId ||
                        r.to_table_id === selectedId
                )
                .map((r) => {
                    const isHot =
                        r.from_table_id === selectedId ||
                        r.to_table_id === selectedId;
                    return {
                        id: `${r.from_table_id}:${r.from_columns.join(',')}>${
                            r.to_table_id
                        }`,
                        source: String(r.from_table_id),
                        target: String(r.to_table_id),
                        className: clsx('SchemaEdge', r.kind, {
                            hot: isHot,
                            faint: selectedId != null && !isHot,
                        }),
                        markerEnd: {
                            type: MarkerType.ArrowClosed,
                            width: 14,
                            height: 14,
                        },
                    };
                }),
        [links, showAllEdges, selectedId]
    );

    // Re-frame the whole map when the set of visible tables changes.
    React.useEffect(() => {
        const frame = requestAnimationFrame(() => fitView({ duration: 300 }));
        return () => cancelAnimationFrame(frame);
    }, [layout, fitView]);

    // And when a side panel or the window changes the space it has, unless
    // the reader is looking at one table.
    const width = useStore((state) => state.width);
    const height = useStore((state) => state.height);
    React.useEffect(() => {
        if (selectedId != null) {
            return;
        }
        const timer = setTimeout(() => fitView({ duration: 200 }), 150);
        return () => clearTimeout(timer);
        // Only a new size re-frames, not closing a table
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [width, height, fitView]);

    React.useEffect(() => {
        const p = positions.get(focus.id);
        if (!p) {
            return;
        }
        // Queued after the re-fit above, which runs when a search result
        // changes the view or un-hides its schema, so the fly-to wins.
        const frame = requestAnimationFrame(() => {
            const zoom = Math.max(getZoom(), 0.9);
            setCenter(
                p.x + p.width / 2 + DRAWER_WIDTH / 2 / zoom,
                p.y + p.height / 2,
                { zoom, duration: 450 }
            );
        });
        return () => cancelAnimationFrame(frame);
        // Only a new focus request moves the camera
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focus.n]);

    return (
        <ReactFlow
            className="SchemaCanvas"
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            onlyRenderVisibleElements
            minZoom={0.05}
            maxZoom={2.5}
            fitView
            // Shift is for picking tables, not ReactFlow's selection box
            selectionKeyCode={null}
            onNodeClick={(event, node) => {
                if (node.type === 'table') {
                    onSelect(Number(node.id), event.shiftKey);
                }
            }}
            onPaneClick={() => onSelect(null, false)}
        >
            <Background variant={BackgroundVariant.Dots} gap={22} />
            <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
    );
};
