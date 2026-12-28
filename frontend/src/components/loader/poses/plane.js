export default {
    name: 'Plane',
    group: 'Industries',
    accent: 'M39.18 38.96L27.38 53.99L31.28 40.21',
    lines: [
        'M6.11 21.93L15.88 32.53L45.51 27.83C51.44 26.9 56.69 28.09 57.16 31.05C57.63 34.02 53.01 36.77 47.08 37.71L39.18 38.96',
        'M31.28 40.21L15.47 42.72C11.52 43.34 9.23 41.68 8.61 37.73L6.11 21.93'
    ],
    ports: [
        { x: 10, y: 36, hidden: true },
        { x: 56, y: 30, hidden: true },
        { x: 32, y: 40, hidden: true }
    ],
    compact: {
        accent: 'M8 40L32 27L56 40',
        lines: [
            'M32 8L32 56',
            'M22 57L32 51L42 57'
        ]
    }
}
