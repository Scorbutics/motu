// The mail composer of a device with no mail account (../README.md).
import Foundation
import UIKit

public enum MFMailComposeResult: Int, Sendable { case cancelled, saved, sent, failed }

@MainActor public protocol MFMailComposeViewControllerDelegate: AnyObject {
    func mailComposeController(_ controller: MFMailComposeViewController, didFinishWith result: MFMailComposeResult, error: Error?)
}

open class MFMailComposeViewController: UIViewController {
    public nonisolated static func canSendMail() -> Bool { false }
    public weak var mailComposeDelegate: MFMailComposeViewControllerDelegate?
    public func setToRecipients(_ recipients: [String]?) {}
    public func setSubject(_ subject: String) {}
    public func setMessageBody(_ body: String, isHTML: Bool) {}
}
