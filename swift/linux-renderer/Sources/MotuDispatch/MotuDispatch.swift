// `import Dispatch` on WebAssembly (an app target says `-module-alias Dispatch=MotuDispatch`): the queues are MotuCombine's, a Combine scheduler
// each. Not a module named Dispatch, whose presence would tell every `canImport(Dispatch)` in the build that it is there.
@_exported import MotuCombine
