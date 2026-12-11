export default {
    name: 'Car',
    group: 'Industries',
    accent: 'M6 52L58 52',
    lines: [
        'M7 42L7 35C7 31 14 31 18 30L25 21L41 21C48 22 57 30 57 42',
        'M7 42L12 42C12 34 24 34 24 42L40 42C40 34 52 34 52 42L57 42'
    ],
    ports: [
        { x: 18, y: 44, r: 5 },
        { x: 46, y: 44, r: 5 },
        { x: 32, y: 42, hidden: true }
    ],
    compact: {
        accent: 'M6 56L58 56',
        lines: [
            'M6 40L6 32C6 28 14 28 18 27L26 16L40 16C48 17 58 27 58 40'
        ],
        ports: [
            { x: 19, y: 42, w: 12, h: 12, r: 6 },
            { x: 45, y: 42, w: 12, h: 12, r: 6 }
        ]
    }
}
