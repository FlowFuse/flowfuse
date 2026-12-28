<template>
    <div class="ff-loader" :class="`ff-loader--${size}`" role="status" data-el="loader">
        <!-- a new svg per pass, so its animation timeline starts from zero -->
        <svg :key="pass" viewBox="0 0 64 64" aria-hidden="true">
            <g class="ff-loader-neutral">
                <path v-for="(line, index) in first.lines" :key="`line-${index}`" :d="line.path" :opacity="line.opacity">
                    <template v-if="animated">
                        <animate attributeName="d" v-bind="timing" :values="frames(drawing => drawing.lines[index].path)" />
                        <animate attributeName="opacity" v-bind="timing" :values="frames(drawing => drawing.lines[index].opacity)" />
                    </template>
                </path>
                <g v-for="(port, index) in first.ports" :key="`port-${index}`" :transform="`translate(${port.at})`" :opacity="port.opacity">
                    <rect :x="-port.width / 2" :y="-port.height / 2" :width="port.width" :height="port.height" :rx="port.radius">
                        <template v-if="animated">
                            <animate attributeName="x" v-bind="timing" :values="frames(drawing => -drawing.ports[index].width / 2)" />
                            <animate attributeName="y" v-bind="timing" :values="frames(drawing => -drawing.ports[index].height / 2)" />
                            <animate attributeName="width" v-bind="timing" :values="frames(drawing => drawing.ports[index].width)" />
                            <animate attributeName="height" v-bind="timing" :values="frames(drawing => drawing.ports[index].height)" />
                            <animate attributeName="rx" v-bind="timing" :values="frames(drawing => drawing.ports[index].radius)" />
                        </template>
                    </rect>
                    <template v-if="animated">
                        <animateTransform attributeName="transform" type="translate" v-bind="timing" :values="frames(drawing => drawing.ports[index].at)" />
                        <animate attributeName="opacity" v-bind="timing" :values="frames(drawing => drawing.ports[index].opacity)" />
                    </template>
                </g>
            </g>
            <path class="ff-loader-accent" :d="first.accent">
                <animate v-if="animated" ref="clock" attributeName="d" v-bind="timing" :values="frames(drawing => drawing.accent)" />
            </path>
        </svg>
        <transition name="ff-loader-label" mode="out-in">
            <span v-if="message" :key="message" class="ff-loader-label">
                {{ message }}<span class="ff-loader-dots" aria-hidden="true"><i /><i /><i /></span>
            </span>
        </transition>
    </div>
</template>

<script>
import { groups, poses } from './registry.js'

const HOLD = '0 0 1 1'
const MORPH = '.65 0 .2 1'

function shuffle (list) {
    const shuffled = list.slice()
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    return shuffled
}

export default {
    name: 'ff-loader',
    props: {
        // text shown with the mark, it animates when it changes
        message: {
            default: null,
            type: String
        },
        // large (the app), page and regular (sections, tabs, dialogs) fill and centre in their container,
        // each a clear step down from the one before so it is obvious which level is loading.
        // inline sits in a row, button or toast
        size: {
            default: 'regular',
            type: String,
            validator: value => ['large', 'page', 'regular', 'inline'].includes(value)
        },
        // one or more pose groups to stay within, every pose when left empty
        context: {
            default: null,
            type: [String, Array]
        },
        // shuffle draws a new random order on every pass, fixed keeps the order of the files
        order: {
            default: 'shuffle',
            type: String,
            validator: value => ['shuffle', 'fixed'].includes(value)
        },
        // seconds per pose: half of it holds the pose, half morphs into the next
        pace: {
            default: 1.1,
            type: Number
        }
    },
    data () {
        return {
            pass: 0,
            sequence: [],
            // the pose a pass ends on, and the next pass starts from
            closing: null,
            loop: false,
            reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
        }
    },
    computed: {
        pool () {
            const wanted = [].concat(this.context || []).filter(group => groups[group])
            return wanted.length ? wanted.flatMap(group => groups[group]) : Object.keys(poses)
        },
        animated () {
            return !this.reducedMotion && this.sequence.length > 1
        },
        first () {
            return this.drawingOf(this.sequence[0])
        },
        timing () {
            const count = this.sequence.length
            const keyTimes = []
            const keySplines = []
            for (let i = 0; i <= 2 * count; i++) {
                keyTimes.push(+(i / (2 * count)).toFixed(5))
                if (i < 2 * count) {
                    keySplines.push(i % 2 ? MORPH : HOLD)
                }
            }
            return {
                dur: `${+(this.pace * count).toFixed(2)}s`,
                begin: '0s',
                repeatCount: this.loop ? 'indefinite' : 1,
                fill: 'freeze',
                calcMode: 'spline',
                keyTimes: keyTimes.join(';'),
                keySplines: keySplines.join(';')
            }
        }
    },
    watch: {
        context: 'restart',
        order: 'restart',
        pace: 'restart',
        size: 'restart'
    },
    created () {
        this.startPass()
    },
    methods: {
        // small loaders use the compact drawing of a pose when it has one
        drawingOf (key) {
            const pose = poses[key]
            return (this.size === 'inline' && pose.compact) || pose.detailed
        },
        // every pose is held, then morphed into the next one; the pass ends on the closing pose
        frames (pick) {
            const values = this.sequence.flatMap(key => {
                const value = pick(this.drawingOf(key))
                return [value, value]
            })
            values.push(pick(this.drawingOf(this.closing)))
            return values.join(';')
        },
        restart () {
            this.startPass()
        },
        startPass (from = null) {
            const pool = this.pool
            if (this.order === 'fixed' || pool.length < 3) {
                this.sequence = pool
                this.closing = pool[0]
                this.loop = true
            } else {
                const rest = shuffle(pool.filter(key => key !== from))
                this.sequence = from ? [from, ...rest] : rest
                // never the pose this pass ends on, so the next pass has somewhere to go
                this.closing = this.sequence[Math.floor(Math.random() * (this.sequence.length - 1))]
                this.loop = false
            }
            this.pass++
            if (!this.loop && this.animated) {
                // endEvent is a camelCase DOM event, which a template listener cannot bind to
                this.$nextTick(() => {
                    this.$refs.clock?.addEventListener('endEvent', () => this.startPass(this.closing), { once: true })
                })
            }
        }
    }
}
</script>

<style lang="scss">
.ff-loader {
    --ff-loader-accent: var(--ff-palette-red-500);
    --ff-loader-stroke: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex-grow: 1;
    gap: 0.75rem;
    width: 100%;
    height: 100%;
    color: var(--ff-color-text-strong);
    // fades in from the moment loading starts, with no delay: a loader always shows at once
    // (the gate in gate.js is what stops it flashing, by keeping it for a minimum time)
    animation: ff-loader-in 0.28s ease-out both;

    // the regular size, for sections, tabs and dialogs.
    // poc: up from 3.5rem, so the three steps are evenly apart (app 9rem, page 7rem, this 5rem)
    svg {
        display: block;
        width: 5rem;
        height: 5rem;
        overflow: visible;
        fill: none;
        stroke-width: var(--ff-loader-stroke);
        stroke-linecap: round;
        stroke-linejoin: round;
    }

    .ff-loader-neutral {
        stroke: currentColor;
        opacity: 0.5;
    }

    .ff-loader-accent {
        stroke: var(--ff-loader-accent);
    }

    .ff-loader-label {
        display: inline-flex;
        align-items: baseline;
        font-size: 1rem;
        font-weight: 500;
        color: var(--ff-color-text-subtle);
        white-space: nowrap;
    }

    .ff-loader-dots {
        display: inline-flex;
        gap: 0.16em;
        margin-left: 0.2em;

        i {
            width: 0.19em;
            height: 0.19em;
            border-radius: 50%;
            background: currentColor;
            animation: ff-loader-dot 1.4s ease-in-out infinite;
        }

        i:nth-child(2) {
            animation-delay: 0.15s;
        }

        i:nth-child(3) {
            animation-delay: 0.3s;
        }
    }

    &.ff-loader--large {
        --ff-loader-stroke: 2.6;
        gap: 1rem;

        // poc: 50% up from 6rem, still being tuned by eye
        svg {
            width: 9rem;
            height: 9rem;
        }

        .ff-loader-label {
            font-size: 1.125rem;
        }
    }

    &.ff-loader--page {
        // poc: up from 3.5rem, still being tuned by eye. The aim is a loader
        // about as wide as its two word message
        svg {
            width: 7rem;
            height: 7rem;
        }
    }

    &.ff-loader--inline {
        --ff-loader-stroke: 6;
        display: inline-flex;
        flex-direction: row;
        flex-grow: 0;
        gap: 0.5rem;
        width: auto;
        height: auto;
        color: inherit;

        // the place it sits in can ask for another size, for example a toggle's knob
        svg {
            width: var(--ff-loader-inline-size, 1.25rem);
            height: var(--ff-loader-inline-size, 1.25rem);
        }

        .ff-loader-label {
            font-size: 0.875rem;
            color: inherit;
        }
    }
}

.ff-loader-label-enter-active,
.ff-loader-label-leave-active {
    transition: opacity 0.16s ease, transform 0.16s ease;
}

.ff-loader-label-enter-from {
    opacity: 0;
    transform: translateY(0.35em);
}

.ff-loader-label-leave-to {
    opacity: 0;
    transform: translateY(-0.35em);
}

@keyframes ff-loader-in {
    from {
        opacity: 0;
        transform: translateY(4px) scale(0.96);
    }
}

@keyframes ff-loader-dot {
    0%, 60%, 100% {
        opacity: 0.3;
    }

    30% {
        opacity: 1;
    }
}

@media (prefers-reduced-motion: reduce) {
    .ff-loader,
    .ff-loader * {
        animation: none !important;
    }
}
</style>
