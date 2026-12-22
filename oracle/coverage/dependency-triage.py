#!/usr/bin/env python3
"""Dependency triage of the coverage corpus (apps.txt) for the WebAssembly port: what each app links,
and what kind of code each dependency is. Writes dependencies.json next to this script; the summary
is in docs/proposals/ios-wasm-dependencies.md.

Usage: dependency-triage.py <apps-dir> <deps-dir>
  <apps-dir>  each app of weights.json at its commit, in <owner>__<name> (outside the repository)
  <deps-dir>  each SwiftPM/Carthage dependency: a blobless clone at its pinned version, in
              <owner>__<name>, and refs.txt ("<owner>__<name> <ref>") naming the ref it is at

Reads, per app: every Package.resolved, the Xcode project's package references, Package.swift
manifests, the committed Pods/ directory and Podfile, Cartfiles, vendored .framework/.xcframework
bundles and git submodules. A dependency is classified from its own files (tests, examples, docs and
benchmarks left out): a binary target or bundle with no source is a binary; otherwise the hardest
language it holds, Objective-C over C/C++ over Swift (one Objective-C file needs an Objective-C
runtime). OVERRIDES below hold the cases read by hand, each with its reason.
"""
import collections
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
EXCLUDE = re.compile(r'(^|/)(Tests?|UnitTests|UITests|[^/]*Tests|Example[s]?|Demo[s]?|Sample[s]?|Benchmarks?|'
                     r'Performance|docs?|Documentation|Fixtures?|IntegrationTesting|scripts?|\.github|spm-test|'
                     r'Carthage/Checkouts|fuzz)(/|$)', re.I)
BUNDLE = re.compile(r'\.(xcframework|framework)(/|$)')

CLASSES = {
    'swift': 'Swift source',
    'c_cpp': 'C or C++ source',
    'objc': 'Objective-C source',
    'binary_sdk': 'closed binary SDK with a public interface',
    'binary_compute': 'closed pure-computation binary',
    'build': 'build or test time only',
    'none': 'no code',
}
# The hardest class first: an app is blocked by the hardest class among its runtime dependencies.
ORDER = ['binary_sdk', 'binary_compute', 'objc', 'c_cpp', 'swift']

# Read by hand. (class, source public upstream, note)
OVERRIDES = {
    'firebase/firebase-ios-sdk': ('objc', True, 'Objective-C, C++ and Swift; its closed part, '
                                  'FirebaseAnalytics, is GoogleAppMeasurement (listed on its own); '
                                  'FirebaseFirestoreInternal is a prebuilt of open C++'),
    'getsentry/sentry-cocoa': ('objc', True, 'SwiftPM takes prebuilt xcframeworks of its own open '
                               'Objective-C/C source'),
    'sparkle-project/sparkle': ('objc', True, 'prebuilt of its own open Objective-C source; a macOS updater'),
    'google/googleappmeasurement': ('binary_sdk', False, 'Google Analytics for Firebase: binary only'),
    'googleads/swift-package-manager-google-mobile-ads': ('binary_sdk', False, 'Google Mobile Ads: binary only'),
    'googleads/swift-package-manager-google-user-messaging-platform': ('binary_sdk', False, 'UMP consent: binary only'),
    'googleads/google-ads-on-device-conversion-ios-sdk': ('binary_sdk', False, 'binary only'),
    'pod:FirebaseAnalytics': ('binary_sdk', False, 'binary only (vendored frameworks in Pods/)'),
    'pod:GoogleAppMeasurement': ('binary_sdk', False, 'binary only (vendored frameworks in Pods/)'),
    'google/abseil-cpp-binary': ('binary_compute', True, 'prebuilt of open abseil-cpp'),
    'google/grpc-binary': ('binary_compute', True, 'prebuilt of open gRPC and its BoringSSL'),
    'codeeditapp/codeeditlanguages': ('binary_compute', True, 'CodeLanguagesContainer: prebuilt '
                                      'tree-sitter grammars, open C upstream'),
    'vendored:realm.xcframework': ('binary_compute', True, 'Realm database core, prebuilt of open '
                                   'C++/Objective-C (realm-swift)'),
    'vendored:realmswift.xcframework': ('binary_compute', True, 'RealmSwift, prebuilt of open Swift'),
    'apple/swift-protobuf': ('swift', True, 'its .cc files are a performance harness'),
    'firebase/nanopb': ('c_cpp', True, 'its .m files are SwiftPM tests'),
    'lukepistrol/swiftlintplugin': ('build', True, 'SwiftLint build-tool plugin (binary tool)'),
    'simplydanny/swiftlintplugins': ('build', True, 'SwiftLint build-tool plugin (binary tool)'),
    'apple/swift-syntax': ('build', True, 'compiler-side: macros, run on the build machine'),
    'swiftlang/swift-syntax': ('build', True, 'compiler-side: macros, run on the build machine'),
    'pointfreeco/swift-snapshot-testing': ('build', True, 'test library'),
    'yusukehosonuma/swiftparamtest': ('build', True, 'test library'),
    'pod:Firebase': ('none', True, 'umbrella pod, no code of its own'),
}


def file_stats(names):
    stats = collections.Counter()
    for name in names:
        if EXCLUDE.search(name):
            continue
        if BUNDLE.search(name):
            stats['binary'] += 1
            continue
        low = name.lower()
        if low.endswith('.swift') and not re.search(r'(^|/)package(@swift[^/]*)?\.swift$', low):
            stats['swift'] += 1
        elif low.endswith(('.m', '.mm')):
            stats['objc'] += 1
        elif low.endswith(('.c', '.cc', '.cpp', '.cxx')):
            stats['c_cpp'] += 1
        elif low.endswith('.a'):
            stats['binary'] += 1
    return stats


def classify(stats, binary_targets):
    if binary_targets or (stats['binary'] and not (stats['swift'] or stats['objc'] or stats['c_cpp'])):
        return 'binary_compute'  # a binary not read by hand: the conservative computation class
    for cls in ('objc', 'c_cpp', 'swift'):
        if stats[cls]:
            return cls
    return 'none'


def app_dependencies(app_dir):
    found = {}

    def add(key, direct):
        found[key] = found.get(key, False) or direct

    def url_key(url):
        url = re.sub(r'\.git$', '', url.strip().rstrip('/')).lower()
        return url.split('github.com/')[-1]

    for root, dirs, files in os.walk(app_dir):
        dirs[:] = [d for d in dirs if d not in ('.git', '.build', 'Pods', 'Carthage')]
        for name in files:
            path = os.path.join(root, name)
            if name == 'Package.resolved':
                data = json.load(open(path))
                for pin in data.get('pins') or data.get('object', {}).get('pins', []):
                    add(url_key(pin.get('location') or pin.get('repositoryURL')), False)
            elif name == 'project.pbxproj':
                text = open(path, errors='ignore').read()
                for url in re.findall(r'repositoryURL = "([^"]+)"', text):
                    add(url_key(url), True)
                # firebase-ios-sdk's FirebaseAnalytics product is the closed GoogleAppMeasurement
                # binary, which a project without a committed Package.resolved does not list.
                if re.search(r'productName = FirebaseAnalytics;', text):
                    add('google/googleappmeasurement', False)
            elif name == 'Package.swift':
                text = open(path, errors='ignore').read()
                for url in re.findall(r'\.package\(\s*(?:name:\s*"[^"]*",\s*)?url:\s*"([^"]+)"', text):
                    add(url_key(url), True)
            elif name.startswith('Cartfile'):
                for url in re.findall(r'^(?:github|git|binary)\s+"([^"]+)"', open(path, errors='ignore').read(), re.M):
                    add(url_key(url), True)
            elif name == '.gitmodules':
                for url in re.findall(r'url\s*=\s*(\S+)', open(path).read()):
                    add(url_key(url), True)
        for d in dirs:
            if d.endswith(('.xcframework', '.framework')) and '.xcframework' not in root:
                add('vendored:' + d.lower(), True)
    pods = os.path.join(app_dir, 'Pods')
    if os.path.isdir(pods):
        declared = set()
        for podfile in ('Podfile',):
            path = os.path.join(app_dir, podfile)
            if os.path.exists(path):
                declared |= set(re.findall(r"^\s*pod\s+['\"]([^'\"/]+)", open(path).read(), re.M))
        for pod in os.listdir(pods):
            if pod in ('Headers', 'Target Support Files', 'Pods.xcodeproj', 'Manifest.lock', 'Local Podspecs') \
                    or pod.startswith('.'):
                continue
            add('pod:' + pod, pod in declared)
    return found


def main(apps_dir, deps_dir):
    weights = json.load(open(os.path.join(HERE, 'weights.json')))
    refs = {}
    if os.path.exists(os.path.join(deps_dir, 'refs.txt')):
        refs = dict(line.split() for line in open(os.path.join(deps_dir, 'refs.txt')) if line.strip())
    deps, apps = {}, {}
    for app in weights['apps']:
        repo = app['repo']
        app_dir = os.path.join(apps_dir, repo.replace('/', '__'))
        found = app_dependencies(app_dir)
        resolved = any(f == 'Package.resolved' for r, ds, fs in os.walk(app_dir) for f in fs)
        apps[repo] = {'commit': app['commit'], 'dependencies': sorted(found),
                      'package_resolved': resolved}
        for key, direct in found.items():
            entry = deps.get(key)
            if entry is None:
                if key.startswith('pod:'):
                    pod_dir = os.path.join(app_dir, 'Pods', key[4:])
                    names = [os.path.relpath(os.path.join(r, f), pod_dir)
                             for r, ds, fs in os.walk(pod_dir) for f in fs]
                    names += [os.path.relpath(os.path.join(r, d), pod_dir) + '/'
                              for r, ds, fs in os.walk(pod_dir) for d in ds if d.endswith(('.framework', '.xcframework'))]
                    stats, binary_targets, ref = file_stats(names), 0, 'Pods/'
                elif key.startswith('vendored:'):
                    stats, binary_targets, ref = collections.Counter(binary=1), 0, 'vendored'
                else:
                    clone = os.path.join(deps_dir, key.replace('/', '__'))
                    names = subprocess.run(['git', '-C', clone, 'ls-tree', '-r', '--name-only', 'HEAD'],
                                           capture_output=True, text=True).stdout.split('\n')
                    manifest = subprocess.run(['git', '-C', clone, 'show', 'HEAD:Package.swift'],
                                              capture_output=True, text=True).stdout
                    stats = file_stats(names)
                    binary_targets = len(re.findall(r'\.binaryTarget\(', manifest))
                    ref = refs.get(key.replace('/', '__'), '?')
                if key in OVERRIDES:
                    cls, public, note = OVERRIDES[key]
                else:
                    cls, public, note = classify(stats, binary_targets), True, ''
                entry = deps[key] = {
                    'class': cls, 'source_public': public, 'note': note, 'ref': ref,
                    'files': {k: stats[k] for k in ('swift', 'objc', 'c_cpp', 'binary')},
                    'binary_targets': binary_targets, 'apps': [], 'declared_by': [],
                }
            entry['apps'].append(repo)
            if direct:
                entry['declared_by'].append(repo)
    for repo, app in apps.items():
        runtime = [deps[k]['class'] for k in app['dependencies'] if deps[k]['class'] in ORDER]
        app['hardest'] = next((c for c in ORDER if c in runtime), 'none')
        app['by_class'] = {c: sorted(k for k in app['dependencies'] if deps[k]['class'] == c) for c in CLASSES}
    json.dump({'classes': CLASSES, 'apps': apps, 'dependencies': dict(sorted(deps.items()))},
              open(os.path.join(HERE, 'dependencies.json'), 'w'), indent=1)
    print('%d apps, %d dependencies' % (len(apps), len(deps)), file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
