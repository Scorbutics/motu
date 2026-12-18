# Text(_:style:) formats in the phone's locale: API case, capture 50191590878

The case `Text.init(_:style:)`: `Text(Date(timeIntervalSince1970: 0), style: Text.DateStyle.date)`.

| side   | text              | environment `locale` recorded with the frame |
|--------|-------------------|----------------------------------------------|
| oracle | `January 1, 1970` | `en_US`                                      |
| engine | `1970 M01 1`      | `en_001` (the process's `Locale.current`)    |

The engine's text is the root locale's pattern: no locale reached the view's environment. The
oracle's device is en_US (the bundle's environment records it), so the renderer puts the phone's
locale in the environment, as a platform host does; the format itself was already right
(`en_US` gives `January 1, 1970` with the engine's `.date` style).
