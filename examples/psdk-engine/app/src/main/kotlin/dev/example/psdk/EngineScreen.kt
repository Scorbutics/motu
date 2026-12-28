package dev.example.psdk

import android.content.Context
import android.util.Log
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.scorbutics.litergss.LiteRgssSurfaceView
import com.scorbutics.litergss.NativeSurface
import com.scorbutics.rubyvm.LibraryConfig
import com.scorbutics.rubyvm.LogListener
import com.scorbutics.rubyvm.LogMessage
import com.scorbutics.rubyvm.RubyInterpreter
import com.scorbutics.rubyvm.RubyVMPaths
import com.scorbutics.rubyvm.execute
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicInteger

/**
 * PSDK's engine drawing on the app's own SurfaceView: a Ruby VM (librgss_runtime.so, arm64) running [engine.rb] with
 * LiteRGSS, on OpenGL ES. [scene]: "quadrants" or "bounce". [rate]: frames a second, 0 for no limit (the first screen's).
 *
 * The engine is one Ruby VM and one window for the whole process: the first screen starts it, and any screen shown after
 * that gets the window (LiteRGSS reuses it on the newest surface) and changes the scene through [Engine.scene].
 */
@Composable
fun EngineScreen(scene: String = "quadrants", rate: Int = 60) {
    val context = LocalContext.current
    SideEffect { Engine.choose(context, scene) }
    Column {
        Text("Ruby and LiteRGSS, the app's arm64 libraries, drawing \"$scene\"", style = MaterialTheme.typography.bodyMedium)
        AndroidView(modifier = Modifier.padding(top = 12.dp).fillMaxWidth().aspectRatio(720f / 400f), factory = { context ->
            LibraryConfig.libraryName = "rgss_runtime"
            NativeSurface.setReuseSharedWindow(true)
            LiteRgssSurfaceView(context).apply {
                onSurfaceReady = { _, _ -> Engine.start(context, rate) }
                onSurfaceLost = { if (Engine.screens.decrementAndGet() == 0) NativeSurface.requestClose() }
                Engine.screens.incrementAndGet()
            }
        })
        Text(Engine.status, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 8.dp))
    }
}

/** The process's one engine: started once, its scene in a file engine.rb reads every half second. */
private object Engine {
    var status by mutableStateOf("starting Ruby…")
    val screens = AtomicInteger()
    private var started = false

    private fun sceneFile(context: Context) = File(context.filesDir, "psdk-engine-scene")

    fun choose(context: Context, scene: String) = sceneFile(context).writeText(scene)

    @Synchronized fun start(context: Context, rate: Int) {
        if (started) return
        started = true
        Thread {
            val paths = RubyVMPaths.getDefaultPaths(context)
            val vm = RubyInterpreter.create(".", paths.rubyBaseDir, paths.nativeLibsDir, object : LogListener {
                override fun onLogMessage(message: LogMessage) {
                    Log.i("psdk-engine", message.toString())
                    message.toString().substringAfter("message=", "").substringBefore(", source=").takeIf { "drawn" in it }
                        ?.let { status = it }
                }
            })
            vm.enableLogging()
            val code = "SCENE_FILE = ${'"'}${sceneFile(context).absolutePath}${'"'}\nRATE = $rate\n" +
                Engine::class.java.classLoader!!.getResource("engine.rb")!!.readText()
            vm.execute(code, CountDownLatch(1)) { status = "the script ended: $it" }
        }.apply { name = "psdk-engine"; start() }
    }
}

/** The app's one screen: its title, and the engine below it ([EngineScreen] in [engine]). */
@Composable
fun EngineHost(engine: @Composable () -> Unit) {
    Column(Modifier.padding(16.dp)) {
        Text("PSDK engine", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(bottom = 4.dp))
        engine()
    }
}

/** The engine's library loaded and its Ruby files unpacked, no interpreter yet: what a snapshot is taken on. */
@Composable
fun EngineReady() {
    LibraryConfig.libraryName = "rgss_runtime"
    val context = LocalContext.current
    // (a call into the library loads it: NativeSurface's first native method)
    val base = remember { RubyVMPaths.getDefaultPaths(context).rubyBaseDir + if (NativeSurface.isReuseSharedWindowEnabled()) " (shared window)" else "" }
    Text("Ruby at $base")
}

