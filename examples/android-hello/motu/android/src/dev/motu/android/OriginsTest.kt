package dev.motu.android

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Which pages may drive a renderer (`motu.renderer.origins`, see [WebSocketTransport]). */
class OriginsTest {
    private val hosts = "localhost,https://motu.bulgarelli.dev"

    @Test fun `unset or empty lets every page in, as before`() {
        assertTrue(originAllowed("https://anything.example", null))
        assertTrue(originAllowed("https://anything.example", ""))
    }

    @Test fun `a lagoon host it was given, with or without a trailing slash`() {
        assertTrue(originAllowed("https://motu.bulgarelli.dev", hosts))
        assertTrue(originAllowed("https://motu.bulgarelli.dev", "https://motu.bulgarelli.dev/"))
    }

    @Test fun `localhost means a page served on this computer, any port`() {
        assertTrue(originAllowed("http://localhost:8817", hosts))
        assertTrue(originAllowed("http://127.0.0.1:5173", hosts))
        assertTrue(originAllowed("http://[::1]:8817", hosts))
    }

    @Test fun `any other site is refused, including look-alikes`() {
        assertFalse(originAllowed("https://evil.example", hosts))
        assertFalse(originAllowed("https://motu.bulgarelli.dev.evil.example", hosts))
        assertFalse(originAllowed("http://localhost.evil.example", hosts))
        assertFalse(originAllowed("http://motu.bulgarelli.dev", hosts)) // http is another origin
        assertFalse(originAllowed("null", hosts)) // a sandboxed frame or a file: page
    }

    @Test fun `no Origin is not a browser page`() {
        assertTrue(originAllowed("", hosts))
    }
}
