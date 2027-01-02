// CI only. Exercise std.rt.park_u32_timeout on a matching 32-bit word.
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <time.h>
#include <unistd.h>

extern void park(uintptr_t addr, uint32_t value, uint64_t ns);
extern void wake(uintptr_t addr);

static _Atomic uint32_t word = 7;
static atomic_bool ready;
static const uint64_t ms = 1000000;

static void *notify(void *unused) {
    while (!atomic_load(&ready)) usleep(1000);
    usleep(50000);
    atomic_store(&word, 9);
    wake((uintptr_t)&word);
    return NULL;
}

int main(void) {
    // An accidental untimed wait must fail the test even with no notifier.
    alarm(10);
    uint64_t start = clock_gettime_nsec_np(CLOCK_MONOTONIC);
    errno = 0;
    park((uintptr_t)&word, 7, 50 * ms);
    int error = errno;
    uint64_t elapsed = clock_gettime_nsec_np(CLOCK_MONOTONIC) - start;
    printf("Matching word timeout %llu ns, errno %d, word %u\n", elapsed, error, atomic_load(&word));
    // Unsupported waits can fall back to polling for the same duration.
    if (error != ETIMEDOUT || atomic_load(&word) != 7 || elapsed < 45 * ms || elapsed > 1000 * ms)
        return 1;

    pthread_t thread;
    if (pthread_create(&thread, NULL, notify, NULL)) return 2;
    start = clock_gettime_nsec_np(CLOCK_MONOTONIC);
    atomic_store(&ready, true);
    errno = 0;
    park((uintptr_t)&word, 7, 3000 * ms);
    error = errno;
    elapsed = clock_gettime_nsec_np(CLOCK_MONOTONIC) - start;
    uint32_t observed = atomic_load(&word);
    if (pthread_join(thread, NULL)) return 3;
    printf("Early wake %llu ns, errno %d, word %u\n", elapsed, error, observed);
    return error || observed != 9 || elapsed < 20 * ms || elapsed > 1500 * ms;
}
