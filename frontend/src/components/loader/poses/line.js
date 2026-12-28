export default {
    name: 'Line',
    group: 'Factory floor',
    accent: 'M10 52L54 52',
    lines: [
        'M32 37.5',
        'M6 44L58 44'
    ],
    ports: [
        { x: 14, y: 37.5 },
        { x: 50, y: 37.5 },
        { x: 32, y: 37.5 }
    ],
    compact: {
        accent: 'M12 54L52 54',
        lines: [
            'M6 44L58 44'
        ],
        ports: [
            { x: 20, y: 28, w: 16, h: 16, r: 4 },
            { x: 44, y: 28, w: 16, h: 16, r: 4 }
        ]
    }
}
