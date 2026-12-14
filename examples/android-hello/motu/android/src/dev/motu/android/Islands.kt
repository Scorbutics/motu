package dev.motu.android

import androidx.compose.runtime.Composable
import androidx.compose.runtime.currentComposer
import androidx.compose.runtime.reflect.ComposableMethod
import androidx.compose.runtime.reflect.asComposableMethod
import kotlin.metadata.KmClassifier
import kotlin.metadata.KmType
import kotlin.metadata.declaresDefaultValue
import kotlin.metadata.isNullable
import kotlin.metadata.jvm.KotlinClassMetadata
import kotlin.metadata.jvm.annotations
import org.json.JSONObject

/**
 * Mount an island BY NAME, with no edit to the app: `dev.example.hello.CounterControlsKt.CounterControls`.
 *
 * Parameter names, types and defaults come from the Kotlin metadata of the file facade; the call goes
 * through Compose's own `ComposableMethod` (the mechanism @Preview uses), which passes `null` as
 * "use this parameter's default". Lambda parameters become proxies that report an output event.
 */
class IslandBinding(val target: String, private val method: ComposableMethod, val params: List<Param>) {

    class Param(val name: String, val type: KmType, val hasDefault: Boolean) {
        val classifier: String = (type.classifier as? KmClassifier.Class)?.name ?: type.classifier.toString()
        /** `kotlin/Function1` → 1; null for a value parameter. */
        val lambdaArity: Int? = Regex("^kotlin/Function(\\d+)$").find(classifier)?.groupValues?.get(1)?.toInt()
        /** `@Composable () -> Unit`: content a caller passes in — in a screen's root, a place an island fills. */
        val composable: Boolean = lambdaArity != null &&
            type.annotations.any { it.className == "androidx/compose/runtime/Composable" }
    }

    /** A root's places: its composable-lambda parameters, by name. */
    val places: List<String> get() = params.filter { it.composable }.map { it.name }

    /**
     * The arguments of a screen's ROOT: each place gets the content [place] returns for it (nothing when
     * no island fills it yet); every other parameter its own default. A root decides nothing, so a plain
     * lambda it declares (a back callback, say) is called into a no-op rather than reported.
     */
    fun rootArguments(place: (String) -> (@Composable () -> Unit)): Array<Any?> =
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
    fun arguments(seed: JSONObject, emit: (String, List<Any?>) -> Unit): Array<Any?> =
        params.map { p ->
            val arity = p.lambdaArity
            when {
                arity != null -> lambda(arity) { args -> emit(p.name, args) }
                seed.has(p.name) && !seed.isNull(p.name) -> decode(p, seed)
                p.hasDefault -> null // ComposableMethod: null = use the default
                p.type.isNullable -> null
                else -> throw Contradicted("$target: the seed has no value for required parameter '${p.name}' (${p.classifier})")
            }
        }.toTypedArray()

    @Composable
    fun Render(args: Array<Any?>) {
        method.invoke(currentComposer, null, *args)
    }

    private fun decode(p: Param, seed: JSONObject): Any? = when (p.classifier) {
        "kotlin/Int" -> seed.getInt(p.name)
        "kotlin/Long" -> seed.getLong(p.name)
        "kotlin/Double" -> seed.getDouble(p.name)
        "kotlin/Float" -> seed.getDouble(p.name).toFloat()
        "kotlin/Boolean" -> seed.getBoolean(p.name)
        "kotlin/String" -> seed.getString(p.name)
        else -> throw Contradicted("$target: parameter '${p.name}' has type ${p.classifier}, which the POC seed mapper cannot build yet")
    }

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
            val method = cls.declaredMethods
                .filter { it.name == fnName }
                .mapNotNull { it.asComposableMethod() }
                .firstOrNull { it.parameterCount == params.size }
                ?: throw Contradicted("$target is not a @Composable function with ${params.size} parameters")
            IslandBinding(target, method, params)
        }
    }
}
