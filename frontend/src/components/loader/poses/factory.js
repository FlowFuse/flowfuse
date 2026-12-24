export default {
    name: 'Factory',
    group: 'Factory floor',
    accent: 'M6 54L58 54',
    lines: [
        'M10 30L24 20L24 30L38 20L38 30L52 20',
        'M10 30L10 48L52 48L52 20'
    ],
    ports: [
        { x: 10, y: 48, hidden: true },
        { x: 52, y: 48, hidden: true },
        { x: 31, y: 41.5 }
    ],
    compact: {
        accent: 'M5 56L59 56',
        lines: [
            'M10 48L10 28L24 18L24 28L38 18L38 28L52 18L52 48'
        ]
    }
}
