// The release step that runs R8, in a JVM of its own that ends with it.
// It is compiled against the R8 the project's Android plugin pins, so the
// output is what that plugin would write. Arguments are key=value lines in
// the file named on the command line. A key may repeat.
import com.android.tools.r8.AndroidResourceInput;
import com.android.tools.r8.AndroidResourceProvider;
import com.android.tools.r8.ArchiveProgramResourceProvider;
import com.android.tools.r8.ArchiveProtoAndroidResourceConsumer;
import com.android.tools.r8.ArchiveProtoAndroidResourceProvider;
import com.android.tools.r8.ByteDataView;
import com.android.tools.r8.CompilationFailedException;
import com.android.tools.r8.CompilationMode;
import com.android.tools.r8.D8;
import com.android.tools.r8.D8Command;
import com.android.tools.r8.DataDirectoryResource;
import com.android.tools.r8.DataEntryResource;
import com.android.tools.r8.DataResourceConsumer;
import com.android.tools.r8.DataResourceProvider;
import com.android.tools.r8.DexIndexedConsumer;
import com.android.tools.r8.Diagnostic;
import com.android.tools.r8.DiagnosticsHandler;
import com.android.tools.r8.ProgramResource;
import com.android.tools.r8.ProgramResourceProvider;
import com.android.tools.r8.R8;
import com.android.tools.r8.R8Command;
import com.android.tools.r8.ResourceException;
import com.android.tools.r8.ResourcePath;
import com.android.tools.r8.StringConsumer;
import com.android.tools.r8.TextInputStream;
import com.android.tools.r8.TextOutputStream;
import com.android.tools.r8.Version;
import com.android.tools.r8.origin.Origin;
import com.android.tools.r8.origin.PathOrigin;
import com.android.tools.r8.profile.art.ArtProfileBuilder;
import com.android.tools.r8.profile.art.ArtProfileConsumer;
import com.android.tools.r8.profile.art.ArtProfileProvider;
import com.android.tools.r8.startup.StartupProfileBuilder;
import com.android.tools.r8.startup.StartupProfileProvider;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.CRC32;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

public final class ForgeShrink {
    private static List<String> args;

    private static List<String> all(String key) {
        List<String> found = new ArrayList<>();
        for (String arg : args) if (arg.startsWith(key + "=")) found.add(arg.substring(key.length() + 1));
        return found;
    }

    private static String or(String key, String fallback) {
        List<String> found = all(key);
        return found.isEmpty() ? fallback : found.get(0);
    }

    private static String one(String key) {
        String value = or(key, null);
        if (value == null) throw new IllegalArgumentException("Missing " + key);
        return value;
    }

    private static boolean on(String key) { return or(key, "0").equals("1"); }

    private static final class Notes implements DiagnosticsHandler {
        final StringBuffer errors = new StringBuffer();
        @Override public void error(Diagnostic d) { errors.append(where(d)).append(d.getDiagnosticMessage()).append('\n'); }
        @Override public void warning(Diagnostic d) {}
        @Override public void info(Diagnostic d) {}
        private static String where(Diagnostic d) {
            String origin = String.valueOf(d.getOrigin());
            return origin.equals("<unknown>") ? "" : origin + ": ";
        }
    }

    // --- Rules ---------------------------------------------------------------

    private static String text(ZipFile zip, String name) throws IOException {
        ZipEntry entry = zip.getEntry(name);
        if (entry == null) throw new IllegalStateException("The Android plugin has no " + name);
        try (InputStream in = zip.getInputStream(entry)) { return new String(in.readAllBytes(), StandardCharsets.UTF_8); }
    }

    // What getDefaultProguardFile(name) names, from the plugin the project uses.
    private static String defaults(String plugin, String name) throws IOException {
        String base = "com/android/build/gradle/";
        try (ZipFile zip = new ZipFile(plugin)) {
            String head = text(zip, base + "proguard-header.txt");
            String common = text(zip, base + "proguard-common.txt");
            switch (name) {
                case "proguard-android-optimize.txt": return head + "\n" + text(zip, base + "proguard-optimizations.txt") + "\n" + common;
                case "proguard-android.txt":
                    if (number(or("agp", "8"), 0) >= 9) {
                        throw new IllegalStateException("proguard-android.txt is not supported by this Android plugin. Use proguard-android-optimize.txt.");
                    }
                    return head + "\n-dontoptimize\n" + common;
                case "proguard-defaults.txt": return common;
                default: throw new IllegalStateException("Unknown default rules file " + name);
            }
        }
    }

    private static int number(String version, int part) {
        String[] parts = version.split("[^0-9]+");
        try { return part < parts.length ? Integer.parseInt(parts[part]) : 0; } catch (NumberFormatException e) { return 0; }
    }

    private static int compare(String a, String b) {
        for (int i = 0; i < 3; i++) if (number(a, i) != number(b, i)) return Integer.compare(number(a, i), number(b, i));
        return 0;
    }

    private static final Pattern TARGET = Pattern.compile("META-INF/com\\.android\\.tools/(r8|proguard)(?:-from-([^/]+?))?(?:-upto-([^/]+?))?/[^/]+");

    // Rules a library brings. Rules for a range of R8 versions replace the
    // general ones, and the rules file of an AAR counts only without them.
    private static Map<String, String> library(Path jar, String rules) throws IOException {
        Map<String, String> targeted = new TreeMap<>();
        Map<String, String> general = new TreeMap<>();
        boolean scoped = false;
        try (ZipFile zip = new ZipFile(jar.toFile())) {
            for (ZipEntry entry : java.util.Collections.list(zip.entries())) {
                String name = entry.getName();
                if (entry.isDirectory() || !name.startsWith("META-INF/")) continue;
                Matcher m = TARGET.matcher(name);
                if (m.matches()) {
                    scoped = true;
                    if (!m.group(1).equals("r8")) continue;
                    String now = Version.getMajorVersion() + "." + Version.getMinorVersion() + "." + Version.getPatchVersion();
                    if (Version.getMajorVersion() >= 0 && (m.group(2) != null && compare(now, m.group(2)) < 0 ||
                        m.group(3) != null && compare(now, m.group(3)) >= 0)) continue;
                    targeted.put(name, text(zip, name));
                } else if (name.startsWith("META-INF/proguard/") && name.indexOf('/', 18) < 0) {
                    general.put(name, text(zip, name));
                }
            }
        }
        if (scoped) return targeted;
        if (rules.isEmpty()) return general;
        return Map.of(rules, Files.readString(Path.of(rules)));
    }

    // --- Java resources ------------------------------------------------------

    // The first copy of a path wins. Lists of service providers are joined.
    private static final class Data implements ProgramResourceProvider, DataResourceProvider {
        private final Map<String, byte[]> files = new LinkedHashMap<>();

        Data(List<String> zips) throws IOException {
            for (String path : zips) {
                if (!Files.isRegularFile(Path.of(path))) continue;
                try (ZipFile zip = new ZipFile(path)) {
                    for (ZipEntry entry : java.util.Collections.list(zip.entries())) {
                        if (entry.isDirectory() || entry.getName().endsWith(".class")) continue;
                        byte[] data;
                        try (InputStream in = zip.getInputStream(entry)) { data = in.readAllBytes(); }
                        byte[] old = files.putIfAbsent(entry.getName(), data);
                        if (old != null && entry.getName().startsWith("META-INF/services/")) {
                            ByteArrayOutputStream both = new ByteArrayOutputStream();
                            both.write(old); both.write('\n'); both.write(data);
                            files.put(entry.getName(), both.toByteArray());
                        }
                    }
                }
            }
        }

        @Override public Collection<ProgramResource> getProgramResources() { return List.of(); }
        @Override public DataResourceProvider getDataResourceProvider() { return this; }
        @Override public void accept(Visitor visitor) throws ResourceException {
            files.forEach((name, data) -> visitor.visit(DataEntryResource.fromBytes(data, name, Origin.unknown())));
        }
    }

    private static void entry(ZipOutputStream zip, String name, byte[] data, int size, boolean stored) throws IOException {
        ZipEntry entry = new ZipEntry(name);
        entry.setTime(315532800000L);
        if (stored) {
            CRC32 crc = new CRC32();
            crc.update(data, 0, size);
            entry.setMethod(ZipEntry.STORED);
            entry.setSize(size);
            entry.setCrc(crc.getValue());
        }
        zip.putNextEntry(entry);
        zip.write(data, 0, size);
        zip.closeEntry();
    }

    // DEX files go to disk as they are finished, so they never add up in memory.
    private static final class Output implements DexIndexedConsumer, DataResourceConsumer {
        final Path dir;
        final Map<String, byte[]> data = new TreeMap<>();
        final Set<Integer> files = java.util.concurrent.ConcurrentHashMap.newKeySet();

        Output(Path dir) { this.dir = dir; }

        @Override public void accept(int index, ByteDataView view, Set<String> names, DiagnosticsHandler handler) {
            try (OutputStream out = Files.newOutputStream(dir.resolve(name(index)))) {
                out.write(view.getBuffer(), view.getOffset(), view.getLength());
            } catch (IOException e) { throw new UncheckedIOException(e); }
            files.add(index);
        }
        static String name(int index) { return index == 0 ? "classes.dex" : "classes" + (index + 1) + ".dex"; }
        @Override public DataResourceConsumer getDataResourceConsumer() { return this; }
        @Override public void accept(DataDirectoryResource directory, DiagnosticsHandler handler) {}
        @Override public synchronized void accept(DataEntryResource file, DiagnosticsHandler handler) {
            try (InputStream in = file.getByteStream()) { data.put(file.getName(), in.readAllBytes()); }
            catch (IOException | ResourceException e) { throw new IllegalStateException("Cannot write " + file.getName(), e); }
        }
        @Override public void finished(DiagnosticsHandler handler) {}
    }

    // --- Android resources ---------------------------------------------------

    // Keep lists under res/raw reach R8 as source, because the linked table
    // no longer has the tools attributes they are made of.
    private static final class Keep implements AndroidResourceInput {
        final Path file;
        Keep(Path file) { this.file = file; }
        @Override public ResourcePath getPath() { return () -> "res/raw/" + file.getFileName(); }
        @Override public Kind getKind() { return Kind.KEEP_RULE_FILE; }
        @Override public InputStream getByteStream() throws ResourceException {
            try { return new ByteArrayInputStream(Files.readAllBytes(file)); } catch (IOException e) { throw new ResourceException(getOrigin(), e); }
        }
        @Override public Origin getOrigin() { return new PathOrigin(file); }
    }

    // --- Startup profile -----------------------------------------------------

    private static final class Profile implements ArtProfileProvider, ArtProfileConsumer {
        final Path in, out;
        Profile(Path in, Path out) { this.in = in; this.out = out; }
        @Override public Origin getOrigin() { return Origin.unknown(); }
        @Override public void getArtProfile(ArtProfileBuilder builder) {
            builder.addHumanReadableArtProfile(text(in), options -> {});
        }
        @Override public TextOutputStream getHumanReadableArtProfileConsumer() {
            try {
                OutputStream stream = new java.io.BufferedOutputStream(Files.newOutputStream(out));
                return new TextOutputStream() {
                    @Override public OutputStream getOutputStream() { return stream; }
                    @Override public Charset getCharset() { return StandardCharsets.UTF_8; }
                };
            } catch (IOException e) { throw new UncheckedIOException(e); }
        }
        @Override public void finished(DiagnosticsHandler handler) {}
    }

    private record Startup(Path file) implements StartupProfileProvider {
        @Override public Origin getOrigin() { return new PathOrigin(file); }
        @Override public void getStartupProfile(StartupProfileBuilder builder) {
            builder.addHumanReadableArtProfile(text(file), options -> {});
        }
    }

    private static TextInputStream text(Path file) {
        return new TextInputStream() {
            @Override public InputStream getInputStream() {
                try { return Files.newInputStream(file); } catch (IOException e) { throw new UncheckedIOException(e); }
            }
            @Override public Charset getCharset() { return StandardCharsets.UTF_8; }
        };
    }

    // The profile compiler in the Android plugin.
    private static final String PROFGEN = "com.android.tools.profgen.";

    private static java.net.URLClassLoader profgen() throws IOException {
        List<java.net.URL> jars = new ArrayList<>();
        for (String jar : all("profgen")) jars.add(Path.of(jar).toUri().toURL());
        return new java.net.URLClassLoader(jars.toArray(new java.net.URL[0]), ClassLoader.getPlatformClassLoader());
    }

    private static Object rules(ClassLoader loader, Path text) throws Exception {
        Class<?> diagnostics = loader.loadClass(PROFGEN + "Diagnostics");
        Object quiet = java.lang.reflect.Proxy.newProxyInstance(loader, new Class<?>[] { diagnostics }, (p, m, a) -> null);
        return loader.loadClass(PROFGEN + "HumanReadableProfileKt").getMethod("HumanReadableProfile", java.io.File.class, diagnostics)
            .invoke(null, text.toFile(), quiet);
    }

    // The profiles of the app and its libraries in one file, or null.
    private static Path merged(Path work) throws IOException {
        if (all("profile").isEmpty() || all("profgen").isEmpty()) return null;
        Path out = work.resolve("profile.merged.txt");
        try (OutputStream to = Files.newOutputStream(out)) {
            for (String file : all("profile")) { Files.copy(Path.of(file), to); to.write('\n'); }
        }
        return out;
    }

    // R8 follows renamed classes only for rules that name them, so the
    // patterns are replaced by what they match first.
    private static Path expanded(Path text, Path work) throws Exception {
        Path out = work.resolve("profile.expanded.txt");
        List<ZipFile> open = new ArrayList<>();
        try (var loader = profgen()) {
            Object rules = rules(loader, text);
            if (rules == null) return text;
            java.lang.reflect.Method expand;
            try { expand = rules.getClass().getMethod("expandWildcards", Collection.class); }
            catch (NoSuchMethodException e) { return text; }
            var single = loader.loadClass(PROFGEN + "ClassFileResourceKt").getMethod("ClassFileResource", String.class, Path.class);
            var archive = loader.loadClass(PROFGEN + "ArchiveClassFileResourceProvider");
            List<Object> found = new ArrayList<>();
            for (String input : all("program")) {
                Path path = Path.of(input);
                if (Files.isDirectory(path)) {
                    for (Path file : classes(path)) found.add(single.invoke(null, path.relativize(file).toString(), file));
                } else {
                    ZipFile zip = new ZipFile(path.toFile());
                    open.add(zip);
                    Object provider = archive.getConstructor(Path.class, ZipFile.class).newInstance(path, zip);
                    found.addAll((Collection<?>) archive.getMethod("getClassFileResources").invoke(provider));
                }
            }
            Object exact = expand.invoke(rules, found);
            try (var writer = Files.newBufferedWriter(out)) { exact.getClass().getMethod("printExact", Appendable.class).invoke(exact, writer); }
            return out;
        } finally {
            for (ZipFile zip : open) zip.close();
        }
    }

    // The binary form Android installs. `text` names the classes as in the DEX
    // files of the archive `dex`. Reading an archive is the one way in that
    // every version of the plugin has.
    private static void binary(Path dex, Path text, Path out) throws Exception {
        try (var loader = profgen()) {
            String base = PROFGEN;
            Object rules = rules(loader, text);
            if (rules == null) return;
            Object apk = loader.loadClass(base + "DexDataKt").getMethod("Apk", java.io.File.class, String.class).invoke(null, dex.toFile(), "");
            Class<?> mapping = loader.loadClass(base + "ObfuscationMap");
            Object none = mapping.getConstructor(List.class).newInstance(List.of());
            Object profile = loader.loadClass(base + "ArtProfileKt")
                .getMethod("ArtProfile", loader.loadClass(base + "HumanReadableProfile"), mapping, apk.getClass())
                .invoke(null, rules, none, apk);
            Class<?> serializer = loader.loadClass(base + "ArtProfileSerializer");
            var save = profile.getClass().getMethod("save", OutputStream.class, serializer);
            try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(out))) {
                for (String[] part : new String[][] { { "baseline.prof", "V0_1_0_P" }, { "baseline.profm", "METADATA_0_0_2" } }) {
                    ByteArrayOutputStream data = new ByteArrayOutputStream();
                    save.invoke(profile, data, serializer.getField(part[1]).get(null));
                    // Stored, as the installer maps them from the APK.
                    entry(zip, "assets/dexopt/" + part[0], data.toByteArray(), data.size(), true);
                }
            }
        }
    }

    // --- R8 ------------------------------------------------------------------

    private static List<Path> classes(Path dir) throws IOException {
        try (var walk = Files.walk(dir)) {
            return walk.filter(f -> f.toString().endsWith(".class") && !f.endsWith("module-info.class")).sorted().toList();
        }
    }

    // Running out of heap has its own exit code, and the builder tries again
    // with more.
    private static RuntimeException failure(Notes notes, CompilationFailedException e) {
        Throwable cause = e;
        for (Throwable t = e; t != null; t = t.getCause()) {
            cause = t;
            if (t instanceof OutOfMemoryError memory) throw memory;
        }
        String found = notes.errors.toString().trim();
        return new IllegalStateException(found.isEmpty() ? String.valueOf(cause) : found, e);
    }

    private static StringConsumer file(Path path) { return new StringConsumer.FileConsumer(path); }

    private static void shrink() throws Exception {
        Notes notes = new Notes();
        Path work = Path.of(one("work"));
        Path report = Path.of(one("report"));
        Files.createDirectories(report);
        Output output = new Output(Files.createDirectories(work.resolve("dex")));
        R8Command.Builder builder = R8Command.builder(notes)
            .setMode(CompilationMode.RELEASE)
            .setMinApiLevel(Integer.parseInt(one("min")))
            .setProguardCompatibility(on("compat"))
            .setProguardMapConsumer(file(report.resolve("mapping.txt")))
            .setProguardConfigurationConsumer(file(report.resolve("configuration.txt")))
            .setProguardSeedsConsumer(file(report.resolve("seeds.txt")))
            .setProguardUsageConsumer(file(report.resolve("usage.txt")))
            .setEnableExperimentalMissingLibraryApiModeling(true)
            .setProgramConsumer(output);
        for (String jar : all("lib")) builder.addLibraryFiles(Path.of(jar));
        for (String jar : all("cp")) builder.addClasspathFiles(Path.of(jar));
        for (String input : all("program")) {
            Path path = Path.of(input);
            if (Files.isDirectory(path)) builder.addProgramFiles(classes(path));
            else builder.addProgramResourceProvider(ArchiveProgramResourceProvider.fromArchive(path, ArchiveProgramResourceProvider::includeClassFileEntries));
        }
        builder.addProgramResourceProvider(new Data(all("data")));
        // Options the plugin sets since 9.0. Older versions of R8 lack the methods.
        if (number(or("agp", "0"), 0) >= 9) {
            R8Command.Builder.class.getMethod("setEnableVerboseSyntheticNames", boolean.class).invoke(builder, true);
            R8Command.Builder.class.getMethod("enableLegacyFullModeForKeepRules", boolean.class).invoke(builder, on("legacykeep"));
        }
        for (String name : all("default")) builder.addProguardConfiguration(List.of(defaults(one("plugin"), name).split("\n")), Origin.unknown());
        for (String rules : all("rules")) builder.addProguardConfigurationFiles(Path.of(rules));
        for (String line : all("library")) {
            int tab = line.indexOf('\t');
            Path jar = Path.of(line.substring(0, tab));
            library(jar, line.substring(tab + 1)).forEach((name, text) ->
                builder.addProguardConfiguration(List.of(text.split("\n")), new PathOrigin(name.startsWith("/") ? Path.of(name) : jar.resolve(name))));
        }
        String resources = or("resin", null);
        if (resources != null) {
            AndroidResourceProvider table = new ArchiveProtoAndroidResourceProvider(Path.of(resources));
            List<String> keeps = all("keep");
            builder.setAndroidResourceProvider(new AndroidResourceProvider() {
                @Override public Collection<AndroidResourceInput> getAndroidResources() throws ResourceException {
                    List<AndroidResourceInput> inputs = new ArrayList<>(table.getAndroidResources());
                    for (String keep : keeps) inputs.add(new Keep(Path.of(keep)));
                    return inputs;
                }
                @Override public void finished(DiagnosticsHandler handler) { table.finished(handler); }
            });
            builder.setAndroidResourceConsumer(new ArchiveProtoAndroidResourceConsumer(Path.of(one("resout")), Path.of(resources)));
            if (on("optimized")) builder.setResourceShrinkerConfiguration(c -> c.enableOptimizedShrinkingWithR8().build());
            else builder.setResourceShrinkerConfiguration(c -> c.build());
        }
        Path text = work.resolve("profile.txt");
        Path startup = merged(work);
        if (startup != null) {
            Profile profile = new Profile(expanded(startup, work), text);
            builder.addArtProfileForRewriting(profile, profile);
        }
        // Classes used while the app starts go first in the DEX files.
        for (String file : all("startup")) builder.addStartupProfileProviders(new Startup(Path.of(file)));
        for (String file : all("desugar")) builder.addDesugaredLibraryConfiguration(Files.readString(Path.of(file)));
        ExecutorService pool = Executors.newFixedThreadPool(Integer.parseInt(or("threads", "2")));
        try {
            R8.run(builder.build(), pool);
        } catch (CompilationFailedException e) {
            throw failure(notes, e);
        } finally {
            pool.shutdown();
        }
        finish(output, work, text);
    }

    private static void finish(Output output, Path work, Path text) throws Exception {
        boolean stored = on("storedex");
        try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(work.resolve("dex.zip")))) {
            for (int i = 0; output.files.contains(i); i++) {
                byte[] data = Files.readAllBytes(output.dir.resolve(Output.name(i)));
                entry(zip, Output.name(i), data, data.length, stored);
            }
        }
        if (!output.data.isEmpty()) {
            try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(work.resolve("jres.zip")))) {
                for (var file : output.data.entrySet()) entry(zip, file.getKey(), file.getValue(), file.getValue().length, false);
            }
        }
        if (text != null && Files.exists(text)) binary(work.resolve("dex.zip"), text, work.resolve("profile.zip"));
    }

    // A build type that does not minify: D8 over the whole app at once, so the
    // result has as few DEX files as Gradle's.
    private static void dex() throws Exception {
        Notes notes = new Notes();
        Path work = Path.of(one("work"));
        Output output = new Output(Files.createDirectories(work.resolve("dex")));
        D8Command.Builder builder = D8Command.builder(notes).setMode(CompilationMode.RELEASE)
            .setMinApiLevel(Integer.parseInt(one("min"))).setEnableExperimentalMissingLibraryApiModeling(true).setProgramConsumer(output);
        for (String jar : all("lib")) builder.addLibraryFiles(Path.of(jar));
        for (String jar : all("cp")) builder.addClasspathFiles(Path.of(jar));
        for (String input : all("program")) {
            Path path = Path.of(input);
            if (Files.isDirectory(path)) builder.addProgramFiles(classes(path));
            else builder.addProgramResourceProvider(ArchiveProgramResourceProvider.fromArchive(path, ArchiveProgramResourceProvider::includeClassFileEntries));
        }
        ExecutorService pool = Executors.newFixedThreadPool(Integer.parseInt(or("threads", "2")));
        try {
            D8.run(builder.build(), pool);
        } catch (CompilationFailedException e) {
            throw failure(notes, e);
        } finally {
            pool.shutdown();
        }
        new Data(all("data")).files.forEach(output.data::put);
        finish(output, work, merged(work));
    }

    // The serial collector never gives up: with a heap that is just too small
    // R8 would collect for hours. Two windows in a row that are nearly all
    // collection end the run like a lack of memory, so more can be tried.
    private static void watch() {
        Thread thread = new Thread(() -> {
            long time = System.nanoTime(), spent = 0;
            int stuck = 0;
            while (true) {
                try { Thread.sleep(10_000); } catch (InterruptedException e) { return; }
                long now = System.nanoTime(), total = 0;
                for (var gc : java.lang.management.ManagementFactory.getGarbageCollectorMXBeans()) total += gc.getCollectionTime();
                stuck = (total - spent) * 1_000_000 > (now - time) * 8 / 10 ? stuck + 1 : 0;
                if (stuck == 2) {
                    System.err.println("R8 spent its time collecting garbage.");
                    Runtime.getRuntime().halt(3);
                }
                time = now;
                spent = total;
            }
        }, "heap watch");
        thread.setDaemon(true);
        thread.start();
    }

    public static void main(String[] argv) throws Exception {
        args = Files.readAllLines(Path.of(argv[0]));
        watch();
        try {
            if (or("mode", "r8").equals("d8")) dex(); else shrink();
        } catch (IllegalStateException e) {
            System.err.println(e.getMessage());
            System.exit(1);
        } catch (OutOfMemoryError e) {
            System.err.println("R8 ran out of memory.");
            System.exit(3);
        }
    }
}
