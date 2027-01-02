# Inspect the linked Mach-O layout, including the base from which the
# dynamic loader computes offsets into the thread-local storage template.
$1 == "sectname" { section = $2 }
$1 == "addr" && (section == "__thread_data" || section == "__thread_bss") {
    if ($2 !~ /^0x[[:xdigit:]]+0$/) bad = 1
    found[section] = 1
}
END { exit (bad || !found["__thread_data"] || !found["__thread_bss"]) }
