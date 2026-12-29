import AppleAdditions
import CoreMedia
import Foundation
import Testing

@Test func aBlockBufferKeepsItsBytes() throws {
    var made: CMBlockBuffer?
    #expect(CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: 8, blockAllocator: nil, customBlockSource: nil, offsetToData: 2, dataLength: 6, flags: 0, blockBufferOut: &made) == 0)
    let b = try #require(made)
    #expect([UInt8]([1, 2, 3]).withUnsafeBytes { CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: b, offsetIntoDestination: 1, dataLength: 3) } == 0)
    var read = [UInt8](repeating: 9, count: 6)
    #expect(CMBlockBufferCopyDataBytes(b, atOffset: 0, dataLength: 6, destination: &read) == 0)
    #expect(read == [0, 1, 2, 3, 0, 0])
    #expect(CMBlockBufferGetDataLength(b) == 6)
    #expect(CMBlockBufferCopyDataBytes(b, atOffset: 4, dataLength: 6, destination: &read) != 0)
}

@Test func aSampleBufferKeepsWhatItIsMadeOf() throws {
    var made: CMSampleBuffer?, data: CMBlockBuffer?
    _ = CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: 4, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: 4, flags: 0, blockBufferOut: &data)
    var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: 30), presentationTimeStamp: CMTime(value: 5, timescale: 30), decodeTimeStamp: .invalid)
    #expect(CMSampleBufferCreate(allocator: nil, dataBuffer: data, dataReady: true, makeDataReadyCallback: nil, refcon: nil, formatDescription: nil, sampleCount: 2, sampleTimingEntryCount: 1, sampleTimingArray: &timing, sampleSizeEntryCount: 0, sampleSizeArray: nil, sampleBufferOut: &made) == 0)
    let b = try #require(made)
    #expect(CMSampleBufferGetNumSamples(b) == 2)
    #expect(CMSampleBufferGetPresentationTimeStamp(b).value == 5)
    #expect(CMSampleBufferGetDataBuffer(b) === data)
    #expect(CMSampleBufferGetImageBuffer(b) == nil)
}

@Test func timeIsCountedInPartsOfASecond() {
    #expect(CMTime(seconds: 1.5, preferredTimescale: 600).value == 900)
    #expect(CMTime(value: 1, timescale: 30) + CMTime(value: 1, timescale: 24) == CMTime(value: 9, timescale: 120))
    #expect(CMTime(value: 1, timescale: 2) == CMTime(value: 300, timescale: 600))
    #expect(CMTime(value: 1, timescale: 2).hashValue == CMTime(value: 300, timescale: 600).hashValue)
    #expect(CMTime.zero < CMTime(value: 1, timescale: 1) && CMTime(value: 1, timescale: 1) < .positiveInfinity)
    #expect(CMTime.indefinite.seconds.isNaN && !CMTime.invalid.isValid && !CMTime.indefinite.isNumeric)
    #expect(CMTime(value: 1, timescale: 3).convertScale(10, method: .roundHalfAwayFromZero).value == 3)
    #expect(CMTimeMultiplyByRatio(CMTime(value: 10, timescale: 1), multiplier: 1, divisor: 4).seconds == 2.5)
    let range = CMTimeRange(start: CMTime(value: 2, timescale: 1), end: CMTime(value: 5, timescale: 1))
    #expect(range.duration.seconds == 3 && range.containsTime(CMTime(value: 4, timescale: 1)) && !range.containsTime(range.end))
    #expect(range.intersection(CMTimeRange(start: .zero, duration: CMTime(value: 3, timescale: 1))).duration.seconds == 1)
}
