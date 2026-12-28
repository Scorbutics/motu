package dev.motu.android

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Composer
import java.lang.reflect.Method
import androidx.compose.runtime.currentComposer
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.reflect.asComposableMethod
import kotlin.metadata.KmClassifier
import kotlin.metadata.KmType
import kotlin.metadata.declaresDefaultValue
import kotlin.metadata.isNullable
import kotlin.metadata.jvm.KotlinClassMetadata
import kotlin.metadata.jvm.annotations
import kotlin.metadata.jvm.signature
import org.json.JSONArray
import org.json.JSONObject

/**
 * The island `MotuProviders` is wrapping, by its target: for an app whose screens do not all live in one
 * theme (one look being replaced by another, a design system per feature), so each island gets its own.
 */
val LocalIslandTarget = staticCompositionLocalOf { "" }

/**
 * Mount an island BY NAME, with no edit to the app: `dev.example.hello.ExpenseListKt.ExpenseList`.
 *
 * Parameter names, types and defaults come from the Kotlin metadata of the file facade; the call sets
 * the function's own default mask for a `null` argument, so its compiled defaults apply. Lambda parameters become proxies that report an output event.
 */
class IslandBinding(override val target: String, private val method: Method, override val params: List<Param>) : Binding {

    class Param(val name: String, val type: KmType, val hasDefault: Boolean) {
        val classifier: String = (type.classifier as? KmClassifier.Class)?.name ?: type.classifier.toString()
        /** `kotlin/Function1` → 1; null for a value parameter. */
        val lambdaArity: Int? = Regex("^kotlin/Function(\\d+)$").find(classifier)?.groupValues?.get(1)?.toInt()
        /** `@Composable () -> Unit`: content a caller passes in — in a screen's root, a place an island fills. */
        val composable: Boolean = lambdaArity != null &&
            type.annotations.any { it.className == "androidx/compose/runtime/Composable" }
    }

    /** A root's places: its composable-lambda parameters, by name. */
    override val places: List<String> get() = params.filter { it.composable }.map { it.name }

    /**
     * The arguments of a screen's ROOT: each place gets the content [place] returns for it (nothing when
     * no island fills it yet); every other parameter its own default. A root decides nothing, so a plain
     * lambda it declares (a back callback, say) is called into a no-op rather than reported.
     */
    override fun rootArguments(place: (String) -> (@Composable () -> Unit)): Array<Any?> =
        params.map { p ->
            when {
                p.composable -> place(p.name)
                p.lambdaArity != null -> lambda(p.lambdaArity) { }
                p.hasDefault -> null
                p.type.isNullable -> null
                else -> throw Contradicted("$target: a screen root's parameter '${p.name}' (${p.classifier}) has no default, and a root takes only its places")
            }
        }.toTypedArray()

    val outputs: List<String> get() = params.filter { it.lambdaArity != null }.map { it.name }

    /** Build the argument array from a seed; [emit] receives (output name, arguments) when the island calls a lambda. */
    override fun arguments(seed: JSONObject, slot: String, emit: (String, List<Any?>) -> Unit): Array<Any?> =
        params.map { p ->
            val arity = p.lambdaArity
            when {
                arity != null -> lambda(arity) { args -> emit(p.name, args) }
                seed.has(p.name) && !seed.isNull(p.name) -> decode(p, seed)
                p.hasDefault -> null // null = the function's own default (see call)
                p.type.isNullable -> null
                else -> throw Contradicted("$target: the seed has no value for required parameter '${p.name}' (${p.classifier})")
            }
        }.toTypedArray()

    @Composable
    override fun Render(args: Array<Any?>) {
        call(currentComposer, args)
    }

    /*
     * The call the Compose compiler laid out: (params…, Composer, changed ints, default masks). A null
     * argument sets its bit in the default mask, so the FUNCTION computes the default — its own compiled
     * code, never a value guessed here. (Compose's ComposableMethod does the same but also passes the
     * null as the value, which a primitive slot — `step: Int = 1` — refuses.)
     */
    private val changedCount = if (params.isEmpty()) 1 else (params.size + 9) / 10
    private val defaultsCount = method.parameterCount - params.size - 1 - changedCount
    private val types = method.parameterTypes

    private fun call(composer: Composer, args: Array<Any?>) {
        val all = arrayOfNulls<Any?>(method.parameterCount)
        val masks = IntArray(defaultsCount)
        for (i in params.indices) {
            val a = args[i]
            if (a == null && params[i].hasDefault && defaultsCount > 0) masks[i / 31] = masks[i / 31] or (1 shl (i % 31))
            // A value class (`Dp`) is its own value where the compiled function takes that.
            all[i] = if (a == null) zero(types[i]) else Values.unboxTo(types[i], a)
        }
        all[params.size] = composer
        for (c in 0 until changedCount) all[params.size + 1 + c] = 0
        for (d in 0 until defaultsCount) all[params.size + 1 + changedCount + d] = masks[d]
        method.invoke(null, *all)
    }

    private fun zero(t: Class<*>): Any? = when (t) {
        java.lang.Integer.TYPE -> 0
        java.lang.Long.TYPE -> 0L
        java.lang.Double.TYPE -> 0.0
        java.lang.Float.TYPE -> 0f
        java.lang.Boolean.TYPE -> false
        java.lang.Short.TYPE -> 0.toShort()
        java.lang.Byte.TYPE -> 0.toByte()
        java.lang.Character.TYPE -> 0.toChar()
        else -> null
    }

    /** A seed value as the Kotlin type the parameter declares (see [Values]). */
    private fun decode(p: Param, seed: JSONObject): Any? = Values.decode(target, p.name, p.type, seed.get(p.name))

    private fun lambda(arity: Int, call: (List<Any?>) -> Unit): Any {
        val f0: () -> Unit = { call(emptyList()) }
        val f1: (Any?) -> Unit = { a -> call(listOf(a)) }
        val f2: (Any?, Any?) -> Unit = { a, b -> call(listOf(a, b)) }
        val f3: (Any?, Any?, Any?) -> Unit = { a, b, c -> call(listOf(a, b, c)) }
        return when (arity) {
            0 -> f0
            1 -> f1
            2 -> f2
            3 -> f3
            else -> throw Contradicted("$target: lambdas with $arity parameters are not supported yet")
        }
    }

    companion object {
        private val cache = HashMap<String, IslandBinding>()

        fun resolve(target: String): IslandBinding = cache.getOrPut(target) {
            val dot = target.lastIndexOf('.')
            if (dot < 0) throw Contradicted("target '$target' is not <class>.<function>")
            val className = target.substring(0, dot)
            val fnName = target.substring(dot + 1)
            val cls = try { Class.forName(className) } catch (e: ClassNotFoundException) {
                throw Contradicted("no class $className (is the island in the app module?)")
            }
            val meta = cls.getAnnotation(Metadata::class.java)
                ?: throw Contradicted("$className carries no Kotlin metadata")
            val facade = KotlinClassMetadata.readLenient(meta) as? KotlinClassMetadata.FileFacade
                ?: throw Contradicted("$className is not a Kotlin file facade")
            val fns = facade.kmPackage.functions.filter { it.name == fnName }
            if (fns.size != 1) throw Contradicted("$className has ${fns.size} functions named $fnName (need exactly one)")
            val params = fns[0].valueParameters.map { Param(it.name, it.type, it.declaresDefaultValue) }
            // The COMPILED name: a parameter of a value class (`padding: Dp`) has the compiler add a hash to it.
            val compiled = fns[0].signature?.name ?: fnName
            val method = cls.declaredMethods
                .filter { it.name == compiled }
                .firstOrNull { it.asComposableMethod()?.parameterCount == params.size }
                ?: throw Contradicted("$target is not a @Composable function with ${params.size} parameters")
            IslandBinding(target, method, params)
        }
    }
}
