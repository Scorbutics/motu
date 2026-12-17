// motu's loader: AOSP's bionic linker, as libhybris carries it for glibc (BSD-2-Clause, fetched and patched by
// loader.sh), and this file — what the linker asks of motu.
//
// The app's .so files name Android's libraries (libc.so, liblog.so, libEGL.so…). Each Android library is
// answered by a HOST one (glibc's libc.so.6, motu's NDK layer, the host's EGL): the linker loads an empty
// stand-in file under the Android name, so its DT_NEEDED and its dlopen() succeed, and a name no library
// loaded here defines is looked up in the host libraries the requester's group stands in for. Before any of
// that, a `bionic_<name>` exported by a library loaded GLOBAL (motu's NDK layer) answers `<name>`: that is
// where bionic's ABI differs from glibc's, and motu's NDK layer says so in bionic's shape.
//
// Resolution order, for each symbol an app library needs:
//   1. bionic_<name>, anywhere global (motu's answers where bionic's ABI differs from glibc's)
//   2. the libraries loaded here, as bionic's linker searches them (its global group, then its local group)
//   3. the host library each stand-in in the requester's group is, in the group's order, then the process
//   4. a function nobody answers: a stub that stops the app, loudly and by name, when it is CALLED
#ifndef _GNU_SOURCE
#define _GNU_SOURCE 1
#endif
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <link.h>
#include <pthread.h>
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#include <string>
#include <unordered_map>
#include <vector>

#include "linker.h"
#include "linker_tls.h"
#include "linker_soinfo.h"
#include "private/bionic_elf_tls.h"
#include "private/bionic_globals.h"

#define EXPORT extern "C" __attribute__((visibility("default")))

extern "C" void android_linker_init(int sdk_version, void* (*get_hooked_symbol)(const char*, const char*),
                                    int enable_linker_gdb_support);
extern "C" void* android_dlopen(const char* filename, int flag);
extern "C" char* android_dlerror();
extern "C" void* android_dlsym(void* handle, const char* symbol);
extern "C" void* android_dlvsym(void* handle, const char* symbol, const char* version);
extern "C" int android_dladdr(const void* addr, Dl_info* info);
extern "C" int android_dlclose(void* handle);
extern "C" int android_dl_iterate_phdr(int (*cb)(dl_phdr_info*, size_t, void*), void* data);
extern "C" void android_get_LD_LIBRARY_PATH(char* buffer, size_t buffer_size);
extern "C" void android_update_LD_LIBRARY_PATH(const char* ld_library_path);
extern "C" void android_set_application_target_sdk_version(uint32_t target);
extern "C" int android_get_application_target_sdk_version();

namespace {

struct Host {
  std::string target;   // what dlopen() is given: a soname the host resolves, or a path
  void* handle = nullptr;
  bool tried = false;
};

// stand-in realpath -> the host library it is
std::unordered_map<std::string, Host> g_hosts;
pthread_mutex_t g_hosts_lock = PTHREAD_MUTEX_INITIALIZER;

void say(const char* what, const char* detail) {
  fprintf(stderr, "motu loader: %s%s%s\n", what, detail ? ": " : "", detail ? detail : "");
}

void* host_handle(Host& h) {
  pthread_mutex_lock(&g_hosts_lock);
  if (!h.tried) {
    h.tried = true;
    h.handle = dlopen(h.target.c_str(), RTLD_NOW | RTLD_LOCAL);
    if (h.handle == nullptr) say("a host library is missing", dlerror());
  }
  pthread_mutex_unlock(&g_hosts_lock);
  return h.handle;
}

Host* host_of(const soinfo* si) {
  if (si == nullptr) return nullptr;
  auto it = g_hosts.find(si->get_realpath());
  return it == g_hosts.end() ? nullptr : &it->second;
}

// 1. bionic's shape, where it is not glibc's.
void* bionic_shaped(const char* sym) {
  // glibc's sigsetjmp is a macro over __sigsetjmp; bionic's is a function. A bionic jmp_buf (88 bytes) holds
  // what glibc's __sigsetjmp writes on x86-64: its registers, the flag and the kernel's 8-byte mask.
  if (strcmp(sym, "sigsetjmp") == 0) return reinterpret_cast<void*>(&__sigsetjmp);
  if (strcmp(sym, "__tls_get_addr") == 0) return reinterpret_cast<void*>(&motu_tls_get_addr);
  char name[512];
  if (snprintf(name, sizeof name, "bionic_%s", sym) >= static_cast<int>(sizeof name)) return nullptr;
  return dlsym(RTLD_DEFAULT, name);
}

// 4. A stub per name that nobody answers: it says which function the app called, then aborts.
[[noreturn]] void unanswered(const char* name) {
  char line[600];
  snprintf(line, sizeof line, "the app called %s, which nothing here implements", name);
  say(line, nullptr);
  abort();
}

void* stub_for(const char* name) {
#if defined(__x86_64__)
  // movabs rdi, name ; movabs rax, unanswered ; jmp rax
  static unsigned char* page = nullptr;
  static size_t used = 0;
  static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
  const size_t size = 24, pageSize = 4096;
  char* kept = strdup(name);
  pthread_mutex_lock(&lock);
  if (page == nullptr || used + size > pageSize) {
    // Written while other stubs on the page may be running: the page is never re-protected.
    void* p = mmap(nullptr, pageSize, PROT_READ | PROT_WRITE | PROT_EXEC, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (p == MAP_FAILED) { pthread_mutex_unlock(&lock); return nullptr; }
    page = static_cast<unsigned char*>(p);
    used = 0;
  }
  unsigned char* code = page + used;
  uint64_t arg = reinterpret_cast<uint64_t>(kept), fn = reinterpret_cast<uint64_t>(&unanswered);
  code[0] = 0x48; code[1] = 0xBF; memcpy(code + 2, &arg, 8);
  code[10] = 0x48; code[11] = 0xB8; memcpy(code + 12, &fn, 8);
  code[20] = 0xFF; code[21] = 0xE0; code[22] = 0xCC; code[23] = 0xCC;
  __builtin___clear_cache(reinterpret_cast<char*>(code), reinterpret_cast<char*>(code + size));
  used += size;
  pthread_mutex_unlock(&lock);
  return code;
#else
  (void)name;
  return nullptr;
#endif
}

void* hooked(const char* sym, const char* requester) {
  (void)requester;
  return bionic_shaped(sym);
}

// ---- ELF TLS: the app's thread_local, by module and offset (the linker numbers the modules) ---------------
struct Block { size_t generation; void* memory; };
struct Blocks { size_t count; Block* blocks; };
pthread_key_t g_tls_key;
pthread_once_t g_tls_once = PTHREAD_ONCE_INIT;

void free_blocks(void* p) {
  Blocks* b = static_cast<Blocks*>(p);
  for (size_t i = 0; i < b->count; i++) free(b->blocks[i].memory);
  free(b->blocks);
  free(b);
}
void make_tls_key() { pthread_key_create(&g_tls_key, free_blocks); }

}  // namespace

extern "C" void* motu_tls_get_addr(const TlsIndex* ti) {
  pthread_once(&g_tls_once, make_tls_key);
  Blocks* b = static_cast<Blocks*>(pthread_getspecific(g_tls_key));
  if (b == nullptr) {
    b = static_cast<Blocks*>(calloc(1, sizeof *b));
    pthread_setspecific(g_tls_key, b);
  }
  size_t index = ti->module_id - 1;
  TlsModules& modules = __libc_shared_globals()->tls_modules;
  pthread_rwlock_rdlock(&modules.rwlock);
  if (index >= modules.module_count) {
    pthread_rwlock_unlock(&modules.rwlock);
    say("a thread_local of a library that is not loaded", nullptr);
    abort();
  }
  const TlsModule module = modules.module_table[index];
  pthread_rwlock_unlock(&modules.rwlock);
  if (index >= b->count) {
    size_t count = index + 8;
    Block* grown = static_cast<Block*>(realloc(b->blocks, count * sizeof *grown));
    memset(grown + b->count, 0, (count - b->count) * sizeof *grown);
    b->blocks = grown;
    b->count = count;
  }
  Block& block = b->blocks[index];
  if (block.memory == nullptr || block.generation != module.first_generation) {
    free(block.memory); // the module this slot held was unloaded: its block is dead
    void* memory = nullptr;
    size_t alignment = module.segment.alignment < sizeof(void*) ? sizeof(void*) : module.segment.alignment;
    if (posix_memalign(&memory, alignment, module.segment.size ? module.segment.size : 1) != 0) abort();
    memcpy(memory, module.segment.init_ptr, module.segment.init_size);
    memset(static_cast<char*>(memory) + module.segment.init_size, 0, module.segment.size - module.segment.init_size);
    block.memory = memory;
    block.generation = module.first_generation;
  }
  return static_cast<char*>(block.memory) + ti->offset;
}

// 3. After the linker's own lookup found nothing.
extern "C" void* motu_host_symbol(const char* sym, const void* local_group, int is_function) {
  void* found = nullptr;
  if (local_group != nullptr) {
    static_cast<const soinfo_list_t*>(local_group)->visit([&](soinfo* si) {
      Host* h = host_of(si);
      if (h != nullptr) {
        void* handle = host_handle(*h);
        if (handle != nullptr) found = dlsym(handle, sym);
      }
      return found == nullptr;
    });
  }
  if (found == nullptr) found = dlsym(RTLD_DEFAULT, sym);
  if (found == nullptr && is_function) found = stub_for(sym);
  return found;
}

// dlsym() found nothing in the libraries loaded here: what bionic's would have found in its libc, libm…
extern "C" void* motu_host_dlsym(const void* handle_soinfo, const char* sym) {
  void* shaped = bionic_shaped(sym);
  if (shaped != nullptr) return shaped;
  const soinfo* si = static_cast<const soinfo*>(handle_soinfo);
  if (si == nullptr) return dlsym(RTLD_DEFAULT, sym);
  // The handle's own library, then what it needs, breadth first: dlsym(handle) searches that tree.
  std::vector<const soinfo*> queue{si};
  for (size_t i = 0; i < queue.size() && i < 256; i++) {
    Host* h = host_of(queue[i]);
    if (h != nullptr) {
      void* handle = host_handle(*h);
      void* found = handle != nullptr ? dlsym(handle, sym) : nullptr;
      if (found != nullptr) return found;
    }
    const_cast<soinfo*>(queue[i])->get_children().for_each([&](soinfo* child) { queue.push_back(child); });
  }
  return nullptr;
}

// ---- What motu's bridge calls, and the app's libdl -------------------------------------------------------

// map: one "android-name host-target" per line. libraryPath: the app's library folders, ':'-separated.
// Returns null when the linker runs, otherwise why it cannot.
EXPORT const char* motu_loader_start(const char* map, const char* libraryPath, int sdk) {
  static bool started = false;
  if (started) return nullptr;
  Dl_info self;
  if (!dladdr(reinterpret_cast<void*>(&motu_loader_start), &self) || !self.dli_fname) return "the loader cannot find itself";
  std::string dir(self.dli_fname);
  dir = dir.substr(0, dir.rfind('/'));
  std::string stub = dir + "/libmotu_stub.so";
  if (access(stub.c_str(), R_OK) != 0) return "the loader's stand-in library (libmotu_stub.so) is missing";

  const char* tmp = getenv("TMPDIR");
  std::string templ = std::string(tmp && *tmp ? tmp : "/tmp") + "/motu-loader-XXXXXX";
  std::vector<char> buf(templ.begin(), templ.end());
  buf.push_back(0);
  if (mkdtemp(buf.data()) == nullptr) return "cannot make the stand-ins' folder";
  std::string standins(buf.data());

  int in = open(stub.c_str(), O_RDONLY | O_CLOEXEC);
  if (in < 0) return "cannot read libmotu_stub.so";
  struct stat st;
  fstat(in, &st);
  std::vector<char> bytes(st.st_size);
  if (pread(in, bytes.data(), bytes.size(), 0) != static_cast<ssize_t>(bytes.size())) { close(in); return "cannot read libmotu_stub.so"; }
  close(in);

  // The stand-in's soname is a placeholder the Android name overwrites: bionic's linker matches an app's
  // symbol versions (LIBC, LIBC_N…) to the DT_NEEDED library by soname.
  static const char kPlaceholder[] = "motu-stub-soname-placeholder-0123456789abcdefghijklmnopqrstuvwxyz";
  size_t at = std::string(bytes.begin(), bytes.end()).find(kPlaceholder);
  if (at == std::string::npos) return "libmotu_stub.so has no soname placeholder";

  const char* line = map;
  while (line && *line) {
    const char* end = strchr(line, '\n');
    std::string entry(line, end ? end - line : strlen(line));
    line = end ? end + 1 : nullptr;
    size_t space = entry.find_first_of(" \t");
    if (entry.empty() || entry[0] == '#' || space == std::string::npos) continue;
    std::string android = entry.substr(0, space);
    std::string target = entry.substr(entry.find_first_not_of(" \t", space));
    if (android.size() >= sizeof kPlaceholder) return "an Android library name is longer than the stand-in's soname";
    std::vector<char> named(bytes);
    memset(named.data() + at, 0, sizeof kPlaceholder - 1);
    memcpy(named.data() + at, android.data(), android.size());
    std::string path = standins + "/" + android;
    int out = open(path.c_str(), O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
    if (out < 0 || write(out, named.data(), named.size()) != static_cast<ssize_t>(named.size())) {
      if (out >= 0) close(out);
      return "cannot write a stand-in library";
    }
    close(out);
    char real[PATH_MAX];
    g_hosts[realpath(path.c_str(), real) ? std::string(real) : path].target = target;
  }

  // The stand-ins first: an Android library is the host's, as on a device it is the system's.
  std::string search = standins + (libraryPath && *libraryPath ? std::string(":") + libraryPath : std::string());
  setenv("HYBRIS_LD_LIBRARY_PATH", search.c_str(), 1);
  if (getenv("MOTU_LOG_LINKER")) setenv("HYBRIS_LD_DEBUG", "3", 1);
  android_linker_init(sdk, hooked, 0);
  // Every library is loaded after startup here, as dlopen()ed ones are on a device: its thread_local lives in
  // dynamic TLS (motu_tls_get_addr), never in the static block a bionic process reserves for its executable.
  linker_finalize_static_tls();
  started = true;
  return nullptr;
}

EXPORT void* bionic_dlopen(const char* filename, int flag) { return android_dlopen(filename, flag); }
EXPORT char* bionic_dlerror() { return android_dlerror(); }
EXPORT void* bionic_dlsym(void* handle, const char* symbol) { return android_dlsym(handle, symbol); }
EXPORT void* bionic_dlvsym(void* handle, const char* symbol, const char* version) {
  return android_dlvsym(handle, symbol, version);
}
EXPORT int bionic_dlclose(void* handle) { return android_dlclose(handle); }
EXPORT void* bionic_android_dlopen_ext(const char* filename, int flag, const void* extinfo) {
  return android_dlopen_ext(filename, flag, static_cast<const android_dlextinfo*>(extinfo));
}
EXPORT void bionic_android_get_LD_LIBRARY_PATH(char* buffer, size_t size) { android_get_LD_LIBRARY_PATH(buffer, size); }
EXPORT void bionic_android_update_LD_LIBRARY_PATH(const char* path) { android_update_LD_LIBRARY_PATH(path); }
EXPORT void bionic_android_set_application_target_sdk_version(uint32_t target) {
  android_set_application_target_sdk_version(target);
}
EXPORT int bionic_android_get_application_target_sdk_version() { return android_get_application_target_sdk_version(); }

// An address in an app library is the linker's to name; any other, glibc's.
EXPORT int bionic_dladdr(const void* addr, Dl_info* info) {
  return android_dladdr(addr, info) ? 1 : dladdr(addr, info);
}

// Every object mapped in the process, as bionic's reports them: the app's libraries (the linker's), then the
// host's (glibc's). The linker's built-in libdl has no program headers: a caller reading the last header of
// every object (Tracy's image cache does) would read before NULL, so it is not reported.
namespace {
struct Walk { int (*callback)(dl_phdr_info*, size_t, void*); void* data; };
int mapped_only(dl_phdr_info* info, size_t size, void* data) {
  Walk* walk = static_cast<Walk*>(data);
  if (info->dlpi_phdr == nullptr || info->dlpi_phnum == 0) return 0;
  return walk->callback(info, size, walk->data);
}
}  // namespace
EXPORT int bionic_dl_iterate_phdr(int (*callback)(dl_phdr_info*, size_t, void*), void* data) {
  Walk walk{callback, data};
  int r = android_dl_iterate_phdr(mapped_only, &walk);
  return r != 0 ? r : dl_iterate_phdr(mapped_only, &walk);
}
