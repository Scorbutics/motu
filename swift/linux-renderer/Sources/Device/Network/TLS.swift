// A TLS connection's options and what became of it, handed to Security's functions.
import AppleStubs
@_exported public import Security

extension NWProtocolTLS.Options {
    public var securityProtocolOptions: sec_protocol_options_t {
        if let options = _stubValues.stored("NWProtocolTLS.Options.security") as? sec_protocol_options_t { return options }
        let options = sec_protocol_options_t()
        _stubValues.set("NWProtocolTLS.Options.security", options)
        return options
    }
}
extension NWProtocolTLS.Metadata { public var securityProtocolMetadata: sec_protocol_metadata_t { sec_protocol_metadata_t() } }
