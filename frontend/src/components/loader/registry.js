// Every file in ./poses is picked up at build time. Adding a pose is adding a file there,
// and its `group` decides which context it belongs to.
import { compilePose } from './compile.js'

const files = require.context('./poses', false, /\.js$/)

export const poses = {}
export const groups = {}

files.keys().forEach((file) => {
    const pose = compilePose(files(file).default)
    poses[pose.key] = pose
    groups[pose.group] = groups[pose.group] || []
    groups[pose.group].push(pose.key)
})
