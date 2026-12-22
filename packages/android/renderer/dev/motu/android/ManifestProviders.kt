package dev.motu.android

import android.app.Application
import android.app.Instrumentation
import android.content.ContentProvider
import android.content.pm.PackageManager
import android.content.pm.ProviderInfo
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowContentResolver
import org.robolectric.shadows.ShadowInstrumentation
import org.robolectric.util.ReflectionHelpers.ClassParameter

/**
 * The app's ContentProviders, installed as its process starts and BEFORE its Application's onCreate, as
 * Android does (ActivityThread.handleBindApplication). Libraries start themselves this way: Firebase
 * (FirebaseInitProvider), androidx.startup (WorkManager, ProcessLifecycleOwner, emoji). Robolectric leaves
 * them out, so an app asking for one of those found it never set up, where every phone has it: seen on
 * WishApp, which falls back to its former look when Crashlytics is not there.
 */
@Implements(Instrumentation::class)
class ManifestProviders : ShadowInstrumentation() {
    @Implementation
    protected fun callApplicationOnCreate(app: Application) {
        install(app)
        Shadow.directlyOn<Any?, Instrumentation>(
            real(), Instrumentation::class.java, "callApplicationOnCreate", ClassParameter.from(Application::class.java, app),
        )
    }

    /** The Instrumentation this shadows: the parent's own field, which it keeps to itself. */
    private fun real(): Instrumentation = ShadowInstrumentation::class.java.declaredFields
        .first { Instrumentation::class.java.isAssignableFrom(it.type) && !java.lang.reflect.Modifier.isStatic(it.modifiers) }
        .apply { isAccessible = true }.get(this) as Instrumentation

    companion object {
        /** What was installed for this process, in order: class names. */
        val installed = mutableListOf<String>()

        /** The providers of the app's own (main) process, the highest `initOrder` first. */
        fun declared(app: Application): List<ProviderInfo> =
            app.packageManager.getPackageInfo(app.packageName, PackageManager.GET_PROVIDERS).providers.orEmpty()
                .filter { it.enabled && (it.processName == null || it.processName == (app.applicationInfo.processName ?: app.packageName)) }
                .sortedByDescending { it.initOrder }

        private fun install(app: Application) {
            installed.clear()
            for (info in declared(app)) {
                // A device ends the app when one of these throws. Here it is said, and the rest go on: what
                // it needs may be a part of the phone this renderer does not have.
                runCatching {
                    val provider = Class.forName(info.name).getDeclaredConstructor().apply { isAccessible = true }.newInstance() as ContentProvider
                    provider.attachInfo(app, info)
                    info.authority?.split(';')?.forEach { ShadowContentResolver.registerProviderInternal(it, provider) }
                    installed += info.name
                }.onFailure { println("motu: the app's provider ${info.name} did not start: ${it.cause ?: it}") }
            }
        }
    }
}
