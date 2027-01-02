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
import com.android.tools.r8.ClassFileConsumer;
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
import com.android.tools.r8.L8;
import com.android.tools.r8.L8Command;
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
import com.android.tools.r8.tracereferences.TraceReferences;
import com.android.tools.r8.tracereferences.TraceReferencesCommand;
import com.android.tools.r8.tracereferences.TraceReferencesKeepRules;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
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
import java.util.function.UnaryOperator;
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

    // Keep Gradle and plugin code off the class path. Only this optional
    // helper needs ASM, which the release tools already use for profiles.
    private static UnaryOperator<byte[]> firebase;

    @SuppressWarnings("unchecked")
    private static void enableFirebase() throws Exception {
        String client = "com/google/firebase/perf/network/FirebasePerfOkHttpClient.class";
        for (String input : all("program")) {
            Path path = Path.of(input);
            boolean found;
            if (Files.isDirectory(path)) found = Files.isRegularFile(path.resolve(client));
            else try (ZipFile zip = new ZipFile(input)) { found = zip.getEntry(client) != null; }
            if (found) {
                firebase = (UnaryOperator<byte[]>) Class.forName("ForgeFirebase").getConstructor().newInstance();
                return;
            }
        }
        throw new IllegalStateException("Firebase Performance instrumentation needs the firebase-perf SDK on the runtime classpath.");
    }

    // Transform only as R8/D8 reads each class. Never rewrite cached JARs,
    // compiled modules or the inputs used for ABI and resource analysis.
    private static ProgramResource instrument(ProgramResource original) {
        return new ProgramResource() {
            @Override public Kind getKind() { return original.getKind(); }
            @Override public Origin getOrigin() { return original.getOrigin(); }
            @Override public Set<String> getClassDescriptors() { return original.getClassDescriptors(); }
            @Override public byte[] getBytes() throws ResourceException { return firebase.apply(original.getBytes()); }
            @Override public InputStream getByteStream() throws ResourceException { return new ByteArrayInputStream(getBytes()); }
        };
    }

    private static ProgramResourceProvider archive(Path path) {
        var source = ArchiveProgramResourceProvider.fromArchive(path, ArchiveProgramResourceProvider::includeClassFileEntries);
        if (firebase == null) return source;
        return new ProgramResourceProvider() {
            @Override public Collection<ProgramResource> getProgramResources() throws ResourceException {
                return source.getProgramResources().stream().map(ForgeShrink::instrument).toList();
            }
            @Override public void finished(DiagnosticsHandler handler) throws IOException { source.finished(handler); }
        };
    }

    private static ProgramResourceProvider instrument(Path file) {
        return () -> List.of(instrument(ProgramResource.fromFile(ProgramResource.Kind.CF, file)));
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
        List<Path> inputs = new ArrayList<>();
        for (String input : all("program")) {
            Path path = Path.of(input);
            if (Files.isDirectory(path)) inputs.addAll(classes(path));
            else builder.addProgramResourceProvider(archive(path));
        }
        builder.addProgramResourceProvider(new Data(all("data")));
        // Options the plugin sets since 9.0. Older versions of R8 lack the methods.
        if (number(or("agp", "0"), 0) >= 9) {
            R8Command.Builder.class.getMethod("setEnableVerboseSyntheticNames", boolean.class).invoke(builder, true);
            R8Command.Builder.class.getMethod("enableLegacyFullModeForKeepRules", boolean.class).invoke(builder, on("legacykeep"));
        }
        Constants constants = new Constants();
        for (String name : all("default")) {
            String text = defaults(one("plugin"), name);
            constants.rules(text);
            builder.addProguardConfiguration(List.of(text.split("\n")), Origin.unknown());
        }
        for (String rules : all("rules")) {
            constants.rules(Files.readString(Path.of(rules)));
            builder.addProguardConfigurationFiles(Path.of(rules));
        }
        for (String line : all("library")) {
            int tab = line.indexOf('\t');
            Path jar = Path.of(line.substring(0, tab));
            library(jar, line.substring(tab + 1)).forEach((name, text) -> {
                constants.rules(text);
                builder.addProguardConfiguration(List.of(text.split("\n")), new PathOrigin(name.startsWith("/") ? Path.of(name) : jar.resolve(name)));
            });
        }
        constants.add(builder, inputs);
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
            startup = expanded(startup, work);
            Profile profile = new Profile(startup, text);
            builder.addArtProfileForRewriting(profile, profile);
        }
        if (on("r8metadata")) {
            builder.setBuildMetadataConsumer(metadata -> {
                try { Files.writeString(work.resolve("r8.json"), metadata.toJson()); }
                catch (IOException e) { throw new UncheckedIOException(e); }
            });
        }
        // Classes used while the app starts go first in the DEX files.
        for (String file : all("startup")) builder.addStartupProfileProviders(new Startup(Path.of(file)));
        for (String file : all("desugar")) builder.addDesugaredLibraryConfiguration(Files.readString(Path.of(file)));
        ExecutorService pool = pool();
        try {
            R8.run(builder.build(), pool);
            javaLibrary(notes, output, work, startup, text, report.resolve("mapping.txt"));
        } catch (CompilationFailedException e) {
            throw failure(notes, e);
        } finally {
            pool.shutdown();
        }
        finish(output, work, text);
    }

    // --- Unused resource constants -------------------------------------------

    // Every module has the constants of all resources it can see, and R8 keeps
    // notes on each one a rule names until it finds that nothing uses it. Those
    // are left out of its input: an int constant of an R class that no class
    // refers to, that no string names, and that no rule keeps or asks about.
    // Rules that only apply to what is used anyway do not count. A rule this
    // cannot read means nothing is left out.
    private static final class Constants {
        // A rule about fields: the classes it names, and the field names.
        private record Rule(List<String> classes, List<Pattern> names, List<Pattern> fields) {}

        private static final Pattern DIRECTIVE = Pattern.compile("-(keep\\w*|if)\\b((?:\\s*,\\s*\\w+)*)");
        private static final Set<String> ACCESS = Set.of("public", "private", "protected", "static", "final", "abstract",
            "volatile", "transient", "synthetic", "!public", "!private", "!protected", "!static", "!final", "!abstract",
            "!volatile", "!transient", "!synthetic");
        private static final Set<String> OTHER = Set.of("private", "protected", "volatile", "transient", "synthetic", "!public", "!static");

        private final List<Rule> rules = new ArrayList<>();
        private boolean readable = true;

        private static Pattern pattern(String text) {
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < text.length(); i++) {
                char c = text.charAt(i);
                if (c == '*') {
                    int end = i;
                    while (end < text.length() && text.charAt(end) == '*') end++;
                    out.append(end - i == 1 ? "[^.]*" : ".*");
                    i = end - 1;
                } else if (c == '?') out.append("[^.]");
                else if (c == '<') {
                    int end = text.indexOf('>', i);
                    if (end < 0) throw new IllegalArgumentException(text);
                    out.append(".*");
                    i = end;
                } else if (Character.isJavaIdentifierPart(c) || c == '.' || c == '-') out.append(c == '.' || c == '$' ? "\\" + c : String.valueOf(c));
                else throw new IllegalArgumentException(text);
            }
            return Pattern.compile(out.toString());
        }

        void rules(String text) {
            try { read(text.replaceAll("#[^\n]*", "")); }
            catch (RuntimeException e) { readable = false; }
        }

        private void read(String text) {
            // Rules in other files, and builds that shrink nothing.
            if (Pattern.compile("(^|\\s)(@[\\w./\"'<]*[/\"'.][^\\s{]*\\s*($|\\s-)|-include\\b|-dontshrink\\b)").matcher(text).find()) {
                throw new IllegalArgumentException("not read");
            }
            Matcher found = DIRECTIVE.matcher(text);
            int at = 0;
            while (found.find(at)) {
                at = found.end();
                String kind = found.group(1);
                if (Set.of("keepattributes", "keeppackagenames", "keepdirectories", "keepparameternames", "keepkotlinmetadata").contains(kind)) continue;
                int next = at;
                while (next < text.length() && text.charAt(next) != '{' && !(text.charAt(next) == '-' && Character.isWhitespace(text.charAt(next - 1)))) next++;
                String head = text.substring(at, next);
                // Without members a rule is about the class, which stays.
                if (next == text.length() || text.charAt(next) != '{') { at = next; continue; }
                int close = text.indexOf('}', next);
                if (close < 0) throw new IllegalArgumentException(head);
                String body = text.substring(next + 1, close);
                at = close + 1;
                boolean unused = kind.endsWith("names") || found.group(2).contains("allowshrinking");
                if (unused && !kind.equals("if") && !kind.startsWith("keepclasseswith")) continue;
                List<Pattern> fields = fields(body);
                if (!fields.isEmpty()) about(head, fields);
            }
        }

        private static List<Pattern> fields(String body) {
            List<Pattern> out = new ArrayList<>();
            for (String member : body.split(";")) {
                String spec = member.trim();
                // Methods, and fields with an annotation, which constants lack.
                if (spec.isEmpty() || spec.startsWith("@") || spec.contains("(") || spec.contains("<methods>") || spec.contains("<init>")) continue;
                List<String> words = new ArrayList<>(List.of(spec.split("\\s+")));
                boolean other = false;
                while (!words.isEmpty() && ACCESS.contains(words.get(0))) other |= OTHER.contains(words.remove(0));
                if (other) continue;
                if (words.size() < 2) { out.add(Pattern.compile(".*")); continue; }
                String type = words.get(0);
                if (type.equals("int") || type.startsWith("*") || type.startsWith("%") || type.startsWith("<")) out.add(pattern(words.get(1)));
            }
            return out;
        }

        private void about(String head, List<Pattern> fields) {
            String[] words = head.trim().split("\\s+");
            int i = 0;
            while (i < words.length && !words[i].equals("class")) {
                String word = words[i++];
                // Annotated classes, interfaces and enums: never an R class.
                if (word.startsWith("@") || word.equals("interface") || word.equals("enum")) return;
                if (!ACCESS.contains(word) && !word.equals("!interface") && !word.equals("!enum") && !word.equals("!@interface")) {
                    throw new IllegalArgumentException(head);
                }
            }
            if (i == words.length) throw new IllegalArgumentException(head);
            StringBuilder names = new StringBuilder();
            for (i++; i < words.length && !words[i].equals("extends") && !words[i].equals("implements"); i++) names.append(words[i]);
            if (i < words.length) {
                String parent = words[words.length - 1];
                if (words[i].equals("implements") || words[i + 1].startsWith("@") || !pattern(parent).matcher("java.lang.Object").matches()) return;
            }
            List<String> classes = List.of(names.toString().split(","));
            List<Pattern> patterns = new ArrayList<>();
            for (String name : classes) {
                String plain = name.startsWith("!") ? name.substring(1) : name;
                if (plain.isEmpty()) throw new IllegalArgumentException(head);
                patterns.add(plain.equals("*") ? Pattern.compile(".*") : pattern(plain));
            }
            rules.add(new Rule(classes, patterns, fields));
        }

        private static boolean names(Rule rule, String type) {
            for (int i = 0; i < rule.names.size(); i++) {
                if (rule.names.get(i).matcher(type).matches()) return !rule.classes.get(i).startsWith("!");
            }
            return rule.classes.get(rule.classes.size() - 1).startsWith("!");
        }

        // What a class file refers to, from its constant pool.
        private static final class Pool {
            final ByteBuffer data;
            final int[] at;
            final int end;

            Pool(byte[] bytes) {
                data = ByteBuffer.wrap(bytes);
                at = new int[data.getChar(8)];
                int o = 10;
                for (int i = 1; i < at.length; i++) {
                    at[i] = o;
                    switch (bytes[o]) {
                        case 1 -> o += 3 + data.getChar(o + 1);
                        case 3, 4, 9, 10, 11, 12, 17, 18 -> o += 5;
                        case 5, 6 -> { o += 9; i++; }
                        case 7, 8, 16, 19, 20 -> o += 3;
                        case 15 -> o += 4;
                        default -> throw new IllegalArgumentException("constant " + bytes[o]);
                    }
                }
                end = o;
            }

            int tag(int i) { return at[i] == 0 ? 0 : data.get(at[i]); }
            int ref(int i, int offset) { return data.getChar(at[i] + offset); }
            String text(int i) { return new String(data.array(), at[i] + 3, data.getChar(at[i] + 1), StandardCharsets.UTF_8); }

            // A field name may be longer than a typical string literal.
            // Discard strings that cannot name an identifier before allocating
            // them. Keep non-ASCII bytes for comparison with the class file.
            boolean fieldName(int i) {
                int from = at[i] + 3, to = from + data.getChar(at[i] + 1);
                for (int o = from; o < to; o++) {
                    byte c = data.get(o);
                    if (c >= 0 && !Character.isJavaIdentifierPart(c)) return false;
                }
                return from != to;
            }

            // Whether the text at `i` has "/R$" in it, without making a string.
            boolean resources(int i) {
                int from = at[i] + 3, to = from + data.getChar(at[i] + 1) - 2;
                for (int o = from; o < to; o++) {
                    if (data.get(o + 1) == 'R' && data.get(o + 2) == '$' && data.get(o) == '/') return true;
                }
                return false;
            }
        }

        private static void uses(byte[] bytes, Set<String> used, Set<String> strings) {
            Pool pool = new Pool(bytes);
            for (int i = 1; i < pool.at.length; i++) {
                int tag = pool.tag(i);
                if (tag == 9 && pool.resources(pool.ref(pool.ref(i, 1), 1))) {
                    used.add(pool.text(pool.ref(pool.ref(i, 1), 1)) + "." + pool.text(pool.ref(pool.ref(i, 3), 1)));
                } else if (tag == 8) {
                    int text = pool.ref(i, 1);
                    if (pool.fieldName(text)) strings.add(pool.text(text));
                }
            }
        }

        private static boolean generated(Path file) { return file.getFileName().toString().startsWith("R$"); }

        void add(R8Command.Builder builder, List<Path> inputs) throws IOException {
            Set<String> used = new HashSet<>(), strings = new HashSet<>();
            if (readable && inputs.stream().anyMatch(Constants::generated)) {
                try {
                    for (Path file : inputs) uses(Files.readAllBytes(file), used, strings);
                    for (String input : all("program")) {
                        if (Files.isDirectory(Path.of(input))) continue;
                        try (ZipFile zip = new ZipFile(input)) {
                            for (var entry : java.util.Collections.list(zip.entries())) {
                                if (!entry.getName().endsWith(".class")) continue;
                                try (InputStream in = zip.getInputStream(entry)) { uses(in.readAllBytes(), used, strings); }
                            }
                        }
                    }
                } catch (RuntimeException e) { readable = false; }
            }
            for (Path file : inputs) {
                byte[] less = readable && generated(file) ? without(Files.readAllBytes(file), used, strings) : null;
                if (less != null) builder.addClassProgramData(less, new PathOrigin(file));
                else if (firebase != null) builder.addProgramResourceProvider(instrument(file));
                else builder.addProgramFiles(file);
            }
        }

        // The class without its unused constants, or null when it has none.
        private byte[] without(byte[] bytes, Set<String> used, Set<String> strings) {
            Pool pool = new Pool(bytes);
            ByteBuffer data = pool.data;
            String type = pool.text(pool.ref(data.getChar(pool.end + 2), 1));
            List<Rule> about = new ArrayList<>();
            for (Rule rule : rules) if (names(rule, type.replace('/', '.'))) about.add(rule);
            int count = pool.end + 8 + 2 * data.getChar(pool.end + 6);
            int o = count + 2, kept = 0;
            ByteArrayOutputStream out = new ByteArrayOutputStream(bytes.length);
            out.write(bytes, 0, o);
            for (int left = data.getChar(count); left > 0; left--) {
                int from = o;
                String name = pool.text(data.getChar(o + 2));
                boolean constant = false;
                boolean number = pool.text(data.getChar(o + 4)).equals("I");
                int attributes = data.getChar(o + 6);
                o += 8;
                for (; attributes > 0; attributes--) {
                    constant |= pool.text(data.getChar(o)).equals("ConstantValue");
                    o += 6 + data.getInt(o + 2);
                }
                boolean unused = constant && number && !used.contains(type + "." + name) && !strings.contains(name)
                    && about.stream().noneMatch(rule -> rule.fields.stream().anyMatch(field -> field.matcher(name).matches()));
                if (!unused) { out.write(bytes, from, o - from); kept++; }
            }
            if (kept == data.getChar(count)) return null;
            out.write(bytes, o, bytes.length - o);
            byte[] less = out.toByteArray();
            ByteBuffer.wrap(less).putChar(count, (char) kept);
            return less;
        }
    }

    private static ExecutorService pool() { return Executors.newFixedThreadPool(Integer.parseInt(or("threads", "2"))); }

    // --- Desugared Java library ----------------------------------------------

    // L8 ends the thread pool it is given.
    private static L8Command.Builder l8(Notes notes) throws Exception {
        L8Command.Builder builder = L8Command.builder(notes)
            .setMinApiLevel(Integer.parseInt(one("min")))
            .setMode(on("debuggable") ? CompilationMode.DEBUG : CompilationMode.RELEASE)
            .addDesugaredLibraryConfiguration(Files.readString(Path.of(one("desugar"))));
        for (String jar : all("lib")) builder.addLibraryFiles(Path.of(jar));
        for (String jar : all("desugarjar")) builder.addProgramFiles(Path.of(jar));
        return builder;
    }

    // The newer parts of the Java library, as more DEX files after the app's.
    // A debug build gets all of it. Otherwise it keeps what the finished DEX
    // files of the app refer to. `mapping` is null when names stay as they are.
    private static void javaLibrary(Notes notes, Output app, Path work, Path startup, Path text, Path mapping) throws Exception {
        if (all("desugar").isEmpty()) return;
        Output made = new Output(Files.createDirectories(work.resolve("l8")));
        L8Command.Builder builder = l8(notes).setProgramConsumer(made);
        // Since 9.2 the plugin adds these names to the mapping file of the app.
        int major = number(or("agp", "0"), 0);
        boolean mapped = mapping != null && (major > 9 || major == 9 && number(or("agp", "0"), 1) >= 2);
        Path names = work.resolve("l8.map");
        if (!on("debuggable")) {
            Path whole = work.resolve("l8.jar");
            Path rules = work.resolve("l8.rules");
            L8.run(l8(notes).setMode(CompilationMode.DEBUG).setProgramConsumer(new ClassFileConsumer.ArchiveConsumer(whole)).build(), pool());
            TraceReferencesCommand.Builder trace = TraceReferencesCommand.builder(notes)
                .setConsumer(TraceReferencesKeepRules.builder().setAllowObfuscation(false).setOutputConsumer(file(rules)).build())
                .addTargetFiles(whole);
            for (String jar : all("lib")) trace.addLibraryFiles(Path.of(jar));
            for (int i = 0; app.files.contains(i); i++) trace.addSourceFiles(app.dir.resolve(Output.name(i)));
            TraceReferences.run(trace.build());
            if (Files.exists(rules)) builder.addProguardConfigurationFiles(rules);
            if (mapping == null) builder.addProguardConfiguration(List.of("-dontobfuscate", "-dontoptimize"), Origin.unknown());
            if (startup != null) {
                Path rewritten = work.resolve("l8.profile.txt");
                Profile profile = new Profile(startup, rewritten);
                builder.addArtProfileForRewriting(profile, profile);
            }
            if (mapped) {
                String id = null;
                try (var lines = Files.newBufferedReader(mapping)) {
                    for (String line = lines.readLine(); id == null && line != null && line.startsWith("#"); line = lines.readLine()) {
                        if (line.startsWith("# pg_map_id:")) id = line.substring(line.indexOf(':') + 1).trim();
                    }
                }
                if (id != null) {
                    builder.addProguardConfiguration(List.of("-keepattributes SourceFile", "-renamesourcefileattribute \"r8-map-id-" + id + "\""), Origin.unknown());
                }
                builder.setProguardMapConsumer(file(names));
            }
        }
        L8.run(builder.build(), pool());
        int next = 0;
        while (app.files.contains(next)) next++;
        for (int i = 0; made.files.contains(i); i++, next++) {
            Files.move(made.dir.resolve(Output.name(i)), app.dir.resolve(Output.name(next)));
            app.files.add(next);
        }
        Path rewritten = work.resolve("l8.profile.txt");
        if (text != null && Files.exists(text) && Files.exists(rewritten)) {
            Files.write(text, Files.readAllBytes(rewritten), java.nio.file.StandardOpenOption.APPEND);
        }
        if (mapped && Files.exists(names)) {
            try (var out = Files.newBufferedWriter(mapping, java.nio.file.StandardOpenOption.APPEND); var in = Files.newBufferedReader(names)) {
                out.write("\n# L8 Desugaring Mapping\n");
                String line = in.readLine();
                while (line != null && line.stripLeading().startsWith("#")) line = in.readLine();
                for (; line != null; line = in.readLine()) { out.write(line); out.write('\n'); }
            }
        }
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
        for (String file : all("startup")) builder.addStartupProfileProviders(new Startup(Path.of(file)));
        for (String jar : all("lib")) builder.addLibraryFiles(Path.of(jar));
        for (String jar : all("cp")) builder.addClasspathFiles(Path.of(jar));
        for (String input : all("program")) {
            Path path = Path.of(input);
            if (!Files.isDirectory(path)) builder.addProgramResourceProvider(archive(path));
            else if (firebase == null) builder.addProgramFiles(classes(path));
            else for (Path file : classes(path)) builder.addProgramResourceProvider(instrument(file));
        }
        for (String file : all("desugar")) builder.addDesugaredLibraryConfiguration(Files.readString(Path.of(file)));
        ExecutorService pool = pool();
        try {
            D8.run(builder.build(), pool);
            javaLibrary(notes, output, work, null, null, null);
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
            if (on("firebasePerf")) enableFirebase();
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
