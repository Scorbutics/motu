// An app's `import Combine`. On Linux that module is this one (named MotuCombine; an app target aliases
// Combine to it, see ../../Package.swift): OpenCombine, the engine's own Combine,
// under Combine's name. One Combine for the app and the engine: an app's ObservableObject and its
// @Published are the ones the engine's @StateObject and @ObservedObject observe. Its Foundation
// publishers (NotificationCenter, Timer, URLSession…) and Dispatch schedulers come with it, as they do
// with Apple's. Not on WASI (a browser), which has neither Dispatch nor a run loop: OpenCombine alone.
@_exported import OpenCombine
#if !os(WASI)
@_exported import OpenCombineFoundation
@_exported import OpenCombineDispatch
#endif
