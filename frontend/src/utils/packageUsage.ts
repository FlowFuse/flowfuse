interface BomDependency {
    name: string
    version?: { wanted?: string | null, current?: string | null }
}

interface BomChild {
    id: string
    name: string
    type: 'instance' | 'device'
    dependencies: BomDependency[]
    [key: string]: unknown
}

interface BomApplication {
    id: string
    name: string
    children: BomChild[]
}

export type PackageUsage = [string, (BomChild & { app: { id: string, name: string } })[]][]

/**
 * Finds the Hosted and Remote Instances that have a package installed, grouped by the version they have
 * @param applications the team's Bill of Materials
 * @param name the full package name
 * @returns [version, instances] pairs, newest version first
 */
export default function packageUsage (applications: BomApplication[], name: string): PackageUsage {
    const byVersion: Record<string, PackageUsage[number][1]> = {}
    for (const application of applications) {
        for (const child of application.children) {
            const dependency = child.dependencies.find(dep => dep.name === name)
            if (dependency) {
                const version = dependency.version?.current ?? dependency.version?.wanted ?? 'N/A'
                byVersion[version] = byVersion[version] || []
                byVersion[version].push({ ...child, app: { id: application.id, name: application.name } })
            }
        }
    }
    return Object.entries(byVersion).sort((a, b) => b[0].localeCompare(a[0], undefined, { numeric: true }))
}
