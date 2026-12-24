#!/usr/bin/env node
// node land.mjs <land-110m.json>: the outlines of the land for MapKit's ground (Sources/Device/MapKit/Land.swift).
// The file is world-atlas 2.0.2's (npm; ISC, Michael Bostock), made from Natural Earth's 1:110m land, which is in the
// public domain. Each ring is written as tenths of a degree, a point after the other's difference, in base64.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const topology = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { scale, translate } = topology.transform;
const arcs = topology.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]); });
const arc = (i) => i < 0 ? [...arcs[~i]].reverse() : arcs[i];
const ring = (list) => list.flatMap((i, n) => arc(i).slice(n ? 1 : 0));
const polygons = topology.objects.land.geometries.flatMap((g) => g.type === 'Polygon' ? [g.arcs] : g.arcs);
const values = [];
for (const list of polygons.flat()) {
  const points = ring(list).map((p) => p.map((v) => Math.round(v * 10))).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  if (points.length < 4) continue;
  values.push(points.length, ...points.flatMap((p, i) => i ? [p[0] - points[i - 1][0], p[1] - points[i - 1][1]] : p));
}
const data = Buffer.alloc(values.length * 2); values.forEach((v, i) => data.writeInt16LE(v, i * 2));
const lines = data.toString('base64').match(/.{1,160}/g);
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'Sources/Device/MapKit/Land.swift'), `// Written by swift/linux-renderer/land.mjs. The outlines of the land, from Natural Earth's 1:110m land (public domain) as
// world-atlas 2.0.2 packs it (ISC, Copyright 2013-2019 Michael Bostock). Do not edit.
import Foundation

enum Land {
    /// Each a closed line of longitudes and latitudes.
    static let rings: [[(longitude: Double, latitude: Double)]] = {
        let bytes = [UInt8](Data(base64Encoded: data.filter { $0 != "\\n" }) ?? Data())
        let values = stride(from: 0, to: bytes.count - 1, by: 2).map { Int(Int16(bitPattern: UInt16(bytes[$0]) | UInt16(bytes[$0 + 1]) << 8)) }
        var rings: [[(longitude: Double, latitude: Double)]] = [], at = 0
        while at < values.count {
            var x = 0, y = 0, ring: [(longitude: Double, latitude: Double)] = []
            for i in 0 ..< values[at] { x += values[at + 1 + 2 * i]; y += values[at + 2 + 2 * i]; ring.append((Double(x) / 10, Double(y) / 10)) }
            rings.append(ring)
            at += 1 + 2 * values[at]
        }
        return rings
    }()

    private static let data = """
${lines.join('\n')}
"""
}
`);
console.log(`land: ${polygons.length} lands, ${(values.length - 1) >> 1} points, ${data.length} bytes`);
