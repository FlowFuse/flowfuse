export default {
    name: 'Trend',
    group: 'Factory floor',
    accent: 'M15 42L23 34L30 39L38 26L44 30L49 22',
    lines: [
        'M10 14L10 50',
        'M10 50L56 50'
    ],
    ports: [
        { x: 10, y: 50, hidden: true },
        { x: 53, y: 18 },
        { x: 32, y: 50, hidden: true }
    ],
    compact: {
        accent: 'M18 44L28 32L38 38L52 18',
        lines: [
            'M10 10L10 54L56 54'
        ]
    }
}
