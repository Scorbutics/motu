package dev.motu.android

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.AttributeSet
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import org.json.JSONArray
import org.json.JSONObject
import java.lang.reflect.Method
import java.lang.reflect.Modifier as JModifier
import java.lang.reflect.ParameterizedType
import java.lang.reflect.Proxy
import java.lang.reflect.Type

/**
 * What a slot renders: the app's own UI, named by the island's `target`. A Compose function
 * ([IslandBinding]), or a View or a Fragment of an app with no Compose in it ([ViewIsland]).
 */
interface Binding {
    val target: String
    /** A Compose function's parameters; a View or a Fragment declares its inputs as setters instead. */
    val params: List<IslandBinding.Param> get() = emptyList()
    /** A root's places: a Compose root's composable-lambda parameters, a layout's empty containers. */
    val places: List<String> get() = emptyList()

    /** A ROOT's arguments: each place's content from [place] (see [IslandBinding.rootArguments]). */
    fun rootArguments(place: (String) -> (@Composable () -> Unit)): Array<Any?> =
        throw Contradicted("$target is not a screen root")

    /** The arguments [Render] takes for [seed] in slot [slot]; [emit] receives an output's name and arguments. */
    fun arguments(seed: JSONObject, slot: String = "", emit: (String, List<Any?>) -> Unit): Array<Any?>

    @Composable
    fun Render(args: Array<Any?>)

    companion object {
        /** A class name is a View or a Fragment of the app; `pkg.FileKt.Function` is a Compose function. */
        fun resolve(target: String): Binding = ViewIsland.resolveOrNull(target) ?: IslandBinding.resolve(target)

        /** A screen's root: `pkg:layout/name` is one of the app's XML layouts; else a Compose function. */
        fun resolveRoot(target: String): Binding = LayoutRoot.resolveOrNull(target) ?: IslandBinding.resolve(target)
    }
}

/**
 * A VIEWS island: one of the app's own Views (a custom gauge) or Fragments (a screen's part), mounted by
 * its class name with no edit to the app. What it takes and what it says are the class's own API, read
 * by reflection — never declared again here:
 *
 *  - INPUTS are its public setters (`setAngle(float)` is `angle`) declared by the app's classes, not the
 *    framework's; a setter with several parameters takes them as an array, or an object by parameter
 *    name. A Fragment's are also its static factory's parameters (`newInstance(int expected)` is
 *    `expected`): the arguments the app itself builds it with, by name (javac `-parameters`, which
 *    motu.gradle turns on).
 *  - OUTPUTS are the methods of the listener interfaces it accepts (`setOnCheckInListener` takes an
 *    `OnCheckInListener`: its `onCheckIn()` is the output `onCheckIn`), answered by a proxy that reports
 *    each call, as a Compose island's lambda is.
 *
 * It renders inside the slot's Compose frame through `AndroidView`, with the app's theme (its manifest's).
 * A Fragment is added to a container by a fragment manager of the renderer's own ([FragmentHost]), as its
 * Activity would add it; its view is the app's layout, inflated as the app inflates it.
 */
class ViewIsland private constructor(override val target: String, private val cls: Class<*>, private val fragment: Boolean) : Binding {

    private class Input(val name: String, val method: Method)
    private class Output(val setter: Method, val iface: Class<*>)

    /** Setters declared by the app's own classes (not the framework's), by input name. */
    private val inputs: Map<String, Input> = run {
        val out = LinkedHashMap<String, Input>()
        var c: Class<*>? = cls
        while (c != null && !framework(c)) {
            for (m in c.declaredMethods) {
                if (!JModifier.isPublic(m.modifiers) || JModifier.isStatic(m.modifiers)) continue
                if (!m.name.startsWith("set") || m.name.length < 4 || m.parameterCount == 0) continue
                if (m.parameterCount == 1 && m.parameterTypes[0].isInterface && !isValueInterface(m.parameterTypes[0])) continue
                val name = m.name.substring(3).replaceFirstChar { it.lowercase() }
                out.putIfAbsent(name, Input(name, m))
            }
            c = c.superclass
        }
        out
    }

    /** Listener setters: one interface parameter, declared by the app (`setOnCheckInListener`). */
    private val listeners: List<Output> = run {
        val out = ArrayList<Output>()
        var c: Class<*>? = cls
        while (c != null && !framework(c)) {
            for (m in c.declaredMethods) {
                if (!JModifier.isPublic(m.modifiers) || JModifier.isStatic(m.modifiers) || m.parameterCount != 1) continue
                val t = m.parameterTypes[0]
                if (m.name.startsWith("set") && t.isInterface && !isValueInterface(t)) out += Output(m, t)
            }
            c = c.superclass
        }
        out
    }

    /** A Fragment's static factory (`newInstance(...)`): the arguments the app builds it with. */
    private val factory: Method? = if (!fragment) null else cls.declaredMethods
        .filter { JModifier.isStatic(it.modifiers) && JModifier.isPublic(it.modifiers) && cls.isAssignableFrom(it.returnType) }
        .maxByOrNull { it.parameterCount }

    private val factoryNames: List<String> = factory?.parameters?.map { p ->
        if (!p.isNamePresent) throw Contradicted("$target: ${factory.name}'s parameters have no names in the class file (compile the app with javac -parameters; motu.gradle does)")
        p.name
    } ?: emptyList()

    /** The names a Fragment's factory takes (the app's own `newInstance` parameters); none for a View. */
    val factoryParameters: List<String> get() = factoryNames

    /** Every output a mount reports: the listener interfaces' methods, by name. */
    val outputs: List<String> get() = listeners.flatMap { o -> o.iface.methods.filter { !it.isDefault && !JModifier.isStatic(it.modifiers) }.map { it.name } }

    /** What one mount renders: the seed, where its calls go, and the slot it is in. */
    class Spec(val seed: JSONObject, val slot: String, val emit: (String, List<Any?>) -> Unit)

    override fun arguments(seed: JSONObject, slot: String, emit: (String, List<Any?>) -> Unit): Array<Any?> {
        for (k in seed.keys()) if (k !in inputs && k !in factoryNames) {
            throw Contradicted("$target has no input '$k' (its inputs: ${(factoryNames + inputs.keys).joinToString().ifEmpty { "none" }})")
        }
        return arrayOf(Spec(seed, slot, emit))
    }

    @Composable
    override fun Render(args: Array<Any?>) {
        val spec = args[0] as Spec
        // A Fragment is BUILT from its factory's arguments: new ones are a new Fragment, as the app makes one.
        val built = JSONObject().also { o -> factoryNames.forEach { n -> if (spec.seed.has(n)) o.put(n, spec.seed.get(n)) } }.toString()
        key(built) {
            // [0]: the View or the Fragment the inputs and listeners are set on; [1]: the View in the slot.
            val holder = remember { arrayOfNulls<Any>(2) }
            AndroidView(
                modifier = Modifier.fillMaxWidth(),
                factory = { ctx ->
                    val themed = FragmentHost.themed(ctx)
                    val view = if (fragment) {
                        val container = FrameLayout(themed).apply { id = View.generateViewId() }
                        val f = build(spec.seed)
                        holder[0] = f
                        FragmentHost.add(container, f)
                        container
                    } else {
                        construct(themed).also { holder[0] = it }
                    }
                    view.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                    holder[1] = view
                    hosted[spec.slot] = view
                    view
                },
                update = { view ->
                    hosted[spec.slot] = view
                    val target = holder[0] ?: return@AndroidView
                    listen(target, spec.emit)
                    for (k in spec.seed.keys()) {
                        val input = inputs[k] ?: continue
                        if (spec.seed.isNull(k)) continue
                        call(target, input, spec.seed.get(k))
                    }
                },
            )
            DisposableEffect(Unit) {
                onDispose {
                    if (fragment) holder[0]?.let { FragmentHost.remove(it) }
                    if (hosted[spec.slot] === holder[1]) hosted.remove(spec.slot)
                }
            }
        }
    }

    private fun construct(ctx: Context): View {
        cls.constructors.firstOrNull { it.parameterTypes.contentEquals(arrayOf(Context::class.java)) }?.let { return it.newInstance(ctx) as View }
        cls.constructors.firstOrNull { it.parameterTypes.contentEquals(arrayOf(Context::class.java, AttributeSet::class.java)) }
            ?.let { return it.newInstance(ctx, null) as View }
        throw Contradicted("$target has no View constructor (Context) or (Context, AttributeSet)")
    }

    /** The Fragment as the app builds it: its factory with the seed's arguments, else its empty constructor. */
    private fun build(seed: JSONObject): Any {
        val f = factory
        if (f != null && factoryNames.any { seed.has(it) }) {
            val values = factoryNames.mapIndexed { i, n ->
                if (!seed.has(n) || seed.isNull(n)) zero(f.parameterTypes[i]) else decode(n, f.genericParameterTypes[i], f.parameterTypes[i], seed.get(n))
            }
            return f.invoke(null, *values.toTypedArray())!!
        }
        return cls.getConstructor().newInstance()
    }

    /** Every listener the island accepts answered by a proxy: a call is an output, reported. */
    private fun listen(target: Any, emit: (String, List<Any?>) -> Unit) {
        for (o in listeners) {
            val proxy = Proxy.newProxyInstance(o.iface.classLoader, arrayOf(o.iface)) { self, m, a ->
                when (m.name) {
                    "equals" -> self === a?.get(0)
                    "hashCode" -> System.identityHashCode(self)
                    "toString" -> "motu:${o.iface.simpleName}"
                    else -> {
                        emit(m.name, a?.map { Values.encode(it) ?: it?.toString() } ?: emptyList())
                        zero(m.returnType)
                    }
                }
            }
            o.setter.invoke(target, proxy)
        }
    }

    private fun call(target: Any, input: Input, value: Any) {
        val m = input.method
        val types = m.genericParameterTypes
        val raw = m.parameterTypes
        val values: List<Any?> = when {
            raw.size == 1 -> listOf(decode(input.name, types[0], raw[0], value))
            value is JSONArray -> raw.indices.map { i -> decode(input.name, types[i], raw[i], value.opt(i)) }
            value is JSONObject -> m.parameters.mapIndexed { i, p ->
                if (!p.isNamePresent) throw Contradicted("$target.${m.name}: its parameters have no names (javac -parameters); give an array")
                decode("${input.name}.${p.name}", types[i], raw[i], value.opt(p.name))
            }
            else -> throw Contradicted("$target: '${input.name}' takes ${raw.size} values (${m.name}): give an array or an object")
        }
        m.invoke(target, *values.toTypedArray())
    }

    /** A seed value as the Java type a setter or factory declares. */
    private fun decode(name: String, generic: Type, raw: Class<*>, v: Any?): Any? {
        if (v == null || v == JSONObject.NULL) return zero(raw)
        fun bad(): Nothing = throw Contradicted("$target: '$name' is ${raw.simpleName}, the seed gave ${v.javaClass.simpleName} ($v)")
        return when (raw) {
            String::class.java, CharSequence::class.java -> v.toString()
            java.lang.Integer.TYPE, Integer::class.java -> (v as? Number)?.toInt() ?: bad()
            java.lang.Long.TYPE, java.lang.Long::class.java -> (v as? Number)?.toLong() ?: bad()
            java.lang.Float.TYPE, java.lang.Float::class.java -> (v as? Number)?.toFloat() ?: bad()
            java.lang.Double.TYPE, java.lang.Double::class.java -> (v as? Number)?.toDouble() ?: bad()
            java.lang.Boolean.TYPE, java.lang.Boolean::class.java -> v as? Boolean ?: bad()
            Uri::class.java -> Uri.parse(v.toString())
            Array<String>::class.java -> (v as? JSONArray)?.let { a -> Array(a.length()) { a.getString(it) } } ?: bad()
            else -> when {
                raw.isEnum -> raw.enumConstants.firstOrNull { (it as Enum<*>).name == v.toString() } ?: bad()
                List::class.java.isAssignableFrom(raw) || raw == java.util.ArrayList::class.java -> {
                    val a = v as? JSONArray ?: bad()
                    val item = (generic as? ParameterizedType)?.actualTypeArguments?.firstOrNull()
                    val itemRaw = (item as? Class<*>) ?: (item as? ParameterizedType)?.rawType as? Class<*> ?: Any::class.java
                    ArrayList<Any?>().apply { for (i in 0 until a.length()) add(decode("$name[$i]", item ?: itemRaw, itemRaw, a.opt(i))) }
                }
                raw == Any::class.java -> v
                else -> throw Contradicted("$target: '$name' is a ${raw.name}, which a seed cannot give (strings, numbers, booleans, lists, enums, Uris)")
            }
        }
    }

    private fun zero(t: Class<*>): Any? = when (t) {
        java.lang.Integer.TYPE -> 0; java.lang.Long.TYPE -> 0L; java.lang.Double.TYPE -> 0.0; java.lang.Float.TYPE -> 0f
        java.lang.Boolean.TYPE -> false; java.lang.Short.TYPE -> 0.toShort(); java.lang.Byte.TYPE -> 0.toByte()
        java.lang.Character.TYPE -> 0.toChar(); else -> null
    }

    companion object {
        /** The View each mounted View island shows, by slot: its readable nodes and its taps are read from it. */
        val hosted = HashMap<String, View>()
        private val cache = HashMap<String, ViewIsland?>()

        private fun framework(c: Class<*>) = c.name.startsWith("android.") || c.name.startsWith("androidx.") ||
            c.name.startsWith("java.") || c.name.startsWith("kotlin.") || c.name.startsWith("com.google.android.")

        /** An interface a value can be given as (a CharSequence, a List), not a listener. */
        private fun isValueInterface(t: Class<*>) = t == CharSequence::class.java || List::class.java.isAssignableFrom(t) ||
            Collection::class.java.isAssignableFrom(t) || Map::class.java.isAssignableFrom(t)

        fun resolveOrNull(target: String): ViewIsland? = cache.getOrPut(target) {
            val cls = try { Class.forName(target) } catch (e: ClassNotFoundException) { return@getOrPut null } catch (e: LinkageError) { return@getOrPut null }
            val fragment = try { Class.forName("androidx.fragment.app.Fragment").isAssignableFrom(cls) } catch (e: ClassNotFoundException) { false }
            when {
                fragment -> ViewIsland(target, cls, fragment = true)
                View::class.java.isAssignableFrom(cls) -> ViewIsland(target, cls, fragment = false)
                else -> null
            }
        }
    }
}

/**
 * Where Fragment islands live: a fragment manager of the renderer's own, driven as `FragmentActivity`
 * drives its own (`FragmentController`), resumed, hosted by the renderer's window. The islands' frames
 * are Compose, and their Activity is not a FragmentActivity: the Fragments need only a context, a
 * container and a layout inflater — the app's theme, and AppCompat's own inflater when the app uses
 * AppCompat (its `<Button>` is an AppCompatButton there, as in the app's Activities).
 */
/**
 * A VIEWS screen's ROOT: the app's own XML layout (`com.example.inspect:layout/activity_inspection`), the
 * one its Activity sets as content. Its PLACES are the containers it leaves empty for the Activity to fill
 * (a `FrameLayout` with an id and no children, where a Fragment goes), by id name (`site_info`). Each
 * place holds the island the region puts there; everything else in the layout is drawn as the app draws
 * it, from the same file — the arrangement is never copied.
 */
class LayoutRoot private constructor(override val target: String, private val layout: Int) : Binding {

    override val places: List<String> by lazy {
        val ctx = FragmentHost.themed(org.robolectric.RuntimeEnvironment.getApplication())
        containers(FragmentHost.inflater(ctx).inflate(layout, FrameLayout(ctx), false)).keys.toList()
    }

    override fun arguments(seed: JSONObject, slot: String, emit: (String, List<Any?>) -> Unit): Array<Any?> =
        throw Contradicted("$target is a layout: it is a screen's root, not an island")

    override fun rootArguments(place: (String) -> (@Composable () -> Unit)): Array<Any?> =
        arrayOf(places.associateWith(place))

    @Composable
    override fun Render(args: Array<Any?>) {
        @Suppress("UNCHECKED_CAST") val content = args[0] as Map<String, @Composable () -> Unit>
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                val themed = FragmentHost.themed(ctx)
                FragmentHost.inflater(themed).inflate(layout, FrameLayout(themed), false).also { root ->
                    // Each place gets a Compose view of its own, for the island it holds (itself a
                    // Compose function, or a View or a Fragment inside one): it inherits this composition.
                    for ((name, container) in containers(root)) {
                        container.addView(androidx.compose.ui.platform.ComposeView(themed).apply { tag = PLACE to name },
                            ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                    }
                }
            },
            update = { root ->
                for ((name, container) in containers(root, filled = true)) {
                    val view = container.getChildAt(0) as? androidx.compose.ui.platform.ComposeView ?: continue
                    content[name]?.let { view.setContent(it) }
                }
            },
        )
    }

    /**
     * The layout's places: FrameLayouts with an id and nothing in them (or, once filled, only our view) —
     * what a Fragment is put in, `FragmentContainerView` included. Only FrameLayouts: other ViewGroups that
     * are empty in the file fill themselves when the app runs (a `Toolbar` from `setSupportActionBar`, a
     * list from its adapter) and are drawn as the app draws them.
     */
    private fun containers(root: View, filled: Boolean = false): Map<String, ViewGroup> {
        val out = LinkedHashMap<String, ViewGroup>()
        fun walk(v: View) {
            if (v is ViewGroup) {
                val empty = v.childCount == 0 || filled && v.childCount == 1 && (v.getChildAt(0).tag as? Pair<*, *>)?.first == PLACE
                if (v.id != View.NO_ID && empty && v is FrameLayout && v !is android.widget.ScrollView && v !is android.widget.HorizontalScrollView) {
                    out[v.resources.getResourceEntryName(v.id)] = v
                } else for (i in 0 until v.childCount) walk(v.getChildAt(i))
            }
        }
        walk(root)
        return out
    }

    companion object {
        private const val PLACE = "motu-place"

        /** `pkg:layout/name`, when the app has that layout; null for anything else. */
        fun resolveOrNull(target: String): LayoutRoot? {
            val m = Regex("^([\\w.]+):layout/(\\w+)$").matchEntire(target) ?: return null
            val app = org.robolectric.RuntimeEnvironment.getApplication()
            val id = app.resources.getIdentifier(m.groupValues[2], "layout", m.groupValues[1])
            if (id == 0) throw Contradicted("$target: the app has no layout '${m.groupValues[2]}' in ${m.groupValues[1]}")
            return LayoutRoot(target, id)
        }
    }
}

object FragmentHost {
    private var controller: androidx.fragment.app.FragmentController? = null
    private val containers = HashMap<Int, ViewGroup>()
    private var themedContext: Context? = null

    /** The app's View theme: the one its manifest gives the application. */
    fun themed(base: Context): Context {
        themedContext?.let { if ((it as android.view.ContextThemeWrapper).baseContext === base) return it }
        // 0 (no theme in the manifest) leaves the context's own.
        val theme = base.applicationInfo.theme
        return (if (theme != 0) android.view.ContextThemeWrapper(base, theme) else base).also { themedContext = it }
    }

    /** An inflater as the app's Activities have: AppCompat's widgets for its tags, when the app uses AppCompat. */
    fun inflater(ctx: Context): LayoutInflater {
        val inflater = LayoutInflater.from(ctx).cloneInContext(ctx)
        val appCompat = try { Class.forName("androidx.appcompat.app.AppCompatViewInflater") } catch (e: ClassNotFoundException) { null }
        if (appCompat != null && inflater.factory2 == null) {
            val impl = appCompat.getConstructor().newInstance()
            val create = appCompat.getDeclaredMethod("createView", View::class.java, String::class.java, Context::class.java,
                AttributeSet::class.java, java.lang.Boolean.TYPE, java.lang.Boolean.TYPE, java.lang.Boolean.TYPE, java.lang.Boolean.TYPE)
                .apply { isAccessible = true }
            inflater.factory2 = object : LayoutInflater.Factory2 {
                override fun onCreateView(parent: View?, name: String, context: Context, attrs: AttributeSet): View? =
                    try { create.invoke(impl, parent, name, context, attrs, false, false, true, false) as View? } catch (e: Throwable) { null }
                override fun onCreateView(name: String, context: Context, attrs: AttributeSet): View? = onCreateView(null, name, context, attrs)
            }
        }
        return inflater
    }

    private fun manager(ctx: Context): androidx.fragment.app.FragmentManager {
        val c = controller ?: run {
            val themed = themed(ctx)
            val host = object : androidx.fragment.app.FragmentHostCallback<Context>(themed, Handler(Looper.getMainLooper()), 0) {
                override fun onGetHost(): Context = themed
                // A FRESH clone each time, as FragmentActivity's: a Fragment sets its child manager's factory
                // on what it is given, and an inflater takes one factory once (a clone may take another,
                // merged with the one it copied).
                private val base = inflater(themed)
                override fun onGetLayoutInflater(): LayoutInflater = base.cloneInContext(themed)
                override fun onFindViewById(id: Int): View? = containers[id]
                override fun onHasView(): Boolean = true
            }
            androidx.fragment.app.FragmentController.createController(host).also {
                it.attachHost(null)
                it.dispatchCreate()
                it.dispatchActivityCreated()
                it.dispatchStart()
                it.dispatchResume()
                it.execPendingActions()
                controller = it
            }
        }
        return c.supportFragmentManager
    }

    /** [fragment] (the app's Fragment, typed loosely so an app without fragments never loads their classes) into [container]. */
    fun add(container: ViewGroup, fragment: Any) {
        containers[container.id] = container
        manager(container.context).beginTransaction().add(container.id, fragment as androidx.fragment.app.Fragment).commitNow()
    }

    fun remove(fragment: Any) {
        val fm = controller?.supportFragmentManager ?: return
        fragment as androidx.fragment.app.Fragment
        if (fragment.isAdded) fm.beginTransaction().remove(fragment).commitNowAllowingStateLoss()
        fragment.view?.parent?.let { p -> containers.entries.removeAll { it.value === p } }
    }
}
