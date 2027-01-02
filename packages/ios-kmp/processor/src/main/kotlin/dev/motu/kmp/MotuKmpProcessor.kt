package dev.motu.kmp

import com.google.devtools.ksp.getAllSuperTypes
import com.google.devtools.ksp.getConstructors
import com.google.devtools.ksp.isPublic
import com.google.devtools.ksp.processing.Dependencies
import com.google.devtools.ksp.processing.Resolver
import com.google.devtools.ksp.processing.SymbolProcessor
import com.google.devtools.ksp.processing.SymbolProcessorEnvironment
import com.google.devtools.ksp.processing.SymbolProcessorProvider
import com.google.devtools.ksp.symbol.ClassKind
import com.google.devtools.ksp.symbol.KSAnnotated
import com.google.devtools.ksp.symbol.KSClassDeclaration
import com.google.devtools.ksp.symbol.KSDeclaration
import com.google.devtools.ksp.symbol.KSFile
import com.google.devtools.ksp.symbol.KSFunctionDeclaration
import com.google.devtools.ksp.symbol.KSPropertyDeclaration
import com.google.devtools.ksp.symbol.KSType
import com.google.devtools.ksp.symbol.KSTypeAlias
import com.google.devtools.ksp.symbol.KSValueParameter
import com.google.devtools.ksp.symbol.Modifier

class MotuKmpProvider : SymbolProcessorProvider {
    override fun create(environment: SymbolProcessorEnvironment): SymbolProcessor = MotuKmpProcessor(environment)
}

/** What cannot be written yet: the declaration is left out, and named with why (<module>.skipped.txt). */
private class Unsupported(why: String) : Exception(why)

/**
 * Writes the Swift module an iOS app imports as its Kotlin framework (`import shared`), from the shared
 * module's own declarations: the same names, labels and types Kotlin's Objective-C export gives Swift, over
 * a C interface the same Kotlin code exports on Linux. Three files:
 *
 *   MotuKmpBridge.kt        one C function per constructor, function and property
 *   motu_kmp.h              their C declarations
 *   <module>.swift          the Swift classes (KotlinRuntime.swift has what they stand on)
 */
class MotuKmpProcessor(private val env: SymbolProcessorEnvironment) : SymbolProcessor {
    private val module = env.options["motu.module"] ?: "shared"

    /** The module's own sources: what is generated into it (SQLDelight's code) is not exported. */
    private val sources = (env.options["motu.sources"] ?: "/src/").split(';').filter { it.isNotEmpty() }

    /**
     * Kotlin's export has no default arguments: every parameter is asked of Swift. `true` also writes the
     * calls that leave out trailing parameters with a default, which an Apple build REFUSES: for an iOS
     * side that is behind its shared module.
     */
    private val defaultArguments = env.options["motu.defaultArguments"] == "true"

    /**
     * The browser's bridge: Kotlin/Wasm's module beside the app's, in place of a library linked with it. Its
     * exports take WebAssembly's own types, so a handle is a number (runtime-wasm/) and a small number an Int.
     */
    private val wasm = env.options["motu.wasm"] == "true"

    private val kt = StringBuilder()
    private val c = StringBuilder()
    private val swift = StringBuilder()
    private val skipped = sortedSetOf<String>()
    private val classes = LinkedHashMap<String, KSClassDeclaration>()
    private var thunks = 0
    private var ran = false

    override fun process(resolver: Resolver): List<KSAnnotated> {
        if (ran) return emptyList()
        ran = true
        val files = resolver.getAllFiles().filter { f -> sources.any { f.filePath.replace('\\', '/').contains(it) } }.sortedBy { it.filePath }.toList()
        check(files.isNotEmpty()) { "motu: none of the module's files is under ${sources.joinToString()}" }
        files.forEach { f -> f.declarations.filterIsInstance<KSClassDeclaration>().forEach(::collect) }

        classes.values.forEach(::classDeclaration)
        files.groupBy { facade(it) }.forEach { (name, group) -> fileFacade(name, group) }
        typeTable()

        val dependencies = Dependencies(aggregating = true, *files.toTypedArray())
        fun write(name: String, ext: String, text: String) =
            env.codeGenerator.createNewFile(dependencies, "", name, ext).use { it.write(text.toByteArray()) }
        write("MotuKmpBridge", "kt", (if (wasm) WASM_HEAD else KOTLIN_HEAD) + kt)
        write("motu_kmp", "h", C_HEAD + c + "\n#endif\n")
        write(module, "swift", SWIFT_HEAD + swift)
        write("$module.skipped", "txt", skipped.joinToString("") { it + "\n" })
        env.logger.info("motu: ${classes.size} classes, $thunks functions, ${skipped.size} declarations skipped")
        return emptyList()
    }

    // --- What is exported -------------------------------------------------------------------------

    private fun collect(d: KSClassDeclaration) {
        if (!d.isPublic() || Modifier.EXPECT in d.modifiers || d.hidden()) return
        if (d.classKind == ClassKind.ANNOTATION_CLASS || d.classKind == ClassKind.ENUM_ENTRY) return
        val name = d.qualifiedName?.asString() ?: return
        if (d.typeParameters.isNotEmpty()) return skip(name, "a generic class")
        if (Modifier.VALUE in d.modifiers || Modifier.INLINE in d.modifiers) return skip(name, "a value class")
        classes[name] = d
        d.declarations.filterIsInstance<KSClassDeclaration>().forEach(::collect)
    }

    private fun KSAnnotated.has(vararg names: String) = annotations.any { it.shortName.asString() in names }
    private fun KSAnnotated.hidden() = has("HiddenFromObjC", "ShouldRefineInSwift")
    private fun skip(what: String, why: String) { skipped += "$what: $why" }

    private fun KSClassDeclaration.exportedSuper(): KSClassDeclaration? =
        getAllSuperTypes().map { it.declaration }.filterIsInstance<KSClassDeclaration>()
            .firstOrNull { it.classKind == ClassKind.CLASS && it.qualifiedName?.asString() in classes }

    private fun KSClassDeclaration.exportedInterfaces(): List<KSClassDeclaration> =
        superTypes.map { it.resolve().declaration }.filterIsInstance<KSClassDeclaration>()
            .filter { it.classKind == ClassKind.INTERFACE && it.qualifiedName?.asString() in classes }.toList()

    // --- Names: Kotlin's Objective-C export's, as Swift sees them ---------------------------------

    /** The class a class is written inside. Swift has no type inside a protocol: Kotlin's export joins the names. */
    private fun KSClassDeclaration.outer() = (parentDeclaration as? KSClassDeclaration)?.takeIf { it.classKind != ClassKind.INTERFACE }

    private fun KSClassDeclaration.ownName(): String =
        (parentDeclaration as? KSClassDeclaration)?.takeIf { it.classKind == ClassKind.INTERFACE }?.let { it.swiftName().replace(".", "") + simple() } ?: simple()

    private fun KSClassDeclaration.swiftName(): String = outer()?.let { "${it.swiftName()}.${ownName()}" } ?: ownName()

    private fun KSDeclaration.simple(): String {
        val given = annotations.firstOrNull { it.shortName.asString() == "ObjCName" }?.arguments
        val name = (given?.firstOrNull { it.name?.asString() == "swiftName" }?.value as? String)?.takeIf { it.isNotEmpty() }
            ?: (given?.firstOrNull { it.name?.asString() == "name" }?.value as? String)?.takeIf { it.isNotEmpty() }
        return name ?: simpleName.asString()
    }

    /** `init…`, `copy…`, `new…`, `alloc…` are Objective-C's own method families: exported as `doInit…`. */
    private fun functionName(d: KSFunctionDeclaration): String {
        val name = d.simple()
        val family = listOf("alloc", "copy", "mutableCopy", "new", "init").any { name.startsWith(it) && (name.length == it.length || !name[it.length].isLowerCase()) }
        return if (family) "do" + name.replaceFirstChar { it.uppercase() } else escape(name)
    }

    private fun propertyName(name: String) = if (name in setOf("description", "debugDescription", "hash", "superclass")) "${name}_" else escape(name)
    private fun escape(name: String) = if (name in SWIFT_KEYWORDS) "`$name`" else name

    /** FOO_BAR → fooBar. */
    private fun entryName(name: String): String = escape(
        name.split('_').filter { it.isNotEmpty() }.mapIndexed { i, p -> p.lowercase().let { w -> if (i == 0) w else w.replaceFirstChar { it.uppercase() } } }.joinToString("")
            .let { if (name.any(Char::isLowerCase)) name.replaceFirstChar { c -> c.lowercase() } else it },
    )

    private fun facade(f: KSFile): String {
        val base = f.fileName.removeSuffix(".kt")
        return base.replace(Regex("[^A-Za-z0-9_]"), "_").replaceFirstChar { it.uppercase() } + "Kt"
    }

    // --- Types ------------------------------------------------------------------------------------

    private class Primitive(val kotlin: String, val swift: String, val c: String, val boxed: String, val read: String) {
        /** The type of a WebAssembly export, and the value to and from it. */
        val exported get() = when (kotlin) { "Long", "ULong" -> "Long"; "Float" -> "Float"; "Double" -> "Double"; else -> "Int" }
        fun imported(v: String) = when (kotlin) { exported -> v; "Boolean" -> "($v != 0)"; "Char" -> "$v.toChar()"; else -> "$v.to$kotlin()" }
        fun export(v: String) = when (kotlin) { exported -> v; "Boolean" -> "(if ($v) 1 else 0)"; "Char" -> "($v).code"; else -> "($v).to$exported()" }
    }
    private val handle get() = if (wasm) "Int" else "COpaquePointer?"
    private fun exported(symbol: String) = if (wasm) "@WasmExport(\"$symbol\")" else "@CName(\"$symbol\")"

    private fun KSType.expanded(): KSType {
        var t = this
        while (true) {
            val alias = t.declaration as? KSTypeAlias ?: return t
            if (alias.typeParameters.isNotEmpty()) throw Unsupported("the generic type alias ${alias.simpleName.asString()}")
            val target = alias.type.resolve()
            t = if (t.isMarkedNullable) target.makeNullable() else target
        }
    }

    private val KSType.name get() = declaration.qualifiedName?.asString() ?: throw Unsupported("the type parameter ${declaration.simpleName.asString()}")
    private fun KSType.primitive(): Primitive? = if (isMarkedNullable) null else PRIMITIVES[name]
    private fun KSType.isUnit() = name == "kotlin.Unit"
    private fun KSType.argument(i: Int): KSType =
        (arguments[i].type?.resolve() ?: throw Unsupported("a star projection")).expanded().also {
            if (it.isMarkedNullable) throw Unsupported("a collection of nullable items")
        }

    /** The Swift type, where Kotlin boxes numbers ([boxed]: a type argument, a nullable) or does not. */
    private fun swiftType(t: KSType, boxed: Boolean = false): String {
        if (t.isMarkedNullable) return swiftType(t.makeNotNullable(), boxed = true) + "?"
        PRIMITIVES[t.name]?.let { return if (boxed) it.boxed else it.swift }
        return when (t.name) {
            "kotlin.Unit" -> "KotlinUnit"
            "kotlin.String" -> "String"
            "kotlin.Any" -> "Any"
            in ARRAYS -> t.name.replace(".", "").replaceFirstChar(Char::uppercase)
            "kotlin.Throwable" -> "KotlinThrowable"
            in LISTS -> "[${swiftType(t.argument(0), true)}]"
            in SETS -> "Set<${swiftType(t.argument(0), true)}>"
            in MAPS -> "[${swiftType(t.argument(0), true)}: ${swiftType(t.argument(1), true)}]"
            else -> classes[t.name]?.swiftName() ?: opaque(t)
        }
    }

    /** Swift: the value of the handle [h], which is spent. */
    private fun fromKotlin(t: KSType, h: String, depth: Int = 0): String {
        val i = "i$depth"
        if (t.isMarkedNullable) return "$h.map { $i in ${fromKotlin(t.makeNotNullable(), i, depth + 1)} }"
        PRIMITIVES[t.name]?.let { return "${it.boxed}(handle: $h)" }
        fun item(n: Int) = "{ $i in ${fromKotlin(t.argument(n), i, depth + 1)} }"
        return when (t.name) {
            "kotlin.String" -> "kString($h)"
            "kotlin.Any" -> "kAny($h)"
            "kotlin.Unit" -> "KotlinUnit(handle: $h)"
            in ARRAYS -> "${swiftType(t)}(handle: $h)"
            "kotlin.Throwable" -> "KotlinThrowable(handle: $h)"
            in LISTS -> "kList($h, ${item(0)})"
            in SETS -> "Set(kList($h, ${item(0)}))"
            in MAPS -> "kMap($h, ${item(0)}, ${item(1)})"
            else -> {
                val d = classes[t.name] ?: return "kObject($h, ${opaque(t)}.self)"
                if (d.classKind == ClassKind.INTERFACE) "kInterface($h, { ${proxy(d)}(handle: \$0) }) as! ${d.swiftName()}" else "kObject($h, ${d.swiftName()}.self)"
            }
        }
    }

    /** Swift: a new handle of the value [v], for a thunk to take. */
    private fun toKotlin(t: KSType, v: String, depth: Int = 0): String {
        val i = "i$depth"
        if (t.isMarkedNullable) return "$v.flatMap { $i in ${toKotlin(t.makeNotNullable(), i, depth + 1)} }"
        fun item(n: Int) = "{ $i in ${toKotlin(t.argument(n), i, depth + 1)} }"
        return when {
            t.name == "kotlin.String" -> "kHandle($v)"
            t.name == "kotlin.Any" -> "kHandle(any: $v)"
            t.name in LISTS -> "kHandle(items: $v, kind: 0, ${item(0)})"
            t.name in SETS -> "kHandle(items: $v, kind: 1, ${item(0)})"
            t.name in MAPS -> "kHandle(map: $v, ${item(0)}, ${item(1)})"
            classes[t.name]?.classKind == ClassKind.INTERFACE -> "kHandle(any: $v)"
            t.name in PRIMITIVES || t.name in OBJECTS || t.name in classes -> "$v.newHandle()"
            else -> "$v.newHandle()".also { opaque(t) }
        }
    }

    /**
     * A type of a library's (Koin, a coroutine dispatcher): an object Swift can hold and give back, and no more.
     * Kotlin's export names a class for each (`Koin_coreKoinApplication`), as empty unless the library is exported.
     */
    private fun opaque(t: KSType): String =
        if (t.declaration is KSClassDeclaration && t.name != "kotlin.Array" && !t.name.startsWith("kotlin.Function") && !t.isFunctionType) "KotlinBase" else throw Unsupported("the type ${t.name}")

    private fun kotlinType(t: KSType): String =
        t.name + (if (t.arguments.isEmpty()) "" else t.arguments.joinToString(", ", "<", ">") { a -> a.type?.let { kotlinType(it.resolve().expanded()) } ?: "*" }) + (if (t.isMarkedNullable) "?" else "")

    // --- Functions --------------------------------------------------------------------------------

    private class Parameter(val name: String, val type: KSType)

    /** Where a function is called: `it.` on a receiver Swift holds, or a name anyone can say. */
    private class Receiver(val kotlin: String, val swift: String?, val type: String? = null)

    /** The thunk's name, its C and Kotlin declarations written; [body] is given the arguments' Kotlin names. */
    private fun thunk(name: String, receiver: Receiver?, parameters: List<Parameter>, returns: Primitive?, void: Boolean, extra: String, extraC: String, body: (List<String>) -> String): String {
        val symbol = "motu_${thunks++}_" + name.filter { it.isLetterOrDigit() || it == '_' }
        val ktParams = mutableListOf<String>()
        val cParams = mutableListOf<String>()
        if (receiver?.type != null) { ktParams += "self: $handle"; cParams += "void *_Nullable self" }
        parameters.forEachIndexed { i, p ->
            val primitive = p.type.primitive()
            ktParams += "a$i: ${primitive?.let { if (wasm) it.exported else it.kotlin } ?: handle}"
            cParams += "${primitive?.c ?: "void *_Nullable"} a$i"
        }
        if (extra.isNotEmpty()) { ktParams += extra; cParams += extraC }
        val result = if (void) "Unit" else returns?.let { if (wasm) it.exported else it.kotlin } ?: handle
        val taken = parameters.mapIndexedNotNull { i, p ->
            val primitive = p.type.primitive()
            if (primitive == null) "    val v$i = motuTake(a$i) as ${kotlinType(p.type)}\n" else if (wasm) "    val v$i = ${primitive.imported("a$i")}\n" else null
        }.joinToString("")
        val names = parameters.mapIndexed { i, p -> if (p.type.primitive() != null && !wasm) "a$i" else "v$i" }
        val it = if (receiver?.type != null) "    val it = motuPeek(self) as ${receiver.type}\n" else ""
        kt.append("${exported(symbol)}\nfun $symbol(${ktParams.joinToString()}): $result {\n$it$taken    ${body(names)}\n}\n\n")
        c.append("${if (void) "void" else returns?.c ?: "void *_Nullable"} $symbol(${cParams.joinToString().ifEmpty { "void" }}) MOTU_KMP($symbol);\n")
        return symbol
    }

    private fun arguments(receiver: Receiver?, parameters: List<Parameter>, more: List<String> = emptyList()): String =
        (listOfNotNull(receiver?.swift) + parameters.map { p -> if (p.type.primitive() != null) escape(p.name) else toKotlin(p.type, escape(p.name)) } + more).joinToString()

    private fun signature(parameters: List<Parameter>, unlabelledFirst: Boolean = false) =
        parameters.mapIndexed { i, p -> "${if (i == 0 && unlabelledFirst) "_ " else ""}${escape(p.name)}: ${swiftType(p.type)}" }.joinToString()

    /** How a coroutine crosses: `NativeSuspend`/`NativeFlow` (KMP-NativeCoroutines' own types), or Swift's async. */
    private fun nativeSuspend(result: String) =
        "(_ onResult: @escaping ($result, KotlinUnit) -> KotlinUnit, _ onError: @escaping (Error, KotlinUnit) -> KotlinUnit, _ onCancelled: @escaping (Error, KotlinUnit) -> KotlinUnit) -> () -> KotlinUnit"

    private fun nativeFlow(item: String) =
        "(_ onItem: @escaping ($item, @escaping () -> KotlinUnit, KotlinUnit) -> KotlinUnit, _ onComplete: @escaping (Error?, KotlinUnit) -> KotlinUnit, _ onCancelled: @escaping (Error, KotlinUnit) -> KotlinUnit) -> () -> KotlinUnit"

    private val coroutine get() = "context: $handle, report: MotuReport"
    private val coroutineC = "void *_Nullable context, MotuReport report"

    /**
     * One Swift function (or, with no [parameters] list to show, one property's getter).
     * [call] is the Kotlin expression, given its arguments.
     */
    private fun function(
        out: StringBuilder, indent: String, declaration: String, name: String, receiver: Receiver?, parameters: List<Parameter>,
        returns: KSType, suspends: Boolean, native: Boolean, throws: Boolean, property: Boolean, call: (List<String>) -> String,
        unlabelledFirst: Boolean = false,
    ) {
        val head = if (property) "$declaration var $name:" else "$indent@discardableResult\n$indent$declaration func $name(${signature(parameters, unlabelledFirst)})"
        val lead = if (property) indent else ""
        val flow = native && !suspends && returns.name in FLOWS
        if (native && !suspends && !flow) throw Unsupported("@NativeCoroutines on ${returns.name}")
        when {
            suspends || flow -> {
                val value = if (flow) returns.argument(0) else returns
                val type = swiftType(value, boxed = true)
                val from = fromKotlin(value, if (value.isMarkedNullable) "h" else "h!")
                // Resolved before anything is written: a type that is not supported leaves no half of a function.
                arguments(receiver, parameters)
                val symbol = thunk(name, receiver, parameters, null, false, coroutine, coroutineC) { a -> "return ${if (flow) "motuFlow" else "motuSuspend"}(context, report) { ${call(a)} }" }
                val start = "{ context, report in $symbol(${arguments(receiver, parameters, listOf("context", "report"))}) }"
                when {
                    flow -> out.append("$lead$head ${if (property) "" else "-> "}${nativeFlow(type)} ").append("{\n$indent    kFlow($start) { h in $from }\n$indent}\n")
                    native -> out.append("$lead$head ${if (property) "" else "-> "}${nativeSuspend(type)} ").append("{\n$indent    kSuspend($start) { h in $from }\n$indent}\n")
                    else -> out.append("$head async throws -> ${swiftType(value)} {\n$indent    try await kAsync($start) { h in ${unboxed(value, from)} }\n$indent}\n")
                }
            }
            throws -> {
                val from = if (returns.isUnit()) "" else unboxed(returns, fromKotlin(returns, if (returns.isMarkedNullable) "h" else "h!"))
                arguments(receiver, parameters)
                val symbol = thunk(name, receiver, parameters, null, false, if (wasm) "error: Int" else "error: CPointer<COpaquePointerVar>?", "void *_Nullable *_Nonnull error") { a -> "return motuThrows(error) { motuGive(${call(a)}) }" }
                val run = "try kThrows { error in $symbol(${arguments(receiver, parameters, listOf("error"))}) }"
                if (returns.isUnit()) out.append("$head throws {\n$indent    $run.map(motu_kt_dispose)\n$indent}\n")
                else out.append("$head throws -> ${swiftType(returns)} {\n$indent    let h = $run\n$indent    return $from\n$indent}\n")
            }
            else -> {
                val primitive = returns.primitive()
                val type = swiftType(returns)
                val from = if (primitive != null || returns.isUnit()) "" else fromKotlin(returns, if (returns.isMarkedNullable) "h" else "h!")
                arguments(receiver, parameters)
                val symbol = thunk(name, receiver, parameters, primitive, returns.isUnit(), "", "") { a -> if (returns.isUnit()) call(a) else if (primitive != null) "return ${if (wasm) primitive.export(call(a)) else call(a)}" else "return motuGive(${call(a)})" }
                val run = "$symbol(${arguments(receiver, parameters)})"
                val shown = if (property) " $type" else if (returns.isUnit()) "" else " -> $type"
                val body = if (primitive != null || returns.isUnit()) run else "let h = $run\n$indent    return $from"
                out.append("$lead${if (returns.isUnit() && !property) head.replace("$indent@discardableResult\n", "") else head}$shown {\n$indent    $body\n$indent}\n")
            }
        }
    }

    /** A boxed number read back as the plain one, where Swift is given the plain type. */
    private fun unboxed(t: KSType, expression: String) = t.primitive()?.let { "$expression.${it.read}" } ?: expression

    /** The parameter lists Swift can call: the whole one, and with [defaultArguments] the ones without the last few. */
    private fun variants(parameters: List<KSValueParameter>): List<List<KSValueParameter>> {
        if (!defaultArguments) return listOf(parameters)
        val optional = parameters.takeLastWhile { it.hasDefault }.size
        return (0..optional).map { parameters.dropLast(it) }
    }

    private fun List<KSValueParameter>.read(): List<Parameter> = map {
        if (it.isVararg) throw Unsupported("a vararg")
        val type = it.type.resolve().let { t -> if (t.isFunctionType || t.isSuspendFunctionType) throw Unsupported("a function as a parameter") else t.expanded() }
        if (type.isFunctionType || type.isSuspendFunctionType) throw Unsupported("a function as a parameter")
        Parameter(it.name?.asString() ?: "arg", type)
    }

    private fun KSFunctionDeclaration.annotated(vararg names: String): Boolean =
        has(*names) || (findOverridee() as? KSFunctionDeclaration)?.has(*names) == true

    private fun attempt(what: String, write: (StringBuilder) -> Unit, out: StringBuilder) {
        val one = StringBuilder()
        try {
            write(one)
            // With default arguments, a shorter call may be one the module already has.
            val head = Regex("(?:func|init)[^\\n]*\\)").find(one)?.value
            if (head != null && head in out) return
            out.append(one)
        } catch (e: Unsupported) {
            skip(what, e.message!!)
        }
    }

    private fun member(out: StringBuilder, indent: String, d: KSFunctionDeclaration, receiver: Receiver, declaration: String, where: String) {
        val name = functionName(d)
        val what = "$where.${d.simpleName.asString()}(${d.parameters.joinToString { it.name?.asString() ?: "" }})"
        if (d.hidden()) return
        for (list in variants(d.parameters)) attempt(what, { o ->
            if (d.typeParameters.isNotEmpty()) throw Unsupported("a generic function")
            if (d.extensionReceiver != null) throw Unsupported("an extension inside a class")
            val returns = (d.returnType ?: throw Unsupported("no return type")).resolve().expanded()
            val parameters = list.read()
            function(
                o, indent, declaration, name, receiver, parameters, returns,
                suspends = Modifier.SUSPEND in d.modifiers, native = d.annotated("NativeCoroutines"),
                throws = d.annotated("Throws"), property = false,
                call = { a -> "${receiver.kotlin}.`${d.simpleName.asString()}`(${a.zip(list).joinToString { (v, p) -> "${p.name!!.asString()} = $v" }})" },
            )
        }, out)
    }

    private fun property(out: StringBuilder, indent: String, d: KSPropertyDeclaration, receiver: Receiver, declaration: String, where: String) {
        if (d.hidden()) return
        attempt("$where.${d.simpleName.asString()}", { o ->
            if (d.extensionReceiver != null) throw Unsupported("an extension property")
            val type = d.type.resolve().expanded()
            val native = d.has("NativeCoroutines")
            val name = propertyName(d.simple())
            val of = "${receiver.kotlin}.`${d.simpleName.asString()}`"
            function(o, indent, declaration, name, receiver, emptyList(), type, suspends = false, native = native, throws = false, property = true, call = { of })
            val settable = d.isMutable && d.setter?.modifiers.orEmpty().none { it in setOf(Modifier.PRIVATE, Modifier.INTERNAL, Modifier.PROTECTED) }
            if (settable && !native) {
                val value = Parameter("newValue", type)
                arguments(receiver, listOf(value))
                val symbol = thunk("set_$name", receiver, listOf(value), null, true, "", "") { a -> "$of = ${a[0]}" }
                // The getter is the last thing written: its closing brace makes room for the setter.
                val getter = o.toString()
                val open = getter.indexOf(" {\n") + 3
                o.setLength(0)
                o.append(getter, 0, open).append("$indent    get {\n").append(getter.substring(open, getter.trimEnd().length - 1).trimEnd()).append("\n$indent    }\n")
                    .append("$indent    set { $symbol(${arguments(receiver, listOf(value))}) }\n$indent}\n")
            }
        }, out)
    }

    // --- Classes ----------------------------------------------------------------------------------

    private fun proxy(d: KSClassDeclaration) = "Kotlin_" + d.swiftName().replace('.', '_')

    private fun classDeclaration(d: KSClassDeclaration) {
        val full = d.qualifiedName!!.asString()
        val swiftFull = d.swiftName()
        val parent = d.outer()
        val i = if (parent != null) "    " else ""
        val body = StringBuilder()
        val inside = "$i    "
        val self = Receiver("it", "self.handle", full)
        val isObject = d.classKind == ClassKind.OBJECT
        val isEnum = d.classKind == ClassKind.ENUM_CLASS

        if (d.classKind == ClassKind.INTERFACE) return interfaceDeclaration(d)

        if (isObject) {
            val symbol = thunk("${d.simpleName.asString()}_shared", null, emptyList(), null, false, "", "") { "return motuGive($full)" }
            body.append("${inside}public static let shared = ${d.ownName()}()\n")
            if (d.isCompanionObject) body.append("${inside}convenience init() { self.init(handle: $symbol()!) }\n")
            else body.append("${inside}public convenience init() { self.init(handle: $symbol()!) }\n")
        }
        if (isEnum) {
            d.declarations.filterIsInstance<KSClassDeclaration>().filter { it.classKind == ClassKind.ENUM_ENTRY }.forEach { e ->
                val symbol = thunk("${d.simpleName.asString()}_${e.simpleName.asString()}", null, emptyList(), null, false, "", "") { "return motuGive($full.${e.simpleName.asString()})" }
                body.append("${inside}public static let ${entryName(e.simpleName.asString())} = ${d.ownName()}(handle: $symbol()!)\n")
            }
            val symbol = thunk("${d.simpleName.asString()}_entries", null, emptyList(), null, false, "", "") { "return motuGive($full.entries.toList())" }
            body.append("${inside}public static var entries: [${d.ownName()}] { kList($symbol()!, { i in kObject(i, ${d.ownName()}.self) }) }\n")
        }
        if (d.classKind == ClassKind.CLASS && Modifier.ABSTRACT !in d.modifiers && Modifier.SEALED !in d.modifiers) {
            for (constructor in d.getConstructors().filter { it.isPublic() && !it.hidden() }) {
                for (list in variants(constructor.parameters)) attempt("$full(${constructor.parameters.joinToString { it.name?.asString() ?: "" }})", { o ->
                    val parameters = list.read()
                    signature(parameters); arguments(null, parameters)
                    val symbol = thunk("${d.simpleName.asString()}_init", null, parameters, null, false, "", "") { a -> "return motuGive($full(${a.zip(list).joinToString { (v, p) -> "${p.name!!.asString()} = $v" }}))" }
                    o.append("${inside}public convenience init(${signature(parameters)}) {\n$inside    self.init(handle: $symbol(${arguments(null, parameters)})!)\n$inside}\n")
                }, body)
            }
            if (Modifier.DATA in d.modifiers) d.primaryConstructor?.takeIf { it.isPublic() }?.let { p ->
                attempt("$full.copy", { o ->
                    function(o, inside, "public", "doCopy", self, p.parameters.read(), d.asStarProjectedType(), suspends = false, native = false, throws = false, property = false,
                        call = { a -> "it.copy(${a.joinToString()})" })
                }, body)
            }
        }
        members(body, inside, d, self, "public")
        d.declarations.filterIsInstance<KSClassDeclaration>().firstOrNull { it.isCompanionObject && it.qualifiedName?.asString() in classes }?.let {
            body.append("${inside}public static var companion: ${it.ownName()} { ${it.ownName()}.shared }\n")
        }

        val base = d.exportedSuper()?.swiftName() ?: if (isEnum) "KotlinEnum" else "KotlinBase"
        val conforms = (listOf(base) + d.exportedInterfaces().map { it.swiftName() }).joinToString()
        val open = if (Modifier.OPEN in d.modifiers || Modifier.ABSTRACT in d.modifiers || Modifier.SEALED in d.modifiers) "open" else "public"
        val text = "$i$open class ${escape(d.ownName())}: $conforms {\n$body$i}\n"
        if (parent != null) swift.append("extension ${parent.swiftName()} {\n$text}\n\n") else swift.append(text).append("\n")
    }

    /** A class's functions and properties, less those its exported superclass has: Kotlin dispatches a call itself. */
    private fun members(out: StringBuilder, indent: String, d: KSClassDeclaration, self: Receiver, declaration: String) {
        val full = d.qualifiedName!!.asString()
        val above = d.exportedSuper()
        fun key(f: KSFunctionDeclaration) = f.simpleName.asString() + f.parameters.joinToString { it.name?.asString() ?: "" }
        val inherited = above?.getAllFunctions()?.map(::key)?.toSet().orEmpty()
        val inheritedProperties = above?.getAllProperties()?.map { it.simpleName.asString() }?.toSet().orEmpty()
        val enum = d.classKind == ClassKind.ENUM_CLASS
        d.getAllProperties().filter { it.isPublic() && it.simpleName.asString() !in inheritedProperties && !(enum && it.simpleName.asString() in setOf("name", "ordinal", "entries")) }
            .forEach { property(out, indent, it, self, declaration, full) }
        d.getAllFunctions().filter { f ->
            f.isPublic() && f.simpleName.asString() !in setOf("equals", "hashCode", "toString", "<init>", "clone", "finalize") && key(f) !in inherited &&
                !(enum && f.simpleName.asString() in setOf("compareTo", "valueOf", "values", "getDeclaringClass")) && !Regex("component\\d+").matches(f.simpleName.asString()) &&
                !(Modifier.DATA in d.modifiers && f.simpleName.asString() == "copy")
        }.forEach { member(out, indent, it, self, declaration, full) }
    }

    /** An interface: a protocol, and a class of motu's for an implementation Swift has no class for. */
    private fun interfaceDeclaration(d: KSClassDeclaration) {
        val body = StringBuilder()
        members(body, "    ", d, Receiver("it", "self.handle", d.qualifiedName!!.asString()), "public")
        val requirements = body.lines().filter { it.startsWith("    public ") }.joinToString("") { line ->
            val head = line.removePrefix("    public ").removeSuffix("{").trimEnd()
            "    " + (if (head.startsWith("var ")) "$head { get }" else head) + "\n"
        }
        val above = d.exportedInterfaces().map { it.swiftName() }.ifEmpty { listOf("AnyObject") }.joinToString()
        swift.append("public protocol ${escape(d.simple())}: $above {\n$requirements}\n\n")
        swift.append("public final class ${proxy(d)}: KotlinBase, ${d.swiftName()} {\n$body}\n\n")
    }

    /** A file's own functions and properties: `<File>Kt.name(…)`; an extension of an exported class is its method. */
    private fun fileFacade(name: String, files: List<KSFile>) {
        val body = StringBuilder()
        for (f in files) for (d in f.declarations.filter { it.isPublic() && Modifier.EXPECT !in it.modifiers && !it.hidden() }) {
            val pkg = f.packageName.asString()
            val of = if (pkg.isEmpty()) "" else "$pkg."
            when (d) {
                is KSPropertyDeclaration -> attempt("$of${d.simpleName.asString()}", { o ->
                    if (d.extensionReceiver != null) throw Unsupported("an extension property")
                    function(o, "    ", "public static", propertyName(d.simple()), null, emptyList(), d.type.resolve().expanded(), suspends = false, native = d.has("NativeCoroutines"), throws = false, property = true,
                        call = { "$of${d.simpleName.asString()}" })
                }, body)
                is KSFunctionDeclaration -> {
                    val receiver = d.extensionReceiver?.resolve()
                    val onClass = receiver?.takeIf { !it.isMarkedNullable }?.let { classes[it.declaration.qualifiedName?.asString()] }?.takeIf { it.classKind != ClassKind.INTERFACE }
                    val target = if (onClass != null) StringBuilder() else body
                    val alias = "motuCall$thunks"
                    for (list in variants(d.parameters)) attempt("$of${d.simpleName.asString()}(${d.parameters.joinToString { it.name?.asString() ?: "" }})", { o ->
                        if (d.typeParameters.isNotEmpty()) throw Unsupported("a generic function")
                        val own = list.read()
                        val self = onClass?.let { Receiver("it", "self.handle", it.qualifiedName!!.asString()) }
                        val parameters = if (receiver != null && onClass == null) listOf(Parameter("receiver", receiver.expanded())) + own else own
                        val returns = d.returnType!!.resolve().expanded()
                        function(o, "    ", if (onClass != null) "public" else "public static", functionName(d), self, parameters, returns,
                            suspends = Modifier.SUSPEND in d.modifiers, native = d.has("NativeCoroutines"), throws = d.has("Throws"), property = false, unlabelledFirst = receiver != null && onClass == null,
                            call = { a ->
                                val named = a.drop(if (receiver != null && onClass == null) 1 else 0).zip(list).joinToString { (v, p) -> "${p.name!!.asString()} = $v" }
                                val on = if (receiver == null) "" else if (onClass != null) "it." else "${a[0]}."
                                if (receiver != null) "$on$alias($named)" else "$of${d.simpleName.asString()}($named)"
                            })
                        if (receiver != null && "import $of${d.simpleName.asString()} as $alias" !in imports) imports += "import $of${d.simpleName.asString()} as $alias"
                    }, target)
                    if (onClass != null && target.isNotEmpty()) swift.append("extension ${onClass.swiftName()} {\n$target}\n\n")
                }
                else -> {}
            }
        }
        if (body.isNotEmpty()) swift.append("public final class $name: KotlinBase {\n$body}\n\n")
    }

    /** An extension has no qualified name to call it by: imported under a name of its own. */
    private val imports = mutableListOf<String>()

    /** Which Swift class a Kotlin object is, whatever type it was returned as: the most derived exported one. */
    private fun typeTable() {
        fun depth(d: KSClassDeclaration): Int = d.exportedSuper()?.let { depth(it) + 1 } ?: 0
        val concrete = classes.values.filter { it.classKind != ClassKind.INTERFACE }.sortedByDescending(::depth)
        kt.append("${exported("motu_kt_type")}\nfun motu_kt_type(handle: $handle): Int = when (motuPeek(handle)) {\n")
        concrete.forEachIndexed { i, d -> kt.append("    is ${d.qualifiedName!!.asString()} -> $i\n") }
        kt.append("    is Throwable -> -2\n    else -> -1\n}\n")
        c.append("int32_t motu_kt_type(void *_Nullable handle) MOTU_KMP(motu_kt_type);\n")
        swift.append("func kClass(_ type: Int32) -> KotlinBase.Type? {\n    switch type {\n")
        concrete.forEachIndexed { i, d -> swift.append("    case $i: return ${d.swiftName()}.self\n") }
        swift.append("    case -2: return KotlinThrowable.self\n    default: return nil\n    }\n}\n")
    }

    private val KOTLIN_HEAD get() = """
        |// GENERATED by motu (packages/ios-kmp) from this module's own declarations: do not edit.
        |@file:OptIn(ExperimentalForeignApi::class, ExperimentalNativeApi::class)
        |@file:Suppress("UNCHECKED_CAST", "DEPRECATION", "OPT_IN_USAGE", "OPT_IN_USAGE_ERROR", "FunctionName", "unused", "USELESS_IS_CHECK")
        |
        |import dev.motu.kmp.MotuReport
        |import dev.motu.kmp.motuFlow
        |import dev.motu.kmp.motuGive
        |import dev.motu.kmp.motuPeek
        |import dev.motu.kmp.motuSuspend
        |import dev.motu.kmp.motuTake
        |import dev.motu.kmp.motuThrows
        |import kotlin.experimental.ExperimentalNativeApi
        |import kotlin.native.CName
        |import kotlinx.cinterop.COpaquePointer
        |import kotlinx.cinterop.COpaquePointerVar
        |import kotlinx.cinterop.CPointer
        |import kotlinx.cinterop.ExperimentalForeignApi
        |${imports.joinToString("\n")}
        |
        |""".trimMargin()

    private val WASM_HEAD get() = """
        |// GENERATED by motu (packages/ios-kmp) from this module's own declarations: do not edit.
        |@file:OptIn(kotlin.wasm.ExperimentalWasmInterop::class)
        |@file:Suppress("UNCHECKED_CAST", "DEPRECATION", "OPT_IN_USAGE", "OPT_IN_USAGE_ERROR", "FunctionName", "unused", "USELESS_IS_CHECK")
        |
        |import dev.motu.kmp.MotuReport
        |import dev.motu.kmp.motuFlow
        |import dev.motu.kmp.motuGive
        |import dev.motu.kmp.motuPeek
        |import dev.motu.kmp.motuSuspend
        |import dev.motu.kmp.motuTake
        |import dev.motu.kmp.motuThrows
        |import kotlin.wasm.WasmExport
        |${imports.joinToString("\n")}
        |
        |""".trimMargin()

    private companion object {
        val PRIMITIVES = listOf(
            Primitive("Boolean", "Bool", "bool", "KotlinBoolean", "boolValue"),
            Primitive("Byte", "Int8", "int8_t", "KotlinByte", "int8Value"),
            Primitive("Short", "Int16", "int16_t", "KotlinShort", "int16Value"),
            Primitive("Int", "Int32", "int32_t", "KotlinInt", "int32Value"),
            Primitive("Long", "Int64", "int64_t", "KotlinLong", "int64Value"),
            Primitive("Float", "Float", "float", "KotlinFloat", "floatValue"),
            Primitive("Double", "Double", "double", "KotlinDouble", "doubleValue"),
            Primitive("UByte", "UInt8", "uint8_t", "KotlinUByte", "uint8Value"),
            Primitive("UShort", "UInt16", "uint16_t", "KotlinUShort", "uint16Value"),
            Primitive("UInt", "UInt32", "uint32_t", "KotlinUInt", "uint32Value"),
            Primitive("ULong", "UInt64", "uint64_t", "KotlinULong", "uint64Value"),
            Primitive("Char", "UInt16", "uint16_t", "KotlinChar", "uint16Value"),
        ).associateBy { "kotlin.${it.kotlin}" }
        val ARRAYS = setOf("kotlin.ByteArray", "kotlin.IntArray", "kotlin.FloatArray")
        val OBJECTS = setOf("kotlin.Unit", "kotlin.Throwable") + ARRAYS
        val LISTS = setOf("kotlin.collections.List", "kotlin.collections.Collection", "kotlin.collections.MutableList")
        val SETS = setOf("kotlin.collections.Set", "kotlin.collections.MutableSet")
        val MAPS = setOf("kotlin.collections.Map", "kotlin.collections.MutableMap")
        val FLOWS = setOf("kotlinx.coroutines.flow.Flow", "kotlinx.coroutines.flow.SharedFlow", "kotlinx.coroutines.flow.StateFlow")
        val SWIFT_KEYWORDS = setOf(
            "as", "associatedtype", "break", "case", "catch", "class", "continue", "default", "defer", "deinit", "do", "else", "enum", "extension", "fallthrough",
            "false", "for", "func", "guard", "if", "import", "in", "init", "inout", "internal", "is", "let", "nil", "operator", "private", "protocol", "public", "repeat",
            "rethrows", "return", "self", "static", "struct", "subscript", "super", "switch", "throw", "throws", "true", "try", "typealias", "var", "where", "while",
        )
        const val SWIFT_HEAD = "// GENERATED by motu (packages/ios-kmp) from the app's own Kotlin: do not edit.\nimport CMotuKmp\nimport Foundation\n\n"
        val C_HEAD = """
            |// GENERATED by motu (packages/ios-kmp) from the app's own Kotlin: do not edit.
            |#ifndef MOTU_KMP_H
            |#define MOTU_KMP_H
            |#include "motu_kmp_runtime.h"
            |
            |""".trimMargin()
    }
}
