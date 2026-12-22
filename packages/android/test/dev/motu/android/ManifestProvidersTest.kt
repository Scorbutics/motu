package dev.motu.android

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import android.content.pm.PackageManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.ConscryptMode

/** What starts itself through a manifest provider has started, as on a phone. */
@RunWith(AndroidJUnit4::class)
@ConscryptMode(ConscryptMode.Mode.OFF)
@Config(sdk = [35], shadows = [ManifestProviders::class])
class ManifestProvidersTest {
    @Test
    fun `every provider of the app's manifest is installed, the highest initOrder first`() {
        val app = ApplicationProvider.getApplicationContext<Application>()
        val all = app.packageManager.getPackageInfo(app.packageName, PackageManager.GET_PROVIDERS).providers.orEmpty()
        println("declared: ${all.map { "${it.name} enabled=${it.enabled} process=${it.processName}" }} in ${app.applicationInfo.processName}")
        // An app under test always has one (androidx.startup, through ui-test-manifest's own dependencies).
        assertTrue("nothing installed: nothing was examined", ManifestProviders.installed.isNotEmpty())
        assertEquals(ManifestProviders.declared(app).map { it.name }, ManifestProviders.installed.toList())
        println("installed: ${ManifestProviders.installed}")
    }
}
