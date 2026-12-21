package dev.example.psdk

import android.util.Log
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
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
import java.util.concurrent.CountDownLatch

/**
 * PSDK's engine drawing on the app's own SurfaceView: a Ruby VM (librgss_runtime.so, arm64) running [engine.rb] with
 * LiteRGSS, on OpenGL ES. [scene]: "quadrants" or "bounce". [rate]: frames a second, 0 for no limit.
 */
@Composable
fun EngineScreen(scene: String = "quadrants", rate: Int = 60) {
    var status by remember { mutableStateOf("starting Ruby…") }
    Column(Modifier.padding(16.dp)) {
        Text("PSDK engine", style = MaterialTheme.typography.titleLarge)
        Text("Ruby and LiteRGSS, the app's arm64 libraries, drawing \"$scene\"", style = MaterialTheme.typography.bodyMedium)
        AndroidView(modifier = Modifier.padding(top = 12.dp).fillMaxWidth().aspectRatio(720f / 400f), factory = { context ->
            LibraryConfig.libraryName = "rgss_runtime"
            NativeSurface.setReuseSharedWindow(true)
            LiteRgssSurfaceView(context).apply {
                onSurfaceReady = { _, _ ->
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
                        val code = "SCENE = ${'"'}$scene${'"'}\nRATE = $rate\n" +
                            EngineFiles::class.java.classLoader!!.getResource("engine.rb")!!.readText()
                        vm.execute(code, CountDownLatch(1)) { status = "the script ended: $it" }
                    }.apply { name = "psdk-engine"; start() }
                }
                onSurfaceLost = { NativeSurface.requestClose() }
            }
        })
        Text(status, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 8.dp))
    }
}

/** The engine's library loaded and its Ruby files unpacked, no interpreter yet: what a snapshot is taken on. */
@Composable
fun EngineReady() {
    LibraryConfig.libraryName = "rgss_runtime"
    val context = androidx.compose.ui.platform.LocalContext.current
    // (a call into the library loads it: NativeSurface's first native method)
    val base = remember { RubyVMPaths.getDefaultPaths(context).rubyBaseDir + if (NativeSurface.isReuseSharedWindowEnabled()) " (shared window)" else "" }
    Text("Ruby at $base")
}

private object EngineFiles
