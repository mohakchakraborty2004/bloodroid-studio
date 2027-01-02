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
