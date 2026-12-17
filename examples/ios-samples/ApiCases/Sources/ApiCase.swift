// The lab's API cases: not a sample. One case per SwiftUI symbol, generated from its declaration by
// oracle/coverage/generate.mjs (Generated/, and the catalog naming them). This view shows one, by the
// symbol it calls: the island x-api-case, one lagoon state per case.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct ApiCase: View {
    var name: String = ""

    var body: some View {
        ApiCatalog.view(name)
    }
}
