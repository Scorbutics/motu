// Sample and block buffers that keep what they are made of.
//
// Adapted from QuillUI (https://github.com/Lore-Hex/QuillUI), Sources/AppleFrameworkShims/CoreMedia/CoreMedia.swift,
// Copyright 2026 QuillUI contributors, Apache License 2.0 (../../../THIRD_PARTY_NOTICES.md). Changed: over this package's
// generated classes, with the C signatures its interface declares; a block buffer that is given no memory has its own.
import AppleAdditions
import AppleStubs
import CoreVideo
import Foundation

public typealias CMSampleBufferMakeDataReadyCallback = (CMSampleBuffer, UnsafeMutableRawPointer?) -> OSStatus

extension CMSampleBuffer {
    fileprivate static func made(data: CMBlockBuffer? = nil, image: CVImageBuffer? = nil, format: CMFormatDescription?, timing: CMSampleTimingInfo?, count: Int) -> CMSampleBuffer {
        let b = CMSampleBuffer(), v = b._stubValues
        if let data { v.set("CMSampleBuffer.dataBuffer", data) }
        if let image { v.set("CMSampleBuffer.imageBuffer", image) }
        if let format { v.set("CMSampleBuffer.formatDescription", format) }
        if let timing { v.set("CMSampleBuffer.duration", timing.duration); v.set("CMSampleBuffer.presentationTimeStamp", timing.presentationTimeStamp); v.set("CMSampleBuffer.decodeTimeStamp", timing.decodeTimeStamp) }
        v.set("CMSampleBuffer.numSamples", count)
        return b
    }
    fileprivate var timing: CMSampleTimingInfo { CMSampleTimingInfo(duration: duration, presentationTimeStamp: presentationTimeStamp, decodeTimeStamp: decodeTimeStamp) }
}

public func CMSampleBufferCreate(allocator: CFAllocator?, dataBuffer: CMBlockBuffer?, dataReady: Bool, makeDataReadyCallback: CMSampleBufferMakeDataReadyCallback?, refcon: UnsafeMutableRawPointer?, formatDescription: CMFormatDescription?, sampleCount: CMItemCount, sampleTimingEntryCount: CMItemCount, sampleTimingArray: UnsafePointer<CMSampleTimingInfo>?, sampleSizeEntryCount: CMItemCount, sampleSizeArray: UnsafePointer<Int>?, sampleBufferOut: UnsafeMutablePointer<CMSampleBuffer?>) -> OSStatus {
    sampleBufferOut.pointee = .made(data: dataBuffer, format: formatDescription, timing: sampleTimingEntryCount > 0 ? sampleTimingArray?.pointee : nil, count: sampleCount)
    return 0
}
public func CMSampleBufferCreateReady(allocator: CFAllocator?, dataBuffer: CMBlockBuffer?, formatDescription: CMFormatDescription?, sampleCount: CMItemCount, sampleTimingEntryCount: CMItemCount, sampleTimingArray: UnsafePointer<CMSampleTimingInfo>?, sampleSizeEntryCount: CMItemCount, sampleSizeArray: UnsafePointer<Int>?, sampleBufferOut: UnsafeMutablePointer<CMSampleBuffer?>) -> OSStatus {
    CMSampleBufferCreate(allocator: allocator, dataBuffer: dataBuffer, dataReady: true, makeDataReadyCallback: nil, refcon: nil, formatDescription: formatDescription, sampleCount: sampleCount, sampleTimingEntryCount: sampleTimingEntryCount, sampleTimingArray: sampleTimingArray, sampleSizeEntryCount: sampleSizeEntryCount, sampleSizeArray: sampleSizeArray, sampleBufferOut: sampleBufferOut)
}
public func CMSampleBufferCreateForImageBuffer(allocator: CFAllocator?, imageBuffer: CVImageBuffer, dataReady: Bool, makeDataReadyCallback: CMSampleBufferMakeDataReadyCallback?, refcon: UnsafeMutableRawPointer?, formatDescription: CMVideoFormatDescription, sampleTiming: UnsafePointer<CMSampleTimingInfo>, sampleBufferOut: UnsafeMutablePointer<CMSampleBuffer?>) -> OSStatus {
    sampleBufferOut.pointee = .made(image: imageBuffer, format: formatDescription, timing: sampleTiming.pointee, count: 1)
    return 0
}
public func CMSampleBufferCreateReadyWithImageBuffer(allocator: CFAllocator?, imageBuffer: CVImageBuffer, formatDescription: CMVideoFormatDescription, sampleTiming: UnsafePointer<CMSampleTimingInfo>, sampleBufferOut: UnsafeMutablePointer<CMSampleBuffer?>) -> OSStatus {
    CMSampleBufferCreateForImageBuffer(allocator: allocator, imageBuffer: imageBuffer, dataReady: true, makeDataReadyCallback: nil, refcon: nil, formatDescription: formatDescription, sampleTiming: sampleTiming, sampleBufferOut: sampleBufferOut)
}
public func CMSampleBufferCreateCopyWithNewTiming(allocator: CFAllocator?, sampleBuffer b: CMSampleBuffer, sampleTimingEntryCount: CMItemCount, sampleTimingArray: UnsafePointer<CMSampleTimingInfo>?, sampleBufferOut: UnsafeMutablePointer<CMSampleBuffer?>) -> OSStatus {
    sampleBufferOut.pointee = .made(data: b.dataBuffer, image: b.imageBuffer, format: b.formatDescription, timing: (sampleTimingEntryCount > 0 ? sampleTimingArray?.pointee : nil) ?? b.timing, count: b.numSamples)
    return 0
}
public func CMSampleBufferCreateCopy(allocator: CFAllocator?, sampleBuffer: CMSampleBuffer, sampleBufferOut: UnsafeMutablePointer<CMSampleBuffer?>) -> OSStatus {
    CMSampleBufferCreateCopyWithNewTiming(allocator: allocator, sampleBuffer: sampleBuffer, sampleTimingEntryCount: 0, sampleTimingArray: nil, sampleBufferOut: sampleBufferOut)
}
public func CMSampleBufferGetImageBuffer(_ sbuf: CMSampleBuffer) -> CVImageBuffer? { sbuf.imageBuffer }
public func CMSampleBufferGetDataBuffer(_ sbuf: CMSampleBuffer) -> CMBlockBuffer? { sbuf.dataBuffer }
public func CMSampleBufferGetFormatDescription(_ sbuf: CMSampleBuffer) -> CMFormatDescription? { sbuf.formatDescription }
public func CMSampleBufferGetPresentationTimeStamp(_ sbuf: CMSampleBuffer) -> CMTime { sbuf.presentationTimeStamp }
public func CMSampleBufferGetDecodeTimeStamp(_ sbuf: CMSampleBuffer) -> CMTime { sbuf.decodeTimeStamp }
public func CMSampleBufferGetDuration(_ sbuf: CMSampleBuffer) -> CMTime { sbuf.duration }
public func CMSampleBufferGetNumSamples(_ sbuf: CMSampleBuffer) -> CMItemCount { sbuf.numSamples }

/// The bytes a block buffer holds: the caller's, as in Core Media, or its own.
private final class Block {
    let bytes: UnsafeMutableRawPointer, length: Int, own: UnsafeMutableRawPointer?
    init(_ given: UnsafeMutableRawPointer?, _ size: Int, _ offset: Int, _ length: Int) { own = given == nil ? .allocate(byteCount: max(size, 1), alignment: 16) : nil; own?.initializeMemory(as: UInt8.self, repeating: 0, count: max(size, 1)); bytes = (given ?? own!) + offset; self.length = length }
    deinit { own?.deallocate() }
}
private let blockKey = UnsafeRawPointer(UnsafeMutableRawPointer.allocate(byteCount: 1, alignment: 1))
extension CMBlockBuffer { fileprivate var block: Block? { objc_getAssociatedObject(self, blockKey) as? Block } }
private let badOffset: OSStatus = -12704 // kCMBlockBufferBadOffsetParameterErr

public func CMBlockBufferCreateWithMemoryBlock(allocator: CFAllocator?, memoryBlock: UnsafeMutableRawPointer?, blockLength: Int, blockAllocator: CFAllocator?, customBlockSource: UnsafePointer<CMBlockBufferCustomBlockSource>?, offsetToData: Int, dataLength: Int, flags: CMBlockBufferFlags, blockBufferOut: UnsafeMutablePointer<CMBlockBuffer?>) -> OSStatus {
    guard offsetToData >= 0, dataLength >= 0, offsetToData + dataLength <= blockLength else { return badOffset }
    let b = CMBlockBuffer(); objc_setAssociatedObject(b, blockKey, Block(memoryBlock, blockLength, offsetToData, dataLength), .OBJC_ASSOCIATION_RETAIN)
    blockBufferOut.pointee = b
    return 0
}
public func CMBlockBufferGetDataLength(_ theBuffer: CMBlockBuffer) -> Int { theBuffer.block?.length ?? 0 }
public func CMBlockBufferCopyDataBytes(_ theSourceBuffer: CMBlockBuffer, atOffset offset: Int, dataLength: Int, destination: UnsafeMutableRawPointer) -> OSStatus {
    guard let b = theSourceBuffer.block, offset >= 0, dataLength >= 0, offset + dataLength <= b.length else { return badOffset }
    memcpy(destination, b.bytes + offset, dataLength); return 0
}
public func CMBlockBufferReplaceDataBytes(with sourceBytes: UnsafeRawPointer, blockBuffer: CMBlockBuffer, offsetIntoDestination offset: Int, dataLength: Int) -> OSStatus {
    guard let b = blockBuffer.block, offset >= 0, dataLength >= 0, offset + dataLength <= b.length else { return badOffset }
    memcpy(b.bytes + offset, sourceBytes, dataLength); return 0
}
public func CMBlockBufferGetDataPointer(_ theBuffer: CMBlockBuffer, atOffset offset: Int, lengthAtOffsetOut: UnsafeMutablePointer<Int>?, totalLengthOut: UnsafeMutablePointer<Int>?, dataPointerOut: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?) -> OSStatus {
    guard let b = theBuffer.block, offset >= 0, offset < b.length else { return badOffset }
    lengthAtOffsetOut?.pointee = b.length - offset; totalLengthOut?.pointee = b.length; dataPointerOut?.pointee = (b.bytes + offset).assumingMemoryBound(to: CChar.self); return 0
}
