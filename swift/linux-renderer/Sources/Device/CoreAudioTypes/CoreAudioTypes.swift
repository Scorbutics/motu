// Core Audio's plain types, by hand from their documentation: how sound is described and handed over in memory. They
// hold what they are given; the four-letter codes are the documented ones. AVFAudio, AudioToolbox and Core Media name them.
import AppleAdditions
import Foundation

public typealias AudioFormatID = UInt32
public typealias AudioFormatFlags = UInt32
public typealias AudioChannelLayoutTag = UInt32
public typealias AudioChannelLabel = UInt32
public typealias AudioSampleType = Float32
public typealias AudioUnitSampleType = Float32

@inline(__always) func code(_ letters: StaticString) -> UInt32 {
    letters.withUTF8Buffer { $0.reduce(0) { $0 << 8 | UInt32($1) } }
}

// MARK: - A stream of sound

public struct AudioStreamBasicDescription: Hashable, Sendable {
    public var mSampleRate: Float64, mFormatID: AudioFormatID, mFormatFlags: AudioFormatFlags, mBytesPerPacket: UInt32, mFramesPerPacket: UInt32
    public var mBytesPerFrame: UInt32, mChannelsPerFrame: UInt32, mBitsPerChannel: UInt32, mReserved: UInt32
    public init() { self.init(mSampleRate: 0, mFormatID: 0, mFormatFlags: 0, mBytesPerPacket: 0, mFramesPerPacket: 0, mBytesPerFrame: 0, mChannelsPerFrame: 0, mBitsPerChannel: 0, mReserved: 0) }
    public init(mSampleRate: Float64, mFormatID: AudioFormatID, mFormatFlags: AudioFormatFlags, mBytesPerPacket: UInt32, mFramesPerPacket: UInt32, mBytesPerFrame: UInt32, mChannelsPerFrame: UInt32, mBitsPerChannel: UInt32, mReserved: UInt32) {
        self.mSampleRate = mSampleRate; self.mFormatID = mFormatID; self.mFormatFlags = mFormatFlags; self.mBytesPerPacket = mBytesPerPacket; self.mFramesPerPacket = mFramesPerPacket
        self.mBytesPerFrame = mBytesPerFrame; self.mChannelsPerFrame = mChannelsPerFrame; self.mBitsPerChannel = mBitsPerChannel; self.mReserved = mReserved
    }
}

public struct AudioStreamPacketDescription: Hashable, Sendable {
    public var mStartOffset: Int64 = 0, mVariableFramesInPacket: UInt32 = 0, mDataByteSize: UInt32 = 0
    public init() {}
    public init(mStartOffset: Int64, mVariableFramesInPacket: UInt32, mDataByteSize: UInt32) {
        self.mStartOffset = mStartOffset; self.mVariableFramesInPacket = mVariableFramesInPacket; self.mDataByteSize = mDataByteSize
    }
}

public struct AudioClassDescription: Hashable, Sendable {
    public var mType: OSType = 0, mSubType: OSType = 0, mManufacturer: OSType = 0
    public init() {}
    public init(mType: OSType, mSubType: OSType, mManufacturer: OSType) { self.mType = mType; self.mSubType = mSubType; self.mManufacturer = mManufacturer }
}

public struct AudioValueRange: Hashable, Sendable {
    public var mMinimum: Float64 = 0, mMaximum: Float64 = 0
    public init() {}
    public init(mMinimum: Float64, mMaximum: Float64) { self.mMinimum = mMinimum; self.mMaximum = mMaximum }
}

public struct AudioValueTranslation {
    public var mInputData: UnsafeMutableRawPointer, mInputDataSize: UInt32, mOutputData: UnsafeMutableRawPointer, mOutputDataSize: UInt32
    public init(mInputData: UnsafeMutableRawPointer, mInputDataSize: UInt32, mOutputData: UnsafeMutableRawPointer, mOutputDataSize: UInt32) {
        self.mInputData = mInputData; self.mInputDataSize = mInputDataSize; self.mOutputData = mOutputData; self.mOutputDataSize = mOutputDataSize
    }
}

// MARK: - Buffers

public struct AudioBuffer {
    public var mNumberChannels: UInt32 = 0, mDataByteSize: UInt32 = 0, mData: UnsafeMutableRawPointer?
    public init() {}
    public init(mNumberChannels: UInt32, mDataByteSize: UInt32, mData: UnsafeMutableRawPointer?) { self.mNumberChannels = mNumberChannels; self.mDataByteSize = mDataByteSize; self.mData = mData }
    public init<Element>(_ typedBuffer: UnsafeMutableBufferPointer<Element>, numberOfChannels: Int) {
        self.init(mNumberChannels: UInt32(numberOfChannels), mDataByteSize: UInt32(typedBuffer.count * MemoryLayout<Element>.stride), mData: UnsafeMutableRawPointer(typedBuffer.baseAddress))
    }
}
extension UnsafeBufferPointer { public init(_ audioBuffer: AudioBuffer) { self.init(start: audioBuffer.mData?.assumingMemoryBound(to: Element.self), count: Int(audioBuffer.mDataByteSize) / MemoryLayout<Element>.stride) } }
extension UnsafeMutableBufferPointer { public init(_ audioBuffer: AudioBuffer) { self.init(start: audioBuffer.mData?.assumingMemoryBound(to: Element.self), count: Int(audioBuffer.mDataByteSize) / MemoryLayout<Element>.stride) } }

/// Its count, and as many buffers one after another: the first is written here.
public struct AudioBufferList {
    public var mNumberBuffers: UInt32 = 0, mBuffers = AudioBuffer()
    public init() {}
    public init(mNumberBuffers: UInt32, mBuffers: AudioBuffer) { self.mNumberBuffers = mNumberBuffers; self.mBuffers = mBuffers }
    static var first: Int { MemoryLayout<AudioBufferList>.offset(of: \.mBuffers)! }
    public static func sizeInBytes(maximumBuffers: Int) -> Int { first + maximumBuffers * MemoryLayout<AudioBuffer>.stride }
    public static func allocate(maximumBuffers: Int) -> UnsafeMutableAudioBufferListPointer {
        let size = sizeInBytes(maximumBuffers: maximumBuffers), memory = calloc(size, 1)!
        let list = UnsafeMutableAudioBufferListPointer(memory.bindMemory(to: AudioBufferList.self, capacity: 1))
        list.count = maximumBuffers
        return list
    }
}

public struct UnsafeMutableAudioBufferListPointer: MutableCollection, RandomAccessCollection {
    public var unsafeMutablePointer: UnsafeMutablePointer<AudioBufferList>
    public var unsafePointer: UnsafePointer<AudioBufferList> { UnsafePointer(unsafeMutablePointer) }
    public init(_ pointer: UnsafeMutablePointer<AudioBufferList>) { unsafeMutablePointer = pointer }
    public init?(_ pointer: UnsafeMutablePointer<AudioBufferList>?) { guard let pointer else { return nil }; unsafeMutablePointer = pointer }
    public var count: Int { get { Int(unsafeMutablePointer.pointee.mNumberBuffers) } nonmutating set { unsafeMutablePointer.pointee.mNumberBuffers = UInt32(newValue) } }
    public var startIndex: Int { 0 }
    public var endIndex: Int { count }
    private var buffers: UnsafeMutablePointer<AudioBuffer> { (UnsafeMutableRawPointer(unsafeMutablePointer) + AudioBufferList.first).assumingMemoryBound(to: AudioBuffer.self) }
    public subscript(index: Int) -> AudioBuffer {
        get { precondition(index < count); return buffers[index] }
        nonmutating set { precondition(index < count); buffers[index] = newValue }
    }
}

// MARK: - Time

public enum SMPTETimeType: UInt32, Sendable { case type24 = 0, type25, type30Drop, type30, type2997, type2997Drop, type60, type5994, type60Drop, type5994Drop, type50, type2398 }
public struct SMPTETimeFlags: OptionSet, Sendable {
    public let rawValue: UInt32
    public init(rawValue: UInt32) { self.rawValue = rawValue }
    public static let valid = SMPTETimeFlags(rawValue: 1), running = SMPTETimeFlags(rawValue: 2)
}
public struct SMPTETime: Sendable {
    public var mSubframes: Int16 = 0, mSubframeDivisor: Int16 = 0, mCounter: UInt32 = 0, mType: SMPTETimeType = .type24, mFlags: SMPTETimeFlags = []
    public var mHours: Int16 = 0, mMinutes: Int16 = 0, mSeconds: Int16 = 0, mFrames: Int16 = 0
    public init() {}
}
public struct AudioTimeStampFlags: OptionSet, Sendable {
    public let rawValue: UInt32
    public init(rawValue: UInt32) { self.rawValue = rawValue }
    public static let sampleTimeValid = AudioTimeStampFlags(rawValue: 1), hostTimeValid = AudioTimeStampFlags(rawValue: 2), rateScalarValid = AudioTimeStampFlags(rawValue: 4)
    public static let wordClockTimeValid = AudioTimeStampFlags(rawValue: 8), smpteTimeValid = AudioTimeStampFlags(rawValue: 16), sampleHostTimeValid: AudioTimeStampFlags = [.sampleTimeValid, .hostTimeValid]
}
public struct AudioTimeStamp: Sendable {
    public var mSampleTime: Float64 = 0, mHostTime: UInt64 = 0, mRateScalar: Float64 = 0, mWordClockTime: UInt64 = 0, mSMPTETime = SMPTETime(), mFlags: AudioTimeStampFlags = [], mReserved: UInt32 = 0
    public init() {}
    public init(mSampleTime: Float64, mHostTime: UInt64, mRateScalar: Float64, mWordClockTime: UInt64, mSMPTETime: SMPTETime, mFlags: AudioTimeStampFlags, mReserved: UInt32) {
        self.mSampleTime = mSampleTime; self.mHostTime = mHostTime; self.mRateScalar = mRateScalar; self.mWordClockTime = mWordClockTime; self.mSMPTETime = mSMPTETime; self.mFlags = mFlags; self.mReserved = mReserved
    }
}

// MARK: - Channels

public struct AudioChannelFlags: OptionSet, Sendable {
    public let rawValue: UInt32
    public init(rawValue: UInt32) { self.rawValue = rawValue }
    public static let rectangularCoordinates = AudioChannelFlags(rawValue: 1), sphericalCoordinates = AudioChannelFlags(rawValue: 2), meters = AudioChannelFlags(rawValue: 4)
}
public struct AudioChannelBitmap: OptionSet, Sendable {
    public let rawValue: UInt32
    public init(rawValue: UInt32) { self.rawValue = rawValue }
    public static let bit_Left = AudioChannelBitmap(rawValue: 1), bit_Right = AudioChannelBitmap(rawValue: 2), bit_Center = AudioChannelBitmap(rawValue: 4), bit_LFEScreen = AudioChannelBitmap(rawValue: 8)
}
public struct AudioChannelDescription: Sendable {
    public var mChannelLabel: AudioChannelLabel = 0, mChannelFlags: AudioChannelFlags = [], mCoordinates: (Float32, Float32, Float32) = (0, 0, 0)
    public init() {}
    public init(mChannelLabel: AudioChannelLabel, mChannelFlags: AudioChannelFlags, mCoordinates: (Float32, Float32, Float32)) { self.mChannelLabel = mChannelLabel; self.mChannelFlags = mChannelFlags; self.mCoordinates = mCoordinates }
}
public struct AudioChannelLayout: Sendable {
    public var mChannelLayoutTag: AudioChannelLayoutTag = 0, mChannelBitmap: AudioChannelBitmap = [], mNumberChannelDescriptions: UInt32 = 0, mChannelDescriptions = AudioChannelDescription()
    public init() {}
    public init(mChannelLayoutTag: AudioChannelLayoutTag, mChannelBitmap: AudioChannelBitmap, mNumberChannelDescriptions: UInt32, mChannelDescriptions: AudioChannelDescription) {
        self.mChannelLayoutTag = mChannelLayoutTag; self.mChannelBitmap = mChannelBitmap; self.mNumberChannelDescriptions = mNumberChannelDescriptions; self.mChannelDescriptions = mChannelDescriptions
    }
}
// A tag is a number of its own and, in its low half, how many channels it lays out.
public let kAudioChannelLayoutTag_UseChannelDescriptions: AudioChannelLayoutTag = 0, kAudioChannelLayoutTag_UseChannelBitmap: AudioChannelLayoutTag = 1 << 16
public let kAudioChannelLayoutTag_Mono: AudioChannelLayoutTag = 100 << 16 | 1, kAudioChannelLayoutTag_Stereo: AudioChannelLayoutTag = 101 << 16 | 2, kAudioChannelLayoutTag_StereoHeadphones: AudioChannelLayoutTag = 102 << 16 | 2
public let kAudioChannelLayoutTag_DiscreteInOrder: AudioChannelLayoutTag = 147 << 16, kAudioChannelLayoutTag_Unknown: AudioChannelLayoutTag = 0xFFFF_0000
public func AudioChannelLayoutTag_GetNumberOfChannels(_ inLayoutTag: AudioChannelLayoutTag) -> UInt32 { inLayoutTag & 0xFFFF }

// MARK: - Formats, by their four letters

public let kAudioFormatLinearPCM = code("lpcm"), kAudioFormatAC3 = code("ac-3"), kAudioFormatEnhancedAC3 = code("ec-3"), kAudioFormatAppleIMA4 = code("ima4"), kAudioFormatULaw = code("ulaw"), kAudioFormatALaw = code("alaw")
public let kAudioFormatMPEG4AAC = code("aac "), kAudioFormatMPEG4AAC_HE = code("aach"), kAudioFormatMPEG4AAC_LD = code("aacl"), kAudioFormatMPEG4AAC_ELD = code("aace"), kAudioFormatMPEG4AAC_ELD_SBR = code("aacf")
public let kAudioFormatMPEG4AAC_ELD_V2 = code("aacg"), kAudioFormatMPEG4AAC_HE_V2 = code("aacp"), kAudioFormatMPEG4AAC_Spatial = code("aacs")
public let kAudioFormatMPEGLayer1 = code(".mp1"), kAudioFormatMPEGLayer2 = code(".mp2"), kAudioFormatMPEGLayer3 = code(".mp3"), kAudioFormatAppleLossless = code("alac"), kAudioFormatFLAC = code("flac"), kAudioFormatOpus = code("opus")
public let kAudioFormatAMR = code("samr"), kAudioFormatAMR_WB = code("sawb"), kAudioFormatiLBC = code("ilbc")

public let kAudioFormatFlagIsFloat: AudioFormatFlags = 1, kAudioFormatFlagIsBigEndian: AudioFormatFlags = 2, kAudioFormatFlagIsSignedInteger: AudioFormatFlags = 4, kAudioFormatFlagIsPacked: AudioFormatFlags = 8
public let kAudioFormatFlagIsAlignedHigh: AudioFormatFlags = 16, kAudioFormatFlagIsNonInterleaved: AudioFormatFlags = 32, kAudioFormatFlagIsNonMixable: AudioFormatFlags = 64, kAudioFormatFlagsAreAllClear: AudioFormatFlags = 0x8000_0000
public let kAudioFormatFlagsNativeEndian: AudioFormatFlags = 0, kAudioFormatFlagsCanonical: AudioFormatFlags = 1 | 8, kAudioFormatFlagsNativeFloatPacked: AudioFormatFlags = 1 | 8, kAudioFormatFlagsAudioUnitCanonical: AudioFormatFlags = 1 | 8 | 32
public let kLinearPCMFormatFlagIsFloat = kAudioFormatFlagIsFloat, kLinearPCMFormatFlagIsBigEndian = kAudioFormatFlagIsBigEndian, kLinearPCMFormatFlagIsSignedInteger = kAudioFormatFlagIsSignedInteger
public let kLinearPCMFormatFlagIsPacked = kAudioFormatFlagIsPacked, kLinearPCMFormatFlagIsAlignedHigh = kAudioFormatFlagIsAlignedHigh, kLinearPCMFormatFlagIsNonInterleaved = kAudioFormatFlagIsNonInterleaved

public enum MPEG4ObjectID: Int, Sendable { case AAC_Main = 1, aac_LC, AAC_SSR, AAC_LTP, AAC_SBR, aac_Scalable, twinVQ, CELP, HVXC }

public let kAudio_UnimplementedError: OSStatus = -4, kAudio_FileNotFoundError: OSStatus = -43, kAudio_FilePermissionError: OSStatus = -54, kAudio_ParamError: OSStatus = -50, kAudio_MemFullError: OSStatus = -108
