// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
extension CMBatchedSensorManager.AccelerometerUpdates.Iterator: AsyncIteratorProtocol {}
extension CMBatchedSensorManager.DeviceMotionUpdates.Iterator: AsyncIteratorProtocol {}
extension CMBatchedSensorManager.AccelerometerUpdates: AsyncSequence {}
extension CMBatchedSensorManager.DeviceMotionUpdates: AsyncSequence {}
