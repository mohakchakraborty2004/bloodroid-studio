"""Group each refused project by the first native diagnostic, in tracker order."""
from collections import defaultdict
import json
import re

from sources import HERE

CAUSES = [
    ('Missing namespace', 'no namespace in the build file'),
    ('Legacy compile dependency', "dependency configuration 'compile'"),
    ('Release VCS metadata', r'buildTypes\.release\.vcsInfo'),
    ('Minimum SDK below 21', 'minimum SDK below 21'),
    ('compileSdk under defaultConfig', r'defaultConfig\.compileSdk'),
    ('Nondeclarative settings', 'settings script'),
    ('Unsupported plugin or extension', r"plugin '[^']+' is not supported|does not belong to a supported plugin"),
    ('Kotlin plugin version or Compose plugin missing', 'Kotlin compiler plugins before|Compose without'),
    ('Computed field or version', r'buildConfigField|resValue|defaultConfig\.version'),
    ('Other release or flavor configuration', r'buildTypes\.release\.|productFlavors\.'),
    ('Root project as app', 'unsupported project path'),
    ('Custom source sets', 'sourceSets|custom source sets'),
    ('Other script logic', r'build logic is not understood|custom code|buildscript has logic|condition cannot be evaluated|allprojects block outside'),
    ('Kotlin toolchain expression', 'Kotlin toolchain is configured'),
    ('Dependency rules', 'dependency constraints rules|dependency resolution is changed'),
    ('Unknown AGP version for view binding', 'view binding needs the version'),
    ('Other Android DSL options', r'defaultConfig\.setProperty|generateLocaleConfig'),
]


def group(rows):
    groups = defaultdict(list)
    for row in rows:
        if row['build'] != 'unsupported':
            continue
        diagnostic = row['reason'].split("`", 1)[0]
        key = next((label for label, pattern in CAUSES if re.search(pattern, diagnostic)), None)
        if not key:
            raise ValueError('unclassified diagnostic for ' + row['id'] + ' ' + diagnostic)
        groups[key].append(row['id'])
    return sorted(groups.items(), key=lambda pair: (-len(pair[1]), pair[0]))


def render(rows):
    groups = group(rows)
    lines = ['# First native build refusal per app', '',
             'Each [unsupported project](TRACKER.md) appears once. Later blockers may be hidden by the first diagnostic. '
             'Excluded builds, dependency misses and JDK requirements are separate.', '',
             '| First diagnostic | Apps |', '|---|---:|']
    for label, ids in groups:
        lines.append(f'| {label} | {len(ids)} |')
    lines.append(f'| **Total** | **{sum(len(ids) for _, ids in groups)}** |')
    for label, ids in groups:
        lines += ['', '## ' + label, '', ', '.join(f'`{app}`' for app in ids)]
    return '\n'.join(lines) + '\n'


if __name__ == '__main__':
    rows = json.loads((HERE / 'results.json').read_text())['results']
    (HERE / 'REFUSALS.md').write_text(render(rows))
