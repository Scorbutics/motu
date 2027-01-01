# Inpenso in the viewer's browser

A whole iOS app on a page of its own: [Inpenso](https://github.com/VintusS/Inpenso), a person's money (MIT, Copyright (c) 2025 Dragomir
Mindrescu): 14,000 lines of SwiftUI, Swift Charts and SwiftData, five tabs, wallets, budgets and six months of a made-up household.
Its own source, unchanged, at a pinned commit (`motu/apps.sh`), compiled to WebAssembly with OpenSwiftUI. Nothing of it is stored here.

```sh
MOTU_OPENSWIFTUI=<the fork, linux/text> MOTU_INTER=<InterVariable.ttf> MOTU_EMOJI=<NotoColorEmoji.ttf> PYTHON=<python3 with fonttools> motu/publish.sh
```

- The sample data, `motu/sample.json`, is a backup in the app's own format, which its DEBUG launch arguments restore. Its dates are
  counted from the day the page is opened (`packages/ios-wasm/page/dated.js`), so this month is never empty.
- The module has this app alone: `MOTU_PAGE_APPS=only` (Outrigger's `examples/ios-samples/motu/linux/Package.swift`).

What is missing: no network, no widgets and no notifications; what is added lasts as long as the page. Known fault: the title "Add
Transaction" is cut in its sheet, and is not on iOS.
