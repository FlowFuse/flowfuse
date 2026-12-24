export default {
    name: 'Robot',
    group: 'Industries',
    accent: 'M35.2 24.3L45.3 20.9',
    lines: [
        'M23.9 42.8L28.1 31.2',
        'M12 54L32 54'
    ],
    ports: [
        { x: 22, y: 48, r: 5 },
        { x: 51, y: 19 },
        { x: 30, y: 26, r: 5 }
    ],
    compact: {
        accent: 'M31 24L52 14',
        lines: [
            'M25 39L31 24',
            'M8 57L36 57'
        ],
        ports: [
            { x: 22, y: 46, w: 12, h: 12, r: 6 }
        ]
    }
}
