package dev.motu.android

import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.os.SystemClock
import android.util.SparseIntArray
import org.json.JSONObject

/**
 * NRP `bench`: what one kind of call costs on the platform the renderer runs on (a desktop JVM under
 * Robolectric, CheerpJ under Robolectric, a device). Each case runs until it has taken ~[budgetMs],
 * after one warm-up run of the same size, and reports nanoseconds per operation.
 *
 * The cases separate the layers a request goes through:
 *   java.*       plain Java/Kotlin: the VM's own speed
 *   framework.*  an android.* method with no shadow: under Robolectric, every call is intercepted
 *   shadowed.*   an android.* method Robolectric replaces with a shadow
 *   native.*     a graphics native (Robolectric NATIVE mode: its native runtime)
 */
object Bench {
    @Volatile private var sink = 0L

    private class Case(val name: String, val body: (Int) -> Unit)

    private val cases = listOf(
        Case("java.loop") { n ->
            var x = 0L
            for (i in 0 until n) x = x * 31 + i
            sink += x
        },
        Case("java.alloc") { n ->
            var s = 0
            for (i in 0 until n) s += IntArray(4).also { it[0] = i }[0]
            sink += s
        },
        Case("java.hashmap") { n ->
            val m = HashMap<Int, Int>()
            for (i in 0 until n) m[i and 1023] = i
            sink += m.size
        },
        Case("java.interface") { n ->
            val fs = arrayOf<(Int) -> Int>({ it + 1 }, { it * 2 }, { it - 3 })
            var s = 0
            for (i in 0 until n) s += fs[i % 3](i)
            sink += s
        },
        Case("framework.rect") { n ->
            val r = Rect()
            var s = 0
            for (i in 0 until n) { r.set(0, 0, i, i); s += r.width() }
            sink += s
        },
        Case("framework.sparseIntArray") { n ->
            val a = SparseIntArray()
            for (i in 0 until n) a.put(i and 255, i)
            sink += a.size()
        },
        Case("shadowed.uptimeMillis") { n ->
            var s = 0L
            for (i in 0 until n) s += SystemClock.uptimeMillis()
            sink += s
        },
        Case("native.matrixPreTranslate") { n ->
            val m = Matrix()
            for (i in 0 until n) m.preTranslate(1f, 1f)
            sink += m.isIdentity.hashCode()
        },
        Case("native.paintFlags") { n ->
            val p = Paint()
            var s = 0
            for (i in 0 until n) s += p.flags
            sink += s
        },
    )

    fun run(budgetMs: Long, only: String?): JSONObject {
        val out = JSONObject()
        for (c in cases) {
            if (only != null && !c.name.startsWith(only)) continue
            var n = 1
            var took: Long
            while (true) {
                c.body(n) // warm-up at this size
                val t = System.nanoTime()
                c.body(n)
                took = System.nanoTime() - t
                if (took >= budgetMs * 1_000_000 || n >= 1 shl 26) break
                n = if (took < 1_000_000) n * 8 else (n * (budgetMs * 1_000_000.0 / took) * 1.1).toInt().coerceAtLeast(n + 1)
            }
            out.put(c.name, JSONObject().put("nsPerOp", took.toDouble() / n).put("ops", n))
        }
        return out
    }
}
