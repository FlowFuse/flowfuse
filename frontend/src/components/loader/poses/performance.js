export default {
    name: 'Performance',
    group: 'Platform',
    accent: 'M47 8L53 8C54.66 8 56 9.34 56 11L56 53C56 54.66 54.66 56 53 56L47 56C45.34 56 44 54.66 44 53L44 11C44 9.34 45.34 8 47 8',
    ports: [
        { x: 14, y: 44, w: 12, h: 24 },
        { x: 32, y: 38, w: 12, h: 36 },
        { x: 50, y: 32, w: 12, h: 48, hidden: true }
    ],
    compact: {
        accent: 'M50 10L50 54',
        ports: [
            { x: 14, y: 46, w: 0.01, h: 16, r: 0 },
            { x: 32, y: 39, w: 0.01, h: 30, r: 0 }
        ]
    }
}
