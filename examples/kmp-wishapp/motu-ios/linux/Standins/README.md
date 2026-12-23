# What the app's iOS side imports that has no Linux build

Each is the few names WishApp calls, declared by hand: enough to compile the app unchanged, and what each
does is said here. SwiftUIFlowLayout, SwiftUISnackbar and KMPNativeCoroutines are not here: their own sources
are fetched at the app's pins and compiled as they are.

| Module | Whose | Here |
|---|---|---|
| Amplitude | the analytics SDK (Objective-C) | says nothing to anyone: events are dropped |
| SwiftUIIntrospect | reaches the UIKit view under a SwiftUI one | there is no UIKit view under it: the closure is never called (the app uses it to focus a field) |
| DeviceKit | the device's model name | "iPhone 16 Pro", the screen the engine draws |
| MessageUI | Apple's mail composer | `canSendMail()` is false, as on a device with no mail account: the app disables its row |
| WebKit | Apple's web view | takes its place in the layout; the page is not drawn |
