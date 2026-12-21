// Each schema gets a theme color, in the order schemas are listed.
const COLORS = [
    'var(--color-accent)',
    'var(--color-orange)',
    'var(--color-green)',
    'var(--color-pink)',
    'var(--color-blue)',
    'var(--color-yellow)',
];

export function schemaColor(schemas: string[], schema: string) {
    return COLORS[Math.max(0, schemas.indexOf(schema)) % COLORS.length];
}
