export default {
    name: 'Bill of Materials',
    group: 'Platform',
    accent: 'M10 24L54 24',
    lines: [
        'M32 16L32 48',
        'M10 32L54 32'
    ],
    ports: [
        { x: 32, y: 32, w: 44, h: 32, r: 4 },
        { x: 32, y: 40, w: 44, h: 0.01, r: 0 }
    ],
    compact: {
        accent: 'M9 26L55 26',
        lines: [
            'M32 26L32 50'
        ],
        ports: [
            { x: 32, y: 32, w: 46, h: 36, r: 6 }
        ]
    }
}
