package dev.motu.android

import kotlin.metadata.KmClass
import kotlin.metadata.KmClassifier
import kotlin.metadata.KmType
import kotlin.metadata.declaresDefaultValue
import kotlin.metadata.isNullable
import kotlin.metadata.Modality
import kotlin.metadata.isSecondary
import kotlin.metadata.isValue
import kotlin.metadata.jvm.KotlinClassMetadata
import kotlin.metadata.modality
import org.json.JSONArray
import org.json.JSONObject

/**
 * JSON ⇄ the Kotlin values an island's parameters declare, read from Kotlin metadata — never from a
 * second description of the app's types.
 *
 * Scalars, `List`, `Set`, `Map` with String keys, enums (by name), nullable types, and CLASSES built by their primary constructor:
 * a data class `Expense(val id: String, val cents: Long, …)` is the JSON object `{id, cents, …}`, its
 * fields named as the constructor names them. A field the JSON leaves out takes the constructor's own
 * default (the compiled `$default` constructor computes it, as for a composable's defaults); a field
 * without one is a contradiction, named.
 *
 * The shapes a shared Kotlin (Multiplatform) module describes its state with:
 *  - a SEALED type is one of its cases, by the case's simple name: an `object` is that name alone
 *    (`"All"`, as an enum's entry is), a class is its fields beside `$type` (`{"$type": "ByTag", "tag": …}`);
 *  - an `object` is its name;
 *  - a VALUE class is the value it wraps: `Dp` is a number, `UserId(val raw: String)` a string;
 *  - a type its own `parse` reads from text (kotlinx.datetime's and java.time's dates, `Instant`,
 *    `Uuid`) is that text;
 *  - `Any` is whatever the JSON holds.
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
            "kotlin/collections/Map" -> {
                val obj = v as? JSONObject ?: throw Contradicted("$where: '$name' wants a map, the seed has $v")
                val key = (type.arguments.getOrNull(0)?.type?.classifier as? KmClassifier.Class)?.name
                if (key != "kotlin/String") throw Contradicted("$where: '$name' is a map keyed by $key: only String keys can be seeded")
                val item = type.arguments.getOrNull(1)?.type
                    ?: throw Contradicted("$where: '$name' is a map of an unknown type")
                obj.keys().asSequence().associateWith { k -> decode(where, "$name.$k", item, obj.get(k)) }
            }
            "kotlin/Any" -> plain(v)
            else -> {
                val cls = classOf(where, name, classifier)
                val km = kmClass(cls)
                if (km != null && km.modality == Modality.SEALED) case(where, name, cls, km, v)
                else if (instance(cls) != null) {
                    if (v != cls.simpleName) throw Contradicted("$where: '$name' wants the object ${cls.simpleName}, by its name; the seed has $v")
                    instance(cls)
                } else if (km != null && km.isValue) wrap(where, name, cls, km, v)
                else if (cls.isEnum) {
                    val s = v as? String ?: throw Contradicted("$where: '$name' wants a ${cls.simpleName} name, the seed has $v")
                    cls.enumConstants.firstOrNull { (it as Enum<*>).name == s }
                        ?: throw Contradicted("$where: '$name' — ${cls.simpleName} has no $s (it has ${cls.enumConstants.joinToString { (it as Enum<*>).name }})")
                } else if (v is String && shape(cls) == null || v is String && parser(cls) != null) {
                    val parse = parser(cls) ?: throw Contradicted("$where: '$name' wants a ${cls.simpleName}, which nothing here reads from text; the seed has $v")
                    try { parse(v) } catch (e: java.lang.reflect.InvocationTargetException) {
                        throw Contradicted("$where: '$name' — ${cls.simpleName} does not read $v (${e.targetException.message})")
                    }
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
        is Map<*, *> -> JSONObject().also { o -> v.forEach { (k, x) -> o.put(k as? String ?: return null, encode(x) ?: return null) } }
        is Function<*> -> null
        else -> if (instance(v.javaClass) != null) v.javaClass.simpleName
        else if (kmClass(v.javaClass)?.isValue == true) unwrap(v)?.let { encode(it) }
        // A date is its text — only when its own `parse` gives it back (an app's `parse` may read another form).
        else if (readsBack(v)) v.toString()
        else shape(v.javaClass)?.let { s ->
            val o = JSONObject()
            if (isCase(v.javaClass)) o.put(CASE, v.javaClass.simpleName)
            for (p in s.params) {
                val f = try { v.javaClass.getDeclaredField(p).apply { isAccessible = true } } catch (e: NoSuchFieldException) { return null }
                o.put(p, encode(f.get(v)) ?: return null)
            }
            o
        }
    }

    /** The key naming which case of a sealed type an object is. */
    private const val CASE = "\$type"

    /** JSON as plain Kotlin values, for a parameter declared `Any`. */
    private fun plain(v: Any?): Any? = when (v) {
        JSONObject.NULL -> null
        is JSONArray -> List(v.length()) { plain(v.get(it)) }
        is JSONObject -> v.keys().asSequence().associateWith { plain(v.get(it)) }
        else -> v
    }

    private val kmClasses = HashMap<Class<*>, KmClass?>()

    private fun kmClass(cls: Class<*>): KmClass? = kmClasses.getOrPut(cls) {
        cls.getAnnotation(Metadata::class.java)?.let { (KotlinClassMetadata.readLenient(it) as? KotlinClassMetadata.Class)?.kmClass }
    }

    /** The one instance of a Kotlin `object` (a companion's is a field of its class, not of its own). */
    private fun instance(cls: Class<*>): Any? = kmClass(cls)?.let {
        try { cls.getDeclaredField("INSTANCE") } catch (e: NoSuchFieldException) { null }
            ?.takeIf { f -> java.lang.reflect.Modifier.isStatic(f.modifiers) && f.type == cls }
            ?.apply { isAccessible = true }?.get(null)
    }

    /** Is [cls] a case of a sealed type — somewhere above it, a sealed class or interface? */
    private fun isCase(cls: Class<*>): Boolean = generateSequence(listOf(cls)) { up ->
        up.flatMap { c -> listOfNotNull(c.superclass) + c.interfaces }.takeIf { it.isNotEmpty() }
    }.drop(1).flatten().any { kmClass(it)?.modality == Modality.SEALED }

    /** Every case of a sealed type, those of a sealed type among them included. */
    private fun cases(where: String, name: String, km: KmClass): List<Class<*>> = km.sealedSubclasses.flatMap { sub ->
        val c = classOf(where, name, sub)
        kmClass(c)?.takeIf { it.modality == Modality.SEALED }?.let { cases(where, name, it) } ?: listOf(c)
    }

    private fun case(where: String, name: String, cls: Class<*>, km: KmClass, v: Any): Any {
        val all = cases(where, name, km).distinct()
        val asked = v as? String ?: (v as? JSONObject)?.opt(CASE) as? String
        fun known() = all.joinToString { it.simpleName }
        if (asked == null) throw Contradicted("$where: '$name' wants a ${cls.simpleName}: one of ${known()}, by name or as an object whose $CASE is that name; the seed has $v")
        val found = all.filter { it.simpleName == asked }
        if (found.isEmpty()) throw Contradicted("$where: '$name' — ${cls.simpleName} has no case $asked (it has ${known()})")
        if (found.size > 1) throw Contradicted("$where: '$name' — ${cls.simpleName} has ${found.size} cases named $asked")
        val one = found[0]
        instance(one)?.let { return it }
        if (one.isEnum) throw Contradicted("$where: '$name' — $asked is an enum among ${cls.simpleName}'s cases, which cannot be seeded")
        val fields = (v as? JSONObject)?.let { o -> JSONObject().also { n -> o.keys().forEach { k -> if (k != CASE) n.put(k, o.get(k)) } } } ?: JSONObject()
        return construct(where, name, one, fields)
    }

    /** A value class around what [v] decodes to, boxed as the compiler boxes it (its constructor is private). */
    private fun wrap(where: String, name: String, cls: Class<*>, km: KmClass, v: Any): Any? {
        val inner = km.constructors.firstOrNull { !it.isSecondary }?.valueParameters?.singleOrNull()
            ?: throw Contradicted("$where: '$name' wants a ${cls.simpleName}, a value class with no constructor to call")
        val raw = decode(where, name, inner.type, v)
        val box = cls.declaredMethods.first { it.name == "box-impl" }
        // A value class around another is compiled to the innermost value.
        return box.apply { isAccessible = true }.invoke(null, unboxTo(box.parameterTypes[0], raw))
    }

    /** What a value class's instance holds. */
    private fun unwrap(v: Any): Any? =
        v.javaClass.declaredMethods.firstOrNull { it.name == "unbox-impl" }?.apply { isAccessible = true }?.invoke(v)

    /** [v] as a compiled parameter of type [t] takes it: a value class's own value where [t] is that. */
    fun unboxTo(t: Class<*>, v: Any?): Any? {
        var x = v
        while (x != null && !t.isInstance(x) && kmClass(x.javaClass)?.isValue == true) x = unwrap(x)
        return x
    }

    private val parsers = HashMap<Class<*>, ((String) -> Any?)?>()

    /**
     * How a type reads itself from text: a static `parse(CharSequence)` returning the type (java.time), or
     * its companion's `parse(String | CharSequence, …defaults)` (kotlinx.datetime, kotlin.time, kotlin.uuid).
     */
    private fun parser(cls: Class<*>): ((String) -> Any?)? = parsers.getOrPut(cls) {
        fun text(t: Class<*>) = t == String::class.java || t == CharSequence::class.java
        cls.declaredMethods.firstOrNull { it.name == "parse" && it.returnType == cls && it.parameterCount == 1 && text(it.parameterTypes[0]) &&
            java.lang.reflect.Modifier.isStatic(it.modifiers) }?.let { m -> return@getOrPut { s: String -> m.apply { isAccessible = true }.invoke(null, s) } }
        val companion = try { cls.getDeclaredField("Companion").apply { isAccessible = true }.get(null) } catch (e: NoSuchFieldException) { null } ?: return@getOrPut null
        val ms = companion.javaClass.declaredMethods.filter { it.returnType == cls }
        ms.firstOrNull { it.name == "parse" && it.parameterCount == 1 && text(it.parameterTypes[0]) }
            ?.let { m -> return@getOrPut { s: String -> m.apply { isAccessible = true }.invoke(companion, s) } }
        // parse(input, format = …): the compiled default, asked for by its mask.
        ms.firstOrNull { it.name == "parse\$default" && it.parameterCount >= 5 && text(it.parameterTypes[1]) }?.let { m ->
            val rest = m.parameterTypes.drop(2).dropLast(2)
            return@getOrPut { s: String ->
                val mask = (0 until rest.size).fold(0) { a, i -> a or (1 shl (i + 1)) }
                m.apply { isAccessible = true }.invoke(null, companion, s, *rest.map { zero(it) }.toTypedArray(), mask, null)
            }
        }
        null
    }

    private fun readsBack(v: Any): Boolean =
        parser(v.javaClass)?.let { parse -> try { parse(v.toString()) == v } catch (e: Exception) { false } } ?: false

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
        val km = kmClass(cls) ?: return@getOrPut null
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
                obj.has(p) -> args[i] = unboxTo(s.ctor.parameterTypes[i], decode(where, "$name.$p", s.types[i], obj.get(p)))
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
