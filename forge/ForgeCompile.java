// The code stage of the direct build in one request: Kotlin, Java and DEX.
// Everything it keeps between builds lives in one state directory per
// project. Removing that directory only costs one full compilation.
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.CRC32;
import java.util.concurrent.TimeUnit;
import java.util.zip.Deflater;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;

public final class ForgeCompile implements ForgeHelper.Op {
    private static void clear(Path dir) throws IOException {
        if (!Files.exists(dir)) return;
        try (var walk = Files.walk(dir)) {
            for (Path path : (Iterable<Path>) walk.sorted(Comparator.reverseOrder())::iterator) Files.delete(path);
        }
    }

    private static void add(MessageDigest digest, String text) {
        digest.update(text.getBytes(StandardCharsets.UTF_8));
        digest.update((byte) 0);
    }

    private static String hex(MessageDigest digest) { return HexFormat.of().formatHex(digest.digest()); }

    private static void stamp(MessageDigest digest, String file) throws IOException {
        Path path = Path.of(file);
        add(digest, file);
        // Class directories of other modules change all the time. The Kotlin
        // class path snapshot and the DEX index follow their content.
        if (!Files.isRegularFile(path)) return;
        BasicFileAttributes info = Files.readAttributes(path, BasicFileAttributes.class);
        add(digest, info.size() + " " + info.lastModifiedTime().toMillis() + " " + info.fileKey());
    }

    // Generated sources arrive in a new temporary directory on every build.
    // The compilers need stable paths and untouched files when nothing changed.
    private static final java.util.regex.Pattern PACKAGE = java.util.regex.Pattern.compile("(?m)^\\s*package\\s+([\\w.]+)\\s*;");

    private static List<String> mirror(Path from, List<String> loose, Path to) throws IOException {
        List<String> files = new ArrayList<>();
        Map<String, Path> wanted = new HashMap<>();
        for (String name : loose) {
            Path file = Path.of(name);
            java.util.regex.Matcher declared = PACKAGE.matcher(Files.readString(file));
            wanted.put((declared.find() ? declared.group(1).replace('.', '/') + "/" : "") + file.getFileName(), file);
        }
        if (from != null && Files.isDirectory(from)) {
            try (var walk = Files.walk(from)) {
                for (Path file : (Iterable<Path>) walk.sorted()::iterator) {
                    if (!Files.isRegularFile(file) || !file.toString().endsWith(".java")) continue;
                    // A restored R.java sits in another folder than a fresh one.
                    // The package decides the place, so the compilers see one path.
                    java.util.regex.Matcher declared = PACKAGE.matcher(Files.readString(file));
                    String folder = declared.find() ? declared.group(1).replace('.', '/') + "/" : "";
                    wanted.put(folder + file.getFileName(), file);
                }
            }
        }
        if (Files.isDirectory(to)) {
            try (var walk = Files.walk(to)) {
                for (Path file : (Iterable<Path>) walk.sorted(Comparator.reverseOrder())::iterator) {
                    if (Files.isRegularFile(file) && !wanted.containsKey(to.relativize(file).toString())) Files.delete(file);
                }
            }
        }
        for (Map.Entry<String, Path> entry : new java.util.TreeMap<>(wanted).entrySet()) {
            Path target = to.resolve(entry.getKey());
            byte[] data = Files.readAllBytes(entry.getValue());
            if (!Files.isRegularFile(target) || !java.util.Arrays.equals(data, Files.readAllBytes(target))) {
                Files.createDirectories(target.getParent());
                Files.write(target, data);
            }
            files.add(target.toString());
        }
        return files;
    }

    // What javac can observe of a compiled class: its shape, never its code.
    // A Kotlin edit inside a function body leaves this unchanged.
    private static final Map<String, String[]> SHAPES = new HashMap<>();

    private static void shape(MessageDigest digest, byte[] data) throws IOException {
        DataInputStream in = new DataInputStream(new java.io.ByteArrayInputStream(data));
        in.readInt(); in.readInt();
        int count = in.readUnsignedShort();
        Object[] pool = new Object[count];
        for (int i = 1; i < count; i++) {
            int tag = in.readUnsignedByte();
            switch (tag) {
                case 1 -> pool[i] = in.readUTF();
                case 3, 4 -> pool[i] = tag + ":" + in.readInt();
                case 5, 6 -> { pool[i] = tag + ":" + in.readLong(); i++; }
                case 7, 8, 16, 19, 20 -> pool[i] = new int[] {in.readUnsignedShort()};
                case 9, 10, 11, 12, 17, 18 -> in.readInt();
                case 15 -> { in.readByte(); in.readShort(); }
                default -> throw new IOException("Unknown constant " + tag);
            }
        }
        java.util.function.IntFunction<String> text = index -> {
            Object value = pool[index];
            if (value instanceof int[]) value = pool[((int[]) value)[0]];
            return String.valueOf(value);
        };
        add(digest, in.readUnsignedShort() + " " + text.apply(in.readUnsignedShort()) + " " + text.apply(in.readUnsignedShort()));
        for (int n = in.readUnsignedShort(); n > 0; n--) add(digest, text.apply(in.readUnsignedShort()));
        // Fields, methods, then the attributes of the class itself.
        for (int group = 0; group < 3; group++) {
            int members = group == 2 ? 1 : in.readUnsignedShort();
            for (int m = 0; m < members; m++) {
                MessageDigest part = group == 2 ? digest : sha();
                boolean hidden = false;
                if (group != 2) {
                    int access = in.readUnsignedShort();
                    hidden = (access & 2) != 0;
                    add(part, group + " " + access + " " + text.apply(in.readUnsignedShort()) + " " + text.apply(in.readUnsignedShort()));
                }
                for (int a = in.readUnsignedShort(); a > 0; a--) {
                    String name = text.apply(in.readUnsignedShort());
                    byte[] body = new byte[in.readInt()];
                    in.readFully(body);
                    DataInputStream value = new DataInputStream(new java.io.ByteArrayInputStream(body));
                    switch (name) {
                        case "Code", "LineNumberTable", "LocalVariableTable", "LocalVariableTypeTable", "StackMapTable", "SourceFile",
                             "SourceDebugExtension", "RuntimeVisibleAnnotations", "RuntimeInvisibleAnnotations", "RuntimeVisibleParameterAnnotations",
                             "RuntimeInvisibleParameterAnnotations", "RuntimeVisibleTypeAnnotations", "RuntimeInvisibleTypeAnnotations",
                             "BootstrapMethods", "MethodParameters", "EnclosingMethod", "NestHost", "NestMembers", "Synthetic", "Deprecated" -> {}
                        case "ConstantValue", "Signature" -> add(part, name + " " + text.apply(value.readUnsignedShort()));
                        case "Exceptions" -> { for (int n = value.readUnsignedShort(); n > 0; n--) add(part, "throws " + text.apply(value.readUnsignedShort())); }
                        case "InnerClasses" -> {
                            for (int n = value.readUnsignedShort(); n > 0; n--) {
                                int inner = value.readUnsignedShort(), outer = value.readUnsignedShort(), simple = value.readUnsignedShort();
                                add(part, "inner " + text.apply(inner) + " " + (outer == 0 ? "" : text.apply(outer)) + " " + (simple == 0 ? "" : text.apply(simple)) + " " + value.readUnsignedShort());
                            }
                        }
                        // Anything unknown counts as shape. That can only cause extra work.
                        default -> { add(part, name); part.update(body); }
                    }
                }
                if (group != 2 && !hidden) digest.update(part.digest());
            }
        }
    }

    private static MessageDigest sha() {
        try { return MessageDigest.getInstance("SHA-256"); } catch (Exception e) { throw new IllegalStateException(e); }
    }

    private static String shapes(Path dir) throws IOException {
        MessageDigest all = sha();
        if (!Files.isDirectory(dir)) return "";
        try (var walk = Files.walk(dir)) {
            for (Path file : (Iterable<Path>) walk.sorted()::iterator) {
                if (!file.toString().endsWith(".class") || !Files.isRegularFile(file)) continue;
                BasicFileAttributes info = Files.readAttributes(file, BasicFileAttributes.class);
                String mark = info.size() + " " + info.lastModifiedTime().to(TimeUnit.NANOSECONDS);
                String[] known = SHAPES.get(file.toString());
                if (known == null || !known[0].equals(mark)) {
                    MessageDigest one = sha();
                    shape(one, Files.readAllBytes(file));
                    known = new String[] {mark, hex(one)};
                    if (SHAPES.size() > 50000) SHAPES.clear();
                    SHAPES.put(file.toString(), known);
                }
                add(all, dir.relativize(file) + " " + known[1]);
            }
        }
        return hex(all);
    }

    private static String javac(List<String> sources, List<String> options, Path out) throws IOException {
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) throw new IllegalStateException("The helper needs a JDK to compile Java");
        Path stage = out.resolveSibling(out.getFileName() + ".new");
        clear(stage);
        Files.createDirectories(stage);
        List<String> all = new ArrayList<>(options);
        all.add("-d"); all.add(stage.toString());
        DiagnosticCollector<JavaFileObject> found = new DiagnosticCollector<>();
        boolean ok;
        try (StandardJavaFileManager files = compiler.getStandardFileManager(found, Locale.ROOT, StandardCharsets.UTF_8)) {
            ok = compiler.getTask(null, files, found, all, null, files.getJavaFileObjectsFromStrings(sources)).call();
        }
        StringBuilder errors = new StringBuilder(), warnings = new StringBuilder();
        for (Diagnostic<? extends JavaFileObject> d : found.getDiagnostics()) {
            boolean error = d.getKind() == Diagnostic.Kind.ERROR;
            if (!error && d.getKind() != Diagnostic.Kind.WARNING && d.getKind() != Diagnostic.Kind.MANDATORY_WARNING) continue;
            StringBuilder target = error ? errors : warnings;
            if (target.length() > 32768) continue;
            if (d.getSource() != null) target.append(Path.of(d.getSource().toUri())).append(':').append(d.getLineNumber()).append(": ");
            target.append(error ? "error: " : "warning: ").append(d.getMessage(Locale.ROOT)).append('\n');
        }
        if (!ok) {
            clear(stage);
            throw new IllegalStateException(errors.length() == 0 ? "javac failed" : errors.toString().trim());
        }
        clear(out);
        Files.move(stage, out, StandardCopyOption.ATOMIC_MOVE);
        return warnings.toString();
    }

    // A ZIP entry as compressed bytes plus what the headers need.
    private record Entry(String name, long crc, int size, byte[] packed) {}

    private static Entry pack(String name, byte[] data) {
        CRC32 crc = new CRC32();
        crc.update(data);
        Deflater deflater = new Deflater(6, true);
        deflater.setInput(data);
        deflater.finish();
        ByteArrayOutputStream out = new ByteArrayOutputStream(data.length / 2 + 64);
        byte[] buffer = new byte[65536];
        while (!deflater.finished()) out.write(buffer, 0, deflater.deflate(buffer));
        deflater.end();
        return new Entry(name, crc.getValue(), data.length, out.toByteArray());
    }

    private static void le(OutputStream out, long value, int bytes) throws IOException {
        for (int i = 0; i < bytes; i++) out.write((int) (value >>> (8 * i)) & 255);
    }

    private static void zip(Path target, List<Entry> entries) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ByteArrayOutputStream directory = new ByteArrayOutputStream();
        for (Entry entry : entries) {
            byte[] name = entry.name.getBytes(StandardCharsets.UTF_8);
            int offset = out.size();
            for (int pass = 0; pass < 2; pass++) {
                OutputStream to = pass == 0 ? out : directory;
                le(to, pass == 0 ? 0x04034b50 : 0x02014b50, 4);
                if (pass == 1) le(to, 20, 2);
                le(to, 20, 2); le(to, 0, 2); le(to, 8, 2);
                // A fixed date keeps equal inputs byte-for-byte equal.
                le(to, 0, 2); le(to, 0x21, 2);
                le(to, entry.crc, 4); le(to, entry.packed.length, 4); le(to, entry.size, 4);
                le(to, name.length, 2); le(to, 0, 2);
                if (pass == 1) { le(to, 0, 2); le(to, 0, 2); le(to, 0, 2); le(to, 0, 4); le(to, offset, 4); }
                to.write(name);
            }
            out.write(entry.packed);
        }
        int start = out.size();
        out.write(directory.toByteArray());
        le(out, 0x06054b50, 4); le(out, 0, 2); le(out, 0, 2);
        le(out, entries.size(), 2); le(out, entries.size(), 2);
        le(out, directory.size(), 4); le(out, start, 4); le(out, 0, 2);
        Files.write(target, out.toByteArray());
    }

    private static Entry stored(Path file, String name) throws IOException {
        // name.z holds the compressed bytes after the CRC and size of what
        // they were made from. Times are not trusted: a file system may keep
        // one second for two builds.
        byte[] plain = Files.readAllBytes(file);
        CRC32 crc = new CRC32();
        crc.update(plain);
        Path cache = file.resolveSibling(file.getFileName() + ".z");
        if (Files.isRegularFile(cache)) {
            byte[] data = Files.readAllBytes(cache);
            if (data.length >= 12) {
                java.nio.ByteBuffer head = java.nio.ByteBuffer.wrap(data);
                if (head.getLong() == crc.getValue() && head.getInt() == plain.length) {
                    return new Entry(name, crc.getValue(), plain.length, java.util.Arrays.copyOfRange(data, 12, data.length));
                }
            }
        }
        Entry entry = pack(name, plain);
        java.nio.ByteBuffer data = java.nio.ByteBuffer.allocate(12 + entry.packed.length);
        data.putLong(entry.crc).putInt(entry.size).put(entry.packed);
        Path part = cache.resolveSibling(cache.getFileName() + ".part");
        Files.write(part, data.array());
        Files.move(part, cache, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        return entry;
    }

    // Content digests of the sources a processor last saw. Returns the files
    // that are new or different in [0] and the ones that are gone in [1].
    private static List<List<String>> changes(Path index, List<String> files, StringBuilder next) throws IOException {
        Map<String, String> old = new HashMap<>();
        if (Files.isRegularFile(index)) {
            for (String line : Files.readAllLines(index)) {
                int tab = line.indexOf('\t');
                if (tab > 0) old.put(line.substring(tab + 1), line.substring(0, tab));
            }
        }
        List<String> modified = new ArrayList<>();
        for (String file : files) {
            String hash = HexFormat.of().formatHex(sha().digest(Files.readAllBytes(Path.of(file))));
            next.append(hash).append('\t').append(file).append('\n');
            if (!hash.equals(old.remove(file))) modified.add(file);
        }
        return List.of(modified, new ArrayList<>(old.keySet()));
    }

    private static List<String> list(Path dir, String suffix) throws IOException {
        List<String> found = new ArrayList<>();
        if (!Files.isDirectory(dir)) return found;
        try (var walk = Files.walk(dir)) {
            for (Path file : (Iterable<Path>) walk.sorted()::iterator) {
                if (Files.isRegularFile(file) && file.toString().endsWith(suffix)) found.add(file.toString());
            }
        }
        return found;
    }

    // KSP runs as its own short process, the way its command-line tool is
    // meant to run. It starts only when a source changed and is told which
    // ones, so it processes those and what depends on them.
    private static String ksp(List<String> args, Path state, List<String> kotlin, List<String> java, List<String> roots) throws Exception {
        Path dir = state.resolve("ksp");
        Path index = dir.resolve("sources.index");
        List<String> sources = new ArrayList<>(kotlin);
        sources.addAll(java);
        StringBuilder next = new StringBuilder();
        boolean known = Files.isRegularFile(index);
        List<List<String>> delta = changes(index, sources, next);
        String note;
        if (known && delta.get(0).isEmpty() && delta.get(1).isEmpty()) {
            note = "KSP unchanged";
        } else {
            if (!known) clear(dir);
            // KSP expects empty output folders. It writes what it generates now
            // and restores what unchanged sources produced from its own backup.
            for (String name : new String[] {"kotlin", "java", "classes", "resources"}) clear(dir.resolve(name));
            Files.createDirectories(dir.resolve("caches"));
            Files.deleteIfExists(index);
            String separator = File.pathSeparator;
            List<String> libraries = new ArrayList<>(ForgeHelper.all(args, "boot"));
            libraries.addAll(ForgeHelper.all(args, "cp"));
            long heap = Math.min(Runtime.getRuntime().maxMemory() >> 20, Long.parseLong(ForgeHelper.or(args, "kspheap", "512")));
            List<String> command = new ArrayList<>(List.of(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
                "-Xmx" + heap + "m", "-Xss4m", "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1", "-Djava.awt.headless=true",
                "-cp", String.join(separator, ForgeHelper.all(args, "ksp")), "com.google.devtools.ksp.cmdline.KSPJvmMain",
                "-jvm-target=" + ForgeHelper.or(args, "target", "1.8"), "-module-name=" + ForgeHelper.or(args, "module", "app"),
                "-source-roots=" + String.join(separator, kotlin), "-java-source-roots=" + String.join(separator, roots),
                "-project-base-dir=" + ForgeHelper.one(args, "root"), "-output-base-dir=" + dir, "-caches-dir=" + dir.resolve("caches"),
                "-class-output-dir=" + dir.resolve("classes"), "-kotlin-output-dir=" + dir.resolve("kotlin"),
                "-java-output-dir=" + dir.resolve("java"), "-resource-output-dir=" + dir.resolve("resources"),
                "-language-version=" + ForgeHelper.or(args, "language", "2.1"), "-api-version=" + ForgeHelper.or(args, "language", "2.1"),
                "-libraries=" + String.join(separator, libraries), "-incremental=true", "-incremental-log=false"));
            // The first run names every source, so nothing counts as unchanged.
            command.add("-modified-sources=" + String.join(separator, known ? delta.get(0) : sources));
            if (known && !delta.get(1).isEmpty()) command.add("-removed-sources=" + String.join(separator, delta.get(1)));
            List<String> options = ForgeHelper.all(args, "kspopt");
            if (!options.isEmpty()) command.add("-processor-options=" + String.join(separator, options));
            command.add(String.join(separator, ForgeHelper.all(args, "kspproc")));
            Path output = dir.resolve("output.log");
            Process process = new ProcessBuilder(command).redirectErrorStream(true).redirectOutput(output.toFile()).start();
            process.getOutputStream().close();
            if (!process.waitFor(10, TimeUnit.MINUTES)) {
                process.destroyForcibly();
                throw new IllegalStateException("KSP timed out");
            }
            String text = Files.readString(output).trim();
            if (text.length() > 16384) text = text.substring(text.length() - 16384);
            if (process.exitValue() != 0) {
                // 137 and 143 are a killed process, 3 and above a fault in KSP itself.
                if (text.contains("OutOfMemoryError")) throw new IllegalStateException("KSP ran out of memory. Close other programs or raise BS_FORGE_KSP_HEAP_MB.\n" + text);
                throw new IllegalStateException(text.isEmpty() ? "KSP failed with exit code " + process.exitValue() : text);
            }
            Files.writeString(index, next);
            note = known ? "KSP, " + delta.get(0).size() + " changed of " + sources.size() + " sources" : "KSP";
        }
        kotlin.addAll(list(dir.resolve("kotlin"), ".kt"));
        List<String> generated = list(dir.resolve("java"), ".java");
        java.addAll(generated);
        if (!generated.isEmpty()) roots.add(dir.resolve("java").toString());
        return note;
    }

    // kapt for projects that still need it. It generates stubs for every
    // Kotlin file and runs the processors whenever a source changed.
    private static String kapt(List<String> args, Path state, List<String> kotlin, List<String> java, List<String> roots) throws Exception {
        Path dir = state.resolve("kapt");
        Path index = dir.resolve("sources.index");
        List<String> sources = new ArrayList<>(kotlin);
        sources.addAll(java);
        StringBuilder next = new StringBuilder();
        boolean known = Files.isRegularFile(index);
        List<List<String>> delta = changes(index, sources, next);
        String note = "kapt unchanged";
        if (!known || !delta.get(0).isEmpty() || !delta.get(1).isEmpty()) {
            clear(dir);
            Files.createDirectories(dir);
            List<String> request = new ArrayList<>();
            request.add("kapt");
            for (String key : new String[] {"target", "module", "plugin", "karg", "kapt", "kaptproc", "kaptopt"}) {
                for (String value : ForgeHelper.all(args, key)) request.add(key + "=" + value);
            }
            request.add("out=" + dir);
            for (String file : ForgeHelper.all(args, "kimpl")) request.add("impl=" + file);
            for (String file : ForgeHelper.all(args, "boot")) request.add("cp=" + file);
            for (String file : ForgeHelper.all(args, "cp")) request.add("cp=" + file);
            for (String root : roots) request.add("jroot=" + root);
            for (String file : sources) request.add("src=" + file);
            ForgeHelper.tool("ForgeKotlin", "kotlin", ForgeHelper.all(args, "kapi")).run(request);
            Files.writeString(index, next);
            note = "kapt";
        }
        kotlin.addAll(list(dir.resolve("sources"), ".kt"));
        List<String> generated = list(dir.resolve("sources"), ".java");
        java.addAll(generated);
        if (!generated.isEmpty()) roots.add(dir.resolve("sources").toString());
        return note;
    }

    @Override
    public String run(List<String> args) throws Exception {
        Path state = Path.of(ForgeHelper.one(args, "state"));
        Path work = Path.of(ForgeHelper.or(args, "work", state.toString()));
        List<String> classpath = ForgeHelper.all(args, "cp");
        List<String> boot = ForgeHelper.all(args, "boot");
        List<String> kotlin = ForgeHelper.all(args, "kt");
        StringBuilder log = new StringBuilder();

        // A different compiler, library or option starts from nothing.
        MessageDigest digest = sha();
        add(digest, "forge-compile-v1");
        for (String key : new String[] {"stamp", "target", "module", "min", "karg", "jarg", "language", "kspopt", "kaptopt"}) add(digest, key + String.join("\n", ForgeHelper.all(args, key)));
        for (String key : new String[] {"boot", "cp", "plugin", "kimpl", "kapi", "d8", "ksp", "kspproc", "kapt", "kaptproc"}) {
            for (String file : ForgeHelper.all(args, key)) stamp(digest, file);
        }
        String config = hex(digest);
        Path configFile = state.resolve("config");
        boolean fresh = !ForgeHelper.all(args, "clean").isEmpty() || !Files.isRegularFile(configFile) || !Files.readString(configFile).equals(config);
        if (fresh) {
            clear(state);
            Files.createDirectories(state);
            Files.writeString(configFile, config);
        }

        // Libraries are dexed once per set of jars. D8 reads whole jars for
        // it, so it runs before the compilers load and gives its memory back
        // before they start. The build then never holds both at their peak.
        if (!ForgeHelper.all(args, "d8").isEmpty() && !ForgeHelper.all(args, "lib").isEmpty()) {
            Path cache = Path.of(ForgeHelper.one(args, "libdex"));
            if (!Files.isRegularFile(cache.resolve("count"))) {
                List<String> build = new ArrayList<>();
                build.add("libraries");
                build.add("out=" + cache);
                build.add("min=" + ForgeHelper.or(args, "min", "23"));
                for (String file : boot) build.add("boot=" + file);
                for (String file : ForgeHelper.all(args, "lib")) build.add("lib=" + file);
                ForgeHelper.tool("ForgeD8", "d8", ForgeHelper.all(args, "d8")).run(build);
                System.gc();
                log.append("Library DEX built.\n");
            }
        }

        List<String> roots = new ArrayList<>();
        for (String dir : ForgeHelper.all(args, "jroot")) if (Files.isDirectory(Path.of(dir))) roots.add(dir);
        // Kotlin resolves Java sources through source roots only. A Java file
        // named on its own, such as a generated BuildConfig, is placed by its
        // package under a root of its own.
        List<String> javaFiles = new ArrayList<>(), loose = new ArrayList<>();
        for (String file : ForgeHelper.all(args, "java")) {
            boolean rooted = false;
            for (String dir : roots) rooted |= Path.of(file).startsWith(Path.of(dir));
            (rooted ? javaFiles : loose).add(file);
        }
        List<String> gen = ForgeHelper.all(args, "gen");
        javaFiles.addAll(mirror(gen.isEmpty() ? null : Path.of(gen.get(0)), loose, state.resolve("gen")));
        if (Files.isDirectory(state.resolve("gen"))) roots.add(state.resolve("gen").toString());
        if (ForgeHelper.all(args, "kspproc").isEmpty()) {
            clear(state.resolve("ksp"));
        } else {
            long start = System.nanoTime();
            String note = ksp(args, state, kotlin, javaFiles, roots);
            log.append(note).append(" · ").append((System.nanoTime() - start) / 1_000_000).append(" ms\n");
        }
        if (ForgeHelper.all(args, "kaptproc").isEmpty()) {
            clear(state.resolve("kapt"));
        } else {
            long start = System.nanoTime();
            String note = kapt(args, state, kotlin, javaFiles, roots);
            log.append(note).append(" · ").append((System.nanoTime() - start) / 1_000_000).append(" ms\n");
        }

        Path kotlinOut = state.resolve("classes/kotlin");
        Path javaOut = state.resolve("classes/java");
        if (kotlin.isEmpty()) {
            clear(kotlinOut);
            clear(state.resolve("kotlin-ic"));
        } else {
            long start = System.nanoTime();
            List<String> request = new ArrayList<>();
            request.add("kotlin");
            for (String key : new String[] {"root", "snap", "target", "module", "plugin", "karg"}) {
                for (String value : ForgeHelper.all(args, key)) request.add(key + "=" + value);
            }
            request.add("state=" + state);
            request.add("out=" + kotlinOut);
            for (String dir : roots) request.add("jroot=" + dir);
            for (String file : ForgeHelper.all(args, "kimpl")) request.add("impl=" + file);
            for (String file : boot) request.add("cp=" + file);
            for (String file : classpath) request.add("cp=" + file);
            for (String file : kotlin) request.add("src=" + file);
            for (String file : javaFiles) request.add("src=" + file);
            String warnings = ForgeHelper.tool("ForgeKotlin", "kotlin", ForgeHelper.all(args, "kapi")).run(request);
            log.append(fresh ? "Kotlin · " : "Kotlin, changed files only · ").append((System.nanoTime() - start) / 1_000_000).append(" ms\n").append(warnings);
        }

        if (javaFiles.isEmpty()) {
            clear(javaOut);
        } else {
            long start = System.nanoTime();
            // -g keeps local variable names for the debugger.
            List<String> options = new ArrayList<>(List.of("-encoding", "UTF-8", "-proc:none", "-g", "-Xlint:-options"));
            String target = ForgeHelper.or(args, "target", "1.8");
            options.add("-source"); options.add(target.equals("1.8") ? "8" : target);
            options.add("-target"); options.add(target.equals("1.8") ? "8" : target);
            if (!boot.isEmpty()) { options.add("-bootclasspath"); options.add(String.join(File.pathSeparator, boot)); }
            List<String> path = new ArrayList<>();
            if (!kotlin.isEmpty()) path.add(kotlinOut.toString());
            path.addAll(classpath);
            options.add("-classpath"); options.add(String.join(File.pathSeparator, path));
            options.addAll(ForgeHelper.all(args, "jarg"));
            MessageDigest key = sha();
            add(key, String.join("\n", options));
            // Content, not times: an editor or a checkout may keep the time of a changed file.
            for (String file : javaFiles) {
                add(key, file);
                key.update(sha().digest(Files.readAllBytes(Path.of(file))));
            }
            add(key, shapes(kotlinOut));
            for (String entry : classpath) if (Files.isDirectory(Path.of(entry))) add(key, shapes(Path.of(entry)));
            String wanted = hex(key);
            Path keyFile = state.resolve("java.key");
            if (Files.isDirectory(javaOut) && Files.isRegularFile(keyFile) && Files.readString(keyFile).equals(wanted)) {
                log.append("Java unchanged · ").append((System.nanoTime() - start) / 1_000_000).append(" ms\n");
            } else {
                Files.deleteIfExists(keyFile);
                String warnings = javac(javaFiles, options, javaOut);
                Files.writeString(keyFile, wanted);
                log.append("Java · ").append((System.nanoTime() - start) / 1_000_000).append(" ms\n").append(warnings);
            }
        }

        List<String> d8 = ForgeHelper.all(args, "d8");
        if (!d8.isEmpty()) {
            long start = System.nanoTime();
            ForgeHelper.Op tool = ForgeHelper.tool("ForgeD8", "d8", d8);
            List<String> request = new ArrayList<>();
            request.add("app");
            request.add("state=" + state);
            request.add("out=" + work);
            request.add("min=" + ForgeHelper.or(args, "min", "23"));
            request.add("classes=" + kotlinOut);
            request.add("classes=" + javaOut);
            for (String file : boot) request.add("boot=" + file);
            for (String file : classpath) request.add("cp=" + file);
            String done = tool.run(request);
            List<Entry> entries = new ArrayList<>();
            entries.add(stored(state.resolve("dex/classes.dex"), "classes.dex"));
            List<String> libs = ForgeHelper.all(args, "lib");
            if (!libs.isEmpty()) {
                Path cache = Path.of(ForgeHelper.one(args, "libdex"));
                if (!Files.isRegularFile(cache.resolve("count"))) {
                    List<String> build = new ArrayList<>();
                    build.add("libraries");
                    build.add("out=" + cache);
                    build.add("min=" + ForgeHelper.or(args, "min", "23"));
                    for (String file : boot) build.add("boot=" + file);
                    for (String file : libs) build.add("lib=" + file);
                    tool.run(build);
                    log.append("Library DEX built.\n");
                }
                int count = Integer.parseInt(Files.readString(cache.resolve("count")).trim());
                for (int i = 2; i <= count + 1; i++) {
                    String name = "classes" + i + ".dex";
                    entries.add(stored(cache.resolve(name), name));
                    Files.copy(cache.resolve(name), work.resolve(name), StandardCopyOption.REPLACE_EXISTING);
                }
            }
            zip(work.resolve("dex.zip"), entries);
            log.append("DEX, ").append(done).append(" classes · ").append((System.nanoTime() - start) / 1_000_000).append(" ms\n");
        }
        return log.toString();
    }
}
