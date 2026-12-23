@file:OptIn(kotlin.js.ExperimentalWasmJsInterop::class)
@file:Suppress("unused", "ktlint")

package app.cash.sqldelight.driver.native

import app.cash.sqldelight.Query
import app.cash.sqldelight.Transacter
import app.cash.sqldelight.db.QueryResult
import app.cash.sqldelight.db.SqlCursor
import app.cash.sqldelight.db.SqlDriver
import app.cash.sqldelight.db.SqlPreparedStatement
import co.touchlab.sqliter.DatabaseConfiguration
import co.touchlab.sqliter.DatabaseConnection

// SQLDelight's driver for iOS, by its own name and with its own types, for the browser, where its author has
// none that answers at once. The database is SQLite too: it is in the app's module (sqlite/motu_sqlite.c),
// reached through the page (packages/ios-wasm/lagoon/kotlin.js), and kept in memory: a page opens it empty.

@JsFun("(name) => globalThis.motuKmp.sql.open(name)")
private external fun sqlOpen(name: String): Int
@JsFun("(db) => globalThis.motuKmp.sql.close(db)")
private external fun sqlClose(db: Int)
@JsFun("(db, sql) => globalThis.motuKmp.sql.prepare(db, sql)")
private external fun sqlPrepare(db: Int, sql: String): Int
@JsFun("(s) => globalThis.motuKmp.sql.step(s)")
private external fun sqlStep(statement: Int): Int
@JsFun("(s) => globalThis.motuKmp.sql.reset(s)")
private external fun sqlReset(statement: Int)
@JsFun("(s) => globalThis.motuKmp.sql.finalize(s)")
private external fun sqlFinalize(statement: Int)
@JsFun("(db) => globalThis.motuKmp.sql.error(db)")
private external fun sqlError(db: Int): String
@JsFun("(db) => globalThis.motuKmp.sql.changes(db)")
private external fun sqlChanges(db: Int): Int
@JsFun("(s, i) => globalThis.motuKmp.sql.bindNull(s, i)")
private external fun sqlBindNull(statement: Int, index: Int)
@JsFun("(s, i, v) => globalThis.motuKmp.sql.bindLong(s, i, v)")
private external fun sqlBindLong(statement: Int, index: Int, value: Long)
@JsFun("(s, i, v) => globalThis.motuKmp.sql.bindDouble(s, i, v)")
private external fun sqlBindDouble(statement: Int, index: Int, value: Double)
@JsFun("(s, i, v) => globalThis.motuKmp.sql.bindText(s, i, v)")
private external fun sqlBindText(statement: Int, index: Int, value: String)
@JsFun("(s, i, n) => globalThis.motuKmp.sql.bindBlob(s, i, n)")
private external fun sqlBindBlob(statement: Int, index: Int, size: Int): Int
@JsFun("(s, i) => globalThis.motuKmp.sql.isNull(s, i)")
private external fun sqlIsNull(statement: Int, index: Int): Boolean
@JsFun("(s, i) => globalThis.motuKmp.sql.long(s, i)")
private external fun sqlLong(statement: Int, index: Int): Long
@JsFun("(s, i) => globalThis.motuKmp.sql.double(s, i)")
private external fun sqlDouble(statement: Int, index: Int): Double
@JsFun("(s, i) => globalThis.motuKmp.sql.text(s, i)")
private external fun sqlText(statement: Int, index: Int): String
@JsFun("(s, i) => globalThis.motuKmp.sql.blob(s, i)")
private external fun sqlBlob(statement: Int, index: Int): Int
@JsFun("(s, i) => globalThis.motuKmp.sql.bytes(s, i)")
private external fun sqlBytes(statement: Int, index: Int): Int
@JsFun("(p) => globalThis.motuKmp.byte(p)")
private external fun memoryByte(at: Int): Byte
@JsFun("(p, v) => globalThis.motuKmp.setByte(p, v)")
private external fun setMemoryByte(at: Int, value: Byte)

private const val ROW = 100
private const val DONE = 101

private class Statement(private val db: Int, val id: Int) : SqlPreparedStatement, SqlCursor {
    override fun bindBytes(index: Int, bytes: ByteArray?) {
        if (bytes == null) return sqlBindNull(id, index + 1)
        val at = sqlBindBlob(id, index + 1, bytes.size)
        for (i in bytes.indices) setMemoryByte(at + i, bytes[i])
    }
    override fun bindLong(index: Int, long: Long?) = if (long == null) sqlBindNull(id, index + 1) else sqlBindLong(id, index + 1, long)
    override fun bindDouble(index: Int, double: Double?) = if (double == null) sqlBindNull(id, index + 1) else sqlBindDouble(id, index + 1, double)
    override fun bindString(index: Int, string: String?) = if (string == null) sqlBindNull(id, index + 1) else sqlBindText(id, index + 1, string)
    override fun bindBoolean(index: Int, boolean: Boolean?) = bindLong(index, boolean?.let { if (it) 1L else 0L })

    override fun next(): QueryResult<Boolean> = QueryResult.Value(step())
    override fun getString(index: Int): String? = if (sqlIsNull(id, index)) null else sqlText(id, index)
    override fun getLong(index: Int): Long? = if (sqlIsNull(id, index)) null else sqlLong(id, index)
    override fun getDouble(index: Int): Double? = if (sqlIsNull(id, index)) null else sqlDouble(id, index)
    override fun getBoolean(index: Int): Boolean? = getLong(index)?.let { it == 1L }
    override fun getBytes(index: Int): ByteArray? {
        if (sqlIsNull(id, index)) return null
        val at = sqlBlob(id, index)
        return ByteArray(sqlBytes(id, index)) { memoryByte(at + it) }
    }

    fun step(): Boolean = when (sqlStep(id)) {
        ROW -> true
        DONE -> false
        else -> throw IllegalStateException("SQLite: ${sqlError(db)}")
    }
}

/** A database without listeners: what a schema is created and migrated through. */
private open class Connection(protected val db: Int) : SqlDriver, DatabaseConnection {
    private val kept = HashMap<Int, Statement>()
    private val busy = HashSet<Int>()
    private var transaction: Open? = null

    private fun <T> prepared(identifier: Int?, sql: String, use: (Statement) -> T): T {
        // A statement still being read (a query inside a query's rows) is not taken twice.
        val keep = identifier?.takeIf { it !in busy }
        val statement = keep?.let { kept[it] } ?: Statement(db, sqlPrepare(db, sql).also { check(it != 0) { "SQLite: ${sqlError(db)}: $sql" } }).also { if (keep != null) kept[keep] = it }
        if (keep != null) busy += keep
        try {
            return use(statement)
        } finally {
            if (keep != null) { sqlReset(statement.id); busy -= keep } else sqlFinalize(statement.id)
        }
    }

    override fun <R> executeQuery(identifier: Int?, sql: String, mapper: (SqlCursor) -> QueryResult<R>, parameters: Int, binders: (SqlPreparedStatement.() -> Unit)?): QueryResult<R> =
        prepared(identifier, sql) { binders?.invoke(it); QueryResult.Value(mapper(it).value) }

    override fun execute(identifier: Int?, sql: String, parameters: Int, binders: (SqlPreparedStatement.() -> Unit)?): QueryResult<Long> =
        prepared(identifier, sql) { binders?.invoke(it); while (it.step()) { /* a PRAGMA's rows */ }; QueryResult.Value(sqlChanges(db).toLong()) }

    private inner class Open(override val enclosingTransaction: Open?) : Transacter.Transaction() {
        override fun endTransaction(successful: Boolean): QueryResult<Unit> {
            if (enclosingTransaction == null) execute(null, if (successful) "COMMIT" else "ROLLBACK", 0, null)
            transaction = enclosingTransaction
            return QueryResult.Unit
        }
    }

    override fun newTransaction(): QueryResult<Transacter.Transaction> {
        if (transaction == null) execute(null, "BEGIN IMMEDIATE", 0, null)
        return QueryResult.Value(Open(transaction).also { transaction = it })
    }
    override fun currentTransaction(): Transacter.Transaction? = transaction

    override fun addListener(vararg queryKeys: String, listener: Query.Listener) {}
    override fun removeListener(vararg queryKeys: String, listener: Query.Listener) {}
    override fun notifyListeners(vararg queryKeys: String) {}

    private var closed = false
    override fun close() {
        if (closed) return
        closed = true
        kept.values.forEach { sqlFinalize(it.id) }
        kept.clear()
        sqlClose(db)
    }
}

fun wrapConnection(connection: DatabaseConnection, block: (SqlDriver) -> Unit) = block(connection as Connection)

class NativeSqliteDriver private constructor(private val connection: Connection) : SqlDriver by connection {
    constructor(configuration: DatabaseConfiguration) : this(open(configuration))

    private val listeners = LinkedHashMap<String, LinkedHashSet<Query.Listener>>()
    override fun addListener(vararg queryKeys: String, listener: Query.Listener) { queryKeys.forEach { listeners.getOrPut(it) { LinkedHashSet() } += listener } }
    override fun removeListener(vararg queryKeys: String, listener: Query.Listener) { queryKeys.forEach { listeners[it]?.remove(listener) } }
    override fun notifyListeners(vararg queryKeys: String) { queryKeys.flatMap { listeners[it].orEmpty() }.distinct().forEach(Query.Listener::queryResultsChanged) }

    private companion object {
        /** As SQLiter opens one: created, or brought to the version asked, in one transaction. */
        fun open(configuration: DatabaseConfiguration): Connection {
            val db = sqlOpen(configuration.name ?: "")
            check(db != 0) { "SQLite: no database ${configuration.name}" }
            val connection = Connection(db)
            val version = connection.executeQuery(null, "PRAGMA user_version", { c -> c.next(); QueryResult.Value(c.getLong(0)!!.toInt()) }, 0).value
            if (version != configuration.version) {
                connection.execute(null, "BEGIN IMMEDIATE", 0, null)
                try {
                    if (version == 0) configuration.create(connection) else configuration.upgrade(connection, version, configuration.version)
                    connection.execute(null, "PRAGMA user_version = ${configuration.version}", 0, null)
                    connection.execute(null, "COMMIT", 0, null)
                } catch (e: Throwable) {
                    connection.execute(null, "ROLLBACK", 0, null)
                    throw e
                }
            }
            return connection
        }
    }
}
