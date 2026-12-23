// The system's sounds and vibrations: none is played, each is witnessed.
import AppleStubs
import Foundation

public typealias SystemSoundID = UInt32
public let kSystemSoundID_Vibrate: SystemSoundID = 0x0FFF

public func AudioServicesPlaySystemSound(_ inSystemSoundID: SystemSoundID) { Witnesses.record("sound", "system sound \(inSystemSoundID)") }
public func AudioServicesPlayAlertSound(_ inSystemSoundID: SystemSoundID) { Witnesses.record("sound", "alert sound \(inSystemSoundID)") }
public func AudioServicesPlaySystemSoundWithCompletion(_ inSystemSoundID: SystemSoundID, _ inCompletionBlock: (() -> Void)?) { AudioServicesPlaySystemSound(inSystemSoundID); inCompletionBlock?() }
public func AudioServicesPlayAlertSoundWithCompletion(_ inSystemSoundID: SystemSoundID, _ inCompletionBlock: (() -> Void)?) { AudioServicesPlayAlertSound(inSystemSoundID); inCompletionBlock?() }
