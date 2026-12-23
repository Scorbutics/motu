import MotuQuartzCore
import OpenSwiftUI

extension ProjectionTransform {
    /// Core Animation's transform as an app names it (QuartzCore's stand-in; the engine's own is another type):
    /// the plane's part of it, where z is 0.
    public init(_ m: MotuQuartzCore.CATransform3D) {
        self.init()
        m11 = m.m11; m12 = m.m12; m13 = m.m14
        m21 = m.m21; m22 = m.m22; m23 = m.m24
        m31 = m.m41; m32 = m.m42; m33 = m.m44
    }
}
