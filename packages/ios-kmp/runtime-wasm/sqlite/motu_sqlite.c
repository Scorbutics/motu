// SQLite, unchanged (sqlite.sh fetches it), with what a page has in place of an operating system: memory. Each
// name is one in-memory database, SQLite's own "memdb", gone with the page.
#define SQLITE_OS_OTHER 1
#define SQLITE_THREADSAFE 0
#define SQLITE_OMIT_LOAD_EXTENSION 1
#define SQLITE_OMIT_WAL 1
#define SQLITE_OMIT_DEPRECATED 1
#define SQLITE_OMIT_SHARED_CACHE 1
#define SQLITE_DEFAULT_MEMSTATUS 0
#define SQLITE_TEMP_STORE 3
#define SQLITE_USE_URI 1
#include "sqlite3.c"

#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "motu_sqlite.h"

// The system beneath: a clock and random bytes. No file is ever opened through it.
static int noOpen(sqlite3_vfs *v, const char *n, sqlite3_file *f, int i, int *o) { f->pMethods = 0; return SQLITE_CANTOPEN; }
static int noDelete(sqlite3_vfs *v, const char *n, int s) { return SQLITE_OK; }
static int noAccess(sqlite3_vfs *v, const char *n, int f, int *r) { *r = 0; return SQLITE_OK; }
static int fullPath(sqlite3_vfs *v, const char *n, int size, char *out) { sqlite3_snprintf(size, out, "%s", n); return SQLITE_OK; }
static int randomness(sqlite3_vfs *v, int n, char *out) { arc4random_buf(out, (size_t)n); return n; }
static int noSleep(sqlite3_vfs *v, int us) { return us; }
static int now(sqlite3_vfs *v, sqlite3_int64 *out) {
  struct timespec t;
  clock_gettime(CLOCK_REALTIME, &t);
  *out = 210866760000000LL + (sqlite3_int64)t.tv_sec * 1000 + t.tv_nsec / 1000000;
  return SQLITE_OK;
}
static int nowDays(sqlite3_vfs *v, double *out) { sqlite3_int64 ms; now(v, &ms); *out = ms / 86400000.0; return SQLITE_OK; }
static int lastError(sqlite3_vfs *v, int n, char *out) { return 0; }
int sqlite3_os_init(void) {
  static sqlite3_vfs vfs = { .iVersion = 2, .szOsFile = sizeof(sqlite3_file), .mxPathname = 512, .zName = "page", .xOpen = noOpen, .xDelete = noDelete,
    .xAccess = noAccess, .xFullPathname = fullPath, .xRandomness = randomness, .xSleep = noSleep, .xCurrentTime = nowDays, .xGetLastError = lastError, .xCurrentTimeInt64 = now };
  return sqlite3_vfs_register(&vfs, 1);
}
int sqlite3_os_end(void) { return SQLITE_OK; }

#define EXPORT(name) __attribute__((export_name(#name), used))
EXPORT(motu_sql_alloc) void *motu_sql_alloc(int n) { return malloc(n > 0 ? (size_t)n : 1); }
EXPORT(motu_sql_free) void motu_sql_free(void *p) { free(p); }
EXPORT(motu_sql_open) sqlite3 *motu_sql_open(const char *name) {
  sqlite3 *db = 0;
  char *uri = *name ? sqlite3_mprintf("file:/%w?vfs=memdb", name) : sqlite3_mprintf(":memory:");
  int rc = sqlite3_open_v2(uri, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_URI, 0);
  sqlite3_free(uri);
  if (rc != SQLITE_OK) { sqlite3_close(db); return 0; }
  return db;
}
EXPORT(motu_sql_close) void motu_sql_close(sqlite3 *db) { sqlite3_close_v2(db); }
EXPORT(motu_sql_prepare) sqlite3_stmt *motu_sql_prepare(sqlite3 *db, const char *sql) { sqlite3_stmt *s = 0; return sqlite3_prepare_v2(db, sql, -1, &s, 0) == SQLITE_OK ? s : 0; }
EXPORT(motu_sql_step) int motu_sql_step(sqlite3_stmt *s) { return sqlite3_step(s); }
EXPORT(motu_sql_reset) void motu_sql_reset(sqlite3_stmt *s) { sqlite3_reset(s); sqlite3_clear_bindings(s); }
EXPORT(motu_sql_finalize) void motu_sql_finalize(sqlite3_stmt *s) { sqlite3_finalize(s); }
EXPORT(motu_sql_error) const char *motu_sql_error(sqlite3 *db) { return sqlite3_errmsg(db); }
EXPORT(motu_sql_changes) int motu_sql_changes(sqlite3 *db) { return sqlite3_changes(db); }
EXPORT(motu_sql_bind_null) void motu_sql_bind_null(sqlite3_stmt *s, int i) { sqlite3_bind_null(s, i); }
EXPORT(motu_sql_bind_long) void motu_sql_bind_long(sqlite3_stmt *s, int i, sqlite3_int64 v) { sqlite3_bind_int64(s, i, v); }
EXPORT(motu_sql_bind_double) void motu_sql_bind_double(sqlite3_stmt *s, int i, double v) { sqlite3_bind_double(s, i, v); }
// The text or bytes are the statement's from here: it frees them.
EXPORT(motu_sql_bind_text) void motu_sql_bind_text(sqlite3_stmt *s, int i, char *p, int n) { sqlite3_bind_text(s, i, p, n, free); }
EXPORT(motu_sql_bind_blob) void motu_sql_bind_blob(sqlite3_stmt *s, int i, void *p, int n) { sqlite3_bind_blob(s, i, p, n, free); }
EXPORT(motu_sql_type) int motu_sql_type(sqlite3_stmt *s, int i) { return sqlite3_column_type(s, i); }
EXPORT(motu_sql_long) sqlite3_int64 motu_sql_long(sqlite3_stmt *s, int i) { return sqlite3_column_int64(s, i); }
EXPORT(motu_sql_double) double motu_sql_double(sqlite3_stmt *s, int i) { return sqlite3_column_double(s, i); }
EXPORT(motu_sql_text) const void *motu_sql_text(sqlite3_stmt *s, int i) { return sqlite3_column_text(s, i); }
EXPORT(motu_sql_blob) const void *motu_sql_blob(sqlite3_stmt *s, int i) { return sqlite3_column_blob(s, i); }
EXPORT(motu_sql_bytes) int motu_sql_bytes(sqlite3_stmt *s, int i) { return sqlite3_column_bytes(s, i); }
