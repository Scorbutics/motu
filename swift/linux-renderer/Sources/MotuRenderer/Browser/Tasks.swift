#if os(WASI)
@_spi(ExperimentalCustomExecutors) @_spi(ExperimentalScheduling) import _Concurrency

/// The app's tasks, run between the page's requests. A module in a page has no main loop to give a thread
/// to: the runtime's own executor would keep the jobs, and `Task.sleep`'s, until someone ran it for good.
enum Tasks {
    /// Before the first task: the runtime takes its executors once.
    static func install() { _createExecutors(factory: PageExecutors.self) }

    /// Runs the jobs due, those they add included, a bounded number: a task that never waits still lets
    /// the page have its frame. Whether any ran.
    static func drain() -> Bool { PageExecutor.shared.drain() }

    /// Seconds until a job is due; nil when none waits.
    static var next: Double? { PageExecutor.shared.next }
}

private struct PageExecutors: ExecutorFactory {
    static var mainExecutor: any MainExecutor { PageExecutor.shared }
    static var defaultExecutor: any TaskExecutor { PageExecutor.shared }
}

/// One thread, so one executor: the main actor's, and every other task's.
private final class PageExecutor: MainExecutor, TaskExecutor, SchedulingExecutor, @unchecked Sendable {
    static let shared = PageExecutor()

    /// The jobs held, in the order they came, each with the time it is due (nil: now).
    private var jobs: [(job: UnownedJob, due: ContinuousClock.Instant?)] = []

    func enqueue(_ job: consuming ExecutorJob) { jobs.append((UnownedJob(job), nil)) }

    func enqueue<C: Clock>(_ job: consuming ExecutorJob, after delay: C.Duration, tolerance: C.Duration?, clock: C) {
        jobs.append((UnownedJob(job), .now + (delay as? Duration ?? .zero)))
    }

    func enqueue<C: Clock>(_ job: consuming ExecutorJob, at instant: C.Instant, tolerance: C.Duration?, clock: C) {
        jobs.append((UnownedJob(job), .now + (clock.now.duration(to: instant) as? Duration ?? .zero)))
    }

    func drain() -> Bool {
        var ran = false
        for _ in 0 ..< 1000 {
            guard let i = jobs.firstIndex(where: { $0.due.map { $0 <= .now } ?? true }) else { break }
            let job = jobs.remove(at: i).job
            job.runSynchronously(isolatedTo: asUnownedSerialExecutor(), taskExecutor: asUnownedTaskExecutor())
            ran = true
        }
        return ran
    }

    var next: Double? {
        let now = ContinuousClock.now
        return jobs.map { job in job.due.map { max(0, now.duration(to: $0) / .seconds(1)) } ?? 0 }.min()
    }

    // Nothing here runs to an end: the page asks for what is due.
    func run() throws { _ = drain() }
    func runUntil(_ condition: () -> Bool) throws { while !condition(), drain() {} }
    func stop() {}
}
#endif
