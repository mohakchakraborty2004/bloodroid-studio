# op 1 compares 32 bits and waits. 0x100 wakes every waiter.
# std.rt.futex passes a numeric address and relative nanoseconds (clock 32).
# Preserve the return value and errno for its timeout and interruption checks.
# See xnu/bsd/sys/ulock.h and xnu/bsd/kern/sys_ulock.c.
# Blood 0.0.30 rejects --opt=z with --emit=ir. Match the size attributes
# from compiler/emit/cc/ir.blood here. Clang -Oz expects them in LLVM input.
/^attributes #[06] = { / {
    /optnone/! {
        / minsize /!s/= { /= { minsize /
        / optsize /!s/= { /= { optsize /
    }
}
/^define / {
    /optnone/! {
        s/ align 64 #/ #/
        / #[06] {$/ {
            s/ inlinehint / /
            s/ alwaysinline / /
        }
    }
}
/ call fastcc /s/) alwaysinline/)/
s/\(%[a-z0-9_]*\) = call i32 (i64, i64, i64, i32, i32, i64) @os_sync_wait_on_address_with_timeout(i64 \(%[a-z0-9_]*\), i64 \(%[a-z0-9_]*\), i64 4, i32 0, i32 32, i64 \(%[a-z0-9_]*\))/\1_addr = inttoptr i64 \2 to ptr\
  \1 = call i32 @__ulock_wait2(i32 1, ptr \1_addr, i64 \3, i64 \4, i64 0)/
s/^declare i32 @os_sync_wait_on_address_with_timeout(i64, i64, i64, i32, i32, i64)/declare i32 @__ulock_wait2(i32, ptr, i64, i64, i64)/
s/call i32 @os_sync_wait_on_address(ptr \(%[a-z0-9_]*\), i64 \(%[a-z0-9_]*\), i64 4, i32 0)/call i32 @__ulock_wait2(i32 1, ptr \1, i64 \2, i64 0, i64 0)/
s/call i32 @os_sync_wake_by_address_all(ptr \(%[a-z0-9_]*\), i64 4, i32 0)/call i32 @__ulock_wake(i32 257, ptr \1, i64 0)/
s/call i32 @os_sync_wake_by_address_any(ptr \(%[a-z0-9_]*\), i64 4, i32 0)/call i32 @__ulock_wake(i32 1, ptr \1, i64 0)/
s/^declare i32 @os_sync_wait_on_address(.*)/declare i32 @__ulock_wait2(i32, ptr, i64, i64, i64)/
s/^declare i32 @os_sync_wake_by_address_[a-z]*(.*)/declare i32 @__ulock_wake(i32, ptr, i64)/
