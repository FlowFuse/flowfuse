/**
 * A shorter way to show a Postgres column default, for the Tables side panel. The full
 * expression is still shown on hover.
 * @param expression - The default as Postgres reports it, e.g. "nextval('devices_id_seq'::regclass)"
 */
export function formatColumnDefault (expression: string | null | undefined): string {
    if (expression === null || expression === undefined) return 'none'
    // serial columns read the next value of their own sequence
    if (/^nextval\('.+'::regclass\)$/i.test(expression)) return 'auto-increment'
    // Postgres writes literals with a cast, as in 'pending'::text or 0::numeric
    const literal = expression.match(/^('(?:[^']|'')*'|-?\d+(?:\.\d+)?)(?:::[\w ."]+(?:\[\])?)+$/)
    return literal ? literal[1] : expression
}
