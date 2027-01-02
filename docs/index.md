# Editor analysis, project search and Android resources

The router launches `build/analysis` once per request. All three operations
run in Blood. The worker reads one UTF-8 JSON object on stdin and writes
one JSON response on stdout. It needs no Android SDK and does not run
project code. The router supplies the absolute project root in `BS_PROJECT`
and the private window session directory in `BS_SESSION`.

## Build and verify

Follow the [Linux build guide](electron.md) to verify Anomaly Blood v0.0.30.
To rebuild and measure just the analysis worker, run these commands from
the repository root.

```sh
sh build.sh analysis
node --test native/analysis.test.cjs
wc -c build/analysis
RUNS=31 node perf/bench.cjs build/analysis
```

After building all workers, run `node --test tests/native-index.test.cjs`
to exercise the editor session through the router.

## Operations

| Argument | Request fields | Result |
| --- | --- | --- |
| `analyze` | `path`, `text` | `tokens`, `diagnostics`, `symbols` for the current buffer |
| `search` | `query`, `edits` mapping relative paths to unsaved text | `hits`, `skipped` |
| `index` | none | `symbols`, `diagnostics` across saved project files |

A failed request returns an `error` string. Paths use forward slashes and
are relative to the project root. Lines and columns start at 1. Columns
and search lengths count UTF-16 code units. Token ranges use zero-based
UTF-16 offsets with an exclusive end, matching JavaScript string slicing.

`analyze` accepts up to 512 KiB. It highlights Java, Kotlin and XML,
extracts up to 500 symbols and reports lexical errors such as unmatched
delimiters and unterminated strings or comments. It caps lexical diagnostics
at 100. XML also receives a structural check for tag nesting, attributes,
comments, CDATA, entities and supported encodings. The first structural
error leaves partial navigation results available. The checker rejects DTDs
and does not load external entities. The editor flags unbound element and
attribute prefixes at the opening tag. Declarations on that tag and its
ancestors are in scope, and the built-in `xml:` prefix is always available.
Resource indexing accepts fragments with missing prefix declarations so
navigation remains available. The checker does not validate namespace URIs
or schemas or implement the full XML specification.

`search` finds non-overlapping, single-line literal matches. ASCII letters
ignore case and other characters match exactly. An unsaved buffer, even an
empty one, overrides the file on disk for a discovered workspace path.
The worker returns up to 200 hits with line previews of at most 200 Unicode
characters and counts files that could not be read in `skipped`. Files are
streamed through one buffer in project order. A request that runs longer
than its time slice returns `next`. Repeat the request with that value as
`cursor` and the number of hits so far as `found` to continue.

## Android resource navigation and lint

An example `index` response follows.

```json
{
  "symbols": [
    {"path":"res/values/strings.xml","line":2,"column":19,"name":"@string/title","kind":"string"}
  ],
  "diagnostics": [
    {"path":"Main.kt","line":5,"column":9,"message":"Unresolved resource @id/header"}
  ]
}
```

A declaration points to its name. A file resource points to line 1,
column 1. Binary and raw resources participate by filename alone. Check
whether the editor can open the file before navigating.

The scanner recognizes resource filenames, named values, typed items, arrays,
styles, custom view attributes, generated styleable fields and `@+id`
declarations. A hash table collects definitions before checking XML
`@type/name` and `?attr/name` references and unqualified Java and Kotlin
`R.type.name` expressions. Duplicate checks use the containing directory,
so different resource configurations and source sets can coexist.
IDs may be reused across layouts. Invalid names, incomplete references,
malformed XML, sources over 512 KiB, invalid UTF-8 and embedded NULs
produce diagnostics.

The index treats the project as a single resource namespace. Gradle variants,
dependencies, generated resources and package-qualified names are outside
its scope. A dependency can supply a name reported as unresolved. Kotlin
string templates, import aliases and data binding expressions are not
evaluated. Use the Android build for authoritative validation.

## Large projects

No operation is limited by the number of files. The workspace walk lists one
folder at a time in byte order: files first, then subfolders. It skips
symlinks, hidden folders, `build`, `node_modules`, `dist` and `__pycache__`.
Outside a `src` folder it also leaves out `out`, `target`, `bin`, `obj`,
`captures`, `Pods`, `DerivedData` and `venv`. A `.bloodroidignore` file in
the project root lists further folder names or project-relative paths, one
per line. A line starting with `!` lists a folder again.

The index is stored in `BS_DATA/index/<project hash>` and survives restarts.
It holds one record per folder with each file's stamp (identity, size,
modification and change time), its resource facts and its declarations. It
never holds source text. A pass compares stamps and reads only files that
changed, appeared or moved. Records of deleted folders are removed. The
project-wide results are then relinked from the records in two streaming
passes, so a change in one file updates diagnostics in other files.

Each `index` request does a bounded step. A step ends after 250 ms or when
the worker reaches 96 MiB, and saves a cursor. Until the pass is complete
the response carries `"pending": {"phase", "files", "total"}` next to the
previous result. Send `"progress": true` to receive the progress alone.
Studio repeats the request in the background and shows the progress in the
status bar, so a project can be edited while it is indexed. A project of
ordinary size completes in the first request. Two windows on one project
share the store, and a lock keeps a single pass running. The other window
receives `"busy": true` in `pending` and asks again after a pause.

A complete response holds at most 5,000 symbols and 2,000 diagnostics. When
more exist it adds `"truncated": true` and the `total` counts. `index` with
a `query` returns up to 300 resource symbols whose name contains it.

Java and Kotlin actions scan the whole project in memory while its sources
fit in 8 MiB and 10,000 files. Beyond that they read the open documents in
full and load other declarations from the index by package: the package of
the document, its imports and its qualified names. Import suggestions and
the symbol list come from a sorted list of top-level declarations.
References and rename then read every source that mentions the name. These
results reflect the last completed index pass for files that are not open.

## Local measurements

The optimized Linux x86-64 executable was 219,896 bytes for all three
operations combined. A 512 KiB plain document used about 2.2 MiB peak RSS.
These are local measurements from a busy shared build host.

The timings below predate the editor prefix check. The 31 runs included process
launch, JSON input and output, and exit. The project had 128 layouts and
one Java file. The cold case cleared the session cache before each run.

| Operation | Median |
| --- | ---: |
| Analyze Java with 128 methods | 16.04 ms |
| Analyze XML with 96 text views | 7.53 ms |
| Search for a class name | 27.47 ms |
| Index from scratch | 35.20 ms |
| Index unchanged files | 4.68 ms |

A second local comparison used 500 Java files, 500 layouts and one values
file with 500 strings. The two builds alternated execution order for nine
runs per case. Their JSON responses matched byte for byte. On unchanged
files, collecting stamps during traversal reduced Linux `openat` calls
from 9,526 to 16. Wall times varied with host load and include process
launch and reading the JSON output.

| Index operation | Separate stamp lookup | Stamps from traversal |
| --- | ---: | ---: |
| Cold session | 979.71 ms | 822.17 ms |
| Unchanged files | 230.53 ms | 51.82 ms |
| Change one Java reference | 144.73 ms | 62.55 ms |
| Shift 500 value declarations by one line | 310.29 ms | 145.98 ms |
