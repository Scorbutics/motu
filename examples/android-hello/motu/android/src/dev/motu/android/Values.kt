package dev.motu.android

import kotlin.metadata.KmClass
import kotlin.metadata.KmClassifier
import kotlin.metadata.KmType
import kotlin.metadata.declaresDefaultValue
import kotlin.metadata.isNullable
import kotlin.metadata.isSecondary
import kotlin.metadata.jvm.KotlinClassMetadata
import org.json.JSONArray
import org.json.JSONObject

/**
 * JSON ⇄ the Kotlin values an island's parameters declare, read from Kotlin metadata — never from a
 * second description of the app's types.
 *
 * Scalars, `List`, enums (by name), nullable types, and CLASSES built by their primary constructor:
 * a data class `Expense(val id: String, val cents: Long, …)` is the JSON object `{id, cents, …}`, its
 * fields named as the constructor names them. A field the JSON leaves out takes the constructor's own
 * default (the compiled `$default` constructor computes it, as for a composable's defaults); a field
 * without one is a contradiction, named.
 */
object Values {

    fun decode(where: String, name: String, type: KmType, v: Any?): Any? {
        if (v == null || v == JSONObject.NULL) {
            if (type.isNullable) return null
            throw Contradicted("$where: '$name' cannot be null")
        }
        val classifier = (type.classifier as? KmClassifier.Class)?.name ?: type.classifier.toString()
        fun num() = (v as? Number) ?: throw Contradicted("$where: '$name' wants $classifier, the seed has $v")
        return when (classifier) {
            "kotlin/Int" -> num().toInt()
            "kotlin/Long" -> num().toLong()
            "kotlin/Double" -> num().toDouble()
            "kotlin/Float" -> num().toFloat()
            "kotlin/Boolean" -> v as? Boolean ?: throw Contradicted("$where: '$name' wants a Boolean, the seed has $v")
            "kotlin/String" -> v as? String ?: throw Contradicted("$where: '$name' wants a String, the seed has $v")
            "kotlin/collections/List", "kotlin/collections/Set" -> {
                val arr = v as? JSONArray ?: throw Contradicted("$where: '$name' wants a list, the seed has $v")
                val item = type.arguments.singleOrNull()?.type
                    ?: throw Contradicted("$where: '$name' is a list of an unknown type")
                val list = List(arr.length()) { i -> decode(where, "$name[$i]", item, arr.get(i)) }
                if (classifier == "kotlin/collections/Set") list.toSet() else list
            }
            else -> {
                val cls = classOf(where, name, classifier)
                if (cls.isEnum) {
                    val s = v as? String ?: throw Contradicted("$where: '$name' wants a ${cls.simpleName} name, the seed has $v")
                    cls.enumConstants.firstOrNull { (it as Enum<*>).name == s }
                        ?: throw Contradicted("$where: '$name' — ${cls.simpleName} has no $s (it has ${cls.enumConstants.joinToString { (it as Enum<*>).name }})")
                } else {
                    val obj = v as? JSONObject ?: throw Contradicted("$where: '$name' wants a ${cls.simpleName} object, the seed has $v")
                    construct(where, name, cls, obj)
                }
            }
        }
    }

    /** A value as JSON, or null when it is not a value (a lambda, a state holder, a context). */
    fun encode(v: Any?): Any? = when (v) {
        null -> JSONObject.NULL
        is String, is Boolean, is Int, is Long, is Double, is Float -> v
        is Enum<*> -> v.name
        is Collection<*> -> v.map { encode(it) ?: return null }.let { JSONArray(it) }
        is Function<*> -> null
        else -> shape(v.javaClass)?.let { s ->
            val o = JSONObject()
            for (p in s.params) {
                val f = try { v.javaClass.getDeclaredField(p).apply { isAccessible = true } } catch (e: NoSuchFieldException) { return null }
                o.put(p, encode(f.get(v)) ?: return null)
            }
            o
        }
    }

    private class Shape(val params: List<String>, val types: List<KmType>, val defaults: List<Boolean>, val ctor: java.lang.reflect.Constructor<*>, val withDefaults: java.lang.reflect.Constructor<*>?)

    private val shapes = HashMap<Class<*>, Shape?>()

    private fun classOf(where: String, name: String, classifier: String): Class<*> =
        try { Class.forName(classifier.replace('/', '.')) } catch (e: ClassNotFoundException) {
            // Nested classes are `Outer.Inner` in metadata and `Outer$Inner` on the JVM.
            var jvm = classifier.replace('/', '.')
            var found: Class<*>? = null
            while (found == null && jvm.contains('.')) {
                val i = jvm.lastIndexOf('.')
                jvm = jvm.substring(0, i) + '$' + jvm.substring(i + 1)
                found = try { Class.forName(jvm) } catch (e: ClassNotFoundException) { null }
            }
            found ?: throw Contradicted("$where: '$name' has type $classifier, and no class of that name is on the app's classpath")
        }

    /** A class's primary constructor as Kotlin declares it: names, types, which have defaults. */
    private fun shape(cls: Class<*>): Shape? = shapes.getOrPut(cls) {
        val meta = cls.getAnnotation(Metadata::class.java) ?: return@getOrPut null
        val km: KmClass = (KotlinClassMetadata.readLenient(meta) as? KotlinClassMetadata.Class)?.kmClass ?: return@getOrPut null
        val primary = km.constructors.firstOrNull { !it.isSecondary } ?: return@getOrPut null
        val ps = primary.valueParameters
        val n = ps.size
        val ctor = cls.declaredConstructors.firstOrNull { it.parameterCount == n && !it.isSynthetic } ?: return@getOrPut null
        val masks = (n + 31) / 32
        val withDefaults = cls.declaredConstructors.firstOrNull { it.isSynthetic && it.parameterCount == n + masks + 1 }
        ctor.isAccessible = true
        withDefaults?.isAccessible = true
        Shape(ps.map { it.name }, ps.map { it.type }, ps.map { it.declaresDefaultValue }, ctor, withDefaults)
    }

    private fun construct(where: String, name: String, cls: Class<*>, obj: JSONObject): Any {
        val s = shape(cls) ?: throw Contradicted("$where: '$name' wants a ${cls.simpleName}, which is not a Kotlin class built by its constructor")
        val unknown = obj.keys().asSequence().filter { it !in s.params }.toList()
        if (unknown.isNotEmpty()) throw Contradicted("$where: '$name' — ${cls.simpleName} has no ${unknown.joinToString()} (its fields: ${s.params.joinToString()})")
        val args = arrayOfNulls<Any?>(s.params.size)
        val mask = IntArray((s.params.size + 31) / 32)
        var defaulted = false
        s.params.forEachIndexed { i, p ->
            when {
                obj.has(p) -> args[i] = decode(where, "$name.$p", s.types[i], obj.get(p))
                s.defaults[i] && s.withDefaults != null -> { mask[i / 32] = mask[i / 32] or (1 shl (i % 32)); defaulted = true; args[i] = zero(s.ctor.parameterTypes[i]) }
                s.types[i].isNullable -> args[i] = null
                else -> throw Contradicted("$where: '$name' — ${cls.simpleName} needs '$p', the seed leaves it out")
            }
        }
        return if (defaulted) s.withDefaults!!.newInstance(*args, *mask.toTypedArray(), null)
        else s.ctor.newInstance(*args)
    }

    fun zero(t: Class<*>): Any? = when (t) {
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
}
