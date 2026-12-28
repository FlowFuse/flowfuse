// Turns a pose file (plain SVG paths and ports) into a drawing every other pose can morph into.
// Morphing only works between paths with the same structure, so every line is padded to the
// same number of curve segments here. Pose authors never have to think about that.

const SEGMENTS = 8
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$/

function lerp (a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

function straight (a, b) {
    return [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b]
}

// Reads one continuous path (M L H V C Q Z, absolute or relative) into cubic segments
function parsePath (path) {
    const tokens = String(path).match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || []
    const segments = []
    let index = 0
    let command = ''
    let current = [0, 0]
    let start = null

    const number = () => {
        if (!NUMBER.test(tokens[index])) {
            throw new Error('a path command is missing a number')
        }
        return parseFloat(tokens[index++])
    }
    const lineTo = (point) => {
        segments.push(straight(current, point))
        current = point
    }

    while (index < tokens.length) {
        if (!NUMBER.test(tokens[index])) {
            command = tokens[index++]
        }
        const relative = command !== '' && command === command.toLowerCase()
        const x = relative ? current[0] : 0
        const y = relative ? current[1] : 0
        const type = command.toUpperCase()

        if (type !== 'M' && !start) {
            throw new Error('a path has to start with M')
        }
        if (type === 'M') {
            if (start) {
                throw new Error('a line has to be one continuous path, with a single M')
            }
            current = [x + number(), y + number()]
            start = current
            command = relative ? 'l' : 'L'
        } else if (type === 'L') {
            lineTo([x + number(), y + number()])
        } else if (type === 'H') {
            lineTo([x + number(), current[1]])
        } else if (type === 'V') {
            lineTo([current[0], y + number()])
        } else if (type === 'C') {
            const control1 = [x + number(), y + number()]
            const control2 = [x + number(), y + number()]
            const end = [x + number(), y + number()]
            segments.push([current, control1, control2, end])
            current = end
        } else if (type === 'Q') {
            const control = [x + number(), y + number()]
            const end = [x + number(), y + number()]
            segments.push([current, lerp(current, control, 2 / 3), lerp(end, control, 2 / 3), end])
            current = end
        } else if (type === 'Z') {
            if (current[0] !== start[0] || current[1] !== start[1]) {
                lineTo(start)
            }
            if (index < tokens.length && NUMBER.test(tokens[index])) {
                throw new Error('unexpected number after Z')
            }
        } else {
            throw new Error(`path command ${command} is not supported, use M L H V C Q Z`)
        }
    }
    if (!start) {
        throw new Error('a path has to start with M')
    }
    return { start, segments }
}

function splitInHalf (curve) {
    const a = lerp(curve[0], curve[1], 0.5)
    const b = lerp(curve[1], curve[2], 0.5)
    const c = lerp(curve[2], curve[3], 0.5)
    const ab = lerp(a, b, 0.5)
    const bc = lerp(b, c, 0.5)
    const middle = lerp(ab, bc, 0.5)
    return [[curve[0], a, ab, middle], [middle, bc, c, curve[3]]]
}

function pointOn (curve, t) {
    const a = lerp(curve[0], curve[1], t)
    const b = lerp(curve[1], curve[2], t)
    const c = lerp(curve[2], curve[3], t)
    return lerp(lerp(a, b, t), lerp(b, c, t), t)
}

function lengthOf (curve) {
    const steps = 12
    let length = 0
    let previous = curve[0]
    for (let step = 1; step <= steps; step++) {
        const point = pointOn(curve, step / steps)
        length += Math.hypot(point[0] - previous[0], point[1] - previous[1])
        previous = point
    }
    return length
}

// Pads a path to SEGMENTS curves by halving its longest curve until it fits.
// A path with no segments stays a single point, which is how an unused line is hidden.
function pad ({ start, segments }) {
    if (segments.length > SEGMENTS) {
        throw new Error(`a line can have at most ${SEGMENTS} segments, this one has ${segments.length}`)
    }
    if (segments.length === 0) {
        return Array(SEGMENTS).fill([start, start, start, start])
    }
    const padded = segments.slice()
    while (padded.length < SEGMENTS) {
        const lengths = padded.map(lengthOf)
        const longest = lengths.indexOf(Math.max(...lengths))
        padded.splice(longest, 1, ...splitInHalf(padded[longest]))
    }
    return padded
}

function toPath (segments) {
    const point = (p) => `${+p[0].toFixed(2)} ${+p[1].toFixed(2)}`
    return 'M' + point(segments[0][0]) + segments.map(s => `C${point(s[1])} ${point(s[2])} ${point(s[3])}`).join('')
}

// One drawing: an accent, up to two grey lines and up to three ports
function compileDrawing (drawing) {
    if (!drawing?.accent) {
        throw new Error('a drawing needs an accent')
    }
    const accent = parsePath(drawing.accent)
    const lines = drawing.lines || []
    const ports = drawing.ports || []
    if (accent.segments.length === 0) {
        throw new Error('the accent has to be a visible line')
    }
    if (lines.length > 2) {
        throw new Error('a pose can have at most two grey lines')
    }
    if (ports.length > 3) {
        throw new Error('a pose can have at most three ports')
    }

    // unused lines collapse onto the start of the accent, unused ports sit hidden in the middle
    const line = (index) => {
        const parsed = lines[index] ? parsePath(lines[index]) : { start: accent.start, segments: [] }
        return { path: toPath(pad(parsed)), opacity: parsed.segments.length ? 1 : 0 }
    }
    const port = (index) => {
        const { x, y, w = 10, h = 10, r = 3, hidden = false } = ports[index] || { x: 32, y: 32, hidden: true }
        return { at: `${x} ${y}`, width: w, height: h, radius: r, opacity: hidden ? 0 : 1 }
    }

    return {
        accent: toPath(pad(accent)),
        lines: [line(0), line(1)],
        ports: [port(0), port(1), port(2)]
    }
}

export function slugify (name) {
    return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

/**
 * @param {{ name: string, group: string, accent: string, lines?: string[], ports?: object[], compact?: object }} pose
 * @returns a pose with a `detailed` drawing and, when the file has one, a `compact` drawing for small sizes
 */
export function compilePose (pose) {
    if (!pose?.name || !pose?.group) {
        throw new Error('a pose needs a name and a group')
    }
    try {
        return {
            key: slugify(pose.name),
            name: pose.name,
            group: pose.group,
            detailed: compileDrawing(pose),
            compact: pose.compact ? compileDrawing(pose.compact) : null
        }
    } catch (error) {
        throw new Error(`Loader pose "${pose.name}": ${error.message}`)
    }
}
