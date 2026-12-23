package dev.motu.android

import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import kotlin.metadata.KmType
import kotlin.metadata.jvm.KotlinClassMetadata
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

// The shapes a shared Kotlin (Multiplatform) module describes its state with.
data class VTag(val id: String, val color: VColor = VColor.SAND)
enum class VColor { SAND, MINT }
sealed class VFilter {
    data object All : VFilter()
    object Hidden : VFilter()
    data class ByTag(val tag: VTag, val exact: Boolean = true) : VFilter()
    sealed interface Dated
    data class Since(val day: LocalDate) : VFilter(), Dated
}
sealed interface VOuter { sealed interface Inner : VOuter { data object Deep : Inner }; data object Flat : VOuter }
@JvmInline value class VId(val raw: String)
data class VAll(
    val filter: VFilter, val outer: VOuter, val id: VId, val nullableId: VId?, val gap: Dp, val byId: Map<String, VTag>,
    val photos: List<Any>, val day: LocalDate, val others: List<VId>,
)
/** Text only: its toString is not what its parse reads. */
data class VVersion(val major: Int) { companion object { fun parse(s: String) = VVersion(s.removePrefix("v").toInt()) } }

@Suppress("UNUSED_PARAMETER")
@Composable fun VPadded(gap: Dp, id: VId, filter: VFilter, more: Dp = 4.dp, onFilter: (VFilter) -> Unit) {}

@RunWith(RobolectricTestRunner::class)
class ValuesTest {
    /** The declared type of a constructor parameter of [VAll]. */
    private fun type(field: String): KmType =
        (KotlinClassMetadata.readLenient(VAll::class.java.getAnnotation(Metadata::class.java)!!) as KotlinClassMetadata.Class)
            .kmClass.constructors.first().valueParameters.first { it.name == field }.type

    private fun decode(field: String, v: Any?) = Values.decode("test", field, type(field), v)
    private fun refused(field: String, v: Any?): String =
        assertThrows(Contradicted::class.java) { decode(field, v) }.message!!

    @Test fun `a sealed type's object is its name, its class the fields beside $type`() {
        assertSame(VFilter.All, decode("filter", "All"))
        assertSame(VFilter.Hidden, decode("filter", "Hidden"))
        assertEquals(VFilter.ByTag(VTag("t")), decode("filter", JSONObject("""{"${'$'}type":"ByTag","tag":{"id":"t"}}""")))
        assertEquals("All", Values.encode(VFilter.All))
        assertEquals("ByTag", (Values.encode(VFilter.ByTag(VTag("t"))) as JSONObject).getString("\$type"))
    }

    @Test fun `what an island reports is what a seed may give back`() {
        for (f in listOf(VFilter.All, VFilter.Hidden, VFilter.ByTag(VTag("t", VColor.MINT), false), VFilter.Since(LocalDate.of(2026, 5, 4))))
            assertEquals(f, decode("filter", Values.encode(f)))
    }

    @Test fun `cases of a sealed type inside a sealed type`() {
        assertSame(VOuter.Inner.Deep, decode("outer", "Deep"))
        assertSame(VOuter.Flat, decode("outer", "Flat"))
    }

    @Test fun `a case it does not have is refused, and the ones it has are named`() {
        assertTrue(refused("filter", "Everything"), refused("filter", "Everything").contains("All, Hidden, ByTag, Since") || refused("filter", "Everything").contains("ByTag"))
        assertTrue(refused("filter", JSONObject("""{"tag":{"id":"t"}}""")).contains("\$type"))
        assertTrue(refused("filter", "ByTag").contains("needs 'tag'"))
        assertTrue(refused("filter", 3).contains("the seed has 3"))
    }

    @Test fun `a value class is the value it wraps`() {
        assertEquals(VId("a"), decode("id", "a"))
        assertEquals(VId("a"), decode("nullableId", "a"))
        assertEquals(12.dp, decode("gap", 12))
        assertEquals(listOf(VId("a"), VId("b")), decode("others", JSONArray(listOf("a", "b"))))
        assertEquals("a", Values.encode(VId("a")))
    }

    @Test fun `maps, dates and Any`() {
        assertEquals(mapOf("x" to VTag("t")), decode("byId", JSONObject("""{"x":{"id":"t"}}""")))
        assertEquals(LocalDate.of(2026, 5, 4), decode("day", "2026-05-04"))
        assertTrue(refused("day", "soon").contains("does not read soon"))
        assertEquals(listOf("u", 1, mapOf("k" to true)), decode("photos", JSONArray("""["u",1,{"k":true}]""")))
    }

    @Test fun `a class holding all of them, there and back`() {
        val all = VAll(VFilter.All, VOuter.Flat, VId("a"), null, 8.dp, mapOf("x" to VTag("t")), listOf("p"), LocalDate.of(2026, 1, 2), listOf(VId("o")))
        val km = (KotlinClassMetadata.readLenient(Holder::class.java.getAnnotation(Metadata::class.java)!!) as KotlinClassMetadata.Class).kmClass
        assertEquals(all, Values.decode("test", "all", km.constructors.first().valueParameters[0].type, Values.encode(all)))
    }
    class Holder(val all: VAll)

    @Test fun `an app's own parse does not decide how a class is reported`() {
        assertEquals("""{"major":2}""", Values.encode(VVersion(2)).toString())
    }

    @Test fun `an island whose compiled name the compiler changed for a value class`() {
        val island = IslandBinding.resolve("dev.motu.android.ValuesTestKt.VPadded")
        val args = island.arguments(JSONObject("""{"gap":8,"id":"a","filter":"All"}"""), "slot") { _, _ -> }
        assertEquals(listOf(8.dp, VId("a"), VFilter.All, null), args.toList().take(4))
        assertEquals(listOf("onFilter"), island.outputs)
    }
}
